import type * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Spinning loader (the arrows Druid uses for every wait). Decorative by default: next to a text that says
 * what is loading, or inside a button. Given a label, it is announced to screen readers as a status.
 */
type SpinnerProps = React.ComponentProps<'svg'> & { label?: string };

function Spinner({ className, label, ...props }: SpinnerProps) {
  return (
    <RefreshCw
      data-slot="spinner"
      {...(label ? { role: 'status', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn('size-4 shrink-0 animate-spin', className)}
      {...props}
    />
  );
}

export { Spinner };
