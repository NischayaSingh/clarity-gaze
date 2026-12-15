/**
 * The simplified view. It lives in a shadow root so page CSS cannot break it,
 * and the original element is only hidden, never rewritten.
 */
const STYLE = `
  :host { all: initial; display: block; }
  .card {
    box-sizing: border-box; margin: 8px 0; padding: 16px 20px;
    background: #fdf6e3; color: #1f2430; border: 2px solid #2f6f6a; border-radius: 10px;
    font-family: Verdana, Arial, Helvetica, sans-serif; font-size: 17px; font-style: normal;
    font-weight: 400; text-align: left; text-transform: none;
    line-height: 1.8; letter-spacing: 0.04em; word-spacing: 0.16em;
  }
  .head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
  .title { font-weight: 700; font-size: 14px; color: #245752; }
  button {
    font: inherit; font-size: 14px; letter-spacing: 0; cursor: pointer; padding: 4px 12px;
    border-radius: 6px; border: 2px solid #2f6f6a; background: #fff; color: #245752;
  }
  button:hover, button:focus-visible { background: #2f6f6a; color: #fff; }
  ul { margin: 10px 0 0; padding-left: 1.3em; }
  li { margin: 0 0 8px; }
  .note { margin: 8px 0 0; font-size: 12.5px; color: #595f6b; }
  .roomy { line-height: 2.2; letter-spacing: 0.09em; word-spacing: 0.3em; }
  .roomy li { margin-bottom: 16px; }
  strong { background: #ffe9a8; border-radius: 3px; padding: 0 2px; }
  .original { margin: 10px 0 0; }
  [hidden] { display: none; }
`;

const SIBLING_SAFE = new Set(['P', 'DIV', 'BLOCKQUOTE', 'SECTION', 'ARTICLE']);
const CONTROLS = 'input, select, textarea, button, label';
// Amounts, dates, other numbers, and the words that set conditions.
const MARK =
  /((?:Rs\.?\s?)?\d+(?:[.,/:-]\d+)*(?:\s(?:percent|days?|months?|years?|hours?|minutes?|January|February|March|April|May|June|July|August|September|October|November|December)(?:\s\d{4})?)?|\b(?:not|no|never|only|unless|except|before|after|until)\b)/i;

/**
 * @returns {{ update(result), remove(), host: HTMLElement }}
 */
export function createCard(element, { onRestore, onClose, layout = 'plain' } = {}) {
  const doc = element.ownerDocument;
  const host = doc.createElement('div');
  host.dataset.cgUi = 'card';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${STYLE}</style>
    <div class="card ${layout === 'roomy' ? 'roomy' : ''}" role="region" aria-label="Simplified paragraph" aria-live="polite">
      <div class="head">
        <span class="title">In simple words</span>
        <span><button type="button" class="toggle" aria-pressed="false">Show original</button>
        <button type="button" class="close" aria-label="Close simplified view">Close</button></span>
      </div>
      <ul><li>Rewriting…</li></ul>
      <p class="note" hidden></p>
    </div>`;

  // Where the card goes and how the original is hidden. Blocks that contain
  // form controls stay visible so the form keeps working.
  const hasControls = element.querySelector(CONTROLS) !== null;
  let hide = () => {};
  let show = () => {};
  let dispose = () => {};

  if (element.dataset.cgParagraph === 'pdf') {
    Object.assign(host.style, {
      position: 'absolute',
      left: element.style.left,
      top: element.style.top,
      width: `max(${element.style.width}, 340px)`,
      zIndex: '10',
    });
    element.after(host);
  } else if (SIBLING_SAFE.has(element.tagName)) {
    element.after(host);
    if (!hasControls) {
      const previous = element.style.getPropertyValue('display');
      const priority = element.style.getPropertyPriority('display');
      hide = () => {
        element.dataset.cgHidden = '';
        element.style.setProperty('display', 'none', 'important');
      };
      show = () => {
        delete element.dataset.cgHidden;
        if (previous) element.style.setProperty('display', previous, priority);
        else element.style.removeProperty('display');
      };
    }
  } else {
    // li / td / dd: a sibling would be invalid HTML, so wrap the contents.
    const wrapper = doc.createElement('span');
    wrapper.append(...element.childNodes);
    element.append(wrapper, host);
    if (!hasControls) {
      hide = () => (wrapper.style.display = 'none');
      show = () => (wrapper.style.display = '');
    }
    dispose = () => wrapper.replaceWith(...wrapper.childNodes);
  }

  const list = shadow.querySelector('ul');
  const note = shadow.querySelector('.note');
  const toggle = shadow.querySelector('.toggle');
  if (hasControls) toggle.textContent = 'Hide simple version';
  let showingOriginal = false;

  const render = () => {
    if (showingOriginal) show();
    else hide();
    list.hidden = showingOriginal;
    note.hidden = showingOriginal || !note.textContent;
    toggle.setAttribute('aria-pressed', String(showingOriginal));
    toggle.textContent = showingOriginal ? 'Show simple version' : hasControls ? 'Hide simple version' : 'Show original';
  };
  toggle.addEventListener('click', () => {
    showingOriginal = !showingOriginal;
    render();
    if (showingOriginal) onRestore?.();
  });

  const remove = () => {
    show();
    host.remove();
    dispose();
  };
  shadow.querySelector('.close').addEventListener('click', () => {
    remove();
    onClose?.();
  });
  render();

  return {
    host,
    remove,
    /** The words are on screen here. */
    textBox: () => (list.hidden || !host.isConnected ? null : list.getBoundingClientRect()),
    update({ bullets, note: text = '' }) {
      list.replaceChildren(
        ...bullets.map((bullet) => {
          const item = doc.createElement('li');
          // Page text is never parsed as HTML: only text nodes and <strong>.
          if (layout !== 'marked') item.textContent = bullet;
          else {
            item.append(
              ...bullet.split(MARK).map((part, i) => {
                if (i % 2 === 0) return doc.createTextNode(part);
                const strong = doc.createElement('strong');
                strong.textContent = part;
                return strong;
              }),
            );
          }
          return item;
        }),
      );
      note.textContent = text;
      render();
    },
  };
}
