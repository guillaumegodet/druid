import type * as React from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cn } from '../../lib/utils';

/**
 * Modal window drawn by Base UI: rendered in a portal at the end of <body> (never trapped in a glass card,
 * whose backdrop-filter would make it the containing block of a fixed element), focus kept inside and
 * given back to the opener on close, Escape and a click outside close it, aria-modal and the title as its
 * accessible name.
 *
 *   <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
 *     <DialogContent className="max-w-md">
 *       <DialogTitle>…</DialogTitle> …
 *
 * `dismissible={false}` keeps it open on a click outside (a form with unsaved input); Escape still goes
 * through onOpenChange, where the caller may ignore it while saving.
 */
type DialogProps = DialogPrimitive.Root.Props & { dismissible?: boolean };

function Dialog({ dismissible = true, ...props }: DialogProps) {
  return <DialogPrimitive.Root data-slot="dialog" disablePointerDismissal={!dismissible} {...props} />;
}

type DialogContentProps = Omit<DialogPrimitive.Popup.Props, 'className'> & {
  className?: string;
  /** panel: the cream window of most dialogs; bare: no surface, the caller draws it (glass of the reports) */
  variant?: 'panel' | 'bare';
};

function DialogContent({ className, variant = 'panel', children, ...props }: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop data-slot="dialog-backdrop" className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-xs" />
      <DialogPrimitive.Viewport className="fixed inset-0 z-[60] flex items-center justify-center p-4">
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className={cn(
            'w-full outline-hidden',
            variant === 'panel' &&
              'overflow-hidden rounded-hero border border-white/50 bg-cream-100 text-foreground shadow-soft-lg dark:border-white/10 dark:bg-[#201e1a]',
            className,
          )}
          {...props}
        >
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  );
}

type DialogTitleProps = Omit<DialogPrimitive.Title.Props, 'className'> & { className?: string };

/** Title of the dialog (an <h2>), its accessible name: every dialog has one. */
function DialogTitle({ className, ...props }: DialogTitleProps) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('font-disp text-lg font-bold tracking-tight text-foreground', className)}
      {...props}
    />
  );
}

export { Dialog, DialogContent, DialogTitle };
