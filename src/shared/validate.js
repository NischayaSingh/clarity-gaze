/**
 * Safety checks on model output. A small model can drop an amount, flip a
 * "not", or make something up; on a bank or government page that is worse than
 * no help at all. Anything that fails falls back to the rule-based rewrite.
 */
import { countWords } from './simplify-rules.js';

const numbersIn = (text) =>
  new Set((text.match(/\d+(?:[.,/:-]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '')));

const NEGATION = /\b(not|no|never|without|unless|cannot|can't|don't|won't|isn't|aren't|neither|nor|except)\b/gi;

// Words that set the direction of a condition or deadline, or add a way out.
// Each may appear in the rewrite only if the original says the same thing.
const DIRECTION = {
  before: /\b(before|prior|by|earlier than|until|advance)\b/i,
  after: /\b(after|subsequent\w*|later than|upon|thereafter|following|once|beyond)\b/i,
  until: /\b(until|till)\b/i,
  unless: /\b(unless|except\w*)\b/i,
  only: /\b(only|exclusively|solely)\b/i,
  without: /\b(without|unless|except\w*)\b/i,
  permission: /\b(permission|permit\w*|permissible|allow\w*|sanction|approval)\b/i,
};

const STOPWORDS = new Set(
  'the a an and or of to in on for by with is are be was were will must can may if you your it this that these those as at from have has do does not no'.split(' '),
);

const contentWords = (text) =>
  (text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOPWORDS.has(w)).map((w) => w.slice(0, 5));

/** Turn raw model text into clean bullet strings. */
export function parseBullets(output) {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^(?:[-*•]|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').replace(/\*\*/g, '').trim())
    .filter(Boolean);
}

/** @returns {string|null} why the bullets are unsafe, or null if they pass. */
export function rejectionReason(source, bullets) {
  const needed = countWords(source) > 30 ? 2 : 1;
  if (bullets.length < needed || bullets.length > 10) return 'wrong number of points';
  const joined = bullets.join(' ');
  if (new Set(bullets.map((b) => b.toLowerCase())).size !== bullets.length) return 'repeated points';

  const ratio = countWords(joined) / countWords(source);
  if (ratio < 0.35) return 'too much left out';
  if (ratio > 1.3) return 'longer than the original';

  const before = numbersIn(source);
  const after = numbersIn(joined);
  if ([...before].some((n) => !after.has(n))) return 'a number was dropped';
  if ([...after].some((n) => !before.has(n))) return 'a number was added';

  const negationsBefore = (source.match(NEGATION) ?? []).length;
  const negationsAfter = (joined.match(NEGATION) ?? []).length;
  if (negationsAfter < negationsBefore) return 'a "not" or "unless" was lost';

  for (const [word, saidAs] of Object.entries(DIRECTION)) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(joined) && !saidAs.test(source)) return `"${word}" was not in the original`;
  }

  const known = new Set(contentWords(source));
  const produced = contentWords(joined);
  if (produced.filter((w) => known.has(w)).length / Math.max(produced.length, 1) < 0.6) {
    return 'too much new wording';
  }
  return null;
}
