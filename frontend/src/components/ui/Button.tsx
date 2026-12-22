import React from 'react';
import { cn } from '../../utils/cn';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | 'primary'
    | 'secondary'
    | 'outline'
    | 'danger'
    | 'ghost'
    | 'green'
    | 'gradient'
    | 'glass';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  className = '',
  disabled,
  ...props
}) => {
  const base =
    'inline-flex items-center justify-center font-medium rounded-xl transition-all duration-200 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brandTeal-500/50 focus-visible:ring-offset-2 disabled:opacity-50 disabled:pointer-events-none';

  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-2.5 text-base',
  };

  const variants = {
    primary:
      'bg-gradient-to-b from-brandBlue-500 to-brandBlue-600 text-white hover:from-brandBlue-600 hover:to-brandBlue-700 active:from-brandBlue-700 active:to-brandBlue-800 shadow-sm shadow-brandBlue-600/20',
    secondary:
      'bg-brandTeal-50/85 text-ink-primary border border-brandTeal-200/70 hover:bg-brandTeal-100/85 active:bg-brandTeal-200/70',
    outline:
      'glass-control text-ink-primary hover:bg-white/95 hover:border-brandTeal-300',
    glass:
      'glass-control text-ink-primary hover:bg-white/95 hover:border-brandTeal-300',
    danger:
      'bg-gradient-to-b from-red-500 to-red-600 text-white hover:from-red-600 hover:to-red-700 active:from-red-700 active:to-red-800 shadow-sm shadow-red-600/20',
    ghost:
      'text-ink-secondary hover:bg-brandTeal-50/75 hover:text-ink-primary',
    green:
      'bg-gradient-to-b from-brandGreen-500 to-brandGreen-600 text-white hover:from-brandGreen-600 hover:to-brandGreen-700 active:from-brandGreen-700 active:to-brandGreen-800 shadow-sm shadow-brandGreen-600/20',
    gradient:
      'bg-[image:var(--gradient-brand)] text-white hover:bg-[image:var(--gradient-brand-hover)] shadow-md shadow-brandTeal-600/20',
  };

  return (
    <button
      className={cn(base, sizes[size], variants[variant], className)}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && (
        <svg
          className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          />
        </svg>
      )}
      {children}
    </button>
  );
};
