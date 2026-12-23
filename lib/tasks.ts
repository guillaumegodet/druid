/**
 * « À traiter › Tâches » (docs/domaines/taches-doublons.md): tasks to carry out outside Druid
 * (IdRef, ORCID, HAL, OpenAlex, Scopus, HR events), stored in the Grist tables `Taches` /
 * `Taches_evenements` and served by the /api/tasks routes of server.cjs.
 *
 * TypeScript twin of scripts/lib/tasks_schema.cjs (identifiers, workflow): the server
 * validates, this module carries the labels (Lingui) and the client helpers. The test
 * lib/__tests__/tasks.test.ts keeps the two in sync.
 */
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { translateApiError } from './apiErrors';
import { originHeaders, type AuditOrigin } from './auditOrigin';

export type TaskBase = 'IdRef' | 'ORCID' | 'HAL' | 'OpenAlex' | 'Scopus' | 'Annuaire' | 'RH' | 'Autre';
export type TaskCanal = 'correspondant_idref' | 'lot_abes' | 'email_chercheur' | 'support_externe' | 'interne';
export type TaskStatus = 'a_faire' | 'en_cours' | 'en_attente' | 'fait' | 'abandonnee' | 'resolue_auto';
export type TaskPriority = 'basse' | 'normale' | 'haute';
export type TaskEventAction =
  | 'creation' | 'prise_en_charge' | 'email_prepare' | 'en_attente' | 'fait' | 'abandon'
  | 'reouverture' | 'reassignation' | 'modification' | 'commentaire' | 'resolution_auto'
  | 'renvoi_central' | 'retour_labo';

interface TaskTypeMeta {
  base: TaskBase;
  /** Default channel, editable at creation. */
  canal: TaskCanal;
  /** A ready-to-copy researcher email exists for this type (lot 3). */
  email: boolean;
  label: MessageDescriptor;
}

