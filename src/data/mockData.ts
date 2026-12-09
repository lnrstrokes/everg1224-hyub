import { StrategyPack, NichePack } from '../types';

export const preloadedNichePacks: NichePack[] = [
  {
    name: 'Real Estate & PropTech (Cross-Niche)',
    density: 79,
    sampleKeywords: ['real estate CRM software', 'rental property cash flow analysis', 'realtor lead generation workflow'],
  },
  {
    name: 'Personal Finance & Accounting (Cross-Niche)',
    density: 86,
    sampleKeywords: ['investing apps review', 'small business bookkeeping tools', 'portfolio tracker tutorial'],
  },
  {
    name: 'Education & Productivity (Cross-Niche)',
    density: 81,
    sampleKeywords: ['online course platform', 'how to use Notion', 'workflow automation tools'],
  },
  {
    name: 'Design & AI Core Benchmarks',
    density: 84,
    sampleKeywords: ['Figma workflow tutorial', 'best AI tools 2026', 'AI coding assistant review'],
  },
];

export const preloadedKeywordPacks: string[] = [
  'real estate CRM software',
  'investing apps review',
  'how to use Notion',
  'Figma workflow tutorial',
  'online course platform',
  'best AI tools 2026',
];

export const defaultStrategyPacks: StrategyPack[] = [
  {
    id: 'strat_1',
    name: 'Cross-Niche Arbitrage: Real Estate & Finance Clean Slots',
    niche: 'Cross-Niche Arbitrage',
    keywords: ['real estate CRM software', 'investing apps review', 'small business bookkeeping tools'],
    locations: ['US', 'CA', 'GB', 'AU'],
    brands: ['HubSpot', 'Notion', 'Linear', 'QuickBooks'],
    durationDays: 3,
    isActive: true,
    description:
      'Acquire high-traffic clean videos in Real Estate and Finance verticals where AI brands reach buyers across less saturated placement inventory than AI-niche channels.',
  },
  {
    id: 'strat_2',
    name: 'Productivity & Design Clean Video Sweep',
    niche: 'Productivity & Design',
    keywords: ['how to use Notion', 'Figma workflow tutorial', 'workflow automation tools'],
    locations: ['US', 'GB', 'DE', 'SG'],
    brands: ['Notion', 'Figma', 'Make.com', 'Linear'],
    durationDays: 5,
    isActive: false,
    description:
      'Identify productivity and design tutorials with zero text-based commercial signals and strong AI software buyer overlap.',
  },
  {
    id: 'strat_4',
    name: '3-Day Pathway: Day 1 Discovery',
    niche: '3-Day Earning Pathway',
    keywords: [
      'best AI video generators 2027',
      'n8n automation tutorial',
      'Skool vs Kajabi',
      'best web hosting for beginners',
      'vibe coding tutorial',
      'YouTube SEO tools',
    ],
    locations: ['US', 'GB', 'CA', 'AU'],
    brands: ['Higgsfield', 'Hostinger', 'Vidiq', 'HubSpot'],
    durationDays: 3,
    isActive: false,
    description:
      'Runs all six core Day 1 searches in one click (append mode). Then filter, export, and follow Day 2 and Day 3 steps.',
  },
  {
    id: 'strat_3',
    name: 'EdTech & Knowledge Worker Verticals',
    niche: 'Education',
    keywords: ['online course platform', 'study abroad scholarship', 'research paper workflow'],
    locations: ['US', 'DE', 'JP', 'SG'],
    brands: ['Coursera', 'Gamma', 'Perplexity'],
    durationDays: 4,
    isActive: false,
    description:
      'Discover high-engagement educational tutorials with clean descriptions for affiliate, top-comment, or integrated placements.',
  },
];
