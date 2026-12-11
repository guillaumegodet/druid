// Summary of the « Mon suivi » page (docs/domaines/taches-doublons.md): for each lab followed, the number of actions per
// family (the cards), the confirmation of its memberships (a gauge), and what was settled over the last 30 days.
//
// - Tasks, confirmations and alignment decisions: SQL, at each call.
// - Alignment cases: the unified diff of both modes (about 8 s with the records on the Nantes directory) is counted for
//   every lab at once and kept until an alignment cache or the directory changes — at most once every few minutes
//   while people write.
// - LDAP arrivals: live directory searches, kept a few hours.
// Both are served stale while a new count runs in the background: only the very first call waits (`warm` at the
// server start avoids even that).
import { sql, type Kysely } from 'kysely';
import type { DB } from './db/schema.gen';
import { Presence, StructureLevel, type Researcher } from '../types';
import { normalizeAcronym } from './normalize';
import { fuzzyDateLowerBound, fuzzyDateUpperBound, todayIso } from './dates';
import { isConfirmationStale } from './confirmation';
import { DEFAULT_HIDDEN_CATEGORIES } from './ldapCategories';
import { UNIFIED_ALIGN_SOURCES, type AlignMode, type PersonAlignRow } from './directory/alignments';
import type { AlignCommands, DirectoryRepository } from './directory/ports';
import {
  TASK_FAMILIES, alignRowFamilies, familyOfTaskType, type AlignFamily, type FollowUpAudience, type FollowUpFamily, type TaskFamily,
} from './followUpFamilies';
import type { FollowerRole } from './labFollowers';

/** A lab of the summary and the roles the viewer holds there (an institution right holds both). */
export interface SummaryLabInput {
  lab: string;
  structureId: number | null;
  name: string | null;
  roles: FollowerRole[];
}

export interface FollowUpLabSummary extends SummaryLabInput {
  /** Actions per card, for the viewer's roles only; a family absent is 0. */
  actions: Partial<Record<FollowUpFamily, number>>;
  /** Current memberships and their confirmation by a reliable list (role `management`): a gauge, never a backlog,
   * except the recent arrivals not confirmed. */
  memberships?: { current: number; notConfirmed: number; toReconfirm: number; recentNotConfirmed: number };
  /** Settled over the last 30 days, for the viewer's roles: tasks done by hand, tasks closed by the detection rules,
   * alignment candidates decided, memberships confirmed. */
  settled: { tasks: number; tasksAuto: number; alignment: number; confirmations: number };
}

export interface FollowUpSummary {
  generatedAt: string;
  labs: FollowUpLabSummary[];
  /** When the alignment cases were counted; null when the alignment is unavailable. */
  alignmentAt: string | null;
  /** When the LDAP arrivals were read, and from which day; null without LDAP or when the directory failed. */
  arrivalsAt: string | null;
  arrivalsSince: string | null;
}

/** One staff account created since a date (scripts/lib/ldap_moves.cjs findLdapMoves, the fields read here). */
interface LdapArrivalAccount {
  uid: string;
  categorie: string;
  affectationCodes: string[];
  affectationPrincipale: string;
}

interface SummaryDeps {
  db: Kysely<DB>;
  repository: Pick<DirectoryRepository, 'people' | 'structures'>;
  /** Alignment commands of the server (absent: no alignment family). */
  align?: Pick<AlignCommands, 'unifiedDiff'> | null;
  /** Fingerprint of the alignment caches (file dates): a new one triggers a new count. */
  alignStamp?: () => string;
  /** LDAP moves since a day (absent: no arrivals). */
  ldapArrivals?: ((since: string) => Promise<LdapArrivalAccount[]>) | null;
  now?: () => Date;
}

const OPEN_STATUSES = ['a_faire', 'en_cours', 'en_attente'];
const SETTLED_DAYS = 30;
/** An arrival is recent for a year: the manager still has the information at hand. */
const RECENT_MONTHS = 12;
/** A new count of the alignment waits that long after the previous one when only the directory changed. */
const ALIGN_MIN_AGE_MS = 5 * 60 * 1000;
const ARRIVALS_TTL_MS = 6 * 60 * 60 * 1000;
const PARKING_LAB = 'zzz';

