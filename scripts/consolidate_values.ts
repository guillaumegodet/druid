/**
 * Consolidation of the values offered by the filters of the researcher list (one option per distinct stored value,
 * hooks/useResearcherFilters.ts), first step:
 *   - grades: the spellings and steps of GRADE_ALIASES and of the typology (lib/gradeAliases.ts), in
 *     person_field_value (every source, and the values a manual correction acknowledged) and in person.corps_grade,
 *     so that the merge by source does not bring the former spelling back;
 *   - teams: the labels of a membership that already resolve to a team of its lab, rewritten as the team's acronym
 *     (lib/directory/teamLabels.ts), with the membership_team link; with `--team-aliases=<file.json>`, first the
 *     labels a lab's table names (`{ "<lab acronym>": { "<label>": "<label to write>" } }`: « E1 - F Altare » →
 *     ALTARE, « 1 » → TH1…). The table is the instance's data, kept with its deployment files, not in this repository.
 *
 * DRY-RUN by default: writes the report (JSON + Markdown) and changes nothing. `--apply` writes everything in ONE
 * transaction attributed to `job:consolidate_values` in the audit log (before/after of every row: the way back).
 * Each update is guarded by the value read: a row changed meanwhile aborts the whole run.
 * The report names uids and membership ids, never a person's name.
 *
 * Usage (env DRUID_STORAGE=postgres, DRUID_DATABASE_URL):
 *   node scripts/.build/consolidate_values.cjs [--only=grades|teams] [--team-aliases=<file.json>] [--apply] [--out=<directory>]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { sql } from 'kysely';
import { withActor } from '../lib/db/core';
import { checkStorageEnv, closeDatabases, databaseFromEnv } from '../lib/directory/jobStorage';
import { canonicalTeamLabels, parseTeamLabelAliases, type LabTeam, type TeamLabelChange } from '../lib/directory/teamLabels';
import { normalizeAcronym } from '../lib/normalize';
import { canonicalGrade } from '../lib/gradeAliases';

const args = process.argv.slice(2);
const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const APPLY = args.includes('--apply');
const ONLY = arg('only');
const OUT = arg('out') || 'scripts/.build/consolidate_values';
const ACTOR = 'job:consolidate_values';
if (ONLY && ONLY !== 'grades' && ONLY !== 'teams') throw new Error(`--only=${ONLY}: expected grades or teams`);
const TEAM_ALIASES_FILE = arg('team-aliases');
if (TEAM_ALIASES_FILE && ONLY === 'grades') throw new Error('--team-aliases: not with --only=grades');
const TEAM_ALIASES = TEAM_ALIASES_FILE ? parseTeamLabelAliases(JSON.parse(readFileSync(TEAM_ALIASES_FILE, 'utf8'))) : new Map();

interface FieldValueChange { id: string; personId: string; source: string; before: string | null; after: string | null;
  acknowledgedBefore: Record<string, unknown>; acknowledgedAfter: Record<string, unknown> | null }
interface PersonChange { id: string; uid: string | null; before: string; after: string }
interface MembershipChange extends TeamLabelChange { id: string; lab: string }

const mapGrade = (v: string | null): string | null => (v === null ? null : (canonicalGrade(v) as string));

/** The acknowledged values of a manual row, mapped like the values they stand for; null when none changes. */
const mapAcknowledged = (ack: Record<string, unknown>): Record<string, unknown> | null => {
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [source, value] of Object.entries(ack)) {
    const mapped = typeof value === 'string' ? mapGrade(value) : value;
    if (mapped !== value) changed = true;
    out[source] = mapped;
  }
  return changed ? out : null;
};

