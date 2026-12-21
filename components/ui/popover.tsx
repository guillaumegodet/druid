import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { cn } from '../../lib/utils';

/**
 * Panel opened by a button, drawn by Base UI: rendered in a portal and placed against its button (it flips
 * when there is no room), Escape and a click outside close it, focus moves into it on open and back to the
 * button on close. For a panel of fields or switches (filters, account settings); a list of actions is a
 * DropdownMenu instead.
 *
 *   <Popover>
 *     <PopoverTrigger className={buttonVariants()}>More filters</PopoverTrigger>
 *     <PopoverContent align="start" className="w-72">…fields…</PopoverContent>
 *   </Popover>
 */
function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

type PopoverTriggerProps = Omit<PopoverPrimitive.Trigger.Props, 'className'> & { className?: string };

function PopoverTrigger({ className, ...props }: PopoverTriggerProps) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" className={className} {...props} />;
}

type PopoverContentProps = Omit<PopoverPrimitive.Popup.Props, 'className'> &
  Pick<PopoverPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'> & { className?: string };

function PopoverContent({ align = 'start', alignOffset = 0, side = 'bottom', sideOffset = 8, className, ...props }: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner className="z-[65] outline-hidden" align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset}>
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            'max-h-(--available-height) overflow-y-auto rounded-2xl border border-white/60 bg-cream-100 p-1.5 text-foreground shadow-soft-lg outline-hidden dark:border-white/10 dark:bg-[#201e1a]',
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverContent, PopoverTrigger };
