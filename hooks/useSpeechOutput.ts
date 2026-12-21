import { useCallback, useEffect, useRef, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { hasCapability } from '../lib/auth';
import { speechLang } from '../lib/voice/speechToText';
import { pickLocalVoice } from '../lib/voice/speechOutput';
import type { PiperSpeech } from '../lib/voice/piperSpeech';

const AUTO_READ_KEY = 'druid-voice-read-answers';

/** Download of the Piper voice under way: its ratio, or null when its size is unknown. */
export type VoicePreparing = { ratio: number | null } | null;

/**
 * Speech of the assistant answers (lib/voice/speechOutput.ts). The Piper voice served by Druid comes first when there
 * is one for the language of the interface (lib/voice/piperSpeech.ts); otherwise, or when it fails, a voice installed
 * on the computer, never an online one. `available` is false without HAS_VOICE or without any such voice. « Read
 * answers aloud » is off by default and remembered on this computer.
 */
export function useSpeechOutput() {
  const { i18n } = useLingui();
  const lang = speechLang(i18n.locale);
  const enabled = hasCapability('HAS_VOICE') && typeof window !== 'undefined';
  const synth = enabled && 'speechSynthesis' in window ? window.speechSynthesis : null;
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [piper, setPiper] = useState<PiperSpeech | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [preparing, setPreparing] = useState<VoicePreparing>(null);
  const keyRef = useRef<string | null>(null);
  const [autoRead, setAutoReadState] = useState(() => {
    try { return localStorage.getItem(AUTO_READ_KEY) === 'on'; } catch { return false; }
  });

  useEffect(() => {
    if (!synth) return undefined;
    const update = () => setVoice(pickLocalVoice(synth.getVoices(), lang));
    update();
    synth.addEventListener('voiceschanged', update);
    return () => {
      synth.removeEventListener('voiceschanged', update);
      synth.cancel();
    };
  }, [synth, lang]);

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let engine: PiperSpeech | null = null;
    // The engine is only loaded where the voice is on: its worker and onnxruntime stay out of the other pages.
    void import('../lib/voice/piperSpeech').then(async ({ piperSpeech }) => {
      engine = piperSpeech();
      if (engine && await engine.supports(lang) && alive) setPiper(engine);
    });
    return () => {
      alive = false;
      engine?.stop();
      setPiper(null);
    };
  }, [enabled, lang]);

  const finish = useCallback((key: string) => {
    // A reading replaced by another also ends: only the one under way clears the state.
    if (keyRef.current !== key) return;
    keyRef.current = null;
    setSpeakingKey(null);
    setPreparing(null);
  }, []);

  const speakLocal = useCallback((key: string, text: string) => {
    if (!synth || !voice) { finish(key); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => finish(key);
    utterance.onerror = () => finish(key);
    synth.speak(utterance);
  }, [synth, voice, finish]);

  const stop = useCallback(() => {
    synth?.cancel();
    piper?.stop();
    keyRef.current = null;
    setSpeakingKey(null);
    setPreparing(null);
  }, [synth, piper]);

  const speak = useCallback((key: string, text: string) => {
    if (!text || (!piper && !voice)) return;
    synth?.cancel();
    piper?.stop();
    keyRef.current = key;
    setSpeakingKey(key);
    setPreparing(null);
    if (!piper) { speakLocal(key, text); return; }
    piper.speak(text, lang, {
      onProgress: (ratio) => { if (keyRef.current === key) setPreparing({ ratio }); },
      onStart: () => { if (keyRef.current === key) setPreparing(null); },
      onEnd: () => finish(key),
      onError: () => {
        if (keyRef.current !== key) return;
        setPreparing(null);
        speakLocal(key, text);
      },
    });
  }, [piper, voice, synth, lang, speakLocal, finish]);

  const setAutoRead = (on: boolean) => {
    setAutoReadState(on);
    try { localStorage.setItem(AUTO_READ_KEY, on ? 'on' : 'off'); } catch { /* private mode: for this page only */ }
    if (!on) stop();
  };

  return { available: !!piper || !!voice, speakingKey, preparing, speak, stop, autoRead, setAutoRead };
}
