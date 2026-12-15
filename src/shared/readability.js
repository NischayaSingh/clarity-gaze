import { countWords, splitSentences } from './simplify-rules.js';

export function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 1; // numbers and symbols
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/**
 * Flesch-Kincaid grade level. Pass an array to treat each item (bullet) as at
 * least one sentence.
 */
export function fleschKincaidGrade(input) {
  const sentences = Array.isArray(input) ? input.flatMap(splitSentences) : splitSentences(input);
  const words = sentences.join(' ').match(/[A-Za-z0-9][A-Za-z0-9'’./,-]*/g) ?? [];
  if (!sentences.length || !words.length) return 0;
  const syllables = words.reduce((sum, word) => sum + countSyllables(word), 0);
  return 0.39 * (words.length / sentences.length) + 11.8 * (syllables / words.length) - 15.59;
}

/** Rough estimate only; 150 wpm is a slow, careful reading pace. */
export const readingSeconds = (text, wordsPerMinute = 150) => (countWords(text) / wordsPerMinute) * 60;
