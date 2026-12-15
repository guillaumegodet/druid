import { describe, it, expect } from 'vitest';
import { todoTabOf } from '../navTabs';

describe('todoTabOf', () => {
  it('keeps the views of « À traiter »', () => {
    for (const tab of ['taches', 'conflits', 'valeurs', 'fusions']) expect(todoTabOf(tab)).toBe(tab);
  });
  it('maps the former values: « doublons » to the tasks, « sources » to the conflicts', () => {
    expect(todoTabOf('doublons')).toBe('taches');
    expect(todoTabOf('sources')).toBe('conflits');
  });
  it('null for an unknown or missing value', () => {
    expect(todoTabOf('nope')).toBeNull();
    expect(todoTabOf(null)).toBeNull();
    expect(todoTabOf(undefined)).toBeNull();
  });
});
