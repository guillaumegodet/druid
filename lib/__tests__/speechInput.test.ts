import { describe, expect, it, vi } from 'vitest';
import {
  createSpeechInput, speechErrorCode, speechLang,
  type SpeechAvailability, type SpeechHandlers, type SpeechInputState, type SpeechToText,
} from '../voice/speechToText';
import { onDeviceSpeech } from '../voice/onDeviceSpeech';

/** A simulated engine: the test speaks through `handlers`. */
function fakeEngine(availability: SpeechAvailability, installs = true) {
  const calls = { install: 0, stop: 0, abort: 0 };
  let handlers: SpeechHandlers | null = null;
  const engine: SpeechToText = {
    id: 'fake',
    availability: async () => availability,
    install: async (_lang, onProgress) => { calls.install++; onProgress?.(null); onProgress?.(0.5); return installs; },
    start: (_lang, h) => {
      handlers = h;
      return { stop: () => { calls.stop++; h.onEnd(); }, abort: () => { calls.abort++; h.onError('aborted'); h.onEnd(); } };
    },
  };
  return { engine, calls, speak: () => handlers! };
}

function setup(availability: SpeechAvailability, initial = '', installs = true) {
  const fake = fakeEngine(availability, installs);
  let text = initial;
  const states: SpeechInputState[] = [];
  const done: string[] = [];
  const input = createSpeechInput({
    engine: fake.engine, lang: 'fr-FR', getText: () => text, setText: (t) => { text = t; }, onState: (s) => states.push(s),
    onDone: (t) => done.push(t),
  });
  return { ...fake, input, states, done, text: () => text };
}

describe('voice input', () => {
  it('adds what is heard after the text already typed, partial phrases included', async () => {
    const t = setup('available', 'Filtre');
    await t.input.toggle();
    expect(t.states.at(-1)).toEqual({ phase: 'listening' });
    t.speak().onPartial('les tâches');
    expect(t.text()).toBe('Filtre les tâches');
    t.speak().onFinal('les tâches du LS2N');
    expect(t.text()).toBe('Filtre les tâches du LS2N');
    t.speak().onEnd();
    expect(t.states.at(-1)).toEqual({ phase: 'idle' });
    expect(t.calls.install).toBe(0);
  });

  it('downloads the language pack first, after the click', async () => {
    const t = setup('downloadable');
    await t.input.toggle();
    expect(t.calls.install).toBe(1);
    expect(t.states).toEqual([{ phase: 'preparing' }, { phase: 'preparing' }, { phase: 'preparing', progress: 0.5 }, { phase: 'listening' }]);
  });

  it('says so when the pack cannot be installed or the language is not supported', async () => {
    const failed = setup('downloadable', '', false);
    await failed.input.toggle();
    expect(failed.states.at(-1)).toEqual({ phase: 'error', error: 'install-failed' });
    const none = setup('unavailable');
    await none.input.toggle();
    expect(none.states.at(-1)).toEqual({ phase: 'error', error: 'language-not-supported' });
  });

  it('stops on a second click and on an error of the engine', async () => {
    const t = setup('available');
    await t.input.toggle();
    await t.input.toggle();
    expect(t.calls.stop).toBe(1);
    expect(t.states.at(-1)).toEqual({ phase: 'idle' });
    await t.input.toggle();
    t.speak().onError('not-allowed');
    expect(t.states.at(-1)).toEqual({ phase: 'error', error: 'not-allowed' });
  });

  it('shows the transcription of a whole recording, then its text', async () => {
    const t = setup('available', 'Ouvre');
    await t.input.toggle();
    await t.input.toggle();
    expect(t.calls.stop).toBe(1);
    const again = setup('available', 'Ouvre');
    await again.input.toggle();
    again.speak().onTranscribing?.();
    expect(again.states.at(-1)).toEqual({ phase: 'transcribing' });
    await again.input.toggle();
    expect(again.calls.stop).toBe(0);
    again.speak().onFinal('la fiche de Martin');
    again.speak().onEnd();
    expect(again.text()).toBe('Ouvre la fiche de Martin');
    expect(again.states.at(-1)).toEqual({ phase: 'idle' });
  });

  it('keeps the settled phrases and drops the partial one when cancelled', async () => {
    const t = setup('available');
    await t.input.toggle();
    t.speak().onFinal('ouvre la fiche');
    t.speak().onPartial('de Mart');
    t.input.cancel();
    expect(t.text()).toBe('ouvre la fiche');
    expect(t.calls.abort).toBe(1);
    expect(t.states.at(-1)).toEqual({ phase: 'idle' });
  });

  it('sends the whole field once the phrase is over, by itself or by a click', async () => {
    const t = setup('available', 'Filtre');
    await t.input.toggle();
    t.speak().onFinal('les tâches du LS2N');
    t.speak().onEnd();
    expect(t.done).toEqual(['Filtre les tâches du LS2N']);
    const clicked = setup('available');
    await clicked.input.toggle();
    clicked.speak().onFinal('ouvre la fiche');
    await clicked.input.toggle();
    expect(clicked.done).toEqual(['ouvre la fiche']);
  });

  it('sends nothing when nothing was heard, after an error or when cancelled', async () => {
    const silent = setup('available', 'texte tapé');
    await silent.input.toggle();
    silent.speak().onEnd();
    expect(silent.done).toEqual([]);
    const failed = setup('available');
    await failed.input.toggle();
    failed.speak().onFinal('ouvre');
    failed.speak().onError('audio-capture');
    failed.speak().onEnd();
    expect(failed.done).toEqual([]);
    const cancelled = setup('available');
    await cancelled.input.toggle();
    cancelled.speak().onFinal('ouvre la fiche');
    cancelled.input.cancel();
    expect(cancelled.done).toEqual([]);
  });

  it('maps the language and the error codes', () => {
    expect(speechLang('fr')).toBe('fr-FR');
    expect(speechLang('en')).toBe('en-US');
    expect(speechErrorCode('service-not-allowed')).toBe('not-allowed');
    expect(speechErrorCode('network')).toBe('other');
  });
});

