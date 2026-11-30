import { describe, it, expect } from 'vitest';
import { buildMergeProposal, autoMergeEligibility, MergeColumnMeta, MergeRow } from '../mergeProposal';

const numCol = (id: string): MergeColumnMeta => ({ id, label: id, type: 'Numeric', isFormula: false });
const row = (rowId: number, fields: Record<string, any>): MergeRow => ({ rowId, fields: { LABO: 'LPPL', ...fields } });
const fieldOf = (keep: MergeRow, drop: MergeRow, col: string) =>
  buildMergeProposal(keep, drop, [numCol(col)]).fields.find((f) => f.col === col)!;

describe('buildMergeProposal — FTE columns (0 is a value, lib/fte.ts)', () => {
  it('a research FTE of 0 on the kept row is not overwritten by the other row', () => {
    const f = fieldOf(row(1, { etp_recherche: 0 }), row(2, { etp_recherche: 0.5 }), 'etp_recherche');
    expect(f.kind).toBe('conflict');
  });

  it('a 0 on the dropped row fills an empty kept row', () => {
    const f = fieldOf(row(1, { etp_recherche: null }), row(2, { etp_recherche: 0 }), 'etp_recherche');
    expect(f).toMatchObject({ kind: 'fill', choice: 'drop' });
  });

  it('0 and empty are different values, 0 and 0 are equal', () => {
    expect(fieldOf(row(1, { etp_quotite: 0 }), row(2, { etp_quotite: null }), 'etp_quotite')).toMatchObject({ choice: 'keep', reason: 'fill' });
    expect(fieldOf(row(1, { etp_quotite: 0 }), row(2, { etp_quotite: 0 }), 'etp_quotite')).toMatchObject({ reason: 'equal' });
  });

  it('other numeric columns keep the « 0 = empty » rule', () => {
    const f = fieldOf(row(1, { ID_SCOPUS: 0 }), row(2, { ID_SCOPUS: 57190000000 }), 'ID_SCOPUS');
    expect(f).toMatchObject({ kind: 'fill', choice: 'drop' });
  });
});

describe('autoMergeEligibility — validated presences', () => {
  const cols2: MergeColumnMeta[] = ['uid_dyna', 'validated', 'validated_status'].map((id) => ({ id, label: id, type: 'Text', isFormula: false }));
  const pair = (a: string, b: string) => buildMergeProposal(
    row(1, { uid_dyna: 'x', validated: true, validated_status: a }), row(2, { uid_dyna: 'x', validated: true, validated_status: b }), cols2);
  it('INTERNE / EXTERNE / PRESENT all mean present: not contradictory', () => {
    expect(autoMergeEligibility(pair('INTERNE', 'PRESENT'), 'same_labo').some((r) => r.includes('statuts validés'))).toBe(false);
    expect(autoMergeEligibility(pair('INTERNE', 'EXTERNE'), 'same_labo').some((r) => r.includes('statuts validés'))).toBe(false);
  });
  it('present vs left is contradictory', () => {
    expect(autoMergeEligibility(pair('PRESENT', 'PARTI'), 'same_labo').some((r) => r.includes('statuts validés contradictoires'))).toBe(true);
  });
});

describe('buildMergeProposal — active LDAP account over a closing one', () => {
  const cols: MergeColumnMeta[] = ['statut_dyna', 'TYPE_EMPLOI', 'validated', 'validated_status', 'validation_date']
    .map((id) => ({ id, label: id, type: 'Text', isFormula: false }));
  // Staff record validated present in July; former post-doc account validated as leaving in September.
  const staff = row(1, { statut_dyna: 'NORMAL', TYPE_EMPLOI: 'TITULAIRE', validated: true, validated_status: 'PRESENT', validation_date: '2026-07-13' });
  const postdoc = row(2, { statut_dyna: 'DEPART', TYPE_EMPLOI: 'DOCTORANT', validated: true, validated_status: 'DEPART', validation_date: '2026-09-15' });
  const field = (p: ReturnType<typeof buildMergeProposal>, col: string) => p.fields.find((f) => f.col === col)!;

  it('the active account wins the validation and the conflicts, although its validation is older', () => {
    const p = buildMergeProposal(staff, postdoc, cols);
    expect(field(p, 'validated')).toMatchObject({ kind: 'validation', choice: 'keep', reason: 'ldap_active' });
    expect(field(p, 'TYPE_EMPLOI')).toMatchObject({ kind: 'conflict', choice: 'keep', reason: 'ldap_active' });
  });

  it('whichever row is kept', () => {
    const p = buildMergeProposal(postdoc, staff, cols);
    expect(field(p, 'validated')).toMatchObject({ choice: 'drop', reason: 'ldap_active' });
    expect(field(p, 'TYPE_EMPLOI')).toMatchObject({ choice: 'drop', reason: 'ldap_active' });
  });

  it('a validated row still wins over a non-validated one', () => {
    const p = buildMergeProposal({ ...staff, fields: { ...staff.fields, validated: false } }, postdoc, cols);
    expect(field(p, 'validated')).toMatchObject({ choice: 'drop', reason: 'validated' });
  });

  it('same or unknown LDAP state: the most recent validation decides, as before', () => {
    const both = buildMergeProposal({ ...staff, fields: { ...staff.fields, statut_dyna: 'DEPART' } }, postdoc, cols);
    expect(field(both, 'validated')).toMatchObject({ choice: 'drop', reason: 'validation_date' });
    const unknown = buildMergeProposal({ ...staff, fields: { ...staff.fields, statut_dyna: '' } }, postdoc, cols);
    expect(field(unknown, 'validated')).toMatchObject({ choice: 'drop', reason: 'validation_date' });
  });
});
