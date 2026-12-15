import json
import pathlib

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent
BASE = HERE / "base"
OUT = HERE / "out"
PROMPT = json.loads((ROOT / "src/shared/prompt.json").read_text())  # same prompt as the extension
END = "<|im_end|>"


def messages(text):
    return [{"role": "system", "content": PROMPT["system"]}, {"role": "user", "content": text}]


def prompt_ids(tokenizer, text):
    return tokenizer(tokenizer.apply_chat_template(messages(text), tokenize=False, add_generation_prompt=True),
                     add_special_tokens=False)["input_ids"]


def read_jsonl(path):
    with open(path) as handle:
        return [json.loads(line) for line in handle if line.strip()]
