import React, { useEffect, useState } from 'react';
import { DownloadCloud, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Trans, useLingui } from '@lingui/react/macro';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export interface LdapLookupOutcome {
  tone: 'ok' | 'warn';
  lines: string[];
}

interface Props {
  uid: string;
  onUidChange: (uid: string) => void;
  /** Fetches the LDAP entry and fills the record; rejects with a displayable message. */
  onLookup: (uid: string) => Promise<LdapLookupOutcome>;
  /** Runs the lookup once on mount (record opened by « Create » of the LDAP arrivals). */
  autoRun?: boolean;
}

/**
 * UID field of a record being created, with « Fill from LDAP »: the directory entry fills the
 * civil status, email, grade, employment and lab (lib/ldapPerson.ts). Enter triggers the lookup.
 */
export const LdapUidLookup: React.FC<Props> = ({ uid, onUidChange, onLookup, autoRun = false }) => {
  const { t } = useLingui();
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<LdapLookupOutcome | null>(null);
  const [error, setError] = useState('');

  const run = async () => {
    if (!uid.trim() || loading) return;
    setLoading(true);
    setError('');
    setOutcome(null);
    try {
      setOutcome(await onLookup(uid.trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (autoRun) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="md:col-span-2">
      <label className="block text-xs text-muted-foreground mb-1"><Trans>UID (Dyna)</Trans></label>
      <div className="flex gap-2">
        <Input
          value={uid}
          onChange={(e) => { onUidChange(e.target.value); setOutcome(null); setError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void run(); } }}
          placeholder={t`e.g. dupont-j`}
          className="font-mono flex-1 min-w-0" />
        <Button size="lg" className="shrink-0" onClick={() => void run()} disabled={!uid.trim() || loading}>
          {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <DownloadCloud className="w-4 h-4" />}
          <Trans>Fill from LDAP</Trans>
        </Button>
      </div>
      {!outcome && !error && (
        <p className="mt-1.5 text-[12px] text-muted-foreground">
          <Trans>Enter the directory identifier, then fill the record from LDAP: name, title, email, date of birth, grade, employment and lab.</Trans>
        </p>
      )}
      {error && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-destructive">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{error}
        </p>
      )}
      {outcome && (
        <div className={`mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold ${outcome.tone === 'ok' ? 'text-success' : 'text-warning'}`}>
          {outcome.tone === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
          <div>{outcome.lines.map((l) => <p key={l}>{l}</p>)}</div>
        </div>
      )}
    </div>
  );
};
