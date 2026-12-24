import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Globe, Inbox, Loader2, Mail, RefreshCw, Send, Sparkles, Trash2, UserPlus, Users, X } from 'lucide-react';
import { QuoteDialog } from '../saas/PlanOffer';
import { ClientKeys } from './ClientKeys';
import { DataLifecycle, type DeletionView } from './DataLifecycle';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { apiErrorText } from '../../lib/apiErrors';
import { fmtDate } from '../../lib/format';
import { hasCapability } from '../../lib/auth';
import { usePageSection } from '../../hooks/usePageAgent';
import { buildEstablishmentSection, type MemberRole as Role } from './establishmentAgent';
import { askConfirm, askText } from '../../lib/confirm';
import { Tooltip } from '../ui/tooltip';
import { Card } from '../ui/card';
import { fieldClass } from '../ui/fieldStyles';
import { cn } from '../../lib/utils';
import { buttonVariants } from '../ui/button';

/**
 * « My institution » tab of the Administration page on a tenant (docs/domaines/saas.md):
 * the plan and its seats, the members (invite, role, remove), the access requests of colleagues, the mail domains, the
 * API keys of the institution (lot 6 a-2, components/admin/ClientKeys.tsx), the export and the deletion of the data (lot 6 a-3,
 * components/admin/DataLifecycle.tsx — owners only, also on a suspended tenant).
 * The owners write, the admins read. API: functions/api/tenant, rules in lib/saas/members.ts.
 */

interface MemberView { id: string; email: string; role: Role; labScope: string[]; invitedBy: string | null; createdAt: string; lastLoginAt: string | null; pending: boolean }
interface AccessRequestView { id: string; email: string; note: string | null; createdAt: string }
interface PlanView { code: string; label: string; seats: number | null; historyYears: number | null; refresh: string }
interface TenantView {
  slug: string; label: string; status: string;
  plan: PlanView | null; plans: PlanView[];
  seats: { used: number; allowed: number | null };
  members: MemberView[]; accessRequests: AccessRequestView[]; mailDomains: string[];
  deletion: DeletionView | null;
  me: { email: string; role: Role };
}

const ROLES: Role[] = ['owner', 'admin', 'viewer', 'lab'];
const inputCls = cn(fieldClass, 'py-1.5 text-sm font-normal');
const btnDark = buttonVariants({ variant: 'primary', size: 'sm' });
const btnLight = 'inline-flex items-center gap-1 h-7 px-3 rounded-full text-[11.5px] font-semibold bg-white/70 dark:bg-white/10 border border-ink/10 dark:border-white/15 text-foreground hover:bg-white dark:hover:bg-white/15 disabled:opacity-50';

