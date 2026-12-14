/**
 * @file person_key.mjs
 * @description Key of a person in the directory: its uid (LDAP account) when it has one, otherwise the UUID of the
 * person (`person.id`, field `person_key` of the Annuaire records). The same key everywhere: the URL of the record
 * (lib/directory/people.ts, assignPublicIds), the task keys, the alignment and affiliation-history caches, the API
 * routes `/api/researchers/:key/…` (docs/domaines/annuaire.md, « Lecture »).
 *
 * Before lot 2, a record without uid was keyed `g<row id>` (its first Annuaire row). Those keys stay readable: the
 * caches computed before the release keep them until their next run (`entryOf`), and old task links and URLs still
 * name a row (`recordResolver`).
 *
 * Shared by lib/ (TypeScript) and the CommonJS scripts and server, through `require()` of this ES module (Node 24);
 * it lives under scripts/lib/ because the Docker image ships scripts/ but not lib/ (docs/contribuer/conventions.md).
 */

/** UUID of a person (PostgreSQL person.id). */
export const PERSON_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Former key of a record without uid: `g<row id>`. */
export const LEGACY_ROW_KEY_RE = /^g(\d+)$/;

/** @param {unknown} key @returns {boolean} */
export const isPersonUuid = (key) => typeof key === 'string' && PERSON_UUID_RE.test(key);

/**
 * Key of an Annuaire record: uid, else UUID of its person; '' when the record carries neither (a row built outside
 * the store).
 * @param {Record<string, any>} fields record fields (uid_dyna, person_key)
 * @returns {string}
 */
export const personKeyOf = (fields) => String(fields?.uid_dyna ?? '').trim() || String(fields?.person_key ?? '').trim();

/**
 * Key of an Annuaire record, falling back on the former `g<row id>` when the record has neither uid nor person key.
 * @param {{ id: number, fields: Record<string, any> }} rec
 * @returns {string}
 */
export const recordKeyOf = (rec) => personKeyOf(rec.fields) || `g${rec.id}`;

/**
 * Entry of a record in a cache or an index keyed by person key; for a record without uid, falls back on its former
 * `g<row id>` key (caches computed before lot 2, until their next run).
 * @template T
 * @param {Record<string, T> | null | undefined} map
 * @param {string} key current key of the record
 * @param {number | undefined} rowId Annuaire row of the record
 * @returns {T | undefined}
 */
export const entryOf = (map, key, rowId) => {
  if (!map) return undefined;
  if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  // Only a record without uid changed key (g<row> → UUID); a uid was already the key.
  if (rowId !== undefined && rowId !== null && isPersonUuid(key)) {
    const legacy = `g${rowId}`;
    if (Object.prototype.hasOwnProperty.call(map, legacy)) return map[legacy];
  }
  return undefined;
};

/**
 * Record named by a key: a uid (case kept, the first record of that uid), the UUID of a person (its first record),
 * or a former `g<row id>`.
 * @template {{ id: number, fields: Record<string, any> }} R
 * @param {R[]} records Annuaire records
 * @returns {(key: string) => R | undefined}
 */
export const recordResolver = (records) => {
  const byUid = new Map();
  const byPerson = new Map();
  const byRow = new Map();
  for (const rec of records || []) {
    const uid = String(rec.fields?.uid_dyna ?? '').trim();
    const person = String(rec.fields?.person_key ?? '').trim();
    if (uid && !byUid.has(uid)) byUid.set(uid, rec);
    if (person && !byPerson.has(person)) byPerson.set(person, rec);
    byRow.set(String(rec.id), rec);
  }
  return (key) => {
    const k = String(key ?? '').trim();
    if (!k) return undefined;
    const legacy = LEGACY_ROW_KEY_RE.exec(k);
    return byUid.get(k) || byPerson.get(k) || (legacy ? byRow.get(legacy[1]) : undefined);
  };
};

/**
 * A cache or an index keyed by person key, with the entries still filed under a former `g<row id>` key copied under
 * the UUID of their person (records without uid; caches computed before lot 2, until their next run). The map is not
 * modified.
 * @template T
 * @param {Record<string, T> | null | undefined} map
 * @param {{ id: number, fields: Record<string, any> }[]} records Annuaire records
 * @returns {Record<string, T>}
 */
export const withCurrentKeys = (map, records) => {
  const out = { ...(map || {}) };
  for (const rec of records || []) {
    const key = personKeyOf(rec.fields);
    if (!isPersonUuid(key) || Object.prototype.hasOwnProperty.call(out, key)) continue;
    const legacy = entryOf(map, key, rec.id);
    if (legacy !== undefined) out[key] = legacy;
  }
  return out;
};
