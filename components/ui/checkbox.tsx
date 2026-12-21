import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Checkbox drawn by Base UI (a native input stays underneath for forms). Checked: ink in light mode,
 * yellow in dark mode (the primary color; the dark: checked classes outrank the dark: unchecked ones). Change
 * handler: onCheckedChange(checked).
 */
type CheckboxProps = Omit<CheckboxPrimitive.Root.Props, 'className'> & { className?: string };

function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer relative inline-flex size-4 shrink-0 items-center justify-center rounded-[5px] border border-ink/30 bg-white align-[-3px] transition-colors after:absolute after:-inset-2 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[checked]:border-primary data-[checked]:bg-primary data-[checked]:text-primary-foreground dark:border-white/30 dark:bg-white/10 dark:data-[checked]:border-primary dark:data-[checked]:bg-primary',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="grid place-content-center">
        <Check className="size-3" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
