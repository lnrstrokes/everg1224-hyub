export type TabType =
  | 'dashboard'
  | 'leads'
  | 'mentions'
  | 'market'
  | 'queue'
  | 'strategy'
  | 'ai'
  | 'reports'
  | 'outreach'
  | 'approve'
  | 'settings';
export type ViewMode = 'table' | 'cards';
export type DateWindow = 'all' | '30d' | '60d' | '90d' | 'older_90d';

export interface LastThreeVideo {
  videoId: string;
  title: string;
  url: string;
  publishedAt: string | null;
  daysSincePublished: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  engagementRatePct: number | null;
  fetchedAtUtc: string;
  source: string;
}

export type LastThreeConsistency = 'consistent' | 'mixed' | 'single_video_dependent' | 'insufficient_data';

export interface LastThreeUploads {
  status: 'ok' | 'insufficient' | 'unavailable';
  reason: string | null;
  requested: number;
  returned: number;
  videos: LastThreeVideo[];
  totalViews: number | null;
  medianViews: number | null;
  meanViews: number | null;
  topVideoSharePct: number | null;
  videosAboveThreshold: number;
  thresholdViews: number | null;
  consistency: LastThreeConsistency;
  consistencyNote: string;
  scoreAdjustment: number;
  fetchedAtUtc: string;
  source: string;
}

export interface Lead {
  id: string;
  channelName: string;
  handle: string;
  subscribers: number;
  dailyViews: number;
  monthlyViews: number;
  engagementRate: number;
  regionTier: number;
  country: string;
  commercialIntent: string;
  accessibility: 'Email Found' | 'No Email';
  email: string | null;
  emailConfidence: string | null;
  score: number;
  niche: string;
  verifiedMentions: number;
  activeSponsors: string[];
  primaryType: string;
  hasAdsOrMonetization?: boolean;
  isUntappedEvergreen?: boolean;
  evergreenScore?: number;
  topVideoId?: string;
  topVideoTitle?: string;
  topVideoUrl?: string;
  publishedAt?: string;
  daysSincePublished?: number;
  commentDraft?: string;
  commented?: boolean;
  commentedAt?: string;
  source?: string;
  dynamicScore?: number;
  /** Flag set when video title/description contains high-risk sentiment keywords (scam, expose, critique, fake, warning, avoid, danger, accident) */
  isHighRisk: boolean;
  /** Last three uploads, measured. Advisory signal — never a filter. */
  lastThree?: LastThreeUploads;
  scoreBreakdown?: {
    lastThreeAdjustment?: number;
    lastThreeConsistency?: LastThreeConsistency;
    [key: string]: unknown;
  };
}

export interface Mention {
  id: string;
  brand: string;
  category?: string;
  channelName: string;
  channelId?: string;
  videoTitle: string;
  videoId: string;
  videoUrl: string;
  thumbnailUrl?: string;
  timestampSeconds: number;
  timestampFormatted: string;
  hasExplicitTimestamp?: boolean;
  type: 'sponsored_video' | 'ad_read' | 'affiliate' | 'donation' | 'product_placement' | 'co_branding' | 'unsponsored';
  code: string | null;
  snippet: string;
  location: string;
  verifiedAt: string;
  viewCount?: number;
  dailyViews?: number;
  daysSincePublished?: number;
  hasAdsOrMonetization?: boolean;
  isUntappedEvergreen?: boolean;
  evergreenScore?: number;
  commentDraft: string;
  source?: string;
}

export interface SavedReport {
  id: string;
  title: string;
  category: string;
  reportType: 'full_market' | 'untapped_evergreen' | 'competitor_spend' | 'custom_selection';
  createdAt: string;
  channelsCount: number;
  videosCount: number;
  totalViews: number;
  estMonthlyReach: number;
  markdown: string;
  leads: Lead[];
  mentions: Mention[];
  /**
   * The canonical report object this report was built from. When present, the
   * card, executive summary and body all render from it — never recomputed.
   */
  canonical?: import('./report/canonical').CanonicalReport;
}

export interface ApiQueueItem {
  id: string;
  requestType: 'youtube_scrape' | 'tavily_enrich' | 'gemini_query';
  status: 'pending' | 'processing' | 'complete' | 'failed';
  priority: 'high' | 'normal' | 'low';
  query?: string;
  scheduledAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface StrategyPack {
  id: string;
  name: string;
  niche: string;
  keywords: string[];
  locations: string[];
  brands: string[];
  durationDays: number;
  isActive: boolean;
  description: string;
}

export interface NichePack {
  name: string;
  density: number;
  sampleKeywords: string[];
}

export interface CpmSettings {
  tier1Min: number;
  tier1Max: number;
  tier2Min: number;
  tier2Max: number;
  tier3Min: number;
  tier3Max: number;
}

export interface Quotas {
  mentions_tracked: number;
  market_snaps: number;
  discovery_runs: number;
}

export interface IntegrationStatus {
  gemini: boolean;
  youtube: boolean;
  youtubePartner: boolean;
  tavily: boolean;
  youtubeSource?: string;
  youtubePartnerSource?: string;
  geminiSource?: string;
  tavilySource?: string;
}

export interface ApiCredentialsConfig {
  youtubeKey: string;
  youtubePartnerKey: string;
  geminiKey: string;
  tavilyKey: string;
  preferPartnerYoutube: boolean;
}

export interface AdminAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'override' | 'unconfigured';
  hasResetCode: boolean;
  authenticated: boolean;
}

