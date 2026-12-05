/**
 * YouTube data pipeline.
 *
 * For each channel we resolve the uploads playlist, pull the last 3 video IDs,
 * then batch-fetch their statistics. That is the "Last 3 Uploads" requirement
 * and it is the only consistency signal the analyst is allowed to cite.
 *
 * Institutional detection is a hardcoded domain allowlist. An institutional
 * channel still counts toward Total Market Views but is EXCLUDED from
 * Actionable Clean Inventory — that split is the commercial point of the tool.
 */

export const INSTITUTIONAL_DOMAINS = [
  'stanford.edu',
  'ibm.com',
  'google.com',
  'microsoft.com',
] as const;

export interface InstitutionalMatch {
  isInstitutional: boolean;
  matchedDomain: string | null;
  matchedOn: string | null;
}

/**
 * Checks a set of identifying strings (channel title, description, custom URL,
 * website link) against the institutional allowlist.
 *
 * Matching is on the registrable domain with a boundary guard, so
 * "google.com" matches "about.google.com" and "@google" but NOT "google.com.evil.io"
 * and not the unrelated word "googlement".
 */
export function detectInstitutional(fields: Array<string | null | undefined>): InstitutionalMatch {
  for (const raw of fields) {
    if (!raw) continue;
    const haystack = String(raw).toLowerCase();

    for (const domain of INSTITUTIONAL_DOMAINS) {
      // Domain appearing as a real hostname suffix: preceded by start, a
      // non-hostname char, or a dot (subdomain), and NOT followed by another
      // label — so "www.stanford.edu/x" matches but "google.com.evil.io" does not.
      const domainRe = new RegExp(
        `(^|[^a-z0-9-])${domain.replace(/\./g, '\\.')}(?![a-z0-9-])(?!\\.[a-z])`,
        'i'
      );
      if (domainRe.test(haystack)) {
        return { isInstitutional: true, matchedDomain: domain, matchedOn: raw.slice(0, 120) };
      }

      // Brand-name form, e.g. a channel literally titled "IBM Technology".
      // Only match the bare brand when it stands as its own token AND is not
      // the leading label of a longer hostname — otherwise "google.com.evil.io"
      // would match on the "google" label alone.
      const brand = domain.split('.')[0];
      if (brand.length >= 3) {
        const brandRe = new RegExp(`(^|[^a-z0-9])${brand}(?![a-z0-9])(?!\\.[a-z])`, 'i');
        if (brandRe.test(haystack)) {
          return { isInstitutional: true, matchedDomain: domain, matchedOn: raw.slice(0, 120) };
        }
      }
    }
  }
  return { isInstitutional: false, matchedDomain: null, matchedOn: null };
}

/* -------------------------------------------------------------------------- */
/* YouTube REST helpers                                                        */
/* -------------------------------------------------------------------------- */

const YT_BASE = 'https://www.googleapis.com/youtube/v3';

async function ytFetch(pathAndQuery: string, apiKey: string): Promise<any> {
  const sep = pathAndQuery.includes('?') ? '&' : '?';
  const res = await fetch(`${YT_BASE}${pathAndQuery}${sep}key=${encodeURIComponent(apiKey)}`);
  const text = await res.text();
  let json: any = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const msg = json?.error?.message || text.slice(0, 200) || 'unknown error';
    const e = new Error(`YouTube API error (HTTP ${res.status}): ${msg}`) as Error & { status: number };
    e.status = res.status;
    throw e;
  }
  return json;
}

export interface LastThreeVideoRow {
  position: number;
  videoId: string;
  title: string;
  url: string;
  publishedAt: string;
  views: number;
  likes: number | null;
  comments: number | null;
}

