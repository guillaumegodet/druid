import React, { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, Save, RefreshCw, FileDown, ExternalLink, ShieldCheck, X, Pencil, ImageOff, ClipboardList, Trash2 } from 'lucide-react';
import { Researcher, Affiliation, Structure, StructureLevel, ViewState, type MembershipListEntry } from '../types';
import { GristService } from '../lib/gristService';
import { DirectoryApi } from '../lib/directoryApi';
import { ExportService } from '../lib/exportService';
import { canUseEstablishmentTools, getUserInfo, hasCapability } from '../lib/auth';
import { Trans, useLingui } from '@lingui/react/macro';
import { PRESENCE_LABELS } from '../lib/researcherLabels';

// Sub-components
import { GeneralTab } from './researchers/GeneralTab';
import { RecordHistorySection } from './researchers/RecordHistorySection';
import { DigitalIdentitySection } from './researchers/DigitalIdentitySection';
import { AffiliationHistorySection } from './researchers/AffiliationHistorySection';
import { SuggestionsSection } from './researchers/SuggestionsSection';
import { CallsSection } from './researchers/CallsSection';
import { DeleteRecordModal } from './researchers/DeleteRecordModal';
import { ResearcherPairsSection } from './researchers/ResearcherPairsSection';
import { ConfirmationMark, LdapAccountMark } from './researchers/PresenceBadge';
import { MembershipConfirmPanel } from './researchers/MembershipConfirmPanel';
import { latestConfirmation } from '../lib/confirmation';
import { Presence } from '../lib/presence';
import { HelpButton } from './HelpButton';
import { VIEW_HELP } from '../lib/helpLinks';
import { fetchLdapPerson, prefillFromLdap } from '../lib/ldapPerson';
import type { LdapLookupOutcome } from './researchers/LdapUidLookup';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { Tooltip } from './ui/tooltip';
import { Button, buttonVariants } from './ui/button';
import { Input } from './ui/input';
import { usePageAgent } from '../hooks/usePageAgent';
import { buildResearcherDetailAgent } from './researchers/researcherDetailAgent';
import { useFteColumns } from '../hooks/useFteColumns';
import type { AuditOrigin } from '../lib/auditOrigin';
import { isResearchDutyUnverified, manualResearchDutyProvenance } from '../lib/researchDutyFilter';


/** Status badge overlaid on the hero photo (photo background → opaque pills). */
const heroStatusPill =
  'inline-flex items-center h-7 px-3 rounded-full text-xs font-semibold text-white border border-white/25 backdrop-blur-xs';

/** Props of the ResearcherDetail component */
interface ResearcherDetailProps {
  /** The researcher to display/edit */
  researcher: Researcher;
  /** Callback returning to the list */
  onBack: () => void;
  /** Save callback; resolves false when the save failed (the parent shows the error). `origin` marks the assistant's
   * writes in the audit log. */
  onSave?: (updated: Researcher, origin?: AuditOrigin) => void | Promise<boolean>;
  /** Save-in-progress state */
  isSaving?: boolean;
  /** Custom callback navigating to the structure record */
  onNavigateToStructure?: (structureId: string) => void;
  /** Grist structures — feeds the Structure/Team dropdowns of the memberships */
  structures?: Structure[];
  /**
   * « Confirm the membership » / « Declare a departure » (decision 0017): writes the entries, then the parent reloads
   * the directory. Throws to keep the panel open with the error.
   */
  onConfirmMemberships?: (entries: MembershipListEntry[], origin?: AuditOrigin) => Promise<void>;
  /** « Ajouter une équipe… » in the Team menu: opens the creation of a team attached to this lab. */
  onCreateTeam?: (structureName: string) => void;
  /** « Report a correction »: opens the « À traiter › Tâches » form with this researcher
   * prefilled (docs/domaines/taches-doublons.md). Admins only — undefined hides the button. */
  onReportTask?: (researcher: Researcher) => void;
  /** Record opened by « Create » of the LDAP arrivals: « Fill from LDAP » runs once on opening. */
  autoLdapLookup?: boolean;
  /** Records readable by the viewer (photos and links of the co-authors in « Research pairs »). */
  researchers?: Researcher[];
  /** Opens another record (a co-author of « Research pairs »). */
  onOpenResearcher?: (id: string) => void;
  /** « Delete the record » (institution right, PostgreSQL): deletes the record, restorable from the merge log. Undefined
   * hides the button; throws to keep the confirmation open with the error. */
  onDelete?: (researcher: Researcher, note: string) => Promise<void>;
}