const AUDIENCE_OF: Record<Exclude<FollowUpFamily, TaskFamily>, FollowUpAudience> = {
  arrivals: 'management', proposed: 'identifiers', review: 'identifiers',
};
export const audienceOfFamily = (family: FollowUpFamily): FollowUpAudience =>
  family in AUDIENCE_OF ? AUDIENCE_OF[family as keyof typeof AUDIENCE_OF] : TASK_FAMILIES[family as TaskFamily].audience;

const monthsAgo = (now: Date, months: number): string => {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - months);
  return todayIso(d);
};

type Counter = Map<string, number>;
const bump = (m: Counter, key: string, n = 1) => m.set(key, (m.get(key) ?? 0) + n);
const labKey = (lab: unknown): string => normalizeAcronym(String(lab ?? '').trim());

/** Is a membership of a record current in its lab (presence of the record, row not historical, end not passed)? */
const isCurrentMembership = (r: Researcher, a: NonNullable<Researcher['affiliations']>[number], today: string): boolean =>
  r.presence !== Presence.PARTI && a.role !== 'HISTORIQUE' && labKey(a.structureName) !== PARKING_LAB
  && !(a.endDate && fuzzyDateUpperBound(a.endDate) && fuzzyDateUpperBound(a.endDate) < today);

/** Alignment cases per lab and family, counted in people (pure: the rows of both modes and the records). */
export const countAlignment = (diffs: PersonAlignRow[][], people: Researcher[], today: string): Map<string, Record<AlignFamily, number>> => {
  const byRow = new Map(people.filter((r) => r.gristRowId).map((r) => [`G-${r.gristRowId}`, r]));
  const seen = new Map<string, Record<AlignFamily, Set<string>>>();
  for (const rows of diffs) {
    for (const row of rows) {
      const person = String(row.id).split('#')[0];
      const r = byRow.get(person);
      const lab = labKey(row.labo);
      if (!r || !lab) continue;
      const membership = (r.affiliations || []).find((a) => labKey(a.structureName) === lab);
      if (membership ? !isCurrentMembership(r, membership, today) : r.presence === Presence.PARTI || lab === PARKING_LAB) continue;
      for (const family of alignRowFamilies(row)) {
        if (!seen.has(lab)) seen.set(lab, { proposed: new Set(), review: new Set() });
        seen.get(lab)![family].add(person);
      }
    }
  }
  return new Map([...seen].map(([lab, f]) => [lab, { proposed: f.proposed.size, review: f.review.size }]));
};

/** LDAP arrivals per lab: accounts without a record, in a research category, in each lab of their affectations. */
export const countArrivals = (accounts: LdapArrivalAccount[], knownUids: Set<string>, labByCode: Map<string, string>): Counter => {
  const out: Counter = new Map();
  for (const p of accounts) {
    if (!p.uid || knownUids.has(p.uid.trim().toLowerCase())) continue;
    if (DEFAULT_HIDDEN_CATEGORIES.includes(String(p.categorie || '').toUpperCase())) continue;
    const labs = new Set([p.affectationPrincipale, ...(p.affectationCodes || [])].map((c) => labByCode.get(String(c))).filter((l): l is string => !!l));
    for (const lab of labs) bump(out, lab);
  }
  return out;
};

/** Confirmation of the current memberships per lab. */
export const countMemberships = (people: Researcher[], now: Date) => {
  const today = todayIso(now);
  const recentFrom = monthsAgo(now, RECENT_MONTHS);
  const out = new Map<string, { current: number; notConfirmed: number; toReconfirm: number; recentNotConfirmed: number }>();
  for (const r of people) {
    for (const a of r.affiliations || []) {
      const lab = labKey(a.structureName);
      if (!lab || !isCurrentMembership(r, a, today)) continue;
      if (!out.has(lab)) out.set(lab, { current: 0, notConfirmed: 0, toReconfirm: 0, recentNotConfirmed: 0 });
      const c = out.get(lab)!;
      c.current++;
      if (!a.confirmation?.date) {
        c.notConfirmed++;
        if (a.startDate && fuzzyDateLowerBound(a.startDate) >= recentFrom) c.recentNotConfirmed++;
      } else if (isConfirmationStale(a.confirmation, now)) {
        c.toReconfirm++;
      }
    }
  }
  return out;
};

/** Runs `fn` once at a time: a second caller waits for the running one. */
const singleFlight = <T>(fn: () => Promise<T>) => {
  let running: Promise<T> | null = null;
  return () => {
    running ??= fn().finally(() => { running = null; });
    return running;
  };
};