describe('on-device engine', () => {
  it('is refused when the browser cannot promise local processing', () => {
    expect(onDeviceSpeech({})).toBeNull();
    function Classic() { /* classic Web Speech API: no available(), no processLocally */ }
    expect(onDeviceSpeech({ webkitSpeechRecognition: Classic })).toBeNull();
  });

  it('asks for local processing and passes the phrases on', async () => {
    const created: Record<string, unknown>[] = [];
    class Recognition {
      declare processLocally: boolean;
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      constructor() { created.push(this as unknown as Record<string, unknown>); }
      static available = vi.fn(async () => 'available');
      static install = vi.fn(async () => true);
      start() { /* the test plays the events */ }
      stop() { this.onend?.(); }
      abort() { this.onend?.(); }
    }
    Object.defineProperty(Recognition.prototype, 'processLocally', { value: false, writable: true });
    const engine = onDeviceSpeech({ SpeechRecognition: Recognition })!;
    expect(await engine.availability('fr-FR')).toBe('available');
    expect(Recognition.available).toHaveBeenCalledWith({ langs: ['fr-FR'], processLocally: true });
    const onFinal = vi.fn();
    const onPartial = vi.fn();
    engine.start('fr-FR', { onFinal, onPartial, onError: vi.fn(), onEnd: vi.fn() });
    const rec = created[0] as unknown as Recognition & { lang: string; onresult: (e: unknown) => void };
    expect(rec.processLocally).toBe(true);
    expect(rec.lang).toBe('fr-FR');
    const result = (transcript: string, isFinal: boolean) => Object.assign([{ transcript }], { isFinal });
    rec.onresult({ resultIndex: 0, results: [result('bonjour', true), result(' le LS', false)] });
    expect(onFinal).toHaveBeenCalledWith('bonjour');
    expect(onPartial).toHaveBeenCalledWith(' le LS');
  });
});
