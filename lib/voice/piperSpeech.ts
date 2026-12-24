/**
 * @file piperSpeech.ts
 * @description Piper voice of the answers read aloud, offered when the server serves a voice for the language
 * (/voice-models/manifest.json, scripts/voice/fetch_voice_models.cjs). The server gives the phonemes of the text
 * (POST /api/voice/phonemes, espeak-ng); a worker (lib/voice/piper.worker.ts) turns each sentence into sound on the
 * device, and the sentences are played one after the other while the next one is computed. The model is downloaded
 * once (about 60 MB), then kept by the browser.
 */
import { VOICE_MODELS_PATH } from './voiceModels';
import { parsePiperConfig, parseVoiceList, phonemeIds, type PiperConfig, type PiperVoiceFiles } from './piperVoice';
import type { PiperReply, PiperRequest } from './piper.worker';
import { speakable } from './speakable';

export interface PiperHandlers {
  /** Download of the model, the first time: ratio, or null when its size is unknown. */
  onProgress?: (ratio: number | null) => void;
  /** The first sentence starts playing. */
  onStart?: () => void;
  onEnd: () => void;
  /** The voice could not read: the caller may fall back on a voice of the computer. */
  onError: () => void;
}

export interface PiperSpeech {
  /** Whether a Piper voice is served for the language. */
  supports: (lang: string) => Promise<boolean>;
  speak: (text: string, lang: string, handlers: PiperHandlers) => void;
  stop: () => void;
}

interface Manifest { ort: string; voices: Record<string, PiperVoiceFiles> }

export function piperSpeech(): PiperSpeech | null {
  if (typeof Worker === 'undefined' || typeof AudioContext === 'undefined') return null;

  let manifest: Promise<Manifest | null> | null = null;
  let worker: Worker | null = null;
  let loaded: Promise<boolean> | null = null;
  let progress: ((ratio: number | null) => void) | undefined;
  const configs = new Map<string, Promise<PiperConfig | null>>();
  let nextId = 0;
  const pending = new Map<number, { resolve: (samples: Float32Array) => void; reject: (err: Error) => void }>();
  /** The reading under way: stopping it cancels what is still to compute and play. */
  let current: { cancelled: boolean; ctx: AudioContext } | null = null;

  const readManifest = () => {
    manifest ??= fetch(`${VOICE_MODELS_PATH}manifest.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw: { ort?: unknown } | null) => {
        const voices = parseVoiceList(raw);
        return raw && typeof raw.ort === 'string' && /^[\w.+-]+$/.test(raw.ort) && Object.keys(voices).length
          ? { ort: raw.ort, voices }
          : null;
      })
      .catch(() => null);
    return manifest;
  };

  const voiceFor = async (lang: string) => (await readManifest())?.voices[lang.split('-')[0]] ?? null;

  const configOf = (files: PiperVoiceFiles) => {
    if (!configs.has(files.config)) {
      configs.set(files.config, fetch(`${VOICE_MODELS_PATH}${files.config}`)
        .then((r) => (r.ok ? r.json() : null))
        .then(parsePiperConfig)
        .catch(() => null));
    }
    return configs.get(files.config)!;
  };

  const send = (msg: PiperRequest) => worker!.postMessage(msg);

  /** Starts the worker and loads the model once. One voice per page: the first language asked. */
  const load = (files: PiperVoiceFiles, ort: string) => {
    loaded ??= new Promise<boolean>((resolve) => {
      worker = new Worker(new URL('./piper.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<PiperReply>) => {
        const r = e.data;
        if (r.type === 'progress') progress?.(r.ratio);
        else if (r.type === 'ready') resolve(true);
        else if (r.type === 'load-error') { console.error('[voice] Piper:', r.message); loaded = null; resolve(false); }
        else if (r.type === 'audio') { pending.get(r.id)?.resolve(r.samples); pending.delete(r.id); }
        else if (r.type === 'synthesize-error') { pending.get(r.id)?.reject(new Error(r.message)); pending.delete(r.id); }
      };
      send({ type: 'load', base: VOICE_MODELS_PATH, ort, model: files.model });
    });
    return loaded;
  };

  const synthesize = (ids: number[], config: PiperConfig) => {
    const id = nextId++;
    return new Promise<Float32Array>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ type: 'synthesize', id, ids, scales: [config.scales.noise, config.scales.length, config.scales.noiseW] });
    });
  };

  const phonemes = async (text: string, voice: string): Promise<string[]> => {
    const res = await fetch('/api/voice/phonemes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice }),
    });
    if (!res.ok) throw new Error(`phonemes ${res.status}`);
    const body = await res.json() as { sentences?: unknown };
    return Array.isArray(body.sentences) ? body.sentences.filter((s): s is string => typeof s === 'string') : [];
  };

  const stop = () => {
    if (!current) return;
    current.cancelled = true;
    void current.ctx.close();
    current = null;
  };

  const speak = (text: string, lang: string, handlers: PiperHandlers) => {
    stop();
    // Created now, in the gesture that asks for the reading: later, the browser may keep it suspended.
    const reading = { cancelled: false, ctx: new AudioContext() };
    current = reading;
    void (async () => {
      try {
        const m = await readManifest();
        const files = await voiceFor(lang);
        const config = files ? await configOf(files) : null;
        if (!m || !files || !config) throw new Error('no voice');
        progress = handlers.onProgress;
        const [ok, sentences] = await Promise.all([load(files, m.ort), phonemes(config.espeakVoice.startsWith('fr') ? speakable(text) : text, config.espeakVoice)]);
        progress = undefined;
        if (!ok) throw new Error('model not loaded');
        if (reading.cancelled) return;
        const { ctx } = reading;
        if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
        let at = ctx.currentTime;
        let last: AudioBufferSourceNode | null = null;
        for (const sentence of sentences) {
          const samples = await synthesize(phonemeIds(sentence, config), config);
          if (reading.cancelled) return;
          if (!samples.length) continue;
          const buffer = ctx.createBuffer(1, samples.length, config.sampleRate);
          buffer.copyToChannel(Float32Array.from(samples), 0);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          if (!last) handlers.onStart?.();
          at = Math.max(at, ctx.currentTime);
          source.start(at);
          at += buffer.duration;
          last = source;
        }
        if (!last) { handlers.onEnd(); return; }
        last.onended = () => {
          if (current === reading) current = null;
          void reading.ctx.close();
          handlers.onEnd();
        };
      } catch (err) {
        progress = undefined;
        if (reading.cancelled) return;
        console.error('[voice] Piper reading:', (err as Error).message);
        if (current === reading) current = null;
        void reading.ctx.close();
        handlers.onError();
      }
    })();
  };

  return {
    supports: async (lang) => !!(await voiceFor(lang)),
    speak,
    stop,
  };
}
