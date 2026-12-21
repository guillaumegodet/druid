/**
 * @file speechToText.ts
 * @description Voice input of the page assistant. The engine is hidden behind `SpeechToText`, so it can change: the
 * recognition built into the browser on the device (lib/voice/onDeviceSpeech.ts) and Whisper in a worker
 * (lib/voice/whisperSpeech.ts) for the other browsers.
 * Whatever the engine, the speech stays on the device: an engine that would send it to a service (the classic Web
 * Speech API of Chrome or Edge) is never used. The transcript lands in the input field and, once the phrase is over,
 * is sent like a typed message (`onDone`); nothing is recorded. A write still waits for a click on « Apply ».
 *
 * `createSpeechInput` is the controller of the microphone button, free of React and of the browser so it is tested
 * with a simulated engine (lib/__tests__/speechInput.test.ts).
 */

/** What the engine can do for a language: as `SpeechRecognition.available()` answers. */
export type SpeechAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

/** Why listening stopped, in the terms of `SpeechRecognitionErrorEvent.error`, unknown ones as `other`. */
export type SpeechErrorCode =
  | 'not-allowed' | 'no-speech' | 'audio-capture' | 'language-not-supported' | 'install-failed' | 'aborted' | 'other';

export interface SpeechHandlers {
  /** Text heard so far in the current phrase, not final yet. */
  onPartial: (text: string) => void;
  /** A phrase heard and settled. */
  onFinal: (text: string) => void;
  onError: (code: SpeechErrorCode) => void;
  /** The recording is over and being transcribed (engines that transcribe a whole recording). */
  onTranscribing?: () => void;
  /** Listening is over (end of speech, stop, error). */
  onEnd: () => void;
}

export interface SpeechSession {
  /** Stops listening and keeps what was heard. */
  stop: () => void;
  /** Stops listening and drops the phrase in progress. */
  abort: () => void;
}

export interface SpeechToText {
  readonly id: string;
  availability: (lang: string) => Promise<SpeechAvailability>;
  /** Gets the engine ready for the language (language pack, model): a download, after a gesture of the person.
   * `onProgress` gets the share downloaded (0 to 1), or null while it is unknown. */
  install: (lang: string, onProgress?: (ratio: number | null) => void) => Promise<boolean>;
  start: (lang: string, handlers: SpeechHandlers) => SpeechSession;
}

/** Language of the recognition from the language of the interface. */
export const speechLang = (locale: string): string => (locale.startsWith('en') ? 'en-US' : 'fr-FR');

export type SpeechPhase = 'idle' | 'preparing' | 'listening' | 'transcribing' | 'error';
export interface SpeechInputState {
  phase: SpeechPhase;
  error?: SpeechErrorCode;
  /** Share of the download while preparing, when known. */
  progress?: number;
}

const ERROR_CODES: SpeechErrorCode[] = ['not-allowed', 'no-speech', 'audio-capture', 'language-not-supported', 'install-failed', 'aborted'];
/** An error of the engine as a known code; `service-not-allowed` is how Chrome refuses the microphone too. */
export const speechErrorCode = (raw: string): SpeechErrorCode =>
  (raw === 'service-not-allowed' ? 'not-allowed' : (ERROR_CODES as string[]).includes(raw) ? raw as SpeechErrorCode : 'other');

const joinText = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(' ');

export interface SpeechInputOptions {
  engine: SpeechToText;
  lang: string;
  /** Text of the field when listening starts: what is heard is added after it. */
  getText: () => string;
  setText: (text: string) => void;
  onState: (state: SpeechInputState) => void;
  /** Listening is over by itself or by a click and something was heard: the whole text of the field, to send.
   * Not called after a cancel or an error. */
  onDone?: (text: string) => void;
}

export interface SpeechInput {
  /** Asks the engine whether it can listen in the language; the button only shows when it can (or can after a download). */
  probe: () => Promise<SpeechAvailability>;
  /** Click on the button: starts listening, or stops it. */
  toggle: () => Promise<void>;
  /** Stops at once (message sent, panel closed), keeping the settled phrases. */
  cancel: () => void;
}

export function createSpeechInput({ engine, lang, getText, setText, onState, onDone }: SpeechInputOptions): SpeechInput {
  let availability: SpeechAvailability | null = null;
  let state: SpeechInputState = { phase: 'idle' };
  let session: SpeechSession | null = null;
  let base = '';
  let heard = '';

  const set = (next: SpeechInputState) => { state = next; onState(next); };

  const probe = async () => {
    try {
      availability = await engine.availability(lang);
    } catch {
      availability = 'unavailable';
    }
    return availability;
  };

  const listen = () => {
    base = getText();
    heard = '';
    set({ phase: 'listening' });
    const handlers: SpeechHandlers = {
      onPartial: (text) => { if (session) setText(joinText(base, heard, text)); },
      onFinal: (text) => {
        if (!session) return;
        heard = joinText(heard, text);
        setText(joinText(base, heard));
      },
      onError: (code) => {
        if (code === 'aborted') return;
        session = null;
        set({ phase: 'error', error: code });
      },
      onTranscribing: () => { if (session) set({ phase: 'transcribing' }); },
      onEnd: () => {
        const ended = state.phase === 'listening' || state.phase === 'transcribing';
        const done = ended && session !== null && heard !== '';
        session = null;
        if (ended) set({ phase: 'idle' });
        if (done) onDone?.(joinText(base, heard));
      },
    };
    try {
      session = engine.start(lang, handlers);
    } catch {
      session = null;
      set({ phase: 'error', error: 'other' });
    }
  };

  const toggle = async () => {
    if (state.phase === 'preparing' || state.phase === 'transcribing') return;
    if (state.phase === 'listening') {
      session?.stop();
      return;
    }
    if (availability === null) await probe();
    if (availability === 'unavailable') {
      set({ phase: 'error', error: 'language-not-supported' });
      return;
    }
    if (availability !== 'available') {
      set({ phase: 'preparing' });
      let ok = false;
      try {
        ok = await engine.install(lang, (ratio) => {
          if (state.phase === 'preparing') set(ratio === null ? { phase: 'preparing' } : { phase: 'preparing', progress: ratio });
        });
      } catch {
        ok = false;
      }
      if (!ok) {
        set({ phase: 'error', error: 'install-failed' });
        return;
      }
      availability = 'available';
    }
    listen();
  };

  const cancel = () => {
    const current = session;
    session = null;
    if (state.phase === 'listening') setText(joinText(base, heard));
    if (state.phase === 'listening' || state.phase === 'transcribing' || state.phase === 'error') set({ phase: 'idle' });
    current?.abort();
  };

  return { probe, toggle, cancel };
}
