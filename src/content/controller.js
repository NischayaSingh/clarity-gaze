/**
 * Connects gaze points to paragraphs, the detector and the simplified card.
 * Used by the web-page content script, the PDF viewer and the demo page; it
 * has no extension APIs of its own.
 */
import { RegressionDetector } from '../shared/regression-detector.js';
import { PASS_THRESHOLDS } from '../shared/settings.js';
import { detectorTuning, rereadsNeeded } from '../shared/adapt.js';
import { createCard } from './card.js';
import { findParagraphs, lineHeightOf, readableText } from './paragraphs.js';
import { countWords } from '../shared/simplify-rules.js';
import { ARMS, chooseArm, contextOf, emptyPolicy, learn } from '../shared/bandit.js';
import { CardReading } from '../shared/reading-reward.js';

const MIN_WORDS = 25;
const RESCAN_MS = 1000; // at most this often, and only after the page changed
const STALE_MS = 6000; // catches changes that only toggle visibility
const BOXES_MS = 100;
const UNWANTED_MS = 8000; // undone this quickly: the help was not needed

export class ReadingController {
  /**
   * @param {object} deps
   * @param {(text:string, writer:string) => Promise<{bullets:string[], note?:string}>} deps.simplify
   * @param {{get():object, set(policy:object):void, example?(e:object):void}} [deps.memory]
   *   what reinforcement learning has found out so far
   * @param {(event:object) => void} [deps.onEvent] status updates, for demo/stats
   */
  constructor({ root = document.body, simplify, onEvent = () => {}, onFeedback = () => {}, memory = null }) {
    this.onFeedback = onFeedback;
    this.memory = memory;
    this.readings = new Set();
    this.arms = null; // the choices open to the bandit; null: not learning
    this.root = root;
    this.simplify = simplify;
    this.onEvent = onEvent;
    this.detector = new RegressionDetector();
    this.ids = new WeakMap();
    this.elements = new Map();
    this.cards = new Map();
    this.nextId = 1;
    this.scannedAt = -Infinity;
    this.paragraphs = [];
    this.changed = true;
    this.boxCache = null;
    this.noisePx = null;
    this.watcher = new MutationObserver(() => (this.changed = true));
    this.watcher.observe(root, { childList: true, subtree: true, characterData: true });
    addEventListener('scroll', () => (this.boxCache = null), { passive: true, capture: true });
    addEventListener('resize', () => (this.boxCache = null));
    this.dot = null;
    this.showDot = false;
  }

  configure({ sensitivity = 'medium', showGazeDot = false, adaptScore = 0, engine = 'rules', learnWithAi = false } = {}) {
    this.engine = engine;
    this.arms = engine === 'learn' ? Object.keys(ARMS).filter((a) => learnWithAi || ARMS[a].writer !== 'ai') : null;
    this.detector.options.threshold = rereadsNeeded(PASS_THRESHOLDS[sensitivity] ?? 3, adaptScore);
    this.showDot = showGazeDot;
    if (!showGazeDot) this.dot?.remove();
  }

  /** Smooth the gaze only as much as its noise requires. */
  tune(noisePx) {
    if (this.noisePx !== null && Math.abs(noisePx - this.noisePx) < 5) return;
    this.noisePx = noisePx;
    Object.assign(this.detector.options, detectorTuning(noisePx));
  }

  idOf(element) {
    let id = this.ids.get(element);
    if (!id) {
      id = this.nextId++;
      this.ids.set(element, id);
      this.elements.set(id, element);
    }
    return id;
  }

  scan(now) {
    this.scannedAt = now;
    this.changed = false;
    this.boxCache = null;
    this.paragraphs = findParagraphs(this.root, MIN_WORDS).map((element) => ({
      element,
      id: this.idOf(element),
      words: countWords(readableText(element)),
      lineHeight: Number(element.dataset.cgLineHeight) || lineHeightOf(element),
    }));
    for (const [id, element] of this.elements) {
      if (!element.isConnected) this.elements.delete(id);
    }
  }

