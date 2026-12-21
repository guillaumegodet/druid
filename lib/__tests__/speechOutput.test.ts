import { describe, expect, it } from 'vitest';
import { pickLocalVoice, spokenText } from '../voice/speechOutput';

const voice = (name: string, lang: string, localService: boolean, isDefault = false) => ({ name, lang, localService, default: isDefault });

describe('answers read aloud', () => {
  it('only takes a voice installed on the computer, of the language, the exact region first', () => {
    const voices = [
      voice('Google français', 'fr-FR', false, true),
      voice('Microsoft Claude', 'fr-CA', true),
      voice('Microsoft Hortense', 'fr-FR', true),
      voice('Microsoft Mark', 'en-US', true),
    ];
    expect(pickLocalVoice(voices, 'fr-FR')?.name).toBe('Microsoft Hortense');
    expect(pickLocalVoice(voices, 'en-US')?.name).toBe('Microsoft Mark');
    expect(pickLocalVoice([voice('Google français', 'fr-FR', false)], 'fr-FR')).toBeNull();
    expect(pickLocalVoice([voice('Amélie', 'fr_CA', true)], 'fr-FR')?.name).toBe('Amélie');
    expect(pickLocalVoice(voices, 'de-DE')).toBeNull();
  });

  it('reads the first sentences without formatting, then points to the screen', () => {
    const more = 'Le détail est à l’écran.';
    expect(spokenText('J’ai filtré la liste sur le **LS2N**.', { more })).toBe('J’ai filtré la liste sur le LS2N.');
    expect(spokenText('Trois tâches. La première est [ouverte](https://x.fr). La deuxième attend. ⚠️ Reste une.', { more }))
      .toBe('Trois tâches. La première est ouverte. Le détail est à l’écran.');
    expect(spokenText('Voici les candidats :\n- Martin\n- Durand', { more })).toBe('Voici les candidats : Martin Durand Le détail est à l’écran.');
    expect(spokenText('| a | b |\n|---|---|\n```\ncode\n```', { more })).toBe('');
    expect(spokenText(`${'mot '.repeat(100)}fin.`, { more, maxLength: 20 })).toBe('mot mot mot mot mot… Le détail est à l’écran.');
  });
});
