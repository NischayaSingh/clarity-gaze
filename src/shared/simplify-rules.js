/**
 * Deterministic plain-language rewriting. Runs instantly, needs no model, and
 * cannot invent facts: it only swaps known phrases and splits long sentences.
 */

// [pattern, replacement]. Longest / most specific first.
const PHRASES = [
  ['shall not be liable', 'is not responsible'],
  ['shall be liable to', 'can be made to'],
  ['shall be deemed to have been', 'will be treated as'],
  ['shall be deemed to be', 'will be treated as'],
  ['deemed to have been', 'treated as'],
  ['deemed to be', 'treated as'],
  ['due to the fact that', 'because'],
  ['notwithstanding the fact that', 'even though'],
  ['in the event that', 'if'],
  ['in the event of', 'if there is'],
  ['at any point of time', 'at any time'],
  ['with a view to', 'to'],
  ['for the purpose of', 'for'],
  ['for the purposes of', 'for'],
  ['with respect to', 'about'],
  ['with regard to', 'about'],
  ['pertaining to', 'about'],
  ['in respect of', 'for'],
  ['in accordance with', 'as per'],
  ['on account of', 'because of'],
  ['in lieu of', 'instead of'],
  ['in order to', 'to'],
  ['prior to', 'before'],
  ['subsequent to', 'after'],
  ['shall not be', 'will not be'],
  ['shall be', 'will be'],
  // "shall" is a duty only with an action verb; otherwise it states what happens.
  ['shall (?=(?:also |not )?(?:furnish|submit|report|maintain|pay|ensure|produce|give|provide|bring|attend|carry|inform|apply|sign|arrive|keep|return)\\b)', 'must '],
  ['shall', 'will'],
  ['is liable to be', 'may be'],
  ['are liable to be', 'may be'],
  ['ascertain that', 'make sure that'],
  ['the commencement of', 'the start of'],
  ['commencement of', 'the start of'],
  ['with effect from', 'from'],
  ['in the month of', 'in'],
  ['only upon', 'only after'],
  ['upon payment', 'after payment'],
  ['by means of', 'using'],
  ['undertakes to', 'promises to'],
  ['effected', 'done'],
  ['levied', 'charged'],
  ['entertained', 'considered'],
  ['subsequently', 'later'],
  ['comprising', 'with'],
  ['exhibited', 'showed'],
  ['sanctioned', 'approved'],
  ['exclusively', 'only'],
  ['outstanding', 'unpaid'],
  ['assessee', 'taxpayer'],
  ['commencement', 'start'],
  ['commences', 'starts'],
  ['commenced', 'started'],
  ['commence', 'start'],
  ['terminates', 'ends'],
  ['terminated', 'ended'],
  ['terminate', 'end'],
  ['furnishes', 'gives'],
  ['furnished', 'given'],
  ['furnishing', 'giving'],
  ['furnish', 'give'],
  ['utilised', 'used'],
  ['utilized', 'used'],
  ['utilise', 'use'],
  ['utilize', 'use'],
  ['endeavour', 'try'],
  ['ascertain', 'find out'],
  ['facilitate', 'help with'],
  ['remittance', 'payment'],
  ['remit', 'pay'],
  ['disbursement', 'payment'],
  ['disbursed', 'paid out'],
  ['aforementioned', 'this'],
  ['aforesaid', 'this'],
  ['forthwith', 'immediately'],
  ['henceforth', 'from now on'],
  ['thereafter', 'after that'],
  ['therein', 'in it'],
  ['thereof', 'of it'],
  ['herein', 'here'],
  ['hereby', ''],
  ['duly', ''],
  ['kindly', 'please'],
  ['mandatorily', 'always'],
  ['mandatory', 'required'],
  ['requisite', 'required'],
  ['stipulated', 'set'],
  ['prescribed', 'set'],
];

const PATTERNS = PHRASES.map(([from, to]) => [new RegExp(`\\b${from}${from.endsWith(')') ? '' : '\\b'}`, 'gi'), to]);

const ABBREVIATIONS =
  /\b(Rs|No|Nos|Sl|Dr|Mr|Mrs|Ms|Prof|St|Sec|Art|Cl|Fig|Eq|vs|viz|etc|e\.g|i\.e|w\.e\.f|approx|al)\.(?=\s)/g;
const DOT = '\u0000';

export function splitSentences(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  return clean
    .replace(ABBREVIATIONS, (m) => m.slice(0, -1) + DOT)
    .split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9])/)
    .map((s) => s.replaceAll(DOT, '.').trim())
    .filter(Boolean);
}

export const countWords = (text) => (text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’./,-]*/gu) || []).length;

function plainWords(sentence) {
  let out = sentence;
  for (const [pattern, to] of PATTERNS) {
    out = out.replace(pattern, (match) =>
      to && match[0] === match[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to,
    );
  }
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
}

// Clause boundaries that can become a new sentence without changing meaning.
const CLAUSE_BREAKS = [
  [/;\s*(?:and\s+|or\s+(?=else))?/i, ''],
  // A proviso that states a rule is an exception; one that states a fact is a condition.
  [/,?\s+provided (?:further |however )?that\s+(?=(?:no|nothing|where)\b|[^,]*\b(?:will|must|may)\b)/i, 'However, '],
  [/,?\s+provided (?:further |however )?that\s+/i, 'This applies only if '],
  [/,\s*(?=nor\s)/i, ''],
  [/,\s*failing which,?\s+/i, 'If this is not done, '],
  [/,\s*in which case,?\s+/i, 'In that case, '],
  [/,\s*however,\s*/i, 'However, '],
  [/,\s*but\s+/i, 'But '],
  [/(?<=\b(?:will|must|may|is|are|was|were|has|have)\b[^;]*),\s*and\s+(?=(?:[\w-]+\s){0,3}(?:will|must|may|was|were)\b|under no\b)/i, 'Also, '],
  [/,\s*and\s+(?=(?:the|you|your|all|any|such|this|these|no|each|every|applicants?|it|they)\b)/i, 'Also, '],
];

function splitLong(sentence, maxWords = 18, depth = 0) {
  if (depth > 4 || countWords(sentence) <= maxWords) return [sentence];
  for (const [pattern, lead] of CLAUSE_BREAKS) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const head = sentence.slice(0, match.index).trim();
    const tail = sentence.slice(match.index + match[0].length).trim();
    // Do not leave fragments behind.
    if (countWords(head) < 5 || countWords(tail) < 4) continue;
    const next = lead ? lead + tail.replace(/^(The|You|Your|All|Any|Such|This|These|No|Each|Every|It|They|Where|Under|Restoration|Reading)\b/, (w) => w.toLowerCase()) : tail;
    return [...splitLong(head, maxWords, depth + 1), ...splitLong(next, maxWords, depth + 1)];
  }
  return [sentence];
}

function reorderNotwithstanding(sentence) {
  const match = /^Notwithstanding (?:anything (?:contained )?(?:in )?)?([^,]+),\s*(.+?)([.!?]?)$/i.exec(sentence);
  if (!match) return [sentence];
  return [match[2], `This still applies if it conflicts with ${match[1]}`];
}

function finish(sentence) {
  const text = sentence.replace(/[;,:]+$/, '').trim();
  if (!text) return '';
  const capitalised = text[0].toUpperCase() + text.slice(1);
  return /[.!?]["')\]]?$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

export function simplifyWithRules(text) {
  return splitSentences(text)
    .flatMap(reorderNotwithstanding)
    .map(plainWords)
    .flatMap((s) => splitLong(s))
    .map(finish)
    .filter(Boolean);
}
