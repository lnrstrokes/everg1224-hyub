import { Lead, Mention, StrategyPack, ReportTemplate } from '../types';

export const defaultLeads: Lead[] = [
  {
    id: 'lead_1',
    channelName: 'The AI Advantage',
    handle: '@aiadvantage',
    subscribers: 420000,
    dailyViews: 85000,
    monthlyViews: 2550000,
    engagementRate: 5.8,
    regionTier: 1,
    country: 'US',
    commercialIntent: 'High (3.4 links/vid)',
    accessibility: 'Email Found',
    email: 'partnerships@aiadvantage.io',
    emailConfidence: 'High Confidence (YouTube About)',
    score: 94,
    niche: 'AI tools',
    verifiedMentions: 14,
    activeSponsors: ['Notion', 'Taskade', 'Make.com'],
    primaryType: 'sponsored_video'
  },
  {
    id: 'lead_2',
    channelName: 'DevQuickTips',
    handle: '@devquicktips',
    subscribers: 185000,
    dailyViews: 42000,
    monthlyViews: 1260000,
    engagementRate: 6.2,
    regionTier: 1,
    country: 'UK',
    commercialIntent: 'Medium (1.8 links/vid)',
    accessibility: 'Email Found',
    email: 'sponsor@devquicktips.com',
    emailConfidence: 'Via Tavily',
    score: 88,
    niche: 'Developer tooling',
    verifiedMentions: 9,
    activeSponsors: ['NordVPN', 'GitKraken'],
    primaryType: 'ad_read'
  },
  {
    id: 'lead_3',
    channelName: 'Global Scholar Hub',
    handle: '@globalscholarhub',
    subscribers: 310000,
    dailyViews: 65000,
    monthlyViews: 1950000,
    engagementRate: 7.1,
    regionTier: 2,
    country: 'DE',
    commercialIntent: 'High (2.9 links/vid)',
    accessibility: 'Email Found',
    email: 'inquiries@globalscholar.org',
    emailConfidence: 'High Confidence (YouTube About)',
    score: 91,
    niche: 'Scholarship & study abroad',
    verifiedMentions: 11,
    activeSponsors: ['Preply', 'Prodigy Finance'],
    primaryType: 'affiliate'
  },
  {
    id: 'lead_4',
    channelName: 'FinTech Pulse Daily',
    handle: '@fintechpulse',
    subscribers: 95000,
    dailyViews: 28000,
    monthlyViews: 840000,
    engagementRate: 4.4,
    regionTier: 1,
    country: 'US',
    commercialIntent: 'Very High (4.1 links/vid)',
    accessibility: 'No Email',
    email: null,
    emailConfidence: null,
    score: 82,
    niche: 'Finance',
    verifiedMentions: 16,
    activeSponsors: ['Robinhood', 'TradingView', 'Ledger'],
    primaryType: 'co_branding'
  },
  {
    id: 'lead_5',
    channelName: 'Creative Flow Lab',
    handle: '@creativeflow',
    subscribers: 540000,
    dailyViews: 110000,
    monthlyViews: 3300000,
    engagementRate: 4.9,
    regionTier: 1,
    country: 'CA',
    commercialIntent: 'Medium (2.0 links/vid)',
    accessibility: 'Email Found',
    email: 'collabs@creativeflowlab.tv',
    emailConfidence: 'High Confidence (YouTube About)',
    score: 93,
    niche: 'Productivity',
    verifiedMentions: 18,
    activeSponsors: ['Skillshare', 'Epidemic Sound', 'Notion'],
    primaryType: 'sponsored_video'
  }
];

