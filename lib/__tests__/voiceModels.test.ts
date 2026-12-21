import { describe, expect, it } from 'vitest';
import { createSilenceDetector, isSpokenText, parseVoiceManifest, pickWhisperModel, rmsOf, whisperLanguage } from '../voice/voiceModels';

const MANIFEST = {
  ort: '1.31.0-dev.20260914-8d85527a0',
  models: {
    webgpu: { id: 'onnx-community/whisper-base', dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' } },
    wasm: { id: 'onnx-community/whisper-tiny', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
  },
};

describe('voice models', () => {
  it('reads the manifest written by the download script, and refuses a malformed one', () => {
    expect(parseVoiceManifest(MANIFEST)?.models.wasm?.id).toBe('onnx-community/whisper-tiny');
    expect(parseVoiceManifest(null)).toBeNull();
    expect(parseVoiceManifest({ ort: '1.0', models: {} })).toBeNull();
    expect(parseVoiceManifest({ ort: '../x', models: MANIFEST.models })).toBeNull();
    expect(parseVoiceManifest({ ort: '1.0', models: { wasm: { id: '../../etc', dtype: { a: 'q8' } } } })).toBeNull();
    expect(parseVoiceManifest({ ort: '1.0', models: { wasm: { id: 'a/b', dtype: { a: 'int3' } } } })).toBeNull();
  });

  it('runs whisper-base on WebGPU with 16-bit floats, whisper-tiny on WebAssembly otherwise', () => {
    const m = parseVoiceManifest(MANIFEST)!;
    expect(pickWhisperModel(m, { webgpu: true, f16: true })).toMatchObject({ id: 'onnx-community/whisper-base', device: 'webgpu' });
    expect(pickWhisperModel(m, { webgpu: true, f16: false })).toMatchObject({ id: 'onnx-community/whisper-tiny', device: 'wasm' });
    expect(pickWhisperModel(m, { webgpu: false, f16: false })).toMatchObject({ device: 'wasm', dtype: { encoder_model: 'q8' } });
    expect(pickWhisperModel({ ort: '1', models: { webgpu: m.models.webgpu } }, { webgpu: false, f16: false })).toBeNull();
  });

  it('names the language as Whisper does', () => {
    expect(whisperLanguage('fr-FR')).toBe('french');
    expect(whisperLanguage('en-US')).toBe('english');
  });

  it('ends the phrase after a silence that follows speech, and gives up when nothing is said', () => {
    const detect = createSilenceDetector({ threshold: 0.02, silenceMs: 1000, noSpeechMs: 3000 });
    expect(detect(0.001, 0)).toBeNull();
    expect(detect(0.1, 500)).toBeNull();
    expect(detect(0.001, 1200)).toBeNull();
    expect(detect(0.001, 1500)).toBe('end');
    const silent = createSilenceDetector({ noSpeechMs: 3000 });
    expect(silent(0, 0)).toBeNull();
    expect(silent(0, 3000)).toBe('no-speech');
  });

  it('takes punctuation alone for nothing heard', () => {
    expect(isSpokenText('...')).toBe(false);
    expect(isSpokenText(' ')).toBe(false);
    expect(isSpokenText('Ouvre la fiche')).toBe(true);
    expect(isSpokenText('LS2N')).toBe(true);
  });

  it('measures the loudness of a block of samples', () => {
    expect(rmsOf(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rmsOf(new Float32Array())).toBe(0);
  });
});
