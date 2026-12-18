import type * as React from 'react';
import { cn } from '../../lib/utils';

/**
 * Small capitals heading of a block (the former section-label class). Rendered as a <div> unless `as`
 * names a heading level, which screen readers then list in the page outline.
 */
type SectionLabelProps = React.ComponentProps<'div'> & { as?: 'div' | 'span' | 'h2' | 'h3' | 'h4' };

function SectionLabel({ className, as: Tag = 'div', ...props }: SectionLabelProps) {
  return (
    <Tag
      data-slot="section-label"
      className={cn('text-xs font-bold uppercase tracking-[0.09em] text-muted-foreground', className)}
      {...props}
    />
  );
}

export { SectionLabel };
