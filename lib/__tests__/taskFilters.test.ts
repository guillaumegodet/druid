import { describe, it, expect } from 'vitest';
import {
  DEFAULT_TASK_FILTERS, activeMoreFilters, otherOpenTasksOf, taskClue, taskHeadline, familyCounts, filterTasks, inStatusView, statusViewCounts, typeCounts, withoutMoreFilter,
  type TaskListFilters,
} from '../taskFilters';
import type { Task, TaskStatus } from '../tasks';

let nextId = 1;
const task = (type: string, statut: TaskStatus, extra: Partial<Task> = {}): Task => ({
  id: nextId++, cle: '', type, base: 'Annuaire', canal: 'interne', titre: type, description: '', chercheur: 0, uid_dyna: '',
  nom: 'Martin P.', labo: 'IMN', lien: '', statut, assignee: '', priorite: 'normale', origine: 'regle:x', cree_par: 'druid',
  cree_le: `2026-12-${String(nextId).padStart(2, '0')}`, pris_par: '', pris_le: '', attente_motif: '', fait_par: '', fait_le: '',
  resolution: '', verifie_le: '', ...extra,
});
const f = (over: Partial<TaskListFilters> = {}): TaskListFilters => ({ ...DEFAULT_TASK_FILTERS, ...over });

const tasks: Task[] = [
  task('parcours_depart_confirme', 'a_faire'),
  task('parcours_depart_declare', 'en_cours'),
  task('rh_depart', 'en_attente', { labo: 'LS2N' }),
  task('annuaire_arrivee_a_completer', 'a_faire', { labo: 'LS2N', base: 'Annuaire' }),
  task('orcid_deux_ids', 'a_faire', { base: 'ORCID', canal: 'email_chercheur', assignee: 'me' }),
  task('parcours_depart_confirme', 'fait'),
  task('annuaire_doublon', 'resolue_auto', { labo: '' }),
];

describe('inStatusView', () => {
  it('counts « in progress » as « to do », and the closed statuses together', () => {
    expect(inStatusView('todo', 'en_cours')).toBe(true);
    expect(inStatusView('todo', 'en_attente')).toBe(false);
    expect(inStatusView('waiting', 'en_attente')).toBe(true);
    expect(['fait', 'abandonnee', 'resolue_auto'].every((s) => inStatusView('closed', s as TaskStatus))).toBe(true);
    expect(inStatusView('open', 'en_attente') && inStatusView('open', 'a_faire') && !inStatusView('open', 'fait')).toBe(true);
    expect(inStatusView('all', 'abandonnee')).toBe(true);
  });
});

describe('counts', () => {
  it('statusViewCounts: per segmented view, within the lab and family chosen', () => {
    expect(statusViewCounts(tasks, f())).toEqual({ todo: 4, waiting: 1, closed: 2 });
    expect(statusViewCounts(tasks, f({ lab: 'LS2N' }))).toEqual({ todo: 1, waiting: 1, closed: 0 });
    expect(statusViewCounts(tasks, f({ family: 'departures' }))).toEqual({ todo: 2, waiting: 1, closed: 1 });
  });
  it('familyCounts: in the status view, most tasks first; the family chosen stays at 0', () => {
    expect(familyCounts(tasks, f())).toEqual([['departures', 2], ['new_arrivals', 1], ['contact', 1]]);
    expect(familyCounts(tasks, f({ status: 'closed' }))).toEqual([['departures', 1], ['central', 1]]);
    expect(familyCounts(tasks, f({ lab: 'IMN', family: 'new_arrivals' }))).toEqual([['departures', 2], ['contact', 1], ['new_arrivals', 0]]);
  });
  it('typeCounts: only once a family is chosen', () => {
    expect(typeCounts(tasks, f())).toEqual([]);
    expect(typeCounts(tasks, f({ family: 'departures', status: 'open' }))).toEqual([
      ['parcours_depart_confirme', 1], ['parcours_depart_declare', 1], ['rh_depart', 1],
    ]);
  });
});

