import { countWords } from '../shared/simplify-rules.js';

const CANDIDATES = 'p, li, td, dd, blockquote, div, section, article, [data-cg-paragraph]';
const SKIP =
  'nav, header, footer, script, style, noscript, textarea, select, button, svg, pre, code, [contenteditable]:not([contenteditable="false"]), [data-cg-ui], [data-cg-hidden]';
const BLOCK = 'p, li, td, dd, dt, blockquote, div, section, article, ul, ol, table, form, fieldset, h1, h2, h3, h4, h5, h6';

/** Text the reader sees in this element. Never includes form field values. */
export function readableText(element) {
  if (element.dataset.cgText !== undefined) return element.dataset.cgText;
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement.closest('script, style, select, textarea, button, [data-cg-ui]')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  let text = '';
  while (walker.nextNode()) text += walker.currentNode.data;
  return text.replace(/\s+/g, ' ').trim();
}

/** Dense leaf blocks: the units that are tracked and simplified. */
export function findParagraphs(root, minWords) {
  return [...root.querySelectorAll(CANDIDATES)].filter((el) => {
    if (el.closest(SKIP)) return false;
    // Containers of other text blocks are not paragraphs themselves.
    for (const child of el.querySelectorAll(BLOCK)) {
      if (!child.closest('[data-cg-ui]') && countWords(child.textContent) >= 8) return false;
    }
    return countWords(readableText(el)) >= minWords;
  });
}

export function lineHeightOf(element) {
  const style = getComputedStyle(element);
  return parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3 || 24;
}
