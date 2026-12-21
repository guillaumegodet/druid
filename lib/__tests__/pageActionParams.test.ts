import { describe, expect, it } from 'vitest';
import { formatParamValue, paramLines } from '../pageActionParams';

describe('page action parameters', () => {
  it('keeps simple values short', () => {
    expect(formatParamValue('LS2N')).toBe('LS2N');
    expect(formatParamValue(null)).toBe('—');
    expect(formatParamValue(['hal', 'orcid'])).toBe('hal, orcid');
    expect(formatParamValue('x'.repeat(100))).toHaveLength(78);
  });

  it('shows an object as key value pairs, never as JSON', () => {
    expect(formatParamValue({ record: 'G-3642', source: 'hal', note: '' })).toBe('record G-3642 · source hal');
  });

  it('gives one line per item of a list of objects', () => {
    const items = [{ record: 'G-3642', source: 'hal', candidate_id: '1364577' }, { record: 'G-3647', source: 'orcid', candidate_id: '0000-0002-1825-0097' }];
    expect(paramLines(items)).toEqual([
      'record G-3642 · source hal · candidate_id 1364577',
      'record G-3647 · source orcid · candidate_id 0000-0002-1825-0097',
    ]);
    expect(paramLines(['a', 'b'])).toEqual(['a, b']);
    expect(paramLines([])).toEqual(['—']);
  });
});
