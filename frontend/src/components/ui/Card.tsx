import React from 'react';
import { cn } from '../../utils/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  variant?: 'glass' | 'elevated' | 'solid' | 'interactive';
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  action,
  variant = 'glass',
  children,
  className = '',
  ...props
}) => {
  const variantClasses: Record<NonNullable<CardProps['variant']>, string> = {
    glass: 'glass-surface',
    interactive: 'glass-surface-interactive',
    elevated: 'glass-elevated',
    solid: 'bg-surface-solid border border-brandTeal-900/10 shadow-glass-sm',
  };

  return (
    <div
      className={cn('rounded-2xl overflow-hidden', variantClasses[variant], className)}
      {...props}
    >
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--glass-border)] bg-white/35 px-6 py-4">
          <div>
            {title && (
              <h3 className="font-display font-semibold text-ink-primary tracking-tight">
                {title}
              </h3>
            )}
            {subtitle && <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-6">{children}</div>
    </div>
  );
};
