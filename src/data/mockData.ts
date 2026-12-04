import { StrategyPack, NichePack } from '../types';

export const preloadedNichePacks: NichePack[] = [
  {
    name: 'AI & Developer Tools',
    density: 82,
    sampleKeywords: ['best AI tools 2026', 'Notion AI workflow', 'AI coding assistant review'],
  },
  {
    name: 'Personal Finance & Wealth',
    density: 88,
    sampleKeywords: ['investing apps review', 'index fund portfolio', 'credit card points strategy'],
  },
  {
    name: 'Study Abroad & EdTech',
    density: 74,
    sampleKeywords: ['full scholarship abroad', 'IELTS preparation tips', 'online course platform'],
  },
  {
    name: 'Digital Productivity & Security',
    density: 68,
    sampleKeywords: ['how to use Notion', 'best VPN review', 'minimalist desk setup'],
  },
];

export const preloadedKeywordPacks: string[] = [
  'best AI tools 2026',
  'how to use Notion',
  'VPN review',
  'online course platform',
  'developer productivity tools',
];

export const defaultStrategyPacks: StrategyPack[] = [
  {
    id: 'strat_1',
    name: '3-Day Fast Earn: AI & Developer Tools',
    niche: 'AI Tools',
    keywords: ['best AI tools 2026', 'Notion tutorial', 'developer tools', 'productivity software'],
    locations: ['US', 'CA', 'GB', 'AU'],
    brands: ['Notion', 'Taskade', 'Make.com', 'Linear', 'Vercel'],
    durationDays: 3,
    isActive: true,
    description:
      'Day 1: Run fresh discovery on AI Tools videos. Day 2: Validate top leads by fit score, engagement & email/comment access. Day 3: Export live briefing & paste cold outreach comments.',
  },
  {
    id: 'strat_2',
    name: 'FinTech & Wealth Arbitrage Sprint',
    niche: 'Finance',
    keywords: ['stock analysis tools', 'trading platform review', 'passive income portfolio'],
    locations: ['US', 'GB', 'SG', 'DE'],
    brands: ['Robinhood', 'TradingView', 'Ledger', 'Coinbase'],
    durationDays: 5,
    isActive: false,
    description: 'Discover active personal finance creators publishing high-CPM tutorials and tool reviews.',
  },
  {
    id: 'strat_3',
    name: 'EdTech & Global Scholarship Campaign',
    niche: 'Study Abroad',
    keywords: ['study abroad scholarship', 'IELTS preparation', 'online learning platform'],
    locations: ['DE', 'FR', 'JP', 'SG'],
    brands: ['Preply', 'Prodigy Finance', 'Coursera', 'Duolingo'],
    durationDays: 4,
    isActive: false,
    description: 'Discover Tier 2 high-engagement educational creators for regional CPM arbitrage.',
  },
];
