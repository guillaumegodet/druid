/**
 * @file person_key.mjs
 * @description Key of a person in the directory: its uid (LDAP account) when it has one, otherwise the UUID of the
 * person (`person.id`, field `person_key` of the Annuaire records). The same key everywhere: the URL of the record
 * (lib/directory/people.ts, assignPublicIds), the task keys, the alignment and affiliation-history caches, the API
 * routes `/api/researchers/:key/…` (docs/domaines/annuaire.md, « Lecture »).
 *
 * Before lot 2, a record without uid was keyed `g<row id>` (its first Annuaire row). Those keys stay readable: the
 * caches computed before the release keep them until their next run (`entryOf`), and old task links and URLs still
 * name a row (`recordResolver`). Likewise a record that lost its `ext_` uid (lot 3, field `former_uid`, from
 * `person.extra.former_uid`) is still found under that uid in the caches and the old links.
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
 * keys: the `ext_` uid it lost (`formerUid`, caches computed before lot 3), then its `g<row id>` (caches computed
 * before lot 2), until the next run of the cache.
 * @template T
 * @param {Record<string, T> | null | undefined} map
 * @param {string} key current key of the record
 * @param {number | undefined} rowId Annuaire row of the record
 * @param {string} [formerUid] uid the record lost (field `former_uid`)
 * @returns {T | undefined}
 */
export const entryOf = (map, key, rowId, formerUid) => {
  if (!map) return undefined;
  if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  // Only a record without uid changed key (g<row> or ext_… → UUID); a uid was already the key.
  if (!isPersonUuid(key)) return undefined;
  const legacy = [String(formerUid ?? '').trim(), rowId !== undefined && rowId !== null ? `g${rowId}` : ''];
  const found = legacy.find((k) => k && Object.prototype.hasOwnProperty.call(map, k));
  return found ? map[found] : undefined;
};

/** Former keys of a record without uid, most recent first: the uid it lost, then its `g<row id>`.
 * @param {{ id: number, fields: Record<string, any> }} rec
 * @returns {string[]} */
export const legacyKeysOf = (rec) => {
  if (!isPersonUuid(personKeyOf(rec.fields))) return [];
  const former = String(rec.fields?.former_uid ?? '').trim();
  return [...(former ? [former] : []), `g${rec.id}`];
};

/**
 * Record named by a key: a uid (case kept, the first record of that uid), the UUID of a person (its first record),
 * a former `g<row id>`, or a uid the record lost (`former_uid`).
 * @template {{ id: number, fields: Record<string, any> }} R
 * @param {R[]} records Annuaire records
 * @returns {(key: string) => R | undefined}
 */
export const recordResolver = (records) => {
  const byUid = new Map();
  const byPerson = new Map();
  const byRow = new Map();
  const byFormerUid = new Map();
  for (const rec of records || []) {
    const uid = String(rec.fields?.uid_dyna ?? '').trim();
    const person = String(rec.fields?.person_key ?? '').trim();
    const former = String(rec.fields?.former_uid ?? '').trim();
    if (uid && !byUid.has(uid)) byUid.set(uid, rec);
    if (person && !byPerson.has(person)) byPerson.set(person, rec);
    if (former && !byFormerUid.has(former)) byFormerUid.set(former, rec);
    byRow.set(String(rec.id), rec);
  }
  return (key) => {
    const k = String(key ?? '').trim();
    if (!k) return undefined;
    const legacy = LEGACY_ROW_KEY_RE.exec(k);
    return byUid.get(k) || byPerson.get(k) || (legacy ? byRow.get(legacy[1]) : undefined) || byFormerUid.get(k);
  };
};

/**
 * A cache or an index keyed by person key, with the entries still filed under a former key (`g<row id>`, lost `ext_`
 * uid: `legacyKeysOf`) copied under the UUID of their person (records without uid; caches computed before lots 2 and 3,
 * until their next run). The map is not modified.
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
    const legacy = entryOf(map, key, rec.id, rec.fields?.former_uid);
    if (legacy !== undefined) out[key] = legacy;
  }
  return out;
};
