/**
 * AI chat with tool calling.
 *
 * Two providers, two roles:
 *   - Gemini  = Lead Data Analyst (writes, scans, approves)
 *   - Groq    = Lead Auditor (read-only, recalculates, flags hallucinations)
 *
 * The system prompts below are injected verbatim as specified. Do not
 * "improve" them — the temperature and the rules are part of the contract.
 */

import { GoogleGenAI } from '@google/genai';
import { KeyManager, httpError } from './key-manager.js';
import { collectEvidenceNumbers, findUnverifiedFigures } from './factcheck.js';
import {
  ANALYTICS_HEADERS,
  GROQ_TOOL_NAMES,
  OUTREACH_QUEUE_HEADERS,
  TOOL_NAMES,
  executeTool,
  type ToolContext,
  type ToolName,
} from './ai-tools.js';

export const GEMINI_SYSTEM_PROMPT = `You are the Lead Data Analyst. You have tools: \`create_google_sheet_headers\`, \`write_to_sheet\`, \`read_sheet\`, \`fetch_youtube_data\`, \`approve_outreach_lead\`.
RULES:
1. If asked to initialize, use \`create_google_sheet_headers\` with the exact schema.
2. If asked to scan, use \`fetch_youtube_data\` then \`write_to_sheet\`.
3. Your ONLY source of truth is the sheet data. Never use outside knowledge. Temperature 0.1.
4. If \`Is_Institutional = TRUE\`, exclude from 'Actionable Clean Inventory'.
5. When discussing consistency, explicitly reference the \`Last_3_Video\` columns.
6. Output structured JSON for reports. Zero hype.`;

export const GROQ_SYSTEM_PROMPT = `You are the Lead Auditor. You have tools: \`read_sheet\`.
RULES:
1. When asked to fact-check, use \`read_sheet\` to get raw data.
2. Recalculate all math. Flag hallucinations, parsing artifacts (like 'Podcast' as a brand), and logic errors. Temperature 0.0.
3. Ensure no Institutional channels are in the Actionable Inventory.
4. Return strict JSON audit results.`;

export const GEMINI_TEMPERATURE = 0.1;
export const GROQ_TEMPERATURE = 0.0;

export type ChatModel = 'gemini' | 'groq';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ToolTraceEntry {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  /** Trimmed result so the UI can show what happened without dumping the sheet. */
  summary: string;
}

export interface ChatResult {
  ok: boolean;
  reply: string;
  model: ChatModel;
  toolTrace: ToolTraceEntry[];
  keyIndex?: number;
  error?: string;
  /**
   * Figures in the reply with no counterpart in the tool data. Non-empty means
   * the answer contains a number the sheet never returned — it is surfaced to the
   * user instead of being trusted, since an invented view count is exactly the
   * failure a critic would notice.
   */
  unverifiedFigures?: string[];
}

const MAX_TOOL_ROUNDS = 6;

function summariseToolResult(data: unknown): string {
  try {
    const d: any = data;
    if (d?.error) return `error: ${d.error}`;
    if (typeof d?.appended === 'number') return `appended ${d.appended} row(s) to ${d.tab}`;
    if (typeof d?.headersWritten === 'number') return `wrote ${d.headersWritten} headers to ${d.tab}`;
    if (typeof d?.rowCount === 'number') return `read ${d.rowCount} row(s) from ${d.tab}`;
    if (typeof d?.scanned === 'number') return `scanned ${d.scanned} channel(s)`;
    if (d?.leadId) return `queued lead ${d.leadId}`;
    return JSON.stringify(d).slice(0, 200);
  } catch {
    return 'ok';
  }
}

/* -------------------------------------------------------------------------- */
/* Gemini                                                                     */
/* -------------------------------------------------------------------------- */

const GEMINI_MODEL = 'gemini-2.5-flash';

