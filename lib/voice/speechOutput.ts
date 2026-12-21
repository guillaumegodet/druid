/**
 * @file speechOutput.ts
 * @description Answers of the page assistant read aloud, by the speech synthesis of the browser with a voice installed
 * on the computer only: an online voice (« Google français » in Chrome, the « Online (Natural) » voices of Edge)
 * sends the text to its vendor and is never used. Reading is off by default and always follows a gesture (a click on
 * « Read aloud », or a message sent with « Read answers aloud » on). What is read is short: the first sentences
 * of the answer without its formatting, then « the details are on screen ».
 */

/** What the synthesis needs to know of a voice (`SpeechSynthesisVoice`). */
export interface VoiceInfo {
  lang: string;
  localService: boolean;
  default?: boolean;
  name: string;
}

const norm = (lang: string) => lang.replace('_', '-').toLowerCase();

/** A voice installed on the computer for the language, the exact region first; null when there is none. */
export function pickLocalVoice<V extends VoiceInfo>(voices: readonly V[], lang: string): V | null {
  const wanted = norm(lang);
  const primary = wanted.split('-')[0];
  const local = voices.filter((v) => v.localService && norm(v.lang).split('-')[0] === primary);
  return local.find((v) => norm(v.lang) === wanted && v.default)
    ?? local.find((v) => norm(v.lang) === wanted)
    ?? local.find((v) => v.default)
    ?? local[0]
    ?? null;
}

export interface SpokenOptions {
  /** Sentences kept. */
  maxSentences?: number;
  /** Characters kept at most, cut at a word. */
  maxLength?: number;
  /** Said when the answer was cut. */
  more: string;
}

/** The answer as it is read: plain text, its first sentences, and a pointer to the screen when there is more. */
export function spokenText(markdown: string, { maxSentences = 2, maxLength = 300, more }: SpokenOptions): string {
  const lines = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .split('\n')
    .filter((line) => !/^\s*\|/.test(line));
  const listed = lines.some((line) => /^\s*([-*+]|\d+[.)])\s+/.test(line));
  const plain = lines
    .map((line) => line.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, ''))
    .join(' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_~`]+/g, '')
    .replace(/[\u2600-\u27BF\u{1F300}-\u{1FAFF}\uFE0F]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  const sentences = plain.match(/[^.!?…]+(?:[.!?…]+|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [plain];
  let text = sentences.slice(0, maxSentences).join(' ');
  let cut = sentences.length > maxSentences || listed;
  if (text.length > maxLength) {
    text = `${text.slice(0, maxLength).replace(/\s+\S*$/, '')}…`;
    cut = true;
  }
  return cut ? `${text} ${more}` : text;
}
