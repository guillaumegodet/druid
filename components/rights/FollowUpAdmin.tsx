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

const chipClass = 'pill inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-accent/20 dark:bg-accent/15 text-ink dark:text-[#f5f2ea]';

const RemoveButton: React.FC<{ label: string; disabled: boolean; onClick: () => void }> = ({ label, disabled, onClick }) => (
  <button type="button" className="hover:text-red-500 disabled:opacity-40" title={label} aria-label={label} disabled={disabled} onClick={onClick}>
    <X className="w-3 h-3" />
  </button>
);

export const FollowUpAdmin: React.FC = () => {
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

  const change = async (url: string, body: { username: string; structureId: number; role: FollowerRole }) => {
    setBusy(true);
    try {
      await call(url, body);
      await load();
      return true;
    } catch (err) {
      setError(apiErrorText(err));
      return false;
    } finally {
      setBusy(false);
    }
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

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-light dark:text-[#8f897c] leading-snug">
        <Trans>
          Name the correspondents who follow each lab on the « Mon suivi » page. The labs join their scope at their next login. The lab right derived from one's own directory record never names a correspondent.
        </Trans>
      </p>
      <ul className="text-xs text-muted-light dark:text-[#8f897c] flex flex-col gap-0.5">
        {ROLES.map((r) => <li key={r.key}><span className="font-semibold">{t(r.label)}</span> — {t(r.hint)}</li>)}
      </ul>

      <div className="glass-card p-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-light dark:text-[#8f897c]">
          <Trans>Login</Trans>
          <input className="input-soft !w-44 py-1.5 text-sm font-normal" value={username} onChange={(e) => setUsername(e.target.value)}
            placeholder={t`directory uid`} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-light dark:text-[#8f897c]">
          <Trans>Lab</Trans>
          <select className="input-soft !w-64 py-1.5 pr-7 text-sm font-normal cursor-pointer" value={structureId} onChange={(e) => setStructureId(e.target.value)}>
            <option value="">{t`Choose a lab`}</option>
            {(data?.labs ?? []).map((l) => <option key={l.structureId} value={l.structureId}>{l.name ? `${l.lab} — ${l.name}` : l.lab}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-light dark:text-[#8f897c]">
          <Trans>Role</Trans>
          <select className="input-soft !w-auto py-1.5 pr-7 text-sm font-normal cursor-pointer" value={role} onChange={(e) => setRole(e.target.value as FollowerRole)}>
            {ROLES.map((r) => <option key={r.key} value={r.key}>{t(r.label)}</option>)}
          </select>
        </label>
        <button type="button" className="btn-pill px-3 py-1.5 text-[13px] flex items-center gap-1.5"
          disabled={busy || !username.trim() || !structureId} onClick={() => void add()}>
          <Plus className="w-4 h-4" /> <Trans>Add</Trans>
        </button>
      </div>

      {error && (
        <div className="glass-card p-3 flex items-center gap-2 text-sm text-red-500">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      {!data && !error && <p className="text-sm text-muted-light dark:text-[#8f897c]"><Trans>Loading…</Trans></p>}

      {data && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setView('labs')}
              className={`btn-pill px-3 py-1.5 text-[13px] ${view === 'labs' ? 'bg-ink text-white dark:bg-accent dark:text-ink' : ''}`}>
              <Trans>By lab</Trans>
            </button>
            <button type="button" onClick={() => setView('people')}
              className={`btn-pill px-3 py-1.5 text-[13px] ${view === 'people' ? 'bg-ink text-white dark:bg-accent dark:text-ink' : ''}`}>
              <Trans>By person</Trans>
            </button>
            <span className={`text-sm ${missing ? 'text-amber-600 dark:text-amber-400' : 'text-muted-light dark:text-[#8f897c]'}`}>
              <Plural value={missing} _0="Every lab with staff has a correspondent." one="# lab with staff has no correspondent." other="# labs with staff have no correspondent." />
            </span>
            {view === 'labs' && (
              <label className="flex items-center gap-1.5 text-sm text-ink dark:text-[#f5f2ea]">
                <input type="checkbox" checked={onlyUnfollowed} onChange={(e) => setOnlyUnfollowed(e.target.checked)} />
                <Trans>Only labs without a correspondent</Trans>
              </label>
            )}
          </div>

          {view === 'labs' ? (
            <div className="glass-card p-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-light dark:text-[#8f897c]">
                    <th className="py-1 pr-3"><Trans>Lab</Trans></th>
                    <th className="py-1 pr-3 text-right"><Trans>Staff</Trans></th>
                    {ROLES.map((r) => <th key={r.key} className="py-1 pr-3">{t(r.label)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {shownLabs.map((l) => (
                    <tr key={l.structureId} className="border-t border-black/5 dark:border-white/10 align-top">
                      <td className="py-1.5 pr-3">
                        <span className="font-semibold text-ink dark:text-[#f5f2ea]">{l.lab}</span>
                        {l.name && <span className="block text-xs text-muted-light dark:text-[#8f897c]">{l.name}</span>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{l.members}</td>
                      {ROLES.map((r) => (
                        <td key={r.key} className="py-1.5 pr-3">
                          {l.followers[r.key].length === 0 ? (
                            <span className="text-muted-light dark:text-[#8f897c]">—</span>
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
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {people.length === 0 && (
                <p className="text-sm text-muted-light dark:text-[#8f897c]"><Trans>Nobody follows a lab yet.</Trans></p>
              )}
              {people.map(([u, rows]) => (
                <div key={u} className="glass-card p-3 flex flex-col gap-1.5">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-ink dark:text-[#f5f2ea]">{rows[0].personName || u}</span>
                    {rows[0].personName && <span className="text-xs text-muted-light dark:text-[#8f897c]">{u}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {rows.map((f) => (
                      <span key={`${f.structureId}-${f.role}`} className={chipClass} title={t`Named by ${f.addedBy}`}>
                        {f.lab ?? f.structureId} <span className="text-muted-light dark:text-[#8f897c]">·</span> {roleLabel(f.role)}
                        <RemoveButton label={t`Withdraw`} disabled={busy} onClick={() => void remove(f)} />
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
