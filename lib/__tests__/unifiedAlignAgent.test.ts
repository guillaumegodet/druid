import { describe, expect, it, vi } from 'vitest';
import { buildUnifiedAlignAgent, type UnifiedAlignAgentDeps } from '../../components/researchers/unifiedAlignAgent';
import { runToolCall } from '../pageAgent';
import { alignDeps as deps, orcid, rows, verifyRows } from './fixtures/pageAgents';

const run = async (d: UnifiedAlignAgentDeps, name: string, args: unknown, approve = true) => {
  const asked = vi.fn(async () => approve);
  const record = await runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: buildUnifiedAlignAgent(d).actions, approve: asked });
  return { ...record, asked: asked.mock.calls.length };
};

describe('unified alignment agent', () => {
  it('filters by lab, group and source, and lists what each source has to do', async () => {
    const d = deps();
    const record = await run(d, 'filter_alignment', { lab: 'ls2n', group: 'phd_students', source: 'orcid' });
    expect(d.applyFilters).toHaveBeenLastCalledWith({ lab: 'LS2N', group: 'doctorants', source: 'orcid', family: '', kind: '' });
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
    const readOnly = buildUnifiedAlignAgent(deps({ apply: undefined, reject: undefined, arbitrate: undefined, redirect: undefined, search: undefined })).actions.map((a) => a.name);
    expect(readOnly).toEqual(['filter_alignment', 'explain_record', 'set_alignment_mode', 'open_structures_alignment']);
  });

  it('settles a name mismatch and updates a replaced IdRef after approval, with the values before and after', async () => {
    const d = deps({ mode: 'verify', rows: verifyRows });
    const same = await run(d, 'arbitrate_name_mismatch', { record: 'Jeanne Martin', decision: 'same_person' });
    expect(same.preview?.changes).toEqual([
      { field: 'Name checked (IdRef)', before: '—', after: '000000035 — Martins, Jeanne' }, { field: 'ORCID', before: '—', after: '0000-0002-1825-0097' },
    ]);
    expect(d.arbitrate).toHaveBeenLastCalledWith(verifyRows[0], 'confirm');
    expect((await run(d, 'arbitrate_name_mismatch', { record: 'G-21', decision: 'detach' })).preview?.changes).toEqual([{ field: 'IdRef', before: '000000035', after: '—' }]);
    expect(d.arbitrate).toHaveBeenLastCalledWith(verifyRows[0], 'detach');
    const redirected = await run(d, 'update_replaced_idref', { record: 'Paul Dupont' });
    expect(redirected.preview?.changes).toEqual([{ field: 'IdRef', before: '000000043', after: '00000005X' }]);
    expect(d.redirect).toHaveBeenCalledWith(verifyRows[1], '000000043');
    expect((await run(d, 'update_replaced_idref', { record: 'Jeanne Martin' })).error).toMatch(/no replaced IdRef/);
    expect((await run(deps(), 'arbitrate_name_mismatch', { record: 'CARBERRY', decision: 'detach' })).error).toMatch(/verify mode/);
  });

  it('launches a search after approval with the records and calls of each source, Scopus capped', async () => {
    const d = deps({ filters: { lab: 'LS2N', group: 'personnel', source: '', family: '', kind: '' } });
    const record = await run(d, 'run_alignment_search', { sources: ['idref', 'orcid', 'hal'] });
    expect(record.preview?.items).toEqual(['IdRef : 12 ≈ 36 requests', 'HAL : 5 ≈ 5 requests']);
    expect(d.search!.launch).toHaveBeenCalledWith({ sources: ['idref', 'hal'], force: false, limits: {} });
    // Scopus at its default cap of 500 records: 500 searches exceed the 400 left this week.
    expect((await run(d, 'run_alignment_search', { sources: ['scopus'] })).error).toMatch(/Elsevier/);
    expect((await run(deps({ unsaved: true }), 'run_alignment_search', {})).error).toMatch(/not applied/);
    const restricted = deps({ search: { ...d.search!, restricted: true } });
    expect((await run(restricted, 'run_alignment_search', {})).error).toMatch(/one of your labs/);
    expect(buildUnifiedAlignAgent(restricted).actions.map((a) => a.name)).not.toContain('search_one_record');
  });

  it('searches one record, stops a running source, switches the mode and opens the structures', async () => {
    const d = deps({ search: { ...deps().search!, progress: { orcid: { running: true, done: 3, total: 40 } } } });
    const agent = buildUnifiedAlignAgent(d);
    expect(agent.getContext()).toMatchObject({ mode: 'search', searching: { orcid: '3/40' } });
    expect((await run(d, 'search_one_record', { record: 'Carberry', source: 'hal' })).error).toMatch(/running/);
    await run(d, 'stop_alignment_search', { source: 'orcid' });
    expect(d.search!.stop).toHaveBeenCalledWith('orcid');
    const idle = deps();
    await run(idle, 'search_one_record', { record: 'Carberry', source: 'hal' });
    expect(idle.search!.launch).toHaveBeenCalledWith({ sources: ['hal'], force: false, limits: {}, record: 12 });
    expect(buildUnifiedAlignAgent(idle).actions.map((a) => a.name)).not.toContain('stop_alignment_search');
    await run(idle, 'set_alignment_mode', { mode: 'verify' });
    await run(idle, 'open_structures_alignment', {});
    expect(idle.setMode).toHaveBeenCalledWith('verify');
    expect(idle.openStructures).toHaveBeenCalled();
    const kind = await run(idle, 'filter_alignment', { kind: 'conflict' });
    expect(kind.asked).toBe(0);
    expect(idle.applyFilters).toHaveBeenLastCalledWith({ lab: '', group: 'personnel', source: '', family: '', kind: 'conflict' });
  });
});
