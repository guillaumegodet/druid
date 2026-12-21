import React from 'react';
import { LoaderCircle, Mic, MicOff } from 'lucide-react';
import { useLingui } from '@lingui/react/macro';
import type { SpeechErrorCode, SpeechInputState } from '../../lib/voice/speechToText';
import { Tooltip } from '../ui/tooltip';

interface MicButtonProps {
  state: SpeechInputState;
  onToggle: () => void;
  disabled?: boolean;
}

/** Microphone button of the assistant input: click to speak, click again to stop (or Alt+M in the field). */
export const MicButton: React.FC<MicButtonProps> = ({ state, onToggle, disabled }) => {
  const { t } = useLingui();
  const listening = state.phase === 'listening';
  const preparing = state.phase === 'preparing';
  const busy = preparing || state.phase === 'transcribing';
  const label = listening ? t`Stop listening` : preparing ? t`Preparing voice recognition…`
    : busy ? t`Transcribing…` : t`Speak (Alt+M)`;
  return (
    <Tooltip label={label}><button
      type="button"
      onClick={onToggle}
      disabled={disabled || busy}
      aria-label={label}
      aria-pressed={listening}
      className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
        listening
          ? 'bg-destructive text-white animate-pulse'
          : 'bg-white dark:bg-white/10 border border-ink/10 dark:border-white/15 text-foreground hover:bg-accent/40'
      }`}
    >
      {busy ? <LoaderCircle size={16} className="animate-spin" /> : listening ? <MicOff size={16} /> : <Mic size={16} />}
    </button></Tooltip>
  );
};

/** Line under the field: what the microphone is doing, read out by screen readers. */
export const MicStatus: React.FC<{ state: SpeechInputState }> = ({ state }) => {
  const { t } = useLingui();
  const errors: Record<SpeechErrorCode, string> = {
    'not-allowed': t`The microphone is blocked: allow it for this site in the browser.`,
    'no-speech': t`Nothing heard: click the microphone and speak.`,
    'audio-capture': t`No microphone found on this computer.`,
    'language-not-supported': t`This browser cannot transcribe this language on the computer.`,
    'install-failed': t`The voice recognition could not be downloaded.`,
    aborted: '',
    other: t`The voice recognition stopped: try again.`,
  };
  const percent = state.progress === undefined ? null : Math.round(state.progress * 100);
  const text = state.phase === 'listening'
    ? t`Listening… the text appears in the field, which you can correct before sending. Nothing leaves this computer.`
    : state.phase === 'preparing'
      ? (percent === null
        ? t`Preparing voice recognition on this computer (a download the first time)…`
        : t`Downloading voice recognition: ${percent} %`)
      : state.phase === 'transcribing'
        ? t`Transcribing on this computer…`
        : state.phase === 'error' && state.error ? errors[state.error] : '';
  return (
    <p aria-live="polite" className={`mt-1.5 text-xs ${state.phase === 'error' ? 'text-destructive' : 'text-muted-foreground'} ${text ? '' : 'sr-only'}`}>
      {text}
    </p>
  );
};
