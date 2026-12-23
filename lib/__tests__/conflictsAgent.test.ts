import { describe, expect, it } from 'vitest';
import { buildImportConflictsSection, buildSourceConflictsSection } from '../../components/researchers/conflictsAgent';
import { dismissChange, runToolCall, type PageSection } from '../pageAgent';
import { importConflictsDeps, sourceConflictsDeps } from './fixtures/pageAgents';

const call = (section: PageSection, name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions: section.actions, approve: async () => approve });

describe('import conflicts section', () => {
  it('hides the date of birth from the model and filters by field label', async () => {
    const conflicts = importConflictsDeps();
    const section = buildImportConflictsSection(conflicts.deps());
    const context = section.getContext?.() as { first_rows: { field: string; current: string; imported: string }[] };
    expect(context.first_rows.find((r) => r.field === 'DATE_DE_NAISSANCE_JJ_MM_AAAA')).toMatchObject({ current: 'hidden', imported: 'hidden' });
    expect(JSON.stringify(context)).not.toContain('1980');
    const record = await call(section, 'filter_import_conflicts', { field: 'Grade' });
    expect(record.output).toMatchObject({ shown: 2 });
    expect(conflicts.state.filters).toEqual({ family: '', field: 'Corps_grade', query: '' });
    expect((await call(section, 'filter_import_conflicts', { field: 'Campus' })).error).toMatch(/no conflict on « Campus »/);
    dismissChange();
  });

  it('settles the rows shown or some ids after approval, with the values on the card', async () => {
    const conflicts = importConflictsDeps();
    conflicts.state.filters = { family: '', field: 'Corps_grade', query: '' };
    const section = buildImportConflictsSection(conflicts.deps());
    expect((await call(section, 'resolve_import_conflicts', { all_shown: true, choice: 'take_import' }, false)).status).toBe('denied');
    const record = await call(section, 'resolve_import_conflicts', { all_shown: true, choice: 'take_import' });
    expect(record.preview?.items).toEqual(['MARTIN Jeanne — Grade : MCF → PR', 'DUPONT Paul — Grade : MCF → MCF HC']);
    expect(conflicts.state.written).toEqual([[{ id: 1, choice: 'import' }, { id: 2, choice: 'import' }]]);
    await call(section, 'resolve_import_conflicts', { ids: [4], choice: 'other', value: '0000-0002-1825-0097' });
    expect(conflicts.state.written[1]).toEqual([{ id: 4, choice: 'other', value: '0000-0002-1825-0097' }]);
    expect((await call(section, 'resolve_import_conflicts', { ids: [3, 9], choice: 'keep' })).error).toMatch(/no open conflict 9/);
    expect((await call(section, 'resolve_import_conflicts', { choice: 'keep' })).error).toMatch(/ids, or all_shown/);
  });
});

describe('source conflicts section', () => {
  it('hides the dates of birth and settles a grade after approval', async () => {
    const sources = sourceConflictsDeps();
    const section = buildSourceConflictsSection(sources.deps());
    expect(JSON.stringify(section.getContext?.())).not.toContain('1980');
    const record = await call(section, 'resolve_source_conflict', { person: 'Jeanne Martin', action: 'correct', value: 'MCF HC' });
    expect(record.preview?.changes).toEqual([{ field: 'MARTIN Jeanne — Grade', before: 'MCF', after: 'MCF HC' }]);
    await call(section, 'resolve_source_conflict', { person: 'Paul Dupont', action: 'drop' });
    expect(sources.calls).toEqual([['resolve', 'p1', 'correct', 'MCF HC'], ['resolve', 'p2', 'drop', undefined]]);
    expect((await call(section, 'resolve_source_conflict', { person: 'Paul Dupont', action: 'correct', value: '1980-01-02' })).error)
      .toMatch(/typed by the user/);
  });

  it('settles an identifier set aside and opens the cancellation of an import', async () => {
    const sources = sourceConflictsDeps();
    const section = buildSourceConflictsSection(sources.deps());
    await call(section, 'settle_identifier_conflict', { person: 'Anne Bernard', action: 'accept' });
    await call(section, 'prepare_undo_import', { import_id: '7' });
    expect(sources.calls).toEqual([['identifier', 'p3', 'accept'], ['undo', '7']]);
    expect((await call(section, 'prepare_undo_import', { import_id: '8' })).error).toMatch(/no recent import 8/);
  });
});