  /** Paragraph boxes near the viewport, in document coordinates. */
  boxes() {
    const now = performance.now();
    if (this.boxCache && now - this.boxCache.at < BOXES_MS) return this.boxCache.boxes;
    const height = window.innerHeight;
    const boxes = [];
    for (const p of this.paragraphs) {
      const r = p.element.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > height) continue;
      boxes.push({
        id: p.id,
        words: p.words,
        lineHeight: p.lineHeight,
        left: r.left + window.scrollX,
        right: r.right + window.scrollX,
        top: r.top + window.scrollY,
        bottom: r.bottom + window.scrollY,
      });
    }
    this.boxCache = { at: now, boxes };
    return boxes;
  }

  /** One gaze point in viewport coordinates. */
  gaze(clientX, clientY, t = performance.now()) {
    this.drawDot(clientX, clientY);
    const age = t - this.scannedAt;
    if (age > STALE_MS || (this.changed && age > RESCAN_MS)) this.scan(t);
    // Looking away from the window is not looking at a paragraph.
    const outside = clientX < 0 || clientY < 0 || clientX > window.innerWidth || clientY > window.innerHeight;
    const x = outside ? -1e6 : clientX + window.scrollX;
    const y = outside ? -1e6 : clientY + window.scrollY;
    this.#watchReadings(x, y, t);
    const id = this.detector.addSample({ x, y, t }, this.boxes());
    if (id !== null) this.intervene(this.elements.get(id), 'gaze');
  }

  /** Feed the gaze to every card still being read. */
  #watchReadings(x, y, t) {
    for (const reading of this.readings) {
      const r = reading.card.textBox();
      if (!r) continue;
      const box = {
        left: r.left + window.scrollX,
        right: r.right + window.scrollX,
        top: r.top + window.scrollY,
        bottom: r.bottom + window.scrollY,
      };
      if (reading.eyes.sample({ x, y, t }, box)) this.#finishReading(reading);
    }
  }

  /** Turn one reading into a reward and learn from it. */
  #finishReading(reading, dismissed = false) {
    if (!this.readings.delete(reading) || !this.memory) return;
    const policy = this.memory.get() ?? emptyPolicy();
    const outcome = reading.eyes.result({ dismissed, baselineMsPerWord: policy.msPerWord });
    if (!outcome) return;
    this.memory.set(learn(policy, reading.context, reading.arm, outcome.reward, outcome.msPerWord));
    this.memory.example?.({ ...reading.example, arm: reading.arm, reward: Math.round(outcome.reward * 100) / 100 });
    this.onEvent({ type: 'learned', arm: reading.arm, reward: outcome.reward });
  }

  /** The paragraph under a viewport point, for the keyboard shortcut. */
  paragraphAt(clientX, clientY) {
    this.scan(performance.now());
    const element = document.elementFromPoint(clientX, clientY);
    return this.paragraphs.find((p) => p.element === element || p.element.contains(element))?.element ?? null;
  }

  async intervene(element, reason) {
    if (!element?.isConnected || this.cards.has(element)) return;
    const text = readableText(element);
    let shownAt = performance.now();
    let judged = false;
    // Only help that was offered unasked teaches anything when undone.
    const context = contextOf(countWords(text));
    // Which way to write and lay out this card: the bandit's choice when learning.
    const arm = this.arms && this.memory
      ? chooseArm(this.memory.get(), context, this.arms)
      : this.engine === 'ai' ? 'ai' : 'plain';
    let reading = null;
    const undone = () => {
      if (reading && performance.now() - shownAt <= UNWANTED_MS) this.#finishReading(reading, true);
      if (reason !== 'gaze' || judged || performance.now() - shownAt > UNWANTED_MS) return;
      judged = true;
      this.onFeedback('unwanted');
    };
    if (reason === 'shortcut') this.onFeedback('wanted');
    const card = createCard(element, {
      layout: ARMS[arm].layout,
      onRestore: () => {
        undone();
        this.onEvent({ type: 'restored' });
      },
      onClose: () => {
        undone();
        if (reading) this.#finishReading(reading);
        this.cards.delete(element);
        this.detector.rearm(this.idOf(element));
      },
    });
    this.cards.set(element, card);
    const started = performance.now();
    try {
      const result = await this.simplify(text, ARMS[arm].writer);
      if (this.cards.get(element) !== card) return; // closed while rewriting
      if (!result.bullets?.length) throw new Error('nothing to show');
      card.update(result);
      shownAt = performance.now();
      // If the AI was asked for but the rules wrote it, that is what was read.
      const used = arm === 'ai' && result.engine !== 'ai' ? 'plain' : arm;
      reading = {
        card,
        context,
        arm: used,
        example: { source: text, bullets: result.bullets, engine: result.engine ?? 'rules' },
        eyes: new CardReading({ words: countWords(result.bullets.join(' ')), noisePx: this.noisePx ?? 0 }),
      };
      this.readings.add(reading);
      this.onEvent({ type: 'simplified', reason, ms: performance.now() - started, source: text, ...result });
    } catch (error) {
      console.warn('ClarityGaze could not simplify this paragraph:', error);
      this.cards.delete(element);
      card.remove();
    }
  }

  stop() {
    for (const card of this.cards.values()) card.remove();
    this.cards.clear();
    this.readings.clear();
    this.detector.clear();
    this.dot?.remove();
    this.scannedAt = -Infinity;
  }

  drawDot(x, y) {
    if (!this.showDot) return;
    if (!this.dot) {
      this.dot = document.createElement('div');
      this.dot.dataset.cgUi = 'dot';
      this.dot.setAttribute('aria-hidden', 'true');
      // Moved with a transform, which needs no page layout; the short
      // transition fills the gap between two gaze samples.
      this.dot.style.cssText =
        'position:fixed;left:0;top:0;width:18px;height:18px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(47,111,106,.45);border:2px solid #2f6f6a;pointer-events:none;z-index:2147483647;transition:transform 45ms linear;will-change:transform';
    }
    if (!this.dot.isConnected) document.documentElement.append(this.dot);
    this.dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }
}
