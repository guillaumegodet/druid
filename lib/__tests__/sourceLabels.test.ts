import { describe, expect, it } from 'vitest';
import type { MessageDescriptor } from '@lingui/core';
import { SOURCE_LABELS, sourceDescriptor, sourceName } from '../fieldConflicts';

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
