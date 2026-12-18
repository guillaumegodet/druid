import type * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/**
 * Small rounded label: a status (present, leaving, active…) or an external identifier (ORCID, HAL,
 * IdRef, Scopus). Status tints are the semantic colors at low opacity, with the text in the full color.
 */
const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold whitespace-nowrap [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        success: 'bg-[rgba(46,160,102,.16)] text-success dark:bg-[rgba(46,160,102,.22)]',
        warning: 'bg-[rgba(224,158,42,.18)] text-warning dark:bg-[rgba(224,158,42,.22)]',
        destructive: 'bg-[rgba(214,69,69,.14)] text-destructive dark:bg-[rgba(214,69,69,.22)]',
        info: 'bg-[rgba(59,91,219,.12)] text-[#3b5bdb] dark:bg-[rgba(59,91,219,.25)] dark:text-[#9db1f2]',
        neutral: 'bg-ink/10 text-muted-foreground dark:bg-white/10',
        /** Absence of a value (« No status »): the faintest tint, text still readable */
        empty: 'bg-ink/5 text-muted-foreground dark:bg-white/5',
        orcid: 'rounded-lg font-bold bg-orcid text-ink',
        hal: 'rounded-lg font-bold bg-ink text-white dark:bg-[#f5f2ea] dark:text-ink',
        idref: 'rounded-lg font-bold border border-ink/15 bg-white text-ink dark:border-white/15 dark:bg-white/10 dark:text-[#e7e2d6]',
        scopus: 'rounded-lg font-bold bg-scopus text-white',
      },
      size: {
        default: 'h-7 px-3 text-xs [&_svg:not([class*="size-"])]:size-3',
        sm: 'h-6 px-2.5 text-[11px] [&_svg:not([class*="size-"])]:size-3',
      },
    },
    defaultVariants: { variant: 'neutral', size: 'default' },
  },
);

type BadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}

export { Badge };
