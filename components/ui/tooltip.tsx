import type * as React from 'react';
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import { cn } from '../../lib/utils';

/**
 * Label of a button that shows only an icon: appears on hover after a short delay and at once on keyboard
 * focus (unlike `title`, which the keyboard never shows), drawn by Base UI in a portal. The tooltip is not
 * read by screen readers: give the button the same text as aria-label.
 *
 *   <Tooltip label={t`Full screen`}>
 *     <button type="button" aria-label={t`Full screen`}><Maximize2 /></button>
 *   </Tooltip>
 *
 * The child must accept a ref and props (a DOM element or a component from components/ui/).
 */
function Tooltip({
  label,
  children,
  side = 'top',
  className,
}: {
  label: React.ReactNode;
  children: React.ReactElement;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger data-slot="tooltip-trigger" delay={400} render={children} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner side={side} sideOffset={6} className="z-[75]">
          <TooltipPrimitive.Popup
            data-slot="tooltip-content"
            className={cn('max-w-xs rounded-lg bg-ink px-2.5 py-1.5 text-[12px] font-medium text-white shadow-soft dark:bg-[#f5f2ea] dark:text-ink', className)}
          >
            {label}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export { Tooltip };
