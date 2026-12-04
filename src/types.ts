export type TabType = 'dashboard' | 'leads' | 'mentions' | 'market' | 'queue' | 'strategy' | 'ai' | 'reports' | 'outreach' | 'settings';
export type ViewMode = 'table' | 'cards';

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
  dynamicScore?: number;
}

export interface Mention {
  id: string;
  brand: string;
  channelName: string;
  videoTitle: string;
  videoId: string;
  timestampSeconds: number;
  timestampFormatted: string;
  type: 'sponsored_video' | 'ad_read' | 'affiliate' | 'product_placement' | 'co_branding';
  code: string | null;
  snippet: string;
  location: string;
  verifiedAt: string;
}

export interface ApiQueueItem {
  id: string;
  requestType: 'youtube_scrape' | 'tavily_enrich' | 'gemini_query';
  status: 'pending' | 'processing' | 'complete' | 'failed';
  priority: 'high' | 'normal' | 'low';
  scheduledAt: string;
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

export interface ReportTemplate {
  id: string;
  title: string;
  category: string;
  channelsCount: number;
  benchmarkCpm: number;
  price: string;
  description: string;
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

export interface ApiKeys {
  gemini: boolean;
  groq: boolean;
  youtube: boolean;
  search: boolean;
  outreach: boolean;
  [key: string]: boolean;
}
