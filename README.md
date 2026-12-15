# ClarityGaze

A Manifest V3 browser extension that notices when you keep rereading a paragraph and offers that one paragraph as plain-language bullet points. Eye tracking and rewriting run on your own computer.

## Install

You need Node 20 or later and a Chromium browser (Chrome, Edge or Brave).

```bash
npm install
```

For the AI wording (optional; skip to `npm run build` for rules only), download the models and train. This needs [uv](https://docs.astral.sh/uv/), about 1.5 GB of downloads and an Apple or NVIDIA GPU:

```bash
npm run fetch-model
```

```bash
npm run train:setup
```

```bash
npm run train
```

Then build:

```bash
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `dist/` folder.

## Use

1. On the setup page that opens, allow the camera and click through the calibration dots.
2. Open the ClarityGaze toolbar button and turn **Reading help** on. Reload tabs that were already open.
3. Read. After a third reread, the paragraph is replaced by a simple version. **Show original** brings it back.

After updating the code, run `npm run build`, press the reload arrow on the extension in `chrome://extensions`, and reload your tabs.

## It learns as you use it

| What it learns | From | Effect |
|---|---|---|
| Where your eyes point | Setup dots, every click, and moments when the pointer comes to rest | The gaze model retrains within a fraction of a second, and re-chooses its own settings as data grows |
| How steady your signal is | The scatter of recent estimates | A steady signal is acted on sooner; a noisy one is smoothed more |
| Whether you wanted help | Closing or undoing a card within 8 s, or asking with the shortcut | It waits for more rereads, or fewer (between 2 and 6) |

**Check accuracy** on the setup page shows the real error in pixels, so you can see whether it is improving. The toolbar panel shows a running figure from your clicks, and **Forget what it learned** erases everything.

For better tracking: sit about an arm's length away, light your face from the front, keep your head fairly still, and do the setup dots again if you change seats.

To watch it work without installing anything (needs Brave on macOS, or pass another browser's path):

```bash
npm run demo:live
```

It opens a separate window with a temporary profile, plays a short walkthrough with a simulated pointer, then leaves the window for you to try. The camera is not used.

To try real eye tracking the same way, run `npm run camera`: it opens a window on the camera setup page.

**If the camera will not start:** allow it from the camera icon in the address bar. On a Mac, also turn your browser on under System Settings, Privacy & Security, Camera, then quit and reopen it. Start the browser normally (not from a terminal), or macOS may never ask.

Other ways to use it:

- **Without a camera (good for a demo):** set "Where you are looking" to *Mouse pointer*. Run `npm run demo`, open the address it prints, and move the mouse back and forth between two paragraphs.
- **Straight away:** point at a paragraph and press **Alt+Shift+S**.
- **PDFs:** use **Open a PDF** in the toolbar panel. `demo/sample-notice.pdf` is a sample.

## The model and the two kinds of learning

**1. Training the language model (once, before use).** `training/train.py` fine-tunes SmolLM2-360M on your computer with LoRA, using 5,000 examples of official sentences and their plain versions that `training/make_data.py` and `training/grammar.py` compose from hand-written parts. It takes about 15 minutes on an Apple M4. `training/export.py` puts the new weights into the 4-bit model the browser runs.

**2. Reinforcement learning from eye movements (while you read).** For each card the extension picks one way of presenting it: plain points, extra spacing, numbers and conditions in bold, or (if you allow it) the AI wording. Your eyes then score that choice from 0 to 1:

| You | Score |
|---|---|
| read it straight through at your usual pace or faster | high |
| went back over lines, or left and returned | lower |
| read it slowly | lower |
| closed it or went back to the original at once | 0 |
| did not really read it | not counted |

A contextual bandit (Thompson sampling) learns which choice works best for you, separately for short and long passages. It learns how to present text; it does not change the model's weights.

**3. Feeding your reading back into the model (optional).** Turn on **Keep rewrites I read**, use it for a while, click **Export training examples**, then retrain with rewrites weighted by their scores (advantage-weighted regression, a form of offline reinforcement learning):

```bash
cd training && .venv/bin/python train.py --feedback ~/Downloads/examples.jsonl && .venv/bin/python export.py
```

The examples contain the text of pages you read. They stay on your computer and are off by default.

## How it works

```
webpage / PDF reader            service worker            offscreen document
--------------------            --------------            ------------------
mouse + clicks ── calibration ──────▶ route ─────────────▶ webcam → face mesh + irises → learning model
gaze point     ◀──────────────────── active tab only ◀──── (WebGazer.js tracker + own model)
rereading detector
paragraph text ── (AI option) ──────▶ route ─────────────▶ Web Worker: SmolLM2-360M on WebGPU
simplified card ◀───────────────────────────────────────── safety checks, else rules
```

| Folder | Contents |
|---|---|
| `src/shared` | Detector, rule-based rewriter, AI safety checks, PDF paragraph grouping |
| `src/content` | Paragraph finding, gaze mapping, the simplified card |
| `src/offscreen` | Gaze engine and model worker |
| `src/pdf` | PDF reader built on PDF.js |
| `training` | Data generator, fine-tuning and export scripts |
| `tests`, `scripts`, `benchmarks` | Unit tests, browser test, measurements |

## Privacy

- The extension's content security policy lets its own pages connect only to the extension itself, so the camera and model code cannot reach a server.
- No analytics. Video frames are never stored. What it learns is stored on this computer as numbers: iris and head positions, small grey-level eye patches and the screen point, taken at clicks and when the pointer comes to rest. You can erase it from the toolbar panel or the setup page.
- Form field values are never read for rewriting.
- To check: in `chrome://extensions`, open the offscreen document's inspector and watch the Network tab. Only `chrome-extension://` requests should appear.

## Test

```bash
npm test
```

```bash
npm run e2e
```

`e2e` runs the built extension in a temporary headless Brave profile with a fake camera. For another browser, pass its path: `npm run e2e -- /path/to/browser`. Recent Google Chrome releases may refuse to load an extension from the command line.

```bash
npm run benchmark
```

## Limitations

See [docs/EVALUATION.md](docs/EVALUATION.md) before presenting results. In short:

- Gaze accuracy has not been tested with a real person.
- The AI rewriter can change meaning, so rules are the default.
- Rules are English only.
- PDFs must be opened from your computer; scanned PDFs have no text to read.
- Text inside frames is not covered.

## Licence

GPL-3.0-or-later, because WebGazer.js is GPL. Other parts: Transformers.js (Apache-2.0), PDF.js (Apache-2.0), SmolLM2-360M-Instruct (Apache-2.0), ONNX Runtime (MIT), MediaPipe Face Mesh (Apache-2.0).
