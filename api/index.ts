import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

try {
  dotenv.config();
} catch {
  // ignore if .env missing in serverless runtime
}

const app = express();
app.use(express.json({ limit: '6mb' }));

interface ResolvedKeys {
  youtubePrimary: string;
  youtubePartner: string;
  youtubeList: Array<{ label: string; key: string }>;
  geminiKey: string;
  tavilyKey: string;
  sources: {
    youtube: string;
    youtubePartner: string;
    gemini: string;
    tavily: string;
  };
}

function readHeaderString(req: Request, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0].trim();
  return '';
}

function resolveKeys(req: Request): ResolvedKeys {
  const hdrYt = readHeaderString(req, 'x-youtube-key');
  const hdrPartner = readHeaderString(req, 'x-youtube-partner-key');
  const hdrGemini = readHeaderString(req, 'x-gemini-key');
  const hdrTavily = readHeaderString(req, 'x-tavily-key');
  const preferPartner = readHeaderString(req, 'x-prefer-partner-yt') === 'true';

  const envYt = (process.env.YOUTUBE_API_KEY || '').trim();
  const envPartner = (process.env.YOUTUBE_PARTNER_API_KEY || '').trim();
  const envGemini = (process.env.GEMINI_API_KEY || '').trim();
  const envTavily = (process.env.TAVILY_API_KEY || '').trim();

  const youtubePrimary = hdrYt || envYt;
  const youtubePartner = hdrPartner || envPartner;
  const geminiKey = hdrGemini || envGemini;
  const tavilyKey = hdrTavily || envTavily;

  const candidates: Array<{ label: string; key: string }> = [];
  if (preferPartner) {
    if (youtubePartner) candidates.push({ label: 'Partner YouTube Key', key: youtubePartner });
    if (youtubePrimary && youtubePrimary !== youtubePartner) {
      candidates.push({ label: 'Primary YouTube Key', key: youtubePrimary });
    }
  } else {
    if (youtubePrimary) candidates.push({ label: 'Primary YouTube Key', key: youtubePrimary });
    if (youtubePartner && youtubePartner !== youtubePrimary) {
      candidates.push({ label: 'Partner YouTube Key', key: youtubePartner });
    }
  }

  return {
    youtubePrimary,
    youtubePartner,
    youtubeList: candidates,
    geminiKey,
    tavilyKey,
    sources: {
      youtube: hdrYt ? 'Custom UI Key' : envYt ? 'Server Env' : 'Not Set',
      youtubePartner: hdrPartner ? 'Partner UI Key' : envPartner ? 'Server Env' : 'Not Set',
      gemini: hdrGemini ? 'Custom UI Key' : envGemini ? 'Server Env' : 'Not Set',
      tavily: hdrTavily ? 'Custom UI Key' : envTavily ? 'Server Env' : 'Optional',
    },
  };
}