export function createFollowUpSummary({ db, repository, align, alignStamp, ldapArrivals, now = () => new Date() }: SummaryDeps) {
  const allScope = { all: true, labAnchors: [] };

  // ── Alignment cases, kept between calls ──
  let alignCache: { key: string; at: number; perLab: Map<string, Record<AlignFamily, number>> } | null = null;
  const directoryVersion = async (): Promise<string> => {
    const row = await db.selectFrom('audit_log').select(sql<string>`id::text`.as('key')).orderBy('id', 'desc').limit(1).executeTakeFirst();
    return row?.key ?? '0';
  };
  const alignmentKey = async () => `${alignStamp?.() ?? ''}|${await directoryVersion()}`;
  const recountAlignment = singleFlight(async () => {
    const key = await alignmentKey();
    const ctx = { scope: allScope, audit: () => {} };
    const modes: AlignMode[] = ['search', 'verify'];
    const diffs = await Promise.all(modes.map((mode) => align!.unifiedDiff(UNIFIED_ALIGN_SOURCES, mode, ctx)));
    const people = (await repository.people(allScope)).items;
    alignCache = { key, at: now().getTime(), perLab: countAlignment(diffs.map((d) => d.rows), people, todayIso(now())) };
    return alignCache;
  });
  const countAlignmentNow = async () => {
    if (!alignCache) return recountAlignment();
    const key = await alignmentKey();
    const stampChanged = alignCache.key.split('|')[0] !== key.split('|')[0];
    const stale = alignCache.key !== key && (stampChanged || now().getTime() - alignCache.at >= ALIGN_MIN_AGE_MS);
    if (stale) recountAlignment().catch((err) => console.error('[follow-up] alignment count failed:', err instanceof Error ? err.message : err));
    return alignCache;
  };

  // ── LDAP arrivals, kept a few hours ──
  let arrivalsCache: { at: number; since: string; perLab: Counter } | null = null;
  const recountArrivals = singleFlight(async () => {
    const t = now().getTime();
    const since = monthsAgo(now(), RECENT_MONTHS);
    const [accounts, people, structures] = await Promise.all([ldapArrivals!(since), repository.people(allScope), repository.structures()]);
    const knownUids = new Set(people.items.map((r) => String(r.uid || '').trim().toLowerCase()).filter(Boolean));
    const labByCode = new Map<string, string>();
    for (const s of structures.items) {
      const name = s.acronym || s.officialName;
      if (s.level === StructureLevel.ENTITE && s.localId && name) labByCode.set(String(s.localId), labKey(name));
    }
    arrivalsCache = { at: t, since, perLab: countArrivals(accounts, knownUids, labByCode) };
    return arrivalsCache;
  });
  const countArrivalsNow = async () => {
    if (!arrivalsCache) return recountArrivals();
    if (now().getTime() - arrivalsCache.at >= ARRIVALS_TTL_MS) {
      recountArrivals().catch((err) => console.error('[follow-up] LDAP arrivals failed:', err instanceof Error ? err.message : err));
    }
    return arrivalsCache;
  };

  /** Tasks per lab and family: open ones, and those settled over the last days (by hand / by the rules). */
  const countTasks = async (since: Date) => {
    const rows = await db.selectFrom('task').select(['lab', 'type', 'status', sql<string>`count(*)`.as('n')])
      .where((eb) => eb.or([
        eb('status', 'in', OPEN_STATUSES),
        eb.and([eb('status', 'in', ['fait', 'resolue_auto']), eb('done_at', '>=', since)]),
      ]))
      .groupBy(['lab', 'type', 'status']).execute();
    const open = new Map<string, Counter>();
    const settled = new Map<string, Counter>();
    for (const r of rows) {
      const family = familyOfTaskType(r.type);
      if (family === 'central') continue;
      const lab = labKey(r.lab);
      const target = OPEN_STATUSES.includes(r.status) ? open : settled;
      if (!target.has(lab)) target.set(lab, new Map());
      const key = OPEN_STATUSES.includes(r.status) ? family : `${family}:${r.status}`;
      bump(target.get(lab)!, key, Number(r.n));
    }
    return { open, settled };
  };

  /** Alignment candidates decided and memberships confirmed since a day, per lab of the person. */
  const countDecisions = async (sinceDay: string, since: Date) => {
    const [decisions, confirmations] = await Promise.all([
      db.selectFrom('alignment_candidate as c')
        .innerJoin('membership as m', 'm.person_id', 'c.person_id')
        .innerJoin('structure as s', 's.id', 'm.structure_id')
        .select(['s.acronym', sql<string>`count(DISTINCT c.id)`.as('n')])
        .where('c.decided_at', '>=', since).groupBy('s.acronym').execute(),
      db.selectFrom('membership as m').innerJoin('structure as s', 's.id', 'm.structure_id')
        .select(['s.acronym', sql<string>`count(*)`.as('n')])
        .where('m.confirmed_on', '>=', sinceDay).groupBy('s.acronym').execute(),
    ]);
    const toCounter = (rows: { acronym: string | null; n: string }[]): Counter => {
      const m: Counter = new Map();
      for (const r of rows) bump(m, labKey(r.acronym), Number(r.n));
      return m;
    };
    return { decisions: toCounter(decisions), confirmations: toCounter(confirmations) };
  };

  /** Summary of the given labs, for the roles the viewer holds on each. */
  const summary = async (labs: SummaryLabInput[]): Promise<FollowUpSummary> => {
    const at = now();
    const since = new Date(at.getTime() - SETTLED_DAYS * 24 * 3600 * 1000);
    const wantsIdentifiers = labs.some((l) => l.roles.includes('identifiers'));
    const wantsManagement = labs.some((l) => l.roles.includes('management'));
    const settle = <T>(p: Promise<T>, what: string): Promise<T | null> => p.catch((err) => {
      console.error(`[follow-up] ${what} unavailable:`, err instanceof Error ? err.message : err);
      return null;
    });
    const [tasks, decided, alignment, arrivals, people] = await Promise.all([
      countTasks(since),
      countDecisions(todayIso(since), since),
      wantsIdentifiers && align ? settle(countAlignmentNow(), 'alignment') : Promise.resolve(null),
      wantsManagement && ldapArrivals ? settle(countArrivalsNow(), 'LDAP arrivals') : Promise.resolve(null),
      wantsManagement ? repository.people(allScope).then((p) => p.items) : Promise.resolve([] as Researcher[]),
    ]);
    const memberships = countMemberships(people, at);

    const out = labs.map((l): FollowUpLabSummary => {
      const key = labKey(l.lab);
      const has = (family: FollowUpFamily) => l.roles.includes(audienceOfFamily(family) as FollowerRole);
      const actions: Partial<Record<FollowUpFamily, number>> = {};
      for (const [family, n] of tasks.open.get(key) ?? []) if (has(family as FollowUpFamily)) actions[family as FollowUpFamily] = n;
      if (alignment && has('proposed')) Object.assign(actions, alignment.perLab.get(key) ?? { proposed: 0, review: 0 });
      if (arrivals && has('arrivals')) actions.arrivals = arrivals.perLab.get(key) ?? 0;
      let done = 0;
      let auto = 0;
      for (const [k, n] of tasks.settled.get(key) ?? []) {
        const [family, status] = k.split(':');
        if (!has(family as FollowUpFamily)) continue;
        if (status === 'fait') done += n; else auto += n;
      }
      return {
        ...l,
        actions,
        ...(l.roles.includes('management') ? { memberships: memberships.get(key) ?? { current: 0, notConfirmed: 0, toReconfirm: 0, recentNotConfirmed: 0 } } : {}),
        settled: {
          tasks: done,
          tasksAuto: auto,
          alignment: l.roles.includes('identifiers') ? decided.decisions.get(key) ?? 0 : 0,
          confirmations: l.roles.includes('management') ? decided.confirmations.get(key) ?? 0 : 0,
        },
      };
    });
    return {
      generatedAt: at.toISOString(),
      labs: out,
      alignmentAt: alignment ? new Date(alignment.at).toISOString() : null,
      arrivalsAt: arrivals ? new Date(arrivals.at).toISOString() : null,
      arrivalsSince: arrivals?.since ?? null,
    };
  };

  /** Counts the alignment and the LDAP arrivals ahead of the first page (server start). */
  const warm = async (): Promise<void> => {
    await Promise.all([
      align ? countAlignmentNow().catch(() => null) : null,
      ldapArrivals ? countArrivalsNow().catch(() => null) : null,
    ]);
  };

  return { summary, warm };
}
