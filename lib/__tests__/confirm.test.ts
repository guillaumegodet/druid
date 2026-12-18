import { afterEach, describe, expect, it } from 'vitest';
import { askConfirm, registerDialogHost, showNotice, type DialogRequest } from '../confirm';

describe('askConfirm / showNotice', () => {
  let unregister: (() => void) | null = null;
  afterEach(() => { unregister?.(); unregister = null; });

  it('answers « no » when no host is mounted', async () => {
    await expect(askConfirm({ title: 'Delete?' })).resolves.toBe(false);
    await expect(showNotice({ title: 'Done.' })).resolves.toBeUndefined();
  });

  it('hands the request to the host and resolves with its answer', async () => {
    const seen: DialogRequest[] = [];
    unregister = registerDialogHost((r) => { seen.push(r); if (r.kind === 'confirm') r.resolve(true); else r.resolve(); });
    await expect(askConfirm({ title: 'Delete?', destructive: true })).resolves.toBe(true);
    await showNotice({ title: 'Done.', description: 'line 1\nline 2' });
    expect(seen.map((r) => [r.kind, r.options.title])).toEqual([['confirm', 'Delete?'], ['notice', 'Done.']]);
    expect(seen[0].kind === 'confirm' && seen[0].options.destructive).toBe(true);
  });

  it('forgets a host once it unregisters, but not a newer one', async () => {
    const first = registerDialogHost((r) => { if (r.kind === 'confirm') r.resolve(true); });
    unregister = registerDialogHost((r) => { if (r.kind === 'confirm') r.resolve(true); });
    first();
    await expect(askConfirm({ title: 'Still there?' })).resolves.toBe(true);
    unregister();
    unregister = null;
    await expect(askConfirm({ title: 'Gone?' })).resolves.toBe(false);
  });
});
