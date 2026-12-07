import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetchJson } from '../utils/apiFetch';
import {
  Loader2,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Users,
  Mail,
  MessageCircle,
  Trash2,
  ArrowUpDown,
  Inbox,
  ListChecks,
} from 'lucide-react';

/**
 * Lead approval.
 *
 * Approving adds a clean creator to the Outreach_Queue tab, which the Leads tab
 * exports as CSV. There is deliberately no send button: email outreach lives in
 * a separate PWA, and this app must never email anyone.
 */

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
  email?: string;
  phone?: string;
}

interface QueueRow {
  leadId: string;
  channelId: string;
  channelName: string;
  email: string;
  phone: string;
  whatsappLink: string;
  approvedAt?: string;
  status: string;
}

interface OutreachApprovalViewProps {
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

type SortKey = 'approved_desc' | 'approved_asc' | 'name_asc' | 'name_desc' | 'email';

function fmt(n: number): string {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

/** Blocks an approval that would produce a lead with no usable contact. */
function contactProblem(email: string, phone: string): string | null {
  const e = email.trim();
  const p = phone.trim();
  if (!e && !p) return 'Add an email or a WhatsApp number';
  if (e && !isValidEmail(e)) return 'Email format looks wrong';
  return null;
}

export const OutreachApprovalView: React.FC<OutreachApprovalViewProps> = ({ onNotify }) => {
  const [leads, setLeads] = useState<CleanLead[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState<string | null>(null);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [phones, setPhones] = useState<Record<string, string>>({});

  const [tab, setTab] = useState<'pending' | 'approved'>('pending');
  const [selectedPending, setSelectedPending] = useState<Record<string, boolean>>({});
  const [selectedApproved, setSelectedApproved] = useState<Record<string, boolean>>({});
  const [sortKey, setSortKey] = useState<SortKey>('approved_desc');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/leads');
      if (res.ok && data?.success) {
        const incoming: CleanLead[] = data.leads || [];
        setLeads(incoming);
        setQueue(data.queue || []);
        setConfigured(data.configured !== false);
        // Prefill any contact detail that already exists in Analytics.
        setEmails((prev) => {
          const next = { ...prev };
          incoming.forEach((l) => {
            if (!next[l.channelId] && l.email) next[l.channelId] = l.email;
          });
          return next;
        });
        setPhones((prev) => {
          const next = { ...prev };
          incoming.forEach((l) => {
            if (!next[l.channelId] && l.phone) next[l.channelId] = l.phone;
          });
          return next;
        });
      } else {
        onNotify(data?.error || 'Could not load leads.', 'bad');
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
    const email = emails[lead.channelId] || '';
    const phone = phones[lead.channelId] || '';
    const problem = contactProblem(email, phone);
    if (problem) {
      onNotify(problem, 'info');
      return;
    }
    setApproving(lead.channelId);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/approve', {
        method: 'POST',
        body: JSON.stringify({
          channelId: lead.channelId,
          channelName: lead.channelName,
          email,
          phone,
        }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Approval failed.', 'bad');
        return;
      }
      onNotify(`${lead.channelName} approved. Export it from the Leads tab.`, 'good');
      setSelectedPending((p) => {
        const next = { ...p };
        delete next[lead.channelId];
        return next;
      });
      await load();
    } catch {
      onNotify('Could not reach the server.', 'bad');
    } finally {
      setApproving(null);
    }
  };

  const bulkApprove = async () => {
    const selected = leads.filter((l) => selectedPending[l.channelId] && !l.alreadyQueued);
    if (!selected.length) {
      onNotify('Select at least one lead first.', 'info');
      return;
    }

    const rejected: string[] = [];
    const payload = selected.filter((l) => {
      const problem = contactProblem(emails[l.channelId] || '', phones[l.channelId] || '');
      if (problem) rejected.push(l.channelName);
      return !problem;
    });
    if (!payload.length) {
      onNotify('Add an email or WhatsApp number to at least one selected lead first.', 'info');
      return;
    }

    setBulkBusy(true);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/bulk-approve', {
        method: 'POST',
        body: JSON.stringify({
          leads: payload.map((l) => ({
            channelId: l.channelId,
            channelName: l.channelName,
            email: emails[l.channelId] || '',
            phone: phones[l.channelId] || '',
          })),
        }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Bulk approval failed.', 'bad');
        return;
      }
      const approvedCount = (data.approved || []).length;
      const failedCount = (data.failed || []).length;
      if (approvedCount && (failedCount || rejected.length)) {
        onNotify(
          `Approved ${approvedCount} — skipped ${failedCount + rejected.length} (missing contact or already approved).`,
          'info'
        );
      } else if (approvedCount) {
        onNotify(`Approved ${approvedCount} lead${approvedCount === 1 ? '' : 's'}.`, 'good');
      } else {
        onNotify(data.failed?.[0]?.error || 'No leads were approved.', 'bad');
      }
      setSelectedPending({});
      await load();
    } catch {
      onNotify('Could not reach the server.', 'bad');
    } finally {
      setBulkBusy(false);
    }
  };

  const removeOne = async (leadId: string) => {
    setRemoving(leadId);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/remove', {
        method: 'POST',
        body: JSON.stringify({ leadId }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Could not delete that lead.', 'bad');
        return;
      }
      setSelectedApproved((p) => {
        const next = { ...p };
        delete next[leadId];
        return next;
      });
      onNotify('Removed from the approved list.', 'good');
      await load();
    } catch {
      onNotify('Could not reach the server.', 'bad');
    } finally {
      setRemoving(null);
    }
  };

