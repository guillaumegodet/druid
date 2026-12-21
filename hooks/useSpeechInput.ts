import { useEffect, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { hasCapability } from '../lib/auth';
import { onDeviceSpeech } from '../lib/voice/onDeviceSpeech';
import { createSpeechInput, speechLang, type SpeechInput, type SpeechInputState, type SpeechToText } from '../lib/voice/speechToText';

/** The engine for this browser: its own recognition on the device if it has one for the language, else Whisper when
 * the server serves the models; null when neither can listen. */
async function pickEngine(lang: string): Promise<SpeechToText | null> {
  const local = onDeviceSpeech();
  if (local && (await local.availability(lang).catch(() => 'unavailable')) !== 'unavailable') return local;
  const { whisperSpeech } = await import('../lib/voice/whisperSpeech');
  const whisper = whisperSpeech();
  if (whisper && (await whisper.availability(lang)) !== 'unavailable') return whisper;
  return null;
}

/**
 * Microphone of an input field (lib/voice/speechToText.ts): what is heard is added to the field, then `onDone` gets
 * the text of the field once the phrase is over (the caller sends it).
 * `available` is false when the instance has no voice input (HAS_VOICE) or the browser cannot transcribe on the
 * device: the button is then not shown.
 */
export function useSpeechInput(text: string, setText: (value: string) => void, onDone?: (text: string) => void) {
  const { i18n } = useLingui();
  const lang = speechLang(i18n.locale);
  const [state, setState] = useState<SpeechInputState>({ phase: 'idle' });
  const [input, setInput] = useState<SpeechInput | null>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const setTextRef = useRef(setText);
  setTextRef.current = setText;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!hasCapability('HAS_VOICE')) return undefined;
    let live = true;
    let created: SpeechInput | null = null;
    void pickEngine(lang).then((engine) => {
      if (!live || !engine) return;
      created = createSpeechInput({
        engine,
        lang,
        getText: () => textRef.current,
        setText: (value) => setTextRef.current(value),
        onState: setState,
        onDone: (value) => onDoneRef.current?.(value),
      });
      setInput(created);
    });
    return () => {
      live = false;
      created?.cancel();
      setInput(null);
    };
  }, [lang]);

  return {
    available: !!input,
    state,
    toggle: () => { void input?.toggle(); },
    cancel: () => input?.cancel(),
  };
}
