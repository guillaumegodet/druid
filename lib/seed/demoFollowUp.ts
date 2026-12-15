// Fictitious data of the « Mon suivi » page of the public demo (docs/domaines/taches-doublons.md, « La synthèse de Mon
// suivi »): the portfolio of the anonymous visitor, the tasks of the labs (open, waiting, settled over the last days, and
// those of the other audiences, which the visitor does not see), the gaps of the directory the quality indicators count,
// the « unknown » answers, the confirmations of the memberships by a reliable list, the alignment candidates decided and
// three recent arrivals. Pure: everything names researchers of instances/demo/demo-data.mjs by uid; the database part is
// lib/seed/loadDemoFollowUp.ts. Nothing here is real. Deterministic, except the dates, set relative to the day of the
// seed so that the arrivals stay recent and the settled cases stay within the 30 days the summary counts.
import tasksSchema from '../../scripts/lib/tasks_schema.cjs';
import type { FollowerRole } from '../labFollowers';
import type { UnknownField } from '../followUpQuality';

/** A researcher of demo-data.mjs, the fields read here. */
export interface DemoFollowUpRow {
  uid_dyna: string;
  Nom: string;
  Prenom: string;
  LABO: string;
}

/** Login of the anonymous visitor of a read-only instance (functions/api/me.js): the slug of the instance. */
export const DEMO_VISITOR = 'demo';
/** Rules of scripts/sync_tasks.cjs sign their tasks and events so. */
const RULES_AUTHOR = 'druid:regles';
const CENTRAL_TEAM = 'equipe-druid';

export interface DemoTaskEvent { at: string; author: string; action: string; detail: string }

export interface DemoTask {
  uid: string;
  personName: string;
  lab: string;
  type: string;
  base: string;
  channel: string;
  title: string;
  description: string;
  status: 'a_faire' | 'en_cours' | 'en_attente' | 'fait' | 'resolue_auto';
  /** `regle:<rule>` for a task of a detection rule, `manuel` otherwise. */
  origin: string;
  key: string | null;
  createdAt: string;
  createdBy: string;
  takenBy: string | null;
  takenAt: string | null;
  waitingReason: string | null;
  doneBy: string | null;
  doneAt: string | null;
  resolution: string | null;
  verifiedAt: string | null;
  events: DemoTaskEvent[];
}

/** What changes on a membership (the person's membership in its lab) after the directory is loaded. */
export interface DemoMembershipEdit {
  uid: string;
  lab: string;
  /** Membership type: null = not filled in. */
  type?: null;
  /** Arrival date (fuzzy): null = not filled in. */
  startDate?: string | null;
  /** No team any more. */
  noTeam?: true;
  confirmation?: { on: string; source: string; by: string };
}

/** What changes on a person: an employment start moved with a recent arrival, an employer removed. */
export interface DemoPersonEdit { uid: string; employmentStart?: string; noEmployer?: true }

export interface DemoUnknownAnswer { uid: string; lab: string; field: UnknownField; at: string }

export interface DemoAlignmentDecision {
  uid: string;
  source: 'orcid' | 'hal' | 'openalex';
  /** The identifier of the record for an accepted candidate; another, fictitious, for a rejected one. */
  candidate: 'record' | string;
  decision: 'Validé' | 'Rejeté';
  decidedAt: string;
}

/** A PhD student whose thesis theses.fr now gives as defended (the task « new doctor » quotes it). */
export interface DemoThesisDefence { uid: string; defendedOn: string }

export interface DemoFollowUp {
  visitor: string;
  followers: { lab: string; role: FollowerRole }[];
  tasks: DemoTask[];
  memberships: DemoMembershipEdit[];
  persons: DemoPersonEdit[];
  unknown: DemoUnknownAnswer[];
  decisions: DemoAlignmentDecision[];
  defences: DemoThesisDefence[];
}

