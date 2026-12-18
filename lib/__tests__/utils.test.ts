import { describe, expect, it } from 'vitest';
import { cn } from '../utils';

describe('cn', () => {
  it('lets the caller override the component classes', () => {
    expect(cn('h-10 px-5 text-[13px]', 'h-8 px-3')).toBe('text-[13px] h-8 px-3');
    expect(cn('bg-card shadow-soft', 'bg-accent/25')).toBe('shadow-soft bg-accent/25');
  });

  it('knows the radii and shadows of the theme', () => {
    expect(cn('rounded-panel', 'rounded-card')).toBe('rounded-card');
    expect(cn('shadow-soft', 'shadow-none')).toBe('shadow-none');
  });

  it('keeps a color and a size apart', () => {
    expect(cn('text-foreground text-sm', 'text-[11px]')).toBe('text-foreground text-[11px]');
    expect(cn('text-muted-foreground', 'hover:text-destructive')).toBe('text-muted-foreground hover:text-destructive');
  });
});
