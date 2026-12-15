"""Turn the latest saved checkpoint (out/adapter) into out/merged, to stop training early."""
import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

from common import BASE, OUT

model = PeftModel.from_pretrained(AutoModelForCausalLM.from_pretrained(BASE, dtype=torch.float32), OUT / "adapter")
model.merge_and_unload().save_pretrained(OUT / "merged")
AutoTokenizer.from_pretrained(BASE).save_pretrained(OUT / "merged")
print("saved", OUT / "merged")
