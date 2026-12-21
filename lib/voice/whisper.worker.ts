/**
 * @file whisper.worker.ts
 * @description Worker of the voice input that runs Whisper in the browser (transformers.js, WebGPU or WebAssembly),
 * driven by lib/voice/whisperSpeech.ts. Everything comes from /voice-models/ on the Druid server: the model and the
 * WebAssembly runtime; remote loading (Hugging Face, CDN) is turned off. The audio never leaves the device.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline, type ProgressInfo } from '@huggingface/transformers';
import type { WhisperChoice } from './voiceModels';

export type WhisperRequest =
  | { type: 'load'; base: string; ort: string; model: WhisperChoice }
  | { type: 'transcribe'; id: number; audio: Float32Array; language: string };

export type WhisperReply =
  | { type: 'progress'; ratio: number }
  | { type: 'ready' }
  | { type: 'load-error'; message: string }
  | { type: 'text'; id: number; text: string }
  | { type: 'transcribe-error'; id: number; message: string };

const post = (reply: WhisperReply) => (self as unknown as Worker).postMessage(reply);

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load({ base, ort, model }: Extract<WhisperRequest, { type: 'load' }>) {
  const root = new URL(base, self.location.origin).href;
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  // A path, not an address: transformers.js only checks the optional files (the feature extractor of Whisper) on a
  // local path, and would load the model without them.
  env.localModelPath = base;
  const wasm = env.backends.onnx.wasm;
  if (wasm) {
    wasm.wasmPaths = {
      mjs: `${root}ort/${ort}/ort-wasm-simd-threaded.asyncify.mjs`,
      wasm: `${root}ort/${ort}/ort-wasm-simd-threaded.asyncify.wasm`,
    };
  }
  return pipeline('automatic-speech-recognition', model.id, {
    device: model.device,
    dtype: model.dtype,
    progress_callback: (info: ProgressInfo) => {
      if (info.status === 'progress_total') post({ type: 'progress', ratio: Math.min(1, info.progress / 100) });
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
}

self.onmessage = async (e: MessageEvent<WhisperRequest>) => {
  const msg = e.data;
  if (msg.type === 'load') {
    asr ??= load(msg).then(async (ready) => {
      // A first run on a second of silence compiles the WebGPU shaders now rather than on the first phrase.
      await ready(new Float32Array(16_000), { language: 'english', task: 'transcribe' });
      return ready;
    });
    try {
      await asr;
      post({ type: 'ready' });
    } catch (err) {
      asr = null;
      post({ type: 'load-error', message: (err as Error).message });
    }
    return;
  }
  try {
    if (!asr) throw new Error('model not loaded');
    const out = await (await asr)(msg.audio, { language: msg.language, task: 'transcribe' });
    const text = Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text;
    post({ type: 'text', id: msg.id, text: text.trim() });
  } catch (err) {
    post({ type: 'transcribe-error', id: msg.id, message: (err as Error).message });
  }
};
