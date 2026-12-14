// A record whose key changes (uid given by switchUid, merge into another record) is another person for CRISalid: the
// person of the former key keeps the identifiers and the publications, and the IKG refuses the new key when it arrives
// with the same identifiers (« Conflicting identifiers »). Druid cannot rename a person of the graph itself: it opens a
// task « Rename in CRISalid » with the pair, for the renaming tool (docs/domaines/graphe-crisalid.md, « Pièges connus »).
import type { Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import { isPersonUuid } from '../../../scripts/lib/person_key.mjs';
import { crisalidPersonUid } from '../../../scripts/lib/crisalid_key.mjs';

/** Task type (scripts/lib/tasks_schema.cjs, lib/tasks.ts). */
export const CRISALID_RENAME_TASK = 'crisalid_renommer';

export interface CrisalidRename {
  /** Person that carries the record now. */
  personId: string;
  /** Former and new key (uid, else UUID of the person). */
  from: string;
  to: string;
  /** What changed the key, for the description. */
  reason: 'switch_uid' | 'merge';
}

/**
 * Whether CRISalid knows the person of a key: people.csv always exports a record with a uid; a key that is a UUID is
 * there once exported (CRISALID_EXPORT_NO_UID), which the known state of the graph records when the record had an
 * identifier. The renaming tool checks the graph itself before renaming.
 */
const knownToCrisalid = async (trx: Transaction<DB>, key: string): Promise<boolean> => {
  if (!isPersonUuid(key)) return true;
  return !!(await trx.selectFrom('graph_identifier_state').select('uid').where('uid', '=', key).limit(1).executeTakeFirst());
};

const REASON: Record<CrisalidRename['reason'], string> = {
  switch_uid: 'La fiche a reçu son uid LDAP',
  merge: 'La fiche a été fusionnée',
};

/** Opens the task « Rename in CRISalid » for each key change CRISalid knows of (one task per pair). */
export const openCrisalidRenameTasks = async (trx: Transaction<DB>, renames: CrisalidRename[], actor: string | null): Promise<number> => {
  let opened = 0;
  for (const r of renames) {
    if (!r.from || !r.to || r.from === r.to || !(await knownToCrisalid(trx, r.from))) continue;
    const p = await trx.selectFrom('person').select(['uid', 'first_name', 'last_name']).where('id', '=', r.personId).executeTakeFirst();
    const [from, to] = [crisalidPersonUid(r.from), crisalidPersonUid(r.to)];
    const res = await trx.insertInto('task').values({
      key: `${CRISALID_RENAME_TASK}:${r.from}>${r.to}`, type: CRISALID_RENAME_TASK, base: 'Annuaire', channel: 'interne',
      title: 'CRISalid : renommer la personne (clé changée)',
      description: [
        `${REASON[r.reason]} : sa clé passe de ${r.from} à ${r.to}.`,
        `Le graphe et SoVisu+ connaissent la personne ${from}, avec ses identifiants et ses publications. Au prochain export,`
          + ` ${to} arrive avec les mêmes identifiants et l'IKG la refuse (« Conflicting identifiers »).`,
        `À faire : renommer ${from} en ${to} dans CRISalid (Neo4j, SoVisu+ : personne, identifiant local, droits) avant le`
          + ` prochain export. Si ${to} existe déjà dans CRISalid, les deux personnes sont à fusionner : retirer les identifiants de`
          + ` ${from} dans SoVisu+ (SoVisu+ ne supprime jamais une personne).`,
      ].join('\n'),
      person_id: r.personId, uid: p?.uid ?? null,
      person_name: p ? `${String(p.last_name ?? '').toUpperCase()} ${p.first_name ?? ''}`.trim() : null,
      link: `/?page=RESEARCHER_DETAIL&id=${encodeURIComponent(r.to)}`,
      origin: r.reason === 'merge' ? 'druid:merge' : 'druid:switch_uid', created_by: actor,
      extra: JSON.stringify({ crisalid_from: r.from, crisalid_to: r.to }) as never,
    }).onConflict((oc) => oc.column('key').doNothing()).executeTakeFirst();
    opened += Number(res.numInsertedOrUpdatedRows ?? 0);
  }
  return opened;
};