export const defaultMentions: Mention[] = [
  {
    id: 'men_1',
    brand: 'Notion',
    channelName: 'The AI Advantage',
    videoTitle: 'Automate Your Entire Brain with Notion AI 2.0',
    videoId: 'dQw4w9WgXcQ',
    timestampSeconds: 272,
    timestampFormatted: '4:32',
    type: 'sponsored_video',
    code: 'ADVANTAGE20',
    snippet: 'This video is proudly sponsored by Notion. Use code ADVANTAGE20 or click notion.so/aiadvantage to try Notion AI workspace free.',
    location: 'Description & Pinned Comment',
    verifiedAt: '2026-11-28'
  },
  {
    id: 'men_2',
    brand: 'NordVPN',
    channelName: 'DevQuickTips',
    videoTitle: 'Secure Remote Development on Cloud Instances',
    videoId: 'jNQXAC9IVRw',
    timestampSeconds: 185,
    timestampFormatted: '3:05',
    type: 'ad_read',
    code: 'DEVQUICK',
    snippet: 'Special thanks to NordVPN for partnering with us. Go to nordvpn.com/devquick for 70% off + 4 extra months.',
    location: 'Pinned Comment',
    verifiedAt: '2026-11-30'
  },
  {
    id: 'men_3',
    brand: 'Preply',
    channelName: 'Global Scholar Hub',
    videoTitle: 'Top 5 Full Scholarships in Europe (2027 Intake)',
    videoId: 'L_LUpnjgPso',
    timestampSeconds: 410,
    timestampFormatted: '6:50',
    type: 'affiliate',
    code: 'SCHOLAR50',
    snippet: 'Prepare for IELTS and TOEFL interviews with 1-on-1 tutors on Preply. Link: preply.com/scholar (Use code SCHOLAR50).',
    location: 'Description',
    verifiedAt: '2026-12-01'
  },
  {
    id: 'men_4',
    brand: 'TradingView',
    channelName: 'FinTech Pulse Daily',
    videoTitle: 'Market Liquidity Analysis & Quantitative Setups',
    videoId: '9bZkp7q19f0',
    timestampSeconds: 98,
    timestampFormatted: '1:38',
    type: 'product_placement',
    code: 'FINPULSE',
    snippet: 'Charting powered by TradingView. Get 30 days trial via tradingview.com/?aff=finpulse.',
    location: 'Description',
    verifiedAt: '2026-12-02'
  },
  {
    id: 'men_5',
    brand: 'Skillshare',
    channelName: 'Creative Flow Lab',
    videoTitle: 'My Minimalist Studio Setup for Maximum Output',
    videoId: 'kJQP7kiw5Fk',
    timestampSeconds: 320,
    timestampFormatted: '5:20',
    type: 'sponsored_video',
    code: 'CREATIVEFLOW',
    snippet: 'Sign up through skillshare.com/creativeflow to get your first month free. Sponsored by Skillshare.',
    location: 'Description & Pinned Comment',
    verifiedAt: '2026-12-03'
  }
];

export const defaultStrategyPacks: StrategyPack[] = [
  {
    id: 'strat_1',
    name: '3-Day Fast Earn: AI & Developer Tools',
    niche: 'AI Tools',
    keywords: ['AI tools', 'Notion tutorial', 'developer tools', 'productivity software'],
    locations: ['US', 'CA', 'UK', 'AU'],
    brands: ['Notion', 'Taskade', 'Make.com', 'Linear', 'Vercel'],
    durationDays: 3,
    isActive: true,
    description: 'Day 1: Discover 50 channels. Day 2: Validate top 10 by fit score & email. Day 3: Generate executive report & pitch queue.'
  },
  {
    id: 'strat_2',
    name: 'FinTech & Wealth Arbitrage Sprint',
    niche: 'Finance',
    keywords: ['crypto portfolio', 'stock analysis', 'passive income 2027', 'trading setup'],
    locations: ['US', 'UK', 'SG', 'DE'],
    brands: ['Robinhood', 'TradingView', 'Ledger', 'Coinbase'],
    durationDays: 5,
    isActive: false,
    description: 'Target high-intent personal finance channels with premium Tier 1 CPM rates ($18–$24).'
  },
  {
    id: 'strat_3',
    name: 'EdTech & Global Scholarship Campaign',
    niche: 'Study Abroad',
    keywords: ['study abroad 2027', 'full scholarship', 'IELTS preparation', 'university admissions'],
    locations: ['DE', 'FR', 'JP', 'SG'],
    brands: ['Preply', 'Prodigy Finance', 'Coursera', 'Duolingo'],
    durationDays: 4,
    isActive: false,
    description: 'Capture high engagement Tier 2 scholarship channels with high affiliate conversion density.'
  }
];

export const defaultReportTemplates: ReportTemplate[] = [
  {
    id: 'rep_1',
    title: 'State of AI Tool Sponsorships Q4 2026',
    category: 'AI Tools',
    channelsCount: 50,
    benchmarkCpm: 16.50,
    price: '$297',
    description: 'Comprehensive analysis of top AI creator sponsorships, active brand spenders, and 60s integration rates.'
  },
  {
    id: 'rep_2',
    title: 'VPN & Cybersecurity Market Intelligence',
    category: 'Cybersecurity',
    channelsCount: 42,
    benchmarkCpm: 15.00,
    price: '$347',
    description: 'Deep dive into NordVPN, ExpressVPN, and Proton integration frequencies across dev and tech channels.'
  },
  {
    id: 'rep_3',
    title: 'EdTech & Study Abroad Sponsor Landscape',
    category: 'EdTech',
    channelsCount: 35,
    benchmarkCpm: 8.50,
    price: '$197',
    description: 'Regional arbitrage report on Tier 2 European and Asian education creators.'
  }
];
