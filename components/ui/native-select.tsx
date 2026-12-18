import type * as React from 'react';
import { cn } from '../../lib/utils';
import { fieldClass } from './fieldStyles';

/**
 * Native <select> with the field look. It stays native on purpose: the browser's own list is accessible
 * and suits long lists of labs; index.css gives its options readable colors in both modes.
 */
function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return <select data-slot="native-select" className={cn(fieldClass, className)} {...props} />;
}

export { NativeSelect };
