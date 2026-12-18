// PostgreSQL implementation of the directory commands (docs/decisions/0001-postgresql-seul-stockage.md):
// record (creation, update with its memberships, groups, OpenAlex author id, validations, ABES marks) and structures.
// Same contract as the Grist commands (lib/directory/commands.ts): same checks, same errors, and the record read back
// afterwards is the same (contract tests: lib/__tests__/pgCommands.integration.test.ts). Each command is one
// transaction; the audit triggers record its writes with the author of the context (`druid.actor`).
//
// The record's person fields live on `person` (one per person), its memberships on `membership` (one per lab); a value
// the import kept in `extra` under a Grist column id (lib/seed/directory.ts) is dropped as soon as the field is
// written. Duplicates and merges (lot 6 c) work on the record fields of the API (lib/directory/pg/recordFields.ts): the
// merge assistant reads and patches them, the merge log keeps them as snapshots.
import { sql, Transaction } from 'kysely';
import type { Affiliation, MembershipConfirmation, Researcher } from '../../../types';
import type { DB } from '../../db/schema.gen';
import type { Db } from '../../db/client';
import { setAuditAuthor } from '../../db/core';
import { readRecordHistory } from './recordHistory';
import { ApiError } from '../errors';
import { normalizeAcronym } from '../../normalize';
import { normalizeFuzzyDate } from '../../dates';
import { normalizeHrId } from '../../hrId';
import { parseFteCell, FTE_COLUMNS } from '../../fte';
import { dropThesesOfFormerIdref } from '../../thesisStore';
import { HR_ID_COLUMN } from '../../hrId';
import { STATUT_DYNA_MAP } from '../../ldapCodes';
import { fromGristDate, fromGristFuzzyDate, parseMultiLabel } from '../gristMapping';
import { planAffiliationRows, qualifyAddedMembership, type AnnuaireColumnMeta } from '../annuaireWrite';
import { structureCreateFields, structureUpdateFields } from '../structureWrite';
import { prepareInstitutionWrite } from '../institutionWrite';
import { buildDeletionLogRow, buildMergeLogRow } from '../../mergeLog';
import { actorOf, liftRejection, readIdentifierSources, recordIdentifierValues, rejectedValues, rememberRemovedIdentifiers } from './identifierProvenance';
import { SOURCE_PROFILES, SourceOrderError, applySourceOrder, previewSourceOrder, readSourceOrders } from './sourcePriorities';
import { correctFieldValue, dropFieldCorrection as dropCorrection, moveFieldValues, observeFieldValue, observeGradeRule, readFieldSources, writeMergedField } from './fieldValues';
import { FieldValueError, MERGED_FIELDS } from '../fieldMerge';
import { resolveGrade } from '../../emeritus';
import { OPENALEX_AUTHOR_SOURCE, OPENALEX_LIST_SOURCE, linkTeamLabels, loadPersonParts, readRecordFields, resolveStructures, writeHalIdNumSecondaries, writeRecordFields } from './recordFields';
import { HAL_ID_NUM_SECONDARY_COLUMN, secondaryHalIdNums } from '../../halIds';
import { parseOpenalexIds } from '../alignments';
import { insertStructure, writeStructure } from './structures';
import { commandTransaction } from './transaction';
import { followUpQualityCommands } from './followUpQuality';
import { openCrisalidRenameTasks, type CrisalidRename } from './crisalidRename';
import { isPersonUuid } from '../../../scripts/lib/person_key.mjs';
import type { CommandContext, DirectoryCommands } from '../ports';
import type { DirectoryRepository, DirectoryScope } from '../ports';

interface PgDirectoryCommandsOptions {
  db: Db;
  /** Its cached reads are dropped after every write. */
  repository: DirectoryRepository;
  /** Today (YYYY-MM-DD), for the HISTORIQUE / SECONDAIRE qualification of the memberships. */
  today?: () => string;
}

/** Record fields of a membership (as opposed to the person): what a restoration writes on a person that already exists. */
const MEMBERSHIP_FIELDS = ['LABO', 'team', 'affiliation_start_date', 'affiliation_end_date', 'membership_type', 'rattachement', 'doublon_decision'];

/**
 * Fields of a record, under the ids the client knows (former Annuaire columns): `GET /people/columns` tells the record
 * form which optional fields the instance has (FTE, staff number) and the merge assistant which fields it may write.
 */
export const RECORD_FIELDS: AnnuaireColumnMeta[] = [
  ...['uid_dyna', 'Nom', 'Prenom', 'Civilite', 'Email', 'Nationalite', 'Corps_grade', 'TYPE_EMPLOI', 'HDR', 'ANNEE_HDR',
    'ED_de_rattachement', 'statut_dyna', 'photo_url', 'annuaire_url', 'LABO', 'team', 'rattachement', 'membership_type', 'groupes',
    'ORCID', 'IdRef', 'IdRef_nom_valide', 'IdHAL', 'IdHAL_i', 'IdHAL_i_secondaires', 'OpenAlex_ids', 'openalex_author_id', 'Bluesky', 'Mastodon', 'YouTube',
    'Podcast_flux', 'Blog', 'LinkedIn', 'CV_institutionnel', 'CV_site_labo', 'CV_pdf_docx_', 'CV_HAL', 'Academia', 'Researchgate',
    'Profil_GS', 'Site_web', 'Commentaires', 'Data_source', 'doublon_decision', 'ABES_export_hash', 'ABES_export_date']
    .map((id) => ({ id, label: id, type: 'Text', isFormula: false })),
  // Reduced-precision dates (lib/dates.ts): Text, so that fuzzyDateEncoderFor writes them as typed.
  ...['employment_start_date', 'employment_end_date', 'affiliation_start_date', 'affiliation_end_date', 'DATE_DE_NAISSANCE_JJ_MM_AAAA']
    .map((id) => ({ id, label: id, type: 'Text', isFormula: false })),
  { id: 'Employeur', label: 'Employeur', type: 'Ref:Etablissements', isFormula: false },
  { id: 'ID_SCOPUS', label: 'ID_SCOPUS', type: 'Numeric', isFormula: false },
  { id: HR_ID_COLUMN, label: HR_ID_COLUMN, type: 'Numeric', isFormula: false },
  { id: FTE_COLUMNS.fte, label: FTE_COLUMNS.fte, type: 'Numeric', isFormula: false },
  { id: FTE_COLUMNS.researchFte, label: FTE_COLUMNS.researchFte, type: 'Numeric', isFormula: false },
];

