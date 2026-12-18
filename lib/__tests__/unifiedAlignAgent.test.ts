import { describe, expect, it, vi } from 'vitest';
import { buildUnifiedAlignAgent, type AlignAgentFilters, type UnifiedAlignAgentDeps } from '../../components/researchers/unifiedAlignAgent';
import type { AlignCandidate, IdrefCandidate, PersonAlignRow } from '../directory/alignments';
import { runToolCall } from '../pageAgent';

const orcid: AlignCandidate = {
  id: '0000-0002-1825-0097', url: '', fullName: 'Josiah Carberry', score: 'fort', matchedIds: ['idref'], evidence: ['IdRef in the profile'], ids: {},
};
const openalex = (id: string): AlignCandidate => ({ id, url: '', fullName: 'J. Carberry', score: 'moyen', details: ['Brown University'], ids: {} });
const idref = (ppn: string): IdrefCandidate => ({ ppn, fullName: 'Carberry, Josiah', job: 'Psychoceramics', affiliations: [{ ppn: '1', dates: '1990-', label: 'Brown University' }] });

const rows: PersonAlignRow[] = [
  {
    id: 'G-12', uid: 'jcarberry', displayName: 'CARBERRY Josiah', labo: 'LS2N', group: 'personnel',
    sources: {
      orcid: { status: 'strong', fill: [{ candidate: orcid, proposals: [{ field: 'ORCID', label: 'ORCID', after: orcid.id }] }] },
      openalex: { status: 'ambiguous', existing: ['A5000000001'], ambiguous: { candidates: [openalex('A5000000002'), openalex('A5000000003')] } },
      idref: { status: 'ambiguous', ambiguous: { candidates: [idref('000000019'), idref('000000027')] } },
    },
  },
  { id: 'G-13', uid: 'mcurie', displayName: 'CURIE Marie', labo: 'IMN', group: 'personnel', sources: { hal: { status: 'conflict', conflicts: [{ reason: 'name', detail: 'Skłodowska' }] } } },
];

function deps(patch: Partial<UnifiedAlignAgentDeps> = {}): UnifiedAlignAgentDeps {
  const state = { filters: { lab: '', group: 'personnel', source: '', family: '' } as AlignAgentFilters, rows };
  return {
    filters: state.filters,
    applyFilters: vi.fn((f: AlignAgentFilters) => { state.filters = f; state.rows = rows.slice(0, 1); }),
    labs: ['LS2N', 'IMN'],
    sources: ['idref', 'orcid', 'hal', 'openalex'],
    rows,
    counts: { strong: 1, ambiguous: 2, arbitrate: 0, conflicts: 1 },
    openCell: vi.fn(),
    openKey: null,
    apply: vi.fn(async () => 1),
    reject: vi.fn(async () => true),
    live: () => state,
    ...patch,
  };
}
const run = async (d: UnifiedAlignAgentDeps, name: string, args: unknown, approve = true) => {
  const asked = vi.fn(async () => approve);
  const record = await runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildUnifiedAlignAgent(d).actions, approve: asked });
  return { ...record, asked: asked.mock.calls.length };
};

describe('unified alignment agent', () => {
  it('filters by lab, group and source, and lists what each source has to do', async () => {
    const d = deps();
    const record = await run(d, 'filter_alignment', { lab: 'ls2n', group: 'phd_students', source: 'orcid' });
    expect(d.applyFilters).toHaveBeenLastCalledWith({ lab: 'LS2N', group: 'doctorants', source: 'orcid', family: '' });
    expect(record.output).toMatchObject({
      results: 1,
      first_rows: [{ record_id: 'G-12', sources: { orcid: { status: 'strong', candidates: 1 }, idref: { status: 'ambiguous', candidates: 2 } } }],
    });
  });

  it('explains a record found by name: values already there, candidates and their evidence', async () => {
    const d = deps();
    const record = await run(d, 'explain_record', { record: 'josiah carberry', source: 'openalex' });
    expect(d.openCell).toHaveBeenCalledWith('G-12::openalex');
    expect(record.output).toMatchObject({
      record_id: 'G-12', source: 'openalex', already_in_record: ['A5000000001'], one_identifier_only: false,
      candidates: [{ id: 'A5000000002', kind: 'to_choose', score: 'moyen', details: ['Brown University'] }, { id: 'A5000000003' }],
    });
    const first = await run(d, 'explain_record', { record: 'G-12' });
    expect(first.output).toMatchObject({ source: 'idref', candidates: [{ id: '000000019', job: 'Psychoceramics', affiliations: ['Brown University 1990-'] }, { id: '000000027' }] });
  });

  it('accepts strong and chosen candidates after approval, as « Apply » would', async () => {
    const d = deps();
    const record = await run(d, 'accept_candidates', { items: [
      { record: 'G-12', source: 'orcid', candidate_id: orcid.id },
      { record: 'G-12', source: 'openalex', candidate_id: 'A5000000002' },
      { record: 'G-12', source: 'openalex', candidate_id: 'a5000000003' },
      { record: 'G-12', source: 'idref', candidate_id: '000000027' },
    ] });
    expect(record).toMatchObject({ status: 'done', asked: 1, output: { records_written: 1 } });
    expect(d.apply).toHaveBeenCalledWith({
      selected: [`G-12::orcid#${orcid.id}`],
      chosen: { 'G-12::openalex': 'A5000000002|A5000000003', 'G-12::idref': '000000027' },
    });
  });

  it('refuses before asking: two IdRef for one record, an unknown candidate, a record not listed', async () => {
    const d = deps();
    const two = await run(d, 'accept_candidates', { items: [
      { record: 'G-12', source: 'idref', candidate_id: '000000019' }, { record: 'G-12', source: 'idref', candidate_id: '000000027' },
    ] });
    expect(two).toMatchObject({ status: 'error', asked: 0 });
    expect(two.error).toMatch(/one identifier per record/);
    expect((await run(d, 'accept_candidates', { items: [{ record: 'G-12', source: 'orcid', candidate_id: '0000-0001-0000-0000' }] })).error)
      .toMatch(/no candidate 0000-0001-0000-0000.*candidates: 0000-0002-1825-0097/);
    expect((await run(d, 'reject_candidate', { record: 'Ada Lovelace', source: 'orcid', candidate_id: orcid.id })).error).toMatch(/not in the list shown/);
    expect(d.apply).not.toHaveBeenCalled();
    expect(d.reject).not.toHaveBeenCalled();
  });

  it('rejects a candidate or flags a mixed identity, with the number of candidates of the cell', async () => {
    const d = deps();
    expect((await run(d, 'reject_candidate', { record: 'G-12', source: 'idref', candidate_id: '000000019' }, false)).status).toBe('denied');
    expect(d.reject).not.toHaveBeenCalled();
    await run(d, 'reject_candidate', { record: 'G-12', source: 'idref', candidate_id: '000000019', note: 'homonym in Poitiers' });
    expect(d.reject).toHaveBeenLastCalledWith('idref', rows[0], expect.objectContaining({ ppn: '000000019' }), 2, false, 'homonym in Poitiers');
    await run(d, 'reject_candidate', { record: 'G-12', source: 'orcid', candidate_id: orcid.id, mixed_identity: true });
    expect(d.reject).toHaveBeenLastCalledWith('orcid', rows[0], orcid, 1, true, '');
    const readOnly = buildUnifiedAlignAgent(deps({ apply: undefined, reject: undefined })).actions.map((a) => a.name);
    expect(readOnly).toEqual(['filter_alignment', 'explain_record']);
  });
});
