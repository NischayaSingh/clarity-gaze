"""Download the trainable SmolLM2-360M weights once, pinned and checksummed."""
import hashlib
import json
import pathlib
import urllib.request

REPO = "HuggingFaceTB/SmolLM2-360M-Instruct"
REVISION = "a10cc1512eabd3dde888204e902eca88bddb4951"  # same as scripts/fetch-model.mjs used
FILES = [
    "config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json",
    "special_tokens_map.json", "vocab.json", "merges.txt", "model.safetensors",
]
TARGET = pathlib.Path(__file__).parent / "base"


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        while block := handle.read(1 << 20):
            digest.update(block)
    return digest.hexdigest()


tree = json.load(urllib.request.urlopen(f"https://huggingface.co/api/models/{REPO}/tree/{REVISION}"))
info = {entry["path"]: entry for entry in tree}
TARGET.mkdir(exist_ok=True)
for name in FILES:
    path = TARGET / name
    expected = info[name]

    def intact():
        if not path.exists() or path.stat().st_size != expected["size"]:
            return False
        return "lfs" not in expected or sha256(path) == expected["lfs"]["oid"]

    if not intact():
        print(f"downloading {name} ({expected['size'] / 1e6:.1f} MB)", flush=True)
        partial = path.with_suffix(path.suffix + ".part")
        urllib.request.urlretrieve(f"https://huggingface.co/{REPO}/resolve/{REVISION}/{name}", partial)
        partial.rename(path)
        if not intact():
            raise SystemExit(f"{name} failed its size/checksum check")
    print("ok", name, flush=True)