  const bulkRemove = async () => {
    const ids = queue.filter((q) => selectedApproved[q.leadId]).map((q) => q.leadId);
    if (!ids.length) {
      onNotify('Select at least one approved lead first.', 'info');
      return;
    }
    if (!window.confirm(`Delete ${ids.length} approved lead(s)?`)) return;
    setBulkBusy(true);
    try {
      let removed = 0;
      for (const leadId of ids) {
        try {
          const { res, data } = await apiFetchJson('/api/outreach/remove', {
            method: 'POST',
            body: JSON.stringify({ leadId }),
          });
          if (res.ok && data?.success) removed += 1;
        } catch {
          // keep going: one failure must not block the rest
        }
      }
      setSelectedApproved({});
      onNotify(
        removed === ids.length ? `Deleted ${removed} approved lead(s).` : `Deleted ${removed} of ${ids.length}.`,
        removed ? 'good' : 'bad'
      );
      await load();
    } finally {
      setBulkBusy(false);
    }
  };

  const selectablePending = leads.filter((l) => !l.alreadyQueued);

  const approvedSorted = useMemo(() => {
    const rows = [...queue];
    switch (sortKey) {
      case 'approved_asc':
        return rows.sort((a, b) => (a.approvedAt || '').localeCompare(b.approvedAt || ''));
      case 'name_asc':
        return rows.sort((a, b) => a.channelName.localeCompare(b.channelName));
      case 'name_desc':
        return rows.sort((a, b) => b.channelName.localeCompare(a.channelName));
      case 'email':
        return rows.sort((a, b) => (a.email || 'zzz').localeCompare(b.email || 'zzz'));
      case 'approved_desc':
      default:
        return rows.sort((a, b) => (b.approvedAt || '').localeCompare(a.approvedAt || ''));
    }
  }, [queue, sortKey]);

  const allPendingSelected =
    selectablePending.length > 0 && selectablePending.every((l) => selectedPending[l.channelId]);
  const selectedPendingCount = selectablePending.filter((l) => selectedPending[l.channelId]).length;
  const allApprovedSelected = queue.length > 0 && queue.every((q) => selectedApproved[q.leadId]);
  const selectedApprovedCount = queue.filter((q) => selectedApproved[q.leadId]).length;

  const withEmailCount = queue.filter((q) => Boolean(q.email)).length;
  const withWhatsAppCount = queue.filter((q) => Boolean(q.whatsappLink || q.phone)).length;