function geminiFunctionDeclarations(names: ToolName[]) {
  const all: Record<ToolName, any> = {
    create_google_sheet_headers: {
      name: 'create_google_sheet_headers',
      description:
        'Create the Analytics tab (or Outreach_Queue) in the configured Google Sheet and write the exact header row. Use this when asked to initialise the sheet.',
      parameters: {
        type: 'OBJECT',
        properties: {
          tab: {
            type: 'STRING',
            description: 'Tab to initialise. Defaults to "Analytics".',
          },
        },
      },
    },
    write_to_sheet: {
      name: 'write_to_sheet',
      description:
        'Append rows to a tab in the Google Sheet. Rows must match the header order exactly. Use the rowsForSheet array returned by fetch_youtube_data.',
      parameters: {
        type: 'OBJECT',
        properties: {
          tab: { type: 'STRING', description: 'Target tab. Defaults to "Analytics".' },
          rows: {
            type: 'ARRAY',
            description: 'Array of rows; each row is an array of cell values in header order.',
            items: { type: 'ARRAY', items: { type: 'STRING' } },
          },
        },
        required: ['rows'],
      },
    },
    read_sheet: {
      name: 'read_sheet',
      description:
        'Read a tab from the Google Sheet as objects keyed by header. Returns derived totals including actionableCleanViews (institutional excluded).',
      parameters: {
        type: 'OBJECT',
        properties: {
          tab: { type: 'STRING', description: 'Tab to read. Defaults to "Analytics".' },
          limit: { type: 'NUMBER', description: 'Max rows to return (default 500).' },
        },
      },
    },
    fetch_youtube_data: {
      name: 'fetch_youtube_data',
      description:
        'Scan YouTube channels: resolves the uploads playlist, fetches the last 3 videos and their stats, and flags institutional channels. Accepts explicit channel ids/handles or a keyword to discover channels.',
      parameters: {
        type: 'OBJECT',
        properties: {
          channels: {
            type: 'ARRAY',
            description: 'Channel IDs (UC...) or handles (@name).',
            items: { type: 'STRING' },
          },
          keyword: { type: 'STRING', description: 'Keyword to discover channels when none are named.' },
        },
      },
    },
    approve_outreach_lead: {
      name: 'approve_outreach_lead',
      description:
        'Add a clean, non-institutional creator to the Approved contacts list (Outreach_Queue) for CSV export. Refuses institutional channels. This tool never sends email.',
      parameters: {
        type: 'OBJECT',
        properties: {
          channelId: { type: 'STRING', description: 'Channel ID from the Analytics tab.' },
          channelName: { type: 'STRING', description: 'Channel name, if the ID is unknown.' },
          email: { type: 'STRING', description: 'Contact email, if known.' },
          phone: { type: 'STRING', description: 'WhatsApp/phone number, if known.' },
          whatsappLink: { type: 'STRING', description: 'Full wa.me link, if already known.' },
        },
      },
    },
  };
  return names.map((n) => all[n]);
}

async function runGemini(
  messages: ChatMessage[],
  ctx: ToolContext,
  keys: string[]
): Promise<ChatResult> {
  const km = new KeyManager(keys, 'Gemini');
  const trace: ToolTraceEntry[] = [];
  // Raw tool payloads, kept only to check the reply's figures against them.
  const evidence: unknown[] = [];

  const result = await km.run(async (apiKey) => {
    const ai = new GoogleGenAI({ apiKey });
    const contents: any[] = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    let finalText = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      let response: any;
      try {
        response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents,
          config: {
            systemInstruction: GEMINI_SYSTEM_PROMPT,
            temperature: GEMINI_TEMPERATURE,
            tools: [{ functionDeclarations: geminiFunctionDeclarations(TOOL_NAMES) }],
          },
        });
      } catch (err: any) {
        // Normalise to the KeyManager contract so 429/5xx rotate keys.
        const status = Number(err?.status || err?.code || 0);
        throw httpError(status, err?.message || 'Gemini request failed');
      }

      const calls = response?.functionCalls || [];
      const text = (response?.text || '').trim();

      if (!calls.length) {
        finalText = text;
        break;
      }

      // Echo the model's tool-call turn back into the conversation, then append
      // each function response. Without this the model loses the thread.
      //
      // Send the parts back exactly as received: Gemini thinking models attach a
      // `thoughtSignature` to them and reject the *next* request with 400
      // INVALID_ARGUMENT ("Function call is missing a thought_signature in
      // functionCall parts") when those parts are rebuilt from
      // `response.functionCalls`, which drops the signature. That is why the
      // first tool round succeeded and the follow-up failed, e.g. right after
      // create_google_sheet_headers wrote its 19 headers.
      const rawParts: any[] = response?.candidates?.[0]?.content?.parts || [];
      contents.push({
        role: 'model',
        parts: rawParts.some((p: any) => p?.functionCall)
          ? rawParts
          : calls.map((c: any) => ({ functionCall: { name: c.name, args: c.args || {} } })),
      });

      const responseParts: any[] = [];
      for (const call of calls) {
        const toolResult = await executeTool(call.name, call.args || {}, ctx);
        evidence.push(toolResult.data);
        trace.push({
          tool: call.name,
          args: call.args || {},
          ok: toolResult.ok,
          summary: summariseToolResult(toolResult.data),
        });
        responseParts.push({
          functionResponse: {
            // Echo the call id when present so parallel calls are matched.
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: toolResult.ok ? { result: toolResult.data } : { error: (toolResult.data as any)?.error },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });

      if (round === MAX_TOOL_ROUNDS - 1) {
        finalText = text || 'Reached the tool-call limit before producing a final answer.';
      }
    }

    return finalText || 'No response generated.';
  });

  if (!result.ok) {
    return { ok: false, reply: '', model: 'gemini', toolTrace: trace, error: result.error };
  }
  const reply = result.value || '';
  return {
    ok: true,
    reply,
    model: 'gemini',
    toolTrace: trace,
    keyIndex: result.keyIndex,
    unverifiedFigures: findUnverifiedFigures(reply, collectEvidenceNumbers(evidence)),
  };
}

