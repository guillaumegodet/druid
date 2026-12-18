import type * as React from 'react';
import { cn } from '../../lib/utils';
import { fieldClass } from './fieldStyles';

function Input({ className, type = 'text', ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" type={type} className={cn(fieldClass, className)} {...props} />;
}

export { Input };
