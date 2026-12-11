// Migration 017 (docs/decisions/0017-presence-deduite-des-sources.md): a departure validated without any date gets an
// « announced departure without a date » task. Fictitious data only.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { planDepartureTasks } = require('../../scripts/migrations/017-departure-without-date.cjs');
const schema = require('../../scripts/lib/tasks_schema.cjs');

const rec = (id: number, fields: Record<string, unknown>) => ({ id, fields: { Nom: `Nom${id}`, Prenom: 'P', LABO: 'LAB-A', ...fields } });
const departed = { validated: true, validated_status: 'DEPART', validation_date: '2026-09-15', validation_source: 'Site LAB-A' };
const ctx = { ldap: { 'a-a': { etat: 'N' }, 'b-b': { etat: 'D' }, 'c-c': { etat: 'N' }, 'd-d': { etat: 'N' } }, etablissements: {} };

describe('migration 017 — departures validated without a date', () => {
  it('one task per validated departure the sources show present, none when a date or the LDAP says leaving', () => {
    const tasks = planDepartureTasks([
      rec(1, { ...departed, uid_dyna: 'a-a' }),                                         // present again ⇒ task
      rec(2, { ...departed, uid_dyna: 'b-b' }),                                         // LDAP closing ⇒ leaving
      rec(3, { ...departed, uid_dyna: 'c-c', affiliation_end_date: '2025-06' }),       // membership end past ⇒ left
      rec(4, { validated: true, validated_status: 'PRESENT', uid_dyna: 'd-d' }),       // not a departure
      rec(5, { ...departed, uid_dyna: '' }),                                            // no uid ⇒ g<row> key
      rec(6, { ...departed, uid_dyna: 'a-a', LABO: 'LAB-B' }),                         // same person, other row: once
    ], ctx);
    expect(tasks.map((t: { cle: string }) => t.cle)).toEqual(['annuaire_depart_sans_date:a-a', 'annuaire_depart_sans_date:g5']);
    expect(tasks[0].body).toMatchObject({ type: 'annuaire_depart_sans_date', chercheurRowId: 1, uid_dyna: 'a-a', nom: 'NOM1 P', labo: 'LAB-A' });
    expect(tasks[0].body.description).toContain('2026-09-15 (Site LAB-A)');
  });

  it('skips a record that already has the task, and the task type is known to the schema', () => {
    expect(planDepartureTasks([rec(1, { ...departed, uid_dyna: 'a-a' })], ctx, new Set(['annuaire_depart_sans_date:a-a']))).toEqual([]);
    const [task] = planDepartureTasks([rec(1, { ...departed, uid_dyna: 'a-a' })], ctx);
    expect(schema.normalizeCreate(task.body, { author: 'druid:migration', origine: 'migration:017-departure-without-date' }))
      .toMatchObject({ type: 'annuaire_depart_sans_date', titre: 'Départ annoncé sans date : saisir la fin d’appartenance ou confirmer — NOM1 P' });
  });
});
