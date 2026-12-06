/**
 * Deterministic fact-check for uploaded reports and generated images.
 *
 * A critic uploading a report is the one case where a wrong number destroys
 * credibility, so this file never asks a model for a verdict. The sheet is the
 * only source of truth: every figure parsed out of the document or read off the
 * image is compared against the numbers the Analytics tab actually holds, and
 * a figure that cannot be checked is reported as unchecked — never as clean.
 *
 * Image text is produced by OCR, so it is treated as a *source of claims*, not
 * as evidence: an invented number in a transcription becomes a discrepancy
 * against the sheet instead of a passing check.
 */

export interface CanonicalChannel {
  channelId: string;
  channelName: string;
  subscribers: number;
  channelTotalViews: number;
  lastThreeTotalViews: number;
  lastThreeMedianViews: number;
  videoViews: number[];
  institutional: boolean;
  actionableClean: boolean;
}

export interface CanonicalFacts {
  tab: string;
  channels: CanonicalChannel[];
  channelCount: number;
  institutionalCount: number;
  actionableCleanCount: number;
  actionableCleanViews: number;
  totalSnapshotViews: number;
  medianOfMedians: number;
}

export type FactCheckVerdict = 'clean' | 'discrepancies' | 'unverifiable';

export type FactCheckKind = 'channel_value' | 'metric_value' | 'percentage' | 'image_value';

export interface FactCheckFinding {
  kind: FactCheckKind;
  source: 'text' | 'image';
  /** Line number in the report, or the image label. */
  location: string;
  /** Exactly what the document/image claims. */
  reportValue: string;
  /** What the sheet holds instead. */
  sheetValue: string;
  channelName?: string;
}

export interface FactCheckResult {
  verdict: FactCheckVerdict;
  verified: number;
  unchecked: number;
  findings: FactCheckFinding[];
  facts: {
    tab: string;
    channels: number;
    institutionalChannels: number;
    actionableCleanChannels: number;
    actionableCleanViews: number;
    totalSnapshotViews: number;
    medianOfMedians: number;
  };
  notes: string[];
}

export interface FactCheckInput {
  text?: string;
  imageText?: string;
}

function num(value: unknown): number {
  const cleaned = String(value ?? '').replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function median(values: number[]): number {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!clean.length) return 0;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : Math.round((clean[mid - 1] + clean[mid]) / 2);
}

/** Builds the canonical facts from the Analytics rows. */
export function buildCanonicalFacts(
  rows: Record<string, string>[],
  tab = 'Analytics'
): CanonicalFacts {
  const channels: CanonicalChannel[] = rows
    .map((r) => ({
      channelId: String(r.Channel_ID || '').trim(),
      channelName: String(r.Channel_Name || '').trim(),
      subscribers: num(r.Subscribers),
      channelTotalViews: num(r.Channel_Total_Views),
      lastThreeTotalViews: num(r.Last_3_Total_Views),
      lastThreeMedianViews: num(r.Last_3_Median_Views),
      videoViews: [r.Last_3_Video_1_Views, r.Last_3_Video_2_Views, r.Last_3_Video_3_Views]
        .map(num)
        .filter((v) => v > 0),
      institutional: String(r.Is_Institutional).toUpperCase() === 'TRUE',
      actionableClean: String(r.Actionable_Clean).toUpperCase() === 'TRUE',
    }))
    .filter((c) => c.channelName || c.channelId);

  const clean = channels.filter((c) => !c.institutional);

  return {
    tab,
    channels,
    channelCount: channels.length,
    institutionalCount: channels.length - clean.length,
    actionableCleanCount: channels.filter((c) => c.actionableClean).length,
    actionableCleanViews: clean.reduce((acc, c) => acc + c.lastThreeTotalViews, 0),
    totalSnapshotViews: channels.reduce((acc, c) => acc + c.lastThreeTotalViews, 0),
    medianOfMedians: median(channels.map((c) => c.lastThreeMedianViews)),
  };
}

