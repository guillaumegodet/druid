// Transactional e-mails of the Functions (docs/domaines/saas.md): the templates live in
// lib/saas/email.ts, shared with the runner; secrets RESEND_API_KEY and EMAIL_FROM of the deployment.
export { sendAccessRequestNotice, sendDeletionScheduled, sendEmail, sendInvitation, sendMagicLink, sendQuoteRequest, sendTenantReady } from '../../lib/saas/email.ts';