const send = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`/api/tenant${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
};

const labsOf = (text: string) => text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

export const EstablishmentAdmin: React.FC = () => {
  const { t } = useLingui();
  const [data, setData] = useState<TenantView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [labs, setLabs] = useState('');
  const [domains, setDomains] = useState('');
  const [quoteOpen, setQuoteOpen] = useState(false);

  const roleLabel: Record<Role, string> = { owner: t`Owner`, admin: t`Administrator`, viewer: t`Reader`, lab: t`Lab account` };
  const roleHint: Record<Role, string> = {
    owner: t`Everything, including the accounts and the plan`,
    admin: t`Writes in the directory, runs the alignments and the dashboards`,
    viewer: t`Reads everything, writes nothing`,
    lab: t`Reads and writes its labs only`,
  };

  const load = async () => {
    try {
      const d = await send('GET', '') as TenantView;
      setData(d); setDomains(d.mailDomains.join(', ')); setError(null);
    } catch (e) { setError(apiErrorText(e) || String(e)); }
  };
  useEffect(() => { load(); }, []);

  /** Runs a write, shows its outcome, reloads; true when it succeeded. */
  const act = async (fn: () => Promise<unknown>, ok?: (r: any) => string | null): Promise<boolean> => {
    setBusy(true); setNotice(null); setError(null);
    try { const r = await fn(); setNotice(ok ? ok(r) : null); await load(); return true; } catch (e) { setError(apiErrorText(e) || String(e)); return false; } finally { setBusy(false); }
  };
  /** What the invitation call says: e-mail sent, or the link to hand over when no e-mail could leave. */
  const invited = (who: string) => (r: { sent?: boolean; loginUrl?: string }) =>
    r.sent ? t`Invitation sent to ${who}.` : t`${who} is a member; no e-mail could be sent — send them this link: ${r.loginUrl ?? ''}`;

  const removeMember = async (m: MemberView) => {
    if (await askConfirm({ title: t`Remove ${m.email} from this Druid? Their sessions are closed at once.`, confirmLabel: t`Remove`, destructive: true })) act(() => send('DELETE', `/members/${m.id}`));
  };
  const owner = data?.me.role === 'owner' && data.status === 'active';
  /** A write of the assistant: the list is read again, a failure goes back to it. */
  const write = async (method: string, path: string, body?: unknown, invitee?: string): Promise<{ sent: boolean }> => {
    setBusy(true); setNotice(null); setError(null);
    try {
      const r = await send(method, path, body);
      if (invitee) setNotice(invited(invitee)(r));
      await load();
      return { sent: !!r.sent };
    } finally { setBusy(false); }
  };
  const emailOf = (list: { id: string; email: string }[] | undefined, id: string) => list?.find((x) => x.id === id)?.email;
  usePageSection(hasCapability('HAS_PAGE_CHAT') && data ? buildEstablishmentSection({
    owner, me: data.me.email, plan: data.plan?.label ?? null, status: data.status, seats: data.seats,
    members: data.members, requests: data.accessRequests, mailDomains: data.mailDomains, roleLabel,
    invite: (who, nextRole, labScope) => write('POST', '/members', { email: who, role: nextRole, labScope }, who),
    setRole: async (id, nextRole, labScope) => { await write('PATCH', `/members/${id}`, { role: nextRole, labScope }); },
    resend: (id) => write('POST', `/members/${id}/resend`, undefined, emailOf(data.members, id)),
    acceptRequest: (id) => write('POST', `/access-requests/${id}/accept`, { role: 'viewer' }, emailOf(data.accessRequests, id)),
    dismissRequest: async (id) => { await write('POST', `/access-requests/${id}/dismiss`); },
    setMailDomains: async (mailDomains) => { await write('PUT', '/mail-domains', { mailDomains }); },
    confirmRemove: (id) => { const m = data.members.find((x) => x.id === id); if (m) void removeMember(m); },
  }) : null);

  if (!data) {
    return (
      <div className="flex items-center gap-2 text-[13px] text-foreground-secondary py-10 justify-center">
        {error ? <><AlertCircle className="w-4 h-4 text-destructive" /> {error}</> : <><RefreshCw className="w-4 h-4 animate-spin" /> <Trans>Loading…</Trans></>}
      </div>
    );
  }
  const full = data.seats.allowed !== null && data.seats.used >= data.seats.allowed;
  const otherOwners = data.members.filter((m) => m.role === 'owner').length;

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      {/* ── Plan and seats ─────────────────────────────────────────────── */}
      <Card className="p-4 flex flex-wrap items-center gap-x-8 gap-y-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground-secondary"><Trans>Plan</Trans></div>
          <div className="font-disp font-bold text-lg text-foreground">{data.plan?.label ?? '—'}</div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground-secondary"><Trans>Accounts</Trans></div>
          <div className={`font-disp font-bold text-lg ${full ? 'text-destructive' : 'text-foreground'}`}>
            {data.seats.allowed === null ? t`${data.seats.used} (unlimited)` : `${data.seats.used} / ${data.seats.allowed}`}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-foreground-secondary"><Trans>Publication history</Trans></div>
          <div className="font-disp font-bold text-lg text-foreground">{data.plan?.historyYears ? t`${data.plan.historyYears} years` : t`Complete`}</div>
        </div>
        {data.plan?.code !== 'complete' && (
          <button type="button" onClick={() => setQuoteOpen(true)} className={`${btnDark} ml-auto`}>
            <Sparkles className="w-3.5 h-3.5" /> <Trans>Request a quote</Trans>
          </button>
        )}
        {full && (
          <p className="basis-full text-[12px] text-foreground-secondary">
            <Trans>Every account of the plan is used. The Team and Complete plans add accounts: request a quote.</Trans>
          </p>
        )}
        {data.deletion ? (
          <p className="basis-full text-[12px] font-semibold text-destructive"><Trans>This Druid will be deleted on {fmtDate(data.deletion.deleteAfter)}: until then it can be read, nothing can be changed.</Trans></p>
        ) : data.status !== 'active' && (
          <p className="basis-full text-[12px] font-semibold text-warning"><Trans>This Druid is suspended: it can be read, nothing can be changed.</Trans></p>
        )}
      </Card>

      {(error || notice) && (
        <div className={`flex items-start gap-2 text-[13px] ${error ? 'text-destructive' : 'text-success'}`}>
          {error ? <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
          <span className="break-all">{error || notice}</span>
        </div>
      )}

      {/* ── Access requests ────────────────────────────────────────────── */}
      {data.accessRequests.length > 0 && (
        <Card className="p-4 flex flex-col gap-3">
          <h4 className="font-disp font-semibold text-[14px] text-foreground flex items-center gap-2">
            <Inbox className="w-4 h-4" /> <Trans>Access requests ({data.accessRequests.length})</Trans>
          </h4>
          {data.accessRequests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="font-semibold text-foreground">{r.email}</span>
              <span className="text-[11.5px] text-muted-foreground">{fmtDate(r.createdAt)}</span>
              <div className="flex-1" />
              {owner && (
                <>
                  <button type="button" className={btnLight} disabled={busy || full} title={full ? t`Every account of the plan is used` : undefined}
                    onClick={() => act(() => send('POST', `/access-requests/${r.id}/accept`, { role: 'viewer' }), invited(r.email))}>
                    <UserPlus className="w-3.5 h-3.5" /> <Trans>Invite as reader</Trans>
                  </button>
                  <button type="button" className={btnLight} disabled={busy} onClick={() => act(() => send('POST', `/access-requests/${r.id}/dismiss`))}>
                    <X className="w-3.5 h-3.5" /> <Trans>Dismiss</Trans>
                  </button>
                </>
              )}
            </div>
          ))}
        </Card>
      )}

      {/* ── Members ────────────────────────────────────────────────────── */}
      <Card className="p-4 flex flex-col gap-3">
        <h4 className="font-disp font-semibold text-[14px] text-foreground flex items-center gap-2">
          <Users className="w-4 h-4" /> <Trans>Members ({data.members.length})</Trans>
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-foreground-secondary border-b border-white/60 dark:border-white/10">
                <th className="py-1.5 pr-3 font-semibold"><Trans>E-mail</Trans></th>
                <th className="py-1.5 pr-3 font-semibold"><Trans>Role</Trans></th>
                <th className="py-1.5 pr-3 font-semibold"><Trans>Labs</Trans></th>
                <th className="py-1.5 pr-3 font-semibold"><Trans>Last sign-in</Trans></th>
                <th className="py-1.5 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {data.members.map((m) => {
                const lastOwner = m.role === 'owner' && otherOwners <= 1;
                return (
                  <tr key={m.id} className="border-b border-white/40 dark:border-white/5 align-middle">
                    <td className="py-1.5 pr-3 font-semibold text-foreground">{m.email}{m.email === data.me.email && <span className="ml-1 text-muted-foreground font-normal">(<Trans>you</Trans>)</span>}</td>
                    <td className="py-1.5 pr-3">
                      {owner && !lastOwner ? (
                        <select className={`${inputCls} !w-auto`} value={m.role} disabled={busy} aria-label={t`Role of ${m.email}`}
                          onChange={async (e) => {
                            const next = e.target.value as Role;
                            const scope = next === 'lab' ? labsOf(await askText({
                              title: t`Labs of ${m.email}`,
                              label: t`Labs of this account (acronyms, separated by commas)`,
                              initial: m.labScope.join(', '),
                              required: true,
                            }) || '') : [];
                            if (next === 'lab' && !scope.length) return;
                            act(() => send('PATCH', `/members/${m.id}`, { role: next, labScope: scope }));
                          }}>
                          {ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
                        </select>
                      ) : roleLabel[m.role]}
                    </td>
                    <td className="py-1.5 pr-3 text-foreground-secondary">{m.role === 'lab' ? m.labScope.join(', ') : '—'}</td>
                    <td className="py-1.5 pr-3 text-foreground-secondary">{m.pending ? <span className="font-semibold text-warning"><Trans>Invited, never signed in</Trans></span> : fmtDate(m.lastLoginAt)}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">
                      {owner && m.pending && (
                        <button type="button" className={btnLight} disabled={busy} onClick={() => act(() => send('POST', `/members/${m.id}/resend`), invited(m.email))}>
                          <Send className="w-3.5 h-3.5" /> <Trans>Resend</Trans>
                        </button>
                      )}
                      {owner && !lastOwner && m.email !== data.me.email && (
                        <Tooltip label={t`Remove ${m.email}`}><button type="button" className={`${btnLight} ml-1`} disabled={busy} aria-label={t`Remove ${m.email}`}
                          onClick={() => void removeMember(m)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button></Tooltip>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {owner && (
          <form className="flex flex-wrap items-end gap-2 pt-2 border-t border-white/60 dark:border-white/10"
            onSubmit={(e) => {
              e.preventDefault();
              const who = email.trim();
              act(() => send('POST', '/members', { email: who, role, labScope: role === 'lab' ? labsOf(labs) : [] }), invited(who)).then((done) => { if (done) { setEmail(''); setLabs(''); } });
            }}>
            <label className="flex flex-col gap-1 text-[11.5px] font-semibold text-foreground-secondary">
              <Trans>Invite a colleague</Trans>
              <input type="email" required className={`${inputCls} w-64`} value={email} placeholder="prenom.nom@example.org" onChange={(e) => setEmail(e.target.value)} disabled={full} title={full ? t`Every account of the plan is used` : undefined} />
            </label>
            <label className="flex flex-col gap-1 text-[11.5px] font-semibold text-foreground-secondary">
              <Trans>Role</Trans>
              <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={full} title={roleHint[role]}>
                {ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
              </select>
            </label>
            {role === 'lab' && (
              <label className="flex flex-col gap-1 text-[11.5px] font-semibold text-foreground-secondary">
                <Trans>Labs (acronyms)</Trans>
                <input className={`${inputCls} w-48`} value={labs} placeholder="LS2N, GeM" onChange={(e) => setLabs(e.target.value)} required />
              </label>
            )}
            <button type="submit" className={btnDark} disabled={busy || full || !email.trim()}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />} <Trans>Invite</Trans>
            </button>
            {full ? (
              <p className="basis-full flex flex-wrap items-center gap-2 text-[12px] font-semibold text-warning">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <Plural value={data.seats.allowed ?? 0} one="Your plan includes # account, already used: no colleague can be invited." other="Your plan includes # accounts, all used: no colleague can be invited." />
                {data.plan?.code !== 'complete' && (
                  <button type="button" onClick={() => setQuoteOpen(true)} className={btnLight}>
                    <Sparkles className="w-3.5 h-3.5" /> <Trans>Request a quote</Trans>
                  </button>
                )}
              </p>
            ) : (
              <p className="basis-full text-[11.5px] text-muted-foreground">{roleHint[role]}</p>
            )}
          </form>
        )}
      </Card>

      {quoteOpen && <QuoteDialog onClose={() => setQuoteOpen(false)} plan={data.plan?.code === 'trial' ? 'team' : 'complete'} />}

      {/* ── Mail domains ───────────────────────────────────────────────── */}
      <Card className="p-4 flex flex-col gap-3">
        <h4 className="font-disp font-semibold text-[14px] text-foreground flex items-center gap-2">
          <Globe className="w-4 h-4" /> <Trans>Mail domains of the institution</Trans>
        </h4>
        <p className="text-[11.5px] text-foreground-secondary -mt-1">
          <Trans>A colleague with an address of these domains who asks for a sign-in link without an account sends you an access request (you receive an e-mail).</Trans>
        </p>
        {owner ? (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); act(() => send('PUT', '/mail-domains', { mailDomains: labsOf(domains) }), () => t`Mail domains saved.`); }}>
            <input className={`${inputCls} w-96`} value={domains} placeholder="univ-exemple.fr, etu.univ-exemple.fr" onChange={(e) => setDomains(e.target.value)} aria-label={t`Mail domains of the institution`} />
            <button type="submit" className={btnDark} disabled={busy}><Trans>Save</Trans></button>
          </form>
        ) : (
          <p className="text-[13px] text-foreground">{data.mailDomains.join(', ') || '—'}</p>
        )}
      </Card>

      {/* ── API keys of the institution (lot 6 a-2) ────────────────────── */}
      <ClientKeys owner={owner} />

      {/* ── Export and deletion (lot 6 a-3) ────────────────────────────── */}
      {data.me.role === 'owner' && <DataLifecycle slug={data.slug} deletion={data.deletion ?? null} />}
    </div>
  );
};
