// Grist REST client of the nightly copy of the directory into the Grist document of the managers (ofelia job
// druid-pg-to-grist, scripts/copy_pg_to_grist.ts) — the last use of Grist (druid-internal docs/plan-retrait-grist.md,
// D1). Formerly the client of the Grist storage (lib/directory/repository.ts createGristReader), removed in lot 2; the
// one-off Grist scripts still use it until lot 3. Same shape as the PostgreSQL table view (TableClient).
import type { TableClient } from '../directory/ports';

interface GristClientOptions {
  apiBase: string;
  docId: string;
  apiKey?: string;
  userAgent?: string;
  fetch?: typeof fetch;
}

export const createGristClient = ({ apiBase, docId, apiKey, userAgent, fetch: fetchImpl }: GristClientOptions): TableClient => {
  const doFetch = fetchImpl ?? fetch;
  const docUrl = `${apiBase.replace(/\/+$/, '')}/docs/${encodeURIComponent(docId)}`;
  const call = async (url: string, method = 'GET', body?: unknown): Promise<any> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (userAgent) headers['User-Agent'] = userAgent;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await doFetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!resp.ok) {
      const detail = (await resp.text().catch(() => '')).slice(0, 300);
      // `status` lets a caller tell a missing table (404) from a failure.
      throw Object.assign(new Error(`Grist HTTP ${resp.status} on ${method} ${url.slice(docUrl.length) || '/'}${detail ? `: ${detail}` : ''}`),
        { status: resp.status });
    }
    const text = await resp.text();
    return text ? JSON.parse(text) : null;
  };
  const get = (url: string) => call(url);
  const tableUrl = (table: string) => `${docUrl}/tables/${encodeURIComponent(table)}`;
  return {
    docUpdatedAt: async () => String((await get(docUrl))?.updatedAt || ''),
    records: async (table, filter) => {
      const query = filter ? `?filter=${encodeURIComponent(JSON.stringify(filter))}` : '';
      return (await get(`${docUrl}/tables/${encodeURIComponent(table)}/records${query}`))?.records ?? [];
    },
    tableIds: async () => ((await get(`${docUrl}/tables`))?.tables ?? []).map((t: { id: string }) => t.id),
    columns: async (table) => (await get(`${tableUrl(table)}/columns`))?.columns ?? [],
    addColumns: async (table, columns) => { await call(`${tableUrl(table)}/columns`, 'POST', { columns }); },
    updateColumns: async (table, columns) => { await call(`${tableUrl(table)}/columns`, 'PATCH', { columns }); },
    addTables: async (tables) => { await call(`${docUrl}/tables`, 'POST', { tables }); },
    addRecords: async (table, records) =>
      ((await call(`${tableUrl(table)}/records`, 'POST', { records }))?.records ?? []).map((r: { id: number }) => r.id),
    updateRecords: async (table, records) => { await call(`${tableUrl(table)}/records`, 'PATCH', { records }); },
    deleteRecords: async (table, ids) => { await call(`${tableUrl(table)}/data/delete`, 'POST', ids); },
    sql: async (query, args) => ((await call(`${docUrl}/sql`, 'POST', { sql: query, args }))?.records ?? [])
      .map((r: { fields: Record<string, any> }) => r.fields),
  };
};

/**
 * Grist client configured from the environment: VITE_GRIST_DOC_ID / GRIST_API_KEY (one-off Grist scripts, until lot 3)
 * and GRIST_API_BASE. The nightly copy passes its own target (copyTargetFromEnv: GRIST_COPY_DOC_ID / GRIST_COPY_API_KEY).
 * Throws when the document or the key is missing.
 */
export const gristClientFromEnv = (env: Record<string, string | undefined>, userAgent = 'Druid-CRISalid-jobs/1.0'): TableClient => {
  const docId = env.VITE_GRIST_DOC_ID;
  const apiKey = env.GRIST_API_KEY || env.VITE_GRIST_API_KEY;
  if (!docId || !apiKey) throw new Error('VITE_GRIST_DOC_ID / GRIST_API_KEY not configured');
  return createGristClient({ apiBase: env.GRIST_API_BASE || 'https://grist.numerique.gouv.fr/api', docId, apiKey, userAgent });
};
