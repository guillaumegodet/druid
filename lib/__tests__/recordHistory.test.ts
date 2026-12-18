import { describe, expect, it } from 'vitest';
import { historyEntries, type AuditRow } from '../recordHistory';

const row = (id: number, over: Partial<AuditRow>): AuditRow => ({
  id, at: '2026-12-18T10:00:00.000Z', table: 'person', action: 'update', actor: 'jdupont', origin: null, before: null, after: null, ...over,
});

describe('record history', () => {
  it('one entry per transaction, newest first; the assistant\'s changes apart', () => {
    const entries = historyEntries([
      row(1, { at: '2026-12-01T09:00:00.000Z', action: 'insert', after: { id: 'p1', last_name: 'Curie' } }),
      row(2, { at: '2026-12-01T09:00:00.000Z', table: 'membership', action: 'insert', after: { id: '7', person_id: 'p1', structure_id: '12', lab_label: 'LS2N' } }),
      row(3, { table: 'person_identifier', action: 'insert', origin: 'assistant', after: { id: '9', person_id: 'p1', scheme: 'orcid', value: 'x' } }),
      row(4, { before: { id: 'p1', last_name: 'Curie', updated_at: 'a' }, after: { id: 'p1', last_name: 'Sklodowska-Curie', updated_at: 'b' } }),
    ], (id) => (id === '12' ? 'LS2N' : undefined));
    expect(entries).toEqual([
      { at: '2026-12-18T10:00:00.000Z', actor: 'jdupont', origin: null, changes: [{ table: 'person', action: 'update', fields: ['last_name'] }] },
      { at: '2026-12-18T10:00:00.000Z', actor: 'jdupont', origin: 'assistant', changes: [{ table: 'person_identifier', action: 'insert', fields: [], subject: 'orcid' }] },
      {
        at: '2026-12-01T09:00:00.000Z', actor: 'jdupont', origin: null,
        changes: [{ table: 'person', action: 'insert', fields: [] }, { table: 'membership', action: 'insert', fields: [], subject: 'LS2N' }],
      },
    ]);
  });

  it('leaves out bookkeeping updates, task updates without a status change and the provenance tables', () => {
    const entries = historyEntries([
      row(1, { before: { id: 'p1', updated_at: 'a', extra: {} }, after: { id: 'p1', updated_at: 'b', extra: { x: 1 } } }),
      row(2, { table: 'task', before: { id: '5', type: 'doublon', status: 'a_faire', title: 'a' }, after: { id: '5', type: 'doublon', status: 'a_faire', title: 'b' } }),
      row(3, { table: 'person_field_value', action: 'insert', after: { id: '1', person_id: 'p1', field: 'birth_date' } }),
      row(4, { table: 'task', before: { id: '5', type: 'doublon', status: 'a_faire', title: 'b' }, after: { id: '5', type: 'doublon', status: 'fait', title: 'c' } }),
    ]);
    expect(entries).toEqual([
      { at: '2026-12-18T10:00:00.000Z', actor: 'jdupont', origin: null, changes: [{ table: 'task', action: 'update', fields: ['status'], subject: 'doublon', status: 'fait' }] },
    ]);
  });

  it('merges the steps of one save and stops at the limit', () => {
    const steps = historyEntries([
      row(1, { before: { id: 'p1', hdr: false }, after: { id: 'p1', hdr: true } }),
      row(2, { before: { id: 'p1', hdr: true, hdr_year: null }, after: { id: 'p1', hdr: true, hdr_year: 2020 } }),
    ]);
    expect(steps).toEqual([{ at: '2026-12-18T10:00:00.000Z', actor: 'jdupont', origin: null, changes: [{ table: 'person', action: 'update', fields: ['hdr', 'hdr_year'] }] }]);
    const many = Array.from({ length: 5 }, (_, i) => row(i + 1, { at: `2026-12-1${i}T00:00:00.000Z`, action: 'insert', after: { id: 'p1' } }));
    expect(historyEntries(many, undefined, 2).map((e) => e.at)).toEqual(['2026-12-14T00:00:00.000Z', '2026-12-13T00:00:00.000Z']);
  });
});
