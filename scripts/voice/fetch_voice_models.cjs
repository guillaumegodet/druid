#!/usr/bin/env node
// Downloads the files of the voice of the assistant into VOICE_MODELS_DIR (default ./voice-models), which server.cjs
// serves at /voice-models/ when HAS_VOICE is on:
//   - the Whisper models of the voice input (lib/voice/whisperSpeech.ts), from Hugging Face at pinned revisions:
//     whisper-base for WebGPU (encoder fp16, decoder q4) and whisper-tiny for WebAssembly (q8), about 210 MB together;
//   - the Piper voice that reads the answers aloud (lib/voice/piperSpeech.ts), French « siwis » (about 63 MB): model,
//     configuration and model card (licence of the recordings: CC BY 4.0);
//   - the WebAssembly runtime of onnxruntime-web, at the version of package-lock.json (about 27 MB): too big for
//     dist/ (Cloudflare Pages refuses files over 25 MiB), and never loaded from a CDN by the browser;
//   - manifest.json, which tells the browser what is there.
// Files already downloaded are kept; run it again after an update of @huggingface/transformers.
//
//   node scripts/voice/fetch_voice_models.cjs [--dir voice-models]
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Each model at a pinned commit of its Hugging Face repository. */
const MODELS = {
  webgpu: {
    commit: 'https://huggingface.co/onnx-community/whisper-base/commit/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' },
  },
  wasm: {
    commit: 'https://huggingface.co/onnx-community/whisper-tiny/commit/ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
  },
};
/** Repository and revision of a commit address. */
const repoOf = (commit) => {
  const [, id, revision] = commit.match(/^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/commit\/([0-9a-f]{40})$/);
  return { id, revision };
};
/** File name suffix of each precision on the onnx-community repositories. */
const SUFFIX = { fp32: '', fp16: '_fp16', q8: '_quantized', q4: '_q4' };
const CONFIG_FILES = [
  'config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json',
  'added_tokens.json', 'normalizer.json', 'special_tokens_map.json',
];
/** Piper voices by language, each at a pinned commit of rhasspy/piper-voices, as the path of its files there. */
const VOICES = {
  fr: {
    commit: 'https://huggingface.co/rhasspy/piper-voices/commit/496a42ec36e99a5b544de784a102fbbb35b9967d',
    path: 'fr/fr_FR/siwis/medium/fr_FR-siwis-medium',
  },
};
const ORT_FILES = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];

const argDir = process.argv.indexOf('--dir');
const DIR = path.resolve(argDir > 0 ? process.argv[argDir + 1] : (process.env.VOICE_MODELS_DIR || 'voice-models'));

function ortVersion() {
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package-lock.json'), 'utf8'));
  const version = lock.packages?.['node_modules/onnxruntime-web']?.version;
  if (!version) throw new Error('onnxruntime-web not found in package-lock.json');
  return version;
}

async function download(url, target) {
  if (fs.existsSync(target) && fs.statSync(target).size > 0) return false;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const tmp = `${target}.part`;
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(tmp, target);
  return true;
}

async function main() {
  const ort = ortVersion();
  const jobs = [];
  for (const file of ORT_FILES) {
    jobs.push([`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort}/dist/${file}`, path.join(DIR, 'ort', ort, file)]);
  }
  for (const model of Object.values(MODELS)) {
    const { id, revision } = repoOf(model.commit);
    const base = `https://huggingface.co/${id}/resolve/${revision}`;
    for (const file of CONFIG_FILES) jobs.push([`${base}/${file}`, path.join(DIR, id, file)]);
    for (const [name, dtype] of Object.entries(model.dtype)) {
      const file = `onnx/${name}${SUFFIX[dtype]}.onnx`;
      jobs.push([`${base}/${file}`, path.join(DIR, id, file)]);
    }
  }
  for (const voice of Object.values(VOICES)) {
    const { id, revision } = repoOf(voice.commit);
    const base = `https://huggingface.co/${id}/resolve/${revision}`;
    for (const file of [`${voice.path}.onnx`, `${voice.path}.onnx.json`, `${path.posix.dirname(voice.path)}/MODEL_CARD`]) {
      jobs.push([`${base}/${file}`, path.join(DIR, id, file)]);
    }
  }
  let fetched = 0;
  for (const [url, target] of jobs) {
    if (await download(url, target)) {
      fetched++;
      console.log(`  ${path.relative(DIR, target)} (${(fs.statSync(target).size / 1e6).toFixed(1)} MB)`);
    }
  }
  const manifest = {
    ort,
    models: Object.fromEntries(Object.entries(MODELS).map(([device, m]) => [device, { id: repoOf(m.commit).id, dtype: m.dtype }])),
    voices: Object.fromEntries(Object.entries(VOICES).map(([lang, v]) => {
      const model = `${repoOf(v.commit).id}/${v.path}.onnx`;
      return [lang, { model, config: `${model}.json` }];
    })),
  };
  fs.writeFileSync(path.join(DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${fetched} file(s) downloaded, ${jobs.length - fetched} already there; manifest written in ${DIR}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
