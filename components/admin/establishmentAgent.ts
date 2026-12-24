/**
 * @file establishmentAgent.ts
 * @description « My institution » (Administration of a tenant) as seen by the assistant (lib/pageAgent.ts): members,
 * access requests, mail domains, API keys, export and deletion of the data. The e-mails of the accounts, the
 * sign-in links and the keys never go to the model: an account is found by the e-mail the user wrote, a key is typed
 * by the user in the form. Removing a member or keys and deleting the instance are only prepared.
 */
import { z } from 'zod';
import { t } from '@lingui/core/macro';
import { flashHighlight, pageAction, type PageAction, type PageSection } from '../../lib/pageAgent';

export type MemberRole = 'owner' | 'admin' | 'viewer' | 'lab';
interface Member { id: string; email: string; role: MemberRole; labScope: string[]; pending: boolean }
interface AccessRequest { id: string; email: string; createdAt: string }

export interface EstablishmentSectionDeps {
  /** The user manages the accounts (owner of an active instance); else everything is read-only. */
  owner: boolean;
  me: string;
  plan: string | null;
  status: string;
  seats: { used: number; allowed: number | null };
  members: Member[];
  requests: AccessRequest[];
  mailDomains: string[];
  roleLabel: Record<MemberRole, string>;
  /** Writes throw on failure; an invitation tells whether its e-mail left (else the screen shows the link). */
  invite: (email: string, role: MemberRole, labs: string[]) => Promise<{ sent: boolean }>;
  setRole: (id: string, role: MemberRole, labs: string[]) => Promise<void>;
  resend: (id: string) => Promise<{ sent: boolean }>;
  acceptRequest: (id: string) => Promise<{ sent: boolean }>;
  dismissRequest: (id: string) => Promise<void>;
  setMailDomains: (domains: string[]) => Promise<void>;
  /** Opens the confirmation window. */
  confirmRemove: (id: string) => void;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const emailParam = z.string().max(200).describe('E-mail the user wrote; ask for it, never guess it');
const labsParam = z.array(z.string().max(60)).max(40).optional().describe('Acronyms of the labs, for the role lab only');
const roleParam = z.enum(['owner', 'admin', 'viewer', 'lab']).describe('owner: everything; admin: writes in the directory; viewer: reads; lab: reads and writes its labs');

export function buildEstablishmentSection(deps: EstablishmentSectionDeps): PageSection {
  const full = deps.seats.allowed !== null && deps.seats.used >= deps.seats.allowed;
  const memberOf = (email: string) => {
    const found = deps.members.find((m) => same(m.email, email));
    if (!found) throw new Error('no member has this e-mail: ask the user to check it in the list');
    return found;
  };
  const requestOf = (email: string) => {
    const found = deps.requests.find((r) => same(r.email, email));
    if (!found) throw new Error('no access request from this e-mail: ask the user to check it in the list');
    return found;
  };
  const scopeOf = (role: MemberRole, labs: string[] | undefined) => {
    const scope = (labs ?? []).map((l) => l.trim()).filter(Boolean);
    if (role === 'lab' && !scope.length) throw new Error('the role lab needs at least one lab: ask which one');
    return role === 'lab' ? scope : [];
  };
  const seat = () => { if (full) throw new Error('every account of the plan is used'); };
  /** The last owner keeps the role, else nobody could manage the instance. */
  const notLastOwner = (m: Member) => {
    if (m.role === 'owner' && deps.members.filter((x) => x.role === 'owner').length <= 1) throw new Error('this is the last owner: name another one first');
  };
  const roleText = (role: MemberRole, labs: string[]) => deps.roleLabel[role] + (labs.length ? ` (${labs.join(', ')})` : '');
  const sent = (r: { sent: boolean }) => ({ email_sent: r.sent, ...(r.sent ? {} : { note: 'no e-mail could leave: the screen shows the link to hand over' }) });
  const domainsOf = (domains: string[]) => domains.map((d) => {
    const clean = d.trim().toLowerCase().replace(/^@/, '');
    if (!DOMAIN.test(clean)) throw new Error(`« ${d} » is not a mail domain (univ-exemple.fr)`);
    return clean;
  });

  const actions: PageAction[] = deps.owner ? [
    pageAction({
      name: 'invite_member',
      label: t`Invite a colleague`,
      description: 'Creates an account of the institution and sends the invitation by e-mail.',
      kind: 'write',
      params: z.object({ email: emailParam, role: roleParam, labs: labsParam }),
      check: ({ email, role, labs }) => {
        seat();
        if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new Error('this is not an e-mail');
        if (deps.members.some((m) => same(m.email, email))) throw new Error('already a member: change the role instead');
        scopeOf(role, labs);
      },
      preview: ({ email, role, labs }) => ({ items: [email.trim()], note: t`Role: ${roleText(role, scopeOf(role, labs))} — an e-mail is sent` }),
      run: async ({ email, role, labs }) => ({ output: { invited: true, ...sent(await deps.invite(email.trim(), role, scopeOf(role, labs))) } }),
    }),
    pageAction({
      name: 'set_member_role',
      label: t`Change the role of a member`,
      description: 'Changes the role of a member of the institution, and the labs of a lab account.',
      kind: 'write',
      params: z.object({ email: emailParam, role: roleParam, labs: labsParam }),
      check: ({ email, role, labs }) => {
        const m = memberOf(email);
        const scope = scopeOf(role, labs);
        if (role !== 'owner') notLastOwner(m);
        if (m.role === role && scope.join() === m.labScope.join()) throw new Error('the member already has this role');
      },
      preview: ({ email, role, labs }) => {
        const m = memberOf(email);
        return { changes: [{ field: m.email, before: roleText(m.role, m.labScope), after: roleText(role, scopeOf(role, labs)) }] };
      },
      run: async ({ email, role, labs }) => { await deps.setRole(memberOf(email).id, role, scopeOf(role, labs)); return { output: { role } }; },
    }),
    pageAction({
      name: 'resend_invitation',
      label: t`Send an invitation again`,
      description: 'Sends the invitation of a member who never signed in again.',
      kind: 'write',
      params: z.object({ email: emailParam }),
      check: ({ email }) => { if (!memberOf(email).pending) throw new Error('this member has already signed in'); },
      preview: ({ email }) => ({ items: [memberOf(email).email] }),
      run: async ({ email }) => ({ output: sent(await deps.resend(memberOf(email).id)) }),
    }),
    pageAction({
      name: 'answer_access_request',
      label: t`Answer an access request`,
      description: 'Invites as a reader the colleague who asked for an access, or dismisses the request.',
      kind: 'write',
      params: z.object({ email: emailParam, answer: z.enum(['invite', 'dismiss']) }),
      check: ({ email, answer }) => { requestOf(email); if (answer === 'invite') seat(); },
      preview: ({ email, answer }) => ({ items: [requestOf(email).email], note: answer === 'invite' ? t`Invite as reader` : t`Dismiss` }),
      run: async ({ email, answer }) => {
        const { id } = requestOf(email);
        if (answer === 'dismiss') { await deps.dismissRequest(id); return { output: { dismissed: true } }; }
        return { output: { invited: true, ...sent(await deps.acceptRequest(id)) } };
      },
    }),
    pageAction({
      name: 'set_mail_domains',
      label: t`Mail domains of the institution`,
      description: 'Replaces the list of the mail domains whose addresses may ask for an access.',
      kind: 'write',
      params: z.object({ domains: z.array(z.string().max(100)).max(20).describe('The whole list') }),
      check: ({ domains }) => { domainsOf(domains); },
      preview: ({ domains }) => ({ changes: [{ field: t`Mail domains of the institution`, before: deps.mailDomains.join(', ') || '—', after: domainsOf(domains).join(', ') || '—' }] }),
      run: async ({ domains }) => { await deps.setMailDomains(domainsOf(domains)); return { output: { domains: domainsOf(domains) } }; },
    }),
    pageAction({
      name: 'prepare_remove_member',
      label: t`Prepare the removal of a member`,
      description: 'Asks the user to confirm the removal of a member; their sessions are closed at once.',
      kind: 'prepare',
      params: z.object({ email: emailParam }),
      run: ({ email }) => {
        const m = memberOf(email);
        if (same(m.email, deps.me)) throw new Error('the user cannot remove their own account');
        notLastOwner(m);
        deps.confirmRemove(m.id);
        return { output: { confirming: 'removal of the member' } };
      },
    }),
  ] : [];
  return {
    id: 'establishment',
    getContext: () => ({
      plan: deps.plan, status: deps.status, accounts: deps.seats, may_manage: deps.owner,
      members: { total: deps.members.length, never_signed_in: deps.members.filter((m) => m.pending).length },
      access_requests: { total: deps.requests.length, received: deps.requests.slice(0, 10).map((r) => r.createdAt.slice(0, 10)) },
      mail_domains: deps.mailDomains,
      note: 'The e-mails of the accounts are not given to you: the user sees them on the screen.',
    }),
    actions,
  };
}

// ── API keys ─────────────────────────────────────────────────────────────────

export type KeyGroup = 'llm' | 'scopus';

export interface ApiKeysSectionDeps {
  /** The user may change the keys. */
  canWrite: boolean;
  /** Per service: whether a key is stored, and the code of its last test. */
  groups: Record<KeyGroup, { configured: boolean; lastTest: string | null }>;
  model: { apiBase: string; model: string };
  setModel: (value: { apiBase: string; model: string }) => void;
  /** Tests the stored key again; resolves to the code of the outcome, throws on failure. */
  test: (group: KeyGroup) => Promise<string>;
  confirmRemove: (group: KeyGroup) => void;
}

export function buildApiKeysSection(deps: ApiKeysSectionDeps): PageSection {
  const service = z.enum(['language_model', 'elsevier']);
  const groupOf = (s: z.infer<typeof service>): KeyGroup => (s === 'elsevier' ? 'scopus' : 'llm');
  const stored = (s: z.infer<typeof service>) => {
    if (!deps.groups[groupOf(s)].configured) throw new Error('no key is stored for this service');
    return groupOf(s);
  };
  const label = (s: z.infer<typeof service>) => (s === 'elsevier' ? t`Elsevier (Scopus alignment)` : t`Language model (OpenAI-compatible service)`);
  return {
    id: 'api_keys',
    getContext: () => ({
      language_model: deps.groups.llm, elsevier: deps.groups.scopus,
      note: 'Never ask for a key and never repeat one: the user types it in the form.',
    }),
    actions: deps.canWrite ? [
      pageAction({
        name: 'fill_language_model',
        label: t`Fill in the language model`,
        description: 'Fills in the address and the model of the language model service. The user types the key, then clicks « Test and save ».',
        kind: 'prefill',
        params: z.object({ api_base: z.string().max(300).optional().describe('https://…/v1'), model: z.string().max(200).optional() }),
        run: ({ api_base, model }) => {
          if (!api_base && !model) throw new Error('nothing to fill: give the address or the model');
          if (api_base && !/^https:\/\/\S+$/i.test(api_base.trim())) throw new Error('the address starts with https://');
          const before = deps.model;
          deps.setModel({ apiBase: api_base?.trim() ?? before.apiBase, model: model?.trim() ?? before.model });
          flashHighlight('[data-agent-target="llm-keys"]');
          return { output: { filled: true, saved: false }, change: t`language model filled in — not saved`, undo: () => deps.setModel(before) };
        },
      }),
      pageAction({
        name: 'test_api_keys',
        label: t`Test the keys again`,
        description: 'Tests the stored keys of a service again.',
        kind: 'job',
        params: z.object({ service }),
        check: ({ service: s }) => { stored(s); },
        preview: ({ service: s }) => ({ items: [label(s)], cost: t`One request to the service` }),
        run: async ({ service: s }) => ({ output: { result: await deps.test(stored(s)) } }),
      }),
      pageAction({
        name: 'prepare_remove_api_keys',
        label: t`Prepare the removal of keys`,
        description: 'Asks the user to confirm the removal of the stored keys of a service; the features that use them stop at once.',
        kind: 'prepare',
        params: z.object({ service }),
        run: ({ service: s }) => { deps.confirmRemove(stored(s)); return { output: { confirming: s } }; },
      }),
    ] : [],
  };
}

// ── Export and deletion of the data ──────────────────────────────────────────

export interface DataLifecycleSectionDeps {
  exports: { status: string; createdAt: string; available: boolean }[];
  /** Day of the planned deletion, if any. */
  deletionOn: string | null;
  /** Starts an export; throws on failure. */
  startExport: () => Promise<void>;
  /** Unfolds the deletion form, empty: the user types the name of the instance and confirms. */
  openDeletion: () => void;
  confirmCancelDeletion: () => void;
}

export function buildDataLifecycleSection(deps: DataLifecycleSectionDeps): PageSection {
  const live = () => deps.exports.some((e) => e.status === 'queued' || e.status === 'running');
  return {
    id: 'data_lifecycle',
    getContext: () => ({
      exports: deps.exports.slice(0, 5).map(({ status, createdAt, available }) => ({ status, asked: createdAt.slice(0, 10), downloadable: available })),
      deletion_planned_on: deps.deletionOn,
    }),
    actions: [
      pageAction({
        name: 'start_data_export',
        label: t`Prepare an export`,
        description: 'Prepares the archive of all the data of the institution; the user downloads it from the screen once ready.',
        kind: 'job',
        params: z.object({}),
        check: () => { if (live()) throw new Error('an export is already being prepared'); },
        preview: () => ({ cost: t`One archive: database, dashboards and accounts`, note: t`Kept for 7 days` }),
        run: async () => { await deps.startExport(); return { output: { started: true } }; },
      }),
      deps.deletionOn ? pageAction({
        name: 'prepare_cancel_deletion',
        label: t`Prepare the cancellation of the deletion`,
        description: 'Asks the user to confirm that the planned deletion of this Druid is cancelled.',
        kind: 'prepare',
        params: z.object({}),
        run: () => { deps.confirmCancelDeletion(); return { output: { confirming: 'cancellation of the deletion' } }; },
      }) : pageAction({
        name: 'prepare_instance_deletion',
        label: t`Prepare the deletion of this Druid`,
        description: 'Unfolds the form that asks for the deletion of this Druid and of all its data. The user reads it, types the name of the instance and confirms; you cannot do it.',
        kind: 'prepare',
        params: z.object({}),
        run: () => {
          deps.openDeletion();
          flashHighlight('[data-agent-target="instance-deletion"]');
          return { output: { opened: 'deletion form, empty' } };
        },
      }),
    ],
  };
}