const DAY_MS = 24 * 3600 * 1000;
/** Day `n` days before `today` (YYYY-MM-DD). */
const daysBefore = (today: string, n: number): string => new Date(Date.parse(`${today}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
/** Time of day `n` days before `today` (ISO), at a fixed office hour. */
const at = (today: string, n: number, hour = 9, minute = 0): string =>
  new Date(Date.parse(`${daysBefore(today, n)}T00:00:00Z`) + (hour * 60 + minute) * 60000).toISOString();
/** DD/MM/YYYY: what the descriptions of the rules quote (the « new doctor » action reads « soutenue le DD/MM/YYYY »). */
const frDate = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const frMonth = (ymd: string): string => `${MONTHS_FR[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;

/** Portfolio of the visitor: both roles on LIRA, the lab management of BIOS, the identifiers of LMD. */
const FOLLOWERS: { lab: string; role: FollowerRole }[] = [
  { lab: 'LIRA', role: 'management' }, { lab: 'LIRA', role: 'identifiers' }, { lab: 'BIOS', role: 'management' }, { lab: 'LMD', role: 'identifiers' },
];

/** Recent arrivals: [uid, days since the arrival]. Their employment starts the same day. */
const ARRIVALS: [string, number][] = [['pasquier-a', 40], ['masson-m', 92], ['petit-l', 58]];

/** Confirmations by a reliable list: [lab, days ago, source, account, uids]. */
const CONFIRMATIONS: [string, number, (day: string) => string, string, string[]][] = [
  ['LIRA', 20, (d) => `Liste du LIRA transmise le ${frDate(d)}`, DEMO_VISITOR,
    ['roussel-c', 'lefevre-h', 'dasilva-i', 'marchand-t', 'bonnet-p', 'laurent-r', 'hamon-m', 'jacquet-o', 'texier-j']],
  // More than 18 months ago: « to confirm again ».
  ['LIRA', 640, (d) => `Liste du LIRA (bilan d'activité, ${frMonth(d)})`, CENTRAL_TEAM, ['laurent-h', 'sabatier-m', 'colas-r', 'nguyen-l', 'weber-f']],
  ['BIOS', 240, (d) => `Liste RH de BIOS (${frMonth(d)})`, CENTRAL_TEAM, ['garnier-s', 'faure-a', 'morel-j', 'barbier-a', 'delmas-r', 'jourdan-r']],
  ['BIOS', 760, (d) => `Liste de BIOS (${frMonth(d)})`, CENTRAL_TEAM, ['guerin-s', 'laurent-p', 'quere-b']],
  ['LMD', 95, (d) => `Liste du LMD transmise le ${frDate(d)}`, CENTRAL_TEAM,
    ['chevalier-a', 'henry-m', 'robin-c', 'lambert-g', 'bertin-b', 'ferrand-i', 'gauthier-h', 'hamon-y', 'noel-i', 'vidal-l']],
];

/** Gaps of the directory the quality indicators count (beyond the arrivals). */
const NO_TYPE: [string, string][] = [['LIRA', 'texier-j'], ['LIRA', 'jacquet-o'], ['LIRA', 'kerbrat-m'], ['LIRA', 'brunet-n'], ['BIOS', 'guerin-i'], ['BIOS', 'vasseur-y'], ['BIOS', 'ollivier-e']];
/** Arrival dates too vague (the year alone since 2020) or missing; Druid proposes the employment start when it can. */
const VAGUE_START: [string, string, string | null][] = [['LIRA', 'jourdan-k', '2022'], ['LIRA', 'sabatier-m', null], ['LIRA', 'weber-f', '2023'], ['BIOS', 'carpentier-y', '2021'], ['BIOS', 'laurent-p', null]];
const NO_TEAM: [string, string][] = [['LIRA', 'colas-r']];

type TaskSpec = {
  uid: string;
  lab: string;
  type: string;
  status?: DemoTask['status'];
  /** Days since the creation. */
  created: number;
  /** Rule of scripts/sync_tasks.cjs that created it; absent = created by hand by the central team. */
  rule?: string;
  description: string;
  taken?: number;
  waiting?: { days: number; reason: string };
  done?: { days: number; by: string; resolution: string };
  comments?: { days: number; author: string; text: string }[];
};

const titleOf = (type: string, name: string): string => `${(tasksSchema.TITLES_FR as Record<string, string>)[type]} — ${name}`;

/** Fictitious data of « Mon suivi » for the researchers of the demo, relative to `today` (YYYY-MM-DD). Throws when a
 * researcher named here is missing from demo-data.mjs (the scenario would be silently incomplete). */
export const demoFollowUp = (rows: DemoFollowUpRow[], today: string): DemoFollowUp => {
  const byUid = new Map(rows.map((r) => [r.uid_dyna, r]));
  const person = (uid: string) => {
    const r = byUid.get(uid);
    if (!r) throw new Error(`demo follow-up: unknown researcher ${uid}`);
    return r;
  };
  const nameOf = (uid: string) => `${person(uid).Prenom} ${person(uid).Nom}`;
  const day = (n: number) => daysBefore(today, n);

  const arrival = (uid: string) => day(ARRIVALS.find(([u]) => u === uid)![1]);
  const defence = day(25);
  const retirement = daysBefore(today, -75);

  const specs: TaskSpec[] = [
    // ── LIRA, lab management ──
    { uid: 'pasquier-a', lab: 'LIRA', type: 'annuaire_arrivee_a_completer', created: 39, rule: 'arrivee_a_completer',
      description: `Arrivée le ${frDate(arrival('pasquier-a'))} : type d'appartenance et équipe à renseigner.` },
    { uid: 'masson-m', lab: 'LIRA', type: 'annuaire_arrivee_a_completer', created: 90, rule: 'arrivee_a_completer',
      description: `Arrivée le ${frDate(arrival('masson-m'))} : type d'appartenance et équipe à renseigner.` },
    { uid: 'texier-r', lab: 'LIRA', type: 'parcours_depart_declare', created: 12, rule: 'parcours_depart',
      description: `ORCID : poste à l'Université de Démonstration terminé en ${frMonth(day(45))} ; nouveau poste déclaré à l'Université d'Exemple.` },
    { uid: 'noel-r', lab: 'LIRA', type: 'parcours_depart_observe', created: 16, rule: 'parcours_depart', status: 'en_cours', taken: 3,
      description: 'Aucune publication signée LIRA depuis 2024 ; trois publications récentes avec l\'affiliation « Institut d\'Exemple ».',
      comments: [{ days: 3, author: DEMO_VISITOR, text: 'Question posée au directeur du laboratoire.' }] },
    { uid: 'laurent-h', lab: 'LIRA', type: 'annuaire_depart_a_dater', created: 6, rule: 'depart_a_dater',
      description: `Compte universitaire fermé le ${frDate(day(8))} ; aucune date de fin d'appartenance au LIRA.` },
    { uid: 'nguyen-l', lab: 'LIRA', type: 'annuaire_doctorant_docteur', created: 9, rule: 'doctorant_docteur',
      description: `theses.fr : thèse soutenue le ${frDate(defence)}. Docteure : statut à mettre à jour, ou départ du laboratoire.` },
    { uid: 'bonnet-p', lab: 'LIRA', type: 'annuaire_double_rattachement', created: 20, status: 'en_attente',
      description: 'Liste de la direction de la recherche : rattaché au LIRA et au LMD. Quelle est l\'appartenance principale ?',
      waiting: { days: 14, reason: `Question posée à la direction du LIRA le ${frDate(day(14))}` } },
    { uid: 'brunet-n', lab: 'LIRA', type: 'annuaire_employeur_a_renseigner', created: 15, rule: 'employeur_a_renseigner',
      description: 'Post-doctorant sans employeur sur sa fiche.' },
    // ── LIRA, identifiers ──
    { uid: 'brunet-n', lab: 'LIRA', type: 'orcid_absent', created: 25, rule: 'orcid_absent',
      description: 'Aucun ORCID connu : inviter le chercheur à en créer un et à le relier à son poste.' },
    { uid: 'kerbrat-m', lab: 'LIRA', type: 'hal_idhal_absent', created: 35, rule: 'hal_idhal_absent', status: 'en_attente',
      description: 'Doctorante sans IdHAL : 4 dépôts HAL à son nom.',
      waiting: { days: 30, reason: `Courriel envoyé le ${frDate(day(30))}, relancé le ${frDate(day(9))}` } },
    { uid: 'dasilva-i', lab: 'LIRA', type: 'orcid_deux_ids', created: 8, rule: 'orcid_deux_ids', status: 'en_cours', taken: 2,
      description: 'Deux profils ORCID : le second, créé en 2019, ne porte aucune publication.' },
    { uid: 'sabatier-m', lab: 'LIRA', type: 'parcours_identifiant_suspect', created: 4, rule: 'parcours_identifiant_suspect',
      description: 'Le profil OpenAlex de la fiche n\'a jamais été affilié à l\'Université de Démonstration : homonyme ?' },
    // ── BIOS, lab management ──
    { uid: 'petit-l', lab: 'BIOS', type: 'annuaire_arrivee_a_completer', created: 55, rule: 'arrivee_a_completer',
      description: `Arrivée en ${arrival('petit-l').slice(0, 4)} : date d'arrivée à préciser (le mois au moins).` },
    { uid: 'guerin-s', lab: 'BIOS', type: 'rh_retraite', created: 10,
      description: `Liste RH : départ à la retraite le ${frDate(retirement)}.` },
    { uid: 'perrin-o', lab: 'BIOS', type: 'parcours_statut_incoherent', created: 18, rule: 'parcours_statut_incoherent',
      description: 'Fiche close le 31/08/2024, mais deux publications signées BIOS cette année.' },
    { uid: 'texier-y', lab: 'BIOS', type: 'annuaire_depart_a_dater', created: 2, rule: 'depart_a_dater',
      description: `Compte universitaire fermé le ${frDate(day(4))} ; aucune date de fin d'appartenance à BIOS.` },
    { uid: 'faure-a', lab: 'BIOS', type: 'annuaire_appartenance_a_qualifier', created: 28, rule: 'appartenance_a_qualifier', status: 'en_attente',
      description: 'Deux lignes d\'annuaire (BIOS et équipe Gen-Démo, BIOS seul) : simultanées ou successives ?',
      waiting: { days: 21, reason: 'En attente de la liste de l\'équipe Gen-Démo' } },
    // ── Not in the visitor's portfolio: BIOS identifiers, LMD management, the central team ──
    { uid: 'delmas-r', lab: 'BIOS', type: 'hal_deux_idhal', created: 13, rule: 'hal_deux_idhal', description: 'Deux IdHAL pour la même personne.' },
    { uid: 'ferrand-p', lab: 'LMD', type: 'annuaire_depart_a_dater', created: 5, rule: 'depart_a_dater', description: 'Compte universitaire fermé ; aucune date de fin d\'appartenance au LMD.' },
    { uid: 'kerbrat-m', lab: 'LIRA', type: 'idref_creer', created: 10, rule: 'idref_creer', description: 'Doctorante sans notice IdRef.' },
    { uid: 'lefevre-h', lab: 'LIRA', type: 'idref_ajouter_orcid', created: 22, rule: 'idref_ajouter_orcid', description: 'La notice IdRef ne porte pas l\'ORCID de la fiche.' },
    // ── LMD, identifiers ──
    { uid: 'henry-m', lab: 'LMD', type: 'openalex_deux_auteurs', created: 14, rule: 'openalex_deux_auteurs',
      description: 'Deux profils OpenAlex se partagent ses publications.' },
    { uid: 'olivier-s', lab: 'LMD', type: 'annuaire_doctorant_these_ancienne', created: 7, rule: 'doctorant_these_ancienne',
      description: 'L\'IdRef de la fiche porte une thèse soutenue en 1998 : homonyme ?' },
    { uid: 'robin-c', lab: 'LMD', type: 'hal_affiliation_obsolete', created: 5, rule: 'hal_affiliation_obsolete', status: 'en_cours', taken: 1,
      description: 'Son profil HAL indique encore le laboratoire de sa thèse.' },
    { uid: 'huet-m', lab: 'LMD', type: 'orcid_absent', created: 30, rule: 'orcid_absent',
      description: 'Aucun ORCID connu : inviter le chercheur à en créer un.' },
    // ── Settled over the last 30 days (« cases settled »), and one before ──
    { uid: 'mallet-a', lab: 'LIRA', type: 'annuaire_arrivee_a_completer', created: 40, rule: 'arrivee_a_completer', status: 'fait',
      description: 'Type d\'appartenance et équipe à renseigner.', taken: 18, done: { days: 17, by: DEMO_VISITOR, resolution: 'Type d\'appartenance et équipe renseignés.' } },
    { uid: 'colas-r', lab: 'LIRA', type: 'parcours_depart_observe', created: 33, rule: 'parcours_depart', status: 'fait',
      description: 'Moins de publications signées LIRA cette année.', done: { days: 24, by: DEMO_VISITOR, resolution: 'Toujours au laboratoire (congé de recherche).' } },
    { uid: 'pasquier-a', lab: 'LIRA', type: 'orcid_absent', created: 38, rule: 'orcid_absent', status: 'fait',
      description: 'Aucun ORCID connu.', done: { days: 6, by: DEMO_VISITOR, resolution: 'ORCID créé par la doctorante et ajouté à sa fiche.' } },
    { uid: 'marchand-t', lab: 'LIRA', type: 'hal_idhal_absent', created: 45, rule: 'hal_idhal_absent', status: 'resolue_auto',
      description: 'Pas d\'IdHAL.', done: { days: 11, by: RULES_AUTHOR, resolution: 'La règle hal_idhal_absent ne détecte plus la situation' } },
    { uid: 'ollivier-e', lab: 'BIOS', type: 'annuaire_arrivee_a_completer', created: 50, rule: 'arrivee_a_completer', status: 'fait',
      description: 'Date d\'arrivée à préciser.', done: { days: 26, by: DEMO_VISITOR, resolution: 'Date d\'arrivée saisie.' } },
    { uid: 'perrin-o', lab: 'BIOS', type: 'annuaire_depart_sans_date', created: 60, rule: 'depart_sans_date', status: 'resolue_auto',
      description: 'Départ annoncé sans date.', done: { days: 21, by: RULES_AUTHOR, resolution: 'Fin d\'appartenance saisie (31/08/2024)' } },
    { uid: 'gauthier-h', lab: 'LMD', type: 'hal_deux_idhal', created: 19, rule: 'hal_deux_idhal', status: 'fait',
      description: 'Deux IdHAL.', done: { days: 3, by: DEMO_VISITOR, resolution: 'Fusion faite par le support HAL.' } },
    { uid: 'jourdan-k', lab: 'LIRA', type: 'annuaire_arrivee_a_completer', created: 120, rule: 'arrivee_a_completer', status: 'fait',
      description: 'Équipe à renseigner.', done: { days: 64, by: DEMO_VISITOR, resolution: 'Équipe Net-Démo.' } },
  ];

  const tasks = specs.map((s): DemoTask => {
    const meta = (tasksSchema.TASK_TYPES as Record<string, { base: string; canal: string }>)[s.type];
    if (!meta) throw new Error(`demo follow-up: unknown task type ${s.type}`);
    const name = nameOf(s.uid);
    const createdBy = s.rule ? RULES_AUTHOR : CENTRAL_TEAM;
    const status = s.status ?? 'a_faire';
    const events: DemoTaskEvent[] = [{ at: at(today, s.created, 6, 30), author: createdBy, action: 'creation', detail: s.rule ? `Détectée par la règle ${s.rule}` : 'Créée à la main' }];
    const takenAt = s.taken !== undefined ? at(today, s.taken, 10, 15) : null;
    if (takenAt) events.push({ at: takenAt, author: DEMO_VISITOR, action: 'prise_en_charge', detail: '' });
    if (s.waiting) events.push({ at: at(today, s.waiting.days, 11), author: DEMO_VISITOR, action: 'en_attente', detail: s.waiting.reason });
    for (const c of s.comments ?? []) events.push({ at: at(today, c.days, 14, 40), author: c.author, action: 'commentaire', detail: c.text });
    const doneAt = s.done ? at(today, s.done.days, s.done.by === RULES_AUTHOR ? 6 : 15, 30) : null;
    if (s.done) events.push({ at: doneAt!, author: s.done.by, action: status === 'resolue_auto' ? 'resolution_auto' : 'fait', detail: s.done.resolution });
    events.sort((a, b) => a.at.localeCompare(b.at));
    return {
      uid: s.uid, personName: name, lab: s.lab, type: s.type, base: meta.base, channel: meta.canal, title: titleOf(s.type, name),
      description: s.description, status, origin: s.rule ? `regle:${s.rule}` : 'manuel', key: s.rule ? `${s.type}:${s.uid}` : null,
      createdAt: events[0].at, createdBy,
      takenBy: takenAt || s.waiting ? DEMO_VISITOR : null, takenAt: takenAt ?? (s.waiting ? at(today, s.waiting.days, 11) : null),
      waitingReason: s.waiting?.reason ?? null,
      doneBy: s.done?.by ?? null, doneAt, resolution: s.done?.resolution ?? null,
      // The rules saw the open situations again last night.
      verifiedAt: s.rule && !s.done ? at(today, 0, 5, 10) : null,
      events,
    };
  });

  const memberships: DemoMembershipEdit[] = [];
  const edit = (lab: string, uid: string, patch: Omit<DemoMembershipEdit, 'uid' | 'lab'>) => {
    person(uid);
    const e = memberships.find((m) => m.uid === uid && m.lab === lab);
    if (e) Object.assign(e, patch); else memberships.push({ uid, lab, ...patch });
  };
  // Arrivals: no confirmation yet; the two of LIRA miss their type and team, the one of BIOS knows the year only.
  edit('LIRA', 'pasquier-a', { startDate: arrival('pasquier-a'), type: null, noTeam: true });
  edit('LIRA', 'masson-m', { startDate: arrival('masson-m'), type: null, noTeam: true });
  edit('BIOS', 'petit-l', { startDate: arrival('petit-l').slice(0, 4) });
  for (const [lab, uid] of NO_TYPE) edit(lab, uid, { type: null });
  for (const [lab, uid, start] of VAGUE_START) edit(lab, uid, { startDate: start });
  for (const [lab, uid] of NO_TEAM) edit(lab, uid, { noTeam: true });
  for (const [lab, days, source, by, uids] of CONFIRMATIONS) {
    for (const uid of uids) edit(lab, uid, { confirmation: { on: day(days), source: source(day(days)), by } });
  }

  return {
    visitor: DEMO_VISITOR,
    followers: FOLLOWERS,
    tasks,
    memberships,
    persons: [...ARRIVALS.map(([uid]) => ({ uid, employmentStart: arrival(uid) })), { uid: 'brunet-n', noEmployer: true as const }]
      .map((p) => (person(p.uid), p)),
    unknown: [
      // The contract of the post-doc does not say: answered « unknown » by the visitor.
      { uid: 'brunet-n', lab: 'LIRA', field: 'membership_type', at: at(today, 15, 16) },
      // Attached to the lab's direction, no team.
      { uid: 'morel-j', lab: 'BIOS', field: 'team', at: at(today, 27, 10) },
      { uid: 'noel-p', lab: 'BIOS', field: 'team', at: at(today, 27, 10, 5) },
    ].map((u) => (person(u.uid), u as DemoUnknownAnswer)),
    decisions: ([
      ['lefevre-h', 'orcid', 'record', 'Validé', 4], ['roussel-c', 'hal', 'record', 'Validé', 9], ['dasilva-i', 'openalex', 'record', 'Validé', 12],
      ['bonnet-p', 'orcid', 'record', 'Validé', 19], ['marchand-t', 'openalex', 'A0000099901', 'Rejeté', 12],
      ['chevalier-a', 'orcid', 'record', 'Validé', 7], ['vidal-l', 'hal', 'record', 'Validé', 23],
    ] as const).map(([uid, source, candidate, decision, days]) => (person(uid), { uid, source, candidate, decision, decidedAt: at(today, days, 15) })),
    defences: [{ uid: (person('nguyen-l'), 'nguyen-l'), defendedOn: defence }],
  };
};
