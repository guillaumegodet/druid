/**
 * « Mon suivi » (follow-up of the labs) — the families of the actions and who handles them, without any text: read by
 * the browser (lib/followUp.ts adds the Lingui texts) and by the server (summary of the follow-up, lib/followUpSummary.ts),
 * whose bundle cannot hold Lingui macros.
 *
 * The task families and audiences are defined once in scripts/lib/follow_up.mjs, also read by the CommonJS scripts;
 * this module adds the families that do not come from tasks: LDAP arrivals and the two alignment families.
 */
import type { TaskType } from './tasks';
import type { PersonAlignCell, PersonAlignRow } from './directory/alignments';
import { TASK_FAMILIES as FAMILIES, familyOfTaskType as familyOf, audienceOfTaskType as audienceOf } from '../scripts/lib/follow_up.mjs';

export type FollowUpAudience = 'management' | 'identifiers' | 'central';
/** Families counted from the open tasks (ids of scripts/lib/follow_up.mjs TASK_FAMILIES). */
export type TaskFamily = 'new_arrivals' | 'departures' | 'undated_departures' | 'still_here' | 'new_doctors' | 'records' | 'contact' | 'doubtful' | 'central';
/** Families counted from the alignment diff and the LDAP moves. */
export type AlignFamily = 'proposed' | 'review';
export type FollowUpFamily = Exclude<TaskFamily, 'central'> | AlignFamily | 'arrivals';

/** Task type → family and audience: one definition, in scripts/lib/follow_up.mjs (read by the server too). */
export const TASK_FAMILIES = FAMILIES as unknown as Readonly<Record<TaskFamily, { audience: FollowUpAudience; types: readonly TaskType[] }>>;
/** Family of a task type; an unknown type stays with the central team. */
export const familyOfTaskType = (type: string): TaskFamily => familyOf(type) as TaskFamily;
export const audienceOfTaskType = (type: string): FollowUpAudience => audienceOf(type);

// --- Alignment families -------------------------------------------------------------------------------------------
// From the unified alignment diff (lib/directory/alignments.ts):
// `proposed` = a strong candidate (one click); `review` = several candidates of which one at least has a clue (local
// affiliation, shared identifier), a conflict, a name mismatch, an IdRef record to arbitrate or replaced. Ambiguous
// cells whose candidates have no clue (namesakes) are left out of the cards: a correspondent cannot settle them
// without asking the person.

const SCORE_RANK: Record<string, number> = { fort: 3, moyen: 2, faible: 1 };
const hasClue = (cell: PersonAlignCell): boolean =>
  (cell.ambiguous?.candidates || []).some((c) => (SCORE_RANK[(c as { score?: string }).score || ''] || 0) >= 2);

/** Families of one cell (person × source): a strong candidate can come with a conflict, hence a set. */
export const alignCellFamilies = (cell: PersonAlignCell | undefined): AlignFamily[] => {
  if (!cell) return [];
  const out = new Set<AlignFamily>();
  if (cell.status === 'strong') out.add('proposed');
  if (cell.status === 'ambiguous' && hasClue(cell)) out.add('review');
  if (['conflict', 'arbitrate', 'redirect'].includes(cell.status) || cell.conflicts?.length) out.add('review');
  return [...out];
};

/** Families of a person: none for the staff without research duty (they are not followed by the correspondents). */
export const alignRowFamilies = (row: PersonAlignRow): AlignFamily[] => {
  if (row.group === 'hors_recherche') return [];
  return [...new Set(Object.values(row.sources).flatMap((cell) => alignCellFamilies(cell)))];
};
