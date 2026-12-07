/**
 * Comment-intelligence tests.
 *
 * The classifier makes INFERRED claims about buyer intent and sentiment, so the
 * tests focus on the failure modes that would make those claims dishonest:
 *   - claiming a level from too few comments
 *   - reading intent into words that merely contain an intent word
 *   - treating missing comments as "no intent" instead of "unknown"
 *   - letting neutral volume drag a sentiment score toward false mildness
 */

import {
  analyseComments,
  analyseCommentIntent,
  analyseCommentSentiment,
  summariseCommentSignals,
  MIN_COMMENTS_FOR_INFERENCE,
} from '../src/utils/commentIntelligence.js';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('\n=== 1. Missing comments degrade to unknown, never to "none" ===');
{
  const r = analyseComments(null);
  check('null comments -> insufficientData', r.intent.insufficientData === true);
  check('null comments -> demandLevel unknown (not none)', r.intent.demandLevel === 'unknown', r.intent.demandLevel);
  check('null comments -> zero scanned', r.intent.commentsScanned === 0);
  check('null comments -> null polarity (not 0)', r.sentiment.polarity === null);
  check('empty array behaves the same', analyseComments([]).intent.demandLevel === 'unknown');
  check('all-whitespace comments are ignored', analyseComments(['   ', '\n']).intent.commentsScanned === 0);
}

console.log('\n=== 2. Small samples refuse to infer ===');
{
  const few = ['where to buy this', 'how much is it'];
  const r = analyseCommentIntent(few);
  check(`below MIN_COMMENTS (${MIN_COMMENTS_FOR_INFERENCE}) -> insufficientData`, r.insufficientData === true);
  check('small sample still reports raw counts', r.intentCount === 2);
  check('small sample demandLevel is unknown', r.demandLevel === 'unknown', r.demandLevel);
}

console.log('\n=== 3. Purchase intent is detected ===');
{
  const c = [
    'where can i buy this?',
    'how much does it cost',
    'any discount code?',
    'great video thanks',
    'subscribed!',
  ];
  const r = analyseCommentIntent(c);
  check('4/5 intent comments -> high', r.demandLevel === 'high', r.demandLevel);
  check('names the phrases it matched', r.intentPhrases.includes('where to buy'), r.intentPhrases.join(','));
  check('records verbatim examples', r.intentExamples.length > 0);
  check('examples are truncated for report safety', r.intentExamples.every((e) => e.length <= 141));
}

console.log('\n=== 4. Word-boundary matching (no substring false positives) ===');
{
  // "workshop" contains "works"; "greatest" contains "great".
  const r = analyseCommentSentiment(['greatest workshop ever', 'workshop again', 'another workshop']);
  check('"workshop" does not count as positive "works"', r.positive === 0, `positive=${r.positive}`);
  check('"greatest" does not count as positive "great"', r.positive === 0, `positive=${r.positive}`);

  const intent = analyseCommentIntent([
    'this is a workshop about pricing tables',
    'workshop number two',
    'workshop three',
  ]);
  check('"workshop" is not purchase intent', intent.intentCount === 0, `intent=${intent.intentCount}`);
}

console.log('\n=== 5. Neutral volume does not dilute sentiment ===');
{
  // 1 clearly positive, 1 clearly negative, many neutral.
  const c = ['absolutely love this', 'this is terrible', 'ok', 'first', 'here early'];
  const r = analyseCommentSentiment(c);
  check('neutral comments are counted separately', r.neutral === 3, `neutral=${r.neutral}`);
  check('positiveShare ignores neutrals -> 50%', r.positiveSharePct === 50, `got ${r.positiveSharePct}`);
  check('polarity is from lexicon hits, not share', r.polarity !== null);
}

console.log('\n=== 6. Neutral-only sample reports no opinion, not 0% ===');
{
  const r = analyseCommentSentiment(['ok', 'first', 'here early', 'nice']);
  check('no opinionated comments -> positiveSharePct null', r.positiveSharePct === null, `got ${r.positiveSharePct}`);
  check('no lexicon hits -> polarity null', r.polarity === null, `got ${r.polarity}`);
}

console.log('\n=== 7. Summary string is honest about thin data ===');
{
  const thin = summariseCommentSignals(analyseComments(['thanks']));
  check('thin sample says so', /too few/i.test(thin || ''), thin || 'null');
  const none = summariseCommentSignals(analyseComments(null));
  check('no comments -> no summary at all', none === null);
  const rich = summariseCommentSignals(
    analyseComments(['where to buy', 'how much is it', 'love this', 'great', 'subscribed'])
  );
  check('rich sample names intent and sentiment', /purchase intent/i.test(rich || ''), rich || 'null');
}

console.log('\n=== 8. Total function — never throws on hostile input ===');
{
  let threw = false;
  try {
    analyseComments([undefined as any, null as any, 123 as any, '', 'where to buy it now']);
  } catch {
    threw = true;
  }
  check('mixed garbage input does not throw', threw === false);
}

console.log('\n==================================================');
console.log(failed === 0 ? `RESULT: ${passed} passed, 0 failed` : `RESULT: ${passed} passed, ${failed} FAILED`);
console.log('==================================================');

if (failed > 0) process.exit(1);
