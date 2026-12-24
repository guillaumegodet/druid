import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, CheckCircle2, Download, Eye, Mail, RefreshCw, RotateCcw,
  Save, Sparkles, Users, XCircle,
} from 'lucide-react';
import { renderNewsletter } from './newsletterTemplate';
import { Trans, Plural, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { apiErrorText } from '../../lib/apiErrors';
import { DirectoryApi } from '../../lib/directoryApi';
import type { NewsletterItem, NewsletterStatus } from '../../lib/publications/newsletter';
import type { NewsletterEditableField } from '../../lib/publications/store';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { askConfirm } from '../../lib/confirm';
import { Tooltip } from '../ui/tooltip';
import { Button, buttonVariants } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { Textarea } from '../ui/textarea';
import { cardVariants } from '../ui/card';
import { usePageSection } from '../../hooks/usePageAgent';
import { originHeaders, type AuditOrigin } from '../../lib/auditOrigin';
import { hasCapability } from '../../lib/auth';
import { buildNewsletterSection } from './dashboardWriteSections';

// Editorial workflow of the general-public newsletter: news items are generated
// by /api/newsletter/generate (ILAAS LLM, OpenAlex articles ≤ 30 days) and
// stored in the Grist `Newsletter` table. Each item is proofread by the
// associated researcher (request by email with a direct link, validation on
// this page behind the Keycloak SSO), then the editor composes and exports the
// newsletter (phase 1: HTML export + recipients to paste into the mailing
// mail institutionnel).

// Reads and writes through the domain API (/api/v1/newsletter, people —
// docs/decisions/0001-postgresql-seul-stockage.md).

type Statut = NewsletterStatus;
type NlItem = NewsletterItem;

const STATUT_META: Record<Statut, { label: MessageDescriptor; cls: string }> = {
  genere: { label: msg`Generated`, cls: 'bg-white/70 dark:bg-white/10 text-foreground-secondary' },
  envoye: { label: msg`Under review`, cls: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300' },
  valide: { label: msg`Validated`, cls: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300' },
  rejete: { label: msg`Discarded`, cls: 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300' },
  publie: { label: msg`Published`, cls: 'bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300' },
};

export const NewsletterPanel: React.FC<{
  slug: string;
  structName: string;
  /** Lab acronym (LABO column of the Annuaire) — scope of the
   * recipients. Empty for an aggregate (institution/pole). */
  labo?: string;
  onClose: () => void;
  /** work_id to highlight (validation link sent to the researcher). */
  focusWorkId?: string | null;
}> = ({ slug, structName, labo, onClose, focusWorkId }) => {
  const { t } = useLingui();
  const [items, setItems] = useState<NlItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [numero, setNumero] = useState<string>('');
  const [generating, setGenerating] = useState<{ done: number; remaining: number } | null>(null);
  const [chars, setChars] = useState(300);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const [me, setMe] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const focusRef = useRef<HTMLDivElement | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const rows: NlItem[] = await DirectoryApi.newsletter(slug);
      setItems(rows);
      setError('');
      setNumero((cur) => {
        if (cur) return cur;
        const focus = focusWorkId && rows.find((r) => r.work_id === focusWorkId);
        if (focus) return focus.numero;
        const numeros = [...new Set(rows.map((r) => r.numero).filter(Boolean))].sort();
        return numeros[numeros.length - 1] || new Date().toISOString().slice(0, 7);
      });
    } catch (e: any) {
      setError(apiErrorText(e) || t`Could not load`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [slug]);
  useEffect(() => {
    fetch('/api/me').then((r) => (r.ok ? r.json() : null)).then((u) => setMe(u?.email || u?.preferred_username || u?.name || ''));
  }, []);
  useEffect(() => {
    if (!loading && focusWorkId && focusRef.current) {
      focusRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, focusWorkId]);

  const numeros = useMemo(() => {
    const s = new Set(items.map((i) => i.numero).filter(Boolean));
    s.add(new Date().toISOString().slice(0, 7));
    return [...s].sort().reverse();
  }, [items]);
  const visible = useMemo(() => items.filter((i) => i.numero === numero), [items, numero]);
  const valides = useMemo(
    () => visible.filter((i) => i.statut === 'valide' || i.statut === 'publie'),
    [visible],
  );

  const patchItem = async (id: number, fields: Partial<Record<NewsletterEditableField, string>>, origin?: AuditOrigin) => {
    setSavingId(id);
    try {
      await DirectoryApi.updateNewsletterItem(id, fields, origin);
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...fields } as NlItem : i)));
      setError('');
    } catch (e: any) {
      // The assistant reports the failure in the chat.
      if (origin) throw e;
      setError(t`Could not save: ${apiErrorText(e)}`);
    } finally {
      setSavingId(null);
    }
  };

  /** Generates the missing briefs → number created; `origin`: asked by the assistant, which reports the failure. */
  const generate = async (origin?: AuditOrigin): Promise<number> => {
    setGenerating({ done: 0, remaining: 1 });
    setError('');
    let done = 0;
    try {
      for (;;) {
        const r = await fetch('/api/newsletter/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...originHeaders(origin) },
          body: JSON.stringify({ slug, days: 30, limit: 4, chars }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
        done += (data.created || []).length;
        setGenerating({ done, remaining: data.remaining ?? 0 });
        if (data.error) throw new Error(data.error);
        if (!data.remaining) break;
      }
      await load();
    } catch (e: any) {
      if (origin) throw e;
      setError(t`Generation: ${apiErrorText(e)}`);
    } finally {
      setGenerating(null);
    }
    return done;
  };

  /** Fields of a validated brief: its text as shown, who validated it and when. */
  const validated = (item: NlItem): Partial<Record<NewsletterEditableField, string>> => ({
    statut: 'valide', accroche: item.accroche, resume: item.resume, valide_le: new Date().toISOString(), valide_par: me,
  });
  const liveRef = useRef({ loading: true });
  liveRef.current = { loading };
  usePageSection(hasCapability('HAS_PAGE_CHAT') ? buildNewsletterSection({
    briefs: visible, issue: numero, generating: generating !== null,
    generate: () => generate('assistant'),
    setStatus: (item, statut) => patchItem(item.id, statut === 'valide' ? validated(item) : { statut }, 'assistant'),
    setText: (item, text) => patchItem(item.id, text, 'assistant'),
    live: () => liveRef.current,
  }) : null);

  const validationMailto = (item: NlItem) => {
    const link = `${window.location.origin}${window.location.pathname}?tab=veille&nlItem=${encodeURIComponent(item.work_id)}`;
    const subject = `[${structName}] Votre publication dans la newsletter — relecture demandée`;
    const bodyLines = [
      `Bonjour ${item.chercheur_nom || ''},`.trim(),
      '',
      `Votre publication « ${item.titre} » a été retenue pour la newsletter grand public de ${structName}.`,
      'Une brève de vulgarisation a été générée automatiquement — merci de la relire, la corriger si besoin et la valider ici :',
      '',
      link,
      '',
      'Proposition actuelle :',
      item.accroche,
      item.resume,
      '',
      'Merci !',
    ];
    return `mailto:${encodeURIComponent(item.chercheur_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
  };

  const newsletterHtml = () =>
    renderNewsletter({
      articles: valides.map((i) => ({
        accroche: i.accroche,
        resume: i.resume,
        titre: i.titre,
        doi: i.doi,
        chercheur: i.chercheur_nom
          ? { nom: i.chercheur_nom, photo: i.chercheur_photo, url: i.chercheur_url, labo: i.labs }
          : null,
      })),
      structName,
      footerLine: `Laboratoires : ${[...new Set(valides.flatMap((i) => i.labs.split(', ').filter(Boolean)))].join(', ') || structName}. ${structName} © ${new Date().getFullYear()}.`,
    });

  const download = () => {
    const blob = new Blob([newsletterHtml()], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `newsletter-${slug}-${numero}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copyRecipients = async () => {
    try {
      const wanted = String(labo || '').toUpperCase();
      // People of the directory (already limited to the user's labs by the server); a person belongs to the lab
      // when one of their memberships is in it (one Annuaire row per membership before the API).
      const people = await DirectoryApi.people();
      const emails = [...new Set(
        people
          .filter((p) => !wanted || p.affiliations.some((a) => String(a.structureName || '').toUpperCase() === wanted))
          .map((p) => String(p.email || '').trim())
          .filter((e: string) => e.includes('@')),
      )];
      await navigator.clipboard.writeText(emails.join('; '));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (e: any) {
      setError(t`Recipients: ${apiErrorText(e)}`);
    }
  };

  const markPublished = () => {
    valides.filter((i) => i.statut !== 'publie').forEach((i) => patchItem(i.id, { statut: 'publie' }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Tooltip label={t`Back to the watch`}><Button size="lg" onClick={onClose} className="px-3 text-[13px]" aria-label={t`Back to the watch`}>
            <ArrowLeft className="w-4 h-4" />
          </Button></Tooltip>
          <div className="min-w-0">
            <h3 className="font-disp font-semibold text-[15px] text-foreground">
              <Trans>Public newsletter — {structName}</Trans>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              <Trans>Briefs generated from the last 30 days' articles, validated by the researchers, then distributed.</Trans>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            className="w-auto py-1.5 pr-7 text-sm font-semibold cursor-pointer"
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            title={t`Newsletter issue (month)`}>
            {numeros.map((n) => <option key={n} value={n}>{n}</option>)}
          </NativeSelect>
          <label
            className="flex items-center gap-2 text-[12px] text-muted-foreground"
            title={t`Target length of the generated brief (only affects new briefs)`}
          >
            <span className="whitespace-nowrap"><Trans>Length: {chars} chars</Trans></span>
            <input
              type="range"
              min={300}
              max={1000}
              step={50}
              value={chars}
              onChange={(e) => setChars(Number(e.target.value))}
              disabled={!!generating}
              className="w-24 accent-amber-500 cursor-pointer"
            />
          </label>
          <Button size="lg"
            onClick={() => void generate()}
            disabled={!!generating}
            className="px-3 py-1.5 text-[13px] disabled:opacity-60"
            title={t`Generates a public brief (LLM) for each new OpenAlex article ≤ 30 days old`}>
            {generating
              ? <><RefreshCw className="w-4 h-4 animate-spin" /> <Trans>{generating.done} brief(s)… ({generating.remaining} remaining)</Trans></>
              : <><Sparkles className="w-4 h-4" /> <Trans>Generate briefs</Trans></>}
          </Button>
          <Button size="lg"
            onClick={() => setPreview(true)}
            disabled={valides.length === 0}
            className="px-3 py-1.5 text-[13px] disabled:opacity-60"
            title={valides.length ? t`Newsletter preview (validated briefs)` : t`No validated brief for this issue`}>
            <Eye className="w-4 h-4" /> <Trans>Preview ({valides.length})</Trans>
          </Button>
        </div>
      </div>

      {error && (
        <Card className="p-3 text-sm text-rose-700 dark:text-rose-300">{error}</Card>
      )}

      {loading ? (
        <Card className="p-6 text-sm text-muted-foreground"><Trans>Loading…</Trans></Card>
      ) : visible.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          <Trans>No brief for issue {numero}. Click “Generate briefs” to popularise the articles published in the last 30 days.</Trans>
        </Card>
      ) : (
        visible.map((item) => {
          const focused = focusWorkId === item.work_id;
          return (
            <div
              key={item.id}
              ref={focused ? focusRef : undefined}
              className={cardVariants({ className: `p-4 flex flex-col gap-2 ${focused ? 'ring-2 ring-warning/70' : ''}` })}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUT_META[item.statut]?.cls || ''}`}>
                  {STATUT_META[item.statut] ? t(STATUT_META[item.statut].label) : item.statut}
                  {item.statut === 'valide' && item.valide_par ? ` · ${item.valide_par}` : ''}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {item.date_publication}{item.journal ? ` · ${item.journal}` : ''}{item.labs ? ` · ${item.labs}` : ''}
                </span>
              </div>
              {item.chercheur_nom && (
                <div className="flex items-center gap-2">
                  {item.chercheur_photo ? (
                    <img
                      src={item.chercheur_photo}
                      alt={item.chercheur_nom}
                      className="w-9 h-9 rounded-full object-cover border border-white/70 dark:border-white/15"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-black text-white font-bold text-sm flex items-center justify-center">
                      {item.chercheur_nom.trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="text-sm font-semibold text-foreground">
                    {item.chercheur_url ? (
                      <a href={item.chercheur_url} target="_blank" rel="noreferrer" className="hover:underline">
                        {item.chercheur_nom}
                      </a>
                    ) : item.chercheur_nom}
                    {item.labs && (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">· {item.labs}</span>
                    )}
                  </span>
                </div>
              )}
              <Input
                className="w-full py-1.5 text-sm font-semibold"
                value={item.accroche}
                placeholder={t`Hook (emoji + question or concrete sentence)`}
                onChange={(e) => setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, accroche: e.target.value } : i)))} />
              <Textarea
                className="w-full py-2 text-sm leading-relaxed"
                rows={3}
                value={item.resume}
                placeholder={t`Public brief (2-3 sentences)`}
                onChange={(e) => setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, resume: e.target.value } : i)))} />
              <p className="text-[11px] italic text-muted-foreground">
                <Trans>Original title: {item.titre}</Trans>
                {item.doi && (
                  <> · <a className="underline" href={`https://doi.org/${item.doi}`} target="_blank" rel="noreferrer">DOI</a></>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="lg"
                  onClick={() => patchItem(item.id, { accroche: item.accroche, resume: item.resume })}
                  disabled={savingId === item.id}
                  className="px-3 py-1 text-xs disabled:opacity-60">
                  <Save className="w-3.5 h-3.5" /> <Trans>Save</Trans>
                </Button>
                {item.chercheur_email ? (
                  <a
                    href={validationMailto(item)}
                    onClick={async () => {
                      // mailto: has no JS success signal (missing/misconfigured mail client =
                      // silent no-op): « envoyé » is only set if the user confirms
                      // they actually composed/sent the message, rather than presuming it from
                      // the click alone (review lot 9b — no other action allowed fixing a
                      // wrongly set « envoyé » status).
                      if (await askConfirm({ title: t`Open the mail client and mark this item as “sent”?`, confirmLabel: t`Mark as sent` })) {
                        patchItem(item.id, { statut: 'envoye' });
                      }
                    }}
                    className={buttonVariants({ size: 'sm' })}
                    title={t`Request validation from ${item.chercheur_nom || item.chercheur_email}`}
                  >
                    <Mail className="w-3.5 h-3.5" /> <Trans>Request validation ({item.chercheur_nom || item.chercheur_email})</Trans>
                  </a>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    <Trans>No researcher matched in the directory</Trans>
                  </span>
                )}
                {item.statut !== 'valide' && item.statut !== 'publie' && (
                  <Button size="lg"
                    onClick={() => patchItem(item.id, validated(item))}
                    className="px-3 py-1 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" /> <Trans>Validate</Trans>
                  </Button>
                )}
                {item.statut !== 'rejete' ? (
                  <Button size="lg"
                    onClick={() => patchItem(item.id, { statut: 'rejete' })}
                    className="px-3 py-1 text-xs">
                    <XCircle className="w-3.5 h-3.5" /> <Trans>Discard</Trans>
                  </Button>
                ) : (
                  <Button size="lg"
                    onClick={() => patchItem(item.id, { statut: 'genere' })}
                    className="px-3 py-1 text-xs">
                    <RotateCcw className="w-3.5 h-3.5" /> <Trans>Reopen</Trans>
                  </Button>
                )}
              </div>
            </div>
          );
        })
      )}

      {preview && (
        <Dialog open onOpenChange={(open) => { if (!open) setPreview(false); }}>
          <DialogContent variant="bare" className="bg-popover rounded-2xl shadow-xl max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-black/10 dark:border-white/10">
              <DialogTitle className="font-semibold text-sm tracking-normal">
                <Trans>Preview</Trans> — <Plural value={valides.length} one="# validated brief" other="# validated briefs" /> · {numero}
              </DialogTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="lg" onClick={download} className="px-3 text-xs">
                  <Download className="w-3.5 h-3.5" /> <Trans>Download the HTML</Trans>
                </Button>
                <Button size="lg" onClick={copyRecipients} className="px-3 text-xs">
                  <Users className="w-3.5 h-3.5" /> {copied ? t`Recipients copied ✓` : t`Copy recipients`}
                </Button>
                <Button size="lg" onClick={markPublished} className="px-3 text-xs">
                  <CheckCircle2 className="w-3.5 h-3.5" /> <Trans>Mark as published</Trans>
                </Button>
                <Button size="lg" onClick={() => setPreview(false)} className="px-3 text-xs">
                  <Trans>Close</Trans>
                </Button>
              </div>
            </div>
            <iframe title={t`Newsletter preview`} className="w-full flex-1 min-h-[60vh] bg-white" srcDoc={newsletterHtml()} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};
