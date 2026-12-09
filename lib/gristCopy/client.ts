// Grist REST client of the nightly copy of the directory into the Grist document of the managers (ofelia job
// druid-pg-to-grist, scripts/copy_pg_to_grist.ts) — the last use of Grist
// (docs/decisions/0001-postgresql-seul-stockage.md). Reduced to what the copy uses (lot 6): read the rows and the
// columns of a table, apply user actions.
import type { GristRecord } from '../directory/gristMapping';
import type { GristColumn } from './plan';

interface GristCopyClientOptions {
  apiBase: string;
  docId: string;
  apiKey: string;
  userAgent?: string;
  fetch?: typeof fetch;
}

export interface GristCopyClient {
  /** Rows of a table of the document. */
  records(table: string): Promise<GristRecord[]>;
  /** Columns of a table (id + fields: type, isFormula…). */
  columns(table: string): Promise<GristColumn[]>;
  /** POST /apply, one request per action (BulkAddRecord takes explicit row ids, the REST /records does not). */
  apply(actions: unknown[][]): Promise<void>;
}

export const createGristCopyClient = ({ apiBase, docId, apiKey, userAgent, fetch: fetchImpl }: GristCopyClientOptions): GristCopyClient => {
  const doFetch = fetchImpl ?? fetch;
  const docUrl = `${apiBase.replace(/\/+$/, '')}/docs/${encodeURIComponent(docId)}`;
  const call = async (path: string, method = 'GET', body?: unknown): Promise<any> => {
    const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${apiKey}` };
    if (userAgent) headers['User-Agent'] = userAgent;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await doFetch(`${docUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!resp.ok) {
      const detail = (await resp.text().catch(() => '')).slice(0, 300);
      throw new Error(`Grist HTTP ${resp.status} on ${method} ${path}${detail ? `: ${detail}` : ''}`);
    }
    const text = await resp.text();
    return text ? JSON.parse(text) : null;
  };
  const tableUrl = (table: string) => `/tables/${encodeURIComponent(table)}`;
  return {
    records: async (table) => (await call(`${tableUrl(table)}/records`))?.records ?? [],
    columns: async (table) => (await call(`${tableUrl(table)}/columns`))?.columns ?? [],
    apply: async (actions) => {
      for (const action of actions) await call('/apply', 'POST', [action]);
    },
  };
};
