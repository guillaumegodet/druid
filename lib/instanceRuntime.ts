/**
 * @file instanceRuntime.ts
 * @description Instance settings received at runtime (docs/plan-architecture-multi-instances.md,
 * lot 6 a): the `instance` block of /api/me (functions/api/me.js from instance.json, server.cjs from
 * its environment) instead of values baked into the bundle, so that one build can serve several
 * instances.
 *
 * The browser never calls Grist (domain API /api/v1 since druid-internal docs/plan-migration-postgresql.md, lot 2); the
 * « open in Grist » link and its fields went in lot 4 of druid-internal docs/plan-retrait-grist.md.
 */

export interface InstanceInfo {
  slug: string;
  label: string;
  /** Storage of the directory: PostgreSQL only since the Grist storage was removed (druid-internal
   * docs/plan-retrait-grist.md, lot 2). */
  storage?: 'postgres';
}

let runtime: Partial<InstanceInfo> | null = null;

/** Stores the `instance` block of /api/me. */
export const setInstanceInfo = (info: Partial<InstanceInfo> | null | undefined): void => {
  runtime = info && typeof info === 'object' ? info : null;
};

/** Name of the instance (« Nantes Université »), '' when the server does not send it. */
export const instanceLabel = (): string => (runtime && 'label' in runtime ? runtime.label : '') || '';
