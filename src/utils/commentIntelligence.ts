/**
 * Comment intelligence — buyer intent and sentiment.
 *
 * WHY THIS EXISTS
 * The comment fetch already returns up to 5 top comments per video as plain
 * text (api/index.ts, `commentThreads`). Those comments were only being used as
 * a sponsorship signal source. They also carry a second, independent signal:
 * whether viewers are asking how to buy, how much it costs, or whether it works.
 *
 * A channel whose comments are full of "where do I get this" and "how much" is
 * a channel with demonstrated purchase demand — which is exactly the question a
 * sponsor is paying to answer. That is why this is worth extracting.
 *
 * WHAT THIS IS NOT
 * This is a keyword and lexicon classifier, not a language model. It reports
 * counts of matched patterns and names the patterns. It does not produce a
 * probability, and the output is labelled INFERRED wherever it is surfaced.
 * Every function here is pure and total: no throw, no network, no API cost.
 *
 * Zero marginal cost: this runs over comments the pipeline already fetched.
 */

/** A comment-derived signal, with the evidence that produced it. */
export interface CommentIntentResult {
  /** Number of comments that carried a purchase-intent pattern. */
  intentCount: number;
  /** Total comments examined for this video. */
  commentsScanned: number;
  /** Distinct intent phrases matched, e.g. ['where to buy', 'how much']. */
  intentPhrases: string[];
  /** Up to 3 verbatim comment excerpts, truncated, for the report. */
  intentExamples: string[];
  /** True when the comment sample is too small to say anything. */
  insufficientData: boolean;
  /** Coarse demand label derived from intentCount. Never a probability. */
  demandLevel: 'none' | 'low' | 'medium' | 'high' | 'unknown';
}

/** Sentiment over the same comment sample. */
export interface CommentSentimentResult {
  positive: number;
  negative: number;
  neutral: number;
  commentsScanned: number;
  /** positive / (positive + negative), 0-100, one decimal. Null if no opinion. */
  positiveSharePct: number | null;
  /** Mean lexical polarity in [-1, 1], one decimal. Null if no opinion. */
  polarity: number | null;
  insufficientData: boolean;
  /** Up to 2 verbatim excerpts per side, for the report. */
  positiveExamples: string[];
  negativeExamples: string[];
}

export interface CommentIntelligenceResult {
  intent: CommentIntentResult;
  sentiment: CommentSentimentResult;
}

/**
 * Purchase-intent patterns. Ordered loosely by specificity; each entry is a
 * labelled regex so a match can be reported as a human-readable phrase rather
 * than an opaque character range.
 *
 * Deliberately narrow. "link" alone is not intent (it is usually someone
 * asking the creator for a link that is already in the description, not a
 * buying signal), and generic approval words are left to the sentiment pass.
 */
