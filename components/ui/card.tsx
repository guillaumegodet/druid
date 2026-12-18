import type * as React from 'react';
import { cn } from '../../lib/utils';

/**
 * Frosted glass panel on the cream page (the former glass-card / glass-card-strong). `strong` is more
 * opaque and has no shadow: panels inside a panel, menus. Colors come from the card variable of index.css.
 */
type CardProps = React.ComponentProps<'div'> & { variant?: 'glass' | 'strong' };

function Card({ className, variant = 'glass', ...props }: CardProps) {
  return (
    <div
      data-slot="card"
      className={cn(
        'rounded-panel border backdrop-blur-xl',
        variant === 'strong'
          ? 'border-white/80 bg-white/75 dark:border-white/10 dark:bg-white/10'
          : 'border-white/70 bg-card shadow-soft dark:border-white/10',
        className,
      )}
      {...props}
    />
  );
}

export { Card };
