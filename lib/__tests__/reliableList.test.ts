import { describe, it, expect } from 'vitest';
import { Presence } from '../../types';
import { computeReliableListDiff, nameKey, normStatus, parseReliableList, toMembershipEntries, type ListPerson } from '../reliableList';

const TODAY = '2026-12-11';
const person = (over: Partial<ListPerson> & { id: string }): ListPerson => ({
  displayName: over.id, affiliations: [{ gristRowId: 1, structureName: 'LAB-A' }], ...over,
});

describe('normStatus', () => {
  it('reads the presence values and the legacy statuses (INTERNE / EXTERNE = present)', () => {
    expect(normStatus('PRESENT')).toBe(Presence.PRESENT);
    expect(normStatus('interne')).toBe(Presence.PRESENT);
    expect(normStatus('EXTERNE')).toBe(Presence.PRESENT);
    expect(normStatus('Départ')).toBe(Presence.DEPART);
    expect(normStatus('PARTI')).toBe(Presence.PARTI);
    expect(normStatus('?')).toBeUndefined();
  });
});

describe('parseReliableList', () => {
  it('detects the columns by header', () => {
    const rows = parseReliableList('nom,email,uid\nDUPONT Jean,jean@x.fr,jdupont\nMARTIN Alice,,amartin');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'DUPONT Jean', email: 'jean@x.fr', uid: 'jdupont' });
    expect(rows[1].uid).toBe('amartin');
  });

  it('without header: each line is a name', () => {
    const rows = parseReliableList('DUPONT Jean\nMARTIN Alice');
    expect(rows.map((r) => r.name)).toEqual(['DUPONT Jean', 'MARTIN Alice']);
  });

  it('reads the status and the end date (French dates normalized, other text kept)', () => {
    const rows = parseReliableList('nom;statut;date de fin\nX Y;DEPART;31/01/2027\nZ T;PARTI;bientôt\nU V;PRESENT;');
    expect(rows[0]).toMatchObject({ status: Presence.DEPART, endDate: '2027-01-31' });
    expect(rows[1].endDate).toBe('bientôt');
    expect(rows[2].endDate).toBeUndefined();
  });
});

describe('nameKey', () => {
  it('insensitive to case/accents/order', () => {
    expect(nameKey('DUPONT Jean')).toBe(nameKey('jean dupont'));
    expect(nameKey('Géraldine É.')).toBe(nameKey('geraldine'));
  });
});

describe('computeReliableListDiff — matching', () => {
  const people = [
    person({ id: 'G-1', uid: 'jdupont', email: 'jean.dupont@x.fr', displayName: 'DUPONT Jean' }),
    person({ id: 'G-2', uid: 'amartin', email: 'alice@x.fr', displayName: 'MARTIN Alice' }),
    person({ id: 'G-3', displayName: 'MARTIN Alice' }),
  ];
  const opts = { source: 'Liste LAB-A', date: '2026-12-01', today: TODAY };

  it('matches by uid, then e-mail; homonyms are ambiguous, the others not found', () => {
    const diff = computeReliableListDiff(people, [
      { raw: '', uid: 'jdupont' }, { raw: '', email: 'alice@x.fr' }, { raw: '', name: 'Martin Alice' }, { raw: '', uid: 'inconnu' },
    ], opts);
    expect(diff.facts.map((f) => [f.researcherId, f.matchedBy])).toEqual([['G-1', 'uid'], ['G-2', 'email']]);
    expect(diff.ambiguous[0].candidateIds.sort()).toEqual(['G-2', 'G-3']);
    expect(diff.unmatched).toHaveLength(1);
  });

  it('a person is written once', () => {
    const diff = computeReliableListDiff(people, [{ raw: '', uid: 'jdupont' }, { raw: '', email: 'jean.dupont@x.fr' }], opts);
    expect(diff.facts).toHaveLength(1);
  });
});