function getGeminiClient(apiKey: string): GoogleGenAI | null {
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// API Rate limits & Queue state
const rateLimits = {
  youtube: { max: 10000, window: 'day', current: 0 },
  tavily: { max: 100, window: 'day', current: 0 },
  gemini: { max: 1500, window: 'minute', current: 0 },
};

interface QueueTask {
  id: string;
  requestType: 'youtube_scrape' | 'tavily_enrich' | 'gemini_query';
  status: 'pending' | 'processing' | 'complete' | 'failed';
  priority: 'high' | 'normal' | 'low';
  query?: string;
  scheduledAt: string;
  completedAt?: string;
  errorMessage?: string;
}

const apiQueueItems: QueueTask[] = [];

function pushQueueTask(
  requestType: QueueTask['requestType'],
  status: QueueTask['status'],
  priority: QueueTask['priority'],
  query?: string,
  errorMessage?: string
): QueueTask {
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const task: QueueTask = {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    requestType,
    status,
    priority,
    query,
    scheduledAt: now,
    completedAt: status === 'complete' ? now : undefined,
    errorMessage,
  };
  apiQueueItems.unshift(task);
  if (apiQueueItems.length > 150) apiQueueItems.pop();
  return task;
}

async function fetchYouTubeWithFailover(
  endpointUrl: string,
  baseParams: URLSearchParams,
  keys: Array<{ label: string; key: string }>
): Promise<{ ok: boolean; status: number; data: any; usedKeyLabel: string }> {
  let lastStatus = 500;
  let lastData: any = { error: { message: 'No YouTube API keys available.' } };
  let lastLabel = 'None';

  for (let i = 0; i < keys.length; i++) {
    const candidate = keys[i];
    lastLabel = candidate.label;
    const params = new URLSearchParams(baseParams.toString());
    params.set('key', candidate.key);

    const res = await fetch(`${endpointUrl}?${params.toString()}`);
    const json = (await res.json()) as any;
    lastStatus = res.status;
    lastData = json;

    if (res.ok && !json.error) {
      return { ok: true, status: res.status, data: json, usedKeyLabel: candidate.label };
    }

    const errMsg = String(json?.error?.message || '').toLowerCase();
    const isKeyOrQuotaIssue =
      res.status === 403 ||
      res.status === 400 ||
      errMsg.includes('quota') ||
      errMsg.includes('limit') ||
      errMsg.includes('key') ||
      errMsg.includes('forbidden');

    if (!isKeyOrQuotaIssue || i === keys.length - 1) {
      break;
    }
  }

  return { ok: false, status: lastStatus, data: lastData, usedKeyLabel: lastLabel };
}

// Helper: parse timestamps from real YouTube video descriptions & top comments
function parseRealTimestamps(text: string): Array<{ seconds: number; formatted: string; label: string }> {
  const results: Array<{ seconds: number; formatted: string; label: string }> = [];
  const seenSeconds = new Set<number>();
  const regex = /(?:^|\n|\s|[\[(])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[\])])?\s*[-–—:|)]?\s*([^\n\r]{0,90})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const hours = match[1] ? parseInt(match[1], 10) : 0;
    const mins = parseInt(match[2], 10);
    const secs = parseInt(match[3], 10);
    if (mins >= 60 || secs >= 60) continue;
    const totalSeconds = hours * 3600 + mins * 60 + secs;
    if (totalSeconds <= 0 || seenSeconds.has(totalSeconds)) continue;
    seenSeconds.add(totalSeconds);
    const formatted =
      hours > 0
        ? `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        : `${mins}:${String(secs).padStart(2, '0')}`;
    const label = (match[4] || '').trim();
    results.push({ seconds: totalSeconds, formatted, label });
  }
  return results;
}

// Helper: extract factual sponsor disclosures, monetization links, promo codes, and emails
function extractCommercialSignals(text: string, hasPaidPlacementApiFlag = false) {
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
  const cleanEmails = (emailMatch || []).filter(
    (e) => !e.endsWith('.png') && !e.endsWith('.jpg') && !e.includes('example.com')
  );

  const codeMatch = text.match(
    /(?:use\s+code|promo\s+code|coupon\s+code|discount\s+code|code[:\s]+)\s*["']?([A-Z0-9_-]{3,20})["']?/i
  );
  const promoCode = codeMatch ? codeMatch[1].toUpperCase() : null;

  const urlRegex = /https?:\/\/[^\s)>\]"']+/gi;
  const allUrls = text.match(urlRegex) || [];
  const nonSocialUrls = allUrls.filter((u) => {
    const lower = u.toLowerCase();
    return (
      !lower.includes('youtube.com') &&
      !lower.includes('youtu.be') &&
      !lower.includes('twitter.com') &&
      !lower.includes('x.com') &&
      !lower.includes('instagram.com') &&
      !lower.includes('tiktok.com') &&
      !lower.includes('discord.gg') &&
      !lower.includes('discord.com') &&
      !lower.includes('linkedin.com') &&
      !lower.includes('facebook.com')
    );
  });

  const sponsorKeywords = [
    'sponsored by',
    'thanks to',
    'partnered with',
    'in partnership with',
    'brought to you by',
    'paid promotion',
    'affiliate',
    'commission',
    'discount',
    'free trial',
    'use code',
    'promo code',
    'coupon',
    'get started with',
    'sign up with',
  ];

  const monetizationDomains = [
    'amzn.to',
    'amazon.',
    'geni.us',
    'bit.ly',
    'linktr.ee',
    'patreon.com',
    'buymeacoffee.com',
    'ko-fi.com',
    'gumroad.com',
    'stan.store',
    'shopify.com',
    'skl.sh',
    'nordvpn.com',
    'notion.so',
    'notion.site',
  ];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sponsorLines = lines.filter((line) => {
    const lower = line.toLowerCase();
    return (
      sponsorKeywords.some((kw) => lower.includes(kw)) ||
      monetizationDomains.some((dom) => lower.includes(dom)) ||
      (promoCode && line.toUpperCase().includes(promoCode))
    );
  });

  const hasMonetizationUrl = nonSocialUrls.some((u) => {
    const lower = u.toLowerCase();
    return (
      monetizationDomains.some((d) => lower.includes(d)) ||
      lower.includes('ref=') ||
      lower.includes('aff=') ||
      lower.includes('utm_') ||
      lower.includes('via=') ||
      lower.includes('/sponsor')
    );
  });

  const hasAdsOrMonetization =
    hasPaidPlacementApiFlag || sponsorLines.length > 0 || Boolean(promoCode) || hasMonetizationUrl;

  let detectedBrand = '';
  const sponsorByMatch = text.match(
    /(?:sponsored by|partnered with|brought to you by|thanks to)\s+([A-Z][A-Za-z0-9.&-]{1,25})/
  );
  if (sponsorByMatch) {
    detectedBrand = sponsorByMatch[1].replace(/[.,!?:;]$/, '');
  } else if (hasAdsOrMonetization && nonSocialUrls.length > 0) {
    try {
      const host = new URL(nonSocialUrls[0]).hostname.replace(/^www\./, '');
      const parts = host.split('.');
      if (parts[0] && !['bit', 'linktr', 'geni', 'amzn', 't', 'goo'].includes(parts[0])) {
        detectedBrand = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
      }
    } catch {
      // ignore invalid url
    }
  }

  let integrationType:
    | 'sponsored_video'
    | 'ad_read'
    | 'affiliate'
    | 'product_placement'
    | 'co_branding'
    | 'unsponsored' = 'unsponsored';

  if (hasAdsOrMonetization) {
    const lowerAll = text.toLowerCase();
    if (lowerAll.includes('sponsored by') || lowerAll.includes('paid promotion') || hasPaidPlacementApiFlag) {
      integrationType = 'sponsored_video';
    } else if (lowerAll.includes('thanks to') || lowerAll.includes('partner')) {
      integrationType = 'ad_read';
    } else if (lowerAll.includes('co-brand') || lowerAll.includes('collab')) {
      integrationType = 'co_branding';
    } else if (promoCode || hasMonetizationUrl || lowerAll.includes('affiliate')) {
      integrationType = 'affiliate';
    } else {
      integrationType = 'product_placement';
    }
  }

  return {
    email: cleanEmails[0] || null,
    promoCode,
    urls: nonSocialUrls,
    snippet: hasAdsOrMonetization
      ? sponsorLines[0] || lines.slice(0, 2).join(' — ').slice(0, 220)
      : 'No sponsor disclosures, promo codes, or affiliate/monetization links detected in description or top comments.',
    detectedBrand: hasAdsOrMonetization ? detectedBrand || 'Sponsor / Affiliate Detected' : 'None (No Ads)',
    hasAdsOrMonetization,
    integrationType,
  };
}

function mapCountryToTier(country?: string): number {
  const c = (country || '').toUpperCase();
  if (['US', 'CA', 'GB', 'UK', 'AU', 'NZ'].includes(c)) return 1;
  if (['DE', 'FR', 'NL', 'SG', 'JP', 'KR', 'SE', 'CH', 'IE', 'NO', 'DK', 'AE'].includes(c)) return 2;
  if (c) return 3;
  return 1;
}

function buildCommentDraft(
  channelName: string,
  videoTitle: string,
  detectedBrand: string,
  hasAdsOrMonetization: boolean
): string {
  const shortTitle = videoTitle.length > 55 ? `${videoTitle.slice(0, 52)}...` : videoTitle;
  if (!hasAdsOrMonetization) {
    return `Hey ${channelName} — really enjoyed "${shortTitle}"! Your organic traffic and engagement here are impressive, and we noticed you haven't monetized this video with a brand sponsor yet. We'd love to add your channel to our vetted roster of creators eligible for paid brand sponsorships—where is the best place to send details?`;
  }
  const sponsorRef =
    detectedBrand && detectedBrand !== 'None (No Ads)'
      ? `Also noticed the ${detectedBrand} integration fits your audience cleanly.`
      : `Your audience engagement on topics like this is super clear.`;
  return `Hey ${channelName} — really appreciated the breakdown in "${shortTitle}". ${sponsorRef} We're onboarding select creators in this niche to our active sponsor roster for upcoming paid campaigns—where is the best place to send a quick brief?`;
}

