import { useEffect, useState } from 'react';
import { useLingui } from '@lingui/react/macro';
import { registerDialogHost, type DialogRequest } from '../lib/confirm';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from './ui/alert-dialog';

type Queued = DialogRequest & { id: number };
let lastId = 0;

/**
 * Draws the questions of askConfirm() and the notices of showNotice() (lib/confirm.ts), one at a time in
 * the order they came. Mounted once, next to <App/>.
 */
export function ConfirmHost() {
  const { t } = useLingui();
  const [queue, setQueue] = useState<Queued[]>([]);
  // Closed but not yet unmounted: Base UI gives the focus back to the opener once the close is complete
  const [closing, setClosing] = useState(false);

  useEffect(() => registerDialogHost((request) => setQueue((q) => [...q, { ...request, id: ++lastId }])), []);

  const current = queue[0];
  const answer = (ok: boolean) => {
    if (!current || closing) return;
    if (current.kind === 'confirm') current.resolve(ok);
    else current.resolve();
    setClosing(true);
  };

  if (!current) return null;
  const { options } = current;
  return (
    <AlertDialog
      key={current.id}
      open={!closing}
      onOpenChange={(open) => { if (!open) answer(false); }}
      onOpenChangeComplete={(open) => { if (!open) { setClosing(false); setQueue((q) => q.slice(1)); } }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>{options.title}</AlertDialogTitle>
        {options.description && <AlertDialogDescription>{options.description}</AlertDialogDescription>}
        <AlertDialogFooter>
          {current.kind === 'confirm' ? (
            <>
              <AlertDialogCancel>{current.options.cancelLabel ?? t`Cancel`}</AlertDialogCancel>
              <AlertDialogAction
                variant={current.options.destructive ? 'destructive-solid' : 'primary'}
                onClick={() => answer(true)}
              >
                {current.options.confirmLabel ?? t`Confirm`}
              </AlertDialogAction>
            </>
          ) : (
            <AlertDialogAction variant="primary" onClick={() => answer(true)}>{t`OK`}</AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
