// Short fingerprint of a JSON value, for the scenario snapshots of the PostgreSQL integration tests: the state read back
// after each step is too large to snapshot whole, its fingerprint tells which step changed it (the full state is
// snapshotted once, at the end). The scenarios were first checked against the Grist implementation (removed in lot 2 of
// docs/decisions/0001-postgresql-seul-stockage.md): the snapshots hold the results both storages gave.
import { createHash } from 'node:crypto';

export const digest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value) ?? 'undefined').digest('hex').slice(0, 16);
