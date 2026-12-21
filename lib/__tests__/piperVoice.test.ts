import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { parsePiperConfig, parseVoiceList, phonemeIds } from '../voice/piperVoice';

const V = createRequire(import.meta.url)('../../scripts/lib/voice_phonemes.cjs');

/** A configuration shaped like the ones of rhasspy/piper-voices (Piper ≥ 1.5), cut down. */
const CONFIG = {
  audio: { sample_rate: 22050, quality: 'medium' },
  espeak: { voice: 'fr' },
  phoneme_type: 'espeak',
  phoneme_id_map: {
    _: [0], '^': [1], $: [2], ' ': [3], ',': [8], '.': [10], a: [14], l: [24], i: [21], 'ɑ': [51], '\u0303': [141],
    'ˈ': [120], 'aɪ': [160],
  },
  vowel_clusters: [['a', 'ɪ'], ['o', 'ʊ']],
  inference: { noise_scale: 0.5, length_scale: 1, noise_w: 0.333 },
};

describe('Piper voice', () => {
  it('lists the voices of the manifest, and refuses the malformed ones', () => {
    const model = 'rhasspy/piper-voices/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx';
    expect(parseVoiceList({ voices: { fr: { model, config: `${model}.json` } } })).toEqual({ fr: { model, config: `${model}.json` } });
    expect(parseVoiceList({ ort: '1', models: {} })).toEqual({});
    expect(parseVoiceList(null)).toEqual({});
    expect(parseVoiceList({ voices: { fr: { model: '../secret.onnx', config: '../secret.onnx.json' } } })).toEqual({});
    expect(parseVoiceList({ voices: { fr: { model, config: 'other.json' } } })).toEqual({});
    expect(parseVoiceList({ voices: { 'fr-FR/..': { model, config: `${model}.json` } } })).toEqual({});
  });

  it('reads the configuration of a voice made from espeak-ng phonemes', () => {
    const c = parsePiperConfig(CONFIG)!;
    expect(c).toMatchObject({ sampleRate: 22050, espeakVoice: 'fr', scales: { noise: 0.5, length: 1, noiseW: 0.333 } });
    // Only the clusters the model knows.
    expect(c.clusters).toEqual(['aɪ']);
    expect(parsePiperConfig({ ...CONFIG, phoneme_type: 'text' })).toBeNull();
    expect(parsePiperConfig({ ...CONFIG, phoneme_id_map: { a: [14] } })).toBeNull();
    expect(parsePiperConfig({ ...CONFIG, inference: undefined })?.scales).toEqual({ noise: 0.667, length: 1, noiseW: 0.8 });
  });

  it('gives the ids as Piper reads them: start, each phoneme then the pad, end', () => {
    const c = parsePiperConfig(CONFIG)!;
    expect(phonemeIds('la.', c)).toEqual([1, 0, 24, 0, 14, 0, 10, 0, 2]);
    // A nasal vowel is the vowel then its tilde; a cluster is one phoneme; an unknown phoneme is skipped.
    expect(phonemeIds('ˈɑ̃', c)).toEqual([1, 0, 120, 0, 51, 0, 141, 0, 2]);
    expect(phonemeIds('aɪ', c)).toEqual([1, 0, 160, 0, 2]);
    expect(phonemeIds('aʁ', c)).toEqual([1, 0, 14, 0, 2]);
  });
});

describe('phonemes of the server (espeak-ng)', () => {
  it('cuts the text into clauses with their punctuation, without quotes nor dashes read aloud', () => {
    expect(V.splitClauses("J'ai filtré la liste : 214 personnes, dont 37 doctorants. Le « détail » – voir l'écran… Fin"))
      .toEqual([
        { text: "J'ai filtré la liste", punct: ':' },
        { text: '214 personnes', punct: ',' },
        { text: 'dont 37 doctorants', punct: '.' },
        { text: 'Le détail', punct: ',' },
        { text: "voir l'écran", punct: '.' },
        { text: 'Fin', punct: '' },
      ]);
    expect(V.splitClauses('Voulez-vous ?!')).toEqual([{ text: 'Voulez-vous', punct: '?' }]);
  });

  it('groups the clauses into sentences, and cleans the output of espeak-ng', () => {
    expect(V.toSentences([
      { phonemes: 'ʒe filtʁˈe', punct: ',' }, { phonemes: 'la lˈist', punct: '.' }, { phonemes: 'fˈɛ̃', punct: '' },
    ])).toEqual(['ʒe filtʁˈe, la lˈist.', 'fˈɛ̃']);
    expect(V.cleanIpa(' (en)hˈɛloʊ(fr)  mˈɔ̃d\n')).toBe('hˈɛloʊ mˈɔ̃d');
  });

  it('checks the requests', () => {
    expect(V.parsePhonemesRequest({ text: 'Bonjour.', voice: 'fr' }).value).toEqual({ clauses: [{ text: 'Bonjour', punct: '.' }], voice: 'fr' });
    expect(V.parsePhonemesRequest({ text: 'Bonjour', voice: 'fr; rm -rf /' }).error).toBe('voice');
    expect(V.parsePhonemesRequest({ text: 'x'.repeat(1001), voice: 'fr' }).error).toBe('text');
    expect(V.parsePhonemesRequest({ text: ' … ', voice: 'fr' }).error).toBe('text');
    expect(V.parsePhonemesRequest(null).error).toBe('text');
  });

  const hasEspeak = spawnSync('espeak-ng', ['--version']).status === 0;
  it.skipIf(!hasEspeak)('asks espeak-ng for the phonemes of each sentence', async () => {
    const sentences = await V.phonemize(V.parsePhonemesRequest({ text: 'Bonjour, Camille. Le détail est à l’écran.', voice: 'fr' }).value);
    expect(sentences).toHaveLength(2);
    expect(sentences[0]).toMatch(/^bɔ̃ʒˈuʁ, kamˈij\.$/);
  });
});
