import { originHeaders, type AuditOrigin } from '../auditOrigin';
import type { FeedbackVerdict } from './aggregate';

/** Records the opinion of the user on the match of a researcher with a call; throws on failure. */
export async function sendCallFeedback(pairId: string, verdict: FeedbackVerdict, origin?: AuditOrigin): Promise<void> {
  const res = await fetch('/api/calls/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...originHeaders(origin) },
    body: JSON.stringify({ pairId, verdict }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
