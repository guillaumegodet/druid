import { createContext, useContext, useState } from 'react';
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
 *
 * Under <SidePanelContext value> (a 400 px panel docked on the right of the screen, marked `data-side-panel`), the
 * window covers the screen but not the panel, which stays usable: a click in it does not close the window.
 */
type DialogProps = DialogPrimitive.Root.Props & { dismissible?: boolean };

/** A panel is docked beside the screen (the assistant, components/layout/MainLayout.tsx). */
const SidePanelContext = createContext(false);

const inSidePanel = (target: EventTarget | null | undefined): boolean =>
  target instanceof Element && !!target.closest('[data-side-panel]');

function Dialog({ dismissible = true, onOpenChange, ...props }: DialogProps) {
  const beside = useContext(SidePanelContext);
  return (
    <DialogPrimitive.Root
      data-slot="dialog"
      modal={!beside}
      disablePointerDismissal={!dismissible}
      onOpenChange={(open, details) => {
        // Not modal, it would also close when the focus leaves it; only a click on the screen behind closes it.
        if (!open && (details.reason === 'focus-out' || (details.reason === 'outside-press' && inSidePanel(details.event.target)))) {
          details.cancel();
          return;
        }
        onOpenChange?.(open, details);
      }}
      {...props}
    />
  );
}

type DialogContentProps = Omit<DialogPrimitive.Popup.Props, 'className'> & {
  className?: string;
  /** panel: the cream window of most dialogs; bare: no surface, the caller draws it (glass of the reports) */
  variant?: 'panel' | 'bare';
};

function DialogContent({ className, variant = 'panel', children, initialFocus, ...props }: DialogContentProps) {
  const beside = useContext(SidePanelContext);
  // Opened from the panel: the person goes on writing in it, the focus stays there.
  const [fromPanel] = useState(() => beside && inSidePanel(document.activeElement));
  const room = beside && 'right-[400px]';
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop data-slot="dialog-backdrop" className={cn('fixed inset-0 z-[60] bg-black/40 backdrop-blur-xs', room)} />
      <DialogPrimitive.Viewport className={cn('fixed inset-0 z-[60] flex items-center justify-center p-4', room)}>
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          initialFocus={fromPanel ? false : initialFocus}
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

export { Dialog, DialogContent, DialogTitle, SidePanelContext };