/* -------------------------------------------------------------------------- */
/* Parsing                                                                     */
/* -------------------------------------------------------------------------- */

const ISO_DATE = /\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g;
const URL_TOKEN = /https?:\/\/\S+/gi;
const ID_TOKEN = /\b(?:UC|l-)[A-Za-z0-9_-]{4,}\b/gi;
const CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;

/** Removes timestamps, urls and ids so they cannot be read as metrics. */
function stripNoise(line: string): string {
  return line
    .replace(ISO_DATE, ' ')
    .replace(URL_TOKEN, ' ')
    .replace(ID_TOKEN, ' ')
    .replace(CLOCK, ' ');
}

interface NumberClaim {
  raw: string;
  value: number;
  percent: boolean;
}

const NUMBER_RE = /(\d[\d,]*(?:\.\d+)?)\s*(%|K|k|M|m|B|b)?\b/g;

function parseNumbers(line: string): NumberClaim[] {
  const claims: NumberClaim[] = [];
  NUMBER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = NUMBER_RE.exec(line))) {
    const base = Number(match[1].replace(/,/g, ''));
    if (!Number.isFinite(base)) continue;
    const suffix = (match[2] || '').toLowerCase();
    const percent = suffix === '%';
    const multiplier = suffix === 'k' ? 1e3 : suffix === 'm' ? 1e6 : suffix === 'b' ? 1e9 : 1;
    const value = base * multiplier;

    // A bare four-digit number in 1900–2100 is a year, not a metric.
    const isBareInteger = !match[2] && !match[1].includes(',') && !match[1].includes('.');
    if (!percent && isBareInteger && value >= 1900 && value <= 2100) continue;

    claims.push({ raw: percent ? `${match[1]}%` : match[0].trim(), value, percent });
  }
  return claims;
}

const METRIC_KEYWORD =
  /(view|subscriber|median|channel|video|snapshot|scan|institutional|clean|consisten|total)/i;

function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

/** Every value a channel's row legitimately supports. */
function channelValues(channel: CanonicalChannel): Set<number> {
  return new Set<number>([
    channel.subscribers,
    channel.channelTotalViews,
    channel.lastThreeTotalViews,
    channel.lastThreeMedianViews,
    ...channel.videoViews,
  ]);
}

function factsValues(facts: CanonicalFacts): Set<number> {
  const values = new Set<number>([
    facts.channelCount,
    facts.institutionalCount,
    facts.actionableCleanCount,
    facts.actionableCleanViews,
    facts.totalSnapshotViews,
    facts.medianOfMedians,
  ]);
  for (const channel of facts.channels) {
    for (const value of channelValues(channel)) values.add(value);
  }
  values.delete(0);
  return values;
}

/** Percentages a report of this sheet can legitimately quote. */
function allowedPercentages(facts: CanonicalFacts): Set<string> {
  const allowed = new Set<string>(['100', '100.0', '0', '0.0']);
  const total = facts.totalSnapshotViews;
  if (total > 0) {
    for (const channel of facts.channels) {
      const share = (channel.lastThreeTotalViews / total) * 100;
      allowed.add(share.toFixed(1));
      allowed.add(String(Math.round(share)));
    }
  }
  return allowed;
}

function expectedForChannel(channel: CanonicalChannel): string {
  return `views=${channel.lastThreeTotalViews.toLocaleString('en-US')} (${formatCompact(
    channel.lastThreeTotalViews
  )}), median=${channel.lastThreeMedianViews.toLocaleString('en-US')} (${formatCompact(
    channel.lastThreeMedianViews
  )}), subscribers=${channel.subscribers.toLocaleString('en-US')}`;
}

function findChannel(line: string, facts: CanonicalFacts): CanonicalChannel | null {
  const lower = line.toLowerCase();
  const byName = [...facts.channels]
    .filter((c) => c.channelName.length >= 4)
    .sort((a, b) => b.channelName.length - a.channelName.length)
    .find((c) => lower.includes(c.channelName.toLowerCase()));
  if (byName) return byName;
  const byId = facts.channels.find((c) => c.channelId && lower.includes(c.channelId.toLowerCase()));
  return byId || null;
}

