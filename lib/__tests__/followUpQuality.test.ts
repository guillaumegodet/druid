// Quality indicators of « Mon suivi » (lib/followUpQuality.ts): thresholds, « unknown » answers and proposals by group.
import { describe, expect, it } from 'vitest';
import { Presence, type Researcher } from '../../types';
import {
  computeQuality, isArrivalDateSufficient, missingMemberships, proposedArrivalDate, proposedMembershipType, unconfirmedMemberships, type UnknownAnswers,
} from '../followUpQuality';

type Membership = Partial<NonNullable<Researcher['affiliations']>[number]>;
let next = 0;
const person = (employment: Partial<Researcher['employment']>, affiliations: Membership[], extra: Partial<Researcher> = {}): Researcher =>
  ({
    id: `p${++next}`, displayName: `Person ${next}`, presence: Presence.PRESENT, employment: { employer: '', ...employment },
    affiliations: affiliations.map((a) => ({ structureName: 'LabA', team: '', gristRowId: ++next * 10, ...a })), identifiers: {}, ...extra,
  }) as unknown as Researcher;
const TODAY = '2026-12-11';
// A person with one membership: its id is the record's (lib/directory/people.ts).
const single = (employment: Partial<Researcher['employment']>, rowId: number, a: Membership = {}): Researcher => {
  const r = person(employment, [{ ...a, gristRowId: undefined }]);
  return { ...r, gristRowId: rowId } as Researcher;
};

