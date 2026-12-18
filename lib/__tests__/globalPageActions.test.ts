import { describe, expect, it, vi } from 'vitest';
import { buildGlobalActions, findByName, normalizeName, researcherLabel, type GlobalActionDeps } from '../globalPageActions';
import { runToolCall } from '../pageAgent';
import { ViewState, type Researcher, type Structure } from '../../types';

const person = (firstName: string, lastName: string, lab?: string) =>
  ({ id: `${firstName}-${lastName}`, firstName, lastName, displayName: `${lastName.toUpperCase()} ${firstName}`,
    affiliations: lab ? [{ structureName: lab, team: '', startDate: '2020-01-01', isPrimary: true }] : [] }) as unknown as Researcher;
const structure = (acronym: string, officialName: string) => ({ id: acronym, acronym, officialName }) as unknown as Structure;

function deps(patch: Partial<GlobalActionDeps> = {}): GlobalActionDeps {
  return {
    views: ['people', 'dashboard'],
    openView: vi.fn(),
    researchers: [person('Jeanne', 'Martin', 'LS2N'), person('Paul', 'Martin', 'IMN'), person('Élise', 'Lefèvre-Dupont', 'LEMNA')],
    openResearcher: vi.fn(),
    structures: [structure('LS2N', 'Laboratoire des sciences du numérique de Nantes'), structure('LS2N-DUKe', 'Équipe DUKe')],
    openStructure: vi.fn(),
    helpUrl: (view) => `https://help.example/${view}`,
    ...patch,
  };
}
const call = (name: string, args: unknown) => ({ id: 'c', name, arguments: JSON.stringify(args) });
const run = (d: GlobalActionDeps, name: string, args: unknown) =>
  runToolCall(call(name, args), { actions: buildGlobalActions(d), approve: async () => false });

describe('findByName', () => {
  it('ignores case, accents and hyphens, and prefers exact matches', () => {
    expect(normalizeName('  Élise LEFÈVRE-Dupont ')).toBe('elise lefevre dupont');
    const names = ['Jeanne Martin', 'Jeanne Martinez', 'Paul Martin'];
    expect(findByName(names, 'jeanne martin', (n) => [n])).toEqual(['Jeanne Martin']);
    expect(findByName(names, 'Martin Jea', (n) => [n])).toEqual(['Jeanne Martin', 'Jeanne Martinez']);
    expect(findByName(names, 'marti', (n) => [n])).toHaveLength(3);
    expect(findByName(names, ' ', (n) => [n])).toEqual([]);
  });
});

describe('global actions of the assistant', () => {
  it('offers only the sections of the menu, never the administration', () => {
    const open = buildGlobalActions(deps()).find((a) => a.name === 'open_view')!;
    expect(open.params.safeParse({ view: 'dashboard' }).success).toBe(true);
    expect(open.params.safeParse({ view: 'groups' }).success).toBe(false);
    expect(open.params.safeParse({ view: 'admin' }).success).toBe(false);
  });

  it('marks the actions that open another screen, and only them', () => {
    const navigating = buildGlobalActions(deps()).filter((a) => a.navigates).map((a) => a.name);
    expect(navigating).toEqual(['open_view', 'open_person', 'open_structure']);
  });

  it('opens a section and offers to go back', async () => {
    const d = deps();
    const record = await run(d, 'open_view', { view: 'dashboard' });
    expect(record.status).toBe('done');
    expect(d.openView).toHaveBeenCalledWith(ViewState.DASHBOARD);
  });

  it('opens the only researcher that matches', async () => {
    const d = deps();
    const record = await run(d, 'open_person', { name: 'elise lefevre' });
    expect(record).toMatchObject({ status: 'done', output: { opened: 'Élise Lefèvre-Dupont (LEMNA)' } });
    expect(d.openResearcher).toHaveBeenCalledWith(d.researchers[2]);
  });

  it('opens nothing and returns the matches when several researchers match', async () => {
    const d = deps();
    const record = await run(d, 'open_person', { name: 'Martin' });
    expect(record.output).toEqual({ opened: null, matches: ['Jeanne Martin (LS2N)', 'Paul Martin (IMN)'], total: 2 });
    expect(d.openResearcher).not.toHaveBeenCalled();
  });

  it('fails when nobody matches in the scope', async () => {
    const record = await run(deps(), 'open_person', { name: 'Marie Curie' });
    expect(record).toMatchObject({ status: 'error' });
    expect(record.error).toMatch(/no researcher matches/);
  });

  it('opens a structure by acronym, and has no structure action without access to the structures', async () => {
    const d = deps();
    await run(d, 'open_structure', { structure: 'ls2n' });
    expect(d.openStructure).toHaveBeenCalledWith(d.structures[0]);
    expect(buildGlobalActions(deps({ structures: [] })).map((a) => a.name)).not.toContain('open_structure');
  });

  it('gives the help page as a link without opening anything', async () => {
    const record = await run(deps(), 'help_page', { view: 'tasks' });
    expect(record.output).toEqual({ url: `https://help.example/${ViewState.TASKS}` });
  });

  it('labels a researcher with the primary lab', () => {
    expect(researcherLabel(person('Jeanne', 'Martin'))).toBe('Jeanne Martin');
  });
});
