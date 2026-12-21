/**
 * @file piperVoice.ts
 * @description What the Piper voice of the answers read aloud (lib/voice/piperSpeech.ts) needs to know, free of the
 * browser: the voices listed in the manifest of /voice-models/ (scripts/voice/fetch_voice_models.cjs), the
 * configuration of a voice (its `.onnx.json`), and the ids of the phonemes given by the server
 * (POST /api/voice/phonemes) as the model expects them.
 */

/** A Piper voice served under /voice-models/: its model and its configuration, as paths below that folder. */
export interface PiperVoiceFiles {
  model: string;
  config: string;
}

const FILE_RE = /^[\w.-]+(\/[\w.-]+)*\.onnx$/;

/** Piper voices of the manifest by language (`fr`), or an empty record when there is none. */
export function parseVoiceList(raw: unknown): Record<string, PiperVoiceFiles> {
  const voices = (raw as { voices?: unknown } | null)?.voices;
  if (!voices || typeof voices !== 'object') return {};
  const out: Record<string, PiperVoiceFiles> = {};
  for (const [lang, v] of Object.entries(voices as Record<string, unknown>)) {
    const files = v as { model?: unknown; config?: unknown } | null;
    if (!/^[a-z]{2,3}$/.test(lang) || !files) continue;
    if (typeof files.model !== 'string' || !FILE_RE.test(files.model) || files.model.includes('..')) continue;
    if (typeof files.config !== 'string' || files.config !== `${files.model}.json`) continue;
    out[lang] = { model: files.model, config: files.config };
  }
  return out;
}

export interface PiperConfig {
  sampleRate: number;
  /** espeak-ng voice that gives the phonemes (`fr`). */
  espeakVoice: string;
  phonemeIds: Map<string, number[]>;
  /** Groups of phonemes that the model knows as one (Piper ≥ 1.5), longest first. */
  clusters: string[];
  scales: { noise: number; length: number; noiseW: number };
}

/** Configuration of a voice, or null when it is not a Piper voice made from espeak-ng phonemes. */
export function parsePiperConfig(raw: unknown): PiperConfig | null {
  const c = raw as {
    audio?: { sample_rate?: unknown };
    espeak?: { voice?: unknown };
    phoneme_type?: unknown;
    phoneme_id_map?: Record<string, unknown>;
    vowel_clusters?: unknown;
    inference?: { noise_scale?: unknown; length_scale?: unknown; noise_w?: unknown };
  } | null;
  if (!c || c.phoneme_type !== 'espeak') return null;
  const sampleRate = c.audio?.sample_rate;
  const espeakVoice = c.espeak?.voice;
  if (typeof sampleRate !== 'number' || sampleRate < 8000 || typeof espeakVoice !== 'string' || !c.phoneme_id_map) return null;
  const phonemeIds = new Map<string, number[]>();
  for (const [phoneme, ids] of Object.entries(c.phoneme_id_map)) {
    if (Array.isArray(ids) && ids.every((id) => Number.isInteger(id) && id >= 0)) phonemeIds.set(phoneme, ids as number[]);
  }
  if (!['_', '^', '$'].every((p) => phonemeIds.has(p))) return null;
  const clusters = (Array.isArray(c.vowel_clusters) ? c.vowel_clusters : [])
    .filter((g): g is string[] => Array.isArray(g) && g.every((p) => typeof p === 'string'))
    .map((g) => g.join(''))
    .filter((p) => phonemeIds.has(p))
    .sort((a, b) => [...b].length - [...a].length);
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  return {
    sampleRate,
    espeakVoice,
    phonemeIds,
    clusters,
    scales: {
      noise: num(c.inference?.noise_scale, 0.667),
      length: num(c.inference?.length_scale, 1),
      noiseW: num(c.inference?.noise_w, 0.8),
    },
  };
}

/**
 * Ids of a sentence of phonemes, as Piper reads them: start mark, each phoneme followed by the pad, end mark.
 * Phonemes are taken in decomposed form (a nasal vowel is the vowel then its tilde); a phoneme the model does not know
 * is skipped.
 */
export function phonemeIds(phonemes: string, config: PiperConfig): number[] {
  const map = config.phonemeIds;
  const pad = map.get('_')!;
  const ids = [...map.get('^')!, ...pad];
  const chars = [...phonemes.normalize('NFD')];
  for (let i = 0; i < chars.length;) {
    const cluster = config.clusters.find((c) => chars.slice(i, i + [...c].length).join('') === c);
    const phoneme = cluster ?? chars[i];
    i += cluster ? [...cluster].length : 1;
    const known = map.get(phoneme);
    if (known) ids.push(...known, ...pad);
  }
  ids.push(...map.get('$')!);
  return ids;
}
