import { describe, expect, it } from 'vitest';
import { speakable } from '../voice/speakable';

describe('speakable', () => {
  it('rewrites each word of the trade as the French voice says it', () => {
    expect(speakable('IdHAL_i')).toBe('idé-halle i');
    expect(speakable('IdHALi')).toBe('idé-halle i');
    expect(speakable('IdHAL')).toBe('idé-halle');
    expect(speakable('IdRef')).toBe('idé-ref');
    expect(speakable('ORCID')).toBe('orkide');
    expect(speakable('HAL')).toBe('halle');
    expect(speakable('OpenAlex')).toBe('opène-alex');
    expect(speakable('SoVisu+')).toBe('sovizu plusse');
    expect(speakable('SoVisu')).toBe('sovizu');
    expect(speakable('Scopus')).toBe('Scopus');
    expect(speakable('ROR')).toBe('ror');
  });

  it('reads ROR and HAL as words inside a sentence, never spelled', () => {
    expect(speakable('le ROR du labo et la base HAL')).toBe('le ror du labo et la base halle');
  });

  it('ignores the case and reads the plurals', () => {
    expect(speakable('les orcid et les ORCIDs')).toBe('les orkide et les orkide');
    expect(speakable('deux IdRefs, trois idhals')).toBe('deux idé-ref, trois idé-halle');
  });

  it('reads a term next to a punctuation sign', () => {
    expect(speakable('L’ORCID, l’IdRef et l’IdHAL_i (HAL).')).toBe('L’orkide, l’idé-ref et l’idé-halle i (halle).');
    expect(speakable('« OpenAlex » : HAL-SHS ; ROR ?')).toBe('« opène-alex » : halle-SHS ; ror ?');
    expect(speakable('dans SoVisu+.')).toBe('dans sovizu plusse.');
  });

  it('leaves alone the words that contain a term and the spelled acronyms', () => {
    const text = 'Halte, l’halogène de Rorschach et ORCIDE ; LS2N et RNSR ; IdHALix, scopuses.';
    expect(speakable(text)).toBe(text);
  });

  it('keeps the rest of the sentence', () => {
    expect(speakable('J’ai ajouté l’ORCID de Jeanne Martin (LS2N).')).toBe('J’ai ajouté l’orkide de Jeanne Martin (LS2N).');
  });
});