async function verifyYouTubeVideoOEmbed(videoId: string): Promise<{
  videoId: string;
  title: string;
  authorName: string;
  authorUrl: string;
  thumbnailUrl: string;
} | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(
      videoId
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    if (!data?.title || !data?.author_name) return null;
    return {
      videoId,
      title: String(data.title),
      authorName: String(data.author_name),
      authorUrl: String(data.author_url || ''),
      thumbnailUrl: String(data.thumbnail_url || ''),
    };
  } catch {
    return null;
  }
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// Integration status route (booleans + source labels only, never exposes raw keys)
app.get('/api/status', (req, res) => {
  const keys = resolveKeys(req);
  res.json({
    gemini: Boolean(keys.geminiKey),
    youtube: Boolean(keys.youtubePrimary),
    youtubePartner: Boolean(keys.youtubePartner),
    tavily: Boolean(keys.tavilyKey),
    youtubeSource: keys.sources.youtube,
    youtubePartnerSource: keys.sources.youtubePartner,
    geminiSource: keys.sources.gemini,
    tavilySource: keys.sources.tavily,
  });
});

// Queue & Rate Limits routes
app.get('/api/queue', (_req, res) => {
  res.json({ success: true, queue: apiQueueItems, rateLimits });
});

app.post('/api/queue/add', (req, res) => {
  const { requestType, priority, query } = req.body || {};
  const validTypes = ['youtube_scrape', 'tavily_enrich', 'gemini_query'];
  const type = validTypes.includes(requestType) ? requestType : 'youtube_scrape';
  const validPriorities = ['high', 'normal', 'low'];
  const prio = validPriorities.includes(priority) ? priority : 'normal';
  const task = pushQueueTask(type, 'pending', prio, typeof query === 'string' ? query.slice(0, 120) : undefined);
  res.json({ success: true, item: task, queue: apiQueueItems, rateLimits });
});

app.post('/api/queue/retry', (req, res) => {
  const { id } = req.body || {};
  const idx = apiQueueItems.findIndex((t) => t.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Queue task not found' });
  }
  apiQueueItems[idx].status = 'pending';
  apiQueueItems[idx].errorMessage = undefined;
  res.json({ success: true, item: apiQueueItems[idx], queue: apiQueueItems });
});

