/**
 * @file wait.ts
 * @description Waiting for the screen after an action of the assistant (lib/pageAgent.ts): a filter or a tab is set
 * through React state, so its effect is only visible at a later render. Shared by the actions of the screens.
 */

/**
 * Resolves true once `ready()` holds (checked every `intervalMs`, the first time after one tick) and the screen had one
 * more tick to render; false after `timeoutMs`.
 */
export function waitUntil(ready: () => boolean, timeoutMs = 2000, intervalMs = 50): Promise<boolean> {
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (ready()) { setTimeout(() => resolve(true), 0); return; }
      if (Date.now() - started > timeoutMs) { resolve(false); return; }
      setTimeout(check, intervalMs);
    };
    setTimeout(check, 0);
  });
}

/**
 * State of a list once it shows the `wanted` filters (compared as JSON), or as it is after `timeoutMs`: the counts and
 * rows an action returns follow the filters it set.
 */
export async function afterFilters<F, S extends { filters: F }>(live: () => S, wanted: F, timeoutMs = 2000): Promise<S> {
  const key = JSON.stringify(wanted);
  await waitUntil(() => JSON.stringify(live().filters) === key, timeoutMs);
  return live();
}
