import { useCallback, useEffect, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { hasCapability } from '../lib/auth';
import { speechLang } from '../lib/voice/speechToText';
import { pickLocalVoice } from '../lib/voice/speechOutput';

const AUTO_READ_KEY = 'druid-voice-read-answers';

/**
 * Speech synthesis of the assistant answers (lib/voice/speechOutput.ts), with a voice installed on the computer only.
 * `available` is false without HAS_VOICE or without such a voice for the language of the interface. « Read answers
 * aloud » is off by default and remembered on this computer.
 */
export function useSpeechOutput() {
  const { i18n } = useLingui();
  const lang = speechLang(i18n.locale);
  const enabled = hasCapability('HAS_VOICE') && typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [autoRead, setAutoReadState] = useState(() => {
    try { return localStorage.getItem(AUTO_READ_KEY) === 'on'; } catch { return false; }
  });

  useEffect(() => {
    if (!enabled) return undefined;
    const synth = window.speechSynthesis;
    const update = () => setVoice(pickLocalVoice(synth.getVoices(), lang));
    update();
    synth.addEventListener('voiceschanged', update);
    return () => {
      synth.removeEventListener('voiceschanged', update);
      synth.cancel();
    };
  }, [enabled, lang]);

  const stop = useCallback(() => {
    if (!enabled) return;
    window.speechSynthesis.cancel();
    setSpeakingKey(null);
  }, [enabled]);

  const speak = useCallback((key: string, text: string) => {
    if (!voice || !text) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    // A cancelled utterance also ends: only the one being read clears the state.
    const done = () => setSpeakingKey((current) => (current === key ? null : current));
    utterance.onend = done;
    utterance.onerror = done;
    setSpeakingKey(key);
    synth.speak(utterance);
  }, [voice]);

  const setAutoRead = (on: boolean) => {
    setAutoReadState(on);
    try { localStorage.setItem(AUTO_READ_KEY, on ? 'on' : 'off'); } catch { /* private mode: for this page only */ }
    if (!on) stop();
  };

  return { available: !!voice, speakingKey, speak, stop, autoRead, setAutoRead };
}
