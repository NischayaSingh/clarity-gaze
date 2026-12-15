/**
 * Developer step: download the model once, into models/. The extension itself
 * never downloads anything. Files are pinned to one revision and checked.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const REPO = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const REVISION = 'main';
const FILES = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/model_q4f16.onnx',
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'models', 'SmolLM2-360M-Instruct');

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
}

async function sha256(path) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

const { sha } = await json(`https://huggingface.co/api/models/${REPO}/revision/${REVISION}`);
const tree = await json(`https://huggingface.co/api/models/${REPO}/tree/${sha}?recursive=true`);
console.log(`${REPO} at ${sha}`);

for (const file of FILES) {
  const info = tree.find((entry) => entry.path === file);
  if (!info) throw new Error(`${file} is not in the repository`);
  const target = join(root, file);
  const intact = async () =>
    existsSync(target) &&
    statSync(target).size === info.size &&
    (!info.lfs || (await sha256(target)) === info.lfs.oid);

  if (!(await intact())) {
    mkdirSync(dirname(target), { recursive: true });
    console.log(`downloading ${file} (${(info.size / 1e6).toFixed(1)} MB)`);
    const response = await fetch(`https://huggingface.co/${REPO}/resolve/${sha}/${file}`);
    if (!response.ok) throw new Error(`${response.status} for ${file}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(`${target}.part`));
    renameSync(`${target}.part`, target);
    if (!(await intact())) throw new Error(`${file} failed its size/checksum check`);
  }
  console.log(`ok ${file}`);
}
