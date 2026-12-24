/**
 * @file speakable.ts
 * @description The text of an answer as the French Piper voice should say it. espeak-ng, which turns the text into
 * phonemes for Piper (POST /api/voice/phonemes), reads « ORCID » /ɔʁsid/, reads HAL and IdHAL the English way and
 * spells HAL or ROR inside a sentence (« la base HAL »). The words of the trade are rewritten as they are said, in the text sent to the
 * synthesis only: the chat keeps the answer as it was written. Acronyms that are spelled (RNSR, LS2N…) are left as
 * they are, espeak-ng spells them; Scopus is read well as it is. Each spelling below was checked with espeak-ng
 * (`espeak-ng -v fr -q --ipa`): « halle » is /al/ without liaison (« dans HAL »), « plusse » keeps the final /s/.
 */

/** A word of the trade and how it is said; the longest first, so that IdHAL_i is not read as IdHAL then « i ». */
const SPOKEN: [term: string, said: string][] = [
  // `spokenText` drops the underscores of the Markdown: IdHAL_i reaches the synthesis as IdHALi.
  ['idhal_?i', 'idé-halle i'],
  ['idhals?', 'idé-halle'],
  ['idrefs?', 'idé-ref'],
  ['orcids?', 'orkide'],
  ['openalex', 'opène-alex'],
  ['sovisu ?\\+', 'sovizu plusse'],
  ['sovisu', 'sovizu'],
  ['hal', 'halle'],
  ['ror', 'ror'],
];

/** The term is a word of its own: no letter, digit or underscore just before it, nor just after (unless it ends with
 *  a sign, as SoVisu+). Case ignored. */
const RULES = SPOKEN.map(([term, said]) => [
  new RegExp(`(?<![\\p{L}\\p{N}_])(?:${term})${term.endsWith('+') ? '' : '(?![\\p{L}\\p{N}_])'}`, 'giu'), said,
] as const);

/** The text with the words of the trade written as the French voice says them. Pure. */
export function speakable(text: string): string {
  return RULES.reduce((out, [pattern, said]) => out.replace(pattern, said), text);
}
