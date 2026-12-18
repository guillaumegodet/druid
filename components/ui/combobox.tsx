import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import { Check, Search } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Choice in a long list, with a search field, drawn by Base UI: a button opens a panel (portal, placed
 * against the button) whose search field takes the focus; the arrows move in the list, Enter picks,
 * Escape and a click outside close, and focus goes back to the button. `multiple` keeps the panel open
 * and ticks the items. Matching ignores case and accents; pass `filter` for another rule.
 *
 *   <Combobox items={values} value={selected} onValueChange={setSelected} multiple itemToStringLabel={labelOf}>
 *     <ComboboxTrigger ref={triggerRef} className="…">Lab</ComboboxTrigger>
 *     <ComboboxContent anchor={triggerRef}>
 *       <ComboboxInput placeholder="Search…" aria-label="Search a lab" />
 *       <ComboboxEmpty>No match.</ComboboxEmpty>
 *       <ComboboxList>{(v: string) => <ComboboxItem key={v} value={v}>{labelOf(v)}</ComboboxItem>}</ComboboxList>
 *     </ComboboxContent>
 *   </Combobox>
 */
const Combobox = ComboboxPrimitive.Root;

type ComboboxTriggerProps = Omit<ComboboxPrimitive.Trigger.Props, 'className'> & { className?: string };

function ComboboxTrigger({ className, ...props }: ComboboxTriggerProps) {
  return <ComboboxPrimitive.Trigger data-slot="combobox-trigger" className={className} {...props} />;
}

type ComboboxContentProps = Omit<ComboboxPrimitive.Popup.Props, 'className'> &
  Pick<ComboboxPrimitive.Positioner.Props, 'align' | 'side' | 'sideOffset' | 'anchor'> & { className?: string };

/** The panel. Pass the trigger's ref as `anchor`: Base UI anchors to the search field otherwise, which
 *  lives inside this very panel. */
function ComboboxContent({ align = 'start', side = 'bottom', sideOffset = 6, anchor, className, ...props }: ComboboxContentProps) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner
        className="z-[65] outline-hidden"
        align={align}
        side={side}
        sideOffset={sideOffset}
        anchor={anchor}
        // Stays below its button and shrinks to the room left, rather than jumping above it as the list filters
        collisionAvoidance={{ side: 'none', fallbackAxisSide: 'none' }}
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className={cn(
            'flex max-h-[min(var(--available-height),22rem)] w-72 flex-col gap-1 rounded-2xl border border-white/60 bg-cream-100 p-1.5 text-foreground shadow-soft-lg outline-hidden dark:border-white/10 dark:bg-[#201e1a]',
            className,
          )}
          {...props}
        />
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

type ComboboxInputProps = Omit<ComboboxPrimitive.Input.Props, 'className'> & { className?: string };

/** Search field at the top of the panel; give it an aria-label. */
function ComboboxInput({ className, ...props }: ComboboxInputProps) {
  return (
    <div className={cn('relative shrink-0', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <ComboboxPrimitive.Input
        data-slot="combobox-input"
        className="h-9 w-full rounded-xl border border-input bg-white/80 pr-2.5 pl-8 text-[13px] text-foreground outline-hidden placeholder:text-muted-foreground focus-visible:border-ring dark:bg-white/5"
        {...props}
      />
    </div>
  );
}

type ComboboxListProps = Omit<ComboboxPrimitive.List.Props, 'className'> & { className?: string };

function ComboboxList({ className, ...props }: ComboboxListProps) {
  return <ComboboxPrimitive.List data-slot="combobox-list" className={cn('min-h-0 flex-1 overflow-y-auto', className)} {...props} />;
}

type ComboboxItemProps = Omit<ComboboxPrimitive.Item.Props, 'className'> & { className?: string };

/** An option; a tick marks the selected ones. */
function ComboboxItem({ className, children, ...props }: ComboboxItemProps) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        'flex cursor-default items-center gap-2 rounded-xl py-1.5 pr-2.5 pl-2 text-[12.5px] font-semibold text-foreground outline-hidden select-none data-highlighted:bg-accent/15 data-disabled:pointer-events-none data-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <ComboboxPrimitive.ItemIndicator>
          <Check className="size-3.5" />
        </ComboboxPrimitive.ItemIndicator>
      </span>
      {children}
    </ComboboxPrimitive.Item>
  );
}

function ComboboxEmpty({ className, ...props }: Omit<ComboboxPrimitive.Empty.Props, 'className'> & { className?: string }) {
  return <ComboboxPrimitive.Empty data-slot="combobox-empty" className={cn('px-2.5 text-[12.5px] text-muted-foreground empty:hidden', className)} {...props} />;
}

export { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger };
