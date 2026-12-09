// PostgreSQL errors after which a transaction can run again, without importing Kysely (lib/directory/api.ts, also bundled
// for the Cloudflare Functions, answers them with their own message).

/**
 * Deadlock (40P01) and serialization failure (40001): PostgreSQL aborted the whole transaction, so the failed attempt
 * wrote nothing and running it again is safe.
 */
export const isRetryableTransactionError = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return code === '40P01' || code === '40001';
};
