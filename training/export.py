"""
Put the trained weights into the browser model.

The ONNX graph that already runs in the extension (WebGPU, 4-bit) is kept as it
is; only the 224 linear-layer weights that training changed are re-quantised and
replaced. First the method is checked against the untrained weights.
"""
import shutil

import numpy as np
import onnx
from onnx import numpy_helper
from transformers import AutoModelForCausalLM

from common import BASE, OUT, PROMPT, ROOT

ORIGINAL = ROOT / "models/SmolLM2-360M-Instruct"
TARGET = ROOT / "models" / PROMPT["model"]
BLOCK = 32


def weight_of(state, onnx_name):
    """'model.layers.0.attn.q_proj.MatMul.weight_Q4' -> that PyTorch weight, [out, in]."""
    name = onnx_name.replace(".attn.", ".self_attn.").replace(".MatMul.weight_Q4", ".weight")
    return state[name].float().numpy()


def quantise(matrix):
    """4-bit block quantisation as onnxruntime's MatMulNBits reads it."""
    rows, columns = matrix.shape
    blocks = matrix.reshape(rows, columns // BLOCK, BLOCK)
    extreme = np.take_along_axis(blocks, np.abs(blocks).argmax(-1)[..., None], -1)
    scales = (extreme / -8.0).astype(np.float16)
    safe = np.where(scales == 0, 1, scales).astype(np.float32)
    codes = np.clip(np.rint(blocks / safe) + 8, 0, 15).astype(np.uint8)
    packed = codes[..., 0::2] | (codes[..., 1::2] << 4)  # first value in the low half
    return packed, scales.reshape(-1)


def dequantise(packed, scales):
    codes = np.stack([packed & 15, packed >> 4], -1).reshape(*packed.shape[:2], BLOCK).astype(np.float32)
    values = (codes - 8) * scales.astype(np.float32).reshape(packed.shape[0], packed.shape[1], 1)
    return values.reshape(packed.shape[0], -1)


def relative_error(a, b):
    return float(np.linalg.norm(a - b) / np.linalg.norm(b))


def main():
    graph = onnx.load(ORIGINAL / "onnx/model_q4f16.onnx")
    tensors = {t.name: i for i, t in enumerate(graph.graph.initializer)}
    nodes = [n for n in graph.graph.node if n.op_type == "MatMulNBits"]

    base = AutoModelForCausalLM.from_pretrained(BASE).state_dict()
    errors = []
    for node in nodes:
        _, weight, scale = node.input
        stored = dequantise(numpy_helper.to_array(graph.graph.initializer[tensors[weight]]),
                            numpy_helper.to_array(graph.graph.initializer[tensors[scale]]))
        errors.append(relative_error(stored, weight_of(base, weight)))
    print(f"{len(nodes)} layers; the browser model matches the base weights within {max(errors):.1%}", flush=True)
    if max(errors) > 0.25:
        raise SystemExit("the weight layout is not what this script expects")
    del base

    trained = AutoModelForCausalLM.from_pretrained(OUT / "merged").state_dict()
    errors = []
    for node in nodes:
        _, weight, scale = node.input
        target = weight_of(trained, weight)
        packed, scales = quantise(target)
        errors.append(relative_error(dequantise(packed, scales), target))
        for name, array in ((weight, packed), (scale, scales)):
            graph.graph.initializer[tensors[name]].CopyFrom(numpy_helper.from_array(array, name))
    print(f"trained weights stored in 4 bits, error at most {max(errors):.1%}")

    (TARGET / "onnx").mkdir(parents=True, exist_ok=True)
    onnx.save(graph, TARGET / "onnx/model_q4f16.onnx")
    for name in ("config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json"):
        shutil.copy(ORIGINAL / name, TARGET / name)
    print("wrote", TARGET.relative_to(ROOT), f"{(TARGET / 'onnx/model_q4f16.onnx').stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
