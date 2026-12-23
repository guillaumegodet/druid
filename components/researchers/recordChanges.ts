/**
 * @file recordChanges.ts
 * @description What a save of the researcher form would change: each field whose value differs between the record
 * as loaded and the form, with both values as text, in the interface language. The assistant shows it on the card
 * of « save_record » before the approval (in the browser only, never sent to the model), and the form uses it to
 * know whether something is unsaved.
 */
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type { Affiliation, Researcher } from '../../types';
import { PROFILE_FIELDS, SOCIAL_FIELDS } from './DigitalIdentitySection';

export interface RecordChange { field: string; before: string; after: string }

/** The record and its memberships, as the form edits them (the memberships live in their own state). */
export interface RecordDraft { researcher: Researcher; affiliations: Affiliation[] }

const text = (value: unknown): string => {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? '✓' : '—';
  return String(value);
};

/** Label and reader of each saved field of the form (photo, civil status, employment, identifiers, links). */
function fields(): [string, (r: Researcher) => unknown][] {
  return [
    [t({ message: 'Title', context: 'honorific' }), (r) => r.civility],
    [t`Last name`, (r) => r.lastName],
    [t`First name`, (r) => r.firstName],
    [t`Nationality`, (r) => r.nationality],
    [t`Date of birth`, (r) => r.birthDate],
    [t`UID (Dyna)`, (r) => r.uid],
    [t`Photo URL`, (r) => r.photoUrl],
    [t`Employing institution`, (r) => r.employment?.employer],
    [t`Grade / Rank`, (r) => r.employment?.grade],
    [t`Employment type`, (r) => r.employment?.contractType],
    [t`Employment start`, (r) => r.employment?.startDate],
    [t`Employment end`, (r) => r.employment?.endDate],
    [t`FTE (working time)`, (r) => r.employment?.fte],
    [t`Research FTE`, (r) => r.employment?.researchFte],
    [t`No research duty`, (r) => r.employment?.noResearchDuty],
    [t`Accredited to supervise research (HDR)`, (r) => r.nuFields?.hdr],
    [t`HDR year`, (r) => r.nuFields?.hdrYear],
    ['ORCID', (r) => r.identifiers?.orcid],
    ['IdRef', (r) => r.identifiers?.idref],
    ['IdHAL', (r) => r.identifiers?.halId],
    ['IdHAL_i', (r) => r.identifiers?.halIdNum],
    [t`Other IdHAL_i (not harvested)`, (r) => r.identifiers?.halIdNumSecondary],
    ['Scopus', (r) => r.identifiers?.scopusId],
    ['OpenAlex', (r) => r.identifiers?.openalexIds],
    ...SOCIAL_FIELDS.map((f): [string, (r: Researcher) => unknown] => [i18n._(f.label), (r) => r.socials?.[f.key]]),
    ...PROFILE_FIELDS.map((f): [string, (r: Researcher) => unknown] => [i18n._(f.label), (r) => r.profiles?.[f.key]]),
  ];
}

/** One membership as a line: lab (teams) · type · dates, ★ for the primary one. */
const membershipLine = (a: Affiliation) => [
  `${a.structureName || '?'}${a.team ? ` (${a.team.split('|').join(', ')})` : ''}`,
  a.membershipType || '',
  `${a.startDate || '…'} – ${a.endDate || '…'}`,
].filter(Boolean).join(' · ') + (a.isPrimary ? ' ★' : '');

/** Fields that differ between the record as loaded and the form; memberships compared line by line, by lab. */
export function recordChanges(before: RecordDraft, after: RecordDraft): RecordChange[] {
  const changes: RecordChange[] = [];
  for (const [field, read] of fields()) {
    const [b, a] = [text(read(before.researcher)), text(read(after.researcher))];
    if (b !== a) changes.push({ field, before: b, after: a });
  }
  const lines = (list: Affiliation[]) => list.map(membershipLine);
  const [b, a] = [lines(before.affiliations), lines(after.affiliations)];
  const removed = b.filter((line) => !a.includes(line));
  const added = a.filter((line) => !b.includes(line));
  for (let i = 0; i < Math.max(removed.length, added.length); i++) {
    changes.push({ field: t`Membership`, before: removed[i] ?? '—', after: added[i] ?? '—' });
  }
  return changes;
}
