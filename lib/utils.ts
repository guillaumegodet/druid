import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The radii and shadows of the index.css theme, so that `rounded-card` replaces `rounded-panel`
// instead of both being kept (tailwind-merge only knows the default scale).
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['card', 'panel', 'hero'],
      shadow: ['soft', 'soft-lg', 'pixel', 'pixel-hover', 'nav-active'],
    },
  },
});

/**
 * Joins class names and resolves Tailwind conflicts (the last one wins: `cn('px-5', 'px-3')` gives `px-3`).
 * Used by components/ui/, where a caller's className refines the component's own classes.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
