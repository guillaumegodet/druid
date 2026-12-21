import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { cn } from '../../lib/utils';

/**
 * Menu opened by a button, drawn by Base UI: rendered in a portal and placed against its button (it flips
 * when there is no room), arrow keys move between the items, typing a letter jumps to an item, Escape and a
 * click outside close it, and focus goes back to the button. An item runs its onClick and closes the menu.
 *
 *   <DropdownMenu>
 *     <DropdownMenuTrigger className={buttonVariants({ size: 'lg' })}><FileDown /> Export</DropdownMenuTrigger>
 *     <DropdownMenuContent align="end" className="w-48">
 *       <DropdownMenuItem onClick={exportCsv}>CSV</DropdownMenuItem>
 *       <DropdownMenuSeparator />
 *       <DropdownMenuItem variant="destructive" onClick={remove}>Delete</DropdownMenuItem>
 */
function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

type DropdownMenuTriggerProps = Omit<MenuPrimitive.Trigger.Props, 'className'> & { className?: string };

function DropdownMenuTrigger({ className, ...props }: DropdownMenuTriggerProps) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" className={className} {...props} />;
}

type DropdownMenuContentProps = Omit<MenuPrimitive.Popup.Props, 'className'> &
  Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'> & { className?: string };

function DropdownMenuContent({
  align = 'start',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 8,
  className,
  ...props
}: DropdownMenuContentProps) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="z-[65] outline-hidden" align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            'max-h-(--available-height) min-w-40 overflow-y-auto rounded-2xl border border-white/60 bg-cream-100 p-1.5 text-foreground shadow-soft-lg outline-hidden dark:border-white/10 dark:bg-[#201e1a]',
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

type DropdownMenuItemProps = Omit<MenuPrimitive.Item.Props, 'className'> & {
  className?: string;
  /** destructive: red text, for an item that removes something */
  variant?: 'default' | 'destructive';
};

function DropdownMenuItem({ className, variant = 'default', ...props }: DropdownMenuItemProps) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={cn(
        'flex w-full cursor-default items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-[13px] font-semibold text-foreground outline-hidden select-none data-highlighted:bg-accent/15 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
        variant === 'destructive' && 'text-destructive data-highlighted:bg-destructive/10',
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSeparator({ className, ...props }: Omit<MenuPrimitive.Separator.Props, 'className'> & { className?: string }) {
  return <MenuPrimitive.Separator data-slot="dropdown-menu-separator" className={cn('my-1 h-px bg-border', className)} {...props} />;
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
};
