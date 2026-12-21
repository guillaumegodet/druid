/**
 * @file piper.worker.ts
 * @description Worker of the Piper voice that reads the assistant answers aloud (lib/voice/piperSpeech.ts): runs the
 * voice model with onnxruntime-web (WebAssembly) on the ids of a sentence and returns its samples. The model and the
 * runtime come from /voice-models/ on the Druid server, never from a CDN; the text never leaves the device in this
 * step.
 */
import * as ort from 'onnxruntime-web/webgpu';

export type PiperRequest =
  | { type: 'load'; base: string; ort: string; model: string }
  | { type: 'synthesize'; id: number; ids: number[]; scales: [number, number, number] };

export type PiperReply =
  | { type: 'progress'; ratio: number | null }
  | { type: 'ready' }
  | { type: 'load-error'; message: string }
  | { type: 'audio'; id: number; samples: Float32Array }
  | { type: 'synthesize-error'; id: number; message: string };

const post = (reply: PiperReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

let session: Promise<ort.InferenceSession> | null = null;

/** The model, with its download progress when the server gives its size (the browser cache answers next times). */
async function fetchModel(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    post({ type: 'progress', ratio: total ? Math.min(1, received / total) : null });
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  return bytes;
}

async function load({ base, ort: version, model }: Extract<PiperRequest, { type: 'load' }>) {
  const root = new URL(base, self.location.origin).href;
  ort.env.wasm.wasmPaths = {
    mjs: `${root}ort/${version}/ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${root}ort/${version}/ort-wasm-simd-threaded.asyncify.wasm`,
  };
  return ort.InferenceSession.create(await fetchModel(`${root}${model}`), { executionProviders: ['wasm'] });
}

self.onmessage = async (e: MessageEvent<PiperRequest>) => {
  const msg = e.data;
  if (msg.type === 'load') {
    session ??= load(msg);
    try {
      await session;
      post({ type: 'ready' });
    } catch (err) {
      session = null;
      post({ type: 'load-error', message: (err as Error).message });
    }
    return;
  }
  try {
    if (!session) throw new Error('model not loaded');
    const s = await session;
    const ids = BigInt64Array.from(msg.ids, (id) => BigInt(id));
    const out = await s.run({
      input: new ort.Tensor('int64', ids, [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.from(msg.scales), [3]),
    });
    const samples = Float32Array.from(out.output.data as Float32Array);
    post({ type: 'audio', id: msg.id, samples }, [samples.buffer]);
  } catch (err) {
    post({ type: 'synthesize-error', id: msg.id, message: (err as Error).message });
  }
};
