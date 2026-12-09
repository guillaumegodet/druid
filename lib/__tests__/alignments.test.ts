// Alignments through the domain API (druid-internal docs/plan-migration-postgresql.md, lot 2 e): texts computed on the
// server as tokens and localized by the browser (the commands are covered by pgLdapAlign.integration). Fictitious data.
import { describe, it, expect } from 'vitest';
import { tokenAlignTexts, localizeAlignTokens, AlignTexts } from '../directory/alignTexts';
import { i18nAlignTexts } from '../alignTextsI18n';

describe('alignment texts', () => {
  it('localizes the tokens of any string of a diff, nested ones included, with the browser texts', () => {
    const detail = [tokenAlignTexts.mergedInto('A1', 'A2'), tokenAlignTexts.gone('A3')].join(', ');
    const diff = {
      rows: [{ conflicts: [
        { reason: tokenAlignTexts.listToFix(), detail: tokenAlignTexts.listToFixDetail(detail) },
        { reason: tokenAlignTexts.recordDeleted(), detail: tokenAlignTexts.recordDeletedDetail('') },
      ] }],
      count: 3,
    };
    expect(JSON.stringify(diff)).not.toContain('merged into');
    const localized = localizeAlignTokens(diff, i18nAlignTexts);
    expect(localized.rows[0].conflicts[0]).toEqual({
      reason: 'List to fix (not written)',
      detail: 'A1 merged into A2, A3 gone → rerun (direct write) or fix OpenAlex_ids',
    });
    expect(localized.rows[0].conflicts[1].detail).toBe('PPN ?: the record no longer exists on IdRef (404) — fix or remove the IdRef from the Annuaire');
    expect(localized.count).toBe(3);
  });

  it('only sends the fields a text needs (no whole cache entry)', () => {
    const entry = { orcid: '0000-0002-1825-0097', candidates: Array(50).fill({ big: 'x'.repeat(100) }) };
    expect(tokenAlignTexts.noProfile(entry).length).toBeLessThan(80);
  });

  it('declares a browser text for every key of the server texts', () => {
    expect(Object.keys(i18nAlignTexts).sort()).toEqual(Object.keys(tokenAlignTexts).sort());
    const keys = Object.keys(tokenAlignTexts) as (keyof AlignTexts)[];
    expect(keys.length).toBe(29);
  });
});