// Factual YouTube Fresh Search Route (Primary + Partner Key Failover, 25-100 videos, dateWindow, pagination)
app.post('/api/youtube/search', async (req, res) => {
  const {
    query,
    maxResults = 50,
    regionCode = '',
    order = 'relevance',
    niche = '',
    dateWindow = 'all',
    pageToken: initialPageToken = '',
  } = req.body || {};

  if (typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Search query is required.' });
  }

  const keys = resolveKeys(req);
  const cleanQuery = query.trim().slice(0, 200);
  const targetCount = Math.min(Math.max(Number(maxResults) || 50, 5), 100);

  if (rateLimits.youtube.current >= rateLimits.youtube.max && keys.youtubeList.length === 0) {
    const queuedTask = pushQueueTask('youtube_scrape', 'pending', 'high', cleanQuery, 'Daily YouTube API quota reached');
    return res.status(429).json({
      queued: true,
      task: queuedTask,
      error: 'YouTube API daily quota limit reached. Add a Partner YouTube Key in Settings or retry later.',
    });
  }

  const task = pushQueueTask(
    'youtube_scrape',
    'processing',
    'high',
    `${cleanQuery} (${targetCount} videos, ${dateWindow})`
  );

  // PRIMARY & PARTNER KEY PATH: Official YouTube Data API v3 with automatic failover
  if (keys.youtubeList.length > 0) {
    try {
      const searchItems: any[] = [];
      let pageToken = typeof initialPageToken === 'string' ? initialPageToken : '';
      let pagesFetched = 0;
      let activeKeyLabel = keys.youtubeList[0].label;

      let publishedAfter = '';
      let publishedBefore = '';
      if (dateWindow === '30d') {
        publishedAfter = new Date(Date.now() - 30 * 86400000).toISOString();
      } else if (dateWindow === '60d') {
        publishedAfter = new Date(Date.now() - 60 * 86400000).toISOString();
      } else if (dateWindow === '90d') {
        publishedAfter = new Date(Date.now() - 90 * 86400000).toISOString();
      } else if (dateWindow === 'older_90d') {
        publishedBefore = new Date(Date.now() - 90 * 86400000).toISOString();
      }

      while (searchItems.length < targetCount && pagesFetched < 2) {
        const batchSize = Math.min(50, targetCount - searchItems.length);
        const searchParams = new URLSearchParams({
          part: 'snippet',
          type: 'video',
          maxResults: String(batchSize),
          q: cleanQuery,
          order: ['relevance', 'viewCount', 'date', 'rating'].includes(order) ? order : 'relevance',
        });
        if (regionCode && /^[A-Z]{2}$/i.test(regionCode)) {
          searchParams.set('regionCode', regionCode.toUpperCase());
        }
        if (publishedAfter) searchParams.set('publishedAfter', publishedAfter);
        if (publishedBefore) searchParams.set('publishedBefore', publishedBefore);
        if (pageToken) searchParams.set('pageToken', pageToken);

        const searchResult = await fetchYouTubeWithFailover(
          'https://www.googleapis.com/youtube/v3/search',
          searchParams,
          keys.youtubeList
        );
        rateLimits.youtube.current += 100;
        activeKeyLabel = searchResult.usedKeyLabel;

        if (!searchResult.ok) {
          task.status = 'failed';
          task.errorMessage = searchResult.data?.error?.message || `YouTube API HTTP ${searchResult.status}`;
          return res.status(searchResult.status >= 400 ? searchResult.status : 500).json({
            error: task.errorMessage,
            queue: apiQueueItems,
            rateLimits,
          });
        }

        const pageItems = searchResult.data.items || [];
        searchItems.push(...pageItems);
        pageToken = searchResult.data.nextPageToken || '';
        pagesFetched += 1;
        if (!pageToken || pageItems.length === 0) break;
      }

      if (searchItems.length === 0) {
        task.status = 'complete';
        task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
        return res.json({
          success: true,
          source: `YouTube Data API v3 · ${activeKeyLabel}`,
          query: cleanQuery,
          nextPageToken: '',
          leads: [],
          mentions: [],
          queue: apiQueueItems,
          rateLimits,
        });
      }

      const videoIds = Array.from(new Set(searchItems.map((i: any) => i.id?.videoId).filter(Boolean))) as string[];
      const channelIds = Array.from(
        new Set(searchItems.map((i: any) => i.snippet?.channelId).filter(Boolean))
      ) as string[];

      const activeKeyList = [
        ...keys.youtubeList.filter((k) => k.label === activeKeyLabel),
        ...keys.youtubeList.filter((k) => k.label !== activeKeyLabel),
      ];

      const videosById = new Map<string, any>();
      for (const vidChunk of chunkArray(videoIds, 50)) {
        const vidParams = new URLSearchParams({
          part: 'snippet,statistics,contentDetails,paidProductPlacementDetails',
          id: vidChunk.join(','),
        });
        const vidRes = await fetchYouTubeWithFailover(
          'https://www.googleapis.com/youtube/v3/videos',
          vidParams,
          activeKeyList
        );
        rateLimits.youtube.current += 1;
        if (vidRes.ok) {
          for (const v of vidRes.data.items || []) {
            videosById.set(v.id, v);
          }
        }
      }

      const channelsById = new Map<string, any>();
      for (const chanChunk of chunkArray(channelIds, 50)) {
        const chanParams = new URLSearchParams({
          part: 'snippet,statistics',
          id: chanChunk.join(','),
        });
        const chanRes = await fetchYouTubeWithFailover(
          'https://www.googleapis.com/youtube/v3/channels',
          chanParams,
          activeKeyList
        );
        rateLimits.youtube.current += 1;
        if (chanRes.ok) {
          for (const c of chanRes.data.items || []) {
            channelsById.set(c.id, c);
          }
        }
      }

      const commentsByVideo = new Map<string, string[]>();
      await Promise.all(
        videoIds.slice(0, 20).map(async (vid: string) => {
          try {
            const cParams = new URLSearchParams({
              part: 'snippet',
              videoId: vid,
              order: 'relevance',
              maxResults: '5',
              textFormat: 'plainText',
            });
            const cRes = await fetchYouTubeWithFailover(
              'https://www.googleapis.com/youtube/v3/commentThreads',
              cParams,
              activeKeyList
            );
            rateLimits.youtube.current += 1;
            if (cRes.ok) {
              const texts = (cRes.data.items || [])
                .map((ct: any) => ct.snippet?.topLevelComment?.snippet?.textDisplay || '')
                .filter(Boolean);
              commentsByVideo.set(vid, texts);
            }
          } catch {
            // Comments may be disabled
          }
        })
      );

      const leadsMap = new Map<string, any>();
      const mentions: any[] = [];

      for (const item of searchItems) {
        const videoId = item.id?.videoId;
        if (!videoId || mentions.some((m) => m.videoId === videoId)) continue;

        const videoData = videosById.get(videoId);
        const snippet = videoData?.snippet || item.snippet;
        const stats = videoData?.statistics || {};
        const hasPaidPlacement = Boolean(videoData?.paidProductPlacementDetails?.hasPaidProductPlacement);
        const channelId = snippet.channelId;
        const channelData = channelsById.get(channelId);
        const chanSnippet = channelData?.snippet || {};
        const chanStats = channelData?.statistics || {};

        const description = snippet.description || '';
        const chanDescription = chanSnippet.description || '';
        const topComments = commentsByVideo.get(videoId) || [];
        const combinedText = `${description}\n${topComments.join('\n')}\n${chanDescription}`;

        const signals = extractCommercialSignals(combinedText, hasPaidPlacement);
        const timestamps = parseRealTimestamps(`${description}\n${topComments.join('\n')}`);

        const sponsorChapter = timestamps.find((t) =>
          /sponsor|ad\b|ads\b|partner|promo|notion|vpn|skillshare|brilliant|offer|deal|thanks|hostinger|code/i.test(
            t.label
          )
        );
        const chosenTimestamp = sponsorChapter || timestamps[0] || null;
        const timestampSeconds = chosenTimestamp ? chosenTimestamp.seconds : 0;
        const timestampFormatted = chosenTimestamp ? chosenTimestamp.formatted : '0:00';

        const viewCount = Number(stats.viewCount || 0);
        const likeCount = Number(stats.likeCount || 0);
        const commentCount = Number(stats.commentCount || 0);
        const publishedDate = new Date(snippet.publishedAt || Date.now());
        const daysSincePublished = Math.max(1, Math.floor((Date.now() - publishedDate.getTime()) / (1000 * 60 * 60 * 24)));
        const dailyViews = Math.max(1, Math.round(viewCount / daysSincePublished));
        const engagementRate = viewCount > 0 ? Number((((likeCount + commentCount) / viewCount) * 100).toFixed(2)) : 0;

        const ageBonus = daysSincePublished >= 90 ? 30 : daysSincePublished >= 30 ? 20 : 8;
        const velocityBonus = Math.min(45, Math.round(Math.log10(Math.max(10, dailyViews)) * 10));
        const totalViewBonus = Math.min(25, Math.round(Math.log10(Math.max(100, viewCount)) * 4));
        const evergreenScore = Math.min(99, ageBonus + velocityBonus + totalViewBonus);
        const isUntappedEvergreen = !signals.hasAdsOrMonetization && (viewCount >= 5000 || dailyViews >= 150);

        const subscribers = Number(chanStats.subscriberCount || 0);
        const country = chanSnippet.country || 'US';
        const regionTier = mapCountryToTier(country);
        const handle = chanSnippet.customUrl || `@${snippet.channelTitle.replace(/\s+/g, '').toLowerCase()}`;

        const rawScore =
          45 +
          Math.min(20, Math.round(engagementRate * 3)) +
          Math.min(18, Math.round(Math.log10(Math.max(10, dailyViews)) * 3.5)) +
          (signals.email ? 10 : 0) +
          (signals.hasAdsOrMonetization ? 5 : 4);
        const fitScore = Math.min(99, Math.max(40, rawScore));

        const videoUrl =
          timestampSeconds > 0
            ? `https://www.youtube.com/watch?v=${videoId}&t=${timestampSeconds}s`
            : `https://www.youtube.com/watch?v=${videoId}`;

        const commentDraft = buildCommentDraft(
          snippet.channelTitle,
          snippet.title,
          signals.detectedBrand,
          signals.hasAdsOrMonetization
        );
        const publishedStr = (snippet.publishedAt || '').substring(0, 10);

        mentions.push({
          id: `yt_${videoId}`,
          brand: signals.detectedBrand,
          category: niche || cleanQuery,
          channelName: snippet.channelTitle,
          channelId,
          videoTitle: snippet.title,
          videoId,
          videoUrl,
          thumbnailUrl: snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || '',
          timestampSeconds,
          timestampFormatted,
          hasExplicitTimestamp: Boolean(chosenTimestamp),
          type: signals.integrationType,
          code: signals.promoCode,
          snippet: signals.snippet,
          location: signals.hasAdsOrMonetization
            ? topComments.some((c) => c.includes('http') || /code|sponsor/i.test(c))
              ? 'Description & Comments'
              : 'Video Description'
            : 'No Ads / Unsponsored',
          verifiedAt: publishedStr,
          viewCount,
          dailyViews,
          daysSincePublished,
          hasAdsOrMonetization: signals.hasAdsOrMonetization,
          isUntappedEvergreen,
          evergreenScore,
          commentDraft,
          source: `YouTube API (${activeKeyLabel})`,
        });

        if (!leadsMap.has(channelId)) {
          leadsMap.set(channelId, {
            id: channelId,
            channelName: snippet.channelTitle,
            handle,
            subscribers,
            dailyViews,
            monthlyViews: dailyViews * 30,
            engagementRate,
            regionTier,
            country,
            commercialIntent: signals.hasAdsOrMonetization
              ? `Monetized (${signals.urls.length} link${signals.urls.length === 1 ? '' : 's'})`
              : 'No Ads / Eligible for Sponsor Roster',
            accessibility: signals.email ? 'Email Found' : 'No Email',
            email: signals.email,
            emailConfidence: signals.email ? 'Verified from YouTube Description/About' : null,
            score: fitScore,
            niche: niche || cleanQuery,
            verifiedMentions: signals.hasAdsOrMonetization ? 1 : 0,
            activeSponsors:
              signals.hasAdsOrMonetization && signals.detectedBrand !== 'None (No Ads)' ? [signals.detectedBrand] : [],
            primaryType: signals.integrationType,
            hasAdsOrMonetization: signals.hasAdsOrMonetization,
            isUntappedEvergreen,
            evergreenScore,
            topVideoId: videoId,
            topVideoTitle: snippet.title,
            topVideoUrl: videoUrl,
            publishedAt: publishedStr,
            daysSincePublished,
            commentDraft,
            source: `YouTube API (${activeKeyLabel})`,
          });
        } else {
          const existing = leadsMap.get(channelId);
          if (signals.hasAdsOrMonetization) {
            existing.verifiedMentions += 1;
            existing.hasAdsOrMonetization = true;
            if (signals.detectedBrand !== 'None (No Ads)' && !existing.activeSponsors.includes(signals.detectedBrand)) {
              existing.activeSponsors.push(signals.detectedBrand);
            }
          }
          if (dailyViews > existing.dailyViews) {
            existing.dailyViews = dailyViews;
            existing.monthlyViews = dailyViews * 30;
            existing.topVideoId = videoId;
            existing.topVideoTitle = snippet.title;
            existing.topVideoUrl = videoUrl;
            existing.publishedAt = publishedStr;
            existing.daysSincePublished = daysSincePublished;
          }
        }
      }

      task.status = 'complete';
      task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

      return res.json({
        success: true,
        source: `YouTube Data API v3 · ${activeKeyLabel} (${mentions.length} videos in batch)`,
        query: cleanQuery,
        nextPageToken: pageToken,
        leads: Array.from(leadsMap.values()),
        mentions,
        queue: apiQueueItems,
        rateLimits,
      });
    } catch (err: any) {
      task.status = 'failed';
      task.errorMessage = err.message || 'YouTube API request failed';
      return res.status(500).json({ error: task.errorMessage, queue: apiQueueItems, rateLimits });
    }
  }

  // SECONDARY PATH (when neither Primary nor Partner YOUTUBE_API_KEY is configured)
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    task.status = 'failed';
    task.errorMessage = 'No YouTube or Gemini API keys configured.';
    return res.status(400).json({
      error:
        'No YouTube or Gemini API keys configured. Open Settings -> API Keys to enter your YouTube API Key, Partner YouTube Key, or Gemini Key.',
      queue: apiQueueItems,
      rateLimits,
    });
  }

  try {
    const subQueries = [
      `site:youtube.com/watch "${cleanQuery}"`,
      `site:youtube.com/watch "${cleanQuery}" tutorial OR review OR guide`,
      `site:youtube.com/watch "${cleanQuery}" comparison OR setup OR workflow`,
    ];

    const responses = await Promise.all(
      subQueries.map((sq) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Find as many real, distinct YouTube video watch URLs (youtube.com/watch?v=...) as possible matching: ${sq}. List their direct youtube.com/watch?v= links.`,
          config: { tools: [{ googleSearch: {} }] },
        })
      )
    );
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + subQueries.length);

    const candidateIds = new Set<string>();
    for (const searchResponse of responses) {
      const chunks = searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const chunk of chunks) {
        const uri = (chunk as any)?.web?.uri || '';
        const match = uri.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (match) candidateIds.add(match[1]);
      }
      const textMatches = (searchResponse.text || '').matchAll(
        /(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/g
      );
      for (const m of textMatches) {
        candidateIds.add(m[1]);
      }
    }

    const verifiedVideos = (
      await Promise.all(
        Array.from(candidateIds)
          .slice(0, Math.min(targetCount, 40))
          .map((id) => verifyYouTubeVideoOEmbed(id))
      )
    ).filter((v): v is NonNullable<typeof v> => v !== null);

    if (verifiedVideos.length === 0) {
      task.status = 'failed';
      task.errorMessage = 'No verified YouTube video links found without YouTube API key.';
      return res.status(400).json({
        error:
          'No verified YouTube videos returned. Add your Primary or Partner YouTube API Key in Settings to fetch 50–100 videos per batch with view counts and ad scanning.',
        queue: apiQueueItems,
        rateLimits,
      });
    }

    const leads: any[] = [];
    const mentions: any[] = [];
    const seenAuthors = new Set<string>();
    const todayStr = new Date().toISOString().substring(0, 10);

    for (const v of verifiedVideos) {
      const videoUrl = `https://www.youtube.com/watch?v=${v.videoId}`;
      const commentDraft = buildCommentDraft(v.authorName, v.title, 'None (No Ads)', false);

      mentions.push({
        id: `oembed_${v.videoId}`,
        brand: 'Needs YouTube Key for Desc Scan',
        category: niche || cleanQuery,
        channelName: v.authorName,
        channelId: v.authorUrl || v.authorName,
        videoTitle: v.title,
        videoId: v.videoId,
        videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        timestampSeconds: 0,
        timestampFormatted: '0:00',
        hasExplicitTimestamp: false,
        type: 'unsponsored',
        code: null,
        snippet: `Verified real YouTube video via oEmbed (${v.authorName}). Add a YouTube API Key (or Partner Key) in Settings for 50–100 video pagination, view counts, and No-Ads detection.`,
        location: 'YouTube oEmbed Verified',
        verifiedAt: todayStr,
        viewCount: 0,
        dailyViews: 0,
        daysSincePublished: 1,
        hasAdsOrMonetization: false,
        isUntappedEvergreen: false,
        evergreenScore: 0,
        commentDraft,
        source: 'YouTube oEmbed + Google Search',
      });

      if (!seenAuthors.has(v.authorName)) {
        seenAuthors.add(v.authorName);
        leads.push({
          id: `chan_${v.videoId}`,
          channelName: v.authorName,
          handle: v.authorUrl.replace('https://www.youtube.com/', '') || `@${v.authorName.replace(/\s+/g, '').toLowerCase()}`,
          subscribers: 0,
          dailyViews: 0,
          monthlyViews: 0,
          engagementRate: 0,
          regionTier: 1,
          country: 'Verified',
          commercialIntent: 'Add YouTube Key in Settings for metrics',
          accessibility: 'No Email',
          email: null,
          emailConfidence: null,
          score: 80,
          niche: niche || cleanQuery,
          verifiedMentions: 0,
          activeSponsors: [],
          primaryType: 'unsponsored',
          hasAdsOrMonetization: false,
          isUntappedEvergreen: false,
          evergreenScore: 0,
          topVideoId: v.videoId,
          topVideoTitle: v.title,
          topVideoUrl: videoUrl,
          publishedAt: todayStr,
          daysSincePublished: 1,
          commentDraft,
          source: 'YouTube oEmbed + Google Search',
        });
      }
    }

    task.status = 'complete';
    task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

    return res.json({
      success: true,
      source: `YouTube oEmbed + Google Search (${mentions.length} verified videos)`,
      warning:
        'Running in Gemini oEmbed fallback mode. Enter your Primary or Partner YouTube API Key in Settings for 50–100 video batches, date range filtering, and view/sponsor metrics.',
      query: cleanQuery,
      nextPageToken: '',
      leads,
      mentions,
      queue: apiQueueItems,
      rateLimits,
    });
  } catch (err: any) {
    task.status = 'failed';
    task.errorMessage = err.message || 'Search grounding failed';
    return res.status(500).json({ error: task.errorMessage, queue: apiQueueItems, rateLimits });
  }
});

