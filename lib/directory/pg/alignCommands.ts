// Alignment commands on PostgreSQL (docs/decisions/0001-postgresql-seul-stockage.md): the same diffs and
// writes as the Grist ones (lib/directory/alignCommands.ts) — the pure functions of lib/directory/alignments.ts run on
// the directory rows read as record fields (lib/directory/pg/recordFields.ts) and on the reviews of
// alignment_candidate (lib/directory/pg/review.ts); their patches are written back by writeRecordFields, in one
// transaction. The institution right works on every record; a correspondent of « Mon suivi » with the identifiers role,
// on the records of the labs it follows (scope.alignLabs): the diff is cut to them before anything is read or written.
// Replacing a redirected IdRef record stays with the institution.
import { sql, Transaction } from 'kysely';
import type { DB } from '../../db/schema.gen';
import type { Db } from '../../db/client';
import { setAuditAuthor } from '../../db/core';
import { commandTransaction } from './transaction';
import { ApiError } from '../errors';
import { normalizeAcronym } from '../../normalize';
import type { CommandContext } from '../ports';
import type { DirectoryRepository } from '../ports';
import type { AlignCacheSource, AlignCommands } from '../ports';
import type { AlignTexts } from '../alignTexts';
import type { GristRecord } from '../gristMapping';
import {
  AlignCandidate, AlignMode, AlignSource, IdrefCandidate, PersonAlignUpdate, UNIFIED_ALIGN_SOURCES, UnifiedAlignDiff, UnifiedAlignSource,
  alignRejectWrites, buildUnifiedUpdates, computeUnifiedAlignDiffFrom, idrefRejectWrites, unifiedUpdatePatches,
} from '../alignments';
import { RECORD_FIELDS } from './commands';
import { readRecords, writeRecordFields, type MergedFieldsMode } from './recordFields';
import { readReviewRecords, writeReview } from './review';

interface PgAlignCommandsOptions {
  db: Db;
  repository: DirectoryRepository;
  caches: AlignCacheSource;
  texts: AlignTexts;
  hasQualinka: boolean;
  today?: () => string;
}

/** Runs `fn` in a transaction (a savepoint when given one), audited under the author of the context. */
export const pgWriting = async <T>(db: Db, ctx: CommandContext, fn: (trx: Transaction<DB>) => Promise<T>, after: () => void): Promise<T> => {
  const run = async (trx: Transaction<DB>) => {
    await setAuditAuthor(trx, ctx.actor ?? '', ctx.origin);
    return fn(trx);
  };
  try {
    if (!db.isTransaction) return await commandTransaction(db, ctx, run);
    const trx = db as Transaction<DB>;
    const name = sql.raw(`druid_write_${Math.random().toString(36).slice(2, 10)}`);
    await sql`SAVEPOINT ${name}`.execute(trx);
    try {
      const out = await run(trx);
      await sql`RELEASE SAVEPOINT ${name}`.execute(trx);
      return out;
    } catch (err) {
      await sql`ROLLBACK TO SAVEPOINT ${name}`.execute(trx);
      throw err;
    }
  } finally {
    after();
  }
};

/** Writes record patches ({ id: record id, fields }) onto the people and memberships they name. */
export const writeRecordPatches = async (trx: Transaction<DB>, patches: { id: number; fields: Record<string, any> }[],
  mergedMode?: MergedFieldsMode): Promise<number> => {
  for (const p of patches) {
    const m = await trx.selectFrom('membership').select(['id', 'person_id']).where('id', '=', String(p.id)).executeTakeFirst();
    if (!m) throw new ApiError(404, `Record not found in the directory: uid ${p.id}`);
    await writeRecordFields(trx, m.person_id, m.id, p.fields, mergedMode);
  }
  return patches.length;
};

