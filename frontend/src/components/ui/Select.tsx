import React from 'react';
import { cn } from '../../utils/cn';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: SelectOption[];
}

export const Select: React.FC<SelectProps> = ({
  label,
  error,
  options,
  id,
  className = '',
  ...props
}) => {
  const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={selectId} className="block text-sm font-medium text-ink-secondary mb-1.5">
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={cn(
          'block w-full rounded-xl border bg-white/80 backdrop-blur-xs px-3.5 py-2 text-sm text-ink-primary shadow-glass-sm transition-all duration-150 focus:bg-white/95 focus:outline-none focus:ring-2 disabled:bg-brandTeal-50/50 disabled:text-ink-muted',
          error
            ? 'border-red-300 text-red-900 focus:border-red-500 focus:ring-red-500/20'
            : 'border-[var(--glass-border-strong)] focus:border-brandTeal-500 focus:ring-brandTeal-500/20',
          className
        )}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
};
