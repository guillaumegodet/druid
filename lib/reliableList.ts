import { Presence, type MembershipListEntry } from '../types';
import { isFuzzyDatePast, normalizeFuzzyDate, todayIso } from './dates';
import { normalizeAcronym } from './normalize';

/**
 * @file reliableList.ts
 * @description What a reliable list (a lab's member list, an HR extract) writes in the directory.
 *
 * A list states facts about the memberships of one lab, it does not impose a presence (decision 0017):
 * - present on the list ⇒ the membership is confirmed (date and source of the list);
 * - left ⇒ the membership ends, on the date of the line or, failing that, on the date of the list;
 * - leaving ⇒ the membership ends on the date of the line, which is required (no date: nothing written, the line
 *   is reported).
 * A present person whose employment end is past is reported: clearing that end is offered, unticked, because the
 * list is newer information than the contract end.
 *
 * Pure module (no network, no DOM): the import workshop (components/researchers/ReliableListReview.tsx) shows the
 * facts and sends `toMembershipEntries` to the confirmations route.
 */

/** A row read from a reliable list (pasted or loaded CSV). */
export interface ReliableListRow {
  raw: string;
  name?: string;
  email?: string;
  uid?: string;
  status?: Presence;
  /** Membership end given by the line (normalized fuzzy date), or the raw text when it is not a date. */
  endDate?: string;
}

/** The person as the matching reads it (a Researcher fits). */
export interface ListPerson {
  id: string;
  uid?: string;
  email?: string;
  displayName: string;
  presence?: Presence;
  employment?: { endDate?: string };
  affiliations: Array<{ gristRowId?: number; structureName: string; endDate?: string; confirmation?: { date: string } }>;
}

/** What the list writes on the membership. */
export type ListAction =
  /** Confirms the membership (present, or leaving with a future end). */
  | 'confirm'
  /** Writes the membership end (left, or leaving). */
  | 'end'
  /** Nothing to write: already ended, or a line to look at by hand (`issue`). */
  | 'none';

/** Why a matched line writes nothing. */
export type ListIssue =
  /** No lab chosen and several memberships still running: the list cannot tell which one it confirms. */
  | 'several_memberships'
  /** The person has no membership in the chosen lab. */
  | 'not_in_lab'
  /** Present on the list, but the membership has ended: its end is to be corrected by hand. */
  | 'membership_ended'
  /** Leaving without a membership end on the line. */
  | 'departure_without_date'
  /** The date of the line is not a date. */
  | 'invalid_date';

export interface ListFact {
  researcherId: string;
  displayName: string;
  uid?: string;
  matchedBy: 'uid' | 'email' | 'name';
  /** Presence the list states (status of the line, else the default of the workshop). */
  listPresence: Presence;
  /** Presence before the import. */
  currentPresence?: Presence;
  /** The membership written (row id) and its lab. */
  recordId?: number;
  lab?: string;
  action: ListAction;
  /** Membership end written (action `end`, or `confirm` for a leaving person). */
  endDate?: string;
  /** The membership was already ended (left on the list: nothing to write). */
  alreadyEnded?: boolean;
  /** Present on the list while the employment end is past: that end, which the workshop offers to clear. */
  employmentEndPast?: string;
  issue?: ListIssue;
}

export interface ReliableListDiff {
  source: string;
  date: string;
  lab?: string;
  facts: ListFact[];
  ambiguous: { row: ReliableListRow; candidateIds: string[] }[];
  unmatched: ReliableListRow[];
}

const deburr = (s: string): string =>
  String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Status cell of a list → presence (else undefined). PRESENT / DEPART / PARTI, plus the values used before the three
 * axes (2026-10-07): INTERNE and EXTERNE both mean « present ».
 */
