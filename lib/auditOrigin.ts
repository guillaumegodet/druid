// Origin of a write, recorded in the PostgreSQL audit log (audit_log.origin). The browser names it in a request header;
// the server keeps only the known values (anything else = no origin) and sets `druid.origin` for the transaction.
// No import: shared by the browser, the Express server and the Cloudflare Functions.

/** Request header naming the origin of a write. */
export const ORIGIN_HEADER = 'X-Druid-Origin';

/** Known origins: `assistant` = the page assistant, after the person's approval. */
export type AuditOrigin = 'assistant';

/** Origin of a request from its header value; anything unknown (or absent) is no origin. */
export const originOfHeader = (value: unknown): AuditOrigin | undefined =>
  (typeof value === 'string' && value.trim().toLowerCase() === 'assistant' ? 'assistant' : undefined);

/** Headers of a browser request made with `origin` (none without). */
export const originHeaders = (origin?: AuditOrigin): Record<string, string> => (origin ? { [ORIGIN_HEADER]: origin } : {});
