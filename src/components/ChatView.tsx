import React, { useEffect, useRef, useState } from 'react';
import { apiFetchJson } from '../utils/apiFetch';
import {
  Cpu,
  Send,
  Loader2,
  Wrench,
  CheckCircle,
  AlertCircle,
  Bot,
  User as UserIcon,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';

type ChatModel = 'gemini' | 'groq';

interface ToolTrace {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: ChatModel;
  toolTrace?: ToolTrace[];
  error?: string;
}

interface ChatViewProps {
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

const SUGGESTIONS: Record<ChatModel, string[]> = {
  gemini: [
    'Initialize the sheet with the exact schema.',
    'Scan these channels: @mkbhd, @fireship, @veritasium',
    'Read the sheet and report Actionable Clean Inventory.',
  ],
  groq: [
    'Fact-check the current sheet data.',
    'Recalculate the totals and flag any math errors.',
    'Audit the Actionable Inventory for institutional channels.',
  ],
};

/** The transcript is persisted so the assistant always opens preloaded with
 *  the conversation it was in the middle of, instead of starting blank. */
const TRANSCRIPT_KEY = 'evergreen-ai-command-v1';
const MAX_STORED_MESSAGES = 40;

interface StoredTranscript {
  model: ChatModel;
  messages: Message[];
}

function loadTranscript(): StoredTranscript | null {
  try {
    const raw = localStorage.getItem(TRANSCRIPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const messages: Message[] = Array.isArray(parsed?.messages)
      ? parsed.messages.filter(
          (m: any) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.id === 'string' &&
            typeof m.content === 'string'
        )
      : [];
    return {
      model: parsed?.model === 'groq' ? 'groq' : 'gemini',
      messages,
    };
  } catch {
    return null;
  }
}

export const ChatView: React.FC<ChatViewProps> = ({ onNotify }) => {
  const [restored] = useState(loadTranscript);
  const [model, setModel] = useState<ChatModel>(restored?.model ?? 'gemini');
  const [messages, setMessages] = useState<Message[]>(restored?.messages ?? []);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        TRANSCRIPT_KEY,
        JSON.stringify({ model, messages: messages.slice(-MAX_STORED_MESSAGES) })
      );
    } catch {
      // Storage full or blocked by the browser — the chat still works in memory.
    }
  }, [messages, model]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: Message = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setSending(true);

    try {
      const { res, data } = await apiFetchJson('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          model,
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!res.ok || !data?.success) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: '',
            model,
            error: data?.error || `Request failed (HTTP ${res.status}).`,
            toolTrace: data?.toolTrace,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply || '(empty response)',
          model: data.model,
          toolTrace: data.toolTrace,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', content: '', model, error: 'Could not reach the server.' },
      ]);
    } finally {
      setSending(false);
    }
  };

  const isGroq = model === 'groq';

  return (
    <div className="space-y-4">
      {/* Header + model selector */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Cpu className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white">AI Command</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {isGroq
                  ? 'Lead Auditor — read-only, recalculates and flags errors.'
                  : 'Lead Data Analyst — scans, writes and approves leads.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="model-select" className="text-xs text-slate-400 shrink-0">
              Model
            </label>
            <select
              id="model-select"
              value={model}
              onChange={(e) => setModel(e.target.value as ChatModel)}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            >
              <option value="gemini">Gemini (Data)</option>
              <option value="groq">Groq (Fact-Check)</option>
            </select>
          </div>
        </div>

        <div
          className={`mt-3 flex items-start gap-2 text-[11px] px-3 py-2 rounded-lg border ${
            isGroq
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              : 'bg-blue-500/10 border-blue-500/30 text-blue-300'
          }`}
        >
          {isGroq ? <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
          <span>
            {isGroq
              ? 'Auditor has read_sheet only. It cannot write or approve — by design.'
              : 'Analyst can initialise the sheet, scan YouTube, write rows and approve outreach leads.'}
          </span>
        </div>
      </div>

      {/* Transcript */}
      <div
        ref={scrollRef}
        className="bg-slate-900/40 rounded-2xl border border-slate-800 p-3 sm:p-4 h-[52vh] min-h-[320px] overflow-y-auto space-y-3"
      >
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <Bot className="w-10 h-10 text-slate-600 mb-3" />
            <p className="text-sm text-slate-400 mb-4">Ask the engine to scan, initialise or audit.</p>
            <div className="flex flex-col gap-2 w-full max-w-md">
              {SUGGESTIONS[model].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="text-left text-xs px-3 py-2.5 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700/60 text-slate-300 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`flex gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && (
              <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-blue-400" />
              </div>
            )}
            <div className={`max-w-[85%] min-w-0 space-y-2 ${m.role === 'user' ? 'items-end' : ''}`}>
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                  m.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : m.error
                      ? 'bg-red-500/10 border border-red-500/30 text-red-300'
                      : 'bg-slate-800/80 border border-slate-700/60 text-slate-200'
                }`}
              >
                {m.error ? (
                  <span className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    {m.error}
                  </span>
                ) : (
                  m.content
                )}
              </div>

              {m.toolTrace && m.toolTrace.length > 0 && (
                <div className="space-y-1">
                  {m.toolTrace.map((t, i) => (
                    <div
                      key={`${m.id}-t-${i}`}
                      className={`flex items-start gap-2 text-[11px] px-2.5 py-1.5 rounded-lg border ${
                        t.ok
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                          : 'bg-red-500/10 border-red-500/25 text-red-300'
                      }`}
                    >
                      <Wrench className="w-3 h-3 shrink-0 mt-0.5" />
                      <span className="font-mono font-semibold shrink-0">{t.tool}</span>
                      <span className="opacity-80 break-words min-w-0">{t.summary}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {m.role === 'user' && (
              <div className="w-7 h-7 rounded-lg bg-slate-700 flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4 text-slate-300" />
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="flex gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-blue-400" />
            </div>
            <div className="rounded-xl px-3.5 py-2.5 bg-slate-800/80 border border-slate-700/60 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Working…
            </div>
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="bg-slate-900/60 rounded-2xl border border-slate-800 p-2.5 flex items-end gap-2"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={1}
          placeholder={isGroq ? 'Ask the auditor to fact-check…' : 'Ask the analyst to scan or initialise…'}
          className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 px-2 py-2 resize-none focus:outline-none max-h-32"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition-colors shrink-0"
          aria-label="Send message"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </form>

      {messages.length > 0 && (
        <button
          type="button"
          onClick={() => {
            setMessages([]);
            onNotify('Conversation cleared.', 'info');
          }}
          className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors"
        >
          Clear conversation
        </button>
      )}
    </div>
  );
};