const isRowId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;
const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === '';
const orNull = (v: unknown): string | null => (blank(v) ? null : String(v));
const isoDate = (v: unknown): string | null => {
  const d = fromGristDate(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && normalizeFuzzyDate(d) === d ? d : null;
};
const fuzzy = (v: unknown): string | null => normalizeFuzzyDate(fromGristFuzzyDate(v)) || null;
const splitUrls = (v: unknown): string[] => (blank(v) ? [] : String(v).split(/\s*[;\n]\s*|,\s+(?=https?:\/\/)/).map((s) => s.trim()).filter(Boolean));

/** Web profiles of the record: field of the Researcher → link kind (and the Grist column the import named it after). */
const LINKS: { kind: string; column: string; of: (r: Researcher) => unknown }[] = [
  { kind: 'youtube', column: 'YouTube', of: (r) => r.socials?.youtube },
  { kind: 'podcast_flux', column: 'Podcast_flux', of: (r) => r.socials?.podcast },
  { kind: 'blog', column: 'Blog', of: (r) => r.socials?.blog },
  { kind: 'linkedin', column: 'LinkedIn', of: (r) => r.socials?.linkedin },
  { kind: 'cv_institutionnel', column: 'CV_institutionnel', of: (r) => r.profiles?.cvInstitutionnel },
  { kind: 'cv_site_labo', column: 'CV_site_labo', of: (r) => r.profiles?.cvSiteLabo },
  { kind: 'cv_pdf_docx', column: 'CV_pdf_docx_', of: (r) => r.profiles?.cvPdf },
  { kind: 'cv_hal', column: 'CV_HAL', of: (r) => r.profiles?.cvHal },
  { kind: 'academia', column: 'Academia', of: (r) => r.profiles?.academia },
  { kind: 'researchgate', column: 'Researchgate', of: (r) => r.profiles?.researchgate },
  { kind: 'profil_gs', column: 'Profil_GS', of: (r) => r.profiles?.googleScholar },
  { kind: 'site_web', column: 'Site_web', of: (r) => r.profiles?.website },
];

/** Identifiers of the record (primary value of each scheme). `create`: a creation writes them as they are. */
const identifiersOf = (r: Researcher): Record<string, unknown> => ({
  orcid: r.identifiers?.orcid, idref: r.identifiers?.idref, idhal: r.identifiers?.halId,
  idhal_i: r.identifiers?.halIdNum ? String(r.identifiers.halIdNum).replace(/\D/g, '') : '',
  scopus: r.identifiers?.scopusId, bluesky: r.socials?.bluesky, mastodon: r.socials?.mastodon,
});
/** Schemes the three-way merge of a record save protects (identifiers others change too: SoVisu+, jobs). */
const BASE_MERGED_SCHEMES = new Set(['orcid', 'idref', 'idhal', 'idhal_i', 'scopus']);
/** extra keys (Grist column ids) that a written field replaces. */
const EXTRA_OF_SCHEME: Record<string, string[]> = { scopus: ['ID_SCOPUS'] };

/** Membership columns of a confirmation (null = not confirmed); its author defaults to the writing account. */
const confirmationColumns = (c: MembershipConfirmation | null | undefined, actor?: string) => {
  if (!c) return { confirmed_on: null, confirmed_source: null, confirmed_by: null };
  const date = isoDate(c.date);
  if (!date) throw new ApiError(400, 'Invalid date');
  return { confirmed_on: date, confirmed_source: orNull(c.source), confirmed_by: orNull(c.by) ?? orNull(actor) };
};

export const createPgDirectoryCommands = ({ db, repository, today }: PgDirectoryCommandsOptions): DirectoryCommands => {
  const todayIso = today ?? (() => new Date().toISOString().slice(0, 10));
  const anchorsOf = (scope: DirectoryScope) => new Set(scope.labAnchors);

  /**
   * One transaction, audited under the author of the context; the repository caches are dropped afterwards. Given a
   * transaction (a job chaining commands, the contract tests), the command runs in a savepoint of it instead.
   */
  let savepoints = 0;
  const writing = async <T>(ctx: CommandContext, fn: (trx: Transaction<DB>) => Promise<T>): Promise<T> => {
    const run = async (trx: Transaction<DB>) => {
      await setAuditAuthor(trx, ctx.actor ?? '', ctx.origin);
      return fn(trx);
    };
    try {
      if (!db.isTransaction) return await commandTransaction(db, ctx, run);
      const trx = db as Transaction<DB>;
      const name = sql.raw(`druid_command_${++savepoints}`);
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
      repository.invalidate();
    }
  };

  // ── Scope checks (lab right), same messages as the Grist commands ─────────────────────────────────────────
  const assertLabsInScope = (scope: DirectoryScope, labs: unknown[]): void => {
    if (scope.all) return;
    const anchors = anchorsOf(scope);
    if (anchors.size === 0) throw new ApiError(403, 'Directory writes require the institution right');
    if (labs.some((v) => !anchors.has(normalizeAcronym(String(v ?? ''))))) throw new ApiError(403, 'Write outside scope: LABO');
  };
  /** Memberships of the given record ids, checked against the scope (unknown or outside → 403). */
  const membershipsInScope = async (trx: Transaction<DB>, scope: DirectoryScope, ids: number[]) => {
    if (!ids.every(isRowId)) throw new ApiError(400, 'Invalid record identifiers');
    const unique = [...new Set(ids)];
    const rows = unique.length ? await trx.selectFrom('membership').selectAll().where('id', 'in', unique.map(String)).execute() : [];
    if (!scope.all) {
      const anchors = anchorsOf(scope);
      if (anchors.size === 0) throw new ApiError(403, 'Directory writes require the institution right');
      const byId = new Map(rows.map((r) => [Number(r.id), r]));
      if (unique.some((id) => !byId.has(id) || !anchors.has(normalizeAcronym(String(byId.get(id)!.lab_label || ''))))) {
        throw new ApiError(403, 'Rows outside scope or unknown: Annuaire');
      }
    }
    return rows;
  };
  const personOfRecord = async (trx: Transaction<DB>, scope: DirectoryScope, recordId: number) => {
    const [m] = await membershipsInScope(trx, scope, [recordId]);
    if (!m) throw new ApiError(404, `Record not found in the directory: uid ${recordId}`);
    return trx.selectFrom('person').selectAll().where('id', '=', m.person_id).executeTakeFirstOrThrow();
  };

  // ── Structures of the lab and team labels (membership.structure_id, membership_team) ─────────────────────
  const structureLinks = resolveStructures;
  const membershipValues = async (trx: Transaction<DB>, a: Affiliation | undefined) => {
    const lab = String(a?.structureName || '');
    const teams = String(a?.team || '').split('|').map((t) => t.trim()).filter(Boolean);
    const links = await structureLinks(trx, lab, teams);
    return {
      values: {
        lab_label: lab || null, team_labels: links.labels, start_date: fuzzy(a?.startDate), end_date: fuzzy(a?.endDate),
        type: orNull(a?.membershipType), structure_id: links.structureId,
      },
      teamIds: links.teamIds,
    };
  };
  const writeMembership = async (trx: Transaction<DB>, membershipId: string, a: Affiliation | undefined, role: string | null | undefined,
    personExtra: Record<string, any>) => {
    const { values, teamIds } = await membershipValues(trx, a);
    const before = await trx.selectFrom('membership').select(['person_id', 'type', 'role']).where('id', '=', membershipId).executeTakeFirst();
    await trx.updateTable('membership').set({ ...values, ...(role !== undefined ? { role } : {}) }).where('id', '=', membershipId).execute();
    // The membership type settles « Sans obligation de recherche » of an associate without a corps.
    if (before && (before.type !== values.type || (role !== undefined && before.role !== role))) await observeGradeRule(trx, before.person_id);
    await trx.deleteFrom('membership_team').where('membership_id', '=', membershipId).execute();
    if (teamIds.length) await trx.insertInto('membership_team').values(teamIds.map((t) => ({ membership_id: membershipId, team_structure_id: t }))).execute();
    // Unreadable membership values the import kept for this row are replaced.
    for (const k of Object.keys(personExtra)) if (k.endsWith(`@G-${membershipId}`)) delete personExtra[k];
  };
  const addMembership = async (trx: Transaction<DB>, personId: string, a: Affiliation | undefined, role: string | null) => {
    const { values, teamIds } = await membershipValues(trx, a);
    const { id } = await trx.insertInto('membership').values({ person_id: personId, ...values, role }).returning('id').executeTakeFirstOrThrow();
    if (values.type) await observeGradeRule(trx, personId);
    if (teamIds.length) await trx.insertInto('membership_team').values(teamIds.map((t) => ({ membership_id: id, team_structure_id: t }))).execute();
    return Number(id);
  };

  // ── Person fields ─────────────────────────────────────────────────────────────────────────────────────────
  /** Employer of the record: resolved by label (empty → none; a label outside the list leaves it untouched). */
  const employerOf = async (trx: Transaction<DB>, employer?: string): Promise<{ id: string | null } | undefined> => {
    const name = (employer || '').trim();
    if (!name) return { id: null };
    const match = await trx.selectFrom('establishment').select('id').where('name', '=', name).executeTakeFirst();
    return match ? { id: match.id } : undefined;
  };
  /** Person columns written by the record form (creation and update), and the extra keys they replace. */
  const personColumns = async (trx: Transaction<DB>, r: Researcher) => {
    const civility = String(r.civility || '').trim();
    const employer = await employerOf(trx, r.employment?.employer);
    const values: Record<string, any> = {
      last_name: String(r.lastName ?? ''), first_name: orNull(r.firstName),
      // birth_date, corps_grade, civility, employment_type: merged by source, written by writeMerged below (never the
      // column directly).
      email: orNull(r.email), nationality: orNull(r.nationality),
      fte_ratio: parseFteCell(r.employment?.fte), fte_research: parseFteCell(r.employment?.researchFte),
      photo_url: orNull(String(r.photoUrl ?? '').trim()),
      // Lab website directory page: written by the site imports only (the record form does not edit it).
      ...(String(r.annuaireUrl ?? '').trim() ? { directory_url: String(r.annuaireUrl).trim() } : {}),
    };
    const replaced = ['Civilite', 'DATE_DE_NAISSANCE_JJ_MM_AAAA', 'employment_start_date', 'employment_end_date',
      ...(employer ? ['Employeur'] : []), ...LINKS.map((l) => l.column)];
    // A civility outside F / M is kept as typed (the record shows it normalized, like a Grist cell).
    const extra: Record<string, any> = civility && !['F', 'M'].includes(civility.toUpperCase()) ? { Civilite: civility } : {};
    return { values, replaced, extra, employer };
  };
  /**
   * Fields merged by source (docs/decisions/0010-provenance-par-champ.md): the record's values are a human choice
   * (form, import line kept); the values of an import are first stored under its source (ctx.fieldObservation).
   */
  const writeMerged = async (trx: Transaction<DB>, personId: string, r: Researcher, ctx: CommandContext, employer: { id: string | null } | undefined) => {
    // An unreadable date is refused (400), not taken as a cleared field. A civility outside F / M stays in `extra`
    // (personColumns) and counts as none here.
    const civility = String(r.civility || '').trim().toUpperCase();
    // Box as the record showed it, read before the grade below can change it (lib/researchDuty.ts).
    const dutyBefore = (await trx.selectFrom('person').select('no_research_duty').where('id', '=', personId).executeTakeFirst())?.no_research_duty === true;
    const chosen = {
      birth_date: blank(r.birthDate) ? null : fuzzy(r.birthDate) ?? r.birthDate,
      corps_grade: orNull(r.employment?.grade),
      civility: civility === 'F' || civility === 'M' ? civility : null,
      employment_type: orNull(r.employment?.contractType),
      // A label outside the list of institutions leaves the employer as it is (skipped below), as before.
      employer_id: employer?.id === undefined || employer?.id === null ? null : String(employer.id),
      employment_start: blank(r.employment?.startDate) ? null : fuzzy(r.employment?.startDate) ?? r.employment?.startDate,
      employment_end: blank(r.employment?.endDate) ? null : fuzzy(r.employment?.endDate) ?? r.employment?.endDate,
    };
    // Key of each field in the record's fieldProvenance.
    const provenanceKey = {
      birth_date: 'birthDate', corps_grade: 'grade', civility: 'civility', employment_type: 'contractType',
      employer_id: 'employer', employment_start: 'employmentStart', employment_end: 'employmentEnd',
    } as const;
    // An import reports its employer by label: resolved to the institution (unknown label = no observation).
    const employerIdOf = async (raw: unknown): Promise<string | null | undefined> => {
      const s = String(raw ?? '').trim();
      if (!s) return null;
      if (/^\d+$/.test(s)) return s;
      const e = await trx.selectFrom('establishment').select('id').where(sql`lower(name)`, '=', s.toLowerCase()).executeTakeFirst();
      return e ? String(e.id) : undefined;
    };
    const obs = ctx.fieldObservation;
    const sameText = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
    for (const field of ['birth_date', 'corps_grade', 'civility', 'employment_type', 'employer_id', 'employment_start', 'employment_end'] as const) {
      if (field === 'employer_id' && employer === undefined) continue;
      let observed = obs && Object.prototype.hasOwnProperty.call(obs.values, field)
        ? { source: obs.source, value: obs.values[field], importBatchId: obs.importBatchId } : undefined;
      if (observed && field === 'employer_id') {
        const id = await employerIdOf(observed.value);
        observed = id === undefined ? undefined : { ...observed, value: id };
      }
      // docs/decisions/0010-provenance-par-champ.md: the record sends back the stored value it was read with. If
      // it changed since (another user, the LDAP sync), a field left as it was keeps the new value instead of
      // reverting it as a « correction », and a field typed over is refused: two corrections never silently collide.
      const read = r.fieldProvenance?.[provenanceKey[field]];
      if (!observed && read && read.value !== undefined) {
        const current = ((await trx.selectFrom('person').select(field).where('id', '=', personId).executeTakeFirst()) as any)?.[field] ?? null;
        if (!sameText(current, read.value)) {
          const untouched = sameText(chosen[field], read.value) || (field === 'corps_grade' && read.value
            && sameText(chosen[field], resolveGrade(read.value, { grade: read.value, typeEmploi: r.employment?.contractType })));
          if (untouched) continue;
          throw new ApiError(409, 'A value of this record was changed meanwhile: reload the record before correcting it');
        }
      }
      try {
        await writeMergedField(trx, personId, field, { value: chosen[field], explicit: true, ...(observed ? { observed } : {}) });
      } catch (e) {
        if (!(e instanceof FieldValueError)) throw e;
        throw new ApiError(400, e.message);
      }
    }
    await writeNoResearchDuty(trx, personId, r, dutyBefore, obs);
  };
  /**
   * « Sans obligation de recherche » (no_research_duty): a box, so a record without any value shows it unchecked and
   * sends `false` back. Only a box the person ticked or unticked is a manual correction; a record saved as it was
   * read writes nothing, even when the grade gives a value in the same save. The value an import reports is stored
   * under its source first (lab file, lab website): it is the import's, not a correction of the person running it.
   */
  const writeNoResearchDuty = async (trx: Transaction<DB>, personId: string, r: Researcher, before: boolean, obs?: CommandContext['fieldObservation']) => {
    let resolved: string | null | undefined;
    if (obs && Object.prototype.hasOwnProperty.call(obs.values, 'no_research_duty')) {
      try {
        resolved = (await observeFieldValue(trx, {
          personId, field: 'no_research_duty', source: obs.source, value: obs.values.no_research_duty, importBatchId: obs.importBatchId,
        })).value;
      } catch (e) {
        if (!(e instanceof FieldValueError)) throw e;
        throw new ApiError(400, e.message);
      }
    }
    const duty = r.employment?.noResearchDuty;
    if (typeof duty !== 'boolean') return;
    const read = r.fieldProvenance ? r.fieldProvenance.noResearchDuty?.value === 'true' : before;
    if (duty === read) return;
    if (resolved !== undefined && (resolved === 'true') === duty) return;
    if (before !== read) throw new ApiError(409, 'A value of this record was changed meanwhile: reload the record before correcting it');
    await correctFieldValue(trx, personId, 'no_research_duty', String(duty), (await actorOf(trx)).actor || 'unknown');
  };
  /** An invalid order of sources is a 400. */
  const orderCall = async <T>(fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); } catch (e) {
      if (e instanceof SourceOrderError) throw new ApiError(400, e.message);
      throw e;
    }
  };
  /** Effect of an order with the persons' names (and the institutions' names for the employer). */
  const named = async (trx: Transaction<DB>, effect: { persons: number; changed: number; examples: { personId: string; before: string | null; after: string | null }[] }, field: string) => {
    const ids = effect.examples.map((e) => e.personId);
    const persons = ids.length ? await trx.selectFrom('person').select(['id', 'last_name', 'first_name']).where('id', 'in', ids).execute() : [];
    const nameOf = new Map(persons.map((p) => [p.id, `${String(p.last_name).toUpperCase()} ${p.first_name ?? ''}`.trim()]));
    const label = field === 'employer_id' ? await employerNames(trx) : (v: string | null) => v;
    return {
      persons: effect.persons, changed: effect.changed,
      examples: effect.examples.map((e) => ({ name: nameOf.get(e.personId) ?? '', before: label(e.before), after: label(e.after) })),
    };
  };
  /** Name of an institution by id (the employer merged by source is stored as an id). */
  const employerNames = async (trx: Transaction<DB>) => {
    const rows = await trx.selectFrom('establishment').select(['id', 'name']).execute();
    const byId = new Map(rows.map((e) => [String(e.id), e.name ?? '']));
    return (id: string | null) => (id === null ? null : byId.get(String(id)) ?? id);
  };
  /**
   * Primary identifiers of the record (and secondary IdHAL_i), docs/decisions/0010-provenance-par-champ.md:
   * each value is recorded with its source (ctx.identifierSource for an import, else `manual` / `job` by author), and a
   * value a person removes from the record is « Rejeté » for the alignment of its source, so that sync_openalex /
   * sync_hal do not write it back. An import never removes (it only completes).
   */
  const writeIdentifiers = async (trx: Transaction<DB>, personId: string, r: Researcher, extra: Record<string, any>, ctx: CommandContext) => {
    const { actor, human } = await actorOf(trx);
    const source = ctx.identifierSource ?? (human ? 'manual' : 'job');
    const typedInRecord = human && !ctx.identifierSource;
    // Secondary IdHAL_i the record keeps: a former primary demoted there is not removed.
    const secondary = r.identifiers?.halIdNumSecondary;
    const keptSecondaries = secondary !== undefined && secondary !== null ? secondaryHalIdNums(identifiersOf(r).idhal_i, secondary) : null;
    // Values the record already held: re-saving the record does not make them `manual` (nor an import's).
    const held = new Set((await trx.selectFrom('person_identifier').select(['scheme', 'value']).where('person_id', '=', personId).execute())
      .map((x) => `${x.scheme}|${x.value}`));
    const record = async (scheme: string, values: string[]) => {
      const fresh = values.filter((v) => !held.has(`${scheme}|${v}`));
      await recordIdentifierValues(trx, personId, scheme, fresh, source, actor);
      if (typedInRecord) await liftRejection(trx, personId, scheme, fresh);
    };
    const removed = async (scheme: string, values: string[]) => {
      const really = scheme === 'idhal_i' && keptSecondaries ? values.filter((v) => !keptSecondaries.includes(v)) : values;
      if (typedInRecord && really.length) await rememberRemovedIdentifiers(trx, personId, scheme, really, actor!);
    };
    // A value a person set aside, brought by an import or a job: not written; recorded as that source's, it is a
    // conflict to review (« To process › Source conflicts »).
    const rejected = typedInRecord ? new Set<string>() : await rejectedValues(trx, personId);
    // Three-way merge with the identifiers the form loaded (r.baseIdentifiers): a scheme the person left alone while
    // its primary value changed in the meantime (a researcher in SoVisu+, a job, another manager) keeps the new value
    // (docs/domaines/graphe-crisalid.md: never write back what was just changed).
    const base = r.baseIdentifiers ? identifiersOf({ identifiers: r.baseIdentifiers } as Researcher) : null;
    const primaries = base
      ? new Map((await trx.selectFrom('person_identifier').select(['scheme', 'value']).where('person_id', '=', personId)
        .where('is_primary', '=', true).execute()).map((x) => [x.scheme, x.value]))
      : null;
    const norm = (v: unknown) => (blank(v) ? '' : String(v).trim().toLowerCase());
    for (const [scheme, raw] of Object.entries(identifiersOf(r))) {
      if (base && primaries && BASE_MERGED_SCHEMES.has(scheme) && norm(raw) === norm(base[scheme])
        && norm(primaries.get(scheme)) !== norm(base[scheme])) continue;
      const value = blank(raw) ? '' : String(raw).trim();
      if (value && rejected.has(`${scheme}|${value}`) && !held.has(`${scheme}|${value}`)) {
        await recordIdentifierValues(trx, personId, scheme, [value], source, actor);
        continue;
      }
      for (const k of EXTRA_OF_SCHEME[scheme] || []) delete extra[k];
      if (scheme === 'scopus') await trx.deleteFrom('person_identifier_check').where('person_id', '=', personId).where('scheme', '=', 'scopus').execute();
      const gone = await trx.deleteFrom('person_identifier').where('person_id', '=', personId).where('scheme', '=', scheme).where('is_primary', '=', true)
        .where('value', '<>', value).returning('value').execute();
      await removed(scheme, gone.map((g) => g.value).filter((v) => !(scheme === 'scopus' && v.toLowerCase() === 'absent')));
      if (!value) continue;
      if (scheme === 'scopus' && value.toLowerCase() === 'absent') {
        await trx.insertInto('person_identifier_check').values({ person_id: personId, scheme: 'scopus', result: 'absent' }).execute();
        continue;
      }
      await trx.insertInto('person_identifier').values({ person_id: personId, scheme, value, is_primary: true, source: 'record' })
        .onConflict((oc) => oc.columns(['person_id', 'scheme', 'value']).doUpdateSet({ is_primary: true })).execute();
      await record(scheme, [value]);
    }
    // Secondary HAL identifiers, after the primary one (a promoted secondary is already primary). A record that does
    // not carry the field (site import, creation from a list) leaves them as they are.
    if (keptSecondaries) {
      const ids = keptSecondaries;
      const before = (await trx.selectFrom('person_identifier').select('value').where('person_id', '=', personId).where('scheme', '=', 'idhal_i')
        .where('is_primary', '=', false).execute()).map((x) => x.value);
      const primaryNow = String(identifiersOf(r).idhal_i || '');
      await writeHalIdNumSecondaries(trx, personId, ids);
      await record('idhal_i', ids);
      // A secondary promoted to primary is not a removal.
      await removed('idhal_i', before.filter((v) => !ids.includes(v) && v !== primaryNow));
      delete extra[HAL_ID_NUM_SECONDARY_COLUMN];
    }
    // A thesis found with an IdRef the record no longer carries belonged to that IdRef (often a homonym's).
    await dropThesesOfFormerIdref(trx, [personId]);
    // OpenAlex A-ids: written only by the record form (it sends r.baseIdentifiers) and only when the person changed
    // them, so that a list sync_openalex rewrote in the meantime is kept, and an import that does not carry the field
    // never empties it. A removed A-id is « Rejeté » for the OpenAlex alignment (it does not come back).
    if (base) {
      const want = parseOpenalexIds(r.identifiers?.openalexIds);
      const wantAuthor = parseOpenalexIds(r.identifiers?.openalexId)[0] ?? '';
      const listChanged = want.join('|') !== parseOpenalexIds(r.baseIdentifiers!.openalexIds).join('|');
      const authorChanged = wantAuthor !== (parseOpenalexIds(r.baseIdentifiers!.openalexId)[0] ?? '');
      if (listChanged || authorChanged) {
        const rows = await trx.selectFrom('person_identifier').select(['value', 'source']).where('person_id', '=', personId)
          .where('scheme', '=', 'openalex').execute();
        const isAuthor = (s: string | null) => s === OPENALEX_AUTHOR_SOURCE;
        const before = new Set(rows.map((x) => x.value));
        const listNow = listChanged ? want : rows.filter((x) => !isAuthor(x.source)).map((x) => x.value);
        const authorNow = authorChanged ? wantAuthor : rows.find((x) => isAuthor(x.source))?.value ?? '';
        await trx.deleteFrom('person_identifier').where('person_id', '=', personId).where('scheme', '=', 'openalex').execute();
        for (const [i, v] of listNow.entries()) {
          await trx.insertInto('person_identifier').values({ person_id: personId, scheme: 'openalex', value: v, is_primary: i === 0, source: OPENALEX_LIST_SOURCE })
            .execute();
        }
        if (authorNow && !listNow.includes(authorNow)) {
          await trx.insertInto('person_identifier').values({ person_id: personId, scheme: 'openalex', value: authorNow, is_primary: false, source: OPENALEX_AUTHOR_SOURCE })
            .execute();
        }
        const after = new Set([...listNow, ...(authorNow ? [authorNow] : [])]);
        await record('openalex', [...after]);
        await removed('openalex', [...before].filter((v) => !after.has(v)));
      }
    }
  };
  const writeLinks = async (trx: Transaction<DB>, personId: string, r: Researcher, extra: Record<string, any>) => {
    for (const l of LINKS) {
      const cell = String(l.of(r) ?? '');
      const urls = splitUrls(cell);
      await trx.deleteFrom('person_link').where('person_id', '=', personId).where('kind', '=', l.kind).execute();
      if (urls.length) await trx.insertInto('person_link').values([...new Set(urls)].map((url) => ({ person_id: personId, kind: l.kind, url }))).execute();
      // The record shows the field as typed (several URLs, other separators): kept when the list reads differently.
      if (urls.join('; ') !== cell) extra[l.column] = cell; else delete extra[l.column];
    }
  };


  return {
    annuaireColumns: async () => RECORD_FIELDS,

    ...followUpQualityCommands({ db, repository, today: todayIso, writing, membershipsInScope }),

    // Order of the sources of the fields merged by source (docs/decisions/0010-provenance-par-champ.md).
    sourceOrders: async (ctx) => {
      if (!ctx.scope.all) throw new ApiError(403, 'Forbidden');
      return { fields: await readSourceOrders(db), profiles: SOURCE_PROFILES };
    },
    previewSourceOrder: async (field, order, ctx) => {
      if (!ctx.scope.all) throw new ApiError(403, 'Forbidden');
      return named(db as any, await orderCall(() => previewSourceOrder(db, field, order)), field);
    },
    setSourceOrder: (field, order, ctx) => writing(ctx, async (trx) => {
      if (!ctx.scope.all) throw new ApiError(403, 'Forbidden');
      const effect = await orderCall(() => applySourceOrder(trx, field, order));
      ctx.audit({ table: 'field_source_priority', kind: 'update', rows: [], fields: [field], count: effect.changed });
      return named(trx, effect, field);
    }),

    // Batch of a file or site import (docs/decisions/0010-provenance-par-champ.md).
    openImportBatch: (source, label, ctx) => writing(ctx, async (trx) =>
      String((await trx.insertInto('import_batch').values({ kind: 'import', source, label: label.slice(0, 300) || null, created_by: ctx.actor ?? null } as any)
        .returning('id').executeTakeFirstOrThrow()).id)),

    // Fields merged by source (docs/decisions/0010-provenance-par-champ.md): the record's « sources » panel.
    fieldSources: async (recordId, ctx) => {
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifier (row id missing)');
      const person = await personOfRecord(db as any, ctx.scope, recordId);
      const all = await readFieldSources(db, person.id);
      const name = await employerNames(db as any);
      return Object.fromEntries(Object.entries(all).map(([field, f]) => [field, field === 'employer_id'
        ? { value: name(f.value), source: f.source, sources: f.sources.map((x) => ({ ...x, value: name(x.value) })) }
        : { value: f.value, source: f.source, sources: f.sources }]));
    },
    // Identifiers of the record with the sources that brought them and the values set aside (lot 4 b).
    identifierSources: async (recordId, ctx) => {
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifier (row id missing)');
      const person = await personOfRecord(db as any, ctx.scope, recordId);
      return readIdentifierSources(db, person.id);
    },
    history: async (recordId, ctx) => {
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifier (row id missing)');
      const person = await personOfRecord(db as any, ctx.scope, recordId);
      return readRecordHistory(db, person.id);
    },
    dropFieldCorrection: (recordId, field, ctx) => writing(ctx, async (trx) => {
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifier (row id missing)');
      if (!MERGED_FIELDS.includes(field)) throw new ApiError(400, 'Invalid source conflict decision');
      const person = await personOfRecord(trx, ctx.scope, recordId);
      await dropCorrection(trx, person.id, field);
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: [recordId], fields: [field], count: 1 });
      const f = (await readFieldSources(trx, person.id))[field];
      // The employer as the record shows it: the institution's name.
      return { value: field === 'employer_id' ? (await employerNames(trx))(f.value) : f.value, provenance: f.provenance };
    }),

    createPerson: (researcher, ctx) => writing(ctx, async (trx) => {
      const affiliation = researcher.affiliations?.[0];
      assertLabsInScope(ctx.scope, [affiliation?.structureName || '']);
      const uid = String(researcher.uid || '').trim();
      // A uid already in the directory: the new record is a new membership of that person (a row of the same uid,
      // as a second Grist row was), qualified at once when possible (annuaireWrite.ts qualifyAddedMembership).
      const existing = uid ? await trx.selectFrom('person').select(['id']).where(sql`lower(uid)`, '=', uid.toLowerCase()).executeTakeFirst() : undefined;
      let personId = existing?.id;
      if (!personId) {
        const { values, extra, employer } = await personColumns(trx, researcher);
        const prefill = researcher.ldapPrefill;
        const inserted = await trx.insertInto('person').values({
          ...values, uid: uid || null, extra: JSON.stringify(extra) as any,
          ...(prefill ? {
            ldap_state: STATUT_DYNA_MAP[prefill.etat.toUpperCase()] || prefill.etat || null, sources: ['LDAP'],
            hr_id: normalizeHrId(researcher.hrId) || null,
          } : researcher.importSource ? { sources: [researcher.importSource] } : {}),
        } as any).returning('id').executeTakeFirstOrThrow();
        personId = inserted.id;
        await writeMerged(trx, personId, researcher, ctx, employer);
        const personExtra: Record<string, any> = { ...extra };
        await writeIdentifiers(trx, personId, researcher, personExtra, ctx);
        await writeLinks(trx, personId, researcher, personExtra);
        await trx.updateTable('person').set({ extra: JSON.stringify(personExtra) as any }).where('id', '=', personId).execute();
        if (prefill?.date) await trx.insertInto('sync_state').values({ person_id: personId, source: 'ldap', last_run: isoDate(prefill.date), changed_fields: [] }).execute();
      }
      let role: string | null = null;
      if (existing) {
        const anchors = anchorsOf(ctx.scope);
        const siblings = await trx.selectFrom('membership').select(['id', 'role', 'lab_label']).where('person_id', '=', personId).orderBy('id').execute();
        const q = qualifyAddedMembership(siblings.map((m) => ({
          id: Number(m.id), role: m.role, inScope: ctx.scope.all || anchors.has(normalizeAcronym(String(m.lab_label || ''))),
        })), affiliation?.endDate, todayIso());
        role = q.role;
        const decision = `AUTO ${todayIso()} ${ctx.actor || 'druid'}`;
        for (const p of q.patches) {
          await trx.updateTable('membership').set({ role: p.role, duplicate_decision: decision }).where('id', '=', String(p.id)).execute();
        }
        if (q.patches.length) ctx.audit({ table: 'Annuaire', kind: 'update', rows: q.patches.map((p) => p.id), fields: ['rattachement', 'doublon_decision'], count: q.patches.length });
      }
      const recordId = await addMembership(trx, personId, affiliation, role);
      if (role) await trx.updateTable('membership').set({ duplicate_decision: `AUTO ${todayIso()} ${ctx.actor || 'druid'}` }).where('id', '=', String(recordId)).execute();
      ctx.audit({ table: 'Annuaire', kind: 'create', rows: [recordId], count: 1 });
      return { recordId };
    }),

    updatePerson: (recordId, researcher, ctx) => writing(ctx, async (trx) => {
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifier (row id missing)');
      const person = await personOfRecord(trx, ctx.scope, recordId);
      // The person's other memberships the scope sees (a lab right only rewrites the rows of its labs).
      const anchors = anchorsOf(ctx.scope);
      const siblings = (await trx.selectFrom('membership').selectAll().where('person_id', '=', person.id).orderBy('id').execute())
        .filter((m) => Number(m.id) !== recordId)
        .filter((m) => ctx.scope.all || anchors.has(normalizeAcronym(String(m.lab_label || ''))));
      const qualified = siblings.filter((m) => m.role).map((m) => Number(m.id));
      const plan = planAffiliationRows(recordId, researcher.affiliations || [], qualified, todayIso());
      // The memberships of a person are grouped by person here (lib/directory/people.ts groupQualifiedRows, personKey):
      // no uid_dyna needed, unlike the Grist store, whose rows only the uid ties together.
      if (plan.patches.length + plan.creates.length > 0) {
        if (qualified.length < siblings.length) {
          throw new ApiError(409, 'This person has other directory rows not yet qualified: qualify them from the « Directory — affiliations to qualify » task (To do › Tasks) before adding an affiliation.');
        }
      }
      // Every check before the first write.
      await membershipsInScope(trx, ctx.scope, [recordId, ...plan.patches.map((p) => p.rowId), ...plan.deletes]);
      assertLabsInScope(ctx.scope, [plan.primary?.structureName || '', ...plan.patches.map((p) => p.affiliation.structureName || ''),
        ...plan.creates.map((c) => c.affiliation.structureName || '')]);

      // Record fields of the rows about to be deleted, read before any write (merge log snapshots).
      const droppedRows = siblings.filter((m) => plan.deletes.includes(Number(m.id)));
      const parts = droppedRows.length ? (await loadPersonParts(trx, [person.id])).get(person.id)! : null;
      const droppedFields = droppedRows.map((m) => ({ rowId: Number(m.id), fields: readRecordFields(person, m, parts!) }));

      const { values, replaced, extra, employer } = await personColumns(trx, researcher);
      const personExtra: Record<string, any> = { ...(person.extra as object) };
      for (const k of replaced) delete personExtra[k];
      Object.assign(personExtra, extra);
      await trx.updateTable('person').set(values as any).where('id', '=', person.id).execute();
      await writeMerged(trx, person.id, researcher, ctx, employer);
      await writeIdentifiers(trx, person.id, researcher, personExtra, ctx);
      await writeLinks(trx, person.id, researcher, personExtra);

      await writeMembership(trx, String(recordId), plan.primary, plan.mainRole === undefined ? undefined : (plan.mainRole || null), personExtra);
      for (const p of plan.patches) await writeMembership(trx, String(p.rowId), p.affiliation, p.role, personExtra);
      const created: number[] = [];
      for (const c of plan.creates) created.push(await addMembership(trx, person.id, c.affiliation, c.role));
      if (plan.deletes.length > 0) {
        // Snapshot in the merge log before deleting (restorable like a merge).
        const keep = { rowId: recordId, fields: { uid_dyna: person.uid ?? '', Nom: researcher.lastName, Prenom: researcher.firstName } };
        for (const drop of droppedFields) {
          await insertMergeLog(trx, buildMergeLogRow({ keep, drop, patch: {}, author: 'druid', note: 'affiliation removed from the record' }), person.id);
        }
        await trx.deleteFrom('membership').where('id', 'in', plan.deletes.map(String)).execute();
      }
      await trx.updateTable('person').set({ extra: JSON.stringify(personExtra) as any }).where('id', '=', person.id).execute();
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: [recordId, ...plan.patches.map((p) => p.rowId)], count: 1 + plan.patches.length });
      if (created.length) ctx.audit({ table: 'Annuaire', kind: 'create', rows: created, count: created.length });
      if (plan.deletes.length) ctx.audit({ table: 'Annuaire', kind: 'delete', rows: plan.deletes, count: plan.deletes.length });
    }),

    setGroups: (entries, ctx) => writing(ctx, async (trx) => {
      const valid = entries.filter((e) => isRowId(e.recordId));
      if (valid.length === 0) return;
      const rows = await membershipsInScope(trx, ctx.scope, valid.map((e) => e.recordId));
      const personOf = new Map(rows.map((m) => [Number(m.id), m.person_id]));
      for (const e of valid) {
        await trx.updateTable('person').set({ extra: sql`extra || jsonb_build_object('groupes', ${e.groups.join('|')}::text)` as any })
          .where('id', '=', personOf.get(e.recordId)!).execute();
      }
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: valid.map((e) => e.recordId), fields: ['groupes'], count: valid.length });
    }),

    setNoResearchDuty: (recordIds, value, ctx) => writing(ctx, async (trx) => {
      const rows = await membershipsInScope(trx, ctx.scope, recordIds);
      const persons = [...new Set(rows.map((m) => m.person_id))];
      const by = (await actorOf(trx)).actor || 'unknown';
      // Always a manual value, even when it is the one shown: ticking or confirming the box is what tells a checked
      // person apart from one nobody looked at (lib/researchDutyFilter.ts).
      for (const personId of persons) await correctFieldValue(trx, personId, 'no_research_duty', String(value), by);
      if (rows.length) ctx.audit({ table: 'Annuaire', kind: 'update', rows: rows.map((m) => Number(m.id)), fields: ['no_research_duty'], count: rows.length });
      return { updated: persons.length };
    }),

    setOpenalexId: (recordId, openalexId, ctx) => writing(ctx, async (trx) => {
      const person = await personOfRecord(trx, ctx.scope, recordId);
      await trx.deleteFrom('person_identifier').where('person_id', '=', person.id).where('source', '=', OPENALEX_AUTHOR_SOURCE).execute();
      const value = String(openalexId || '').trim();
      if (value) {
        await trx.insertInto('person_identifier').values({ person_id: person.id, scheme: 'openalex', value, is_primary: false, source: OPENALEX_AUTHOR_SOURCE })
          .onConflict((oc) => oc.columns(['person_id', 'scheme', 'value']).doUpdateSet({ source: OPENALEX_AUTHOR_SOURCE })).execute();
      }
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: [recordId], fields: ['openalex_author_id'], count: 1 });
    }),

    confirmMemberships: (entries, ctx) => writing(ctx, async (trx) => {
      const valid = entries.filter((e) => isRowId(e.recordId) && (e.confirmation !== undefined || e.endDate !== undefined || e.clearEmploymentEnd));
      if (valid.length === 0) return 0;
      const rows = await membershipsInScope(trx, ctx.scope, valid.map((e) => e.recordId));
      const personOf = new Map(rows.map((m) => [Number(m.id), m.person_id]));
      const fields = new Set<string>();
      for (const e of valid) {
        const set: Record<string, unknown> = {};
        if (e.confirmation !== undefined) {
          Object.assign(set, confirmationColumns(e.confirmation, ctx.actor));
          ['confirmed_on', 'confirmed_source', 'confirmed_by'].forEach((f) => fields.add(f));
        }
        if (e.endDate !== undefined) {
          const end = normalizeFuzzyDate(String(e.endDate).trim());
          if (!end) throw new ApiError(400, 'Invalid date');
          set.end_date = end;
          fields.add('affiliation_end_date');
        }
        if (Object.keys(set).length) await trx.updateTable('membership').set(set as any).where('id', '=', String(e.recordId)).execute();
        if (e.clearEmploymentEnd) {
          await correctFieldValue(trx, personOf.get(e.recordId)!, 'employment_end', '', (await actorOf(trx)).actor || 'unknown');
          fields.add('employment_end');
        }
      }
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: valid.map((e) => e.recordId), fields: [...fields], count: valid.length });
      return valid.length;
    }),

    markAbesSent: (entries, date, ctx) => writing(ctx, async (trx) => {
      const valid = entries.filter((e) => isRowId(e.recordId));
      const rows = await membershipsInScope(trx, ctx.scope, valid.map((e) => e.recordId));
      const personOf = new Map(rows.map((m) => [Number(m.id), m.person_id]));
      for (const e of valid) {
        await trx.updateTable('person').set({ extra: sql`extra || jsonb_build_object('ABES_export_hash', ${e.hash}::text, 'ABES_export_date', ${date}::text)` as any })
          .where('id', '=', personOf.get(e.recordId)!).execute();
      }
      if (valid.length) ctx.audit({ table: 'Annuaire', kind: 'update', rows: valid.map((e) => e.recordId), fields: ['ABES_export_hash', 'ABES_export_date'], count: valid.length });
      return valid.length;
    }),

    // The repository reads of these three commands happen BEFORE the transaction: the repository queries the pool,
    // and a runtime with one connection per request (Cloudflare Functions, pool of 1) would wait for it forever while
    // the transaction holds that connection.
    createStructure: async (structure, ctx) => {
      // Uniqueness checked against every structure (the browser only knew the ones it could see).
      const all = (await repository.structures()).items;
      return writing(ctx, async (trx) => {
      const fields = structureCreateFields(structure, all, todayIso());
      assertStructureLabels(ctx.scope, [fields['short_labels']]);
      const id = await insertStructure(trx, fields);
      ctx.audit({ table: 'Structures', kind: 'create', rows: [id], count: 1 });
      // A new team takes the lab's members already labelled with it (labels imported before the team existed).
      const linked = await linkTeamLabels(trx, id);
      if (linked.length) ctx.audit({ table: 'Annuaire', kind: 'update', rows: linked, fields: ['team'], count: linked.length });
      return { id: `S-${id}` };
      });
    },

    updateStructure: (recordId, structure, ctx) => writing(ctx, async (trx) => {
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifiers');
      const fields = structureUpdateFields(structure);
      const current = await trx.selectFrom('structure').selectAll().where('id', '=', String(recordId)).executeTakeFirst();
      assertStructureLabels(ctx.scope, [fields['short_labels']]);
      if (!ctx.scope.all && (!current || !anchorsOf(ctx.scope).has(normalizeAcronym(parseMultiLabel((current.extra as any)?.short_labels))))) {
        throw new ApiError(403, 'Rows outside scope or unknown: Structures');
      }
      if (!current) throw new ApiError(404, `Structure not found: S-${recordId}`);
      await writeStructure(trx, recordId, { ...(current.extra as object), local_id: current.local_id, ...fields }, 'manual');
      ctx.audit({ table: 'Structures', kind: 'update', rows: [recordId], fields: Object.keys(fields), count: 1 });
    }),

    // ── Employing institutions (`establishment`): institution right only; the audit trigger logs the row ──
    createInstitution: async (input, ctx) => {
      if (!ctx.scope.all) throw new ApiError(403, 'Institutions require the institution right');
      const existing = (await repository.institutions()).items;
      return writing(ctx, async (trx) => {
      const f = prepareInstitutionWrite(input, existing);
      const { id } = await trx.insertInto('establishment')
        .values({ name: f.name, label: orNull(f.label), uai: orNull(f.uai), ror: orNull(f.ror), idref: orNull(f.idref) })
        .returning('id').executeTakeFirstOrThrow();
      ctx.audit({ table: 'Etablissements', kind: 'create', rows: [Number(id)], fields: ['Employeur', 'Libelle', 'UAI', 'ROR', 'idref'], count: 1 });
      return { id: Number(id) };
      });
    },

    updateInstitution: async (recordId, input, ctx) => {
      if (!ctx.scope.all) throw new ApiError(403, 'Institutions require the institution right');
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifiers');
      const existing = (await repository.institutions()).items;
      if (!existing.some((e) => e.id === recordId)) throw new ApiError(404, `Institution not found: ${recordId}`);
      return writing(ctx, async (trx) => {
      const f = prepareInstitutionWrite(input, existing, recordId);
      await trx.updateTable('establishment')
        .set({ name: f.name, label: orNull(f.label), uai: orNull(f.uai), ror: orNull(f.ror), idref: orNull(f.idref), updated_at: sql`now()` })
        .where('id', '=', String(recordId)).execute();
      ctx.audit({ table: 'Etablissements', kind: 'update', rows: [recordId], fields: ['Employeur', 'Libelle', 'UAI', 'ROR', 'idref'], count: 1 });
      });
    },

    /**
     * Qualifies a group of rows sharing a uid: `concomitant` → the chosen row PRINCIPAL, the others SECONDAIRE;
     * `successif` → the others HISTORIQUE (+ membership end when given and no end known); `a_revoir` → no role,
     * « A_REVOIR » decision. Trace on each row: « <MODE> <date> <author> ». Rows outside the scope are left out.
     */
    qualifyDuplicates: ({ rowIds, principalRowId, mode, endDate, author }, ctx) => writing(ctx, async (trx) => {
      if (mode !== 'a_revoir' && (principalRowId === undefined || !rowIds.includes(principalRowId))) {
        throw new ApiError(400, 'Qualification: primary row required');
      }
      if (!rowIds.every(isRowId)) throw new ApiError(400, 'Invalid record identifiers');
      const decision = `${mode === 'a_revoir' ? 'A_REVOIR' : mode === 'concomitant' ? 'CONCOMITANT' : 'SUCCESSIF'} ${todayIso()} ${author}`;
      const rows = await rowsInScope(trx, ctx.scope, rowIds);
      for (const m of rows) {
        const set: Record<string, any> = { duplicate_decision: decision };
        if (mode === 'a_revoir') set.role = null;
        else if (Number(m.id) === principalRowId) set.role = 'PRINCIPAL';
        else {
          set.role = mode === 'concomitant' ? 'SECONDAIRE' : 'HISTORIQUE';
          // Successive affiliation: the end of the old row is a lab membership end.
          if (mode === 'successif' && endDate) {
            const person = await trx.selectFrom('person').select(['employment_end', 'extra']).where('id', '=', m.person_id).executeTakeFirstOrThrow();
            const e = (person.extra || {}) as Record<string, any>;
            const known = m.end_date || e[`affiliation_end_date@G-${m.id}`] || person.employment_end || e.employment_end_date;
            const d = fuzzy(endDate);
            if (!known && d) set.end_date = d;
          }
        }
        await trx.updateTable('membership').set(set).where('id', '=', m.id).execute();
      }
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: rows.map((m) => Number(m.id)), fields: ['rattachement', 'doublon_decision'], count: rows.length });
      return { updated: rows.length };
    }),

    /** Removes the qualification of a group (roles and decision cleared) → a pending duplicate again. */
    unqualifyDuplicates: (rowIds, ctx) => writing(ctx, async (trx) => {
      await membershipsInScope(trx, ctx.scope, rowIds);
      if (rowIds.length) await trx.updateTable('membership').set({ role: null, duplicate_decision: null }).where('id', 'in', rowIds.map(String)).execute();
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: rowIds, fields: ['rattachement', 'doublon_decision'], count: rowIds.length });
      return { updated: rowIds.length };
    }),

    /**
     * Moves a record to its LDAP uid (`annuaire_uid_ldap` task): the person of `fromUid` (or of the row `rowId` of a
     * record without uid) gets `toUid`, with a dated line in its notes keeping the former uid, also kept in
     * `extra.former_uid` (URL, actions of SoVisu+). Refused when a person already carries `toUid`: that case is a merge.
     * The key of the person changes: when CRISalid knows the former one, a task « Rename in CRISalid » is opened.
     */
    switchUid: ({ fromUid, rowId, toUid, author }, ctx) => writing(ctx, async (trx) => {
      if (!toUid || toUid.startsWith('ext_')) throw new ApiError(400, `Invalid LDAP uid: ${toUid}`);
      if (await trx.selectFrom('person').select('id').where(sql`lower(uid)`, '=', toUid.toLowerCase()).executeTakeFirst()) {
        throw new ApiError(409, `This uid already has a directory record, merge the two records instead: ${toUid}`);
      }
      const rows = fromUid
        ? await rowsInScope(trx, ctx.scope, (await trx.selectFrom('membership as m').innerJoin('person as p', 'p.id', 'm.person_id')
          .select('m.id').where('p.uid', '=', fromUid).execute()).map((r) => Number(r.id)))
        : rowId ? await rowsInScope(trx, ctx.scope, [rowId]) : [];
      if (!rows.length) throw new ApiError(404, `Record not found in the directory: uid ${fromUid || '—'}`);
      const note = `[${todayIso()}] uid ${fromUid || '(vide)'} → ${toUid} (n° agent = compte LDAP), par ${author}`;
      const renames: CrisalidRename[] = [];
      for (const personId of [...new Set(rows.map((m) => m.person_id))]) {
        const p = await trx.selectFrom('person').select(['uid', 'note', 'extra']).where('id', '=', personId).executeTakeFirstOrThrow();
        const com = String(p.note || '').trimEnd();
        const extra = { ...((p.extra as Record<string, unknown>) || {}), ...(p.uid ? { former_uid: p.uid } : {}) };
        await trx.updateTable('person').set({ uid: toUid, note: com ? `${com}\n${note}` : note, extra: JSON.stringify(extra) as never })
          .where('id', '=', personId).execute();
        renames.push({ personId, from: p.uid || personId, to: toUid, reason: 'switch_uid' });
      }
      await openCrisalidRenameTasks(trx, renames, ctx.actor || author);
      ctx.audit({ table: 'Annuaire', kind: 'update', rows: rows.map((m) => Number(m.id)), fields: ['uid_dyna', 'Commentaires'], count: rows.length });
      return { updated: rows.length };
    }),

    /**
     * Merges two directory rows: logs (record fields of the absorbed row + previous values of the fields written on
     * the kept row), writes the patch on the kept row, then deletes the absorbed membership — and its person when it
     * has no other membership. The log exists before any destructive write. When the key of the kept person changes
     * (it takes the uid of the absorbed one) or the absorbed person disappears, CRISalid may know a person under a key
     * that no longer exists: a task « Rename in CRISalid » is opened (crisalidRename.ts), and the uid of an absorbed
     * person is kept in `extra.former_uid` of the kept one (URL, actions of SoVisu+).
     */
    mergeRows: ({ keepRowId, dropRowId, fields, author, note = '' }, ctx) => writing(ctx, async (trx) => {
      if (keepRowId === dropRowId) throw new ApiError(400, 'Merge: both rows are identical');
      if (![keepRowId, dropRowId].every(isRowId)) throw new ApiError(400, 'Invalid record identifiers');
      const rows = await rowsInScope(trx, ctx.scope, [keepRowId, dropRowId]);
      const keepM = rows.find((m) => Number(m.id) === keepRowId);
      const dropM = rows.find((m) => Number(m.id) === dropRowId);
      if (!keepM || !dropM) throw new ApiError(404, 'Merge: one of the records no longer exists in the directory');
      const writable = new Set(RECORD_FIELDS.filter((c) => !c.isFormula).map((c) => c.id));
      const patch: Record<string, any> = {};
      for (const [k, v] of Object.entries(fields || {})) if (writable.has(k)) patch[k] = v;
      if (patch['LABO'] !== undefined) assertLabsInScope(ctx.scope, [patch['LABO']]);
      const [keep, drop] = await recordsOf(trx, [keepM, dropM]);
      const logId = await insertMergeLog(trx, buildMergeLogRow({ keep, drop, patch, author, note }), keepM.person_id);
      const keyOf = async (personId: string) => {
        const p = await trx.selectFrom('person').select('uid').where('id', '=', personId).executeTakeFirst();
        return p ? (p.uid || personId) : '';
      };
      const [keepKeyBefore, dropKey] = [await keyOf(keepM.person_id), await keyOf(dropM.person_id)];
      let dropGone = false;
      // The absorbed row goes first (with its person when it has no other membership): the kept row often takes its
      // uid or its identifiers, which two people cannot hold at once (Grist allowed it between two requests).
      await trx.deleteFrom('membership').where('id', '=', dropM.id).execute();
      if (dropM.person_id !== keepM.person_id) {
        const left = await trx.selectFrom('membership').select('id').where('person_id', '=', dropM.person_id).executeTakeFirst();
        if (!left) {
          // Its values by source (corrections included) move to the kept person before the cascade deletes them.
          await moveFieldValues(trx, dropM.person_id, keepM.person_id);
          await trx.deleteFrom('person').where('id', '=', dropM.person_id).execute();
          dropGone = true;
        }
      }
      if (Object.keys(patch).length > 0) await writeRecordFields(trx, keepM.person_id, String(keepM.id), patch);
      const keepKey = await keyOf(keepM.person_id);
      if (dropGone && dropKey !== keepKey && !isPersonUuid(dropKey)) {
        await trx.updateTable('person').set({ extra: sql`extra || jsonb_build_object('former_uid', ${dropKey}::text)` })
          .where('id', '=', keepM.person_id).execute();
      }
      await openCrisalidRenameTasks(trx, [
        { personId: keepM.person_id, from: keepKeyBefore, to: keepKey, reason: 'merge' },
        ...(dropGone ? [{ personId: keepM.person_id, from: dropKey, to: keepKey, reason: 'merge' as const }] : []),
      ], ctx.actor || author);
      ctx.audit({ table: 'Annuaire', kind: 'delete', rows: [dropRowId], count: 1 });
      return { logId };
    }),

    /**
     * Undoes a merge: re-creates the absorbed row from its snapshot (a new membership — of the person of its uid when
     * it still exists, otherwise of a new person) and restores the previous values of the fields written on the kept
     * row. The log is flagged as soon as the row exists again.
     */
    restoreMerge: (logId, ctx) => writing(ctx, async (trx) => {
      if (!isRowId(logId)) throw new ApiError(400, 'Invalid record identifiers');
      const log = await trx.selectFrom('merge_log').selectAll().where('id', '=', String(logId)).executeTakeFirst();
      if (!log) throw new ApiError(404, `Merge not found: ${logId}`);
      if (log.restored) throw new ApiError(409, `Merge already restored: ${logId}`);
      const writable = new Set(RECORD_FIELDS.filter((c) => !c.isFormula).map((c) => c.id));
      const fields: Record<string, any> = {};
      for (const [k, v] of Object.entries((log.dropped_snapshot || {}) as Record<string, any>)) if (writable.has(k) && v !== null) fields[k] = v;
      const before = (log.kept_before || {}) as Record<string, any>;
      const keptRowId = Number(log.legacy_kept_rowid);
      // Every check before the first write: re-created row and restored kept row within the scope.
      assertLabsInScope(ctx.scope, [fields['LABO']]);
      let kept: any;
      if (Object.keys(before).length > 0) {
        [kept] = await membershipsInScope(trx, ctx.scope, [keptRowId]);
        if (before['LABO'] !== undefined) assertLabsInScope(ctx.scope, [before['LABO']]);
      }
      const uid = String(fields['uid_dyna'] || '').trim();
      // A deleted record with several memberships: the rows restored after the first one go back to the same person,
      // even without uid.
      const deletedPerson = String((log.extra as any)?.deletedPerson || '');
      const sibling = deletedPerson
        ? await trx.selectFrom('merge_log as l').innerJoin('person as p', 'p.id', 'l.restored_person_id').select('p.id')
          .where(sql`l.extra->>'deletedPerson'`, '=', deletedPerson).where('l.restored', '=', true).executeTakeFirst()
        : undefined;
      const existing = sibling
        ?? (uid ? await trx.selectFrom('person').select('id').where(sql`lower(uid)`, '=', uid.toLowerCase()).executeTakeFirst() : undefined);
      const personId = existing?.id
        ?? (await trx.insertInto('person').values({ last_name: String(fields['Nom'] ?? '') }).returning('id').executeTakeFirstOrThrow()).id;
      const { id: membershipId } = await trx.insertInto('membership').values({ person_id: personId }).returning('id').executeTakeFirstOrThrow();
      // An existing person keeps its own fields: only the membership comes back.
      const written = existing ? Object.fromEntries(Object.entries(fields).filter(([k]) => MEMBERSHIP_FIELDS.includes(k))) : fields;
      // A re-created person gets the snapshot's birth date and grade as `legacy` values, not as manual corrections (the
      // values moved to the kept person at the merge stay there, docs/decisions/0010-provenance-par-champ.md).
      await writeRecordFields(trx, personId, membershipId, written, existing ? undefined : { source: 'legacy', explicit: false });
      const restoredRowId = Number(membershipId);
      await trx.updateTable('merge_log').set({ restored: true, restored_person_id: personId, legacy_restored_rowid: restoredRowId }).where('id', '=', String(logId)).execute();
      if (kept) await writeRecordFields(trx, kept.person_id, String(kept.id), before);
      ctx.audit({ table: 'Annuaire', kind: 'create', rows: [restoredRowId], count: 1 });
      return { restoredRowId };
    }),

    /**
     * Deletes a record: the person of the row and all its memberships (institution right only — a lab right removes
     * its lab's membership from the record instead). Each membership is first logged in the merge log, without a kept
     * row, so that « Restore » brings the record back from its fields; its other data (sources of the merged fields,
     * alignment candidates, tasks) do not come back.
     */
    deletePerson: (recordId, { author, note = '' }, ctx) => writing(ctx, async (trx) => {
      if (!ctx.scope.all) throw new ApiError(403, 'Deleting a record requires the institution right');
      if (!isRowId(recordId)) throw new ApiError(400, 'Invalid record identifiers');
      const person = await personOfRecord(trx, ctx.scope, recordId);
      const memberships = await trx.selectFrom('membership').selectAll().where('person_id', '=', person.id).orderBy('id').execute();
      const parts = (await loadPersonParts(trx, [person.id])).get(person.id)!;
      const logIds: number[] = [];
      for (const m of memberships) {
        const fields = readRecordFields(person, m, parts);
        const row = buildDeletionLogRow({ rowId: Number(m.id), fields, author, note });
        const { id } = await trx.insertInto('merge_log').values({
          uid: row.uid_dyna || null, kept_person_id: null, dropped_snapshot: row.dropped_json, kept_before: '{}', kept_patch: '{}',
          author: row.auteur, note: row.note || null, merged_at: row.date, restored: false, legacy_dropped_rowid: row.dropped_rowid,
          extra: JSON.stringify({ Nom: row.Nom, deleted: true, deletedPerson: person.id }),
        } as any).returning('id').executeTakeFirstOrThrow();
        logIds.push(Number(id));
      }
      // The cascade removes the memberships, identifiers, links and values by source; tasks and import rows keep a
      // null person.
      await trx.deleteFrom('person').where('id', '=', person.id).execute();
      const rows = memberships.map((m) => Number(m.id));
      ctx.audit({ table: 'Annuaire', kind: 'delete', rows, count: rows.length });
      return { logIds, deletedRows: rows };
    }),
  };

  // ── Duplicates and merges ─────────────────────────────────────────────────────────────────────────────────
  /** Memberships of the given ids that the scope sees (the others are left out, as the Grist commands do). */
  async function rowsInScope(trx: Transaction<DB>, scope: DirectoryScope, ids: number[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const anchors = anchorsOf(scope);
    return (await trx.selectFrom('membership').selectAll().where('id', 'in', unique.map(String)).orderBy('id').execute())
      .filter((m) => scope.all || anchors.has(normalizeAcronym(String(m.lab_label || ''))));
  }
  /** Memberships → { rowId, fields } in the record fields of the API. */
  async function recordsOf(trx: Transaction<DB>, memberships: any[]) {
    const personIds = [...new Set(memberships.map((m) => m.person_id))];
    const persons = new Map((await trx.selectFrom('person').selectAll().where('id', 'in', personIds).execute()).map((p) => [p.id, p]));
    const parts = await loadPersonParts(trx, personIds);
    return memberships.map((m) => ({ rowId: Number(m.id), fields: readRecordFields(persons.get(m.person_id)!, m, parts.get(m.person_id)!) }));
  }
  /** A row of buildMergeLogRow (lib/mergeLog.ts) → merge_log. */
  async function insertMergeLog(trx: Transaction<DB>, row: Record<string, any>, keptPersonId: string): Promise<number> {
    const { id } = await trx.insertInto('merge_log').values({
      uid: row.uid_dyna || null, kept_person_id: keptPersonId, dropped_snapshot: row.dropped_json, kept_before: row.kept_before_json,
      kept_patch: row.kept_patch_json, author: row.auteur, note: row.note || null, merged_at: row.date, restored: false,
      legacy_kept_rowid: row.kept_rowid, legacy_dropped_rowid: row.dropped_rowid, extra: JSON.stringify({ Nom: row.Nom }),
    } as any).returning('id').executeTakeFirstOrThrow();
    return Number(id);
  }

  // ── Structures (their V2 fields live in `extra`, the normalized columns are derived from them) ─────────────
  function assertStructureLabels(scope: DirectoryScope, labels: unknown[]): void {
    if (scope.all) return;
    const anchors = anchorsOf(scope);
    if (anchors.size === 0) throw new ApiError(403, 'Directory writes require the institution right');
    if (labels.some((v) => !anchors.has(normalizeAcronym(parseMultiLabel(v))))) throw new ApiError(403, 'Write outside scope: short_labels');
  }

};

