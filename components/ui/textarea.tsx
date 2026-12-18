import type * as React from 'react';
import { cn } from '../../lib/utils';
import { fieldClass } from './fieldStyles';

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(fieldClass, className)} {...props} />;
}

export { Textarea };
