import { Lead, Mention } from '../types';

export type DataQualityLevel = 'info' | 'warn' | 'error';

export interface DataQualityWarning {
  level: DataQualityLevel;
  message: string;
}

/**
 * Builds an honest list of data-quality warnings from the captured dataset.
 * Missing values are reported as gaps, never as zeros. No financial claims.
 */
export function buildDataQualityWarnings(leads: Lead[], mentions: Mention[]): DataQualityWarning[] {
  const warnings: DataQualityWarning[] = [];

  if (leads.length === 0 && mentions.length === 0) {
    warnings.push({ level: 'info', message: 'No data captured yet. Run a fresh YouTube search to populate the dataset.' });
    return warnings;
  }

  const hiddenSubs = leads.filter((l) => !l.subscribers || l.subscribers <= 0).length;
  if (hiddenSubs > 0) {
    warnings.push({
      level: 'warn',
      message: `${hiddenSubs} channel(s) have a hidden or missing subscriber count. Shown as n/a, not zero.`,
    });
  }

  const missingViews = mentions.filter((m) => !m.viewCount || m.viewCount <= 0).length;
  if (missingViews > 0) {
    warnings.push({
      level: 'warn',
      message: `${missingViews} video(s) are missing a view count. They are excluded from view totals, not counted as zero.`,
    });
  }

  const unknownEvidence = mentions.filter((m) => {
    const s = m.evidenceStatus;
    return !s || s === 'UNKNOWN' || s === 'NEEDS REVIEW';
  }).length;
  if (unknownEvidence > 0) {
    warnings.push({
      level: 'warn',
      message: `${unknownEvidence} video(s) have UNKNOWN or NEEDS REVIEW evidence status (text not retrieved or unverified). They are not treated as clean, and none are auto-promoted to VERIFIED.`,
    });
  }

  const noEmail = leads.filter((l) => !l.email).length;
  if (noEmail > 0 && leads.length > 0) {
    warnings.push({
      level: 'info',
      message: `${noEmail} of ${leads.length} channel(s) have no email on file. Contact availability is unknown for those.`,
    });
  }

  // Data discrepancy: channels in mentions vs leads.
  const mentionChannels = new Set(mentions.map((m) => (m.channelId || m.channelName || '').trim().toLowerCase()).filter(Boolean));
  const leadChannels = new Set(leads.map((l) => (l.id || l.channelName || '').trim().toLowerCase()).filter(Boolean));
  const mentionsNotInLeads = Array.from(mentionChannels).filter((k) => !leadChannels.has(k)).length;
  if (mentionsNotInLeads > 0) {
    warnings.push({
      level: 'info',
      message: `${mentionsNotInLeads} channel(s) appear in videos but not in the channel pool (lead enrichment may be incomplete).`,
    });
  }

  const needsManual = mentions.filter((m) => (m.brand || '').includes('Needs Manual Verification')).length;
  if (needsManual > 0) {
    warnings.push({
      level: 'warn',
      message: `${needsManual} brand detection(s) are flagged [Needs Manual Verification]. Verify before pitching.`,
    });
  }

  if (mentions.length > 0 && mentions.length < 10) {
    warnings.push({
      level: 'info',
      message: `Small sample: only ${mentions.length} video(s) captured. Widen the search for stronger evidence.`,
    });
  }

  const institutional = mentions.filter((m) => {
    const name = (m.channelName || '').toLowerCase();
    return /institutional|official|news|government/i.test(name);
  }).length;
  if (institutional > 0) {
    warnings.push({
      level: 'info',
      message: `${institutional} video(s) may come from institutional channels and are excluded from actionable clean inventory.`,
    });
  }

  if (warnings.length === 0) {
    warnings.push({ level: 'info', message: 'No data-quality issues detected in the current dataset.' });
  }

  return warnings;
}