export const normStatus = (raw: unknown): Presence | undefined => {
  const s = String(raw ?? '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (s === 'PRESENT' || s === 'INTERNE' || s === 'EXTERNE') return Presence.PRESENT;
  if (s === 'DEPART') return Presence.DEPART;
  if (s === 'PARTI') return Presence.PARTI;
  return undefined;
};

/** Tolerant name key (tokens ≥ 2 letters, sorted) for matching. */
export const nameKey = (s: string): string =>
  Array.from(new Set(deburr(s).split(/[^a-z]+/).filter((t) => t.length >= 2)))
    .sort()
    .join(' ');

/**
 * Parses a CSV or pasted text into list rows. Detects the columns by header (nom/name, email/mail/courriel,
 * uid/id/matricule, statut/status, fin/date de fin/end). Without a recognizable header, each line is a name.
 */
export const parseReliableList = (text: string): ReliableListRow[] => {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitLine = (l: string): string[] =>
    l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));

  const header = splitLine(lines[0]).map((h) => deburr(h));
  // Exact match first (« Prénom » must not win the « Nom » column via includes('nom')),
  // fallback to inclusion only when no exact header matches.
  const col = (names: string[]) => {
    const exact = header.findIndex((h) => names.includes(h));
    if (exact >= 0) return exact;
    return header.findIndex((h) => h !== 'prenom' && names.some((n) => h.includes(n)));
  };
  const iName = col(['nom complet', 'displayname', 'nom', 'name']);
  const iEmail = col(['email', 'mail', 'courriel']);
  const iUid = col(['uid', 'matricule', 'identifiant', 'id']);
  const iStatus = col(['statut', 'status', 'etat']);
  const iEnd = col(['fin', 'date de fin', 'date de depart', 'depart le', 'end', 'end date']);
  const hasHeader = iName >= 0 || iEmail >= 0 || iUid >= 0;

  const body = hasHeader ? lines.slice(1) : lines;
  return body.map((l): ReliableListRow => {
    const cells = splitLine(l);
    if (!hasHeader) return { raw: l, name: l };
    const end = iEnd >= 0 ? (cells[iEnd] ?? '').trim() : '';
    return {
      raw: l,
      name: iName >= 0 ? cells[iName] : undefined,
      email: iEmail >= 0 ? cells[iEmail] : undefined,
      uid: iUid >= 0 ? cells[iUid] : undefined,
      status: iStatus >= 0 ? normStatus(cells[iStatus]) : undefined,
      endDate: end ? (normalizeFuzzyDate(end) || end) : undefined,
    };
  });
};

const sameLab = (a: string, b: string): boolean => normalizeAcronym(a) === normalizeAcronym(b);

/** The membership the line is about: the one in the chosen lab (running first), else the only running one. */
const targetMembership = (p: ListPerson, lab: string | undefined, today: string): { m?: ListPerson['affiliations'][number]; issue?: ListIssue } => {
  const rows = p.affiliations.filter((a) => a.gristRowId);
  const running = (a: ListPerson['affiliations'][number]) => !isFuzzyDatePast(a.endDate ?? '', today);
  if (lab) {
    const inLab = rows.filter((a) => sameLab(a.structureName, lab));
    if (inLab.length === 0) return { issue: 'not_in_lab' };
    return { m: inLab.find(running) ?? [...inLab].sort((x, y) => String(y.endDate ?? '').localeCompare(String(x.endDate ?? '')))[0] };
  }
  const open = rows.filter(running);
  if (open.length === 1) return { m: open[0] };
  if (open.length > 1) return { issue: 'several_memberships' };
  return rows.length === 1 ? { m: rows[0] } : { issue: 'several_memberships' };
};

/** What one matched line writes. */
const factOf = (p: ListPerson, row: ReliableListRow, listPresence: Presence, opts: { date: string; lab?: string; today: string }):
  Omit<ListFact, 'researcherId' | 'displayName' | 'uid' | 'matchedBy' | 'listPresence' | 'currentPresence'> => {
  const { m, issue } = targetMembership(p, opts.lab, opts.today);
  if (!m) return { action: 'none', issue };
  const at = { recordId: m.gristRowId, lab: m.structureName };
  const ended = isFuzzyDatePast(m.endDate ?? '', opts.today);
  const lineEnd = row.endDate;
  if (lineEnd !== undefined && normalizeFuzzyDate(lineEnd) !== lineEnd) return { ...at, action: 'none', issue: 'invalid_date' };

  if (listPresence === Presence.PARTI) {
    if (ended) return { ...at, action: 'none', alreadyEnded: true };
    return { ...at, action: 'end', endDate: lineEnd || opts.date };
  }
  if (listPresence === Presence.DEPART) {
    if (!lineEnd) return { ...at, action: 'none', issue: 'departure_without_date' };
    // A past date: the person has left, the end alone is written.
    return isFuzzyDatePast(lineEnd, opts.today) ? { ...at, action: 'end', endDate: lineEnd } : { ...at, action: 'confirm', endDate: lineEnd };
  }
  if (ended) return { ...at, action: 'none', issue: 'membership_ended' };
  const employmentEnd = p.employment?.endDate ?? '';
  return { ...at, action: 'confirm', ...(isFuzzyDatePast(employmentEnd, opts.today) ? { employmentEndPast: employmentEnd } : {}) };
};