/** Typology (same ids and defaults as tasks_schema.cjs TASK_TYPES). */
export const TASK_TYPES = {
  idref_ajouter_orcid: { base: 'IdRef', canal: 'lot_abes', email: false, label: msg`IdRef — add the ORCID to the record` },
  idref_ajouter_idhal: { base: 'IdRef', canal: 'lot_abes', email: false, label: msg`IdRef — add the IdHAL to the record` },
  idref_corriger_dates: { base: 'IdRef', canal: 'correspondant_idref', email: false, label: msg`IdRef — fix the dates` },
  idref_deces: { base: 'IdRef', canal: 'correspondant_idref', email: false, label: msg`IdRef — record a death` },
  idref_corriger_affiliation: { base: 'IdRef', canal: 'correspondant_idref', email: false, label: msg`IdRef — fix the affiliation / note` },
  idref_fusionner: { base: 'IdRef', canal: 'correspondant_idref', email: false, label: msg`IdRef — merge two records` },
  idref_creer: { base: 'IdRef', canal: 'correspondant_idref', email: false, label: msg`IdRef — create the record` },
  idref_corriger_nom: { base: 'IdRef', canal: 'correspondant_idref', email: false, label: msg`IdRef — fix the name form` },
  orcid_deux_ids: { base: 'ORCID', canal: 'email_chercheur', email: true, label: msg`ORCID — two identifiers` },
  orcid_absent: { base: 'ORCID', canal: 'email_chercheur', email: true, label: msg`ORCID — no identifier, invite to create one` },
  orcid_profil_vide: { base: 'ORCID', canal: 'email_chercheur', email: true, label: msg`ORCID — empty profile` },
  hal_deux_idhal: { base: 'HAL', canal: 'email_chercheur', email: true, label: msg`HAL — two IdHAL` },
  hal_idhal_absent: { base: 'HAL', canal: 'email_chercheur', email: true, label: msg`HAL — no IdHAL, invite to create one` },
  hal_affiliation_obsolete: { base: 'HAL', canal: 'email_chercheur', email: true, label: msg`HAL — outdated affiliation` },
  openalex_deux_auteurs: { base: 'OpenAlex', canal: 'email_chercheur', email: true, label: msg`OpenAlex — several author profiles` },
  openalex_affiliation: { base: 'OpenAlex', canal: 'interne', email: false, label: msg`OpenAlex — wrong affiliation` },
  scopus_deux_ids: { base: 'Scopus', canal: 'support_externe', email: true, label: msg`Scopus — two Author IDs` },
  orcid_ajouter_poste: { base: 'ORCID', canal: 'email_chercheur', email: true, label: msg`ORCID — add the position at the institution` },
  orcid_relier_scopus: { base: 'ORCID', canal: 'email_chercheur', email: true, label: msg`ORCID — link the Scopus profile` },
  scopus_profil_errone: { base: 'Scopus', canal: 'email_chercheur', email: true, label: msg`Scopus — wrong author profile` },
  rh_depart: { base: 'RH', canal: 'correspondant_idref', email: false, label: msg`HR — departure to propagate` },
  rh_retraite: { base: 'RH', canal: 'correspondant_idref', email: false, label: msg`HR — retirement to propagate` },
  rh_mutation: { base: 'RH', canal: 'correspondant_idref', email: false, label: msg`HR — transfer to propagate` },
  rh_deces: { base: 'RH', canal: 'correspondant_idref', email: false, label: msg`HR — death to propagate` },
  annuaire_fin_emploi: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — employment end to enter` },
  annuaire_doublon: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — two records for the same person: merge` },
  annuaire_doublon_a_verifier: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — shared identifiers: same person or namesakes?` },
  annuaire_identifiant_partage: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — identifier carried by two people: fix it` },
  parcours_depart_confirme: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Career path — departure confirmed by several sources` },
  parcours_depart_declare: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Career path — departure declared in ORCID` },
  parcours_depart_observe: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Career path — probable departure from the publications` },
  parcours_statut_incoherent: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Career path — ended record, recent local activity` },
  parcours_identifiant_suspect: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Career path — identifiers never affiliated to the institution` },
  annuaire_uid_ldap: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — LDAP account found by the staff number: switch to the LDAP uid` },
  sovisu_ancienne_personne: { base: 'Annuaire', canal: 'interne', email: false, label: msg`SoVisu+ — remove the identifiers of the former person (uid changed)` },
  crisalid_renommer: { base: 'Annuaire', canal: 'interne', email: false, label: msg`CRISalid — rename the person (key changed)` },
  sovisuplus_retrait_identifiant: { base: 'Annuaire', canal: 'interne', email: false, label: msg`SoVisu+ — identifier removed by the researcher: check` },
  sovisuplus_identifiant_remplace: { base: 'Annuaire', canal: 'interne', email: false, label: msg`SoVisu+ — identifier replaced by the researcher: check` },
  sovisuplus_identifiant_different: { base: 'Annuaire', canal: 'interne', email: false, label: msg`SoVisu+ — identifier different from the record: choose` },
  annuaire_employeur_a_renseigner: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — employer to enter (record validated « external »)` },
  annuaire_hebergement_fin: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — hosted LDAP account closing: probable departure?` },
  annuaire_doctorant_docteur: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — PhD student who defended the thesis: update the status` },
  annuaire_doctorant_these_ancienne: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — PhD student with an old thesis on the IdRef: namesake?` },
  annuaire_appartenance_a_qualifier: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — affiliations to qualify (main row, concurrent or successive)` },
  annuaire_depart_sans_date: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — departure announced without a date: enter the membership end or confirm` },
  annuaire_double_rattachement: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — two labs for one person: main membership, is the other one current?` },
  annuaire_arrivee_a_completer: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — new arrival to complete: membership type, arrival date or team` },
  annuaire_depart_a_dater: { base: 'Annuaire', canal: 'interne', email: false, label: msg`Directory — departure without a date: enter the end of the membership` },
  autre: { base: 'Autre', canal: 'interne', email: false, label: msg`Other` },
} as const satisfies Record<string, TaskTypeMeta>;

export type TaskType = keyof typeof TASK_TYPES;
export const TASK_TYPE_IDS = Object.keys(TASK_TYPES) as TaskType[];
export const isTaskType = (v: string): v is TaskType => v in TASK_TYPES;
/** Readable name of a task type; an unknown type (older rows, newer server) stays as its code. */
export const taskTypeLabel = (i18n: { _: (d: MessageDescriptor) => string }, type: string): string =>
  (isTaskType(type) ? i18n._(TASK_TYPES[type].label) : type);

export const TASK_BASES: TaskBase[] = ['IdRef', 'ORCID', 'HAL', 'OpenAlex', 'Scopus', 'Annuaire', 'RH', 'Autre'];

export const CANAL_LABELS: Record<TaskCanal, MessageDescriptor> = {
  correspondant_idref: msg`Authorities correspondent (IdRef)`,
  lot_abes: msg`ABES batch (export)`,
  email_chercheur: msg`Email to the researcher`,
  support_externe: msg`External support (provider)`,
  interne: msg`Internal (Druid)`,
};

