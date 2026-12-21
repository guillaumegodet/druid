import type * as React from 'react';
import { cn } from '../../lib/utils';

type CardVariant = 'glass' | 'strong';

/**
 * Classes of the frosted glass panel on the cream page (the former glass-card / glass-card-strong), for an
 * element that cannot be a <div> (a <form>, a <nav>, a <button>, a list item). `strong` is more opaque and has
 * no shadow: panels inside a panel, menus. Colors come from the card variable of index.css.
 */
function cardVariants({ variant = 'glass', className }: { variant?: CardVariant; className?: string } = {}) {
  return cn(
    'rounded-panel border backdrop-blur-xl',
    variant === 'strong'
      ? 'border-white/80 bg-white/75 dark:border-white/10 dark:bg-white/10'
      : 'border-white/70 bg-card shadow-soft dark:border-white/10',
    className,
  );
}

type CardProps = React.ComponentProps<'div'> & { variant?: CardVariant };

/** Frosted glass panel rendered as a <div>; see cardVariants for another element. */
function Card({ className, variant = 'glass', ...props }: CardProps) {
  return <div data-slot="card" className={cardVariants({ variant, className })} {...props} />;
}

export { Card, cardVariants };
