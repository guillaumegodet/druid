import { useCallback, useEffect, useState } from 'react';
import type { FollowUpSummary } from '../lib/followUpSummary';
import { translateApiError } from '../lib/apiErrors';

/**
 * Summary of the « Mon suivi » page (GET /api/follow-up/summary, docs/domaines/taches-doublons.md). It lives in App:
 * the badge of the navigation bar counts its actions. `enabled` = false → nothing is fetched. The server keeps the
 * expensive counts (alignment, LDAP arrivals) and answers at once after the first call.
 */
export function useFollowUp(enabled: boolean) {
  const [summary, setSummary] = useState<FollowUpSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      const resp = await fetch('/api/follow-up/summary', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(translateApiError(String((data as { error?: unknown }).error || '')) || `HTTP ${resp.status}`);
      setSummary(data as FollowUpSummary);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => { reload(); }, [reload]);

  return { summary, loading, error, reload };
}

export type FollowUpState = ReturnType<typeof useFollowUp>;
