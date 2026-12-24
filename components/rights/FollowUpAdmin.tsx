// « Lab follow-up » sub-tab of Administration › Access rights (super admin, capability HAS_FOLLOW_UP): the follow-up
// portfolio of the « Mon suivi » page (lib/labFollowers.ts, routes /api/admin/follow-up of server.cjs). A super admin
// names the correspondents of each lab, per role; the labs join the person's scope at their next login.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Plus, X } from 'lucide-react';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { apiErrorText, translateApiError } from '../../lib/apiErrors';
import type { FollowableLab, FollowerRole, LabFollowerRow } from '../../lib/labFollowers';
import type { Researcher } from '../../types';
import { hasCapability } from '../../lib/auth';
import { askConfirm } from '../../lib/confirm';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildLabFollowersSection } from './rightsAgent';
import { Checkbox } from '../ui/checkbox';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';

const ROLES: { key: FollowerRole; label: MessageDescriptor; hint: MessageDescriptor }[] = [
  { key: 'management', label: msg`Management`, hint: msg`Arrivals, departures and records of the lab (administrative manager).` },
  { key: 'identifiers', label: msg`Identifiers`, hint: msg`Researcher identifiers and alignment (HAL correspondent of the library).` },
];

interface FollowUpData {
  followers: LabFollowerRow[];
  labs: FollowableLab[];
}

