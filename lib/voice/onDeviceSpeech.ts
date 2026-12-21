/**
 * @file onDeviceSpeech.ts
 * @description `SpeechToText` engine on the recognition built into the browser, **on the device only** (Chrome:
 * `processLocally`, with a language pack downloaded once). The classic Web Speech API sends the voice to the servers
 * of the browser vendor: it is never used. A browser that cannot promise local processing (no `available()`, no
 * `processLocally` attribute) gets no engine here.
 */
import { speechErrorCode, type SpeechAvailability, type SpeechToText } from './speechToText';

interface LocalOptions { langs: string[]; processLocally: true }

interface RecognitionResultList {
  length: number;
  [index: number]: { isFinal: boolean; 0: { transcript: string }; length: number };
}

interface Recognition {
  lang: string;
  processLocally: boolean;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface RecognitionConstructor {
  new (): Recognition;
  prototype: object;
  available: (options: LocalOptions) => Promise<SpeechAvailability>;
  install: (options: LocalOptions) => Promise<boolean>;
}

/** The recognition of the browser if, and only if, it can run on the device. */
function localRecognition(scope: unknown = globalThis): RecognitionConstructor | null {
  const w = scope as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const found = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (typeof found !== 'function') return null;
  const ctor = found as unknown as Partial<RecognitionConstructor>;
  if (typeof ctor.available !== 'function' || typeof ctor.install !== 'function') return null;
  if (!ctor.prototype || !('processLocally' in ctor.prototype)) return null;
  return ctor as RecognitionConstructor;
}

export function onDeviceSpeech(scope?: unknown): SpeechToText | null {
  const Ctor = localRecognition(scope);
  if (!Ctor) return null;
  const options = (lang: string): LocalOptions => ({ langs: [lang], processLocally: true });
  return {
    id: 'on-device',
    availability: (lang) => Ctor.available(options(lang)),
    install: (lang) => Ctor.install(options(lang)),
    start: (lang, handlers) => {
      const rec = new Ctor();
      rec.lang = lang;
      rec.processLocally = true;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        let partial = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          if (result.isFinal) handlers.onFinal(result[0].transcript);
          else partial += result[0].transcript;
        }
        if (partial) handlers.onPartial(partial);
      };
      rec.onerror = (e) => handlers.onError(speechErrorCode(e.error));
      rec.onend = () => handlers.onEnd();
      rec.start();
      return { stop: () => rec.stop(), abort: () => rec.abort() };
    },
  };
}
