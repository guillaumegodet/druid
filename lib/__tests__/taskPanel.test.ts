import { describe, it, expect } from 'vitest';
import { primaryActionOf, secondaryStatusesOf, stepTask, taskAfterClose, type PrimaryActionContext } from '../taskPanel';
import type { TaskStatus } from '../tasks';

const ctx = (over: Partial<PrimaryActionContext> = {}): PrimaryActionContext => ({
  canWrite: true, qualifyRows: 0, mergePairs: 0, uidSwitch: false, email: false, ...over,
});
const open = (type: string, statut: TaskStatus = 'a_faire', renvoye_le = '') => ({ type, statut, renvoye_le });

describe('primaryActionOf', () => {
  it('asks for the value that closes a follow-up task (departure, doctor, still here, arrival)', () => {
    for (const type of ['parcours_depart_confirme', 'annuaire_arrivee_a_completer']) {
      expect(primaryActionOf(open(type), ctx())).toBe('follow_up');
    }
    expect(primaryActionOf(open('parcours_depart_confirme', 'en_attente'), ctx())).toBe('follow_up');
  });
  it('falls back to « mark as done » on a read-only instance or once the lab sent the task back', () => {
    expect(primaryActionOf(open('parcours_depart_confirme'), ctx({ canWrite: false }))).toBe('mark_done');
    expect(primaryActionOf(open('parcours_depart_confirme', 'a_faire', '2026-12-10'), ctx())).toBe('mark_done');
  });
  it('qualification, merge, uid switch and email, in this order', () => {
    expect(primaryActionOf(open('annuaire_appartenance_a_qualifier'), ctx({ qualifyRows: 2, mergePairs: 1 }))).toBe('qualify');
    expect(primaryActionOf(open('annuaire_appartenance_a_qualifier'), ctx({ qualifyRows: 1 }))).toBe('mark_done');
    expect(primaryActionOf(open('annuaire_identifiant_partage'), ctx({ mergePairs: 1 }))).toBe('merge');
    expect(primaryActionOf(open('annuaire_uid_ldap'), ctx({ uidSwitch: true }))).toBe('uid_switch');
    expect(primaryActionOf(open('orcid_deux_ids'), ctx({ email: true }))).toBe('email');
    expect(primaryActionOf(open('idref_ajouter_orcid'), ctx())).toBe('mark_done');
  });
  it('nothing for a closed task', () => {
    for (const statut of ['fait', 'abandonnee', 'resolue_auto'] as TaskStatus[]) {
      expect(primaryActionOf(open('parcours_depart_confirme', statut), ctx())).toBe('none');
    }
  });
});

describe('secondaryStatusesOf', () => {
  it('never offers « in progress », nor « back to to do » from it', () => {
    expect(secondaryStatusesOf(open('idref_ajouter_orcid'), 'mark_done', false)).toEqual(['en_attente', 'abandonnee']);
    expect(secondaryStatusesOf(open('idref_ajouter_orcid', 'en_cours'), 'mark_done', false)).toEqual(['en_attente', 'abandonnee']);
    expect(secondaryStatusesOf(open('idref_ajouter_orcid', 'en_attente'), 'mark_done', false)).toEqual(['a_faire', 'abandonnee']);
  });
  it('keeps « done » as a link when the main action is another one', () => {
    expect(secondaryStatusesOf(open('parcours_depart_confirme'), 'follow_up', false)).toEqual(['en_attente', 'fait', 'abandonnee']);
  });
  it('a correspondent closes a follow-up task only through its value', () => {
    expect(secondaryStatusesOf(open('parcours_depart_confirme'), 'follow_up', true)).toEqual(['en_attente']);
    expect(secondaryStatusesOf(open('orcid_deux_ids'), 'email', true)).toEqual(['en_attente', 'fait', 'abandonnee']);
  });
  it('« reopen » for a closed task', () => {
    expect(secondaryStatusesOf(open('idref_ajouter_orcid', 'fait'), 'none', false)).toEqual(['a_faire']);
  });
});

describe('moving between tasks', () => {
  const rows = [{ id: 4 }, { id: 9 }, { id: 2 }];
  it('stepTask: next and previous, the first or the last one when none is open', () => {
    expect(stepTask(rows, 9, 1)).toBe(2);
    expect(stepTask(rows, 9, -1)).toBe(4);
    expect(stepTask(rows, 2, 1)).toBeNull();
    expect(stepTask(rows, 4, -1)).toBeNull();
    expect(stepTask(rows, null, 1)).toBe(4);
    expect(stepTask(rows, 77, -1)).toBe(2);
    expect(stepTask([], null, 1)).toBeNull();
  });
  it('taskAfterClose: the next one, the previous one at the end, none when the list empties', () => {
    expect(taskAfterClose(rows, 4)).toBe(9);
    expect(taskAfterClose(rows, 2)).toBe(9);
    expect(taskAfterClose([{ id: 5 }], 5)).toBeNull();
    expect(taskAfterClose(rows, 77)).toBeNull();
  });
});