export interface ChannelScanResult {
  channelId: string;
  channelTitle: string;
  channelUrl: string;
  subscribers: number;
  channelTotalViews: number;
  uploadsPlaylistId: string | null;
  videos: LastThreeVideoRow[];
  lastThreeTotalViews: number;
  lastThreeMedianViews: number;
  /** Coefficient of variation, lower = more consistent. Null with <2 videos. */
  lastThreeCv: number | null;
  consistencyLabel: string;
  isInstitutional: boolean;
  institutionalDomain: string | null;
  error?: string;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * Scans one channel: channel stats -> uploads playlist -> last N videos -> stats.
 *
 * Two API calls are batched (channels.list handles up to 50 ids), but the
 * playlistItems + videos calls are per-channel because each channel has its own
 * uploads playlist. Kept sequential and small to stay inside the free quota.
 */
export async function scanChannel(
  channelIdOrHandle: string,
  apiKey: string,
  videoCount = 3
): Promise<ChannelScanResult> {
  const empty: ChannelScanResult = {
    channelId: channelIdOrHandle,
    channelTitle: '',
    channelUrl: '',
    subscribers: 0,
    channelTotalViews: 0,
    uploadsPlaylistId: null,
    videos: [],
    lastThreeTotalViews: 0,
    lastThreeMedianViews: 0,
    lastThreeCv: null,
    consistencyLabel: 'insufficient_data',
    isInstitutional: false,
    institutionalDomain: null,
  };

  try {
    const isHandle = channelIdOrHandle.startsWith('@');
    const lookupParam = isHandle
      ? `forHandle=${encodeURIComponent(channelIdOrHandle.slice(1))}`
      : `id=${encodeURIComponent(channelIdOrHandle)}`;

    const chRes = await ytFetch(`/channels?part=snippet,statistics,contentDetails,brandingSettings&${lookupParam}`, apiKey);
    const ch = chRes?.items?.[0];
    if (!ch) {
      return { ...empty, error: `Channel not found: ${channelIdOrHandle}` };
    }

    const snippet = ch.snippet || {};
    const stats = ch.statistics || {};
    const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads || null;

    const institutional = detectInstitutional([
      snippet.title,
      snippet.description,
      snippet.customUrl,
      ch.brandingSettings?.channel?.title,
      channelIdOrHandle,
    ]);

    const result: ChannelScanResult = {
      ...empty,
      channelId: ch.id,
      channelTitle: snippet.title || '',
      channelUrl: `https://www.youtube.com/channel/${ch.id}`,
      subscribers: Number(stats.subscriberCount || 0),
      channelTotalViews: Number(stats.viewCount || 0),
      uploadsPlaylistId,
      isInstitutional: institutional.isInstitutional,
      institutionalDomain: institutional.matchedDomain,
    };

    if (!uploadsPlaylistId) {
      return { ...result, error: 'No uploads playlist on this channel.' };
    }

    const plRes = await ytFetch(
      `/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=${videoCount}`,
      apiKey
    );
    const videoIds: string[] = (plRes?.items || [])
      .map((i: any) => i?.contentDetails?.videoId)
      .filter(Boolean)
      .slice(0, videoCount);

    if (!videoIds.length) {
      return { ...result, error: 'Uploads playlist returned no videos.' };
    }

    const vidRes = await ytFetch(
      `/videos?part=snippet,statistics&id=${videoIds.join(',')}`,
      apiKey
    );
    const byId = new Map<string, any>();
    for (const v of vidRes?.items || []) byId.set(v.id, v);

    // Preserve playlist order (newest first) rather than API return order.
    const videos: LastThreeVideoRow[] = videoIds
      .map((id, idx) => {
        const v = byId.get(id);
        if (!v) return null;
        const vs = v.snippet || {};
        const vst = v.statistics || {};
        return {
          position: idx + 1,
          videoId: id,
          title: vs.title || '(title unavailable)',
          url: `https://www.youtube.com/watch?v=${id}`,
          publishedAt: vs.publishedAt || '',
          views: Number(vst.viewCount || 0),
          // Absent counts are null, never 0 — 0 would read as zero engagement.
          likes: vst.likeCount !== undefined ? Number(vst.likeCount) : null,
          comments: vst.commentCount !== undefined ? Number(vst.commentCount) : null,
        };
      })
      .filter(Boolean) as LastThreeVideoRow[];

    const viewList = videos.map((v) => v.views);
    const total = viewList.reduce((a, b) => a + b, 0);
    const mean = viewList.length ? total / viewList.length : 0;
    const variance = viewList.length
      ? viewList.reduce((acc, v) => acc + (v - mean) ** 2, 0) / viewList.length
      : 0;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : null;

    let consistencyLabel = 'insufficient_data';
    if (viewList.length >= 2 && cv !== null) {
      if (cv < 0.35) consistencyLabel = 'consistent';
      else if (cv < 0.8) consistencyLabel = 'mixed';
      else consistencyLabel = 'single_video_dependent';
    }

    return {
      ...result,
      videos,
      lastThreeTotalViews: total,
      lastThreeMedianViews: median(viewList),
      lastThreeCv: cv === null ? null : Number(cv.toFixed(3)),
      consistencyLabel,
    };
  } catch (err: any) {
    return { ...empty, error: err?.message || 'channel scan failed' };
  }
}

/**
 * Resolves a keyword search into a de-duplicated list of channel IDs.
 * Used when the user asks the engine to "scan <topic>" rather than naming
 * channels explicitly.
 */
export async function discoverChannelsByKeyword(
  keyword: string,
  apiKey: string,
  maxChannels = 8
): Promise<Array<{ channelId: string; title: string }>> {
  const json = await ytFetch(
    `/search?part=snippet&type=channel&maxResults=${Math.min(maxChannels, 20)}&q=${encodeURIComponent(keyword)}`,
    apiKey
  );
  const seen = new Set<string>();
  const out: Array<{ channelId: string; title: string }> = [];
  for (const item of json?.items || []) {
    const id = item?.id?.channelId || item?.snippet?.channelId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ channelId: id, title: item?.snippet?.channelTitle || item?.snippet?.title || '' });
    if (out.length >= maxChannels) break;
  }
  return out;
}
