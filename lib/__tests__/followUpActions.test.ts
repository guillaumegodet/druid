import { describe, it, expect } from 'vitest';
import { StructureLevel, type Researcher, type Structure } from '../../types';
import {
  arrivalDraftOf, arrivalGapsOf, completionOf, defenceDateOf, entryOf, isAnswered, proposedTotal, membershipOf, membershipTypeOfCategory, membershipsToEnd,
  taskActionOf, teamsOfLab, typedDate, type ArrivalDraft,
} from '../followUpActions';

const person = (affiliations: Partial<Researcher['affiliations'][number]>[], gristRowId = 10): Researcher =>
  ({ gristRowId, affiliations: affiliations.map((a) => ({ structureName: '', team: '', startDate: '', isPrimary: false, ...a })) }) as unknown as Researcher;

describe('« Mon suivi » — value asked by each task (lib/followUpActions.ts)', () => {
  it('a departure, a new doctor and an ended record still active ask for their value; the rest uses the workflow', () => {
    expect(['parcours_depart_confirme', 'rh_retraite', 'annuaire_depart_a_dater', 'annuaire_doctorant_docteur', 'parcours_statut_incoherent', 'orcid_deux_ids', 'idref_creer']
      .map(taskActionOf)).toEqual(['departure', 'departure', 'departure', 'doctor', 'still_here', null, null]);
    expect(taskActionOf('annuaire_arrivee_a_completer')).toBe('arrival');
  });

  it('dates: the year or the month is enough, a French date is read, anything else is empty', () => {
    expect([typedDate('2026'), typedDate('2026-3'), typedDate('31/12/2026'), typedDate('demain'), typedDate('')]).toEqual(['2026', '2026-03', '2026-12-31', '', '']);
    expect(defenceDateOf('Thèse soutenue le 12/03/2025 (Nantes Université), NNT 2025NANU1234')).toBe('2025-03-12');
    expect(defenceDateOf('Sans date')).toBe('');
  });

  it('a departure ends the open memberships of the task\'s lab only', () => {
    const r = person([
      { structureName: 'GeM', gristRowId: 11 },
      { structureName: 'GeM', gristRowId: 12, endDate: '2020' },
      { structureName: 'LS2N', gristRowId: 13 },
    ]);
    expect(membershipsToEnd(r, ' gem ')).toEqual([11]);
    expect(membershipsToEnd(r, '')).toEqual([11, 13]);
    expect(membershipsToEnd(r, 'CRINI')).toEqual([]);
    // A record read without its row ids: the first membership is the record's row.
    expect(membershipsToEnd(person([{ structureName: 'GeM' }], 42), 'GeM')).toEqual([42]);
  });

  const structure = (acronym: string, level: StructureLevel, parentStructure = '') => ({ acronym, officialName: acronym, level, parentStructure }) as unknown as Structure;
  const structures = [
    structure('GeM', StructureLevel.ENTITE), structure('MO2P', StructureLevel.EQUIPE, 'GeM'), structure('E2', StructureLevel.EQUIPE, 'gem'),
    structure('ID2M', StructureLevel.EQUIPE, 'IMN'),
  ];

  it('the teams of a lab are its « équipe » structures, sorted; a lab without teams has none', () => {
    expect(teamsOfLab(structures, ' GEM ')).toEqual(['E2', 'MO2P']);
    expect(teamsOfLab(structures, 'LS2N')).toEqual([]);
    expect(teamsOfLab(structures, '')).toEqual([]);
  });

  it('a new arrival misses its type, a precise enough date and, in a lab with teams, its team', () => {
    expect(arrivalGapsOf({ membershipType: undefined, startDate: '2024', team: '' }, true)).toEqual(['membership_type', 'arrival_date', 'team']);
    expect(arrivalGapsOf({ membershipType: 'stat_mmb', startDate: '2018', team: '' }, false)).toEqual([]);
    expect(arrivalGapsOf({ membershipType: 'stat_mmb', startDate: '2024-09', team: 'E2' }, true)).toEqual([]);
  });

  it('the form starts from the membership, otherwise from Druid\'s proposals', () => {
    const r = { ...person([{ structureName: 'GeM', gristRowId: 21, startDate: '2025' }, { structureName: 'LS2N', gristRowId: 22 }]),
      employment: { employer: '', contractType: 'Titulaire', grade: '', startDate: '2025-09-01', endDate: '' } } as Researcher;
    const a = membershipOf(r, 21)!;
    expect(a.structureName).toBe('GeM');
    expect(membershipOf(r, 99)).toBeUndefined();
    expect(arrivalDraftOf(r, a, '2026-12-12')).toEqual({ membershipType: 'stat_mmb', arrivalDate: '2025-09-01', team: '', unknown: [] });
    expect(membershipTypeOfCategory('Doctorant')).toBe('stat_mmb');
    expect(membershipTypeOfCategory('Invité')).toBe('');
  });

  it('nothing is sent until every field is answered; « unknown » replaces a value', () => {
    const fields = ['membership_type', 'arrival_date', 'team'] as const;
    const teams = ['E2', 'MO2P'];
    const draft: ArrivalDraft = { membershipType: 'assoc_mmb', arrivalDate: '2024', team: '', unknown: [] };
    expect(isAnswered(draft, 'arrival_date', teams)).toBe(false);
    expect(completionOf(draft, [...fields], teams)).toBeNull();
    expect(completionOf({ ...draft, arrivalDate: 'septembre', team: 'E2' }, [...fields], teams)).toBeNull(); // not a date
    expect(completionOf({ ...draft, arrivalDate: '09/2024', team: 'E2' }, [...fields], teams)?.arrivalDate).toBe('2024-09');
    expect(completionOf({ ...draft, arrivalDate: '2024-09', team: 'E2' }, [...fields], teams))
      .toEqual({ membershipType: 'assoc_mmb', arrivalDate: '2024-09', team: 'E2' });
    expect(completionOf({ ...draft, team: 'Autre', unknown: ['arrival_date', 'team'] }, [...fields], teams))
      .toEqual({ membershipType: 'assoc_mmb', unknown: ['arrival_date', 'team'] });
    // A field not asked is not sent.
    expect(completionOf(draft, ['membership_type'], teams)).toEqual({ membershipType: 'assoc_mmb' });
  });

  it('the table entry: a blank row is skipped, a wrong value refused, « unknown » sent alone', () => {
    const teams = ['E2'];
    expect(entryOf('team', undefined, teams)).toBeNull();
    expect(entryOf('team', { value: ' ', unknown: false }, teams)).toBeNull();
    expect(entryOf('team', { value: 'E2', unknown: false }, teams)).toEqual({ team: 'E2' });
    expect(entryOf('team', { value: 'MO2P', unknown: false }, teams)).toBe('invalid');
    expect(entryOf('team', { value: 'MO2P', unknown: true }, teams)).toEqual({ unknown: ['team'] });
    expect(entryOf('membership_type', { value: 'visit_mmb', unknown: false }, teams)).toEqual({ membershipType: 'visit_mmb' });
    expect(entryOf('membership_type', { value: 'chief', unknown: false }, teams)).toBe('invalid');
    expect(entryOf('arrival_date', { value: '2015', unknown: false }, teams)).toEqual({ arrivalDate: '2015' });
    expect(entryOf('arrival_date', { value: '2024', unknown: false }, teams)).toBe('invalid');
    expect(entryOf('arrival_date', { value: '09/2024', unknown: false }, teams)).toEqual({ arrivalDate: '2024-09' });
  });

  it('counts every proposal, the arrival dates (grouped without a value) included', () => {
    expect(proposedTotal([{ count: 3 }, { count: 4 }])).toBe(7);
    expect(proposedTotal(undefined)).toBe(0);
  });
});
