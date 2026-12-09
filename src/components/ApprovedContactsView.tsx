import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetchJson } from '../utils/apiFetch';
import {
  Users,
  Mail,
  MessageCircle,
  Download,
  RefreshCw,
  Loader2,
  AlertCircle,
  Search,
  CheckSquare,
  Square,
  ArrowUpDown,
  CheckCircle,
  Trash2,
} from 'lucide-react';

/**
 * Leads tab — approved contacts only.
 *
 * This app no longer sends email or drafts social outreach. It keeps the
 * approved list and exports it as CSV for the separate email-outreach PWA.
 */

interface ApprovedRow {
  leadId: string;
  channelId: string;
  channelName: string;
  email: string;
  phone: string;
  whatsappLink: string;
  videoTitle: string;
  lastThreeTotalViews: number;
  approvedAt: string;
}

type ContactFilter = 'contact' | 'email' | 'whatsapp' | 'both' | 'none';
type SortKey = 'newest' | 'oldest' | 'name_asc' | 'name_desc' | 'email';

interface ApprovedContactsViewProps {
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

function fmt(n: number): string {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const csvRows = [
    headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(','),
    ...rows.map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')),
  ].join('\n');

  const blob = new Blob([csvRows], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/[^a-zA-Z0-9_-]/g, '_') + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function hasEmail(r: ApprovedRow): boolean {
  return Boolean(r.email && r.email.trim());
}

function emailDomainType(r: ApprovedRow): 'business' | 'gmail' | 'none' {
  const email = (r.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return 'none';
  const domain = email.split('@')[1] || '';
  if (domain === 'gmail.com' || domain === 'googlemail.com') return 'gmail';
  return 'business';
}

function hasWhatsApp(r: ApprovedRow): boolean {
  return Boolean((r.whatsappLink && r.whatsappLink.trim()) || (r.phone && r.phone.trim()));
}

function whatsappHref(r: ApprovedRow): string {
  if (r.whatsappLink) return r.whatsappLink;
  const digits = (r.phone || '').replace(/[^\d]/g, '');
  return digits ? `https://wa.me/${digits}` : '';
}

/**
 * WhatsApp deep link with a pre-filled first message.
 *
 * wa.me accepts a `text` query parameter that WhatsApp preloads into the
 * composer — the user still has to press send, so this is a convenience, not
 * an automated send. The message is deliberately short and non-presumptuous:
 * it names the channel and asks whether they take sponsorships, without
 * claiming a relationship or a budget that does not exist.
 */
function whatsappPrefillHref(r: ApprovedRow): string {
  const base = whatsappHref(r);
  if (!base) return '';
  const text = `Hi ${r.channelName || 'there'} — I came across your channel and wanted to ask whether you take sponsored placements. Happy to share details if so.`;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}text=${encodeURIComponent(text)}`;
}

function matchesContact(r: ApprovedRow, filter: ContactFilter): boolean {
  const email = hasEmail(r);
  const wa = hasWhatsApp(r);
  switch (filter) {
    case 'email':
      return email;
    case 'whatsapp':
      return wa;
    case 'both':
      return email && wa;
    case 'none':
      return !email && !wa;
    case 'contact':
    default:
      return email || wa;
  }
}

export const ApprovedContactsView: React.FC<ApprovedContactsViewProps> = ({ onNotify }) => {
  const [rows, setRows] = useState<ApprovedRow[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [contactFilter, setContactFilter] = useState<ContactFilter>('contact');
  const [emailTypeFilter, setEmailTypeFilter] = useState<'all' | 'business' | 'gmail'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [removing, setRemoving] = useState<Record<string, boolean>>({});

  /**
   * Remove one lead from the approved list.
   *
   * Persists server-side (POST /api/outreach/remove deletes the sheet row), so
   * the lead does not reappear on refresh. The row is dropped from local state
   * only after the server confirms — an optimistic removal that silently failed
   * would look like it worked and then come back, which is worse than a delay.
   */
  const removeLead = useCallback(
    async (r: ApprovedRow) => {
      if (!r.leadId) {
        onNotify('This lead has no ID, so it cannot be removed. Refresh and try again.', 'bad');
        return;
      }
      if (!window.confirm(`Remove ${r.channelName || 'this lead'} from the approved list?`)) return;

      setRemoving((p) => ({ ...p, [r.leadId]: true }));
      try {
        const { res, data } = await apiFetchJson('/api/outreach/remove', {
          method: 'POST',
          body: JSON.stringify({ leadId: r.leadId }),
        });
        if (res.ok && data?.success) {
          setRows((prev) => prev.filter((x) => x.leadId !== r.leadId));
          setSelected((prev) => {
            const next = { ...prev };
            delete next[r.leadId];
            return next;
          });
          onNotify(`${r.channelName || 'Lead'} removed from the approved list.`, 'good');
        } else {
          onNotify(data?.error || 'Could not remove that lead.', 'bad');
        }
      } catch {
        onNotify('Could not reach the server.', 'bad');
      } finally {
        setRemoving((p) => {
          const next = { ...p };
          delete next[r.leadId];
          return next;
        });
      }
    },
    [onNotify]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { res, data } = await apiFetchJson('/api/outreach/leads');
      if (res.ok && data?.success) {
        setRows(Array.isArray(data.queue) ? data.queue : []);
        setConfigured(data.configured !== false);
      } else {
        onNotify(data?.error || 'Could not load approved leads.', 'bad');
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    // The approved tab is a contact list, not a channel list. A lead with no
    // email, phone or WhatsApp cannot be actioned from here, so it is excluded
    // from the default view rather than shown as a dead row. The 'none' filter
    // still exposes them, with the reason, so nothing is silently hidden.
    const list = rows.filter((r) => {
      if (!matchesContact(r, contactFilter)) return false;
      if (emailTypeFilter !== 'all') {
        if (emailDomainType(r) !== emailTypeFilter) return false;
      }
      if (!q) return true;
      return (
        r.channelName.toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q) ||
        (r.channelId || '').toLowerCase().includes(q)
      );
    });

    switch (sortKey) {
      case 'oldest':
        return list.sort((a, b) => (a.approvedAt || '').localeCompare(b.approvedAt || ''));
      case 'name_asc':
        return list.sort((a, b) => a.channelName.localeCompare(b.channelName));
      case 'name_desc':
        return list.sort((a, b) => b.channelName.localeCompare(a.channelName));
      case 'email':
        return list.sort((a, b) => (a.email || 'zzz').localeCompare(b.email || 'zzz'));
      case 'newest':
      default:
        return list.sort((a, b) => (b.approvedAt || '').localeCompare(a.approvedAt || ''));
    }
  }, [rows, search, contactFilter, sortKey]);

  const emailCount = rows.filter(hasEmail).length;
  const whatsappCount = rows.filter(hasWhatsApp).length;
  const bothCount = rows.filter((r) => hasEmail(r) && hasWhatsApp(r)).length;
  const missingContactCount = rows.filter((r) => !hasEmail(r) && !hasWhatsApp(r)).length;

  const selectedRows = filtered.filter((r) => selected[r.leadId]);
  const allSelected = filtered.length > 0 && filtered.every((r) => selected[r.leadId]);

  const exportRows = (targets: ApprovedRow[], label: string) => {
    if (!targets.length) {
      onNotify('Nothing to export with the current filter.', 'info');
      return;
    }
    const headers = [
      'Channel Name',
      'Channel ID',
      'Email',
      'Phone',
      'WhatsApp Link',
      'Last 3 Uploads Views',
      'Reference Video Title',
      'Approved At (UTC)',
    ];
    const csv = targets.map((r) => [
      r.channelName,
      r.channelId,
      r.email,
      r.phone,
      whatsappHref(r),
      r.lastThreeTotalViews,
      r.videoTitle,
      r.approvedAt,
    ]);
    downloadCsv(`approved_leads_${label}`, headers, csv);
    onNotify(`Downloaded ${targets.length} approved lead${targets.length === 1 ? '' : 's'} as CSV.`, 'good');
  };

  return (
    <div className="space-y-5">
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Users className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white">Approved Leads</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Approved contacts with an email or WhatsApp number. Download the CSV and import it into your email
                outreach app — nothing is emailed from here.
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
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">Approved</div>
            <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">{rows.length}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">With email</div>
            <div className="text-lg font-black text-emerald-400 font-mono tabular-nums mt-0.5">{emailCount}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">With WhatsApp</div>
            <div className="text-lg font-black text-emerald-400 font-mono tabular-nums mt-0.5">{whatsappCount}</div>
          </div>
          <div className="bg-slate-950/60 rounded-lg border border-slate-800 p-3">
            <div className="text-[10px] text-slate-400 uppercase tracking-wide">No contact</div>
            <div className="text-lg font-black text-amber-300 font-mono tabular-nums mt-0.5">{missingContactCount}</div>
          </div>
        </div>

        {!configured && (
          <div className="mt-3 flex items-start gap-2 text-[11px] px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>Google Sheet is not configured. Add the Service Account JSON and Sheet ID in Settings first.</span>
          </div>
        )}
      </div>

      {/* Filters + export */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search channel, email or phone..."
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <label className="flex items-center gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-2.5 py-2">
            <span className="text-[10px] uppercase tracking-wide text-slate-400 shrink-0">Contact</span>
            <select
              value={contactFilter}
              onChange={(e) => setContactFilter(e.target.value as ContactFilter)}
              className="bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="contact" className="bg-slate-900">Has email or WhatsApp</option>
              <option value="email" className="bg-slate-900">Email only</option>
              <option value="whatsapp" className="bg-slate-900">WhatsApp only</option>
              <option value="both" className="bg-slate-900">Email + WhatsApp</option>
              <option value="none" className="bg-slate-900">No contact details</option>
            </select>
          </label>

          <label className="flex items-center gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-2.5 py-2">
            <span className="text-[10px] uppercase tracking-wide text-slate-400 shrink-0">Email type</span>
            <select
              value={emailTypeFilter}
              onChange={(e) => setEmailTypeFilter(e.target.value as any)}
              className="bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="all" className="bg-slate-900">All</option>
              <option value="business" className="bg-slate-900">Business domain</option>
              <option value="gmail" className="bg-slate-900">Gmail</option>
            </select>
          </label>

          <label className="flex items-center gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-2.5 py-2">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="newest" className="bg-slate-900">Newest approved</option>
              <option value="oldest" className="bg-slate-900">Oldest approved</option>
              <option value="name_asc" className="bg-slate-900">Name A → Z</option>
              <option value="name_desc" className="bg-slate-900">Name Z → A</option>
              <option value="email" className="bg-slate-900">Email</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (allSelected) {
                setSelected({});
              } else {
                const next: Record<string, boolean> = { ...selected };
                filtered.forEach((r) => (next[r.leadId] = true));
                setSelected(next);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-xs font-semibold text-slate-200 border border-slate-800 transition-colors"
          >
            {allSelected ? <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> : <Square className="w-3.5 h-3.5" />}
            {allSelected ? 'Deselect all' : `Select all (${filtered.length})`}
          </button>

          <span className="text-[11px] text-slate-500">
            {filtered.length} matching · {selectedRows.length} selected
          </span>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={() => exportRows(selectedRows.length ? selectedRows : filtered, 'selected')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export {selectedRows.length ? `${selectedRows.length} selected` : 'filtered'} CSV
            </button>
            <button
              type="button"
              onClick={() => exportRows(rows.filter(hasEmail), 'email_list')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
            >
              <Mail className="w-3.5 h-3.5" /> Email list
            </button>
            <button
              type="button"
              onClick={() => exportRows(rows.filter(hasWhatsApp), 'whatsapp_list')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp list
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          {bothCount} approved lead{bothCount === 1 ? '' : 's'} have both an email and a WhatsApp number.
        </p>
      </div>

      {loading && rows.length === 0 && (
        <div className="flex items-center justify-center gap-2 py-10 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading approved leads…
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-10 text-center">
          <Users className="w-8 h-8 text-slate-600 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-white">
            {rows.length === 0 ? 'No approved leads yet' : 'No approved leads match this filter'}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {rows.length === 0
              ? 'Approve clean creators in the Approve Leads tab (with an email or WhatsApp number), then export them here.'
              : 'Change the contact filter or clear the search to see more.'}
          </p>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-3 w-10" />
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">WhatsApp / Phone</th>
                  <th className="py-3 px-4">Last 3 Uploads</th>
                  <th className="py-3 px-4">Approved</th>
                  <th className="py-3 px-3 w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {filtered.map((r) => {
                  const isSelected = Boolean(selected[r.leadId]);
                  const wa = whatsappHref(r);
                  return (
                    <tr key={r.leadId || `${r.channelId}-${r.approvedAt}`} className={isSelected ? 'bg-blue-950/30' : 'hover:bg-slate-800/30'}>
                      <td className="py-3.5 px-3">
                        <button
                          type="button"
                          onClick={() => setSelected((p) => ({ ...p, [r.leadId]: !p[r.leadId] }))}
                          className="text-slate-400 hover:text-white"
                          aria-label={`Select ${r.channelName}`}
                        >
                          {isSelected ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 min-w-[180px]">
                        <div className="font-bold text-white">{r.channelName || 'Unnamed channel'}</div>
                        <div className="text-[11px] text-slate-400 font-mono truncate max-w-[220px]">{r.channelId}</div>
                        {!hasEmail(r) && !hasWhatsApp(r) && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                            <AlertCircle className="w-2.5 h-2.5 shrink-0" />
                            Excluded from outreach: no email, phone or WhatsApp on record
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {hasEmail(r) ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 break-all">
                            <Mail className="w-3 h-3 shrink-0" /> {r.email}
                            <span className={`ml-1 px-1 rounded text-[9px] font-bold ${
                              emailDomainType(r) === 'gmail'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-blue-500/20 text-blue-300'
                            }`}>
                              {emailDomainType(r) === 'gmail' ? 'Gmail' : 'Business'}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {wa ? (
                          <a
                            href={whatsappPrefillHref(r)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open WhatsApp with a pre-filled message"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 hover:bg-cyan-500/20 transition-colors"
                          >
                            <MessageCircle className="w-3 h-3 shrink-0" /> {r.phone || 'Open WhatsApp'}
                          </a>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-300 font-mono tabular-nums whitespace-nowrap">
                        {fmt(r.lastThreeTotalViews)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-400 whitespace-nowrap">
                        {r.approvedAt ? new Date(r.approvedAt).toLocaleDateString() : '—'}
                        <CheckCircle className="inline w-3 h-3 text-emerald-500 ml-1.5" />
                      </td>
                      <td className="py-3.5 px-3">
                        <button
                          type="button"
                          onClick={() => removeLead(r)}
                          disabled={Boolean(removing[r.leadId])}
                          title="Remove from the approved list"
                          aria-label={`Remove ${r.channelName}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40"
                        >
                          {removing[r.leadId] ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
