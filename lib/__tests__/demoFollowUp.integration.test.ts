// « Mon suivi » of the public demo loaded into PostgreSQL (lib/seed/demoFollowUp.ts, loadDemoFollowUp.ts) after the
// directory, the work tables and the extras, then read back as the Cloudflare Functions read it: the portfolio of the
// visitor (lab_follower), the summary (lib/followUpSummary.ts, without the alignment caches here), the quality indicators
// of the domain commands and the tasks the visitor may see (taskAccessOf). Rolled back at the end. Needs DATABASE_URL
// (druid_owner: the load empties the tables); run by the « database » CI job and `npm run test:db`.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql, type Transaction } from 'kysely';
import { createDb, type DB } from '../db/client';
import { createPgStorage } from '../directory/pg/storage';
import { createFollowUpSummary } from '../followUpSummary';
import { createLabFollowerStore } from '../labFollowers';
import { normalizeAcronym } from '../normalize';
import { demoExtras, type DemoNetwork, type DemoResearcherRow } from '../seed/demoExtras';
import { DEMO_VISITOR, demoFollowUp, type DemoFollowUpRow } from '../seed/demoFollowUp';
import { demoDirectoryInput, emptyWorkInput, type DemoData } from '../seed/demoSeed';
import { transformDirectory } from '../seed/directory';
import { transformWork } from '../seed/work';
import { loadDemoExtras } from '../seed/loadDemoExtras';
import { loadDemoFollowUp } from '../seed/loadDemoFollowUp';
import { loadDirectory, loadWork } from '../seed/load';
import { createPgWorkPorts } from '../work/pg/workPorts';
import { taskAccessOf } from '../../scripts/lib/follow_up.mjs';

const { createTasksService } = createRequire(import.meta.url)('../../scripts/lib/work_services.cjs');
const url = process.env.DATABASE_URL;
const db = url ? createDb({ connectionString: url, max: 1 }) : null;
afterAll(async () => { await db?.destroy(); });
vi.setConfig({ testTimeout: 60000 });

class Rollback extends Error {}
const TODAY = '2026-12-15';

