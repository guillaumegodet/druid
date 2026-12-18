import type * as React from 'react';
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog';
import { cn } from '../../lib/utils';
import { Button } from './button';

/**
 * Confirmation window drawn by Base UI: like Dialog (portal, focus kept inside and given back, Escape),
 * but a click outside does not close it and the user has to answer. Focus starts on the first button of
 * the footer, so put the cancel button first: Enter right after opening never runs the action.
 *
 *   <AlertDialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
 *     <AlertDialogContent>
 *       <AlertDialogTitle>Delete the group?</AlertDialogTitle>
 *       <AlertDialogFooter>
 *         <AlertDialogCancel>Cancel</AlertDialogCancel>
 *         <AlertDialogAction variant="destructive" onClick={onConfirm}>Delete</AlertDialogAction>
 *
 * For a plain question asked from an event handler, `askConfirm()` (lib/confirm.ts) is shorter.
 */
function AlertDialog(props: AlertDialogPrimitive.Root.Props) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

type AlertDialogContentProps = Omit<AlertDialogPrimitive.Popup.Props, 'className'> & { className?: string };

function AlertDialogContent({ className, children, ...props }: AlertDialogContentProps) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop data-slot="alert-dialog-backdrop" className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-xs" />
      <AlertDialogPrimitive.Viewport className="fixed inset-0 z-[70] flex items-center justify-center p-4">
        <AlertDialogPrimitive.Popup
          data-slot="alert-dialog-content"
          className={cn(
            'grid w-full max-w-md gap-4 rounded-hero border border-white/50 bg-cream-100 p-6 text-foreground shadow-soft-lg outline-hidden dark:border-white/10 dark:bg-[#201e1a]',
            className,
          )}
          {...props}
        >
          {children}
        </AlertDialogPrimitive.Popup>
      </AlertDialogPrimitive.Viewport>
    </AlertDialogPrimitive.Portal>
  );
}

type AlertDialogTitleProps = Omit<AlertDialogPrimitive.Title.Props, 'className'> & { className?: string };

/** The question (an <h2>), the accessible name of the window. */
function AlertDialogTitle({ className, ...props }: AlertDialogTitleProps) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn('font-disp text-base font-semibold tracking-tight text-balance text-foreground', className)}
      {...props}
    />
  );
}

type AlertDialogDescriptionProps = Omit<AlertDialogPrimitive.Description.Props, 'className'> & { className?: string };

function AlertDialogDescription({ className, ...props }: AlertDialogDescriptionProps) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn('text-sm whitespace-pre-line text-foreground-secondary', className)}
      {...props}
    />
  );
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn('flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

/** Answers yes: the caller closes the window in its onClick. */
function AlertDialogAction({ size = 'sm', ...props }: React.ComponentProps<typeof Button>) {
  return <Button data-slot="alert-dialog-action" size={size} {...props} />;
}

type AlertDialogCancelProps = Omit<AlertDialogPrimitive.Close.Props, 'className' | 'render'> & { className?: string };

/** Answers no: closes the window (onOpenChange(false)), like Escape. */
function AlertDialogCancel({ className, ...props }: AlertDialogCancelProps) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      render={<Button size="sm" className={className} />}
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
};
