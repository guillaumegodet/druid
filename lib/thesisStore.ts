// PostgreSQL store of the doctoral theses of the researchers (docs/domaines/appels-financement.md):
// people due for a check against theses.fr, result of a check, theses of a person. Server side only.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { DB } from './db/schema.gen';
import type { Thesis, ThesisStatus } from './thesis';

export interface ThesisCheckTarget {
  personId: string;
  uid: string | null;
  name: string;
  idref: string;
}

interface StoredThesis extends Thesis {
  source: 'theses.fr' | 'manual';
  updatedAt: string;
}

interface ThesisCheckInfo {
  checkedAt: string;
  found: number;
  error: string;
}

/**
 * Theses read from theses.fr under an IdRef that is no longer the primary IdRef of the person (removed or replaced):
 * dropped with their check, so that the record, the eligibility and the reports no longer show the thesis of a homonym
 * found with a wrong IdRef. A new IdRef is checked again by the next sync; a thesis typed by hand stays. Called after
 * the writes of identifiers (`personIds`) and by scripts/sync_theses.ts for everyone. Returns the people cleared.
 */
export const dropThesesOfFormerIdref = async (db: Kysely<DB> | Transaction<DB>, personIds?: string[]): Promise<number> => {
  if (personIds && !personIds.length) return 0;
  let q = db.selectFrom('person_thesis_check as c')
    .leftJoin('person_identifier as i', (j) => j.onRef('i.person_id', '=', 'c.person_id').on('i.scheme', '=', 'idref').on('i.is_primary', '=', true))
    .select('c.person_id')
    .where((eb) => eb.or([eb('i.value', 'is', null), eb('i.value', '<>', eb.ref('c.idref'))]));
  if (personIds) q = q.where('c.person_id', 'in', personIds);
  const stale = [...new Set((await q.execute()).map((r) => r.person_id))];
  if (!stale.length) return 0;
  await db.deleteFrom('person_thesis').where('person_id', 'in', stale).where('source', '=', 'theses.fr').execute();
  await db.deleteFrom('person_thesis_check').where('person_id', 'in', stale).execute();
  return stale.length;
};

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? ''));

