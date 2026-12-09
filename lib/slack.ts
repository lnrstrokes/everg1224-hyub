/**
 * SLACK — incoming webhook + bot-token posting.
 *
 * Two transports, deliberately:
 *
 *  1. Incoming webhook (the existing `slackWebhook` setting). Zero setup beyond
 *     pasting a URL, and it is what most users will use. It can only post to the
 *     one channel the webhook was created for.
 *
 *  2. Bot token (`xoxb-…`) via chat.postMessage. Needed when the user wants to
 *     choose a channel per notification, or post to a channel the webhook does
 *     not cover. The token is a secret and is stored encrypted like every other
 *     credential — never in the client bundle.
 *
 * Both paths return a structured result. A notification that silently failed is
 * worse than one that was never attempted, so the caller always gets the reason.
 */

const SLACK_POST_ENDPOINT = 'https://slack.com/api/chat.postMessage';

export interface SlackMessage {
  text: string;
  /** Optional Block Kit blocks. When present, `text` is the fallback. */
  blocks?: unknown[];
  channel?: string;
}

export interface SlackResult {
  ok: boolean;
  error?: string;
  /** Which transport actually delivered it. */
  via?: 'webhook' | 'bot-token';
}

/**
 * Slack mrkdwn escaping. A channel name containing `&`, `<` or `>` would
 * otherwise be interpreted as markup and mangle the message.
 */
export function escapeSlack(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function postViaWebhook(webhookUrl: string, message: SlackMessage): Promise<SlackResult> {
  if (!/^https:\/\/hooks\.slack\.com\//.test(webhookUrl)) {
    return { ok: false, error: 'Slack webhook URL must start with https://hooks.slack.com/' };
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message.text, blocks: message.blocks }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, error: `Slack webhook returned ${res.status}: ${body.slice(0, 200)}` };
    }
    return { ok: true, via: 'webhook' };
  } catch (err: any) {
    return { ok: false, error: `Slack webhook request failed: ${err?.message || err}` };
  }
}

export async function postViaBotToken(
  botToken: string,
  message: SlackMessage
): Promise<SlackResult> {
  if (!/^xox[baprs]-/.test(botToken)) {
    return { ok: false, error: 'Slack bot token must start with xoxb-/xoxp-/xoxa-/xoxr-/xoxs-' };
  }
  if (!message.channel) {
    return { ok: false, error: 'A channel is required when posting with a bot token.' };
  }
  try {
    const res = await fetch(SLACK_POST_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${botToken}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        channel: message.channel,
        text: message.text,
        blocks: message.blocks,
      }),
    });
    const json: any = await res.json().catch(() => ({}));
    // Slack returns HTTP 200 with { ok: false } for most failures — checking
    // res.ok alone would report a failed post as a success.
    if (!res.ok || json?.ok === false) {
      return { ok: false, error: json?.error || `Slack API returned ${res.status}` };
    }
    return { ok: true, via: 'bot-token' };
  } catch (err: any) {
    return { ok: false, error: `Slack API request failed: ${err?.message || err}` };
  }
}

/**
 * Deliver a message using whichever transport is configured. Prefers the bot
 * token when a channel is named (it can target a channel), otherwise the
 * webhook. Returns a clear error when neither is configured — never a silent
 * no-op.
 */
export async function sendSlack(
  config: { webhookUrl?: string; botToken?: string },
  message: SlackMessage
): Promise<SlackResult> {
  const webhook = (config.webhookUrl || '').trim();
  const token = (config.botToken || '').trim();

  if (token && message.channel) return postViaBotToken(token, message);
  if (webhook) return postViaWebhook(webhook, message);
  if (token) return postViaBotToken(token, message);

  return {
    ok: false,
    error:
      'Slack is not configured. Add an incoming webhook URL or a bot token in Settings → Integrations.',
  };
}

/* -------------------------------------------------------------------------- */
/* Message builders                                                            */
/* -------------------------------------------------------------------------- */

/**
 * A scan-complete notification. Every figure comes from the caller's canonical
 * report object — this function formats, it never recomputes.
 */
export function buildScanNotification(input: {
  query: string;
  videos: number;
  channels: number;
  views: number;
  cleanVideos: number;
  commercialVideos: number;
  reportUrl?: string;
}): SlackMessage {
  const lines = [
    `*Scan complete* — \`${escapeSlack(input.query)}\``,
    `• Videos analysed: *${input.videos}* across *${input.channels}* channels`,
    `• Snapshot views: *${input.views.toLocaleString()}*`,
    `• Clean videos: *${input.cleanVideos}* · Commercial signals: *${input.commercialVideos}*`,
  ];
  if (input.reportUrl) lines.push(`• <${input.reportUrl}|Open the report>`);

  return {
    text: `Scan complete for "${input.query}": ${input.videos} videos, ${input.channels} channels.`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } },
    ],
  };
}

export function buildOutreachNotification(input: {
  sent: number;
  failed: number;
  from: string;
}): SlackMessage {
  const text =
    `*Outreach run* — ${input.sent} sent, ${input.failed} failed, from \`${escapeSlack(input.from)}\`.`;
  return { text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }] };
}
