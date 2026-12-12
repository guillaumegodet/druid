/**
 * « Mon suivi » (follow-up of the labs) — catalogue of the actions shown to the people who follow a lab: the cards of
 * the dashboard (one per family), who sees them (audience), and, for each task type a correspondent handles, a
 * plain-language « why » and « what to do ».
 *
 * The families and audiences are in lib/followUpFamilies.ts (no Lingui macro: the server bundle reads them too); this
 * module adds the texts (Lingui) of the cards and of the task types a correspondent handles.
 */
import { msg, plural, t } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import type { TaskType } from './tasks';
import type { AlignFamily, FollowUpAudience, FollowUpFamily, TaskFamily } from './followUpFamilies';

interface FollowUpCard {
  audience: Exclude<FollowUpAudience, 'central'>;
  /** Title after the number, in the plural form the number needs (« 9 departures to confirm »). */
  title: (count: number) => string;
  /** One line under the title: why it is there. */
  hint: MessageDescriptor;
}

/** Cards of the dashboard, in display order within each audience. */
export const FOLLOW_UP_CARDS: Record<FollowUpFamily, FollowUpCard> = {
  arrivals: {
    audience: 'management',
    title: (n) => plural(n, { one: 'arrival to add', other: 'arrivals to add' }),
    hint: msg`University accounts created in your lab with no Druid record yet`,
  },
  new_arrivals: {
    audience: 'management',
    title: (n) => plural(n, { one: 'new arrival to complete', other: 'new arrivals to complete' }),
    hint: msg`Joined less than a year ago: membership type, arrival date or team missing`,
  },
  departures: {
    audience: 'management',
    title: (n) => plural(n, { one: 'departure to confirm', other: 'departures to confirm' }),
    hint: msg`A source says the person left or is leaving: enter the date`,
  },
  undated_departures: {
    audience: 'management',
    title: (n) => plural(n, { one: 'departure without a date', other: 'departures without a date' }),
    hint: msg`The person left, but the end of the membership is missing`,
  },
  still_here: {
    audience: 'management',
    title: (n) => plural(n, { one: 'person still in the lab?', other: 'people still in the lab?' }),
    hint: msg`Shown as gone, but recently publishing with the lab`,
  },
  new_doctors: {
    audience: 'management',
    title: (n) => plural(n, { one: 'PhD student now a doctor', other: 'PhD students now doctors' }),
    hint: msg`Thesis defended: did they leave or stay with a new status?`,
  },
  records: {
    audience: 'management',
    title: (n) => plural(n, { one: 'record to complete', other: 'records to complete' }),
    hint: msg`Employer, main lab or end of employment to enter`,
  },
  proposed: {
    audience: 'identifiers',
    title: (n) => plural(n, { one: 'identifier proposed', other: 'identifiers proposed' }),
    hint: msg`Reliable matches: one click each`,
  },
  review: {
    audience: 'identifiers',
    title: (n) => plural(n, { one: 'case to review', other: 'cases to review' }),
    hint: msg`Several candidates with a clue, diverging names or identifiers`,
  },
  contact: {
    audience: 'identifiers',
    title: (n) => plural(n, { one: 'researcher to contact', other: 'researchers to contact' }),
    hint: msg`Two ORCID, two IdHAL, a profile to fix: a ready-to-copy email`,
  },
  doubtful: {
    audience: 'identifiers',
    title: (n) => plural(n, { one: 'doubtful identifier', other: 'doubtful identifiers' }),
    hint: msg`An identifier that may belong to a namesake`,
  },
};

/** Name of a family of tasks, without a number (filter of the task list, banner of « Mon suivi »). */
export const familyLabel = (family: TaskFamily | AlignFamily): string => {
  if (family === 'central') return t`Central team`;
  const title = FOLLOW_UP_CARDS[family].title(2);
  return title.charAt(0).toUpperCase() + title.slice(1);
};