describe.skipIf(!url)('« Mon suivi » of the demo on PostgreSQL', () => {
  it('loads the portfolio, the tasks and the gaps of the directory, and serves them as the Functions do', async () => {
    const data = (await import('../../instances/demo/demo-data.mjs')) as DemoData;
    const directory = transformDirectory(demoDirectoryInput(data));
    const work = transformWork(emptyWorkInput(), directory.rows);
    const network = JSON.parse(fs.readFileSync(new URL('../../instances/demo/dashboard-data/network.json', import.meta.url), 'utf8')) as DemoNetwork;
    const extras = demoExtras(data.buildResearchers() as unknown as DemoResearcherRow[], network, TODAY);
    const followUp = demoFollowUp(data.buildResearchers() as unknown as DemoFollowUpRow[], TODAY);
    let seen: Record<string, any> | null = null;
    await expect(db!.transaction().execute(async (trx: Transaction<DB>) => {
      await sql`SELECT pg_advisory_xact_lock(726104)`.execute(trx);
      await loadDirectory(trx, directory.rows, directory.report);
      await loadWork(trx, work.rows);
      await loadDemoExtras(trx, extras);
      const loaded = await loadDemoFollowUp(trx, followUp);
      // A second load (the next deployment) replaces everything.
      await loadDirectory(trx, directory.rows, directory.report);
      await loadWork(trx, work.rows);
      await loadDemoExtras(trx, extras);
      await loadDemoFollowUp(trx, followUp);

      const follows = await createLabFollowerStore(trx as any).ofUser(DEMO_VISITOR);
      const store = createPgStorage({ db: trx as any });
      const summary = await createFollowUpSummary({ db: trx as any, repository: store.repository, now: () => new Date(`${TODAY}T12:00:00Z`) })
        .summary(follows.map(({ structureId, lab, name, roles }) => ({ structureId, lab, name, roles })));
      const quality = await store.commands.followUpQuality(['LIRA', 'BIOS'], { scope: { all: true, labAnchors: [] }, actor: 'test', audit: () => {} });
      const tasks = await createTasksService(createPgWorkPorts({ db: trx as any }).tasks).list();
      const can = taskAccessOf({ follows }, normalizeAcronym)!;
      const nguyen = await trx.selectFrom('person_thesis as t').innerJoin('person as p', 'p.id', 't.person_id')
        .select(['t.status', 't.defended_on']).where('p.uid', '=', 'nguyen-l').execute();
      const ind = (lab: string, key: string) => {
        const i = (quality.find((q: any) => q.lab === lab)!.indicators as any)[key];
        return { total: i.total, filled: i.filled, unknown: i.unknown, proposals: (i.proposals ?? []).map((p: any) => [p.group, p.count]).sort() };
      };
      seen = {
        loaded,
        follows: follows.map((f) => [f.lab, [...f.roles].sort()]).sort(),
        labs: Object.fromEntries(summary.labs.map((l) => [l.lab, { actions: l.actions, memberships: l.memberships, settled: l.settled }])),
        quality: {
          liraType: ind('LIRA', 'membership_type'), liraArrival: ind('LIRA', 'arrival_date'), liraTeam: ind('LIRA', 'team'), liraEmployer: ind('LIRA', 'employer'),
          biosType: ind('BIOS', 'membership_type'), biosArrival: ind('BIOS', 'arrival_date'), biosTeam: ind('BIOS', 'team'),
        },
        tasks: { all: tasks.length, visible: tasks.filter(can).length, linked: tasks.filter((t: any) => t.chercheur > 0).length },
        nguyen: nguyen.map((t) => [t.status, t.defended_on]),
      };
      throw new Rollback();
    })).rejects.toBeInstanceOf(Rollback);

    expect(seen!.loaded).toEqual({
      lab_follower: 4, follow_up_task: followUp.tasks.length, follow_up_task_event: followUp.tasks.reduce((n, t) => n + t.events.length, 0),
      membership_edited: followUp.memberships.length, membership_unknown: 3, alignment_decided: 7,
    });
    expect(seen!.follows).toEqual([['BIOS', ['management']], ['LIRA', ['identifiers', 'management']], ['LMD', ['identifiers']]]);
    expect(seen!.labs).toEqual({
      LIRA: {
        actions: { new_arrivals: 2, departures: 2, undated_departures: 1, new_doctors: 1, records: 2, contact: 3, doubtful: 1 },
        memberships: { current: 22, notConfirmed: 8, toReconfirm: 5, recentNotConfirmed: 2 },
        settled: { tasks: 3, tasksAuto: 1, alignment: 5, confirmations: 9 },
      },
      BIOS: {
        actions: { new_arrivals: 1, departures: 1, still_here: 1, undated_departures: 1, records: 1 },
        memberships: { current: 16, notConfirmed: 7, toReconfirm: 3, recentNotConfirmed: 1 },
        settled: { tasks: 1, tasksAuto: 1, alignment: 0, confirmations: 0 },
      },
      LMD: {
        actions: { contact: 3, doubtful: 1 },
        memberships: undefined,
        settled: { tasks: 1, tasksAuto: 0, alignment: 2, confirmations: 0 },
      },
    });
    expect(seen!.quality).toEqual({
      liraType: { total: 22, filled: 16, unknown: 1, proposals: [['phd_student', 2], ['tenured', 2]] },
      liraArrival: { total: 22, filled: 18, unknown: 0, proposals: [['employment_start', 3]] },
      liraTeam: { total: 22, filled: 19, unknown: 0, proposals: [] },
      liraEmployer: { total: 22, filled: 21, unknown: 0, proposals: [] },
      biosType: { total: 16, filled: 13, unknown: 0, proposals: [['phd_student', 1], ['tenured', 2]] },
      biosArrival: { total: 16, filled: 13, unknown: 0, proposals: [['employment_start', 3]] },
      biosTeam: { total: 16, filled: 10, unknown: 2, proposals: [] },
    });
    // The visitor sees its labs' tasks of its roles; not the BIOS identifiers, the LMD management nor the central team.
    expect(seen!.tasks).toEqual({ all: followUp.tasks.length, visible: followUp.tasks.length - 4, linked: followUp.tasks.length });
    expect(seen!.nguyen).toEqual([['defended', '2026-11-20']]);
  });
});