export const STATUS_LABELS: Record<TaskStatus, MessageDescriptor> = {
  a_faire: msg`To do`,
  en_cours: msg`In progress`,
  en_attente: msg`Waiting`,
  fait: msg`Done`,
  abandonnee: msg`Dropped`,
  resolue_auto: msg`Resolved (verified)`,
};

export const PRIORITY_LABELS: Record<TaskPriority, MessageDescriptor> = {
  basse: msg`Low`,
  normale: msg`Normal`,
  haute: msg`High`,
};

export const EVENT_ACTION_LABELS: Record<TaskEventAction, MessageDescriptor> = {
  creation: msg`Created`,
  prise_en_charge: msg`Taken over`,
  email_prepare: msg`Email prepared`,
  en_attente: msg`Put on hold`,
  fait: msg`Done`,
  abandon: msg`Dropped`,
  reouverture: msg`Reopened`,
  reassignation: msg`Reassigned`,
  modification: msg`Edited`,
  commentaire: msg`Comment`,
  resolution_auto: msg`Resolved automatically`,
  renvoi_central: msg`Sent to the central team`,
  retour_labo: msg`Handed back to the lab`,
};

export const TASK_STATUSES: TaskStatus[] = ['a_faire', 'en_cours', 'en_attente', 'fait', 'abandonnee', 'resolue_auto'];
const OPEN_STATUSES: TaskStatus[] = ['a_faire', 'en_cours', 'en_attente'];
export const isOpenStatus = (s: TaskStatus): boolean => OPEN_STATUSES.includes(s);

/** Same table as tasks_schema.cjs TRANSITIONS. */
export const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  a_faire: ['en_cours', 'en_attente', 'fait', 'abandonnee'],
  en_cours: ['a_faire', 'en_attente', 'fait', 'abandonnee'],
  en_attente: ['a_faire', 'en_cours', 'fait', 'abandonnee'],
  fait: ['a_faire'],
  abandonnee: ['a_faire'],
  resolue_auto: ['a_faire'],
};
export const nextStatuses = (from: TaskStatus): TaskStatus[] => TRANSITIONS[from] ?? [];

/** Dedup key of a rule-generated task (lot 5). */
export const taskKey = (type: TaskType, uid: string): string => `${type}:${uid}`;

/** Task types of the `annuaire_ids_partages` rule whose records may be one person: the detail
 * offers the merge assistant. */
const MERGEABLE_TASK_TYPES: ReadonlySet<string> = new Set(['annuaire_doublon', 'annuaire_doublon_a_verifier']);

/** uid_dyna of the records of a « shared identifiers » task, read from its key
 * (`<type>:<uid>+<uid>[+<uid>…]`, scripts/sync_tasks.cjs); [] for any other task. */
export const sharedIdTaskUids = (task: Pick<Task, 'type' | 'cle'>): string[] => {
  const prefix = `${task.type}:`;
  if (!MERGEABLE_TASK_TYPES.has(task.type) && task.type !== 'annuaire_identifiant_partage') return [];
  if (!task.cle.startsWith(prefix)) return [];
  const uids = task.cle.slice(prefix.length).split('+').filter(Boolean);
  return uids.length > 1 ? uids : [];
};

/** Separator of the key of an `annuaire_uid_ldap` task: `annuaire_uid_ldap:<current key>><LDAP uid>`. */
const UID_SWITCH_SEPARATOR = '>';

/** Current key (ext_ or student uid, or g<row> for a record without uid) and LDAP uid of an `annuaire_uid_ldap`
 * task, read from its key (scripts/sync_tasks.cjs); null for any other task. */
export const uidSwitchOf = (task: Pick<Task, 'type' | 'cle'>): { from: string; to: string } | null => {
  const prefix = 'annuaire_uid_ldap:';
  if (task.type !== 'annuaire_uid_ldap' || !task.cle.startsWith(prefix)) return null;
  const [from, to, ...rest] = task.cle.slice(prefix.length).split(UID_SWITCH_SEPARATOR);
  return from && to && !rest.length ? { from, to } : null;
};

/** Pairs of Annuaire rows (Grist row ids) the merge assistant can open for a task, resolved
 * through the loaded directory; pairs with a record not found are left out. */
