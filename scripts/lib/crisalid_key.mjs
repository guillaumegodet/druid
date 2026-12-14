/**
 * @file crisalid_key.mjs
 * @description A person of the directory in CRISalid: its uid in the knowledge graph and SoVisu+ is `local-<key>`,
 * where the key is the key of the person in the directory (scripts/lib/person_key.mjs: its uid, else the UUID of the
 * person). people.csv writes the bare key (`tracking_id`, `local`) and the IKG adds the prefix. This module is the only
 * place that writes or reads the prefix for a person: lib/__tests__/crisalidKey.test.ts refuses it elsewhere. Structures
 * share the prefix (`local-<local_id>`) and keep their own code.
 *
 * Which persons enter CRISalid (people.csv) is decided here too (`entersCrisalid`), and read by the duplicate
 * detection (scripts/sync_tasks.cjs): two persons exported with the same identifier are refused by the IKG.
 *
 * Shared by lib/ (TypeScript) and the CommonJS scripts and server, like person_key.mjs.
 */

/** Prefix of the graph uid of a directory person. */
const PREFIX = 'local-';

/**
 * Graph uid of a directory person (`local-<key>`).
 * @param {string} key key of the person: uid, else UUID
 * @returns {string}
 */
export const crisalidPersonUid = (key) => `${PREFIX}${key}`;

/**
 * Key of the directory person named by a graph uid: `local-dupont-j` → `dupont-j`, `local-<UUID>` → the UUID; '' for a
 * person that does not come from the directory (another scheme, or the prefix alone).
 * @param {unknown} graphUid
 * @returns {string}
 */
export const personKeyOfCrisalidUid = (graphUid) => {
  const s = typeof graphUid === 'string' ? graphUid.trim() : '';
  return s.startsWith(PREFIX) ? s.slice(PREFIX.length).trim() : '';
};

/**
 * Identifiers the IKG harvests publications with (`PERSON_IDENTIFIER_PATTERNS` of the IKG): a record without uid
 * enters CRISalid with one of them (docs/domaines/graphe-crisalid.md, rule 2; OpenAlex, Bluesky, Mastodon do not count). Keys of
 * `Researcher.identifiers`, and the matching Annuaire columns.
 */
export const HARVESTABLE_IDENTIFIERS = Object.freeze([
  { field: 'orcid', column: 'ORCID' },
  { field: 'idref', column: 'IdRef' },
  { field: 'halId', column: 'IdHAL' },
  { field: 'halIdNum', column: 'IdHAL_i' },
  { field: 'scopusId', column: 'ID_SCOPUS' },
]);

/**
 * Harvestable identifiers of an Annuaire record (its primary values, as people.csv writes them), shaped like
 * `Researcher.identifiers` for `entersCrisalid`.
 * @param {Record<string, any>} fields record fields
 * @returns {Record<string, string>}
 */
export const identifiersOfRecord = (fields) => Object.fromEntries(HARVESTABLE_IDENTIFIERS
  .map(({ field, column }) => [field, fields?.[column] == null || fields[column] === 0 ? '' : String(fields[column]).trim()]));

/**
 * Instance option CRISALID_EXPORT_NO_UID: `on` exports the records without uid that carry a harvestable identifier,
 * anything else (`off`, the default) keeps them out of CRISalid.
 * @param {string | undefined} value
 * @returns {boolean}
 */
export const exportNoUidEnabled = (value) => String(value ?? '').trim().toLowerCase() === 'on';

/**
 * Whether a person enters CRISalid (people.csv): a record with a uid always; a record without uid when the option is
 * on and it carries a harvestable identifier. The rule is evaluated at each export and must seldom change: a person
 * that leaves people.csv stays frozen in the graph (the IKG ignores deletions).
 * @param {{ uid?: string | null, identifiers?: Record<string, unknown> | null }} person
 * @param {{ exportNoUid?: boolean }} [options]
 * @returns {boolean}
 */
export const entersCrisalid = (person, { exportNoUid = false } = {}) => {
  if (String(person?.uid ?? '').trim()) return true;
  if (!exportNoUid) return false;
  const ids = person?.identifiers || {};
  return HARVESTABLE_IDENTIFIERS.some(({ field }) => String(ids[field] ?? '').trim() !== '');
};
