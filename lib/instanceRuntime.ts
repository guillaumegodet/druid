/**
 * @file instanceRuntime.ts
 * @description Instance settings received at runtime (docs/decisions/0013-configuration-par-instance-json.md): the
 * `instance` block of /api/me (functions/api/me.js from instance.json, server.cjs from
 * its environment) instead of values baked into the bundle, so that one build can serve several
 * instances.
 *
 * The browser never calls Grist: it goes through the domain API /api/v1, and the « open in Grist » link and its fields
 * are gone (docs/decisions/0001-postgresql-seul-stockage.md).
 */

export interface InstanceInfo {
  slug: string;
  label: string;
  /** Storage of the directory: PostgreSQL only since the Grist storage was removed
   * (docs/decisions/0001-postgresql-seul-stockage.md). */
  storage?: 'postgres';
}

let runtime: Partial<InstanceInfo> | null = null;

/** Stores the `instance` block of /api/me. */
export const setInstanceInfo = (info: Partial<InstanceInfo> | null | undefined): void => {
  runtime = info && typeof info === 'object' ? info : null;
};

/** Name of the instance (« Nantes Université »), '' when the server does not send it. */
export const instanceLabel = (): string => (runtime && 'label' in runtime ? runtime.label : '') || '';
