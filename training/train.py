"""
Fine-tune SmolLM2-360M on this computer (LoRA, Apple GPU / CUDA / CPU).

Stage 1, supervised: official sentences -> faithful plain bullet points.
Stage 2, offline reinforcement learning (only with --feedback): rewrites the
reader actually read are added, each weighted by the reward their eye movements
gave it (advantage-weighted regression: better than average counts for more).
"""
import argparse
import math
import random
import time

import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer

from common import BASE, END, HERE, OUT, prompt_ids, read_jsonl


def encode(tokenizer, text, points, weight=1.0):
    prompt = prompt_ids(tokenizer, text)
    reply = tokenizer("\n".join(f"- {p}" for p in points) + END, add_special_tokens=False)["input_ids"]
    return prompt + reply, [-100] * len(prompt) + reply, weight


def feedback_rows(path):
    rows = [r for r in read_jsonl(path) if r.get("reward") is not None and r.get("bullets")]
    if not rows:
        return []
    baseline = sum(r["reward"] for r in rows) / len(rows)
    weighted = [(r, min(3.0, math.exp((r["reward"] - baseline) / 0.2))) for r in rows]
    return [(r["source"], r["bullets"], w) for r, w in weighted if r["reward"] >= 0.3]


# Few fixed lengths: Apple's GPU backend rebuilds its program for every new shape.
LENGTHS = (160, 224, 320)


def bucket(row):
    return next((n for n in LENGTHS if len(row[0]) <= n), len(row[0]))


def batches(rows, size):
    """Shuffled batches in which every example has the same padded length."""
    groups = {}
    for row in random.sample(rows, len(rows)):
        groups.setdefault(bucket(row), []).append(row)
    out = [g[i:i + size] for g in groups.values() for i in range(0, len(g), size)]
    random.shuffle(out)
    return out


def collate(batch, pad, device, size):
    batch = batch + batch[:1] * (size - len(batch))  # a full batch, same shape
    length = max(bucket(row) for row in batch)
    ids = torch.tensor([i + [pad] * (length - len(i)) for i, _, _ in batch], device=device)
    mask = torch.tensor([[1] * len(i) + [0] * (length - len(i)) for i, _, _ in batch], device=device)
    labels = torch.tensor([l + [-100] * (length - len(l)) for _, l, _ in batch], device=device)
    weights = torch.tensor([w for _, _, w in batch], dtype=torch.float32, device=device)
    return ids, mask, labels, weights


def weighted_loss(model, batch):
    ids, mask, labels, weights = batch
    logits = model(input_ids=ids, attention_mask=mask).logits[:, :-1]
    target = labels[:, 1:]
    per_token = torch.nn.functional.cross_entropy(
        logits.reshape(-1, logits.size(-1)).float(), target.reshape(-1), reduction="none", ignore_index=-100
    ).reshape(target.shape)
    per_example = per_token.sum(1) / (target != -100).sum(1).clamp(min=1)
    return (per_example * weights).sum() / weights.sum()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--epochs", type=float, default=2)
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--steps", type=int, help="stop early, for a quick timing run")
    parser.add_argument("--lr", type=float, default=4e-4)
    parser.add_argument("--feedback", help="examples.jsonl exported from the extension")
    args = parser.parse_args()

    random.seed(7)
    torch.manual_seed(7)
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    # Half-size weights leave room on a 16 GB machine; LoRA itself stays 32-bit.
    model = AutoModelForCausalLM.from_pretrained(BASE, dtype=torch.float32 if device == "cpu" else torch.bfloat16)
    model = get_peft_model(model, LoraConfig(
        r=16, lora_alpha=32, lora_dropout=0.05, task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )).to(device)
    model.print_trainable_parameters()

    train = [encode(tokenizer, r["text"], r["points"]) for r in read_jsonl(HERE / "data/train.jsonl")]
    if args.feedback:
        rewarded = [encode(tokenizer, *row) for row in feedback_rows(args.feedback)]
        print(f"reinforcing {len(rewarded)} rewrites from your reading")
        train += rewarded * 3  # real readings are few and worth repeating
    valid = [encode(tokenizer, r["text"], r["points"]) for r in read_jsonl(HERE / "data/valid.jsonl")][:64]

    steps = args.steps or max(1, int(len(batches(train, args.batch)) * args.epochs))
    optimiser = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad), lr=args.lr)
    warmup = max(1, steps // 20)
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimiser, lambda s: s / warmup if s < warmup else 0.5 * (1 + math.cos(math.pi * (s - warmup) / max(1, steps - warmup))))

    def validation():
        model.eval()
        with torch.no_grad():
            losses = [weighted_loss(model, collate(b, tokenizer.pad_token_id, device, args.batch)).item()
                      for b in batches(valid, args.batch)]
        model.train()
        return sum(losses) / len(losses)

    print(f"{steps} steps on {device}; validation loss before training {validation():.3f}", flush=True)
    order, started = [], time.time()
    model.train()
    for step in range(1, steps + 1):
        order = order or batches(train, args.batch)
        loss = weighted_loss(model, collate(order.pop(), tokenizer.pad_token_id, device, args.batch))
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimiser.step()
        schedule.step()
        optimiser.zero_grad(set_to_none=True)
        if step % 25 == 0 or step == steps:
            print(f"step {step}/{steps}  loss {loss.item():.3f}  {(time.time() - started) / step:.2f} s/step", flush=True)
        if step % 250 == 0 or step == steps:
            print(f"step {step}  validation loss {validation():.3f}", flush=True)
            model.save_pretrained(OUT / "adapter")  # keep progress if interrupted

    if args.steps:
        return
    merged = model.merge_and_unload().float()
    merged.save_pretrained(OUT / "merged")
    tokenizer.save_pretrained(OUT / "merged")
    print("saved", OUT / "merged")


if __name__ == "__main__":
    main()