export const mergePairsOf = (task: Pick<Task, 'type' | 'cle'>, rowIdOfUid: (uid: string) => number | undefined): { uids: [string, string]; rowIds: [number, number] }[] => {
  if (!MERGEABLE_TASK_TYPES.has(task.type)) return [];
  const uids = sharedIdTaskUids(task);
  const pairs: { uids: [string, string]; rowIds: [number, number] }[] = [];
  for (let i = 0; i < uids.length; i++) {
    for (let j = i + 1; j < uids.length; j++) {
      const [a, b] = [rowIdOfUid(uids[i]), rowIdOfUid(uids[j])];
      if (a && b && a !== b) pairs.push({ uids: [uids[i], uids[j]], rowIds: [a, b] });
    }
  }
  return pairs;
};

/**
 * Merge queue of the « Merge in series » action: one pair per open `annuaire_doublon` task (same names and
 * identifiers: one person on two records). The « to check » duplicates (usage names, relatives) stay one by one.
 * Pairs are distinct, and a record taken by one pair is not offered again (its row disappears in the merge).
 */
export const mergeSeriesOf = (
  tasks: readonly Pick<Task, 'type' | 'cle' | 'statut'>[],
  rowIdOfUid: (uid: string) => number | undefined,
): [number, number][] => {
  const out: [number, number][] = [];
  const taken = new Set<number>();
  for (const task of tasks) {
    if (task.type !== 'annuaire_doublon' || !isOpenStatus(task.statut)) continue;
    const pair = mergePairsOf(task, rowIdOfUid).find((p) => !taken.has(p.rowIds[0]) && !taken.has(p.rowIds[1]));
    if (!pair) continue;
    pair.rowIds.forEach((id) => taken.add(id));
    out.push(pair.rowIds);
  }
  return out;
};

/** Departure tasks whose proposed end date can be reported in batch: confirmed by several sources, or declared
 * in ORCID. A departure seen in the publications only stays one by one (the weakest signal). */
export const BATCH_DEPARTURE_TYPES: ReadonlySet<string> = new Set(['parcours_depart_confirme', 'parcours_depart_declare']);

export interface Task {
  id: number;
  cle: string;
  type: TaskType | string;
  base: TaskBase | string;
  canal: TaskCanal | string;
  titre: string;
  description: string;
  /** Grist row id of the Annuaire record (0 = not linked → « to complete » badge). */
  chercheur: number;
  uid_dyna: string;
  nom: string;
  labo: string;
  lien: string;
  statut: TaskStatus;
  assignee: string;
  priorite: TaskPriority | string;
  origine: string;
  cree_par: string;
  cree_le: string;
  pris_par: string;
  pris_le: string;
  attente_motif: string;
  fait_par: string;
  fait_le: string;
  resolution: string;
  verifie_le: string;
  /** Sent back to the central team by a correspondent of « Mon suivi » (« I don't know »): when, by whom. Absent or
   * empty = with the lab. */
  renvoye_le?: string;
  renvoye_par?: string;
}

/** The task waits for the central team (« I don't know » of a correspondent, scripts/lib/tasks_schema.cjs). */
export const isHandedOver = (task: Pick<Task, 'renvoye_le'>): boolean => !!task.renvoye_le;

export interface TaskEvent {
  id: number;
  tache: number;
  date: string;
  auteur: string;
  action: TaskEventAction | string;
  detail: string;
}

export interface TaskCreateInput {
  type: TaskType;
  base?: TaskBase;
  canal?: TaskCanal;
  titre?: string;
  description?: string;
  chercheurRowId?: number;
  uid_dyna?: string;
  nom?: string;
  labo?: string;
  lien?: string;
  priorite?: TaskPriority;
  assignee?: string;
}

export type TaskPatchInput = Partial<Pick<Task, 'assignee' | 'priorite' | 'canal' | 'description' | 'titre' | 'lien'>>;

/** An administrator a task can be assigned to (member of the institution `admin` group, /api/tasks/assignees). */
export interface TaskAssignee { username: string; name: string }

/** Choices of the assignee picker: the administrators, plus the current value when it is not one of them
 * (assignee typed freely before the picker) — flagged `stale` so that it is shown as such, not lost. */
export const assigneeOptions = (assignees: TaskAssignee[], current: string): (TaskAssignee & { stale?: boolean })[] => {
  const value = current.trim();
  if (!value || assignees.some((a) => a.username === value)) return assignees;
  return [...assignees, { username: value, name: '', stale: true }];
};

export const assigneeLabel = (a: TaskAssignee): string => (a.name ? `${a.name} (${a.username})` : a.username);