const INTENT_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'where to buy', re: /\bwhere\s+(?:can\s+i|do\s+i|to)\s+(?:buy|get|purchase|order|subscribe)\b/i },
  { label: 'how much', re: /\b(?:how\s+much|what(?:'s|\s+is)\s+the\s+(?:price|cost))(?:\s+(?:is|was|does|do)\b)?/i },
  { label: 'price question', re: /\b(?:what(?:'s|\s+is)\s+(?:the\s+)?(?:price|cost)|(?:price|cost)\s+(?:please|pls|though|tho)\b|\b(?:is|are)\s+(?:it|this|they)\s+(?:expensive|cheap|affordable)|too\s+expensive)\b/i },
  { label: 'discount request', re: /\b(?:any\s+(?:discount|coupon|promo)|discount\s+code|coupon\s+code|referral\s+code)\b/i },
  { label: 'trial question', re: /\b(?:free\s+trial|trial\s+version|try\s+it\s+free|no\s+credit\s+card)\b/i },
  { label: 'does it work', re: /\b(?:does\s+(?:it|this|that)\s+(?:really\s+)?work|is\s+(?:it|this)\s+(?:worth\s+it|legit|any\s+good))\b/i },
  { label: 'signup intent', re: /\b(?:sign\s+me\s+up|how\s+do\s+i\s+(?:sign\s+up|subscribe|join)|want\s+to\s+(?:try|buy|subscribe))\b/i },
  { label: 'link request', re: /\b(?:link\s+in\s+(?:the\s+)?(?:description|bio)|send\s+(?:me\s+)?the\s+link|drop\s+the\s+link)\b/i },
];

/**
 * Sentiment lexicon. Small, explicit and auditable — the point is that a reader
 * can see exactly which words moved the score, not that the lexicon is large.
 * A learned model would be better and is out of scope at zero budget.
 */
const POSITIVE_WORDS = [
  'great', 'awesome', 'amazing', 'excellent', 'love', 'loved', 'helpful', 'useful',
  'best', 'fantastic', 'brilliant', 'recommend', 'thanks', 'thank you', 'works',
  'worked', 'worth it', 'game changer', 'game-changer', 'impressive', 'solid',
  'perfect', 'incredible', 'clear', 'underrated',
];

const NEGATIVE_WORDS = [
  'bad', 'terrible', 'awful', 'hate', 'hated', 'useless', 'waste', 'scam',
  'broken', 'worst', 'disappointing', 'disappointed', 'clickbait', 'misleading',
  'refund', 'overpriced', 'garbage', 'trash', 'boring', 'confusing', 'miss',
];

/** Below this many comments, return `insufficientData` rather than a number. */
export const MIN_COMMENTS_FOR_INFERENCE = 3;

function truncate(s: string, max = 140): string {
  const clean = (s || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + '…';
}

function countWordHits(text: string, words: string[]): number {
  const lower = ` ${text.toLowerCase()} `;
  let hits = 0;
  for (const w of words) {
    // Word-boundary match so "greatest" does not count as "great" and
    // "workshop" does not count as "works".
    const re = new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');
    if (re.test(lower)) hits += 1;
  }
  return hits;
}

/**
 * Analyse purchase intent across a video's top comments.
 *
 * Empty or missing input returns a well-formed "unknown" result rather than
 * throwing — a video with comments disabled must degrade to the current
 * behaviour, never break the scan.
 */
export function analyseCommentIntent(comments: string[] | null | undefined): CommentIntentResult {
  const list = Array.isArray(comments) ? comments.filter((c) => typeof c === 'string' && c.trim()) : [];

  if (list.length === 0) {
    return {
      intentCount: 0,
      commentsScanned: 0,
      intentPhrases: [],
      intentExamples: [],
      insufficientData: true,
      demandLevel: 'unknown',
    };
  }

  const phrases = new Set<string>();
  const examples: string[] = [];
  let intentCount = 0;

  for (const raw of list) {
    let hit = false;
    for (const { label, re } of INTENT_PATTERNS) {
      if (re.test(raw)) {
        phrases.add(label);
        hit = true;
      }
    }
    if (hit) {
      intentCount += 1;
      if (examples.length < 3) examples.push(truncate(raw));
    }
  }

  const insufficientData = list.length < MIN_COMMENTS_FOR_INFERENCE;

  // Thresholds are share-based, not count-based, so a 5-comment sample and a
  // 100-comment sample are judged on the same scale.
  const share = intentCount / list.length;
  let demandLevel: CommentIntentResult['demandLevel'];
  if (insufficientData) demandLevel = 'unknown';
  else if (share >= 0.5) demandLevel = 'high';
  else if (share >= 0.25) demandLevel = 'medium';
  else if (intentCount > 0) demandLevel = 'low';
  else demandLevel = 'none';

  return {
    intentCount,
    commentsScanned: list.length,
    intentPhrases: Array.from(phrases),
    intentExamples: examples,
    insufficientData,
    demandLevel,
  };
}

/**
 * Lexicon sentiment over the same comment sample.
 *
 * polarity = (posHits - negHits) / (posHits + negHits), in [-1, 1].
 * positiveSharePct = positiveComments / (positiveComments + negativeComments).
 * A comment with neither lexicon hit is neutral and is excluded from both
 * denominator calculations — otherwise a wall of neutral comments would drag
 * every channel toward a falsely mild score.
 */
export function analyseCommentSentiment(comments: string[] | null | undefined): CommentSentimentResult {
  const list = Array.isArray(comments) ? comments.filter((c) => typeof c === 'string' && c.trim()) : [];

  if (list.length === 0) {
    return {
      positive: 0,
      negative: 0,
      neutral: 0,
      commentsScanned: 0,
      positiveSharePct: null,
      polarity: null,
      insufficientData: true,
      positiveExamples: [],
      negativeExamples: [],
    };
  }

  let positive = 0;
  let negative = 0;
  let neutral = 0;
  let posHits = 0;
  let negHits = 0;
  const positiveExamples: string[] = [];
  const negativeExamples: string[] = [];

  for (const raw of list) {
    const p = countWordHits(raw, POSITIVE_WORDS);
    const n = countWordHits(raw, NEGATIVE_WORDS);
    posHits += p;
    negHits += n;

    if (p > n) {
      positive += 1;
      if (positiveExamples.length < 2) positiveExamples.push(truncate(raw));
    } else if (n > p) {
      negative += 1;
      if (negativeExamples.length < 2) negativeExamples.push(truncate(raw));
    } else {
      neutral += 1;
    }
  }

  const opinionated = positive + negative;
  const positiveSharePct = opinionated > 0 ? Number(((positive / opinionated) * 100).toFixed(1)) : null;
  const totalHits = posHits + negHits;
  const polarity = totalHits > 0 ? Number(((posHits - negHits) / totalHits).toFixed(1)) : null;

  return {
    positive,
    negative,
    neutral,
    commentsScanned: list.length,
    positiveSharePct,
    polarity,
    insufficientData: list.length < MIN_COMMENTS_FOR_INFERENCE,
    positiveExamples,
    negativeExamples,
  };
}

/** Convenience wrapper so the pipeline makes one call per video. */
export function analyseComments(comments: string[] | null | undefined): CommentIntelligenceResult {
  return {
    intent: analyseCommentIntent(comments),
    sentiment: analyseCommentSentiment(comments),
  };
}

/**
 * One-line, report-ready summary of a result, or null when there is nothing
 * defensible to say. Kept here so every surface words it identically.
 */
export function summariseCommentSignals(r: CommentIntelligenceResult): string | null {
  const { intent, sentiment } = r;
  if (intent.commentsScanned === 0) return null;

  if (intent.insufficientData) {
    return `Only ${intent.commentsScanned} comment${intent.commentsScanned === 1 ? '' : 's'} retrieved — too few to infer intent or sentiment.`;
  }

  const parts: string[] = [];
  if (intent.intentCount > 0) {
    parts.push(
      `${intent.intentCount}/${intent.commentsScanned} comments show purchase intent (${intent.intentPhrases.join(', ')})`
    );
  } else {
    parts.push(`no purchase-intent language in ${intent.commentsScanned} comments`);
  }
  if (sentiment.positiveSharePct !== null) {
    parts.push(`${sentiment.positiveSharePct}% of opinionated comments positive`);
  }
  return parts.join('; ') + '.';
}
