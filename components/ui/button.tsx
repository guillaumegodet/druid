import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/**
 * Druid button: a pill in the display font. Variants follow the semantic colors of index.css, so a
 * single class set covers light and dark mode. The keyboard focus outline comes from the base layer
 * of index.css (:focus-visible), like every other clickable element. A disabled button keeps its
 * pointer events, so that its title (the reason it is disabled) still shows on hover.
 */
const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center rounded-full font-disp font-semibold whitespace-nowrap transition-colors select-none disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** Light pill (the former btn-pill), for most actions */
        default:
          'border border-white/80 bg-white/75 text-foreground hover:bg-white dark:border-white/15 dark:bg-white/10 dark:hover:bg-white/15',
        /** Main action of a screen: ink in light mode, yellow in dark mode (the former btn-pill-dark) */
        primary: 'bg-primary text-primary-foreground hover:bg-black dark:hover:bg-accent-strong',
        /** Yellow in both modes (the former btn-pill-accent) */
        accent: 'border border-accent-strong bg-accent text-accent-foreground hover:bg-accent-strong',
        /** Validation that writes (save, attach, confirm): solid green */
        success: 'bg-[#1f7a4d] text-white hover:bg-[#186540]',
        /** Discreet action, no background until hovered */
        ghost: 'border border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
        /** Discreet action that removes or rejects: red on hover */
        'ghost-destructive':
          'border border-transparent text-muted-foreground hover:border-destructive/35 hover:bg-destructive/10 hover:text-destructive',
        /** Destructive action: light pill with red text */
        destructive:
          'border border-white/80 bg-white/75 text-destructive hover:bg-white dark:border-white/15 dark:bg-white/10 dark:hover:bg-white/15',
        /** Confirmation of a destructive action (confirmation window): solid red */
        'destructive-solid': 'bg-destructive text-background hover:bg-destructive/90',
        link: 'text-link underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 gap-2 px-5 text-[13px] [&_svg:not([class*="size-"])]:size-4',
        lg: 'h-11 gap-2 px-5 text-sm [&_svg:not([class*="size-"])]:size-4',
        sm: 'h-8 gap-1.5 px-3.5 text-[12px] [&_svg:not([class*="size-"])]:size-3.5',
        xs: 'gap-1 px-2.5 py-1 text-[12px] [&_svg:not([class*="size-"])]:size-3.5',
        icon: 'size-10 [&_svg:not([class*="size-"])]:size-4',
        'icon-sm': 'size-8 [&_svg:not([class*="size-"])]:size-3.5',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0' }],
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

// className as a plain string: Base UI also accepts a function of the state, which cn() cannot merge
type ButtonProps = Omit<ButtonPrimitive.Props, 'className'> & VariantProps<typeof buttonVariants> & { className?: string };

function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
