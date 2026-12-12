/**
 * « Mon suivi » — the value each task asks for before it is closed (docs/domaines/taches-doublons.md): a departure is
 * confirmed with its date, a new doctor leaves (with a date) or stays (status to change on the record), an ended record
 * still active locally is either gone for good or to correct. Pure helpers of components/researchers/TaskFollowUpActions.tsx;
 * the texts are there.
 */
import type { Researcher } from '../types';
import { familyOfTaskType } from './followUpFamilies';
import { normalizeFuzzyDate } from './dates';
import { normalizeAcronym } from './normalize';

/** What closing a task needs: a departure date, the outcome of a new doctor, or a check of an ended record. */
export type TaskAction = 'departure' | 'doctor' | 'still_here';

/** Action of a task type; null when the generic workflow is enough. */
export const taskActionOf = (type: string): TaskAction | null => {
  const family = familyOfTaskType(type);
  if (family === 'departures' || family === 'undated_departures') return 'departure';
  if (family === 'new_doctors') return 'doctor';
  if (family === 'still_here') return 'still_here';
  return null;
};

/** Canonical fuzzy date of a typed value (AAAA, AAAA-MM, AAAA-MM-JJ, JJ/MM/AAAA…), '' when empty or invalid. */
export const typedDate = (value: string): string => normalizeFuzzyDate(value) || '';

/** Defence date of a « new doctor » task, read from its description (scripts/sync_tasks.cjs doctorant_these:
 * « Thèse soutenue le 12/03/2025 »); '' when absent. */
export const defenceDateOf = (description: string): string => {
  const m = /soutenue le (\d{1,2}\/\d{1,2}\/\d{4})/i.exec(description || '');
  return m ? typedDate(m[1]) : '';
};

/**
 * Membership rows a departure from the task's lab ends: the open ones (no end entered) of that lab; every open one when
 * the task names no lab. Same row ids as the « Report the departures in batch » window.
 */
export const membershipsToEnd = (r: Researcher, lab: string): number[] => {
  const wanted = normalizeAcronym((lab || '').trim());
  return (r.affiliations || [])
    .map((a, i) => ({ a, id: a.gristRowId ?? (i === 0 ? r.gristRowId : undefined) }))
    .filter(({ a, id }) => !!id && !a.endDate && (!wanted || normalizeAcronym((a.structureName || '').trim()) === wanted))
    .map(({ id }) => id as number);
};
