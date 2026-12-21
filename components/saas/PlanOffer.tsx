import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Lock, Send, Sparkles, X } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { apiErrorText } from '../../lib/apiErrors';
import { numberLocale } from '../../lib/i18n';
import { getTenantInfo, getUserInfo } from '../../lib/auth';
import { planUnlocking, type PlanFeature } from '../../lib/saas/planFeatures';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { NativeSelect } from '../ui/native-select';
import { Textarea } from '../ui/textarea';
import { Tooltip } from '../ui/tooltip';

/**
 * Plans of a hosted Druid in the interface (docs/domaines/saas.md): a feature the plan locks
 * stays visible with what it brings and the plan that unlocks it (`LockedFeature`), « Request a quote » opens
 * `QuoteDialog` (POST /api/tenant/quote: e-mail to DirlaData), and a trial shows `TrialBanner` at the top of the app.
 * The API refuses the routes of a locked feature anyway (functions/api/_middleware.js).
 */

interface OfferPlan { code: string; label: string; seats: number | null; features?: unknown }
let offerCache: Promise<OfferPlan[]> | null = null;
/** The plans of the deployment, cheapest first (one request per page load). */
const loadPlans = (): Promise<OfferPlan[]> => {
  offerCache ??= fetch('/api/tenant/offer').then((r) => (r.ok ? r.json() : { plans: [] })).then((d) => d.plans || []).catch(() => []);
  return offerCache;
};

const FEATURE_TEXT: Record<PlanFeature, { title: MessageDescriptor; body: MessageDescriptor }> = {
  benchmark: {
    title: msg`Benchmark`,
    body: msg`Position your institution and its labs among comparable universities: Leiden ranking, OpenAlex indicators, peers chosen by you.`,
  },
  reports: {
    title: msg`My reports`,
    body: msg`Build reports from the charts of the dashboards, share them with colleagues and export them as PDF — for a lab assessment, a board or a partner.`,
  },
  calls: {
    title: msg`Calls for proposals`,
    body: msg`The open calls of the funding programmes (Horizon Europe, ANR, Region…) matched with the researchers whose publications relate to them.`,
  },
  media: {
    title: msg`Media watch`,
    body: msg`Press mentions of your researchers and a research newsletter built from the latest publications.`,
  },
  ai: {
    title: msg`AI assistants`,
    body: msg`Summaries of reports and a project assistant, with the language model keys of your institution.`,
  },
};

export const QuoteDialog: React.FC<{ onClose: () => void; feature?: PlanFeature | null; plan?: string | null }> = ({ onClose, feature = null, plan = null }) => {
  const { t } = useLingui();
  const [plans, setPlans] = useState<OfferPlan[]>([]);
  const [code, setCode] = useState(plan || 'complete');
  const [researchers, setResearchers] = useState('');
  const [accounts, setAccounts] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { loadPlans().then(setPlans); }, []);
  const choices = [...plans.filter((p) => p.code !== 'trial').map((p) => ({ code: p.code, label: p.label })), { code: 'onsite', label: t`On site (installed at the institution)` }];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/tenant/quote', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: code, researchers: researchers ? Number(researchers) : null, accounts: accounts ? Number(accounts) : null, message, feature }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setDone(true);
    } catch (err) { setError(apiErrorText(err) || String(err)); } finally { setBusy(false); }
  };
  const field = 'flex flex-col gap-1 text-[12px] font-semibold text-foreground-secondary';
  const input = 'py-1.5 text-sm font-normal';
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-auto p-5 flex flex-col gap-4" aria-label={t`Request a quote`}>
        <div className="flex items-center justify-between">
          <DialogTitle className="text-xl"><Trans>Request a quote</Trans></DialogTitle>
          <Tooltip label={t`Close`}><Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t`Close`}><X className="size-4" /></Button></Tooltip>
        </div>
        {done ? (
          <div className="flex flex-col gap-3 text-[14px] text-foreground">
            <p className="flex items-start gap-2"><CheckCircle2 className="w-5 h-5 text-success shrink-0" />
              <Trans>Your request is sent. We answer you by e-mail ({getUserInfo().email}) with a quote.</Trans></p>
            <Button variant="primary" onClick={onClose} className="self-end h-9 px-4"><Trans>Close</Trans></Button>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <p className="text-[13px] text-foreground-secondary">
              <Trans>Public institutions pay on invoice with a purchase order; the price depends on the number of researchers. Nothing is committed by this request.</Trans>
            </p>
            <label className={field}><Trans>Plan</Trans>
              <NativeSelect className={input} value={code} onChange={(e) => setCode(e.target.value)}>
                {choices.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </NativeSelect>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className={field}><Trans>Researchers (approx.)</Trans>
                <Input className={input} type="number" min={0} max={1000000} value={researchers} onChange={(e) => setResearchers(e.target.value)} />
              </label>
              <label className={field}><Trans>Accounts needed</Trans>
                <Input className={input} type="number" min={0} max={100000} value={accounts} onChange={(e) => setAccounts(e.target.value)} />
              </label>
            </div>
            <label className={field}><Trans>Message (optional)</Trans>
              <Textarea className={`${input} min-h-[90px] rounded-2xl`} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)}
                placeholder={t`Context, deadline, who will use Druid…`} />
            </label>
            {error && <p className="text-[13px] font-semibold text-destructive">{error}</p>}
            <Button type="submit" variant="primary" disabled={busy} className="self-end h-9 gap-1.5 px-4">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} <Trans>Send the request</Trans>
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