describe('quality of the follow-up', () => {
  it('asks for the month of an arrival since 2020, the year being enough before', () => {
    expect(isArrivalDateSufficient('2019')).toBe(true);
    expect(isArrivalDateSufficient('2021')).toBe(false);
    expect(isArrivalDateSufficient('2021-09')).toBe(true);
    expect(isArrivalDateSufficient('2021-09-01')).toBe(true);
    expect(isArrivalDateSufficient('')).toBe(false);
    expect(isArrivalDateSufficient('sept. 2021')).toBe(false);
  });

  it('proposes the membership type from the employment type (D14), never for an emeritus', () => {
    const type = (contractType: string, grade = '') => proposedMembershipType(person({ contractType, grade }, [{}]), {} as any);
    expect(type('TITULAIRE')).toEqual({ group: 'tenured', value: 'stat_mmb' });
    expect(type('CNRS-INSERM')).toEqual({ group: 'tenured', value: 'stat_mmb' });
    expect(type('Doctorant')).toEqual({ group: 'phd_student', value: 'stat_mmb' });
    expect(type('PERSONNEL STRUCTURE PARTENAIRE')).toEqual({ group: 'partner', value: 'assoc_mmb' });
    expect(type('VACATAIRE')).toEqual({ group: 'partner', value: 'assoc_mmb' });
    expect(type('TITULAIRE', 'PREM')).toBeNull();
    expect(type('PROFESSEUR EMERITE')).toBeNull();
    expect(type('CDD UNIVERSITE')).toBeNull();
    expect(type('CHERCHEUR INVITE')).toBeNull();
    expect(type('')).toBeNull();
    // A membership already typed: nothing to propose.
    expect(proposedMembershipType(person({ contractType: 'TITULAIRE' }, [{}]), { membershipType: 'assoc_mmb' } as any)).toBeNull();
  });

  it('proposes the employment start as arrival date when precise enough, past, and in the year already known', () => {
    const arrival = (startDate: string | undefined, employmentStart: string) =>
      proposedArrivalDate(person({ startDate: employmentStart }, [{}]), { startDate } as any, TODAY);
    expect(arrival(undefined, '2022-03-01')).toEqual({ group: 'employment_start', value: '2022-03-01' });
    expect(arrival('2022', '2022-03-01')).toEqual({ group: 'employment_start', value: '2022-03-01' });
    expect(arrival('2023', '2022-03-01')).toBeNull(); // another year: not the same arrival
    expect(arrival(undefined, '2022')).toBeNull(); // too vague itself
    expect(arrival(undefined, '2027-01-01')).toBeNull(); // future
    expect(arrival('2022-03', '2022-03-01')).toBeNull(); // already precise enough
  });

  it('counts each indicator per lab, the « unknown » answers apart, and groups the proposals', () => {
    const people = [
      person({ contractType: 'TITULAIRE', employer: 'Univ', startDate: '2021-09-01' }, [{ gristRowId: 1, startDate: '2021' }],
        { identifiers: { orcid: '0000-0001' } } as any),
      person({ contractType: 'TITULAIRE', employer: 'Univ' }, [{ gristRowId: 2, startDate: '2010', team: 'T1' }]),
      person({ contractType: 'DOCTORANT' }, [{ gristRowId: 3, membershipType: 'stat_mmb', startDate: '2024-10' }]),
      single({ contractType: 'CDD UNIVERSITE', noResearchDuty: true }, 4),
      // Gone, another lab, a historical row: not counted.
      person({ contractType: 'TITULAIRE' }, [{ gristRowId: 5 }], { presence: Presence.PARTI }),
      person({ contractType: 'TITULAIRE' }, [{ gristRowId: 6, structureName: 'LabB' }]),
      person({ contractType: 'TITULAIRE' }, [{ gristRowId: 7, role: 'HISTORIQUE' }]),
    ];
    const unknown: UnknownAnswers = new Map([[4, new Set(['arrival_date', 'team'] as const)]]);
    const [labA, labC] = computeQuality(people, unknown, ['LabA', 'LabC'], TODAY);
    expect(labA.members).toBe(4);
    expect(labA.indicators.membership_type).toMatchObject({ total: 4, filled: 1, unknown: 0, threshold: 0.95, belowThreshold: true });
    expect(labA.indicators.membership_type!.proposals!.map(({ group, value, count, items }) => ({ group, value, count, ids: items.map((i) => i.membershipId) })))
      .toEqual([{ group: 'tenured', value: 'stat_mmb', count: 2, ids: [1, 2] }]);
    expect(labA.indicators.arrival_date).toMatchObject({ total: 4, filled: 2, unknown: 1 });
    expect(labA.indicators.arrival_date!.proposals).toEqual([
      { group: 'employment_start', value: null, count: 1, items: [{ membershipId: 1, personId: people[0].id, name: people[0].displayName, value: '2021-09-01' }] },
    ]);
    expect(labA.indicators.team).toMatchObject({ total: 4, filled: 1, unknown: 1 });
    expect(labA.indicators.employer).toMatchObject({ total: 4, filled: 2 });
    // Identifiers: people with a research duty only, no threshold.
    expect(labA.indicators.orcid).toMatchObject({ total: 3, filled: 1, threshold: null, belowThreshold: false });
    // A lab without members or without teams.
    expect(labC).toMatchObject({ lab: 'LabC', members: 0 });
    expect(labC.indicators.team).toBeUndefined();
    expect(labC.indicators.membership_type!.belowThreshold).toBe(false);
  });

  it('meets the threshold once every member is filled in or answered « unknown »', () => {
    const people = Array.from({ length: 19 }, () => person({}, [{ membershipType: 'stat_mmb' }]));
    const left = person({}, [{}]);
    const id = Number(left.affiliations[0].gristRowId);
    expect(computeQuality([...people, left], new Map(), ['LabA'], TODAY)[0].indicators.membership_type!.belowThreshold).toBe(false); // 19/20 = 95 %
    const more = [...people, left, person({}, [{}])];
    expect(computeQuality(more, new Map(), ['LabA'], TODAY)[0].indicators.membership_type!.belowThreshold).toBe(true);
    expect(computeQuality(more, new Map([[id, new Set(['membership_type'] as const)]]), ['LabA'], TODAY)[0].indicators.membership_type!.belowThreshold).toBe(false);
  });

  it('lists the memberships missing a field, latest arrivals first, without the « unknown » answers nor the past', () => {
    const old = single({ contractType: 'TITULAIRE' }, 501, { startDate: '2015' });
    const recent = single({ contractType: 'DOCTORANT', startDate: '2025-10-01' }, 502, { startDate: '2025' });
    const undated = single({}, 503, { team: 'T1' });
    const answered = single({}, 504);
    const gone = single({}, 505, { endDate: '2024-06' });
    const other = single({}, 506, { structureName: 'LabB' });
    const people = [old, recent, undated, answered, gone, other];
    const unknown: UnknownAnswers = new Map([[504, new Set(['membership_type', 'team'] as const)]]);
    const type = missingMemberships(people, unknown, 'laba', 'membership_type', TODAY);
    expect(type.map((x) => [x.membershipId, x.startDate, x.proposal])).toEqual([[502, '2025', 'stat_mmb'], [501, '2015', 'stat_mmb'], [503, '', null]]);
    expect(type[0]).toMatchObject({ personId: recent.id, name: recent.displayName, employmentType: 'DOCTORANT', team: '' });
    // The date: the year is enough before 2020 (501), the employment start is proposed (502).
    expect(missingMemberships(people, unknown, 'LabA', 'arrival_date', TODAY).map((x) => [x.membershipId, x.proposal]))
      .toEqual([[502, '2025-10-01'], [503, null], [504, null]]);
    expect(missingMemberships(people, unknown, 'LabA', 'team', TODAY).map((x) => [x.membershipId, x.proposal])).toEqual([[502, null], [501, null]]);
    expect(missingMemberships(people, unknown, 'LabC', 'team', TODAY)).toEqual([]);
  });

  it('lists the memberships to confirm: never confirmed first (latest arrivals first), then those confirmed over 18 months ago', () => {
    const people = [
      single({ contractType: 'TITULAIRE' }, 601, { startDate: '2015' }),
      single({ contractType: 'DOCTORANT' }, 602, { startDate: '2025-10', membershipType: 'stat_mmb' }),
      single({}, 603, { confirmation: { date: '2025-01-15', source: 'DRPI' } }),
      single({}, 604, { confirmation: { date: '2025-09-01' } }),
      single({}, 605, { startDate: '2010', endDate: '2020' }),
      single({}, 606, { structureName: 'LabB' }),
    ];
    const list = unconfirmedMemberships(people, 'laba', TODAY);
    // 604 is confirmed less than 18 months ago, 605 is over, 606 belongs to another lab.
    expect(list.map((x) => [x.membershipId, x.confirmedOn])).toEqual([[602, null], [601, null], [603, '2025-01-15']]);
    expect(list[0]).toMatchObject({ employmentType: 'DOCTORANT', membershipType: 'stat_mmb', startDate: '2025-10' });
    expect(list[2].confirmedSource).toBe('DRPI');
    expect(unconfirmedMemberships(people, 'LabC', TODAY)).toEqual([]);
  });
});
