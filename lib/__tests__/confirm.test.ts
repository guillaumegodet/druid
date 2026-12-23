import { afterEach, describe, expect, it } from 'vitest';
import { askConfirm, askText, registerDialogHost, showNotice, type DialogRequest } from '../confirm';

describe('askConfirm / showNotice', () => {
  let unregister: (() => void) | null = null;
  afterEach(() => { unregister?.(); unregister = null; });

  it('answers « no » when no host is mounted', async () => {
    await expect(askConfirm({ title: 'Delete?' })).resolves.toBe(false);
    await expect(showNotice({ title: 'Done.' })).resolves.toBeUndefined();
    await expect(askText({ title: 'Note?', label: 'Note' })).resolves.toBeNull();
  });

  it('asks for a text and resolves with the answer of the host', async () => {
    const seen: DialogRequest[] = [];
    unregister = registerDialogHost((r) => {
      seen.push(r);
      if (r.kind === 'text') r.resolve(r.options.initial === 'cancel' ? null : 'LS2N, IMN');
    });
    await expect(askText({ title: 'Labs?', label: 'Labs', initial: 'LS2N', required: true })).resolves.toBe('LS2N, IMN');
    await expect(askText({ title: 'Labs?', label: 'Labs', initial: 'cancel' })).resolves.toBeNull();
    expect(seen[0]).toMatchObject({ kind: 'text', options: { label: 'Labs', initial: 'LS2N', required: true } });
  });

  it('hands the request to the host and resolves with its answer', async () => {
    const seen: DialogRequest[] = [];
    unregister = registerDialogHost((r) => { seen.push(r); if (r.kind === 'confirm') r.resolve(true); else if (r.kind === 'notice') r.resolve(); });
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
