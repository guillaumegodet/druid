// Summary of « Mon suivi » (lib/followUpSummary.ts): alignment cases, LDAP arrivals and memberships counted per lab.
import { describe, expect, it } from 'vitest';
import { Presence, type Researcher } from '../../types';
import type { PersonAlignRow } from '../directory/alignments';
import { audienceOfFamily, countAlignment, countArrivals, countMemberships } from '../followUpSummary';

const person = (gristRowId: number, presence: Presence, affiliations: Partial<NonNullable<Researcher['affiliations']>[number]>[], uid = ''): Researcher =>
  ({ gristRowId, uid, presence, affiliations }) as unknown as Researcher;
const row = (id: string, labo: string, sources: Record<string, unknown>, group?: string): PersonAlignRow =>
  ({ id, uid: '', displayName: '', labo, group, sources }) as unknown as PersonAlignRow;

describe('summary of the follow-up', () => {
  it('gives each family its audience', () => {
    expect(audienceOfFamily('arrivals')).toBe('management');
    expect(audienceOfFamily('departures')).toBe('management');
    expect(audienceOfFamily('proposed')).toBe('identifiers');
    expect(audienceOfFamily('contact')).toBe('identifiers');
  });

  it('counts the alignment cases in people, both modes merged, current memberships only', () => {
    const people = [
      person(1, Presence.PRESENT, [{ structureName: 'LabA' }]),
      person(2, Presence.PRESENT, [{ structureName: 'LabA', endDate: '2001' }]),
      person(3, Presence.PARTI, [{ structureName: 'LabB' }]),
      person(4, Presence.PRESENT, [{ structureName: 'LabB' }]),
      person(5, Presence.PRESENT, [{ structureName: 'LabB' }]),
    ];
    const search = [
      row('G-1', 'LabA', { orcid: { status: 'strong' }, hal: { status: 'strong' } }),
      row('G-2', 'LabA', { orcid: { status: 'strong' } }), // left the lab in 2001
      row('G-3', 'LabB', { orcid: { status: 'strong' } }), // gone
      row('G-4', 'LabB', { hal: { status: 'ambiguous', ambiguous: { candidates: [{ score: 'moyen' }] } } }),
      row('G-5', 'LabB', { hal: { status: 'ambiguous', ambiguous: { candidates: [{ score: 'faible' }] } } }), // namesake
    ];
    const verify = [
      row('G-1', 'LabA', { idref: { status: 'conflict' } }),
      row('G-4', 'LabB', { orcid: { status: 'ambiguous', ambiguous: { candidates: [{ score: 'fort' }] } } }),
      row('G-9', 'LabB', { orcid: { status: 'strong' } }), // no record
    ];
    expect(Object.fromEntries(countAlignment([search, verify], people, '2026-12-11'))).toEqual({
      laba: { proposed: 1, review: 1 },
      labb: { proposed: 0, review: 1 },
    });
  });

  it('counts the LDAP arrivals without a record, in a research category, in each of their labs', () => {
    const labByCode = new Map([['C1', 'laba'], ['C2', 'labb']]);
    const counts = countArrivals([
      { uid: 'new-a', categorie: 'TITULAIRE', affectationPrincipale: 'C1', affectationCodes: ['C1', 'C2'] },
      { uid: 'new-b', categorie: 'DOCTORANT', affectationPrincipale: 'C2', affectationCodes: [] },
      { uid: 'Known-C', categorie: 'TITULAIRE', affectationPrincipale: 'C1', affectationCodes: [] },
      { uid: 'new-d', categorie: 'VACATAIRE', affectationPrincipale: 'C1', affectationCodes: [] },
      { uid: 'new-e', categorie: 'TITULAIRE', affectationPrincipale: 'X9', affectationCodes: [] },
    ], new Set(['known-c']), labByCode);
    expect(Object.fromEntries(counts)).toEqual({ laba: 1, labb: 2 });
  });

  it('counts the current memberships, those not confirmed, recent ones among them, and those to reconfirm', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    const counts = countMemberships([
      person(1, Presence.PRESENT, [
        { structureName: 'LabA', startDate: '2026-03' },
        { structureName: 'LabB', confirmation: { date: '2026-11-01' } },
      ]),
      person(2, Presence.PRESENT, [{ structureName: 'LabA', startDate: '2019', confirmation: { date: '2024-01-15' } }]),
      person(3, Presence.PRESENT, [{ structureName: 'LabA', startDate: '2018' }]),
      person(4, Presence.PARTI, [{ structureName: 'LabA' }]),
      person(5, Presence.PRESENT, [{ structureName: 'LabA', role: 'HISTORIQUE' as never }, { structureName: 'zzz' }]),
    ], now);
    expect(Object.fromEntries(counts)).toEqual({
      laba: { current: 3, notConfirmed: 2, toReconfirm: 1, recentNotConfirmed: 1 },
      labb: { current: 1, notConfirmed: 0, toReconfirm: 0, recentNotConfirmed: 0 },
    });
  });
});
