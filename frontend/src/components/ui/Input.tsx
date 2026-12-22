import { Eye, EyeOff } from 'lucide-react';
import React, { useState } from 'react';
import { cn } from '../../utils/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  helperText,
  id,
  type = 'text',
  className = '',
  ...props
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-ink-secondary mb-1.5"
        >
          {label}
        </label>
      )}
      <div className="relative rounded-xl">
        <input
          id={inputId}
          type={isPassword ? (showPassword ? 'text' : 'password') : type}
          className={cn(
            'block w-full rounded-xl border bg-white/80 backdrop-blur-xs px-3.5 py-2 text-sm text-ink-primary placeholder:text-ink-subtle shadow-glass-sm transition-all duration-150 focus:bg-white/95 focus:outline-none focus:ring-2 disabled:bg-brandTeal-50/50 disabled:text-ink-muted',
            error
              ? 'border-red-300 text-red-900 focus:border-red-500 focus:ring-red-500/20'
              : 'border-[var(--glass-border-strong)] focus:border-brandTeal-500 focus:ring-brandTeal-500/20',
            isPassword && 'pr-10',
            className
          )}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            className="absolute inset-y-0 right-0 flex items-center pr-3 text-ink-subtle hover:text-ink-secondary focus:outline-none"
            onClick={() => setShowPassword(!showPassword)}
            tabIndex={-1}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      {!error && helperText && <p className="mt-1 text-xs text-ink-muted">{helperText}</p>}
    </div>
  );
};
