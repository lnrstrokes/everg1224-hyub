import React, { useCallback, useEffect, useState } from 'react';
import { apiFetchJson } from '../utils/apiFetch';
import {
  Send,
  Loader2,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Users,
  Clock,
  ShieldCheck,
  Mail,
  Play,
} from 'lucide-react';

interface LeadVideo {
  title: string;
  views: number;
}

interface CleanLead {
  channelId: string;
  channelName: string;
  channelUrl: string;
  subscribers: number;
  lastThreeTotalViews: number;
  consistency: string;
  videos: LeadVideo[];
  alreadyQueued: boolean;
}

interface QueueRow {
  leadId: string;
  channelId: string;
  channelName: string;
  email: string;
  status: string;
}

interface OutreachApprovalViewProps {
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

function fmt(n: number): string {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/** Validates an email address format. */
function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

/** Returns human-readable reasons why a lead is not queued. */
function whyNotQueued(lead: CleanLead, email: string, sentToday: number, dailyCap: number): string[] {
  const reasons: string[] = [];
  const trimmed = email.trim();
  if (!trimmed) {
    reasons.push('No email address');
  } else if (!isValidEmail(trimmed)) {
    reasons.push('Invalid email format');
  }
  if (lead.alreadyQueued) {
    reasons.push('Already in queue');
  }
  if (sentToday >= dailyCap) {
    reasons.push('Daily limit reached');
  }
  return reasons;
}

/** Content guards for email drafts - block financial/legal wording. */
function hasBlockedContent(text: string): boolean {
  const lower = text.toLowerCase();
  const blocked = ['$', 'cpm', 'budget', 'unsponsored'];
  return blocked.some((kw) => lower.includes(kw));
}

/** Strips blocked words from draft text, replacing with [filtered]. */
function stripBlockedContent(text: string): string {
  const lower = text.toLowerCase();
  let result = text;
  const replacements: [string, string][] = [
    ['$', '[amount]'],
    ['cpm', '[CPM]'],
    ['budget', '[budget]'],
    ['unsponsored', '[unsponsored]'],
  ];
  for (const [find, replace] of replacements) {
    const regex = new RegExp(find, 'gi');
    result = result.replace(regex, replace);
  }
  return result;
}

export const OutreachApprovalView: React.FC<OutreachApprovalViewProps> = ({ onNotify }) => {
  const [leads, setLeads] = useState<CleanLead[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [sentToday, setSentToday] = useState(0);
  const [dailyCap, setDailyCap] = useState(5);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [emails, setEmails] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/leads');
      if (res.ok && data?.success) {
        setLeads(data.leads || []);
        setQueue(data.queue || []);
        setSentToday(data.sentToday || 0);
        setDailyCap(data.dailyCap || 5);
        setConfigured(data.configured !== false);
      } else {
        onNotify(data?.error || 'Could not load outreach leads.', 'bad');
      }
    } catch {
      onNotify('Could not reach the server.', 'bad');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const approve = async (lead: CleanLead) => {
    setApproving(lead.channelId);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/approve', {
        method: 'POST',
        body: JSON.stringify({
          channelId: lead.channelId,
          channelName: lead.channelName,
          email: emails[lead.channelId] || '',
        }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Approval failed.', 'bad');
        return;
      }
      onNotify(`${lead.channelName} added to the outreach queue.`, 'good');
      await load();
    } catch {
      onNotify('Could not reach the server.', 'bad');
    } finally {
      setApproving(null);
    }
  };

  const runNow = async (dryRun: boolean) => {
    setProcessing(true);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/process', {
        method: 'POST',
        body: JSON.stringify({ dryRun }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Processing failed.', 'bad');
        return;
      }
      onNotify(data.reason || 'Processed.', data.processed ? 'good' : 'info');
      await load();
    } catch {
      onNotify('Could not reach the server.', 'bad');
    } finally {
      setProcessing(false);
    }
  };

  const pending = queue.filter((q) => q.status === 'queued');
  const remaining = Math.max(0, dailyCap - sentToday);

  return (
    <div className="space-y-5">
      {/* Status band */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Send className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white">Outreach Approval</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Only clean, non-institutional creators appear here.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">Sent today</div>
            <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">
              {sentToday}<span className="text-slate-500 text-sm">/{dailyCap}</span>
            </div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">Remaining</div>
            <div className="text-lg font-black text-emerald-400 font-mono tabular-nums mt-0.5">{remaining}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">In queue</div>
            <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">{pending.length}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">Clean leads</div>
            <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">{leads.length}</div>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 text-[11px] px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
          <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Hard limit: 5 emails per day, with a randomised 15–45 minute gap between sends. The scheduler
            enforces both — a manual run cannot exceed them.
          </span>
        </div>

        <div className="mt-3 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => runNow(true)}
            disabled={processing}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold transition-colors"
          >
            {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Dry Run
          </button>
          <button
            type="button"
            onClick={() => runNow(false)}
            disabled={processing || remaining === 0}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors"
          >
            {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Send Next Due Email
          </button>
        </div>
      </div>

      {!configured && (
        <div className="flex items-start gap-2 text-xs px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Google Sheet is not configured. Add your Service Account JSON and Sheet ID in Settings first.</span>
        </div>
      )}

      {/* Clean leads */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 px-1">
          <Users className="w-4 h-4 text-slate-400" />
          <h3 className="text-sm font-bold text-white">Clean, Non-Institutional Creators</h3>
        </div>

        {loading && leads.length === 0 && (
          <div className="flex items-center justify-center gap-2 py-10 text-slate-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </div>
        )}

        {!loading && leads.length === 0 && configured && (
          <div className="text-center py-10 px-4 bg-slate-900/40 rounded-xl border border-slate-800">
            <Users className="w-8 h-8 text-slate-600 mx-auto mb-2" />
            <p className="text-sm text-slate-400">No clean creators yet.</p>
            <p className="text-xs text-slate-500 mt-1">
              Run a scan from AI Command, then write the results to the sheet.
            </p>
          </div>
        )}

        {leads.map((lead) => (
          <div
            key={lead.channelId}
            className="bg-slate-900/60 rounded-xl border border-slate-800 p-4 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-white truncate">{lead.channelName}</h4>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    <CheckCircle className="w-2.5 h-2.5" /> Verified Actionable
                  </span>
                  {whyNotQueued(lead, emails[lead.channelId] || '', sentToday, dailyCap).map((r, i) => (
                    <span key={i} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-semibold bg-slate-800 text-slate-300 border border-slate-700 text-xs">{r}</span>
                  ))}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
                  {fmt(lead.subscribers)} subs · {fmt(lead.lastThreeTotalViews)} views (last 3) · {lead.consistency}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <input
                  type="email"
                  value={emails[lead.channelId] || ''}
                  onChange={(e) => setEmails((p) => ({ ...p, [lead.channelId]: e.target.value }))}
                  placeholder="email (optional)"
                  className="bg-slate-950/70 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-100 w-full sm:w-44 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
                />
                <button
                  type="button"
                  onClick={() => approve(lead)}
                  disabled={approving === lead.channelId || lead.alreadyQueued}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                >
                  {approving === lead.channelId ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Mail className="w-3 h-3" />
                  )}
                  {lead.alreadyQueued ? 'Queued' : 'Approve for Outreach'}
                </button>
              </div>
            </div>

            {lead.videos.length > 0 && (
              <div className="overflow-x-auto -mx-1 px-1">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-800">
                      <th className="text-left font-medium py-1.5 pr-2">Last 3 videos</th>
                      <th className="text-right font-medium py-1.5 pl-2 whitespace-nowrap">Views</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lead.videos.map((v, i) => (
                      <tr key={i} className="border-b border-slate-800/50 last:border-0">
                        <td className="py-1.5 pr-2 text-slate-300 truncate max-w-[240px]">{v.title}</td>
                        <td className="py-1.5 pl-2 text-right text-slate-400 font-mono tabular-nums whitespace-nowrap">
                          {fmt(v.views)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Queue */}
      {queue.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-white px-1">Outreach Queue</h3>
          <div className="bg-slate-900/60 rounded-xl border border-slate-800 overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-slate-500 border-b border-slate-800">
                  <th className="text-left font-medium px-3 py-2">Channel</th>
                  <th className="text-left font-medium px-3 py-2">Email</th>
                  <th className="text-left font-medium px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((q) => (
                  <tr key={q.leadId} className="border-b border-slate-800/50 last:border-0">
                    <td className="px-3 py-2 text-slate-300 truncate max-w-[160px]">{q.channelName}</td>
                    <td className="px-3 py-2 text-slate-400 truncate max-w-[180px]">{q.email || '—'}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          q.status === 'sent'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : q.status === 'failed'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-slate-700/60 text-slate-300'
                        }`}
                      >
                        {q.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