export const countOpenTasks = (tasks: Task[]): number => tasks.filter((x) => isOpenStatus(x.statut)).length;

/** Lab filter value of the tasks without a real lab: empty, or the « zzz » parking lab of the Annuaire. */
export const NO_TASK_LAB = '-';
/** Lab filter value of a task (the lab acronym, or NO_TASK_LAB). */
export const taskLabKey = (labo: string | null | undefined): string => {
  const lab = String(labo ?? '').trim();
  return !lab || lab.toLowerCase() === 'zzz' ? NO_TASK_LAB : lab;
};
/** Labs offered by the « À traiter › Tâches » lab filter: every lab that has a task (closed ones too,
 * so that a selection survives the status filter), alphabetical, with its open-task count; the
 * tasks without a lab last. */
export const taskLabOptions = (tasks: Task[]): { lab: string; open: number }[] => {
  const open = new Map<string, number>();
  for (const x of tasks) {
    const lab = taskLabKey(x.labo);
    open.set(lab, (open.get(lab) ?? 0) + (isOpenStatus(x.statut) ? 1 : 0));
  }
  return [...open.entries()]
    .map(([lab, n]) => ({ lab, open: n }))
    .sort((a, b) => (a.lab === NO_TASK_LAB ? 1 : b.lab === NO_TASK_LAB ? -1 : a.lab.localeCompare(b.lab, 'fr', { sensitivity: 'base' })));
};

/** One exported ABES row, as sent to /api/tasks/abes-sent (lib/abesExport.ts abesTaskTypes). */
interface AbesSentItem { rowId: number; uid: string; types: string[] }

// ── API client ─────────────────────────────────────────────────────────────
/** `origin`: who makes the write when it is not the person's own click (the page assistant), recorded in the audit log. */
async function request<T>(url: string, init?: RequestInit, origin?: AuditOrigin): Promise<T> {
  const resp = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...originHeaders(origin), ...(init?.headers || {}) } });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(translateApiError(String((data as { error?: unknown }).error || '')) || `HTTP ${resp.status}`);
  return data as T;
}

export const TasksApi = {
  list: () => request<{ tasks: Task[] }>('/api/tasks').then((d) => d.tasks),
  events: (id: number) => request<{ events: TaskEvent[] }>(`/api/tasks/${id}/events`).then((d) => d.events),
  create: (input: TaskCreateInput, origin?: AuditOrigin) =>
    request<{ task: Task }>('/api/tasks', { method: 'POST', body: JSON.stringify(input) }, origin).then((d) => d.task),
  patch: (id: number, patch: TaskPatchInput, origin?: AuditOrigin) =>
    request<{ task: Task }>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }, origin).then((d) => d.task),
  transition: (id: number, statut: TaskStatus, extra: { motif?: string; resolution?: string } = {}, origin?: AuditOrigin) =>
    request<{ task: Task }>(`/api/tasks/${id}/transition`, { method: 'POST', body: JSON.stringify({ statut, ...extra }) }, origin).then((d) => d.task),
  /** « I don't know »: to the central team with a note, or (`back`, super admin) back to the lab. */
  handOver: (id: number, body: { note?: string; back?: boolean }, origin?: AuditOrigin) =>
    request<{ task: Task }>(`/api/tasks/${id}/handover`, { method: 'POST', body: JSON.stringify(body) }, origin).then((d) => d.task),
  abesSent: (date: string, items: AbesSentItem[], origin?: AuditOrigin) =>
    request<{ closed: number }>('/api/tasks/abes-sent', { method: 'POST', body: JSON.stringify({ date, items }) }, origin).then((d) => d.closed),
  addEvent: (id: number, action: 'commentaire' | 'email_prepare', detail: string, origin?: AuditOrigin) =>
    request<{ event: TaskEvent }>(`/api/tasks/${id}/events`, { method: 'POST', body: JSON.stringify({ action, detail }) }, origin).then((d) => d.event),
  /** null: the list is unavailable on this instance (no Keycloak admin account) → free username. */
  assignees: () => request<{ assignees: TaskAssignee[] | null }>('/api/tasks/assignees').then((d) => d.assignees),
};

let assigneesLoad: Promise<TaskAssignee[] | null> | null = null;
/** Administrators, fetched once per page load (shared by the form and every task detail); null on failure. */
export const loadTaskAssignees = (): Promise<TaskAssignee[] | null> => {
  assigneesLoad ??= TasksApi.assignees().catch(() => { assigneesLoad = null; return null; });
  return assigneesLoad;
};