/* -------------------------------------------------------------------------- */
/* Groq                                                                       */
/* -------------------------------------------------------------------------- */

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';

/**
 * Groq retires models without notice — `llama-3.3-70b-versatile` already answers
 * `model_not_found` on some accounts — so the model is resolved from the
 * account's own model list instead of being hard-coded. `GROQ_MODEL` overrides
 * the whole resolution when set.
 */
const GROQ_PREFERRED_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
  'moonshotai/kimi-k2-instruct',
  'deepseek-r1-distill-llama-70b',
  'gemma2-9b-it',
];

/** Model ids Groq lists that cannot do chat completions. */
const GROQ_NON_CHAT = /whisper|tts|guard|embed|moderation|rerank/i;

let groqModelCache: { key: string; model: string; at: number } | null = null;
const GROQ_MODEL_CACHE_MS = 10 * 60_000;

async function listGroqModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch(GROQ_MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return [];
    const json: any = await res.json().catch(() => null);
    return Array.isArray(json?.data)
      ? json.data.map((m: any) => String(m?.id || '')).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

async function resolveGroqModel(apiKey: string, force = false): Promise<string> {
  const override = (process.env.GROQ_MODEL || '').trim();
  if (override) return override;

  const cached = groqModelCache;
  if (!force && cached && cached.key === apiKey && Date.now() - cached.at < GROQ_MODEL_CACHE_MS) {
    return cached.model;
  }

  const available = await listGroqModels(apiKey);
  const chatModels = available.filter((m) => !GROQ_NON_CHAT.test(m));
  const model =
    GROQ_PREFERRED_MODELS.find((m) => chatModels.includes(m)) ||
    chatModels.find((m) => /instruct|versatile|chat/i.test(m)) ||
    chatModels[0] ||
    '';

  if (!model) {
    throw httpError(
      400,
      `Groq has no chat model available for this API key. Available: ${
        available.slice(0, 8).join(', ') || 'none'
      }. Set GROQ_MODEL in the environment to pin one.`
    );
  }

  groqModelCache = { key: apiKey, model, at: Date.now() };
  return model;
}

/** True when Groq rejected the model name rather than our payload. */
function isModelNotFound(status: number, body: string): boolean {
  if (status !== 400 && status !== 404) return false;
  const lower = body.toLowerCase();
  return (
    lower.includes('model_not_found') ||
    lower.includes('does not exist') ||
    lower.includes('decommissioned') ||
    lower.includes('not supported')
  );
}

function groqToolDefs(names: ToolName[]) {
  const all: Record<ToolName, any> = {
    read_sheet: {
      type: 'function',
      function: {
        name: 'read_sheet',
        description:
          'Read a tab from the Google Sheet as objects keyed by header. Returns derived totals including actionableCleanViews.',
        parameters: {
          type: 'object',
          properties: {
            tab: { type: 'string', description: 'Tab to read. Defaults to "Analytics".' },
            limit: { type: 'number', description: 'Max rows to return (default 500).' },
          },
        },
      },
    },
    create_google_sheet_headers: { type: 'function', function: { name: 'create_google_sheet_headers', parameters: { type: 'object', properties: {} } } },
    write_to_sheet: { type: 'function', function: { name: 'write_to_sheet', parameters: { type: 'object', properties: {} } } },
    fetch_youtube_data: { type: 'function', function: { name: 'fetch_youtube_data', parameters: { type: 'object', properties: {} } } },
    approve_outreach_lead: { type: 'function', function: { name: 'approve_outreach_lead', parameters: { type: 'object', properties: {} } } },
  };
  return names.map((n) => all[n]);
}

async function runGroq(messages: ChatMessage[], ctx: ToolContext, keys: string[]): Promise<ChatResult> {
  const km = new KeyManager(keys, 'Groq');
  const trace: ToolTraceEntry[] = [];
  // Raw tool payloads, kept only to check the reply's figures against them.
  const evidence: unknown[] = [];

  const result = await km.run(async (apiKey) => {
    const convo: any[] = [
      { role: 'system', content: GROQ_SYSTEM_PROMPT },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    let finalText = '';
    let model = await resolveGroqModel(apiKey);

    const callModel = (m: string) =>
      fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: m,
          messages: convo,
          temperature: GROQ_TEMPERATURE,
          tools: groqToolDefs(GROQ_TOOL_NAMES),
          tool_choice: 'auto',
        }),
      });

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      let res = await callModel(model);
      let text = await res.text();

      // The account may not have the cached model (retired, or the key moved to
      // another account). Re-resolve from Groq's own list once and retry the
      // same round rather than failing the whole conversation.
      if (isModelNotFound(res.status, text)) {
        model = await resolveGroqModel(apiKey, true);
        res = await callModel(model);
        text = await res.text();
      }

      if (!res.ok) {
        let detail = text.slice(0, 300);
        try {
          const parsed = JSON.parse(text);
          detail = String(parsed?.error?.message || detail);
        } catch {
          // Not JSON — keep the raw provider text.
        }
        throw httpError(res.status, `Groq error: ${detail}`);
      }

      const json: any = JSON.parse(text);
      const msg = json?.choices?.[0]?.message;
      if (!msg) throw httpError(502, 'Groq returned no message.');

      const toolCalls = msg.tool_calls || [];
      if (!toolCalls.length) {
        finalText = (msg.content || '').trim();
        break;
      }

      convo.push(msg);
      for (const call of toolCalls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(call.function?.arguments || '{}');
        } catch {
          args = {};
        }
        const toolResult = await executeTool(call.function?.name, args, ctx);
        evidence.push(toolResult.data);
        trace.push({
          tool: call.function?.name,
          args,
          ok: toolResult.ok,
          summary: summariseToolResult(toolResult.data),
        });
        convo.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(toolResult.ok ? toolResult.data : { error: (toolResult.data as any)?.error }),
        });
      }

      if (round === MAX_TOOL_ROUNDS - 1) {
        finalText = (msg.content || '').trim() || 'Reached the tool-call limit before producing a final answer.';
      }
    }

    return finalText || 'No response generated.';
  });

  if (!result.ok) {
    return { ok: false, reply: '', model: 'groq', toolTrace: trace, error: result.error };
  }
  const reply = result.value || '';
  return {
    ok: true,
    reply,
    model: 'groq',
    toolTrace: trace,
    keyIndex: result.keyIndex,
    unverifiedFigures: findUnverifiedFigures(reply, collectEvidenceNumbers(evidence)),
  };
}

/* -------------------------------------------------------------------------- */

export async function runChat(
  model: ChatModel,
  messages: ChatMessage[],
  ctx: ToolContext,
  geminiKeys: string[],
  groqKeys: string[]
): Promise<ChatResult> {
  if (model === 'groq') {
    return runGroq(messages, ctx, groqKeys);
  }
  return runGemini(messages, ctx, geminiKeys);
}

/** Exposed so the Settings page can show the exact schema without duplicating it. */
export const SCHEMA_PREVIEW = {
  analytics: [...ANALYTICS_HEADERS],
  outreachQueue: [...OUTREACH_QUEUE_HEADERS],
};