/** Matches a reliable list against the records (uid, then e-mail, then name) and computes what it writes. */
export const computeReliableListDiff = (
  people: ListPerson[],
  rows: ReliableListRow[],
  opts: { source: string; date: string; lab?: string; defaultStatus?: Presence; today?: string },
): ReliableListDiff => {
  const byUid = new Map<string, string[]>();
  const byEmail = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, id: string) => {
    if (!k) return;
    const arr = m.get(k) || [];
    arr.push(id);
    m.set(k, arr);
  };
  const byId = new Map<string, ListPerson>();
  for (const p of people) {
    byId.set(p.id, p);
    push(byUid, String(p.uid || '').trim().toLowerCase(), p.id);
    push(byEmail, String(p.email || '').trim().toLowerCase(), p.id);
    push(byName, nameKey(p.displayName), p.id);
  }

  const today = opts.today ?? todayIso();
  const lab = opts.lab?.trim() || undefined;
  const facts: ListFact[] = [];
  const ambiguous: ReliableListDiff['ambiguous'] = [];
  const unmatched: ReliableListRow[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    let ids: string[] | undefined;
    let matchedBy: ListFact['matchedBy'] = 'uid';
    const uidKey = String(row.uid || '').trim().toLowerCase();
    const emailKey = String(row.email || '').trim().toLowerCase();
    const nKey = row.name ? nameKey(row.name) : '';
    if (uidKey && byUid.get(uidKey)) { ids = byUid.get(uidKey); matchedBy = 'uid'; }
    else if (emailKey && byEmail.get(emailKey)) { ids = byEmail.get(emailKey); matchedBy = 'email'; }
    else if (nKey && byName.get(nKey)) { ids = byName.get(nKey); matchedBy = 'name'; }

    if (!ids || ids.length === 0) { unmatched.push(row); continue; }
    if (ids.length > 1) { ambiguous.push({ row, candidateIds: ids }); continue; }

    const id = ids[0];
    if (seen.has(id)) continue; // a person is written once, from their first line
    seen.add(id);
    const p = byId.get(id)!;
    const listPresence = row.status ?? opts.defaultStatus ?? Presence.PRESENT;
    facts.push({
      researcherId: id, displayName: p.displayName, uid: p.uid, matchedBy, listPresence, currentPresence: p.presence,
      ...factOf(p, row, listPresence, { date: opts.date, lab, today }),
    });
  }

  return { source: opts.source, date: opts.date, lab, facts, ambiguous, unmatched };
};

/**
 * The writes of a diff (POST people/confirmations). `clearEmploymentEnd`: the persons whose past employment end
 * the user chose to clear (unticked by default).
 */
export const toMembershipEntries = (
  diff: ReliableListDiff,
  opts: { clearEmploymentEnd?: ReadonlySet<string>; by?: string } = {},
): MembershipListEntry[] =>
  diff.facts.filter((f) => f.action !== 'none' && f.recordId).map((f): MembershipListEntry => ({
    recordId: f.recordId!,
    ...(f.action === 'confirm' ? { confirmation: { date: diff.date, source: diff.source || undefined, by: opts.by } } : {}),
    ...(f.endDate ? { endDate: f.endDate } : {}),
    ...(f.action === 'confirm' && f.employmentEndPast && opts.clearEmploymentEnd?.has(f.researcherId) ? { clearEmploymentEnd: true } : {}),
  }));