/* -------------------------------------------------------------------------- */
/* Check                                                                       */
/* -------------------------------------------------------------------------- */

export function runFactCheck(facts: CanonicalFacts, input: FactCheckInput): FactCheckResult {
  const findings: FactCheckFinding[] = [];
  const seen = new Set<string>();
  const notes: string[] = [];
  let verified = 0;
  let unchecked = 0;

  const addFinding = (finding: FactCheckFinding) => {
    const key = `${finding.kind}|${finding.source}|${finding.reportValue}|${finding.channelName || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(finding);
  };

  const factsSummary = {
    tab: facts.tab,
    channels: facts.channelCount,
    institutionalChannels: facts.institutionalCount,
    actionableCleanChannels: facts.actionableCleanCount,
    actionableCleanViews: facts.actionableCleanViews,
    totalSnapshotViews: facts.totalSnapshotViews,
    medianOfMedians: facts.medianOfMedians,
  };

  const empty = (reason: string): FactCheckResult => ({
    verdict: 'unverifiable',
    verified: 0,
    unchecked: 0,
    findings: [],
    facts: factsSummary,
    notes: [reason],
  });

  if (!facts.channels.length) {
    return empty(
      `The ${facts.tab} tab has no channel rows, so nothing can be verified. An empty sheet never produces a clean verdict.`
    );
  }

  const text = typeof input.text === 'string' ? input.text : '';
  if (!text.trim() && !(input.imageText || '').trim()) {
    return empty('No report text or image text was supplied, so there was nothing to check.');
  }

  const values = factsValues(facts);
  const percentages = allowedPercentages(facts);

  /* Text report ---------------------------------------------------------- */

  if (text.trim()) {
    const lines = text.split(/\r?\n/).slice(0, 4000);

    lines.forEach((rawLine, index) => {
      const line = stripNoise(rawLine);
      const claims = parseNumbers(line);
      if (!claims.length) return;

      const channel = findChannel(line, facts);
      const location = `line ${index + 1}`;

      if (channel) {
        const allowed = channelValues(channel);
        for (const claim of claims) {
          if (claim.percent) {
            // A per-channel share is only checkable against the whole sheet.
            if (percentages.has(claim.value.toFixed(1)) || percentages.has(String(Math.round(claim.value)))) {
              verified += 1;
            } else {
              unchecked += 1;
            }
            continue;
          }
          if (claim.value > 0 && claim.value <= 10) {
            // Counts like "top 3 videos" are not view metrics.
            unchecked += 1;
            continue;
          }
          if (allowed.has(claim.value)) {
            verified += 1;
          } else {
            addFinding({
              kind: 'channel_value',
              source: 'text',
              location,
              reportValue: claim.raw,
              sheetValue: expectedForChannel(channel),
              channelName: channel.channelName,
            });
          }
        }
        return;
      }

      if (!METRIC_KEYWORD.test(line)) {
        unchecked += claims.length;
        return;
      }

      for (const claim of claims) {
        if (claim.percent) {
          if (percentages.has(claim.value.toFixed(1)) || percentages.has(String(Math.round(claim.value)))) {
            verified += 1;
          } else {
            addFinding({
              kind: 'percentage',
              source: 'text',
              location,
              reportValue: claim.raw,
              sheetValue: 'no channel share in the sheet equals this percentage',
            });
          }
          continue;
        }
        // A small number in prose is a count ("8 channels", "top 3"), not a
        // view figure; only three digits and up can be attributed to the sheet.
        if (claim.value < 100) {
          unchecked += 1;
          continue;
        }
        if (values.has(claim.value)) {
          verified += 1;
        } else {
          addFinding({
            kind: 'metric_value',
            source: 'text',
            location,
            reportValue: claim.raw,
            sheetValue: `no ${facts.tab} value equals ${claim.raw}`,
          });
        }
      }
    });
  }

  /* Image ----------------------------------------------------------------- */

  const imageText = (input.imageText || '').trim();
  if (imageText) {
    const imageClaims = parseNumbers(stripNoise(imageText));
    for (const claim of imageClaims) {
      if (claim.percent) {
        if (percentages.has(claim.value.toFixed(1)) || percentages.has(String(Math.round(claim.value)))) {
          verified += 1;
        } else {
          addFinding({
            kind: 'image_value',
            source: 'image',
            location: 'image',
            reportValue: claim.raw,
            sheetValue: 'no channel share in the sheet equals this percentage',
          });
        }
        continue;
      }
      // A generated statistic card carries large figures; anything from three
      // digits up must exist in the sheet, or the card does not match it.
      if (claim.value < 100) {
        unchecked += 1;
        continue;
      }
      if (values.has(claim.value)) {
        verified += 1;
      } else {
        addFinding({
          kind: 'image_value',
          source: 'image',
          location: 'image',
          reportValue: claim.raw,
          sheetValue: `no ${facts.tab} value equals ${claim.raw}`,
        });
      }
    }
    notes.push(
      'Image figures were read by OCR, so the transcription is only a source of claims; the verdict compares it to the sheet.'
    );
  }

  notes.push(
    `Compared against ${facts.channelCount} channel row(s) in ${facts.tab}: ${
      facts.totalSnapshotViews.toLocaleString('en-US')
    } snapshot views, median ${facts.medianOfMedians.toLocaleString('en-US')}, ${
      facts.institutionalCount
    } institutional.`
  );
  if (unchecked > 0) {
    notes.push(
      `${unchecked} figure(s) were not checkable (counts, labels or percentages without a sheet counterpart) and are neither confirmed nor flagged.`
    );
  }

  const verdict: FactCheckVerdict = findings.length
    ? 'discrepancies'
    : verified > 0
      ? 'clean'
      : 'unverifiable';

  return { verdict, verified, unchecked, findings, facts: factsSummary, notes };
}

/* -------------------------------------------------------------------------- */
/* Chat reply guard                                                            */
/* -------------------------------------------------------------------------- */

/** Rounds a value the way `formatCompact` would render it. */
function compactVariants(value: number): number[] {
  const abs = Math.abs(value);
  if (abs < 1000) return [Math.round(value)];
  const size = abs >= 1e9 ? 1e9 : abs >= 1e6 ? 1e6 : 1e3;
  const scaled = value / size;
  return [
    Math.round(scaled * 10) / 10 * size,
    Math.round(scaled) * size,
    Math.floor(scaled * 10) / 10 * size,
  ];
}

/** Every number a tool result contains, plus the compact forms a reply may use. */
export function collectEvidenceNumbers(payloads: unknown[]): Set<number> {
  const numbers = new Set<number>();
  const add = (value: number) => {
    if (!Number.isFinite(value)) return;
    for (const variant of compactVariants(value)) numbers.add(Math.round(variant));
  };

  for (const payload of payloads) {
    let text = '';
    try {
      text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    } catch {
      text = '';
    }
    if (!text) continue;
    for (const claim of parseNumbers(text)) {
      if (!claim.percent) add(claim.value);
    }
  }
  return numbers;
}

/**
 * Figures in the reply with no counterpart in the tool data.
 *
 * Only view-scale numbers (three digits and up) are checked: they are the ones
 * that destroy credibility when invented. A small count ("8 channels") is not
 * flagged because it is usually a count of the rows the model just read.
 */
export function findUnverifiedFigures(reply: string, evidence: Set<number>): string[] {
  if (!reply.trim() || !evidence.size) return [];
  const unverified: string[] = [];
  const seen = new Set<string>();

  for (const claim of parseNumbers(stripNoise(reply))) {
    if (claim.percent || claim.value < 100) continue;
    const matches = compactVariants(claim.value).some((variant) => evidence.has(Math.round(variant)));
    if (matches) continue;
    const key = String(Math.round(claim.value));
    if (seen.has(key)) continue;
    seen.add(key);
    unverified.push(claim.raw);
  }
  return unverified;
}