const countBy = <T>(items: T[], key: (i: T) => string): Array<[string, number]> => {
  const m = new Map<string, number>();
  for (const i of items) m.set(key(i), (m.get(key(i)) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

async function main() {
  checkStorageEnv(process.env);
  const db = databaseFromEnv(process.env);
  const doGrades = ONLY !== 'teams';
  const doTeams = ONLY !== 'grades';

  // ── Grades ──
  const fieldChanges: FieldValueChange[] = [];
  const personChanges: PersonChange[] = [];
  if (doGrades) {
    const values = await db.selectFrom('person_field_value').select(['id', 'person_id', 'source', 'value', 'acknowledged'])
      .where('field', '=', 'corps_grade').execute();
    for (const v of values) {
      const after = mapGrade(v.value);
      const ack = (v.acknowledged && typeof v.acknowledged === 'object' && !Array.isArray(v.acknowledged)) ? v.acknowledged as Record<string, unknown> : {};
      const ackAfter = mapAcknowledged(ack);
      if (after !== v.value || ackAfter) {
        fieldChanges.push({ id: String(v.id), personId: v.person_id, source: v.source, before: v.value, after,
          acknowledgedBefore: ack, acknowledgedAfter: ackAfter });
      }
    }
    const persons = await db.selectFrom('person').select(['id', 'uid', 'corps_grade']).where('corps_grade', 'is not', null).execute();
    for (const p of persons) {
      const after = mapGrade(p.corps_grade)!;
      if (after !== p.corps_grade) personChanges.push({ id: p.id, uid: p.uid, before: p.corps_grade!, after });
    }
  }

  // ── Team labels ──
  const membershipChanges: MembershipChange[] = [];
  if (doTeams) {
    const structures = await db.selectFrom('structure').select(['id', 'acronym', 'parent_id']).execute();
    const knownLabs = new Set(structures.map((s) => normalizeAcronym(String(s.acronym || ''))));
    for (const lab of TEAM_ALIASES.keys()) {
      if (!knownLabs.has(lab)) throw new Error(`--team-aliases: no structure with the acronym « ${lab} »`);
    }
    const acronymOf = new Map(structures.map((s) => [String(s.id), String(s.acronym || '')]));
    const teamsOf = new Map<string, LabTeam[]>();
    for (const s of structures) {
      if (s.parent_id === null || !s.acronym) continue;
      const parent = String(s.parent_id);
      if (!teamsOf.has(parent)) teamsOf.set(parent, []);
      teamsOf.get(parent)!.push({ id: String(s.id), acronym: s.acronym });
    }
    const memberships = await db.selectFrom('membership').select(['id', 'structure_id', 'team_labels'])
      .where('structure_id', 'is not', null).where(sql<boolean>`cardinality(team_labels) > 0`).execute();
    for (const m of memberships) {
      const lab = String(m.structure_id);
      const change = canonicalTeamLabels(m.team_labels || [], teamsOf.get(lab) || [],
        TEAM_ALIASES.get(normalizeAcronym(acronymOf.get(lab) || '')));
      if (change) membershipChanges.push({ id: String(m.id), lab: acronymOf.get(lab) || lab, ...change });
    }
  }

  // ── Report ──
  const gradeSummary = countBy(personChanges, (c) => `${c.before} → ${c.after}`);
  const sourceSummary = countBy(fieldChanges.filter((c) => c.before !== c.after), (c) => `${c.source} : ${c.before} → ${c.after}`);
  const teamSummary = countBy(membershipChanges, (c) => `${c.lab} : ${c.before.join('|')} → ${c.after.join('|')}`);
  const doc = {
    generatedAt: new Date().toISOString(), mode: APPLY ? 'apply' : 'dry-run', only: ONLY || 'all',
    teamAliases: TEAM_ALIASES_FILE || null,
    grades: {
      persons: personChanges.length, fieldValues: fieldChanges.filter((c) => c.before !== c.after).length,
      acknowledged: fieldChanges.filter((c) => c.acknowledgedAfter).length,
      summary: gradeSummary, bySource: sourceSummary,
      changes: personChanges.map((c) => ({ uid: c.uid, person: c.id, before: c.before, after: c.after })),
    },
    teams: {
      memberships: membershipChanges.length, links: membershipChanges.reduce((n, c) => n + c.teamIds.length, 0),
      summary: teamSummary, changes: membershipChanges,
    },
  };
  console.log(`[consolidate_values] ${doc.mode}: ${doc.grades.persons} records (grade), ${doc.grades.fieldValues} source values`
    + ` + ${doc.grades.acknowledged} acknowledged sets; ${doc.teams.memberships} memberships (team labels)`);
  for (const [k, n] of gradeSummary) console.log(`  grade  ${k}: ${n}`);
  for (const [k, n] of teamSummary) console.log(`  team   ${k}: ${n}`);

  mkdirSync(OUT, { recursive: true });
  const stamp = doc.generatedAt.replace(/[:.]/g, '-');
  writeFileSync(join(OUT, `consolidate-values-${stamp}.json`), JSON.stringify(doc, null, 1));
  const table = (rows: Array<[string, number]>) => (rows.length ? ['| Changement | Nombre |', '|---|---:|', ...rows.map(([k, n]) => `| ${k} | ${n} |`)] : ['—']);
  writeFileSync(join(OUT, `consolidate-values-${stamp}.md`), [
    `# Consolidation des valeurs — ${doc.generatedAt} (${doc.mode})`, '',
    `## Grades : ${doc.grades.persons} fiches, ${doc.grades.fieldValues} valeurs de source, ${doc.grades.acknowledged} corrections manuelles`, '',
    ...table(gradeSummary), '', '### Par source', '', ...table(sourceSummary), '',
    `## Équipes : ${doc.teams.memberships} appartenances, ${doc.teams.links} liens d'équipe`, '', ...table(teamSummary), '',
  ].join('\n'));
  console.log(`[consolidate_values] report: ${OUT}/consolidate-values-${stamp}.{json,md}`);
  if (!APPLY) { console.log('[consolidate_values] dry run — rerun with --apply to write.'); return; }

  // ── Apply: one transaction, every update guarded by the value read ──
  const guard = (n: bigint | number | undefined, what: string) => {
    if (Number(n ?? 0) !== 1) throw new Error(`${what} changed since it was read: nothing written, rerun the dry run`);
  };
  await withActor(db, ACTOR, async (trx) => {
    for (const c of fieldChanges) {
      const set: Record<string, unknown> = { value: c.after };
      if (c.acknowledgedAfter) set.acknowledged = JSON.stringify(c.acknowledgedAfter);
      const r = await trx.updateTable('person_field_value').set(set as any).where('id', '=', c.id)
        .where(sql<boolean>`value IS NOT DISTINCT FROM ${c.before}`).executeTakeFirst();
      guard(r.numUpdatedRows, `person_field_value ${c.id}`);
    }
    for (const c of personChanges) {
      const r = await trx.updateTable('person').set({ corps_grade: c.after }).where('id', '=', c.id)
        .where('corps_grade', '=', c.before).executeTakeFirst();
      guard(r.numUpdatedRows, `person ${c.id}`);
    }
    for (const c of membershipChanges) {
      const r = await trx.updateTable('membership').set({ team_labels: c.after }).where('id', '=', c.id)
        .where(sql<boolean>`team_labels = ${c.before}::text[]`).executeTakeFirst();
      guard(r.numUpdatedRows, `membership ${c.id}`);
      if (c.teamIds.length) {
        await trx.insertInto('membership_team').values(c.teamIds.map((t) => ({ membership_id: c.id, team_structure_id: t })))
          .onConflict((oc) => oc.doNothing()).execute();
      }
    }
  });
  console.log(`[consolidate_values] applied (${ACTOR}).`);
}

main().then(closeDatabases).catch(async (e) => { console.error(e); await closeDatabases(); process.exit(1); });