export const createPgAlignCommands = ({ db, repository, caches, texts, hasQualinka, today }: PgAlignCommandsOptions): AlignCommands => {
  const todayIso = today ?? (() => new Date().toISOString().slice(0, 10));
  /** Lab filter of the caller: null = every record (institution right); refused without a lab to align. */
  const alignFilter = (ctx: CommandContext): ((labo: string | null | undefined) => boolean) | null => {
    if (ctx.scope.all) return null;
    const labs = new Set(ctx.scope.alignLabs ?? []);
    if (!labs.size) throw new ApiError(403, 'Forbidden');
    return (labo) => labs.has(normalizeAcronym(String(labo || '')));
  };
  /** The diff cut to the caller's labs: rows, lab list and mixed-identity tickets. */
  const withinLabs = (diff: UnifiedAlignDiff, inLabs: ReturnType<typeof alignFilter>): UnifiedAlignDiff => {
    if (!inLabs) return diff;
    const melees = diff.melees && Object.fromEntries(Object.entries(diff.melees).map(([src, items]) => [src, (items ?? []).filter((m) => inLabs(m.labo))]));
    return { ...diff, rows: diff.rows.filter((r) => inLabs(r.labo)), labos: diff.labos?.filter((l) => inLabs(l)), ...(melees ? { melees } : {}) };
  };

  /** The diff, and the directory rows it was computed from (reused by the writes that follow). */
  const unifiedDiff = async (conn: any, sources: UnifiedAlignSource[], mode: AlignMode): Promise<{ diff: UnifiedAlignDiff; records: GristRecord[] }> => {
    const needsQualinka = sources.includes('idref') && mode === 'search' && hasQualinka;
    const records = await readRecords(conn);
    const cacheEntries = await Promise.all(sources.map(async (src) => [src, await caches.read(`${src}_align_cache`)] as const));
    const reviewEntries = await Promise.all(sources.map(async (src) => [src, await readReviewRecords(conn, src)] as const));
    const qualinka = needsQualinka ? await caches.read('idref_align_qualinka_cache') : null;
    const diff = computeUnifiedAlignDiffFrom(sources, mode, {
      records,
      caches: { ...Object.fromEntries(cacheEntries), idrefQualinka: qualinka },
      reviewRecords: Object.fromEntries(reviewEntries),
      hasQualinka,
    }, texts);
    return { diff, records };
  };

  const applyUpdates = async (trx: Transaction<DB>, updates: PersonAlignUpdate[], records: GristRecord[], ctx: CommandContext): Promise<{ updated: number }> => {
    if (!updates.some((u) => u.fields && Object.keys(u.fields).length > 0)) return { updated: 0 };
    const byId: Record<number, any> = {};
    records.forEach((r) => { byId[r.id] = r.fields; });
    const patches = unifiedUpdatePatches(updates, byId, RECORD_FIELDS, todayIso());
    const updated = await writeRecordPatches(trx, patches);
    if (updated) ctx.audit({ table: 'Annuaire', kind: 'update', rows: patches.map((p) => p.id), fields: [...new Set(patches.flatMap((p) => Object.keys(p.fields)))], count: updated });
    return { updated };
  };
  const writing = <T>(ctx: CommandContext, fn: (trx: Transaction<DB>) => Promise<T>) => pgWriting(db, ctx, fn, () => repository.invalidate());

  return {
    unifiedDiff: async (sources, mode, ctx) => {
      const inLabs = alignFilter(ctx);
      return withinLabs((await unifiedDiff(db, sources, mode)).diff, inLabs);
    },

    applySelection: async ({ mode, selected, chosen, decisions }, ctx) => {
      const inLabs = alignFilter(ctx);
      return writing(ctx, async (trx) => {
        const { diff, records } = await unifiedDiff(trx, UNIFIED_ALIGN_SOURCES, mode);
        // A cell outside the caller's labs is not in the cut diff: selected or decided, it is ignored.
        return applyUpdates(trx, buildUnifiedUpdates(withinLabs(diff, inLabs), new Set(selected), chosen, decisions), records, ctx);
      });
    },

    // Writes the new PPN in Druid (nothing is written in IdRef): a correspondent updates the records of its labs only.
    applyRedirection: async (rowId, ppn, ctx) => {
      const inLabs = alignFilter(ctx);
      return writing(ctx, async (trx) => {
        const { diff, records } = await unifiedDiff(trx, ['idref'], 'verify');
        const row = withinLabs(diff, inLabs).rows.find((r) => r.id === rowId);
        const r = row?.sources.idref?.redirection;
        if (!row || !r || r.ppn !== ppn) throw new ApiError(404, `Replaced IdRef record not found: ${ppn}`);
        // Same cells as the page: the new PPN, and the name-mismatch validation carried over when it concerned the
        // old PPN and the name still matches.
        const fields: Record<string, string> = { IdRef: r.newPpn };
        if (r.confirmedOld && !r.nameMismatch) fields.IdRef_nom_valide = r.newPpn;
        return applyUpdates(trx, [{ id: row.id, uid: row.uid, displayName: row.displayName, fields, fieldsBySource: { idref: fields }, sources: ['idref'] }], records, ctx);
      });
    },

    reject: async ({ source, row, candidate, candidateCount = 1, decision, note }, ctx) => {
      const inLabs = alignFilter(ctx);
      return writing(ctx, async (trx) => {
        // The lab and the uid of the row are read from the directory, not taken from the request.
        if (inLabs) {
          const owner = await trx.selectFrom('membership').innerJoin('person', 'person.id', 'membership.person_id')
            .select(['membership.lab_label', 'person.uid']).where('membership.id', '=', String(row.id).replace(/^G-/, '')).executeTakeFirst();
          if (!owner || !inLabs(owner.lab_label) || String(owner.uid ?? '') !== row.uid) throw new ApiError(404, 'Not found');
        }
        const today = todayIso();
        const revRecs = await readReviewRecords(trx, source);
        const writes = source === 'idref'
          ? idrefRejectWrites([{ uid: row.uid, displayName: row.displayName, labo: row.labo, candidateCount, candidate: candidate as IdrefCandidate }], decision, note, revRecs, today)
          : alignRejectWrites(source as AlignSource, [{ id: row.id, uid: row.uid, displayName: row.displayName, labo: row.labo, candidateCount, candidate: candidate as AlignCandidate }], decision, note, revRecs, today);
        const { created, patched } = await writeReview(trx, source, writes);
        const table = `Alignement_${{ idref: 'IdRef', orcid: 'ORCID', hal: 'HAL', openalex: 'OpenAlex', scopus: 'Scopus' }[source]}`;
        if (created.length) ctx.audit({ table, kind: 'create', rows: created, count: created.length });
        if (patched.length) ctx.audit({ table, kind: 'update', rows: patched, count: patched.length });
        // The review table always exists on PostgreSQL (alignment_candidate): never created on the fly.
        return { rejected: created.length + patched.length, tableCreated: false };
      });
    },
  };
};
