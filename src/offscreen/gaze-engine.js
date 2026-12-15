/**
 * Webcam gaze estimation. WebGazer.js supplies the face tracker (MediaPipe
 * Face Mesh with iris) and the eye-patch features; the mapping to the screen is
 * our own continuously learning model, smoothed with a One Euro filter.
 * WebGazer's page loop is not used: it depends on requestAnimationFrame, which
 * does not run in an offscreen document.
 *
 * Camera frames stay in this document. The only thing kept on disk is numbers
 * describing the eyes at moments of a click, plus the screen point.
 */
/* global webgazer */
import { createBlinkFilter, eyeGeometry } from '../shared/eye-features.js';
import { GazeModel } from '../shared/gaze-model.js';
import { OneEuroFilter } from '../shared/one-euro.js';

const STORE_KEY = 'cg-model-v2';
const FRAME_MS = 33; // up to 30 estimates a second
const RECENT_MS = 200; // frames averaged into one training sample

export class GazeEngine {
  constructor({ solutionPath, onGaze, onStatus }) {
    this.solutionPath = solutionPath;
    this.onGaze = onGaze;
    this.onStatus = onStatus;
    this.running = false;
    this.recent = [];
    this.filter = new OneEuroFilter();
    this.isBlink = createBlinkFilter();
    this.model = this.#load();
    this.noisePx = 60;
    this.fps = 0;
    this.state = 'stopped';
    this.reported = '';
    this.reportedAt = 0;
  }

  async start() {
    if (this.running) return;
    this.running = true;
    try {
      this.status('starting');
      const waiting = setTimeout(() => this.status('no-permission'), 10_000);
      this.stream = await navigator.mediaDevices
        .getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
          audio: false,
        })
        .finally(() => clearTimeout(waiting));
      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.srcObject = this.stream;
      await this.video.play();
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.video.videoWidth;
      this.canvas.height = this.video.videoHeight;
      this.context = this.canvas.getContext('2d', { willReadFrequently: true });

      webgazer.params.faceMeshSolutionPath = this.solutionPath;
      this.tracker = new webgazer.tracker.TFFaceMesh();
      await this.tracker.init();
      this.#tick();
    } catch (error) {
      this.stop();
      this.status(error.name === 'NotAllowedError' ? 'no-permission' : 'error', error.message);
    }
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.recent = [];
    this.filter.reset();
    this.status('stopped');
  }

  /** State changes are sent at once, the live numbers once a second. */
  status(state, detail = this.detail) {
    this.detail = state === 'error' ? detail : '';
    const now = performance.now();
    if (state === this.state && this.reported && now - this.reportedAt < 1000) return;
    this.state = state;
    const { errorPx, checks } = this.model.accuracy();
    const report = { state, detail: this.detail, samples: this.model.size, errorPx, checks, fps: Math.round(this.fps) };
    const key = JSON.stringify(report);
    this.reportedAt = now;
    if (key === this.reported) return;
    this.reported = key;
    this.onStatus(report);
  }

  async #tick() {
    if (!this.running) return;
    const started = performance.now();
    try {
      await this.#frame();
    } catch (error) {
      console.warn('gaze frame failed', error);
      this.status('error', error.message);
    }
    if (!this.running) return;
    const wait = Math.max(0, FRAME_MS - (performance.now() - started));
    this.timer = setTimeout(() => this.#tick(), wait);
  }

  async #frame() {
    const { width, height } = this.canvas;
    this.context.drawImage(this.video, 0, 0, width, height);
    const eyes = await this.tracker.getEyePatches(this.video, this.canvas, width, height);
    if (!this.running) return;
    const now = performance.now();
    if (this.lastFrame) this.fps += 0.1 * (1000 / (now - this.lastFrame) - this.fps);
    this.lastFrame = now;
    if (!eyes) return this.status('no-face');

    const geometry = eyeGeometry(this.tracker.getPositions(), width, height);
    if (!geometry) throw new Error('the face tracker did not report the irises');
    if (this.isBlink(geometry.openness)) return;

    const features = { f: geometry.values, a: webgazer.util.getEyeFeats(eyes).map((v) => v / 255) };
    this.recent.push({ ...features, t: now });
    while (now - this.recent[0].t > RECENT_MS) this.recent.shift();

    const raw = this.model.predict(features.f, features.a);
    this.status(raw ? 'tracking' : 'needs-calibration');
    if (!raw) return;
    const point = this.filter.filter(raw.x, raw.y, now);
    const scatter = Math.min(Math.hypot(raw.x - point.x, raw.y - point.y), 200);
    this.noisePx += 0.03 * (scatter - this.noisePx);
    this.onGaze(Math.round(point.x), Math.round(point.y), Math.round(this.noisePx));
  }

  /**
   * The user was looking at (x, y) on screen. `kind` is 'calibration' (a setup
   * dot), 'click' or 'rest' (the pointer came to a stop).
   */
  calibrate(x, y, kind) {
    const now = performance.now();
    const frames = this.recent.filter((r) => now - r.t <= RECENT_MS + 100);
    if (!frames.length) return false;
    const average = (key) => frames[0][key].map((_, i) => frames.reduce((sum, r) => sum + r[key][i], 0) / frames.length);
    if (!this.model.add({ f: average('f'), a: average('a'), x, y, kind })) return true;

    // Retrain and save shortly after, so a burst of clicks costs one round.
    clearTimeout(this.trainTimer);
    this.trainTimer = setTimeout(() => {
      this.model.train();
      this.#save();
    }, 150);
    return true;
  }

  clearCalibration() {
    clearTimeout(this.trainTimer);
    localStorage.removeItem(STORE_KEY);
    this.model = new GazeModel();
    this.filter.reset();
    this.reported = '';
    this.status(this.running ? 'needs-calibration' : 'stopped');
  }

  #save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.model));
    } catch (error) {
      console.warn('could not save the gaze model', error);
    }
  }

  #load() {
    localStorage.removeItem('cg-calibration'); // format used by version 1.0
    try {
      return new GazeModel(JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}'));
    } catch {
      return new GazeModel();
    }
  }
}