/** « Why » and « what to do » of each task type a correspondent handles (the central types keep their label only). */
export const TASK_GUIDANCE: Partial<Record<TaskType, { why: MessageDescriptor; todo: MessageDescriptor }>> = {
  parcours_depart_confirme: {
    why: msg`Several sources (ORCID, publications, university account) show that this person left the lab.`,
    todo: msg`Confirm the departure with its date. The year or the month is enough.`,
  },
  parcours_depart_declare: {
    why: msg`The person's ORCID profile shows a position elsewhere, or the end of the position here.`,
    todo: msg`Confirm the departure with its date, or say the person is still in the lab.`,
  },
  parcours_depart_observe: {
    why: msg`The recent publications of this person are signed with another institution.`,
    todo: msg`Confirm the departure with its date, or say the person is still in the lab.`,
  },
  rh_depart: {
    why: msg`Human resources reported the departure of this person.`,
    todo: msg`Confirm the departure with its date.`,
  },
  rh_retraite: {
    why: msg`Human resources reported the retirement of this person.`,
    todo: msg`Confirm the departure with its date, unless the person stays as emeritus.`,
  },
  rh_mutation: {
    why: msg`Human resources reported the transfer of this person.`,
    todo: msg`Confirm the departure with its date.`,
  },
  rh_deces: {
    why: msg`Human resources reported the death of this person.`,
    todo: msg`Enter the date; the record is then shown as gone.`,
  },
  annuaire_hebergement_fin: {
    why: msg`The university account of this person, employed elsewhere and hosted here, is closing.`,
    todo: msg`Confirm the departure with its date, or say the person is still in the lab.`,
  },
  annuaire_depart_sans_date: {
    why: msg`A list said this person was leaving, but gave no date.`,
    todo: msg`Enter the end of the membership, or confirm the membership if the person stays.`,
  },
  annuaire_depart_a_dater: {
    why: msg`Druid counts this person as gone or leaving (university account closed or closing, retirement), but the record has no end date.`,
    todo: msg`Enter the end of the membership.`,
  },
  annuaire_arrivee_a_completer: {
    why: msg`This person joined the lab less than a year ago and the membership misses its type, arrival date or team.`,
    todo: msg`Complete the membership on the record (the task lists what is missing).`,
  },
  parcours_statut_incoherent: {
    why: msg`The record is closed, yet this person recently published with the lab.`,
    todo: msg`If the person came back, enter the date of return; otherwise close this task.`,
  },
  annuaire_doctorant_docteur: {
    why: msg`This PhD student defended the thesis (theses.fr).`,
    todo: msg`Say whether the person left the lab (date proposed: the defence) or stays with a new status.`,
  },
  annuaire_employeur_a_renseigner: {
    why: msg`The record has no employer, so Druid cannot tell whether the person is staff of the university.`,
    todo: msg`Enter the employer.`,
  },
  annuaire_appartenance_a_qualifier: {
    why: msg`This person appears in several labs and Druid does not know which membership is the main one.`,
    todo: msg`Choose the main membership; say whether the others are current or ended.`,
  },
  annuaire_fin_emploi: {
    why: msg`A source gives an end of employment that the record does not have.`,
    todo: msg`Enter the end of employment.`,
  },
  annuaire_double_rattachement: {
    why: msg`A reliable list places this person in two labs.`,
    todo: msg`Choose the main membership; enter the end of the other one if it is over.`,
  },
  orcid_deux_ids: {
    why: msg`This researcher has two ORCID profiles.`,
    todo: msg`Send the ready-to-copy email asking the researcher to merge them.`,
  },
  orcid_absent: {
    why: msg`This researcher has no ORCID.`,
    todo: msg`Send the ready-to-copy email inviting the researcher to create one.`,
  },
  orcid_profil_vide: {
    why: msg`The ORCID profile of this researcher shows only a name.`,
    todo: msg`Send the ready-to-copy email inviting the researcher to complete it.`,
  },
  orcid_ajouter_poste: {
    why: msg`The ORCID profile of this researcher does not mention the position here.`,
    todo: msg`Send the ready-to-copy email asking the researcher to add it.`,
  },
  orcid_relier_scopus: {
    why: msg`The Scopus profile of this researcher is not linked to the ORCID profile.`,
    todo: msg`Send the ready-to-copy email asking the researcher to link them.`,
  },
  hal_deux_idhal: {
    why: msg`This researcher has two IdHAL.`,
    todo: msg`Send the ready-to-copy email; the merge is made by the HAL support.`,
  },
  hal_idhal_absent: {
    why: msg`This researcher has no IdHAL.`,
    todo: msg`Send the ready-to-copy email inviting the researcher to create one.`,
  },
  hal_affiliation_obsolete: {
    why: msg`The HAL profile of this researcher shows an old affiliation.`,
    todo: msg`Send the ready-to-copy email asking the researcher to update it.`,
  },
  openalex_deux_auteurs: {
    why: msg`The publications of this researcher are split between several OpenAlex profiles.`,
    todo: msg`Send the ready-to-copy email explaining how to claim and merge them.`,
  },
  scopus_deux_ids: {
    why: msg`This researcher has two Scopus author profiles.`,
    todo: msg`Send the ready-to-copy email; the merge is requested from Scopus.`,
  },
  scopus_profil_errone: {
    why: msg`The Scopus profile of this researcher mixes in someone else's publications.`,
    todo: msg`Send the ready-to-copy email asking the researcher to request the fix.`,
  },
  parcours_identifiant_suspect: {
    why: msg`The publications behind these identifiers never mention the university: they may belong to a namesake.`,
    todo: msg`Check the identifier; remove it from the record if it is not this person's.`,
  },
  annuaire_doctorant_these_ancienne: {
    why: msg`The IdRef of this PhD student holds a thesis defended long ago: it may be a namesake.`,
    todo: msg`Check the IdRef; remove it from the record if it is not this person's.`,
  },
  annuaire_identifiant_partage: {
    why: msg`The same identifier is on two records of different people.`,
    todo: msg`Remove it from the record of the person it does not belong to.`,
  },
};
