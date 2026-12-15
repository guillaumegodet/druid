// Cloudflare Pages Function — `/api/tasks/*` of a read-only instance whose anonymous visitor follows labs
// (`features.followUp`, functions/_lib/followUp.js): the reads of the routes of server.cjs, for that visitor.
//   GET /api/tasks              → { tasks }: the tasks of its audiences in the labs it follows (taskAccessOf), all statuses
//   GET /api/tasks/:id/events   → { events }: the thread of one of them (404 for any other task)
// Every write is refused (read-only instance), as the domain API refuses them; the detection, the assignees and the
// central team's routes do not exist here.
import workServices from '../../../scripts/lib/work_services.cjs';
import { taskAccessOf } from '../../../scripts/lib/follow_up.mjs';
import { normalizeAcronym } from '../../../lib/normalize.ts';
import { createPgWorkPorts } from '../../../lib/work/pg/workPorts.ts';
import { followUpEnabled, visitorFollowsOf } from '../../_lib/followUp.js';
import { instanceOf } from '../../_lib/instance.js';
import { json } from '../../_lib/saas.js';
import { withStorage } from '../../_lib/storage.js';

/** Same text as the refusal of the domain API (functions/api/v1/[[path]].js), known to lib/apiErrors.ts. */
const READ_ONLY_ERROR = 'Read-only instance: writes are disabled';

export async function onRequest(context) {
  const instance = instanceOf(context);
  if (!followUpEnabled(instance)) return json(404, { error: 'Unknown API route' });
  const method = context.request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return json(403, { error: READ_ONLY_ERROR });
  const path = [].concat(context.params.path ?? []).map(String);
  const eventsOf = path.length === 2 && path[1] === 'events' && /^\d+$/.test(path[0]) ? Number(path[0]) : null;
  if (path.length && eventsOf === null) return json(404, { error: 'Unknown API route' });

  try {
    return await withStorage(context, async ({ store, missing }) => {
      if (missing) return json(500, { error: missing });
      const follows = await visitorFollowsOf(store.db, instance);
      const can = taskAccessOf({ follows }, normalizeAcronym);
      if (!can) return json(403, { error: 'Forbidden' });
      const tasks = workServices.createTasksService(createPgWorkPorts({ db: store.db }).tasks);
      if (eventsOf === null) return json(200, { tasks: (await tasks.list()).filter(can) }, { 'Cache-Control': 'private, no-store' });
      const task = (await tasks.list()).find((t) => t.id === eventsOf);
      if (!task || !can(task)) return json(404, { error: 'Task not found' });
      return json(200, { events: await tasks.events(eventsOf) }, { 'Cache-Control': 'private, no-store' });
    });
  } catch (err) {
    console.error('[tasks] error:', err);
    return json(workServices.workErrorStatus(err), { error: err instanceof Error ? err.message : String(err) });
  }
}
