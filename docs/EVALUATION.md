# What has been measured, and what has not

## Checked automatically

- `npm test`: detector, rewriter, safety checks, PDF grouping, security policy.
- `npm run e2e` (Brave, headless, Apple Silicon Mac): the extension loads; mouse-as-gaze triggers on the third reread and not before; original text can be restored; a form field inside a simplified paragraph still works; PDF paragraphs are simplified; the camera, face mesh, calibration and gaze delivery run on a **drawn face**; no request to an outside server was seen.

The drawn face shows the pipeline works. It says nothing about accuracy.

## Speed (version 1.1, measured on an Apple Silicon Mac)

| Measure | 1.0 | 1.1 |
|---|---|---|
| Gaze estimates a second (headless Brave, drawn face) | 22 | 30 |
| Smoothing lag after the eyes jump (simulated) | about 250 ms | about 100 ms |
| Reaction after the third return, mouse (simulated) | 750 ms | 233 ms |
| Reaction after the third return, webcam with 40 px noise (simulated) | 750 ms | 433 ms |

Speed on a real camera and on large real websites has not been measured.

## Regression detection

Figures are in [benchmarks/results.md](../benchmarks/results.md) and come from **simulated** gaze, run through the same filter and noise-dependent settings as the extension. Settings were chosen on simulated traces too. Precision falls sharply when noise reaches about 150 px, which webcam tracking can reach, so expect false triggers and missed ones with real readers.

To get real precision and recall: ask several readers to mark each moment they actually reread, record when the extension triggered, and compare.

## The learning gaze model

Tested with a toy simulated eye, the median error fell from about 330 px after 8 clicks to about 90 px after 36 and 70 px after 360. A retrain took under 40 ms. This shows the learning works as code. **It is not a prediction of accuracy on a real face.** Measure that with **Check accuracy** on the setup page, after calibration and again after some days of use.

Limits of what it learns: clicks are only a hint of where someone looks, so far-off ones are skipped; a big change of seat or lighting needs fresh calibration.

## Readability

The rule-based rewriter roughly halves the mean Flesch-Kincaid grade on the 10 sample paragraphs, mostly by splitting sentences. Some paragraphs barely change: the last one in `benchmarks/corpus.json` stays one long sentence. The grade does not show that anyone understands more.

## The on-device AI model (fine-tuned)

SmolLM2-360M-Instruct, fine-tuned on this project's 5,000 composed examples (LoRA, rank 16, 750 steps of 4 examples, Apple M4), then stored in 4 bits. It answers in about 0.3 s a paragraph on WebGPU after the first load.

| Test paragraphs | Untrained passes checks | Trained passes checks |
|---|---|---|
| 14 written separately from the first training data (`heldout.json`) | 3 | 8 |
| 12 written for the final measurement (`final-test.json`) | 3 | 6 |

The untrained figures were measured in PyTorch with the same prompt; the trained figures are the same in PyTorch and in the browser.

**Passing the checks is not the same as being right.** Reading the browser output for the 12 final paragraphs: 5 of the 6 that passed were correct and 1 was wrong. The other 6 were rejected and replaced by the rule-based rewrite; most of those were wrong, one or two were acceptable rewrites rejected unnecessarily. One person judged this, the model's author, on 12 paragraphs: treat it as a first impression, not an accuracy figure.

The wrong one that got through: the original said unsuccessful tenderers get their earnest money back "without interest"; the model wrote that it "is not charged at all".

Also seen in other runs: "half is adjusted against dues" turned into "half is refunded for dues", and "availed compensation" turned into "paid money".

Because of this, the learning mode does **not** use the AI unless the reader ticks "Let learning try the AI wording too", and every AI card says to check the original.

The test paragraphs were written by the same author as the training examples. Real government and bank text will be harder.

## Reinforcement learning from eye movements

Unit tests with a simulated reader show the bandit settling on the presentation that reader scores best. The browser test shows a card being read and the policy updating. **No real reader has used it**, so whether the reward reflects understanding, and whether learning helps, are untested. `train.py --feedback` (retraining from rewarded readings) has not been run on real data.

## Real webcam (one run, 2026-12-13)

In Brave on an Apple M4 Mac the camera opened, the face was found, and after some calibration clicks the tracker produced gaze estimates. Only the tracker's state was observed: accuracy was not recorded.

## Not yet measured

- Gaze accuracy and trigger accuracy with real people
- Whether the learning improves accuracy for real people over days of use
- Comprehension and reading time with real people
- CPU and memory overhead
- Chrome and Edge (only Brave was run)
- Real government or bank websites
