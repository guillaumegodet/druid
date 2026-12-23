import { describe, expect, it, vi } from 'vitest';
import { buildReliableListSection, type ReliableListInput } from '../../components/researchers/reliableListAgent';
import { dismissChange, runToolCall, undoChange, type PageAction } from '../pageAgent';
import { Presence } from '../../types';
import { ABES_OPTIONS as OPTIONS, ABES_STATS as STATS, abes, reliableListDiff as diff } from './fixtures/pageAgents';

const run = (actions: PageAction[], name: string, args: unknown, approve = true) =>
  runToolCall({ id: 'c', name, arguments: JSON.stringify(args) }, { actions, approve: async () => approve });

describe('ABES export window', () => {
  it('sets options and the preset, keeps the others and undoes it', async () => {
    const { state, section } = abes();
    expect(section.layer).toBe('dialog');
    const record = await run(section.actions, 'set_abes_options', { include_already_sent: true, preset: true });
    expect(record.status).toBe('done');
    expect(state.options).toEqual({ ...OPTIONS, include_already_sent: true });
    expect(state.preset).toBe(1);
    undoChange();
    expect(state.options).toEqual(OPTIONS);
    expect((await run(abes({ applyPreset: undefined }).section.actions, 'set_abes_options', { preset: true })).error).toMatch(/no preset/);
    dismissChange();
  });

  it('downloads once loaded, never an empty CSV', async () => {
    const { state, section } = abes();
    expect((await run(section.actions, 'download_abes', { format: 'xlsx' })).output).toEqual({ format: 'xlsx', rows: 2 });
    expect(state.downloads).toEqual(['xlsx']);
    expect((await run(abes({ stats: null }).section.actions, 'download_abes', { format: 'xlsx' })).error).toMatch(/still loading/);
    expect((await run(abes({ stats: { ...STATS, rows_to_send: 0 } }).section.actions, 'download_abes', { format: 'csv' })).error).toMatch(/empty/);
  });

  it('marks the rows as sent after approval, with the people on the card, once only', async () => {
    const { state, section } = abes();
    const record = await run(section.actions, 'mark_abes_sent', {});
    expect(record.preview).toEqual({ items: ['Jeanne Martin', 'Paul Dupont'] });
    expect(record.output).toEqual({ marked: 2, tasks_closed: 1 });
    expect(state.marked).toBe(1);
    expect((await run(abes({ marked: 2 }).section.actions, 'mark_abes_sent', {})).error).toMatch(/already marked/);
    expect(abes({ markSent: undefined }).section.actions.map((a) => a.name)).toEqual(['set_abes_options', 'download_abes']);
  });
});

describe('reliable list window', () => {
  it('pastes the list with its source, date and lab, runs the matching and gives back no email', async () => {
    const input: ReliableListInput = { raw: '', source: '', date: '2026-12-23', lab: '', defaultPresence: Presence.PRESENT };
    const fill = vi.fn((_: ReliableListInput, analyse: boolean) => (analyse ? diff : null));
    const section = buildReliableListSection({ input, labs: ['LS2N', 'IMN'], lines: 0, diff: null, fill });
    const record = await run(section.actions, 'fill_reliable_list', {
      list: 'MARTIN Jeanne,jeanne.martin@example.org\nDURAND Ana,ana@example.org', source: 'LS2N 2026-12', date: '2026-12-01',
      lab: 'ls2n', default_presence: 'present',
    });
    expect(fill).toHaveBeenLastCalledWith(expect.objectContaining({ lab: 'LS2N', date: '2026-12-01', source: 'LS2N 2026-12' }), true);
    expect(record.output).toEqual({ matching: {
      to_confirm: 1, membership_ends: 1, already_ended: 0,
      to_look_at: [{ name: 'LEROY Luc', issue: 'membership_ended' }], not_found: 1, not_found_names: ['DURAND Ana'],
    } });
    expect(JSON.stringify(record.output)).not.toMatch(/@/);
    undoChange();
    expect(fill).toHaveBeenLastCalledWith(input, false);
    expect((await run(section.actions, 'fill_reliable_list', { date: '2026-12' })).error).toMatch(/full date/);
    expect((await run(section.actions, 'fill_reliable_list', { lab: 'CRINI' })).error).toMatch(/no lab matches/);
  });
});
