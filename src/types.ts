export type TabType =
  | 'dashboard'
  | 'leads'
  | 'mentions'
  | 'market'
  | 'queue'
  | 'strategy'
  | 'ai'
  | 'reports'
  | 'intel'
  | 'opportunities'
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
  /** Source where email was discovered. */
  contactSource?: 'channel_description' | 'website' | 'manual' | 'WhatsApp' | 'none';
  /** When the lead was last contacted (UTC ISO). */
  lastContactedAt?: string;
  /** How many times this lead has been contacted (first emails only). */
  contactCount?: number;
  /** Public phone number (for WhatsApp outreach). */
  phone?: string;
  /** WhatsApp contact link (generated from phone). */
  whatsappLink?: string;
  score: number;
  niche: string;
  verifiedMentions: number;
  activeSponsors: string[];
  primaryType: string;
  hasAdsOrMonetization?: boolean;
  isUntappedEvergreen?: boolean;
  evergreenScore?: number;
  creatorOpportunityScore?: number;
  opportunityBreakdown?: {
    recentActivity: 'ACTIVE' | 'ACTIVE_LOW' | 'INACTIVE' | 'UNKNOWN';
    lifetimeAttention: 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN';
    publishingConsistency: 'CONSISTENT' | 'IRREGULAR' | 'UNKNOWN';
    categoryRelevance: 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN';
    commercialHistory: 'ACTIVE' | 'NONE' | 'UNKNOWN';
    contactAvailability: 'EMAIL' | 'LINKEDIN' | 'NONE' | 'UNKNOWN';
    brandSuitability: 'SUITABLE' | 'PARTIAL' | 'UNSUITABLE' | 'UNKNOWN';
  };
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
  /** Human-only opt-in: channel has agreed to be on the verified roster. Never auto-set. */
  verifiedRoster?: boolean;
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
  /** Evidence status: OBSERVED / INFERRED / VERIFIED / UNKNOWN / NOT DETECTED / NEEDS REVIEW.
   * Automated detection ≠ human verification. VERIFIED is human-only. Not equated with UNMONETISED. */
  evidenceStatus?: 'OBSERVED' | 'INFERRED' | 'VERIFIED' | 'UNKNOWN' | 'NOT DETECTED' | 'NEEDS REVIEW';
  viewCount?: number;
  dailyViews?: number;
  daysSincePublished?: number;
  hasAdsOrMonetization?: boolean;
  isUntappedEvergreen?: boolean;
  evergreenScore?: number;
  commentDraft: string;
  source?: string;
  /**
   * Comment-derived signals (purchase intent, sentiment). INFERRED, not
   * measured fact — a keyword classifier over the top comments only. Absent
   * when no comments were retrievable, which callers must treat as unknown.
   */
  commentIntent?: {
    demandLevel: 'none' | 'low' | 'medium' | 'high' | 'unknown';
    intentCount: number;
    commentsScanned: number;
    intentPhrases: string[];
    intentExamples: string[];
    insufficientData: boolean;
  };
  commentSentiment?: {
    positive: number;
    negative: number;
    neutral: number;
    commentsScanned: number;
    positiveSharePct: number | null;
    polarity: number | null;
    insufficientData: boolean;
    positiveExamples: string[];
    negativeExamples: string[];
  };
}

export interface SavedReport {
  id: string;
  title: string;
  category: string;
  reportType: 'full_market' | 'untapped_evergreen' | 'competitor_spend' | 'custom_selection';
  /** Human-friendly report category label (for display). */
  reportCategory?: 'Full Market' | 'Commercial Activity' | 'Untapped Evergreen' | 'Custom';
  /** Unique report ID (same as id, retained for explicit lineage). */
  reportId?: string;
  /** Parent dataset ID, where reports are generated from the same dataset. */
  parentDatasetId?: string;
  /** Report generation timestamp (UTC). */
  generationTimestampUtc?: string;
  /** Source snapshot timestamp — when the source data was captured. */
  sourceSnapshotTimestamp?: string;
  /** Search category/query that generated this report. */
  searchCategory?: string;
  /** Number of unique channels in this report's dataset. */
  uniqueChannels?: number;
  /** Number of unique videos in this report's dataset. */
  uniqueVideos?: number;
  /** Total snapshot views across all videos in this report. */
  totalSnapshotViews?: number;
  /** Classification methodology/version used to build this report. */
  classificationMethodologyVersion?: string;
  createdAt: string;
  channelsCount: number;
  videosCount: number;
  totalViews: number;
  estMonthlyReach: number;
  recentViews7d?: number;
  markdown: string;
  /**
   * A BOUNDED snapshot of the rows this report was built from (see
   * MAX_REPORT_ROWS). It is deliberately not the full dataset: a report used to
   * embed a second complete copy of the pool, which doubled storage on every
   * report and pushed a 2,000+ video install past its quota.
   * `leadsInSnapshot` / `mentionsInSnapshot` and `leadsTotal` / `mentionsTotal`
   * disclose the difference so the snapshot is never shown as the whole set.
   */
  leads: Lead[];
  mentions: Mention[];
  leadsInSnapshot?: number;
  mentionsInSnapshot?: number;
  leadsTotal?: number;
  mentionsTotal?: number;
  /** Set when server-side enrichment failed; the snapshot below is still valid. */
  serverError?: string;
  /**
   * The canonical report object this report was built from. When present, the
   * card, executive summary and body all render from it — never recomputed.
   */
  canonical?: import('./report/canonical').CanonicalReport;
  /**
   * Set when the report is moved to the archive. Reports are never hard-deleted:
   * "delete" archives, and the archive has no removal path in the app.
   */
  archivedAt?: string;
  /**
   * Google Drive archive state for this report.
   *  - 'uploading' — an upload is in flight; the local copy must stay.
   *  - 'archived'  — a Drive copy exists and is confirmed by file id; the local
   *                  copy may be deleted to reclaim space.
   *  - 'failed'    — the last upload attempt failed; the local copy stays and the
   *                  reason is in `driveError`.
   * Absent means it has never been uploaded.
   */
  driveStatus?: 'uploading' | 'archived' | 'failed';
  /** Drive file id, present once the archive upload succeeded. */
  driveFileId?: string;
  /** Link to the Drive copy, for the "open in Drive" action. */
  driveLink?: string;
  /** ISO timestamp of the last successful archive upload. */
  driveArchivedAt?: string;
  /** Human-readable reason the last upload failed. */
  driveError?: string;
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

