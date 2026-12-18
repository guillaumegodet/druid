/**
 * Look shared by the form fields of components/ui/ (the former input-soft class): white field on the glass,
 * yellow border and halo on focus. A caller's className refines it, e.g. `h-9 py-1 text-[13px]` for a
 * filter bar.
 */
export const fieldClass =
  'w-full box-border rounded-xl border border-input bg-white px-3 py-2 text-sm font-semibold text-foreground outline-hidden transition-colors focus:border-accent-strong focus:ring-2 focus:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive dark:bg-white/10';
