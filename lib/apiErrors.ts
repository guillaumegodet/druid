/**
 * @file apiErrors.ts
 * @description Translation of error messages produced outside the React tree: the `error`
 * field of the API JSON responses (`server.cjs`, `functions/`), the `error` text of the
 * progress files written by the alignment scripts, and native errors (`Failed to fetch`).
 * Those messages are English in the code (docs/archive/plan-langue-source-en.md, chantier C); the
 * French rendering lives in `locales/fr/messages.po` like any UI string.
 *
 * How it works: every server message is declared below as a `msg` descriptor so that
 * `lingui extract` keeps it in the catalogs; at display time `translateApiError()` recomputes
 * the Lingui id of the received text (`generateMessageId`, same function as the macro) and
 * looks it up in the active catalog. Unknown texts are returned unchanged. Messages carrying
 * a variable part use the shape `Fixed head: detail` — only the head is translated.
 *
 * `lib/__tests__/apiErrors.test.ts` checks that every `error: '…'` literal of `server.cjs`,
 * `functions/` and the shared server modules of `scripts/lib/` is declared here.
 */
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { generateMessageId } from '@lingui/message-utils/generateMessageId';

/** Messages sent by server.cjs and functions/ (fixed texts and heads of `Head: detail`). */
export const API_ERRORS = [
  // auth / guards
  msg`Unauthorized`,
  msg`Forbidden`,
  msg`Administrators only`,
  msg`Cross-site request refused`,
  msg`This instance is reserved to administrators`,
  msg`Grist reads outside the lab scope`,
  msg`Invalid slug`,
  msg`Invalid structure slug`,
  msg`Invalid group slug (expected: groupe-…)`,
  msg`Invalid id`,
  msg`Not found`,
  msg`Unknown structure`,
  msg`Unknown Druid instance for this host`,
  // Tenants of a control plane (druid-internal docs/plan-druid-saas.md, lot 1 e)
  msg`Authentication required`,
  msg`This account is not a member of this Druid`,
  msg`Only the owner can retry the construction`,
  msg`Not a tenant of the control plane`,
  msg`Invalid request`,
  msg`Invalid e-mail address`,
  msg`Read-only account: writes are disabled`,
  // Portal « create my Druid » (lot 2)
  msg`Portal not enabled on this host`,
  msg`This establishment already has a Druid`,
  msg`This slug is already taken`,
  msg`Unknown tenant`,
  msg`Upstream registry unavailable`,
  // Calls for proposals (docs/plan-funding-calls.md)
  msg`The calls for proposals need the PostgreSQL storage`,
  msg`The theses need the PostgreSQL storage`,
  msg`No person with this uid`,
  msg`Invalid call id`,
  msg`Unknown call`,
  msg`Invalid programme id`,
  msg`Invalid programme state`,
  msg`Unknown programme`,
  msg`Invalid pair id`,
  msg`Invalid verdict`,
  msg`Unknown pair`,
  // Opinions on the suggested connections between researchers (`docs/archive/plan-binomes-chercheurs.md`, lot 4)
  msg`The opinions need the PostgreSQL storage`,
  // Source conflicts (druid-internal `docs/plan-maj-chercheurs.md`, lot 2 d).
  msg`Invalid source conflict decision`,
  msg`Source conflicts need the PostgreSQL storage`,
  msg`Invalid import`,
  msg`Unknown import`,
  msg`This import was already cancelled`,
  msg`A value of this record was changed meanwhile: reload the record before correcting it`,
  msg`Invalid pair`,
  msg`Unknown researcher`,
  // Calls added by hand (lot 6): routes, store (lib/calls/manualStore.ts), reading (lib/calls/callDocument.ts), checks
  // (lib/calls/manual.ts validateManualCall, also sent one by one in `errors`)
  msg`Give the URL of the call or its PDF`,
  msg`A call with this URL is already known`,
  msg`Invalid review status`,
  msg`Researchers were matched to this call: reject it instead`,
  msg`Invalid catalogue`,
  msg`This programme is collected automatically: add the call to a programme of its own`,
  msg`Unknown funder`,
  msg`A collected programme already has this identifier`,
  msg`A collected call already has this identifier`,
  msg`No column of the file is a title (« Titre », « Title », « Intitulé »)`,
  msg`Invalid URL`,
  msg`Only http and https addresses are read`,
  msg`Unknown host`,
  msg`This address is not a public website`,
  msg`The document is larger than 15 MB`,
  msg`The website did not answer in time`,
  msg`The website could not be read`,
  msg`The PDF could not be read`,
  msg`The text is too short to describe a call`,
  msg`The PDF has no text layer (scanned document?)`,
  msg`Too many redirects`,
  msg`The page does not exist (404)`,
  msg`The website answered with an error`,
  msg`Unsupported document`,
  msg`The page has almost no text (built by JavaScript?): upload the PDF of the call instead`,
  msg`The title is missing`,
  msg`The URL must start with http:// or https://`,
  msg`The opening date is not a valid day (YYYY-MM-DD)`,
  msg`A deadline is not a valid day (YYYY-MM-DD)`,
  msg`At most 4 deadlines`,
  msg`The deadline is before the opening date`,
  msg`The programme is missing`,
  msg`The name of the programme is missing`,
  msg`The funder is missing`,
  // configuration
  msg`ILAAS_API_KEY not configured (druid service env)`,
  msg`ILAAS_API_KEY not configured on Cloudflare (secret + redeploy)`,
  // Export and deletion of the data (hosted Druid, lot 6 a-3)
  msg`An export is already running`,
  msg`Export not found`,
  msg`This export has expired: ask for a new one`,
  msg`No file store on this deployment`,
  msg`Type the name of the Druid to confirm`,
  msg`A deletion is already planned`,
  msg`No deletion is planned`,
  // API keys of the institution (hosted Druid, lot 6 a-2)
  msg`No language model is configured for this Druid (My institution › API keys)`,
  msg`SAAS_SECRETS_KEY not configured`,
  msg`The key test failed`,
  msg`Invalid address of the language model`,
  msg`Invalid model name`,
  msg`Invalid API key`,
  msg`Invalid institution token`,
  msg`The API key is required`,
  msg`No key is stored`,
  msg`VITE_GRIST_DOC_ID not configured`,
  msg`GRIST_API_KEY not configured`,
  msg`HYPERDRIVE binding not configured on Cloudflare`,
  msg`Grist storage is no longer served on Cloudflare: storage postgres required`,
  // directory domain API (/api/v1, lib/directory/api.ts)
  msg`Unknown API route`,
  msg`Directory storage unavailable`,
  msg`Another record already holds this value`,
  msg`Another write on the same records is in progress: try again in a moment`,
  msg`API v1 unavailable`,
  msg`Grist proxy removed: use /api/v1`,
  msg`Not available on the PostgreSQL storage yet`,
  msg`Invalid record`,
  msg`Invalid lab`,
  msg`Invalid import file`,
  msg`Replaced IdRef record not found`,
  msg`Review table missing, run the alignment script first`,
  msg`Directory error (partial write)`,
  msg`Qualification: primary row required`,
  msg`Invalid LDAP uid`,
  msg`This uid already has a directory record, merge the two records instead`,
  msg`Record not found in the directory`,
  msg`Merge: both rows are identical`,
  msg`Deleting a record requires the institution right`,
  msg`Merge: one of the records no longer exists in the directory`,
  msg`Directory error (writing the kept row)`,
  msg`Directory error (deleting the absorbed row)`,
  msg`Merge not found`,
  msg`Merge already restored`,
  msg`Row re-created but merge log not updated, do not restart the restoration`,
  msg`Row re-created but kept row not restored`,
  msg`The acronym / short name is required`,
  msg`A team must be included in a lab (Memberships tab)`,
  msg`A structure with this acronym already exists`,
  msg`local_id already used`,
  msg`Invalid entity code (letters, digits, “-”, “_” or “.” only)`,
  // Employing institutions (lib/directory/institutionWrite.ts)
  msg`The institution name is required`,
  msg`The institution name is too long`,
  msg`Invalid UAI code`,
  msg`Invalid ROR identifier`,
  msg`Invalid IdRef PPN`,
  msg`An institution with this name already exists`,
  msg`An institution with this UAI already exists`,
  msg`Institutions require the institution right`,
  msg`Institution not found`,
  msg`Invalid record identifier (row id missing)`,
  msg`Several affiliations can only be saved for a person with a directory identifier (uid_dyna).`,
  msg`This person has other directory rows not yet qualified: qualify them from the « Directory — affiliations to qualify » task (To do › Tasks) before adding an affiliation.`,
  msg`Error saving the groups — does the « groupes » column exist in the Annuaire? (provisioning: node scripts/add_groups_column.cjs --apply)`,
  msg`Error saving the author ID — does the « openalex_author_id » column exist in the Annuaire? (provisioning: node scripts/add_groups_column.cjs --apply)`,
  msg`No OpenAlex identifier configured for this structure`,
  msg`No dashboard data for this structure`,
  // chat / newsletter / analysis
  msg`messages[] required`,
  msg`Assistant unavailable`,
  msg`Help assistant not configured`,
  msg`Project assistant not configured`,
  msg`Assistant not configured`,
  msg`The newsletter is only available for structures with an OpenAlex identifier (not groups)`,
  msg`Generation interrupted`,
  msg`Generation failed`,
  msg`Analysis failed`,
  msg`Missing theme`,
  msg`No publication to analyze`,
  msg`OpenAlex unreachable`,
  // reports (« Mes rapports », docs/plan-mes-rapports.md — scripts/lib/reports_store.cjs)
  msg`Report not found`,
  msg`Not allowed on this report`,
  msg`Invalid report definition`,
  msg`Report changed since it was loaded`,
  msg`Invalid report share`,
  msg`Invalid report generation`,
  msg`Read-only instance: reports are kept in the browser`,
  msg`Invalid AI task`,
  msg`PDF archiving is not configured on this instance`,
  msg`Invalid PDF`,
  msg`Generation not found`,
  msg`PDF not archived`,
  // career path of a researcher (docs/archive/plan-parcours-affiliations.md, lot 2)
  msg`Invalid record key`,
  msg`Career path not computed yet for this record`,
  msg`Directory unreachable`,
  msg`No Annuaire record for this key`,
  msg`Refresh outside your scope`,
  msg`Too many refreshes in progress, retry in a minute`,
  msg`Career-path computation failed`,
  msg`No usable identifier for this record`,
  msg`Unknown suggestion`,
  // tasks (« À traiter › Tâches », docs/archive/plan-chantiers-taches.md)
  msg`Task not found`,
  msg`Unknown event action`,
  msg`Empty comment`,
  msg`Nothing to update`,
  msg`Unknown task type`,
  msg`Unknown status`,
  msg`Transition not allowed`,
  msg`Task detection already running`,
  msg`Tasks can only be assigned to an administrator`,
  // groups, media
  msg`Name required`,
  msg`Empty list`,
  msg`List of identifiers expected`,
  msg`Invalid mention identifier`,
  msg`Invalid source identifier`,
  msg`researchers and structures arrays required`,
  msg`Identifier removals could not be sent to the CRISalid graph, try again later`,
  msg`Too many identifier removals to send to the CRISalid graph at once, an administrator must check them`,
  msg`Cannot send the identifier removals to the CRISalid graph`,
  msg`Cannot read the removals sent to the CRISalid graph`,
  msg`Cannot read the identifier actions received from SoVisu+`,
  msg`Keycloak admin API unreachable`,
  msg`ETL API (druid-etl-api) unreachable`,
  // Grist proxy
  msg`Grist path not allowed by the proxy`,
  msg`Writing to the document root is refused`,
  msg`Writing to the table definition is refused`,
  msg`Method not relayed`,
  msg`Method not relayed on /tables`,
  msg`Table creation not allowed`,
  msg`Table not writable through the proxy`,
  msg`Write outside scope`,
  msg`Creation outside scope`,
  msg`Rows outside scope or unknown`,
  msg`Scope check failed`,
  msg`Directory writes require the institution right`,
  msg`Writes require an authenticated user (Cloudflare Access)`,
  msg`Read-only instance: writes are disabled`,
  msg`Newsletter not available on this instance`,
  msg`Missing id for PATCH`,
  msg`Invalid record identifiers`,
  msg`Body with a records array expected`,
  // server jobs
  msg`An LDAP synchronization is already running`,
  msg`An LDAP structures synchronization is already running`,
  msg`An LDAP search is already running`,
  msg`An IdRef alignment is already running`,
  msg`Alignment already running`,
  msg`Unknown alignment source`,
  msg`No alignment running`,
  // Accounts of a tenant (druid-internal docs/plan-druid-saas.md, lot 6 a-1: lib/saas/members.ts, functions/api/tenant)
  msg`Owner right required`,
  msg`Unknown role`,
  msg`A lab account needs at least one lab`,
  msg`This address is already a member`,
  msg`Account limit of the plan reached`,
  msg`Member not found`,
  msg`The last owner of a Druid keeps the role`,
  msg`The last owner of a Druid cannot be removed`,
  msg`Access request not found`,
  msg`Too many mail domains`,
  msg`Invalid mail domain`,
  // Plans of a tenant (lot 6 b: functions/api/_middleware.js, functions/api/tenant)
  msg`Not included in the plan of this Druid`,
  msg`Too many quote requests today`,
  // Structure identifiers alignment (druid-internal docs/plan-druid-saas.md, lot 4)
  msg`Structure alignment already running`,
  // Jobs of a tenant (druid-internal docs/plan-druid-saas.md, lot 3 a: functions/_lib/jobs.js, functions/api/jobs)
  msg`Institution right required`,
  msg`Job already finished`,
  msg`Job already running`,
  msg`Dashboard build already running`,
  msg`Unknown job type`,
  msg`Method not allowed`,
  msg`Structure alignment needs the PostgreSQL storage`,
  msg`Unknown identifier type`,
  msg`Invalid identifier`,
  msg`Candidate not found`,
  msg`Identifier not found`,
  msg`Structure not found`,
  msg`No run yet`,
  // single-person LDAP lookup (researcher creation form)
  msg`LDAP not configured on this instance`,
  msg`Invalid uid`,
  msg`No LDAP entry for this uid`,
  msg`LDAP directory unreachable`,
  // LDAP arrivals and departures since a date
  msg`Invalid date`,
  // inter-lab « Réseau » (docs/archive/plan-reseau-inter-labos.md)
  msg`No network data`,
  msg`Unreadable network data`,
  msg`Structure not in the university network`,
  msg`Invalid node ids`,
  // browser / network
  msg`Failed to fetch`,
  msg`NetworkError when attempting to fetch resource.`,
  msg`Load failed`,
];

const lookup = (text: string): string => (i18n.locale ? i18n._({ id: generateMessageId(text), message: text }) : text);

/**
 * Returns the translation of an error text received from the API (or a script progress
 * file) in the active language, or the text itself when it is unknown. `Head: detail`
 * messages get their head translated and keep the detail.
 */
export function translateApiError(text: string): string {
  if (!text) return text;
  const exact = lookup(text);
  if (exact !== text) return exact;
  const sep = text.indexOf(': ');
  if (sep > 0) {
    const head = text.slice(0, sep);
    const tr = lookup(head);
    if (tr !== head) return `${tr}: ${text.slice(sep + 2)}`;
  }
  return text;
}

/** Message of any thrown value, translated when it comes from the API; empty string otherwise. */
export function apiErrorText(err: unknown): string {
  const m = err instanceof Error ? err.message : typeof err === 'string' ? err : (err as { message?: unknown } | null)?.message;
  return m ? translateApiError(String(m)) : '';
}