describe('computeReliableListDiff — facts (decision 0017, D6)', () => {
  const opts = { source: 'Liste LAB-A', date: '2026-12-01', today: TODAY };
  const one = (p: ListPerson, row: Partial<Parameters<typeof computeReliableListDiff>[1][number]> = {}, o = {}) =>
    computeReliableListDiff([p], [{ raw: '', uid: p.id, ...row }], { ...opts, ...o }).facts[0];

  it('present: confirms the running membership', () => {
    expect(one(person({ id: 'p', uid: 'p' }))).toMatchObject({ action: 'confirm', recordId: 1, lab: 'LAB-A', listPresence: Presence.PRESENT });
  });

  it('present with a past employment end: confirmed, the end is reported (clearing offered)', () => {
    const f = one(person({ id: 'p', uid: 'p', employment: { endDate: '2026-08-31' } }));
    expect(f).toMatchObject({ action: 'confirm', employmentEndPast: '2026-08-31' });
  });

  it('present but the membership has ended: nothing written, reported', () => {
    const f = one(person({ id: 'p', uid: 'p', affiliations: [{ gristRowId: 1, structureName: 'LAB-A', endDate: '2025-06' }] }));
    expect(f).toMatchObject({ action: 'none', issue: 'membership_ended' });
  });

  it('left: membership end of the line, else the date of the list; already ended ⇒ nothing', () => {
    expect(one(person({ id: 'p', uid: 'p' }), { status: Presence.PARTI, endDate: '2026-09' })).toMatchObject({ action: 'end', endDate: '2026-09' });
    expect(one(person({ id: 'p', uid: 'p' }), { status: Presence.PARTI })).toMatchObject({ action: 'end', endDate: '2026-12-01' });
    expect(one(person({ id: 'p', uid: 'p', affiliations: [{ gristRowId: 1, structureName: 'LAB-A', endDate: '2025' }] }), { status: Presence.PARTI }))
      .toMatchObject({ action: 'none', alreadyEnded: true });
  });

  it('leaving: a date is required; a future one confirms and ends, a past one only ends', () => {
    expect(one(person({ id: 'p', uid: 'p' }), { status: Presence.DEPART })).toMatchObject({ action: 'none', issue: 'departure_without_date' });
    expect(one(person({ id: 'p', uid: 'p' }), { status: Presence.DEPART, endDate: '2027-01-31' })).toMatchObject({ action: 'confirm', endDate: '2027-01-31' });
    expect(one(person({ id: 'p', uid: 'p' }), { status: Presence.DEPART, endDate: '2026-10-31' })).toMatchObject({ action: 'end', endDate: '2026-10-31' });
  });

  it('a line date that is not a date writes nothing', () => {
    expect(one(person({ id: 'p', uid: 'p' }), { status: Presence.PARTI, endDate: 'bientôt' })).toMatchObject({ action: 'none', issue: 'invalid_date' });
  });

  it('the default presence applies to the lines without status', () => {
    expect(one(person({ id: 'p', uid: 'p' }), {}, { defaultStatus: Presence.PARTI })).toMatchObject({ action: 'end', listPresence: Presence.PARTI });
  });

  it('several running memberships: the lab of the list decides (D3), without it the line is reported', () => {
    const p = person({ id: 'p', uid: 'p', affiliations: [{ gristRowId: 1, structureName: 'LAB-A' }, { gristRowId: 2, structureName: 'LAB-B' }] });
    expect(one(p)).toMatchObject({ action: 'none', issue: 'several_memberships' });
    expect(one(p, {}, { lab: 'lab-b' })).toMatchObject({ action: 'confirm', recordId: 2, lab: 'LAB-B' });
    expect(one(p, {}, { lab: 'LAB-C' })).toMatchObject({ action: 'none', issue: 'not_in_lab' });
  });

  it('in the chosen lab, the running membership wins over an ended one', () => {
    const p = person({ id: 'p', uid: 'p', affiliations: [{ gristRowId: 1, structureName: 'LAB-A', endDate: '2020' }, { gristRowId: 3, structureName: 'LAB-A' }] });
    expect(one(p, {}, { lab: 'LAB-A' })).toMatchObject({ action: 'confirm', recordId: 3 });
  });
});

describe('toMembershipEntries', () => {
  it('confirmations, ends, and the employment ends the user chose to clear', () => {
    const people = [
      person({ id: 'a', uid: 'a', affiliations: [{ gristRowId: 1, structureName: 'LAB-A' }], employment: { endDate: '2026-08-31' } }),
      person({ id: 'b', uid: 'b', affiliations: [{ gristRowId: 2, structureName: 'LAB-A' }], employment: { endDate: '2026-08-31' } }),
      person({ id: 'c', uid: 'c', affiliations: [{ gristRowId: 3, structureName: 'LAB-A' }] }),
      person({ id: 'd', uid: 'd', affiliations: [{ gristRowId: 4, structureName: 'LAB-A' }] }),
      person({ id: 'e', uid: 'e', affiliations: [{ gristRowId: 5, structureName: 'LAB-A' }] }),
    ];
    const diff = computeReliableListDiff(people, [
      { raw: '', uid: 'a' }, { raw: '', uid: 'b' }, { raw: '', uid: 'c', status: Presence.PARTI },
      { raw: '', uid: 'd', status: Presence.DEPART, endDate: '2027-02' }, { raw: '', uid: 'e', status: Presence.DEPART },
    ], { source: 'Liste', date: '2026-12-01', today: TODAY });
    expect(toMembershipEntries(diff, { clearEmploymentEnd: new Set(['a']) })).toEqual([
      { recordId: 1, confirmation: { date: '2026-12-01', source: 'Liste', by: undefined }, clearEmploymentEnd: true },
      { recordId: 2, confirmation: { date: '2026-12-01', source: 'Liste', by: undefined } },
      { recordId: 3, endDate: '2026-12-01' },
      { recordId: 4, confirmation: { date: '2026-12-01', source: 'Liste', by: undefined }, endDate: '2027-02' },
    ]);
  });
});