/** In place of the content of a feature the plan locks: what it brings, the plan that unlocks it, a quote. */
export const LockedFeature: React.FC<{ feature: PlanFeature }> = ({ feature }) => {
  const { t } = useLingui();
  const [unlocking, setUnlocking] = useState<OfferPlan | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { loadPlans().then((plans) => setUnlocking(planUnlocking(plans, feature))); }, [feature]);
  const text = FEATURE_TEXT[feature];
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <Card className="max-w-lg w-full p-6 flex flex-col gap-3 text-center items-center">
        <div className="w-11 h-11 rounded-full bg-accent/30 flex items-center justify-center"><Lock className="w-5 h-5 text-foreground" /></div>
        <h3 className="font-disp font-bold text-lg text-foreground">{t(text.title)}</h3>
        <p className="text-[14px] leading-relaxed text-foreground-secondary">{t(text.body)}</p>
        <p className="text-[13px] font-semibold text-foreground">
          {unlocking ? t`Available with the ${unlocking.label} plan.` : t`Not included in your plan.`}
        </p>
        <Button variant="primary" onClick={() => setOpen(true)} className="h-9 gap-1.5 px-4">
          <Sparkles className="w-4 h-4" /> <Trans>Request a quote</Trans>
        </Button>
      </Card>
      {open && <QuoteDialog feature={feature} plan={unlocking?.code ?? null} onClose={() => setOpen(false)} />}
    </div>
  );
};


/** Thin banner of a trial: « Trial — powered by Druid », and the quote; of a planned deletion (lot 6 a-3), its date. */
export const TrialBanner: React.FC = () => {
  const [open, setOpen] = useState(false);
  const deleteAfter = getTenantInfo()?.deleteAfter;
  if (deleteAfter) {
    const day = new Date(deleteAfter).toLocaleDateString(numberLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
    return (
      <div className="mb-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-1.5 rounded-full text-[12px] font-semibold bg-[#b23b3b]/15 text-[#8f2c2c] dark:text-[#f08c8c]">
        <span><Trans>This Druid will be deleted on {day}: it is read-only until then.</Trans></span>
      </div>
    );
  }
  if (getTenantInfo()?.plan?.code !== 'trial') return null;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-1.5 rounded-full text-[12px] font-semibold bg-accent/35 dark:bg-accent/15 text-ink dark:text-[#f0c266]">
        <span><Trans>Trial — powered by Druid</Trans></span>
        <button type="button" onClick={() => setOpen(true)} className="underline underline-offset-2 hover:no-underline"><Trans>Discover the plans</Trans></button>
      </div>
      {open && <QuoteDialog onClose={() => setOpen(false)} />}
    </>
  );
};
