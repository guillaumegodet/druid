// Key of a person in PostgreSQL: its uid, else its UUID (scripts/lib/person_key.mjs). The tables that follow CRISalid
// (graph_identifier_state, graph_action, inbound_graph_action) and the tasks name a person by this key; a message of
// SoVisu+ may still name it by a uid it lost (`person.extra.former_uid`, docs/domaines/graphe-crisalid.md, rule 12).
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { isPersonUuid } from '../../../scripts/lib/person_key.mjs';

type Queryable = Kysely<DB> | Transaction<DB>;

/** SQL key of the person of the given table alias: `coalesce(<alias>.uid, <alias>.id::text)`. */
export const personKeySql = (alias: string): RawBuilder<string> =>
  sql<string>`coalesce(${sql.ref(`${alias}.uid`)}, ${sql.ref(`${alias}.id`)}::text)`;

export interface PersonOfKey {
  id: string;
  uid: string | null;
  first_name: string | null;
  last_name: string | null;
  /** Current key of the person (uid, else UUID): differs from the key asked for when found by a former uid. */
  key: string;
}

/**
 * Person named by a key: its uid, the UUID of a person without uid… or with one (an URL, a message keyed before the
 * uid was given), then a former uid (`extra.former_uid`; the most recently updated person when several held it).
 * null when none.
 */
export const findPersonByKey = async (db: Queryable, rawKey: string): Promise<PersonOfKey | null> => {
  const key = String(rawKey ?? '').trim();
  if (!key) return null;
  const select = db.selectFrom('person').select(['id', 'uid', 'first_name', 'last_name']);
  const found = await select.where('uid', '=', key).executeTakeFirst()
    ?? (isPersonUuid(key) ? await select.where('id', '=', key).executeTakeFirst() : undefined)
    ?? await select.where(sql<string>`extra ->> 'former_uid'`, '=', key).orderBy('updated_at', 'desc').limit(1).executeTakeFirst();
  return found ? { ...found, key: found.uid || found.id } : null;
};