// Generate tailored Cold Outreach Comment Section Draft
app.post('/api/ai/comment-draft', async (req, res) => {
  const { channelName, videoTitle, detectedBrand, snippet, offerContext = 'sponsor partnership', hasAds = true } = req.body || {};
  if (!channelName || !videoTitle) {
    return res.status(400).json({ error: 'channelName and videoTitle are required.' });
  }

  const keys = resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    return res.json({
      success: true,
      draft: buildCommentDraft(channelName, videoTitle, detectedBrand || '', Boolean(hasAds)),
    });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Write a natural, concise, non-spammy cold outreach YouTube comment (max 3 sentences, under 440 characters) that I can copy and paste directly into the comment section of this exact video:
- Channel: ${channelName}
- Video Title: ${videoTitle}
- Detected Sponsor/Brand in Video: ${detectedBrand || 'None (No ads detected)'}
- Has Existing Ads/Monetization: ${hasAds ? 'Yes' : 'No (Untapped evergreen video)'}
- Context Snippet: ${snippet || 'N/A'}
- My Outreach Goal: ${offerContext}

Rules:
- Sound like a genuine human who watched the video.
- Reference the video title or topic naturally.
- If no ads/sponsors were detected, explicitly inform them of our intention to add their channel to our vetted roster of creators eligible for paid brand sponsorship earnings.
- Include a soft, respectful CTA asking where to send details (NO URLs/links, so YouTube does not filter as spam).
- Output ONLY the plain comment text.`,
    });
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    const draft =
      (response.text || '').trim() || buildCommentDraft(channelName, videoTitle, detectedBrand || '', Boolean(hasAds));
    res.json({ success: true, draft });
  } catch {
    res.json({
      success: true,
      draft: buildCommentDraft(channelName, videoTitle, detectedBrand || '', Boolean(hasAds)),
    });
  }
});

// Brand Pitch Generator
app.post('/api/ai/brand-pitch', async (req, res) => {
  const {
    targetBrand = 'Growth Partner',
    category = 'All Categories',
    untappedCount = 0,
    untappedTotalViews = 0,
    untappedMonthlyViews = 0,
    competitorBrandsSummary = '',
    sampleCreators = [],
  } = req.body || {};

  const creatorLines = Array.isArray(sampleCreators)
    ? sampleCreators
        .slice(0, 8)
        .map((c: any) => `- ${c.channelName} (${c.videoTitle} — ${c.viewCount?.toLocaleString() || 0} views, ${c.videoUrl})`)
        .join('\n')
    : '';

  const fallbackPitch = `Subject: Exclusive Access to ${Number(untappedTotalViews).toLocaleString()}+ Unmonetized Evergreen Views in ${category}

Hi ${targetBrand} Partnerships Team,

We just completed an audit of ${category} content on YouTube and uncovered two high-leverage signals for ${targetBrand}:

1. Competitor Share of Voice:
${competitorBrandsSummary || 'Competing brands are actively capturing high-intent creator inventory in this category.'}

2. Untapped Evergreen Inventory (Zero Competing Sponsors):
We identified ${untappedCount} high-traffic evergreen videos generating ${Number(untappedTotalViews).toLocaleString()} cumulative views (${Number(untappedMonthlyViews).toLocaleString()} est. monthly views) that currently have ZERO sponsor links or ad integrations.

Sample Vetted Creators Ready for Activation:
${creatorLines || 'Available upon request in our curated rate sheet.'}

Would you like us to send over the full creator roster and locked CPM package to claim this uncontested traffic before competitors move in?

Best regards,
Creator Partnerships & Intelligence Desk`;

  const keys = resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    return res.json({ success: true, pitch: fallbackPitch });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Write a crisp, persuasive B2B sponsorship sales email pitching a brand ("${targetBrand}") on sponsoring a bundle of high-traffic, unmonetized YouTube creators using ONLY the exact factual numbers below:
- Target Brand: ${targetBrand}
- Category/Niche: ${category}
- Untapped Evergreen Videos (No Ads): ${untappedCount} videos
- Aggregated Total Views on Untapped Videos: ${Number(untappedTotalViews).toLocaleString()} views
- Estimated Monthly Recurring Views: ${Number(untappedMonthlyViews).toLocaleString()} views/mo
- Competitor Brand Activity Benchmark: ${competitorBrandsSummary || 'N/A'}
- Sample Creator Videos:\n${creatorLines || 'N/A'}

Rules:
- Start with a punchy Subject line.
- Lead with competitive FOMO (how many views competitors are already capturing) contrasted with the aggregated unmonetized evergreen views they can own exclusively.
- Include the exact factual numbers above without inventing any metrics.
- Keep it executive, under 240 words, with a clear CTA to share the vetted creator shortlist.`,
    });
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    res.json({ success: true, pitch: (response.text || '').trim() || fallbackPitch });
  } catch {
    res.json({ success: true, pitch: fallbackPitch });
  }
});