const call = async (url: string, body?: unknown) => {
  const res = await fetch(url, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(translateApiError(data.error || `HTTP ${res.status}`));
  return data;
};

/** Labs without any correspondent, among those with current staff. */
const unfollowedLabs = (labs: FollowableLab[]): FollowableLab[] =>
  labs.filter((l) => l.members > 0 && ROLES.every((r) => l.followers[r.key].length === 0));

const chipClass = 'pill inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-accent/20 dark:bg-accent/15 text-foreground';

const RemoveButton: React.FC<{ label: string; disabled: boolean; onClick: () => void }> = ({ label, disabled, onClick }) => (
  <button type="button" className="hover:text-destructive disabled:opacity-40" title={label} aria-label={label} disabled={disabled} onClick={onClick}>
    <X className="w-3 h-3" />
  </button>
);

export const FollowUpAdmin: React.FC<{ researchers: Researcher[] }> = ({ researchers }) => {
  const { t } = useLingui();
  const [data, setData] = useState<FollowUpData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'labs' | 'people'>('labs');
  const [onlyUnfollowed, setOnlyUnfollowed] = useState(false);
  const [username, setUsername] = useState('');
  const [structureId, setStructureId] = useState('');
  const [role, setRole] = useState<FollowerRole>('management');

  const load = useCallback(async () => {
    try {
      setData(await call('/api/admin/follow-up'));
      setError(null);
    } catch (err) {
      setError(apiErrorText(err));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  type Naming = { username: string; structureId: number; role: FollowerRole };
  /** Names or withdraws a correspondent, then reads the portfolio again; throws on failure. */
  const post = async (url: string, body: Naming) => {
    setBusy(true);
    try {
      await call(url, body);
      await load();
    } finally {
      setBusy(false);
    }
  };
  const change = async (url: string, body: Naming) => {
    try { await post(url, body); return true; } catch (err) { setError(apiErrorText(err)); return false; }
  };
  const add = async () => {
    if (!username.trim() || !structureId) return;
    if (await change('/api/admin/follow-up', { username: username.trim(), structureId: Number(structureId), role })) setUsername('');
  };
  const remove = (f: { username: string; structureId: number; role: FollowerRole }) =>
    change('/api/admin/follow-up/remove', { username: f.username, structureId: f.structureId, role: f.role });

  const names = useMemo(() => new Map((data?.followers ?? []).map((f) => [f.username, f.personName])), [data]);
  const shownLabs = useMemo(() => {
    const labs = (data?.labs ?? []).filter((l) => l.members > 0 || ROLES.some((r) => l.followers[r.key].length > 0));
    return onlyUnfollowed ? unfollowedLabs(labs) : labs;
  }, [data, onlyUnfollowed]);
  const people = useMemo(() => {
    const byUser = new Map<string, LabFollowerRow[]>();
    for (const f of data?.followers ?? []) {
      if (!byUser.has(f.username)) byUser.set(f.username, []);
      byUser.get(f.username)!.push(f);
    }
    return [...byUser.entries()];
  }, [data]);
  const roleLabel = (r: FollowerRole) => t(ROLES.find((x) => x.key === r)!.label);
  const missing = data ? unfollowedLabs(data.labs).length : 0;
  usePageSection(hasCapability('HAS_PAGE_CHAT') && data ? buildLabFollowersSection({
    followers: data.followers, labs: data.labs, withoutFollower: unfollowedLabs(data.labs).map((l) => l.lab), researchers,
    roles: ROLES.map((r) => ({ key: r.key, label: t(r.label) })),
    view, onlyUnfollowed,
    show: (nextView, only) => { setView(nextView); setOnlyUnfollowed(only); },
    add: (naming) => post('/api/admin/follow-up', naming),
    confirmRemove: async (f) => {
      const who = f.personName || f.username;
      const lab = f.lab ?? String(f.structureId);
      if (await askConfirm({ title: t`Withdraw ${who} as correspondent of ${lab} (${roleLabel(f.role)})?`, confirmLabel: t`Withdraw`, destructive: true })) void remove(f);
    },
  }) : null);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground leading-snug">
        <Trans>
          Name the correspondents who follow each lab on the « Mon suivi » page. The labs join their scope at their next login. The lab right derived from one's own directory record never names a correspondent.
        </Trans>
      </p>
      <ul className="text-xs text-muted-foreground flex flex-col gap-0.5">
        {ROLES.map((r) => <li key={r.key}><span className="font-semibold">{t(r.label)}</span> — {t(r.hint)}</li>)}
      </ul>

      <Card className="p-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          <Trans>Login</Trans>
          <Input className="w-44 py-1.5 text-sm font-normal" value={username} onChange={(e) => setUsername(e.target.value)}
            placeholder={t`directory uid`} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          <Trans>Lab</Trans>
          <NativeSelect className="w-64 py-1.5 pr-7 text-sm font-normal cursor-pointer" value={structureId} onChange={(e) => setStructureId(e.target.value)}>
            <option value="">{t`Choose a lab`}</option>
            {(data?.labs ?? []).map((l) => <option key={l.structureId} value={l.structureId}>{l.name ? `${l.lab} — ${l.name}` : l.lab}</option>)}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          <Trans>Role</Trans>
          <NativeSelect className="w-auto py-1.5 pr-7 text-sm font-normal cursor-pointer" value={role} onChange={(e) => setRole(e.target.value as FollowerRole)}>
            {ROLES.map((r) => <option key={r.key} value={r.key}>{t(r.label)}</option>)}
          </NativeSelect>
        </label>
        <Button size="lg" className="px-3 text-[13px] gap-1.5"
          disabled={busy || !username.trim() || !structureId} onClick={() => void add()}>
          <Plus className="w-4 h-4" /> <Trans>Add</Trans>
        </Button>
      </Card>

      {error && (
        <Card className="p-3 flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </Card>
      )}
      {!data && !error && <p className="text-sm text-muted-foreground"><Trans>Loading…</Trans></p>}

      {data && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="lg" variant={view === 'labs' ? 'primary' : 'default'} aria-pressed={view === 'labs'} onClick={() => setView('labs')}
              className="px-3 text-[13px]">
              <Trans>By lab</Trans>
            </Button>
            <Button size="lg" variant={view === 'people' ? 'primary' : 'default'} aria-pressed={view === 'people'} onClick={() => setView('people')}
              className="px-3 text-[13px]">
              <Trans>By person</Trans>
            </Button>
            <span className={`text-sm ${missing ? 'text-warning' : 'text-muted-foreground'}`}>
              <Plural value={missing} _0="Every lab with staff has a correspondent." one="# lab with staff has no correspondent." other="# labs with staff have no correspondent." />
            </span>
            {view === 'labs' && (
              <label className="flex items-center gap-1.5 text-sm text-foreground">
                <Checkbox checked={onlyUnfollowed} onCheckedChange={(checked) => setOnlyUnfollowed(checked)} />
                <Trans>Only labs without a correspondent</Trans>
              </label>
            )}
          </div>

          {view === 'labs' ? (
            <Card className="p-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-3"><Trans>Lab</Trans></th>
                    <th className="py-1 pr-3 text-right"><Trans>Staff</Trans></th>
                    {ROLES.map((r) => <th key={r.key} className="py-1 pr-3">{t(r.label)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {shownLabs.map((l) => (
                    <tr key={l.structureId} className="border-t border-black/5 dark:border-white/10 align-top">
                      <td className="py-1.5 pr-3">
                        <span className="font-semibold text-foreground">{l.lab}</span>
                        {l.name && <span className="block text-xs text-muted-foreground">{l.name}</span>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{l.members}</td>
                      {ROLES.map((r) => (
                        <td key={r.key} className="py-1.5 pr-3">
                          {l.followers[r.key].length === 0 ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {l.followers[r.key].map((u) => (
                                <span key={u} className={chipClass} title={u}>
                                  {names.get(u) || u}
                                  <RemoveButton label={t`Withdraw`} disabled={busy}
                                    onClick={() => void remove({ username: u, structureId: l.structureId, role: r.key })} />
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : (
            <div className="flex flex-col gap-2">
              {people.length === 0 && (
                <p className="text-sm text-muted-foreground"><Trans>Nobody follows a lab yet.</Trans></p>
              )}
              {people.map(([u, rows]) => (
                <Card key={u} className="p-3 flex flex-col gap-1.5">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-foreground">{rows[0].personName || u}</span>
                    {rows[0].personName && <span className="text-xs text-muted-foreground">{u}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {rows.map((f) => (
                      <span key={`${f.structureId}-${f.role}`} className={chipClass} title={t`Named by ${f.addedBy}`}>
                        {f.lab ?? f.structureId} <span className="text-muted-foreground">·</span> {roleLabel(f.role)}
                        <RemoveButton label={t`Withdraw`} disabled={busy} onClick={() => void remove(f)} />
                      </span>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
