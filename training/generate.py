"""Run a model over the test paragraphs; scripts/score.mjs then judges the output."""
import json
import sys

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

from common import BASE, HERE, OUT, ROOT, prompt_ids, read_jsonl

name = sys.argv[1]  # "base" or "trained"
source = BASE if name == "base" else OUT / "merged"
device = "mps" if torch.backends.mps.is_available() else "cpu"
tokenizer = AutoTokenizer.from_pretrained(source)
model = AutoModelForCausalLM.from_pretrained(source, dtype=torch.float32).to(device).eval()

sets = {
    # same kinds of sentence as in training, with other names and numbers
    "templates": [r["text"] for r in read_jsonl(HERE / "data/test.jsonl")][:40],
    # written separately, never used in training
    "heldout": json.loads((ROOT / "benchmarks/heldout.json").read_text()),
    "corpus": json.loads((ROOT / "benchmarks/corpus.json").read_text()),
    # written before the second round of training; the figure to quote
    "final": json.loads((ROOT / "benchmarks/final-test.json").read_text()),
}
results = {}
for key, texts in sets.items():
    results[key] = []
    for text in texts:
        ids = torch.tensor([prompt_ids(tokenizer, text)], device=device)
        with torch.no_grad():
            out = model.generate(ids, attention_mask=torch.ones_like(ids), max_new_tokens=220, do_sample=False,
                                 repetition_penalty=1.05, pad_token_id=tokenizer.pad_token_id)
        results[key].append({"source": text, "reply": tokenizer.decode(out[0, ids.shape[1]:], skip_special_tokens=True)})
    print(key, len(texts), flush=True)
OUT.mkdir(exist_ok=True)
(OUT / f"{name}-outputs.json").write_text(json.dumps(results, indent=1))
