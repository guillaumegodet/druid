import { useEffect, useMemo, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { hasCapability } from '../lib/auth';
import { onDeviceSpeech } from '../lib/voice/onDeviceSpeech';
import { createSpeechInput, speechLang, type SpeechInputState } from '../lib/voice/speechToText';

/**
 * Microphone of an input field (lib/voice/speechToText.ts): what is heard is added to the field, which stays editable.
 * `available` is false when the instance has no voice input (HAS_VOICE) or the browser cannot transcribe on the
 * device: the button is then not shown.
 */
export function useSpeechInput(text: string, setText: (value: string) => void) {
  const { i18n } = useLingui();
  const lang = speechLang(i18n.locale);
  const [state, setState] = useState<SpeechInputState>({ phase: 'idle' });
  const [available, setAvailable] = useState(false);
  const textRef = useRef(text);
  textRef.current = text;
  const setTextRef = useRef(setText);
  setTextRef.current = setText;

  const input = useMemo(() => {
    const engine = hasCapability('HAS_VOICE') ? onDeviceSpeech() : null;
    if (!engine) return null;
    return createSpeechInput({
      engine,
      lang,
      getText: () => textRef.current,
      setText: (value) => setTextRef.current(value),
      onState: setState,
    });
  }, [lang]);

  useEffect(() => {
    if (!input) {
      setAvailable(false);
      return undefined;
    }
    let live = true;
    input.probe().then((a) => { if (live) setAvailable(a !== 'unavailable'); });
    return () => { live = false; input.cancel(); };
  }, [input]);

  return {
    available: !!input && available,
    state,
    toggle: () => { void input?.toggle(); },
    cancel: () => input?.cancel(),
  };
}