export const createThesisStore = (db: Kysely<DB>) => {
  /**
   * People with a primary IdRef never checked, checked under another IdRef, or checked more than `maxAgeDays` ago;
   * the never-checked first, then the oldest checks. `uids` restricts to these records (and ignores the age).
   */
  const due = async (options: { limit: number; maxAgeDays: number; uids?: string[] }): Promise<ThesisCheckTarget[]> => {
    let q = db.selectFrom('person as p')
      .innerJoin('person_identifier as i', (j) => j.onRef('i.person_id', '=', 'p.id').on('i.scheme', '=', 'idref').on('i.is_primary', '=', true))
      .leftJoin('person_thesis_check as c', 'c.person_id', 'p.id')
      .select(['p.id', 'p.uid', 'p.last_name', 'p.first_name', 'i.value as idref']);
    if (options.uids?.length) q = q.where('p.uid', 'in', options.uids);
    else {
      q = q.where((eb) => eb.or([
        eb('c.person_id', 'is', null),
        eb('c.idref', '<>', eb.ref('i.value')),
        eb('c.checked_at', '<', sql<Date>`now() - make_interval(days => ${options.maxAgeDays})`),
      ]));
    }
    const rows = await q.orderBy(sql`c.checked_at NULLS FIRST`).orderBy('p.last_name').limit(options.limit).execute();
    return rows.map((r) => ({ personId: r.id, uid: r.uid, name: [r.first_name, r.last_name].filter(Boolean).join(' '), idref: r.idref }));
  };

  /**
   * Result of a check: the theses found replace those theses.fr had given (a thesis typed by hand stays); `null` = the
   * person is unknown to theses.fr; an error keeps the stored theses and is recorded on the check.
   */
  const saveCheck = async (target: Pick<ThesisCheckTarget, 'personId' | 'idref'>, theses: Thesis[] | null, error = ''): Promise<void> =>
    db.transaction().execute(async (trx) => {
      if (!error) {
        const keep = (theses ?? []).map((t) => t.nnt);
        let del = trx.deleteFrom('person_thesis').where('person_id', '=', target.personId).where('source', '=', 'theses.fr');
        if (keep.length) del = del.where('nnt', 'not in', keep);
        await del.execute();
        for (const t of theses ?? []) {
          const fields = { title: t.title, defended_on: t.defendedOn, status: t.status, institution: t.institution, discipline: t.discipline };
          await trx.insertInto('person_thesis').values({ person_id: target.personId, nnt: t.nnt, source: 'theses.fr', ...fields })
            .onConflict((oc) => oc.columns(['person_id', 'nnt']).doUpdateSet({ ...fields, updated_at: sql`now()` }).where('person_thesis.source', '=', 'theses.fr'))
            .execute();
        }
      }
      const check = { idref: target.idref, checked_at: sql<Date>`now()`, found: error ? 0 : (theses ?? []).length, error: error.slice(0, 1000) };
      await trx.insertInto('person_thesis_check').values({ person_id: target.personId, ...check })
        .onConflict((oc) => oc.column('person_id').doUpdateSet(check)).execute();
    });

  /** Theses of a person and its last check. */
  const thesesOfPerson = async (personId: string): Promise<{ theses: StoredThesis[]; check: ThesisCheckInfo | null }> => {
    const rows = await db.selectFrom('person_thesis').selectAll().where('person_id', '=', personId).orderBy('defended_on').execute();
    const check = await db.selectFrom('person_thesis_check').selectAll().where('person_id', '=', personId).executeTakeFirst();
    return {
      theses: rows.map((r) => ({
        nnt: r.nnt, title: r.title, defendedOn: r.defended_on, status: r.status as ThesisStatus, institution: r.institution,
        discipline: r.discipline, source: r.source as StoredThesis['source'], updatedAt: iso(r.updated_at),
      })),
      check: check ? { checkedAt: iso(check.checked_at), found: check.found, error: check.error } : null,
    };
  };

  /** Theses of the person of a directory uid; null when no person has this uid. */
  const thesesOfUid = async (uid: string) => {
    const person = await db.selectFrom('person').select('id').where('uid', '=', uid.toLowerCase()).executeTakeFirst();
    return person ? thesesOfPerson(person.id) : null;
  };

  /** Theses of the person of a directory row (membership): the record of a person without uid has only its rows. */
  const thesesOfRow = async (rowId: number) => {
    const membership = await db.selectFrom('membership').select('person_id').where('id', '=', String(rowId)).executeTakeFirst();
    return membership ? thesesOfPerson(membership.person_id) : null;
  };

  /** Coverage of the checks: people with an IdRef, checked, with a defended thesis. */
  const coverage = async (): Promise<{ withIdref: number; checked: number; withPhd: number }> => {
    // Query builder (qualified by the schema of a tenant), not a raw statement that would read public.
    const withIdref = await db.selectFrom('person_identifier').select(sql<string>`count(DISTINCT person_id)`.as('n'))
      .where('scheme', '=', 'idref').where('is_primary', '=', true).executeTakeFirst();
    const checked = await db.selectFrom('person_thesis_check').select(sql<string>`count(*)`.as('n')).executeTakeFirst();
    const withPhd = await db.selectFrom('person_thesis').select(sql<string>`count(DISTINCT person_id)`.as('n'))
      .where('status', '=', 'defended').executeTakeFirst();
    return { withIdref: Number(withIdref?.n ?? 0), checked: Number(checked?.n ?? 0), withPhd: Number(withPhd?.n ?? 0) };
  };

  return { due, saveCheck, thesesOfUid, thesesOfRow, coverage };
};

