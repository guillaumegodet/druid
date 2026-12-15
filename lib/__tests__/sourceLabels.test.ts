import { describe, expect, it } from 'vitest';
import type { MessageDescriptor } from '@lingui/core';
import { SOURCE_LABELS, mixedIdentityLabel, setAsideLabel, sourceDescriptor, sourceName } from '../fieldConflicts';

// Stand-in for the Lingui instance: the message with its values filled in.
const i18n = {
  _: (d: MessageDescriptor) =>
    String(d.message ?? d.id).replace(/\{(\w+)\}/g, (_m, k) => String((d.values as Record<string, unknown>)?.[k] ?? '')),
};

describe('source labels', () => {
  it('labels the known sources, IdRef included', () => {
    expect(sourceDescriptor('ldap')).toBe(SOURCE_LABELS.ldap);
    expect(sourceDescriptor('idref')).toBe(SOURCE_LABELS.idref);
  });

  it('names a dated copy of the former Grist directory after its month', () => {
    const d = sourceDescriptor('grist_2026_01');
    expect(d?.values).toEqual({ month: '01', year: '2026' });
    expect(sourceName(i18n, 'grist_2026_01')).toContain('01/2026');
  });

  it('shows an unknown code as is', () => {
    expect(sourceDescriptor('grist_2026')).toBeNull();
    expect(sourceDescriptor('toString')).toBeNull();
    expect(sourceName(i18n, 'some_feed')).toBe('some_feed');
  });
});

describe('set aside and mixed identity labels', () => {
  it('says who and when when both are known', () => {
    expect(setAsideLabel(i18n, 'ada-l', '2026-11-28T09:00:00Z')).toBe('set aside by ada-l on 2026-11-28');
    expect(mixedIdentityLabel(i18n, 'ada-l', '2026-11-28T09:00:00Z')).toBe('mixed identity, reported by ada-l on 2026-11-28');
  });

  it('leaves out an unknown author or date instead of an empty gap', () => {
    expect(setAsideLabel(i18n, 'ada-l', null)).toBe('set aside by ada-l');
    expect(setAsideLabel(i18n, null, '2026-11-28T09:00:00Z')).toBe('set aside on 2026-11-28');
    expect(setAsideLabel(i18n, '', '')).toBe('set aside');
    expect(mixedIdentityLabel(i18n, undefined, '2026-11-28')).toBe('mixed identity, reported on 2026-11-28');
    expect(mixedIdentityLabel(i18n, null, null)).toBe('mixed identity');
  });
});