describe('filterTasks', () => {
  it('to do by default; open tasks first, the oldest first; then the most recently closed', () => {
    expect(filterTasks(tasks, f(), 'me').map((x) => x.type)).toEqual([
      'parcours_depart_confirme', 'parcours_depart_declare', 'annuaire_arrivee_a_completer', 'orcid_deux_ids',
    ]);
    const all = filterTasks(tasks, f({ status: 'all' }), 'me');
    expect(all.slice(-2).map((x) => x.statut)).toEqual(['resolue_auto', 'fait']);
    const closedLate = task('rh_depart', 'abandonnee', { cree_le: '2026-01-01', fait_le: '2026-12-31' });
    expect(filterTasks([...tasks, closedLate], f({ status: 'closed' }), 'me')[0]).toBe(closedLate);
  });
  it('lab, family, base, channel, type, mine and search', () => {
    expect(filterTasks(tasks, f({ lab: '-', status: 'all' }), 'me').map((x) => x.type)).toEqual(['annuaire_doublon']);
    expect(filterTasks(tasks, f({ family: 'departures', type: 'rh_depart', status: 'open' }), 'me')).toHaveLength(1);
    expect(filterTasks(tasks, f({ base: 'ORCID', canal: 'email_chercheur' }), 'me')).toHaveLength(1);
    expect(filterTasks(tasks, f({ mine: true }), 'me').map((x) => x.type)).toEqual(['orcid_deux_ids']);
    expect(filterTasks(tasks, f({ query: 'ls2n' }), 'me').map((x) => x.type)).toEqual(['annuaire_arrivee_a_completer']);
  });
});

describe('« More filters »', () => {
  it('lists the criteria set, and removes one', () => {
    expect(activeMoreFilters(f())).toEqual([]);
    expect(activeMoreFilters(f({ status: 'waiting', lab: 'IMN', family: 'contact', query: 'x' }))).toEqual([]);
    const set = f({ status: 'open', base: 'HAL', canal: 'lot_abes', type: 'rh_depart', mine: true });
    expect(activeMoreFilters(set)).toEqual(['status', 'base', 'canal', 'type', 'mine']);
    expect(withoutMoreFilter(set, 'status').status).toBe('todo');
    expect(withoutMoreFilter(set, 'mine').mine).toBe(false);
    expect(withoutMoreFilter(set, 'base')).toEqual({ ...set, base: '' });
  });
});

describe('list rows', () => {
  it('taskHeadline: drops the name the rules append, keeps any other title', () => {
    expect(taskHeadline({ titre: 'Deux ORCID : demander la fusion — MARTIN Paul', nom: 'MARTIN Paul' })).toBe('Deux ORCID : demander la fusion');
    expect(taskHeadline({ titre: 'Deux ORCID — Martin paul', nom: 'MARTIN Paul' })).toBe('Deux ORCID');
    expect(taskHeadline({ titre: 'Double rattachement à vérifier : IICiMed / SPHERE', nom: 'DUPONT Léa' })).toBe('Double rattachement à vérifier : IICiMed / SPHERE');
    expect(taskHeadline({ titre: 'modifier l’orcid', nom: '' })).toBe('modifier l’orcid');
  });
  it('taskClue: the first non-empty line of the description', () => {
    expect(taskClue({ description: '\n  Thèse soutenue le 12/11/2025.\nÀ faire : …' })).toBe('Thèse soutenue le 12/11/2025.');
    expect(taskClue({ description: '' })).toBe('');
  });
  it('otherOpenTasksOf: open tasks of the same record (uid, else directory row), the task itself left out', () => {
    const a = task('orcid_deux_ids', 'a_faire', { uid_dyna: 'martin-p' });
    const b = task('parcours_depart_observe', 'a_faire', { uid_dyna: 'MARTIN-P' });
    const c = task('rh_depart', 'fait', { uid_dyna: 'martin-p' });
    const d = task('annuaire_arrivee_a_completer', 'a_faire', { chercheur: 12 });
    const e = task('annuaire_doublon', 'a_faire', { chercheur: 12 });
    const lone = task('autre', 'a_faire');
    const others = otherOpenTasksOf([a, b, c, d, e, lone]);
    expect([others.get(a.id), others.get(b.id), others.get(c.id), others.get(d.id), others.has(lone.id)]).toEqual([1, 1, 2, 1, false]);
  });
});
