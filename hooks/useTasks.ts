import { useCallback, useEffect, useMemo, useState } from 'react';
import { TasksApi, countOpenTasks, isHandedOver, type Task, type TaskCreateInput, type TaskPatchInput, type TaskStatus } from '../lib/tasks';
import { apiErrorText } from '../lib/apiErrors';
import type { AuditOrigin } from '../lib/auditOrigin';

/**
 * State of the « À traiter › Tâches » tab (docs/domaines/taches-doublons.md): the task
 * list lives in App (the « À traiter (n) » pill of the Personnel header counts the open ones),
 * every mutation goes through /api/tasks and replaces the row in place from the server answer.
 * `enabled` = false (not an admin) → nothing is fetched (the routes answer 403 anyway). `keepHandedOver`: the
 * central team keeps the tasks a correspondent sent back to it; a correspondent's list drops them, as the server does.
 */
export function useTasks(enabled: boolean, keepHandedOver = true) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try { setTasks(await TasksApi.list()); }
    catch (e) { setError(apiErrorText(e)); }
    finally { setLoading(false); }
  }, [enabled]);

  useEffect(() => { reload(); }, [reload]);

  const replace = (task: Task) => setTasks((prev) => (prev ? prev.map((x) => (x.id === task.id ? task : x)) : [task]));

  const create = useCallback(async (input: TaskCreateInput, origin?: AuditOrigin): Promise<Task> => {
    const task = await TasksApi.create(input, origin);
    setTasks((prev) => [task, ...(prev ?? [])]);
    return task;
  }, []);
  /** `origin`: the page assistant made the change (audit log). */
  const transition = useCallback(async (id: number, statut: TaskStatus, extra?: { motif?: string; resolution?: string }, origin?: AuditOrigin) => {
    replace(await TasksApi.transition(id, statut, extra, origin));
  }, []);
  const patch = useCallback(async (id: number, p: TaskPatchInput, origin?: AuditOrigin) => { replace(await TasksApi.patch(id, p, origin)); }, []);
  const handOver = useCallback(async (id: number, body: { note?: string; back?: boolean }, origin?: AuditOrigin) => {
    const task = await TasksApi.handOver(id, body, origin);
    if (isHandedOver(task) && !keepHandedOver) setTasks((prev) => (prev ? prev.filter((x) => x.id !== id) : prev));
    else replace(task);
  }, [keepHandedOver]);

  const openCount = useMemo(() => (tasks ? countOpenTasks(tasks) : 0), [tasks]);

  return { tasks, loading, error, reload, create, transition, patch, handOver, openCount };
}

export type TasksState = ReturnType<typeof useTasks>;