  return (
    <div className="space-y-5">
      {/* Status band */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <ListChecks className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white">Lead Approval</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Approve clean, non-institutional creators with a contact. Approved leads appear in the Leads tab
                for CSV export — no email is sent from this app.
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
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">Clean leads</div>
            <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">{selectablePending.length}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">Approved</div>
            <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">{queue.length}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">With email</div>
            <div className="text-lg font-black text-emerald-400 font-mono tabular-nums mt-0.5">{withEmailCount}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">With WhatsApp</div>
            <div className="text-lg font-black text-emerald-400 font-mono tabular-nums mt-0.5">{withWhatsAppCount}</div>
          </div>
        </div>
      </div>

      {!configured && (
        <div className="flex items-start gap-2 text-xs px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Google Sheet is not configured. Add your Service Account JSON and Sheet ID in Settings first.</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('pending')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
            tab === 'pending'
              ? 'bg-blue-600 text-white border-blue-500'
              : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> Clean leads ({selectablePending.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('approved')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
            tab === 'approved'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
          }`}
        >
          <Inbox className="w-3.5 h-3.5" /> Approved ({queue.length})
        </button>
      </div>

      {tab === 'pending' && (
        <div className="space-y-2.5">
          {/* Bulk toolbar */}
          <div className="bg-slate-900/60 rounded-xl border border-slate-800 p-3 space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={allPendingSelected}
                  onChange={(e) => {
                    const next: Record<string, boolean> = {};
                    if (e.target.checked) selectablePending.forEach((l) => (next[l.channelId] = true));
                    setSelectedPending(next);
                  }}
                  className="w-4 h-4 rounded border-slate-600 bg-slate-950 text-blue-500"
                />
                Select all
              </label>
              <span className="text-[11px] text-slate-500">{selectedPendingCount} selected</span>
            </div>

            <button
              type="button"
              onClick={bulkApprove}
              disabled={bulkBusy || selectedPendingCount === 0}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors"
            >
              {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
              Approve {selectedPendingCount || ''} selected
            </button>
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
              className={`bg-slate-900/60 rounded-xl border p-4 space-y-3 ${
                selectedPending[lead.channelId] ? 'border-blue-500/50' : 'border-slate-800'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedPending[lead.channelId])}
                    disabled={lead.alreadyQueued}
                    onChange={(e) =>
                      setSelectedPending((p) => ({ ...p, [lead.channelId]: e.target.checked }))
                    }
                    className="w-4 h-4 mt-0.5 rounded border-slate-600 bg-slate-950 text-blue-500 disabled:opacity-30"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-white truncate">{lead.channelName}</h4>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        <CheckCircle className="w-2.5 h-2.5" /> Verified Actionable
                      </span>
                      {lead.alreadyQueued && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                          Already approved
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
                      {fmt(lead.subscribers)} subs · {fmt(lead.lastThreeTotalViews)} views (last 3) · {lead.consistency}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  <input
                    type="email"
                    value={emails[lead.channelId] || ''}
                    onChange={(e) => setEmails((p) => ({ ...p, [lead.channelId]: e.target.value }))}
                    placeholder="email"
                    className="bg-slate-950/70 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-100 w-full sm:w-40 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
                  />
                  <input
                    type="tel"
                    value={phones[lead.channelId] || ''}
                    onChange={(e) => setPhones((p) => ({ ...p, [lead.channelId]: e.target.value }))}
                    placeholder="WhatsApp number"
                    className="bg-slate-950/70 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-100 w-full sm:w-36 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
                  />
                  <button
                    type="button"
                    onClick={() => approve(lead)}
                    disabled={approving === lead.channelId || lead.alreadyQueued}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                  >
                    {approving === lead.channelId ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : lead.alreadyQueued ? (
                      <CheckCircle className="w-3 h-3" />
                    ) : (
                      <Mail className="w-3 h-3" />
                    )}
                    {lead.alreadyQueued ? 'Approved' : 'Approve'}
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
      )}

      {tab === 'approved' && (
        <div className="space-y-2.5">
          <div className="bg-slate-900/60 rounded-xl border border-slate-800 p-3 space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={allApprovedSelected}
                  onChange={(e) => {
                    const next: Record<string, boolean> = {};
                    if (e.target.checked) queue.forEach((q) => (next[q.leadId] = true));
                    setSelectedApproved(next);
                  }}
                  className="w-4 h-4 rounded border-slate-600 bg-slate-950 text-emerald-500"
                />
                Select all
              </label>
              <span className="text-[11px] text-slate-500">{selectedApprovedCount} selected</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <label className="flex items-center gap-1.5 flex-1 rounded-lg bg-slate-950/70 border border-slate-700 px-2.5 py-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  className="bg-transparent text-[11px] text-slate-200 w-full focus:outline-none"
                >
                  <option value="approved_desc" className="bg-slate-900">Newest approved first</option>
                  <option value="approved_asc" className="bg-slate-900">Oldest approved first</option>
                  <option value="name_asc" className="bg-slate-900">Name A → Z</option>
                  <option value="name_desc" className="bg-slate-900">Name Z → A</option>
                  <option value="email" className="bg-slate-900">Email</option>
                </select>
              </label>
              <button
                type="button"
                onClick={bulkRemove}
                disabled={bulkBusy || selectedApprovedCount === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 disabled:opacity-40 text-xs font-semibold transition-colors"
              >
                {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Delete {selectedApprovedCount || ''} selected
              </button>
            </div>
          </div>

          {queue.length === 0 ? (
            <div className="text-center py-10 px-4 bg-slate-900/40 rounded-xl border border-slate-800">
              <Inbox className="w-8 h-8 text-slate-600 mx-auto mb-2" />
              <p className="text-sm text-slate-400">Nothing approved yet.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {approvedSorted.map((q) => (
                <div
                  key={q.leadId}
                  className={`bg-slate-900/60 rounded-xl border p-3 flex items-start gap-2.5 ${
                    selectedApproved[q.leadId] ? 'border-emerald-500/50' : 'border-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(selectedApproved[q.leadId])}
                    onChange={(e) =>
                      setSelectedApproved((p) => ({ ...p, [q.leadId]: e.target.checked }))
                    }
                    className="w-4 h-4 mt-0.5 rounded border-slate-600 bg-slate-950 text-emerald-500"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white truncate">{q.channelName}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300">
                        Approved
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {q.email || 'No email'}
                      {q.phone ? ` · ${q.phone}` : ''}
                      {q.approvedAt ? ` · approved ${new Date(q.approvedAt).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeOne(q.leadId)}
                    disabled={removing === q.leadId}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-rose-600/20 hover:text-rose-400 text-slate-400 border border-slate-700 transition-colors shrink-0"
                    title="Delete from approved list"
                  >
                    {removing === q.leadId ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
