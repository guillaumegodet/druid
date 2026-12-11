/**
 * @file follow_up.mjs
 * @description « Mon suivi » (follow-up of the labs): who handles each task type and the dashboard card it is counted
 * in. Single definition, shared by lib/followUp.ts (front, server bundle) and the Node side (server.cjs routes, task
 * jobs, through `require()` of this ES module, supported by Node 24). It lives under scripts/lib/ because the Docker
 * image ships scripts/ but not lib/ (docs/contribuer/conventions.md, « Code partagé entre lib/ et les scripts »).
 *
 * Audiences: `management` = the administrative manager of a lab (arrivals, departures, records), `identifiers` = the
 * HAL correspondent of the library (researcher identifiers), `central` = the Druid team only (« À traiter » stays its
 * global view). Every task type of scripts/lib/tasks_schema.cjs belongs to exactly one family (checked by
 * lib/__tests__/followUp.test.ts). The cards that do not come from tasks (LDAP arrivals, alignment) live in
 * lib/followUp.ts.
 */

/** @typedef {'management' | 'identifiers' | 'central'} FollowUpAudience */

/** @type {readonly FollowUpAudience[]} */
export const FOLLOW_UP_AUDIENCES = Object.freeze(['management', 'identifiers', 'central']);

/** Families counted from the open tasks: id → audience and task types. */
export const TASK_FAMILIES = Object.freeze({
  departures: { audience: 'management', types: ['parcours_depart_confirme', 'parcours_depart_declare', 'parcours_depart_observe', 'rh_depart', 'rh_retraite', 'rh_mutation', 'rh_deces', 'annuaire_hebergement_fin'] },
  undated_departures: { audience: 'management', types: ['annuaire_depart_sans_date'] },
  still_here: { audience: 'management', types: ['parcours_statut_incoherent'] },
  new_doctors: { audience: 'management', types: ['annuaire_doctorant_docteur'] },
  records: { audience: 'management', types: ['annuaire_employeur_a_renseigner', 'annuaire_appartenance_a_qualifier', 'annuaire_fin_emploi', 'annuaire_double_rattachement'] },
  contact: { audience: 'identifiers', types: ['orcid_deux_ids', 'orcid_absent', 'orcid_profil_vide', 'orcid_ajouter_poste', 'orcid_relier_scopus', 'hal_deux_idhal', 'hal_idhal_absent', 'hal_affiliation_obsolete', 'openalex_deux_auteurs', 'scopus_deux_ids', 'scopus_profil_errone'] },
  doubtful: { audience: 'identifiers', types: ['parcours_identifiant_suspect', 'annuaire_doctorant_these_ancienne', 'annuaire_identifiant_partage'] },
  // IdRef records stay with the central team: their corrections are made by a qualified cataloguer.
  central: { audience: 'central', types: ['idref_ajouter_orcid', 'idref_ajouter_idhal', 'idref_corriger_dates', 'idref_deces', 'idref_corriger_affiliation', 'idref_fusionner', 'idref_creer', 'idref_corriger_nom', 'annuaire_doublon', 'annuaire_doublon_a_verifier', 'annuaire_uid_ldap', 'sovisu_ancienne_personne', 'sovisuplus_retrait_identifiant', 'sovisuplus_identifiant_remplace', 'sovisuplus_identifiant_different', 'openalex_affiliation', 'autre'] },
});

/** @type {Map<string, string>} task type → family */
const FAMILY_OF_TYPE = new Map(Object.entries(TASK_FAMILIES).flatMap(([family, { types }]) => types.map((type) => [type, family])));

/**
 * Family of a task type; an unknown type stays with the central team.
 * @param {string} type
 * @returns {string}
 */
export const familyOfTaskType = (type) => FAMILY_OF_TYPE.get(type) ?? 'central';

/**
 * Audience of a task type; an unknown type stays with the central team.
 * @param {string} type
 * @returns {FollowUpAudience}
 */
export const audienceOfTaskType = (type) => /** @type {FollowUpAudience} */ (TASK_FAMILIES[familyOfTaskType(type)].audience);