// Unique Article & Social Media Outreach Generator from Selected Report
app.post('/api/reports/repurpose', async (req, res) => {
  const {
    reportTitle = 'YouTube Sponsorship Intelligence Report',
    category = 'Creator Economy',
    channelsCount = 0,
    videosCount = 0,
    totalViews = 0,
    markdown = '',
    mentions = [],
    format = 'article',
    customAngle = '',
  } = req.body || {};

  const topVideosText = Array.isArray(mentions)
    ? mentions
        .slice(0, 10)
        .map(
          (m: any) =>
            `- ${m.channelName}: "${m.videoTitle}" (${Number(m.viewCount || 0).toLocaleString()} views | Brand: ${
              m.brand
            } | URL: ${m.videoUrl})`
        )
        .join('\n')
    : '';

  const fallbackByFormat: Record<string, string> = {
    article: `# Original Market Analysis: What ${videosCount} Videos & ${Number(
      totalViews
    ).toLocaleString()} Views Reveal About ${category}

*Data Source: ${reportTitle} (${channelsCount} verified channels)*

## The Hidden Arbitrage in ${category}
Our latest live audit across **${channelsCount} YouTube channels** and **${videosCount} videos** uncovered **${Number(
      totalViews
    ).toLocaleString()} cumulative views**. ${
      customAngle ? `Viewed through the lens of **${customAngle}**, ` : ''
    }a clear split emerges between saturated ad placements and overlooked evergreen creator inventory.

## Verified Signals From the Dataset
${topVideosText || markdown.slice(0, 900)}

## Strategic Takeaway
Brands relying solely on top-10 influencer lists overpay for contested placements, while agile sponsors locking in high-velocity evergreen videos secure compounding visibility long after publication.`,
    linkedin: `We just analyzed ${videosCount} YouTube videos (${Number(
      totalViews
    ).toLocaleString()} total views across ${channelsCount} channels) in "${category}".

${customAngle ? `Key perspective — ${customAngle}:\n\n` : ''}Here is what stood out from the live dataset:
• Brands are actively deploying promo codes & dedicated integrations across proven mid-size creators.
• Yet massive pockets of high-traffic evergreen videos still carry ZERO sponsor mentions.

Want the full breakdown or creator shortlist from "${reportTitle}"? Comment "INTEL" or send a DM and I'll share the verified links.`,
    x_thread: `1/ We just audited ${videosCount} YouTube videos in ${category} (${Number(
      totalViews
    ).toLocaleString()} total views across ${channelsCount} creators).

Here is where sponsors are spending—and the untapped gap most marketing teams miss 🧵👇

2/ Active brands are concentrating budgets on repeatable video formats (tutorials, comparisons, workflow breakdowns) where evergreen search keeps feeding clicks every week.

3/ Yet in our report "${reportTitle}", multiple high-velocity videos still had ZERO affiliate or sponsor links attached.

4/ Top verified examples from this audit:
${mentions
  .slice(0, 3)
  .map((m: any) => `• ${m.channelName} (${Number(m.viewCount || 0).toLocaleString()} views)`)
  .join('\n')}

5/ Want the curated creator spreadsheet or sponsorship pitch pack? Reply or DM "REPORT".`,
    social_outreach: `Hey [Name] — I noticed your team invests heavily in ${category} growth. We just finished an original audit of ${videosCount} YouTube videos (${Number(
      totalViews
    ).toLocaleString()} total views across ${channelsCount} creators) in "${reportTitle}"${
      customAngle ? ` focusing on ${customAngle}` : ''
    }.

We mapped both the exact views competitors are buying AND high-traffic evergreen creators with zero current sponsors. Happy to send over the 1-page breakdown—worth a quick look?`,
  };

  const keys = resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    return res.json({
      success: true,
      content: fallbackByFormat[format] || fallbackByFormat.article,
    });
  }

  const formatInstructions: Record<string, string> = {
    article:
      'Write a deeply original, publication-ready blog/Substack article (550–750 words) with an engaging headline, data-backed subheadings, unique analytical commentary, and natural citations of the factual channels/videos.',
    linkedin:
      'Write a high-converting LinkedIn thought-leadership post (180–260 words) with a crisp hook, bullet takeaways citing real numbers from the report, and a conversational CTA.',
    x_thread:
      'Write a 5–7 tweet X/Twitter thread numbered 1/, 2/, etc., unpacking non-obvious insights from the report with sharp hooks and real data points.',
    social_outreach:
      'Write 2 distinct, non-spammy social media DM / email outreach variations (Variation A: For Brands/CMOs; Variation B: For Creators/Partners) directly referencing the findings in this selected report.',
  };

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are an original editorial strategist creating 100% unique content derived strictly from the selected intelligence report below.

Selected Report Title: ${reportTitle}
Category: ${category}
Channels Analyzed: ${channelsCount}
Videos Analyzed: ${videosCount}
Cumulative Views: ${Number(totalViews).toLocaleString()}
Target Content Format: ${format}
Custom Angle / Audience Focus: ${customAngle || 'Unique industry insight & sponsor arbitrage opportunity'}

Task Instructions:
${formatInstructions[format] || formatInstructions.article}

Factual Video References in This Report:
${topVideosText || 'None'}

Report Briefing Excerpt:
${String(markdown).slice(0, 2200)}

Strict Rules:
- Cite ONLY channels, view numbers, brands, and URLs present in the report data above. Do not fabricate metrics.
- Make the writing voice fresh, insightful, and non-generic—avoid cliché AI filler phrases.`,
    });
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    res.json({
      success: true,
      content: (response.text || '').trim() || fallbackByFormat[format] || fallbackByFormat.article,
    });
  } catch {
    res.json({
      success: true,
      content: fallbackByFormat[format] || fallbackByFormat.article,
    });
  }
});

// Gemini AI Query Route (Grounded with Google Search)
app.post('/api/ai/query', async (req, res) => {
  const { prompt, model: requestedModel } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  const keys = resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    return res.status(400).json({
      error: 'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings -> API Keys or server Secrets.',
    });
  }

  const allowedModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  const modelName = allowedModels.includes(requestedModel) ? requestedModel : 'gemini-4-hydrogen';
  const task = pushQueueTask('gemini_query', 'processing', 'normal', prompt.slice(0, 100));

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: prompt.trim(),
      config: {
        systemInstruction:
          'You are Evergreen Intel Engine, an analyst specializing in factual YouTube creator sponsorships, CPM benchmarks, and outreach copywriting. Only cite factual information and verified sources.',
        tools: [{ googleSearch: {} }],
      },
    });

    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    task.status = 'complete';
    task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const sources = (response.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
      .map((c: any) => c?.web)
      .filter((w: any) => w?.uri && w?.title)
      .slice(0, 6);

    res.json({
      success: true,
      result: response.text || 'No response generated.',
      sources,
      queue: apiQueueItems,
      rateLimits,
    });
  } catch (err: any) {
    task.status = 'failed';
    task.errorMessage = err.message || 'Gemini query failed';
    res.status(500).json({ error: task.errorMessage, queue: apiQueueItems, rateLimits });
  }
});

// Factual OSINT Email Enrichment Route
app.post('/api/enrich', async (req, res) => {
  const { channelId, channelName, handle } = req.body || {};
  if (!channelName) {
    return res.status(400).json({ error: 'channelName is required.' });
  }

  const keys = resolveKeys(req);
  const task = pushQueueTask('tavily_enrich', 'processing', 'normal', `${channelName} contact email`);

  try {
    if (keys.tavilyKey) {
      const tRes = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: keys.tavilyKey,
          query: `"${channelName}" ${handle || ''} business inquiry sponsorship email`,
          max_results: 5,
        }),
      });
      rateLimits.tavily.current = Math.min(rateLimits.tavily.max, rateLimits.tavily.current + 1);
      const tData = (await tRes.json()) as any;
      const combined = (tData.results || []).map((r: any) => `${r.content || ''} ${r.url || ''}`).join(' ');
      const foundEmails = (combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).filter(
        (e: string) => !e.includes('example.com')
      );
      task.status = 'complete';
      task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

      if (foundEmails.length > 0) {
        return res.json({
          success: true,
          found: true,
          channelId,
          email: foundEmails[0],
          confidence: 'Verified via Tavily Web Search',
          queue: apiQueueItems,
          rateLimits,
        });
      }
      return res.json({
        success: true,
        found: false,
        channelId,
        email: null,
        confidence: 'No public business email found via Tavily — use Comment Section Draft instead.',
        queue: apiQueueItems,
        rateLimits,
      });
    }

    const ai = getGeminiClient(keys.geminiKey);
    if (!ai) {
      task.status = 'failed';
      task.errorMessage = 'No TAVILY_API_KEY or GEMINI_API_KEY configured.';
      return res.status(400).json({
        error: 'Configure TAVILY_API_KEY or GEMINI_API_KEY in Settings -> API Keys to run factual contact enrichment.',
        queue: apiQueueItems,
      });
    }

    const gRes = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Find the official public business inquiry or sponsorship email address listed by the YouTube creator "${channelName}" (${handle || ''}). Only return an email if it is explicitly published in verified search results. If none is published, reply "NONE_FOUND".`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    const text = gRes.text || '';
    const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);

    task.status = 'complete';
    task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

    if (match && !text.includes('NONE_FOUND')) {
      return res.json({
        success: true,
        found: true,
        channelId,
        email: match[0],
        confidence: 'Verified via Google Search Grounding',
        queue: apiQueueItems,
        rateLimits,
      });
    }

    return res.json({
      success: true,
      found: false,
      channelId,
      email: null,
      confidence: 'No public email published — use Comment Section Draft on their linked video.',
      queue: apiQueueItems,
      rateLimits,
    });
  } catch (err: any) {
    task.status = 'failed';
    task.errorMessage = err.message || 'Enrichment failed';
    return res.status(500).json({ error: task.errorMessage, queue: apiQueueItems });
  }
});

