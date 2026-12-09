import { beforeEach, describe, expect, it } from 'vitest';
import { instanceLabel, setInstanceInfo } from '../instanceRuntime';

beforeEach(() => setInstanceInfo(null));

describe('instanceRuntime', () => {
  it('reads the name of the instance from the block of /api/me', () => {
    expect(instanceLabel()).toBe('');
    setInstanceInfo({ slug: 'ecole', label: 'École', storage: 'postgres' });
    expect(instanceLabel()).toBe('École');
  });

  it('ignores a missing or malformed block', () => {
    setInstanceInfo('x' as never);
    expect(instanceLabel()).toBe('');
  });
});
