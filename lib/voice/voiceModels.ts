/**
 * @file voiceModels.ts
 * @description What the Whisper engine of the voice input (lib/voice/whisperSpeech.ts) needs to know, free of the
 * browser: the manifest of the files served at /voice-models/ (scripts/voice/fetch_voice_models.cjs), the model for
 * the device (whisper-base on WebGPU with 16-bit floats, whisper-tiny on WebAssembly otherwise), the language, and the
 * end of a phrase from the loudness of the microphone.
 */

export const VOICE_MODELS_PATH = '/voice-models/';

/** Precision of each part of the model, as transformers.js names it. */
export type WhisperDtype = 'fp32' | 'fp16' | 'q8' | 'q4';

export interface WhisperModel {
  id: string;
  dtype: Record<string, WhisperDtype>;
}

export interface VoiceManifest {
  /** Version of onnxruntime-web whose WebAssembly runtime is served under ort/<version>/. */
  ort: string;
  models: { webgpu?: WhisperModel; wasm?: WhisperModel };
}

const DTYPES: WhisperDtype[] = ['fp32', 'fp16', 'q8', 'q4'];

const modelOf = (raw: unknown): WhisperModel | undefined => {
  const m = raw as { id?: unknown; dtype?: unknown } | null;
  if (!m || typeof m.id !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(m.id) || !m.dtype || typeof m.dtype !== 'object') return undefined;
  const dtype = Object.entries(m.dtype as Record<string, unknown>);
  if (!dtype.length || !dtype.every(([k, v]) => /^\w+$/.test(k) && DTYPES.includes(v as WhisperDtype))) return undefined;
  return { id: m.id, dtype: Object.fromEntries(dtype) as Record<string, WhisperDtype> };
};

/** The manifest, or null when it is missing or malformed (no voice input through Whisper then). */
export function parseVoiceManifest(raw: unknown): VoiceManifest | null {
  const m = raw as { ort?: unknown; models?: { webgpu?: unknown; wasm?: unknown } } | null;
  if (!m || typeof m.ort !== 'string' || !/^[\w.+-]+$/.test(m.ort) || !m.models) return null;
  const models = { webgpu: modelOf(m.models.webgpu), wasm: modelOf(m.models.wasm) };
  if (!models.webgpu && !models.wasm) return null;
  return { ort: m.ort, models };
}

export interface GpuSupport {
  webgpu: boolean;
  /** `shader-f16`: the 16-bit encoder needs it. */
  f16: boolean;
}

export interface WhisperChoice extends WhisperModel {
  device: 'webgpu' | 'wasm';
}

/** The model to load: on WebGPU when the device can run it, on WebAssembly otherwise. */
export function pickWhisperModel(manifest: VoiceManifest, gpu: GpuSupport): WhisperChoice | null {
  const { webgpu, wasm } = manifest.models;
  const needsF16 = !!webgpu && Object.values(webgpu.dtype).includes('fp16');
  if (webgpu && gpu.webgpu && (gpu.f16 || !needsF16)) return { ...webgpu, device: 'webgpu' };
  if (wasm) return { ...wasm, device: 'wasm' };
  return null;
}

/** Whisper names languages in full. */
export const whisperLanguage = (lang: string): string => (lang.startsWith('en') ? 'english' : 'french');

export type SilenceVerdict = 'end' | 'no-speech' | null;

export interface SilenceOptions {
  /** Loudness (RMS of the samples, 0 to 1) above which the person speaks. */
  threshold?: number;
  /** Silence after speech that ends the phrase. */
  silenceMs?: number;
  /** Time without any speech after which listening gives up. */
  noSpeechMs?: number;
}

/**
 * Detector fed with the loudness of the microphone every few tens of milliseconds: `end` once the person has spoken
 * then kept silent, `no-speech` if nothing was said at all.
 */
export function createSilenceDetector({ threshold = 0.015, silenceMs = 1500, noSpeechMs = 8000 }: SilenceOptions = {}) {
  let start: number | null = null;
  let spoke = false;
  let lastVoice = 0;
  return (rms: number, now: number): SilenceVerdict => {
    start ??= now;
    if (rms >= threshold) {
      spoke = true;
      lastVoice = now;
      return null;
    }
    if (spoke) return now - lastVoice >= silenceMs ? 'end' : null;
    return now - start >= noSpeechMs ? 'no-speech' : null;
  };
}

/** Whether Whisper heard words: on noise it may answer punctuation alone (« ... »). */
export const isSpokenText = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/** Loudness of a block of samples. */
export const rmsOf = (samples: Float32Array): number => {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
};
