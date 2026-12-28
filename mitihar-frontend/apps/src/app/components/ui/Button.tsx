import React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from './utils';

const buttonVariants = cva('btn', {
  variants: {
    variant: {
      soft: '',
      lime: 'btn-lime',            // the one main action, on the teal header
      primary: 'btn-solid',
      outline: 'btn-line',
      danger: 'btn-danger',
      destructive: 'btn-danger-solid',
      ghost: 'btn-ghost',
    },
    size: { md: '', sm: 'btn-sm' },
  },
  defaultVariants: { variant: 'soft', size: 'md' },
});

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Shows a spinner and blocks a second press. */
  busy?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, busy = false, disabled, children, ...props }, ref) => {
    const classes = cn(buttonVariants({ variant, size }), className);
    if (asChild) return <Slot ref={ref} className={classes} {...props}>{children}</Slot>;
    return (
      <button ref={ref} type="button" className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
        {busy && <Loader2 className="animate-spin" aria-hidden />}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';
