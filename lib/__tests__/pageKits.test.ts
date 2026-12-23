import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { dismissChange, runToolCall, undoChange, type PageAction } from '../pageAgent';
import { fillFormAction } from '../pageKits/formActions';
import { describeSort, sortAction, tabAction } from '../pageKits/listActions';
import { checkDateOrder, fuzzyDate, keyOfValue, resolveOne } from '../pageKits/values';
import { afterFilters, waitUntil } from '../pageKits/wait';

const never = () => Promise.reject(new Error('approval should not be asked'));
const run = (action: PageAction, args: unknown) =>
  runToolCall({ id: 'c1', name: action.name, arguments: JSON.stringify(args) }, { approve: never, actions: [action] });

describe('fillFormAction', () => {
  afterEach(() => dismissChange());

  const form = (initial: Record<string, unknown> = {}) => {
    let state: Record<string, unknown> = { ...initial };
    const action = fillFormAction({
      name: 'fill_person',
      label: 'Prefill',
      description: 'Prefills the person.',
      fields: [
        { arg: 'name', key: 'lastName', schema: z.string(), read: (raw: string) => raw.trim().toUpperCase() },
        { arg: 'birth', key: 'birthDate', schema: z.string(), personal: true, read: (raw: string) => fuzzyDate(raw, 'birth date') },
        { arg: 'grade', key: 'grade', schema: z.string(), read: (raw: string) => raw, locked: () => 'comes from LDAP' },
        { arg: 'start', key: 'start', schema: z.string(), read: (raw: string) => fuzzyDate(raw, 'start') },
        { arg: 'end', key: 'end', schema: z.string(), read: (raw: string) => fuzzyDate(raw, 'end') },
      ],
      current: () => state,
      apply: (patch) => { state = { ...state, ...patch }; },
      validate: (patch, current) => checkDateOrder(
        (patch.start ?? current.start) as string, (patch.end ?? current.end) as string, 'employment'),
      changed: 'person prefilled',
    });
    return { action, state: () => state };
  };

  it('fills the fields given, says what it replaced, and can be undone', async () => {
    const f = form({ lastName: 'MARTIN' });
    const record = await run(f.action, { name: ' durand ', start: '2021-09' });
    expect(record.status).toBe('done');
    expect(f.state()).toEqual({ lastName: 'DURAND', start: '2021-09' });
    expect(record.output).toEqual({ prefilled: { lastName: 'DURAND', start: '2021-09' }, replaced: { lastName: 'MARTIN' }, saved: false });
    undoChange();
    expect(f.state()).toEqual({ lastName: 'MARTIN', start: undefined });
  });

  it('fills nothing when one value is invalid or locked, and names every problem', async () => {
    const f = form();
    const record = await run(f.action, { name: 'Durand', birth: 'yesterday', grade: 'PR' });
    expect(record.status).toBe('error');
    expect(record.error).toMatch(/^nothing filled: /);
    expect(record.error).toContain('birth date: « yesterday » is not a date');
    expect(record.error).toContain('grade: comes from LDAP');
    expect(f.state()).toEqual({});
  });

  it('checks across fields after reading them', async () => {
    const f = form({ start: '2021' });
    expect((await run(f.action, { end: '2019' })).error).toMatch(/employment: the end \(2019\) is before the start \(2021\)/);
  });

  it('never sends a personal value back to the model', async () => {
    const f = form({ birthDate: '1970' });
    const record = await run(f.action, { birth: '1980-01-02' });
    expect(f.state().birthDate).toBe('1980-01-02');
    expect(JSON.stringify(record.output)).not.toMatch(/1980|1970/);
  });

  it('asks for at least one field and says that nothing is saved', async () => {
    const f = form();
    expect((await run(f.action, {})).error).toMatch(/^nothing to fill: give at least one of name, birth, grade, start, end/);
    expect(f.action.description).toMatch(/NOT saved/);
    expect(f.action.kind).toBe('prefill');
  });
});

describe('sortAction and tabAction', () => {
  afterEach(() => dismissChange());

  it('sorts by a key of the model and can be undone', async () => {
    let sort: { key: 'displayName' | 'status'; direction: 'asc' | 'desc' } | null = null;
    const action = sortAction({
      name: 'sort_people', label: 'Sort', what: 'the people', keys: { name: 'displayName', presence: 'status' },
      current: () => sort, set: (next) => { sort = next; },
    });
    expect(action.description).toBe('Sorts the people by name, presence.');
    expect((await run(action, { by: 'presence', direction: 'desc' })).output).toEqual({ sorted_by: 'presence', direction: 'desc' });
    expect(describeSort({ name: 'displayName', presence: 'status' }, sort)).toEqual({ by: 'presence', direction: 'desc' });
    undoChange();
    expect(sort).toBeNull();
    expect((await run(action, { by: 'grade' })).status).toBe('error');
  });

  it('opens a tab among those shown, and offers nothing without tabs', async () => {
    let tab: 'general' | 'identifiers' = 'general';
    const tabs = [{ key: 'general' as const, label: 'General' }, { key: 'identifiers' as const, label: 'Identifiers' }];
    expect(tabAction({ name: 'set_tab', label: 'Tab', what: 'the record', tabs: [], current: () => tab, open: () => {} })).toBeNull();
    const action = tabAction({ name: 'set_tab', label: 'Tab', what: 'the record', tabs, current: () => tab, open: (k) => { tab = k; } })!;
    expect(action.description).toBe('Opens a tab of the record. Tabs: general (General), identifiers (Identifiers).');
    expect((await run(action, { tab: 'identifiers' })).status).toBe('done');
    expect(tab).toBe('identifiers');
    undoChange();
    expect(tab).toBe('general');
  });
});

describe('values', () => {
  it('resolves one name among the known ones, else lists them', () => {
    expect(resolveOne(['CNRS', 'Nantes Université'], 'nantes universite', 'employer')).toBe('Nantes Université');
    expect(() => resolveOne(['CNRS'], 'Inria', 'employer')).toThrow('no employer matches « Inria »; known: CNRS');
    expect(() => resolveOne(['LS2N', 'LMJL'], 'L', 'lab')).toThrow(/several labs match/);
  });

  it('reads fuzzy dates and checks their order', () => {
    expect(fuzzyDate('2025-8', 'end')).toBe('2025-08');
    expect(() => fuzzyDate('soon', 'end')).toThrow('end: « soon » is not a date');
    expect(() => checkDateOrder('2025', '2025-08', 'membership')).not.toThrow();
    expect(() => checkDateOrder('2025', '2024-12', 'membership')).toThrow(/before the start/);
  });

  it('finds the model key of a value', () => {
    expect(keyOfValue({ present: 'PRESENT', left: 'PARTI' }, 'PARTI')).toBe('left');
    expect(keyOfValue({ present: 'PRESENT' }, 'DEPART')).toBeUndefined();
  });
});

describe('wait', () => {
  it('waits for the screen, or gives up after the delay', async () => {
    let ready = false;
    setTimeout(() => { ready = true; }, 30);
    expect(await waitUntil(() => ready, 1000, 10)).toBe(true);
    expect(await waitUntil(() => false, 30, 10)).toBe(false);
  });

  it('returns the list once it shows the filters set', async () => {
    let state = { filters: { lab: '' }, rows: 0 };
    setTimeout(() => { state = { filters: { lab: 'LS2N' }, rows: 12 }; }, 20);
    expect(await afterFilters(() => state, { lab: 'LS2N' }, 1000)).toEqual({ filters: { lab: 'LS2N' }, rows: 12 });
  });
});
