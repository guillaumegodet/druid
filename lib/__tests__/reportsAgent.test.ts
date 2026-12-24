import { describe, expect, it, vi } from 'vitest';
import { buildReportEditorAgent, buildReportsListAgent, type ReportSharing } from '../../components/reports/reportsAgent';
import { currentContext, dismissChange, MAX_ACTIONS, runToolCall, toolDefinitions, undoChange, type PageAction } from '../pageAgent';
import { definition, reportEditor, reportSharing, reportsListDeps } from './fixtures/reportsAndGroups';

const call = (x: { actions: PageAction[] }, name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: x.actions, approve: async () => approve });

describe('list of the reports', () => {
  it('opens a report by name, in any tab', async () => {
    const d = reportsListDeps();
    const agent = buildReportsListAgent(d);
    await call(agent, 'open_report', { report: 'bilan de l\'imn' });
    expect(d.open).toHaveBeenCalledWith(3);
    expect((await call(agent, 'open_report', { report: 'bilan' })).error).toMatch(/several reports/);
  });

  it('creates after approval only', async () => {
    const d = reportsListDeps();
    const agent = buildReportsListAgent(d);
    await call(agent, 'create_report', { structure: 'LS2N', name: 'Test' }, false);
    expect(d.create).not.toHaveBeenCalled();
    await call(agent, 'create_report', { structure: 'LS2N', name: 'Test' });
    expect(d.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Test' }));
  });

  it('prepares the deletion of the reports of the user only', async () => {
    const d = reportsListDeps();
    const agent = buildReportsListAgent(d);
    expect((await call(agent, 'prepare_delete_report', { report: 'Bilan de l\'IMN' })).status).toBe('error');
    expect(d.confirmDelete).not.toHaveBeenCalled();
    await call(agent, 'prepare_delete_report', { report: 'Canada' });
    expect(d.confirmDelete).toHaveBeenCalledWith(2);
  });
});

describe('open report', () => {
  it('adds the blocks described, all or none', async () => {
    const e = reportEditor();
    const agent = buildReportEditorAgent(e.deps());
    const refused = await call(agent, 'add_report_blocks', { blocks: [{ type: 'section', content: 'Équipes' }, { type: 'chart', content: 'equipes-repartition' }, { type: 'chart', content: 'zzz' }] });
    expect(refused.error).toMatch(/block 2: .*lacks teams.*block 3: no charts match/);
    expect(e.live.draft.blocks).toHaveLength(5);
    const done = await call(agent, 'add_report_blocks', { after: 'b2', blocks: [{ type: 'section', content: 'Accès ouvert' }, { type: 'chart', content: 'chart: acces-ouvert' }] });
    expect(done).toMatchObject({ status: 'done', output: { saved: true } });
    expect(e.live.draft.blocks.map((b) => b.kind)).toEqual(['section', 'kpis', 'section', 'chart', 'chart', 'text', 'ai']);
    undoChange();
    expect(e.live.draft.blocks).toHaveLength(5);
  });

  it('refuses to undo over a later change of the user', async () => {
    const e = reportEditor();
    const deps = e.deps();
    await call(buildReportEditorAgent(deps), 'remove_report_blocks', { blocks: ['b3'] });
    e.live.draft = { ...e.live.draft, name: 'Renamed by hand' };
    undoChange();
    expect(e.live.draft.name).toBe('Renamed by hand');
    expect(e.live.draft.blocks).toHaveLength(4);
    expect(deps.undoRefused).toHaveBeenCalled();
    dismissChange();
  });

  it('changes a block: settings checked, a rewritten AI text no longer reviewed', async () => {
    const e = reportEditor();
    const agent = buildReportEditorAgent(e.deps());
    expect((await call(agent, 'edit_report_block', { block: 'b3', settings: { n: 80 } })).error).toMatch(/between 5 and 50/);
    await call(agent, 'edit_report_block', { block: 'Principales revues', settings: { n: 10 }, title: 'Nos revues' });
    expect(e.live.draft.blocks[2]).toMatchObject({ id: 'b3', params: { n: 10 }, title: 'Nos revues' });
    await call(agent, 'edit_report_block', { block: 'b5', content: 'Nouveau texte' });
    expect(e.live.draft.blocks[4]).toMatchObject({ text: 'Nouveau texte', reviewedBy: undefined });
    await call(agent, 'edit_report_block', { block: 'b3', content: 'top-pays' });
    expect(e.live.draft.blocks[2]).toMatchObject({ id: 'b3', chartId: 'top-pays', params: undefined });
  });

  it('moves blocks', async () => {
    const e = reportEditor();
    const agent = buildReportEditorAgent(e.deps());
    await call(agent, 'move_report_blocks', { blocks: ['b5', 'b4'], after: 'b1' });
    expect(e.live.draft.blocks.map((b) => b.id)).toEqual(['b1', 'b5', 'b4', 'b2', 'b3']);
    await call(agent, 'move_report_blocks', { blocks: ['b3'], after: 'start' });
    expect(e.live.draft.blocks[0].id).toBe('b3');
    expect((await call(agent, 'move_report_blocks', { blocks: ['b3'], after: 'b3' })).status).toBe('error');
  });

  it('changes the scope, with the values before and after', async () => {
    const e = reportEditor();
    const agent = buildReportEditorAgent(e.deps());
    const set = agent.actions.find((a) => a.name === 'set_report_scope')!;
    expect(await set.preview!({ from: 2023, to: 2025, filters: { country: 'canada' } })).toEqual({
      changes: [{ field: 'Period', before: '2020–2025', after: '2023–2025' }, { field: 'Filters', before: '—', after: 'country: CA' }],
    });
    await call(agent, 'set_report_scope', { last_years: 3, structure: 'PCM' });
    expect(e.live.draft.context).toMatchObject({ slug: 'groupe-pcm', period: { kind: 'relative', lastYears: 3, includeCurrent: false } });
    expect((await call(agent, 'set_report_scope', { structure: 'IMN', filters: { team: 'DUKe' } })).error).toMatch(/structure first/);
    expect((await call(agent, 'set_report_scope', { filters: { team: 'ABC' } })).status).toBe('error');
  });

  it('says that an edit is not saved, and edits nothing after a conflict', async () => {
    const e = reportEditor({ edit: vi.fn((fn) => { e.live.draft = fn(e.live.draft); e.live.saveState = 'error'; e.live.saveError = 'offline'; }) });
    expect((await call(buildReportEditorAgent(e.deps()), 'remove_report_blocks', { blocks: ['b3'] })).error).toMatch(/NOT saved: offline/);
    e.live.saveState = 'conflict';
    const kept = e.live.draft;
    expect((await call(buildReportEditorAgent(e.deps()), 'remove_report_blocks', { blocks: ['b2'] })).error).toMatch(/changed elsewhere/);
    expect(e.live.draft).toBe(kept);
  });

  it('shares by name and keeps the logins and addresses in the browser', async () => {
    const sharing: ReportSharing = reportSharing();
    const agent = buildReportEditorAgent(reportEditor({ sharing }).deps());
    const done = await call(agent, 'share_report', { can_edit: ['Jeanne Martin'], remove: ['Paul Dupont'] });
    expect(sharing.save).toHaveBeenCalledWith({
      shares: [{ grantee: 'inconnu@example.org', role: 'viewer' }, { grantee: 'martin-j', role: 'editor' }], everyone: false, template: false,
    });
    const missing = await call(agent, 'share_report', { can_view: ['Zoé Durand'] });
    expect(missing.status).toBe('error');
    expect((await call(agent, 'share_report', { can_view: ['Anne Leroy'] })).status).toBe('error');
    expect(JSON.stringify([agent.getContext(), done.output, missing.error])).not.toMatch(/@|martin-j|dupont-p/);
  });

  it('only prepares the restoration of a version', async () => {
    const d = reportEditor().deps();
    const agent = buildReportEditorAgent(d);
    await call(agent, 'prepare_restore_version', { version: 2 });
    expect(d.versions!.confirmRestore).toHaveBeenCalledWith(2);
    expect((await call(agent, 'download_report_version', { version: 1 })).error).toMatch(/not archived/);
    await call(agent, 'share_report_version', { version: 2, shared: true });
    expect(d.versions!.share).toHaveBeenCalledWith(2, true);
  });

  it('offers a reader nothing that edits, and fits in one request', () => {
    const names = (canEdit: boolean) => buildReportEditorAgent(reportEditor({ canEdit, ...(canEdit ? {} : { sharing: null }) }).deps()).actions.map((a) => a.name);
    expect(names(false).filter((n) => /add|edit|move|remove|set_|share_report$/.test(n))).toEqual([]);
    expect(names(true).length + 4).toBeLessThanOrEqual(MAX_ACTIONS);
    const agent = buildReportEditorAgent(reportEditor({}, definition({
      blocks: Array.from({ length: 150 }, (_, i) => ({ id: `bmjkq3x9a${i}zzz`, kind: 'section' as const, title: 'x'.repeat(300) })),
    })).deps());
    const context = currentContext({ agent, sections: [], globalActions: [], change: null, loadingScreens: 0, docked: true });
    expect(JSON.stringify(context).length).toBeLessThan(7 * 1024);
    for (const tool of toolDefinitions(agent.actions)) expect(JSON.stringify(tool.function.parameters).length, tool.function.name).toBeLessThan(4096);
  });
});