/**
 * @component ResearcherDetail
 * @description Detail view allowing full editing of a researcher profile.
 */
export const ResearcherDetail: React.FC<ResearcherDetailProps> = ({ researcher, onBack, onSave, isSaving, onNavigateToStructure, onConfirmMemberships, structures = [], onCreateTeam, onReportTask, autoLdapLookup, researchers, onOpenResearcher, onDelete }) => {
  const { t } = useLingui();
  // Local state for the form
  const [localResearcher, setLocalResearcher] = useState<Researcher>({...researcher});
  // Identifiers as loaded with the form: sent with the save, so that a value changed meanwhile elsewhere (SoVisu+…) and
  // left alone here is not written back to the old one.
  const [baseIdentifiers] = useState<Researcher['identifiers']>(() => ({ ...(researcher.identifiers || {}) }));
  const [affiliations, setAffiliations] = useState<Affiliation[]>(researcher.affiliations || []);

  // Options of the affiliation dropdowns — limited to Grist values.
  // Labs = research structures (level « Unité »); teams = level « Équipe »,
  // with their parent lab to filter the menu by the chosen structure.
  const labOptions = useMemo(
    () => structures
      .filter((s) => s.level === StructureLevel.ENTITE)
      .map((s) => s.acronym || s.officialName)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'fr')),
    [structures]
  );
  const teamOptions = useMemo(
    () => structures
      .filter((s) => s.level === StructureLevel.EQUIPE)
      .map((s) => ({ name: s.acronym || s.officialName, parent: s.parentStructure }))
      .filter((t) => t.name)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [structures]
  );
  // Employer institutions (Grist table Etablissements, cached on the service side).
  const [employerOptions, setEmployerOptions] = useState<string[]>([]);
  useEffect(() => {
    GristService.fetchInstitutions()
      .then((etabs) => setEmployerOptions(etabs.map((e) => e.name)))
      .catch(() => setEmployerOptions([])); // table unreachable → only « (hors liste) » will remain
  }, []);
  const [groups, setGroups] = useState<string[]>(researcher.groups || []);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteNote, setDeleteNote] = useState('');
  const canDelete = !!onDelete && !researcher.id.startsWith('NEW-') && !!researcher.gristRowId;
  const showFte = useFteColumns();
  // Medallion: falls back to the initials if the photo (external URL from the lab website) is broken.
  const [photoError, setPhotoError] = useState(false);
  // Photo URL editing (« modifier » icon on the thumbnail): local draft,
  // applied to localResearcher.photoUrl then persisted with « Enregistrer ».
  const [photoEditOpen, setPhotoEditOpen] = useState(false);
  const [photoDraft, setPhotoDraft] = useState(researcher.photoUrl || '');
  const openPhotoEdit = () => { setPhotoDraft(localResearcher.photoUrl || ''); setPhotoEditOpen(true); };
  const applyPhoto = (url: string) => {
    updateField('photoUrl', url.trim());
    setPhotoError(false);
    setPhotoEditOpen(false);
  };
  const photoDraftTrimmed = photoDraft.trim();
  const photoDraftValid = photoDraftTrimmed === '' || /^https?:\/\/\S+$/i.test(photoDraftTrimmed);
  const initials = ((researcher.lastName?.[0] || '') + (researcher.firstName?.[0] || '')).toUpperCase();

  // ─── Membership confirmation (decision 0017) ────────────────────────────────
  const [membershipOpen, setMembershipOpen] = useState(false);
  const user = getUserInfo();
  const confirmedBy = user.preferred_username || user.email || user.name || '';
  // Only a record already written has membership rows to confirm.
  const canConfirm = !!onConfirmMemberships && !!researcher.gristRowId && !researcher.id.startsWith('NEW-');
  const confirmation = latestConfirmation(researcher.affiliations);

  /** Adds an empty affiliation row */
  const handleAddAffiliation = () => {
    setAffiliations([...affiliations, { structureName: '', team: '', startDate: '', isPrimary: affiliations.length === 0 }]);
  };

  /** Removes an affiliation row by index */
  const handleRemoveAffiliation = (index: number) => {
    const newAffiliations = [...affiliations];
    newAffiliations.splice(index, 1);
    setAffiliations(newAffiliations);
  };

  /** Handles the change of an affiliation property */
  const handleAffiliationChange = (index: number, field: keyof Affiliation, value: any) => {
    const newAffiliations = [...affiliations];
    if (field === 'isPrimary' && value === true) {
      newAffiliations.forEach(a => a.isPrimary = false); // Only one primary allowed
    }
    // Structure change → the team of the former lab no longer makes sense
    if (field === 'structureName') {
      newAffiliations[index].team = '';
    }
    // @ts-ignore
    newAffiliations[index][field] = value;
    setAffiliations(newAffiliations);
  };

  /** Helper updating a form field */
  const updateField = (field: string, value: any, subObject?: string) => {
    setLocalResearcher(prev => {
      const copy = { ...prev };
      if (subObject) {
         // @ts-ignore
         copy[subObject] = { ...copy[subObject], [field]: value };
      } else {
         // @ts-ignore
         copy[field] = value;
      }
      return copy;
    });
  };

  /** « Fill from LDAP » (record being created): LDAP entry → civil status, employment, lab. */
  const [autoLookup, setAutoLookup] = useState(!!autoLdapLookup);
  const handleLdapLookup = async (uid: string): Promise<LdapLookupOutcome> => {
    setAutoLookup(false); // a remount of the tab must not fill the record again over the user's edits
    const person = await fetchLdapPerson(uid);
    // The automatic lookup (record opened from the LDAP arrivals) runs on mount, before the employer
    // list has loaded: read it here rather than from the state, or the employer stays empty.
    const options = employerOptions.length ? employerOptions
      : await GristService.fetchInstitutions().then((etabs) => etabs.map((e) => e.name)).catch(() => []);
    const { researcher: next, lab, otherLabs, inferredEmployer } = prefillFromLdap(localResearcher, person, structures, options);
    setLocalResearcher(next);
    const lines = [t`Filled from LDAP: ${next.displayName}.`];
    let tone: LdapLookupOutcome['tone'] = 'ok';
    if (!inferredEmployer && !next.employment.employer) {
      lines.push(t`Employer not deducible from LDAP (hosted account, ambiguous corps): choose it under Employment & contract.`);
      tone = 'warn';
    }
    if (lab) {
      // Only an empty membership is filled: a lab chosen by hand is kept.
      if (!affiliations.some((a) => a.structureName)) {
        setAffiliations(affiliations.length
          ? affiliations.map((a, i) => (i === 0 ? { ...a, structureName: lab, team: '' } : a))
          : [{ structureName: lab, team: '', startDate: '', isPrimary: true }]);
        lines.push(t`Lab: ${lab}.`);
      }
      if (otherLabs.length) lines.push(t`Other labs in LDAP: ${otherLabs.join(', ')} — add them as memberships if relevant.`);
    } else {
      const affectation = person.affectationPrincipaleLabel || t`none`;
      lines.push(t`No known lab among the LDAP affectations (principal: ${affectation}): choose it in Memberships.`);
      tone = 'warn';
    }
    const existingLabs = await DirectoryApi.labsOfUid(person.uid).catch(() => [] as string[]);
    if (existingLabs.length) {
      const labs = existingLabs.join(', ');
      lines.push(t`This uid already has a directory record (${labs}): check it before creating a duplicate.`);
      tone = 'warn';
    }
    return { tone, lines };
  };

  /** Summary and save; resolves false when the save failed. */
  const handleSave = async (origin?: AuditOrigin): Promise<boolean> => {
    const updated: Researcher = {
      ...localResearcher,
      affiliations,
      groups,
      ...(localResearcher.id.startsWith('NEW-') ? {} : { baseIdentifiers }),
    };
    return (await onSave?.(updated, origin)) !== false;
  };
  const openDelete = (note: string) => { setDeleteNote(note); setDeleteOpen(true); };

  const isNew = localResearcher.id.startsWith('NEW-');
  const rowId = researcher.gristRowId;
  // « No research duty » nobody checked yet, and not changed in the form (same rule as the box of GeneralTab).
  const dutyProvenance = localResearcher.fieldProvenance?.noResearchDuty;
  const researchDutyToVerify = !!localResearcher.fieldProvenance && isResearchDutyUnverified(localResearcher)
    && (localResearcher.employment.noResearchDuty === true) === (dutyProvenance?.value === 'true');
  // The record as seen by the assistant (« This page » mode): it prefills the form and, after approval, saves it.
  // Not connected on a read-only instance (no onSave).
  usePageAgent(onSave && hasCapability('HAS_PAGE_CHAT') ? buildResearcherDetailAgent({
    researcher: localResearcher,
    affiliations,
    loaded: researcher,
    isNew,
    setRecord: (update) => setLocalResearcher((prev) => update(prev)),
    setAffiliations: (update) => setAffiliations((prev) => update(prev)),
    employerOptions,
    labOptions,
    teamsFor: (lab) => teamOptions
      .filter((o) => (o.parent || '').trim().toUpperCase() === lab.trim().toUpperCase())
      .map((o) => o.name),
    showFte,
    save: () => handleSave('assistant'),
    exportPdf: () => ExportService.exportSingleResearcherPDF(localResearcher),
    openDelete: canDelete ? openDelete : undefined,
    confirmMemberships: canConfirm ? (entries) => onConfirmMemberships!(entries, 'assistant') : undefined,
    confirmedBy,
    dropCorrection: rowId && !isNew ? (field) => DirectoryApi.dropFieldCorrection(rowId, field, 'assistant') : undefined,
    confirmResearchDuty: rowId && !isNew && researchDutyToVerify ? async () => {
      const value = localResearcher.employment.noResearchDuty === true;
      await DirectoryApi.setNoResearchDuty([rowId], value, 'assistant');
      setLocalResearcher((prev) => ({
        ...prev, fieldProvenance: { ...prev.fieldProvenance, noResearchDuty: manualResearchDutyProvenance(value, user.email || user.name || null) },
      }));
    } : undefined,
    reportTask: onReportTask && !isNew ? () => onReportTask(localResearcher) : undefined,
  }) : null);

  return (
    <div className="flex flex-col h-full relative">
      <div className="px-4 md:px-7 py-4 flex-1 overflow-auto">

        {/* Top row: round back button + breadcrumb + pill actions */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-4 min-w-0">
            <Tooltip label={t`Back to the list`}><button
              onClick={onBack}
              aria-label={t`Back to the list`}
              className="w-11 h-11 shrink-0 rounded-full bg-white/80 dark:bg-white/10 border border-white/90 dark:border-white/15 flex items-center justify-center text-foreground hover:bg-white dark:hover:bg-white/15 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button></Tooltip>
            <div className="text-sm text-muted-foreground truncate">
              <Trans>People</Trans> <span className="text-muted-faint">/</span>{' '}
              <span className="text-foreground font-semibold">{researcher.lastName} {researcher.firstName}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {researcher.annuaireUrl && (
              <a
                href={researcher.annuaireUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: 'lg' })}
              >
                <ExternalLink className="w-4 h-4" /> <Trans>Directory</Trans>
              </a>
            )}
            {canConfirm && (
              <Button
                size="lg"
                variant={confirmation ? 'accent' : 'default'}
                onClick={() => setMembershipOpen(true)}
                title={confirmation ? t`Membership confirmed on ${confirmation.date} — click to confirm again or declare a departure` : t`Confirm the membership or declare a departure`}
              >
                <ShieldCheck className="w-4 h-4" /> {confirmation ? t`Membership confirmed` : t`Confirm the membership`}
              </Button>
            )}
            {onReportTask && !researcher.id.startsWith('NEW-') && (
              <Button size="lg"
                onClick={() => onReportTask(localResearcher)}
                title={t`Create a task to carry out outside Druid for this researcher (IdRef, ORCID, HAL…)`}>
                <ClipboardList className="w-4 h-4" /> <Trans>Report a correction</Trans>
              </Button>
            )}
            <HelpButton path={VIEW_HELP[ViewState.RESEARCHER_DETAIL]} pill />
            <Button size="lg"
              onClick={() => ExportService.exportSingleResearcherPDF(localResearcher)}>
              <FileDown className="w-4 h-4" /> <Trans>Export PDF</Trans>
            </Button>
            {canDelete && (
              <Button variant="destructive" size="lg"
                onClick={() => openDelete('')}
                disabled={isSaving}
                title={t`Delete this record and all its memberships (restorable from the merge log)`}>
                <Trash2 className="w-4 h-4" /> <Trans>Delete</Trans>
              </Button>
            )}
            <Button size="lg" onClick={onBack} disabled={isSaving}>
               <Trans>Cancel</Trans>
            </Button>
            {onSave && (
              <Button variant="primary" size="lg" onClick={() => { void handleSave(); }} disabled={isSaving} data-agent-target="researcher-save">
                {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {researcher.id.startsWith('NEW-') ? t`Create the record` : t`Save`}
              </Button>
            )}
          </div>
        </div>

        {/* Body: two balanced columns (left 300px: photo + identifiers;
            right: dark memberships, then civil status + employment) then full-width sections.
            GeneralTab uses `display:contents`: its cards are placed in this grid. */}
        <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5 items-stretch">

          {/* Hero photo card (or gradient avatar) — status + name overlaid at the bottom */}
          <div className="relative rounded-panel overflow-hidden shadow-soft-lg min-h-[300px] lg:col-start-1 lg:row-start-1" data-agent-target="researcher-photo">
            {localResearcher.photoUrl && !photoError ? (
              <img
                src={localResearcher.photoUrl}
                alt={`${researcher.lastName} ${researcher.firstName}`}
                referrerPolicy="no-referrer"
                onError={() => setPhotoError(true)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-linear-to-br/srgb from-[#3b5bdb] to-[#7048e8] flex items-center justify-center">
                <span className="font-disp font-bold text-white/90 text-7xl tracking-tight select-none">{initials || '?'}</span>
              </div>
            )}
            {/* Readability veil + overlaid content */}
            <div className="absolute inset-0 bg-linear-to-b/srgb from-transparent via-transparent to-[rgba(20,16,6,.82)] pointer-events-none"></div>
            {/* « modifier » icon → photo URL input */}
            <Tooltip label={t`Edit photo (URL)`}><button
              type="button"
              onClick={openPhotoEdit}

              aria-label={t`Edit photo (URL)`}
              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 text-white border border-white/30 backdrop-blur-xs flex items-center justify-center transition-colors"
            >
              <Pencil className="w-4 h-4" />
            </button></Tooltip>
            {localResearcher.photoUrl && photoError && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold text-white bg-[rgba(214,69,69,.85)] border border-white/25" title={localResearcher.photoUrl}>
                <ImageOff className="w-3.5 h-3.5" /> <Trans>Photo unavailable</Trans>
              </span>
            )}
            <div className="absolute left-0 right-0 bottom-0 p-5">
              {/* Presence + LDAP account + membership confirmation: configurable per instance (HAS_PRESENCE). */}
              {hasCapability('HAS_PRESENCE') && (
                <div className="flex flex-wrap items-center gap-2 mb-2.5">
                  {researcher.presence === Presence.PRESENT && <span className={`${heroStatusPill} bg-[rgba(46,160,102,.85)]`}>● {t(PRESENCE_LABELS[researcher.presence])}</span>}
                  {researcher.presence === Presence.DEPART && <span className={`${heroStatusPill} bg-[rgba(214,69,69,.85)]`}>● {t(PRESENCE_LABELS[researcher.presence])}</span>}
                  {researcher.presence === Presence.PARTI && <span className={`${heroStatusPill} bg-[rgba(59,91,219,.85)]`}>● {t(PRESENCE_LABELS[researcher.presence])}</span>}
                  <LdapAccountMark state={researcher.ldapAccount} onDark />
                  <ConfirmationMark affiliations={researcher.affiliations} />
                </div>
              )}
              <div className="font-disp text-[22px] leading-tight font-bold text-white tracking-tight">
                {researcher.lastName} {researcher.firstName}
              </div>
              <p className="text-[11px] text-white/70 mt-1">
                <Trans>UID: {researcher.uid || t`not provided`} · Last sync: {researcher.lastSync}</Trans>
              </p>
            </div>
          </div>

          <GeneralTab
            researcher={localResearcher}
            affiliations={affiliations}
            onUpdateField={updateField}
            onAddAffiliation={handleAddAffiliation}
            onRemoveAffiliation={handleRemoveAffiliation}
            onAffiliationChange={handleAffiliationChange}
            onNavigateToStructure={onNavigateToStructure}
            labOptions={labOptions}
            teamOptions={teamOptions}
            onCreateTeam={onCreateTeam}
            employerOptions={employerOptions}
            onLdapLookup={onSave && localResearcher.id.startsWith('NEW-') && hasCapability('HAS_LDAP') && canUseEstablishmentTools() ? handleLdapLookup : undefined}
            ldapAutoRun={autoLookup}
            canCorrect={!!onSave && !localResearcher.id.startsWith('NEW-')}
          />
          {/* Career path (docs/domaines/binomes-reseau.md): affiliations of the publications,
              ORCID positions, Scopus profile — full width. Needs the server job (Docker instances). */}
          {/* « Suggestions de l'établissement » (lot 5): hidden when there is nothing to suggest. */}
          {hasCapability('HAS_SERVER_JOBS') && !researcher.id.startsWith('NEW-') && (
            <div className="mt-4 lg:col-span-2 lg:col-start-1 empty:hidden">
              <SuggestionsSection researcher={localResearcher} />
            </div>
          )}
          {/* « Calls for proposals » (docs/domaines/appels-financement.md): hidden when the person was never matched. */}
          {!researcher.id.startsWith('NEW-') && (
            <div className="mt-4 lg:col-span-2 lg:col-start-1 empty:hidden">
              <CallsSection researcher={localResearcher} />
            </div>
          )}
          {hasCapability('HAS_SERVER_JOBS') && !researcher.id.startsWith('NEW-') && (
            <div className="mt-4 lg:col-span-2 lg:col-start-1">
              <AffiliationHistorySection researcher={localResearcher} onUpdateField={onSave ? updateField : undefined} />
            </div>
          )}
          {/* Changes of the record (PostgreSQL audit log), the page assistant's ones marked: read on demand. */}
          {researcher.fieldProvenance && researcher.gristRowId && !researcher.id.startsWith('NEW-') && (
            <div className="mt-4 lg:col-span-2 lg:col-start-1">
              <RecordHistorySection recordId={researcher.gristRowId} />
            </div>
          )}
          {/* Media monitoring: social networks + editable profiles/CV + lab mentions
              — full width (both grid columns). */}
          <div className="mt-4 lg:col-span-2 lg:col-start-1">
            {/* `affiliations` lives in its own state (edited by AffiliationsTable), not yet
                merged into localResearcher (only on save, see handleSave line
                186) — without this merge, the lab used for /api/mentions stays the one from before
                the current edit (code review lot 6b). */}
            <DigitalIdentitySection researcher={{ ...localResearcher, affiliations }} onUpdateField={updateField} />
          </div>
          {/* « Research pairs » (docs/domaines/binomes-reseau.md): frequent co-authors and suggested
              connections; hidden when the researcher is not in the university network. */}
          {!researcher.id.startsWith('NEW-') && (
            <div className="mt-4 lg:col-span-2 lg:col-start-1 empty:hidden">
              <ResearcherPairsSection researcher={localResearcher} researchers={researchers} onOpenResearcher={onOpenResearcher} />
            </div>
          )}
        </div>
      </div>

      {/* Photo editing panel (URL → Grist column photo_url, via « Enregistrer ») */}
      {photoEditOpen && (
        <Dialog open onOpenChange={(open) => { if (!open) setPhotoEditOpen(false); }}>
          <DialogContent className="max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-ink/5 dark:border-white/5">
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="w-5 h-5" /> <Trans>Profile photo</Trans>
              </DialogTitle>
              <button onClick={() => setPhotoEditOpen(false)} className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"><X className="w-5 h-5" /></button>
            </div>

            <div className="px-6 py-5 space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-2xl overflow-hidden shrink-0 bg-linear-to-br/srgb from-[#3b5bdb] to-[#7048e8] flex items-center justify-center">
                  {photoDraftTrimmed && photoDraftValid ? (
                    <img key={photoDraftTrimmed} src={photoDraftTrimmed} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <span className="font-disp font-bold text-white/90 text-2xl select-none">{initials || '?'}</span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  <Trans>Enter the address (http/https) of a public image: lab page, directory, HAL… Leave empty to fall back to the initials.</Trans>
                </p>
              </div>

              <label className="block">
                <span className="block text-xs text-muted-foreground mb-1"><Trans>Photo URL</Trans></span>
                <Input
                  type="url"
                  autoFocus
                  value={photoDraft}
                  onChange={(e) => setPhotoDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && photoDraftValid) applyPhoto(photoDraft); }}
                  placeholder="https://…" />
                {!photoDraftValid && (
                  <span className="block mt-1 text-xs text-destructive"><Trans>The URL must start with http:// or https://.</Trans></span>
                )}
              </label>
              <p className="text-xs text-muted-foreground">
                <Trans>The change will be saved (photo_url field) when you click “Save”.</Trans>
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-ink/5 dark:border-white/5">
              {localResearcher.photoUrl ? (
                <button
                  onClick={() => applyPhoto('')}
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full font-disp font-semibold text-sm bg-destructive/15 text-destructive hover:bg-destructive/25 transition-colors"
                >
                  <Trans>Remove photo</Trans>
                </button>
              ) : <span />}
              <div className="flex gap-2.5">
                <Button size="lg" onClick={() => setPhotoEditOpen(false)} className="h-10"><Trans>Cancel</Trans></Button>
                <Button variant="primary" size="lg" onClick={() => applyPhoto(photoDraft)} disabled={!photoDraftValid} className="h-10">
                  <Trans>Apply</Trans>
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {deleteOpen && onDelete && (
        <DeleteRecordModal researcher={researcher} initialNote={deleteNote} onClose={() => setDeleteOpen(false)} onConfirm={(note) => onDelete(researcher, note)} />
      )}

      {membershipOpen && onConfirmMemberships && (
        <MembershipConfirmPanel researcher={researcher} by={confirmedBy} onWrite={onConfirmMemberships} onClose={() => setMembershipOpen(false)} />
      )}
    </div>
  );
};
