import React, { useEffect, useState } from 'react';
import { Loader2, Search, X, BookOpen } from 'lucide-react';
import { Researcher } from '../../types';
import { GristService } from '../../lib/gristService';
import type { AuditOrigin } from '../../lib/auditOrigin';
import { hasCapability } from '../../lib/auth';
import { usePageSection } from '../../hooks/usePageAgent';
import { AuthorCandidate, GroupDashboardApi } from './groupDashboardApi';
import { buildAuthorSearchSection } from './groupsAgent';
import { Trans, Plural, useLingui } from '@lingui/react/macro';
import { apiErrorText } from '../../lib/apiErrors';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Tooltip } from '../ui/tooltip';
import { Input } from '../ui/input';

/**
 * @component AuthorResolveModal
 * @description Resolution of the OpenAlex author id of a researcher WITHOUT
 * ORCID: name search scoped to their home lab (two homonyms in
 * the same lab are extremely rare), mandatory human confirmation, then
 * persistence in the Grist column `openalex_author_id`.
 */
export const AuthorResolveModal: React.FC<{
  researcher: Researcher;
  onClose: () => void;
  /** Called after the Grist write with the updated record. */
  onResolved: (updated: Researcher) => void;
}> = ({ researcher, onClose, onResolved }) => {
  const { t } = useLingui();
  const labo = researcher.affiliations[0]?.structureName || '';
  const [query, setQuery] = useState(`${researcher.firstName} ${researcher.lastName}`.trim());
  const [candidates, setCandidates] = useState<AuthorCandidate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async (name: string, origin?: AuditOrigin): Promise<AuthorCandidate[]> => {
    setLoading(true);
    setError(null);
    try {
      const found = await GroupDashboardApi.searchAuthors(name, labo || undefined);
      setCandidates(found);
      return found;
    } catch (e) {
      setError(e instanceof Error ? apiErrorText(e) : t`Search error`);
      setCandidates(null);
      if (origin) throw e;
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void search(query);
    // Initial search only — retries go through the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = async (candidate: AuthorCandidate, origin?: AuditOrigin) => {
    if (!researcher.gristRowId) {
      setError(t`Record without a row id — cannot save.`);
      if (origin) throw new Error('record without a row id: cannot save');
      return;
    }
    setSavingId(candidate.id);
    setError(null);
    try {
      await GristService.updateResearcherOpenalexId(researcher.gristRowId, candidate.id, origin);
      onResolved({
        ...researcher,
        identifiers: { ...researcher.identifiers, openalexId: candidate.id },
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? apiErrorText(e) : t`Save error`);
      if (origin) throw e;
    } finally {
      setSavingId(null);
    }
  };

  usePageSection(hasCapability('HAS_PAGE_CHAT') ? buildAuthorSearchSection({
    person: researcher,
    candidates,
    loading,
    search: (name) => { setQuery(name); return search(name, 'assistant'); },
    choose: (candidate) => choose(candidate, 'assistant'),
  }) : null);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }} dismissible={false}>
      <DialogContent className="p-7 max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-start justify-between mb-1">
          <DialogTitle className="text-xl">
            <Trans>Identify the OpenAlex author</Trans>
          </DialogTitle>
          <Tooltip label={t`Close`}><Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t`Close`}><X className="size-5" /></Button></Tooltip>
        </div>
        <p className="text-[13px] text-muted-foreground mb-4">
          <Trans>{researcher.displayName} has no ORCID — choose their OpenAlex author profile.</Trans>{' '}
          {labo ? <Trans>Search limited to <strong>{labo}</strong>;</Trans> : <Trans>Search without lab restriction;</Trans>}{' '}
          <Trans>if in doubt, check the number of publications and the name variants.</Trans>
        </p>

        <div className="flex items-center gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void search(query)} />
          </div>
          <Button variant="primary" size="lg" onClick={() => void search(query)} disabled={loading}>
            <Trans>Search</Trans>
          </Button>
        </div>

        {error && <p className="text-[13px] text-destructive mb-3">{error}</p>}

        <div className="flex-1 overflow-y-auto space-y-2">
          {loading && (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground py-4">
              <Loader2 className="w-4 h-4 animate-spin" /> <Trans>Searching OpenAlex…</Trans>
            </p>
          )}
          {!loading && candidates?.length === 0 && (
            <p className="text-[13px] text-muted-foreground italic py-4">
              <Trans>No candidate — try a name variant (without first name, birth name…).</Trans>
            </p>
          )}
          {!loading && candidates?.map((c) => (
            <div
              key={c.id}
              className="rounded-card bg-white/80 dark:bg-white/5 border border-ink/5 dark:border-white/10 shadow-soft p-4 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-disp font-semibold text-[15px] text-foreground">
                    {c.display_name}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <BookOpen className="w-3 h-3" /> <Plural value={c.works_count} one="# publication" other="# publications" />
                  </span>
                  <a
                    href={`https://openalex.org/${c.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-muted-foreground hover:underline"
                  >
                    {c.id}
                  </a>
                </div>
                <p className="text-xs text-foreground-secondary truncate mt-0.5">
                  {c.last_known_institutions.join(', ') || t`Unknown institution`}
                </p>
                {c.alternatives.length > 0 && (
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    <Trans>Variants: {c.alternatives.slice(0, 5).join(' · ')}</Trans>
                  </p>
                )}
              </div>
              <Button variant="primary" size="lg"
                className="shrink-0"
                onClick={() => void choose(c)}
                disabled={savingId !== null}>
                {savingId === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : t`Choose`}
              </Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
