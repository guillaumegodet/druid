/**
 * @file whisperSpeech.ts
 * @description `SpeechToText` engine on Whisper, run in the browser by a worker (lib/voice/whisper.worker.ts), for
 * the browsers without a recognition on the device. The microphone is recorded until the person stops speaking (or
 * clicks again), then the recording is transcribed on the device: no partial text, nothing sent anywhere, nothing
 * kept. Only offered when the server serves the models (/voice-models/manifest.json).
 */
import type { SpeechAvailability, SpeechErrorCode, SpeechHandlers, SpeechSession, SpeechToText } from './speechToText';
import {
  VOICE_MODELS_PATH, createSilenceDetector, isSpokenText, parseVoiceManifest, pickWhisperModel, rmsOf, whisperLanguage,
  type GpuSupport, type VoiceManifest,
} from './voiceModels';
import type { WhisperReply, WhisperRequest } from './whisper.worker';

const MAX_RECORDING_MS = 30_000;
const SAMPLE_RATE = 16_000;

async function gpuSupport(): Promise<GpuSupport> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu) return { webgpu: false, f16: false };
  try {
    const adapter = await gpu.requestAdapter();
    return { webgpu: !!adapter, f16: !!adapter?.features.has('shader-f16') };
  } catch {
    return { webgpu: false, f16: false };
  }
}

const micError = (err: unknown): SpeechErrorCode => {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'not-allowed';
  if (name === 'NotFoundError' || name === 'NotReadableError') return 'audio-capture';
  return 'other';
};

/** Recording of the microphone as 16 kHz mono samples, the input of Whisper. */
async function decode(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    return buffer.getChannelData(0);
  } finally {
    void ctx.close();
  }
}

export function whisperSpeech(): SpeechToText | null {
  if (typeof Worker === 'undefined' || typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined'
    || !navigator.mediaDevices?.getUserMedia) return null;

  let manifest: Promise<VoiceManifest | null> | null = null;
  let worker: Worker | null = null;
  let loaded: Promise<boolean> | null = null;
  let ready = false;
  let progress: ((ratio: number | null) => void) | undefined;
  let nextId = 0;
  const pending = new Map<number, { resolve: (text: string) => void; reject: (err: Error) => void }>();

  const readManifest = () => {
    manifest ??= fetch(`${VOICE_MODELS_PATH}manifest.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then(parseVoiceManifest)
      .catch(() => null);
    return manifest;
  };

  const send = (msg: WhisperRequest, transfer: Transferable[] = []) => worker!.postMessage(msg, transfer);

  /** Starts the worker and loads the model once; the download shows through `progress`. */
  const load = () => {
    loaded ??= (async () => {
      const m = await readManifest();
      const model = m ? pickWhisperModel(m, await gpuSupport()) : null;
      if (!m || !model) return false;
      worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
      return new Promise<boolean>((resolve) => {
        worker!.onmessage = (e: MessageEvent<WhisperReply>) => {
          const r = e.data;
          if (r.type === 'progress') progress?.(r.ratio);
          else if (r.type === 'ready') { ready = true; resolve(true); }
          else if (r.type === 'load-error') { console.error('[voice] Whisper:', r.message); loaded = null; resolve(false); }
          else if (r.type === 'text') { pending.get(r.id)?.resolve(r.text); pending.delete(r.id); }
          else if (r.type === 'transcribe-error') { pending.get(r.id)?.reject(new Error(r.message)); pending.delete(r.id); }
        };
        send({ type: 'load', base: VOICE_MODELS_PATH, ort: m.ort, model });
      });
    })();
    return loaded;
  };

  const transcribe = async (audio: Float32Array, lang: string) => {
    if (!(await load())) throw new Error('model not loaded');
    const id = nextId++;
    return new Promise<string>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ type: 'transcribe', id, audio, language: whisperLanguage(lang) }, [audio.buffer]);
    });
  };

  const start = (lang: string, handlers: SpeechHandlers): SpeechSession => {
    let aborted = false;
    let stopRequested = false;
    let recorder: MediaRecorder | null = null;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let ended = false;

    const release = () => {
      if (timer) clearInterval(timer);
      timer = null;
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
      ctx = null;
    };
    const end = () => { if (!ended) { ended = true; handlers.onEnd(); } };
    const stop = () => {
      stopRequested = true;
      if (recorder?.state === 'recording') recorder.stop();
    };

    void load();
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      } catch (err) {
        handlers.onError(micError(err));
        end();
        return;
      }
      if (aborted) { release(); end(); return; }
      const chunks: Blob[] = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = async () => {
        release();
        if (aborted) { end(); return; }
        handlers.onTranscribing?.();
        try {
          const text = await transcribe(await decode(new Blob(chunks, { type: recorder!.mimeType })), lang);
          if (aborted) { end(); return; }
          if (isSpokenText(text)) handlers.onFinal(text);
          else handlers.onError('no-speech');
        } catch (err) {
          console.error('[voice] transcription:', (err as Error).message);
          if (!aborted) handlers.onError('other');
        }
        end();
      };
      recorder.start();
      if (stopRequested) { recorder.stop(); return; }

      // End of the phrase from the loudness: only when the audio context runs (it may stay suspended without a
      // recent gesture; the person then clicks to stop).
      ctx = new AudioContext();
      if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
      const started = performance.now();
      if (ctx.state === 'running') {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const detect = createSilenceDetector();
        timer = setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          const verdict = detect(rmsOf(samples), performance.now());
          if (verdict === 'end') stop();
          else if (verdict === 'no-speech') {
            aborted = true;
            handlers.onError('no-speech');
            stop();
          } else if (performance.now() - started > MAX_RECORDING_MS) stop();
        }, 100);
      } else {
        timer = setInterval(() => { if (performance.now() - started > MAX_RECORDING_MS) stop(); }, 500);
      }
    })();

    return {
      stop,
      abort: () => {
        aborted = true;
        if (recorder?.state === 'recording') recorder.stop();
        else { release(); end(); }
      },
    };
  };

  return {
    id: 'whisper',
    availability: async (): Promise<SpeechAvailability> => {
      const m = await readManifest();
      if (!m) return 'unavailable';
      return ready ? 'available' : 'downloadable';
    },
    install: async (_lang, onProgress) => {
      progress = onProgress;
      onProgress?.(null);
      const ok = await load();
      progress = undefined;
      return ok;
    },
    start,
  };
}
