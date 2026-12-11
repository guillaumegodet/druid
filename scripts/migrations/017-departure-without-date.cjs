#!/usr/bin/env node
/**
 * Migration 017 — presence from the sources alone (docs/decisions/0017-presence-deduite-des-sources.md).
 *
 * A departure validated without any date (former validated status DEPART, no membership or employment end that
 * makes the person leaving or left) reads « present » once the validation no longer counts. For each such record,
 * an « announced departure without a date » task asks for the membership end (« Declare a departure » on the record),
 * or for a confirmation of the membership when the person stays.
 *
 * Run AFTER the deployment of the release that carries decision 0017, BEFORE the presence_* columns are dropped
 * (they still hold the former validation). Idempotent: a record that already has this task is skipped.
 * DRY-RUN by default, `--apply` writes the tasks and their creation events.
 *
 * Usage (from the directory of the job caches, which holds ldap_status_cache.json):
 *   node scripts/migrations/017-departure-without-date.cjs [--ldap=ldap_status_cache.json] [--apply]
 */
'use strict';

const fs = require('fs');
const common = require('../lib/align_common.cjs');
const schema = require('../lib/tasks_schema.cjs');
const { presenceOf } = require('../sync_tasks.cjs');

const APPLY = common.hasFlag('apply');
const LDAP_PATH = common.getArg('ldap', 'ldap_status_cache.json');
const ORIGINE = 'migration:017-departure-without-date';
const TASK_TYPE = 'annuaire_depart_sans_date';
const AUTHOR = 'druid:migration';

const isValidated = (v) => v === true || v === 1 || v === 'true' || v === 'OUI' || v === 'oui' || v === 'yes';
const day = (v) => (typeof v === 'number' && v ? new Date(v * 1000).toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const nameOf = (f) => `${String(f.Nom || '').toUpperCase()} ${f.Prenom || ''}`.trim();
const keyOf = (r) => `${TASK_TYPE}:${String(r.fields.uid_dyna || '').trim() || `g${r.id}`}`;

/**
 * Pure: `records` = Annuaire rows (fields of the « tables » view), `ctx` = { ldap, etablissements } as
 * scripts/sync_tasks.cjs presenceOf reads them, `taskKeys` = keys of the tasks already there (any status).
 * Returns the tasks to create, one per record whose validated departure the sources no longer show.
 */
function planDepartureTasks(records, ctx, taskKeys = new Set()) {
  const tasks = [];
  const seen = new Set();
  for (const r of records) {
    const f = r.fields;
    if (!isValidated(f.validated) || String(f.validated_status || '').trim().toUpperCase() !== 'DEPART') continue;
    if (presenceOf(f, ctx).presence !== 'PRESENT') continue;
    const cle = keyOf(r);
    if (taskKeys.has(cle) || seen.has(cle)) continue;
    seen.add(cle);
    tasks.push({
      cle,
      body: {
        type: TASK_TYPE, chercheurRowId: r.id, uid_dyna: f.uid_dyna || '', nom: nameOf(f), labo: f.LABO || '',
        description: `Départ validé le ${day(f.validation_date) || '(date inconnue)'} (${f.validation_source || 'source inconnue'}) sans aucune date. `
          + 'Depuis la décision 0017, la présence se déduit des dates seules : la fiche est de nouveau comptée présente. '
          + 'Saisir la fin d’appartenance (« Déclarer un départ » sur la fiche) ou, si la personne reste, confirmer son appartenance.',
      },
    });
  }
  return tasks;
}

async function main() {
  const records = (await common.gristRecords('Annuaire')) || [];
  const etablissements = Object.fromEntries(((await common.gristRecords('Etablissements')) || []).map((r) => [r.id, r.fields]));
  let ldap = {};
  try { ldap = JSON.parse(fs.readFileSync(LDAP_PATH, 'utf8')); } catch { console.warn(`[017] LDAP cache unreadable (${LDAP_PATH}): accounts not read`); }
  const existing = (await common.gristRecords(schema.TASKS_TABLE)) || [];
  const tasks = planDepartureTasks(records, { ldap, etablissements }, new Set(existing.map((t) => t.fields.cle).filter(Boolean)));
  console.log(`[017] ${APPLY ? 'APPLY' : 'DRY-RUN'} · « departure without a date » tasks: ${tasks.length}`);
  for (const t of tasks) console.log(`+ ${t.cle} · ${t.body.nom} · ${t.body.labo}`);
  if (!APPLY || !tasks.length) return;

  const nowIso = new Date().toISOString();
  const rows = tasks.map((t) => ({ fields: { ...schema.normalizeCreate(t.body, { author: AUTHOR, nowIso, origine: ORIGINE }), cle: t.cle } }));
  const client = common.grist();
  const ids = [];
  for (let i = 0; i < rows.length; i += 100) ids.push(...await client.addRecords(schema.TASKS_TABLE, rows.slice(i, i + 100)));
  await common.gristCreateRecords(schema.EVENTS_TABLE, ids.map((id) => ({ tache: id, date: nowIso, auteur: AUTHOR, action: 'creation', detail: 'Migration 017 : départ validé sans date' })));
  console.log(`[017] written: ${ids.length} tasks`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
module.exports = { planDepartureTasks };