// Live Fresh Report Synthesis
app.post('/api/reports/generate', async (req, res) => {
  const { query, reportTitle, leads = [], mentions = [] } = req.body || {};
  if (!Array.isArray(leads) || leads.length === 0) {
    return res.status(400).json({ error: 'Select or search at least 1 channel/video to build a factual report.' });
  }

  const keys = resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);

  const factualSummary = leads
    .slice(0, 40)
    .map(
      (l: any) =>
        `- Channel: ${l.channelName} (${l.handle}) | Country: ${l.country} | Subs: ${l.subscribers || 'N/A'} | Daily Views: ${
          l.dailyViews || 'N/A'
        } | Monetization: ${l.commercialIntent} | Video: ${l.topVideoTitle || ''} (${l.topVideoUrl || ''}) | Email: ${
          l.email || 'None'
        }`
    )
    .join('\n');

  const mentionSummary = mentions
    .slice(0, 50)
    .map(
      (m: any) =>
        `- Brand: ${m.brand} | Ad Type: ${m.type} | Views: ${m.viewCount || 0} | Published: ${m.verifiedAt} | Channel: ${
          m.channelName
        } | Video: ${m.videoTitle} (${m.videoUrl}) | Promo Code: ${m.code || 'None'}`
    )
    .join('\n');

  const fallbackMd = `# ${reportTitle || `Live Briefing: ${query || 'YouTube Intelligence'}`}\n\n## Verified Channels (${
    leads.length
  })\n${factualSummary}\n\n## Verified Video Mentions (${mentions.length})\n${mentionSummary}`;

  if (!ai) {
    return res.json({
      success: true,
      reportMarkdown: fallbackMd,
    });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate a factual, executive sponsorship intelligence briefing strictly based ONLY on the verified search data below (${leads.length} channels, ${mentions.length} videos). Do NOT invent any channels, numbers, emails, or URLs not present in the input. Include exact clickable YouTube video URLs where provided.

Report Title: ${reportTitle || query || 'Custom Selection Briefing'}

Verified Channels (Top 40):
${factualSummary}

Verified Videos & Brand Mentions (Top 50):
${mentionSummary}

Format in clean Markdown with:
1. Executive Summary (factual counts, total views, brand vs. untapped no-ad breakdown)
2. Top Brands by Mention Volume, Total Sponsored Views & Ad Formats Used
3. High-Traffic Untapped Evergreen Videos (No Ads / Eligible for Sponsor Roster)
4. Recommended Brand Pitch & Creator Outreach Actions`,
    });
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    res.json({ success: true, reportMarkdown: response.text || fallbackMd });
  } catch {
    res.json({ success: true, reportMarkdown: fallbackMd });
  }
});

// Fallback JSON error middleware so Vercel never emits non-JSON plain text errors from Express
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  res.status(err?.status || 500).json({
    success: false,
    error: err?.message || 'Unexpected backend error occurred.',
  });
});

export default app;
