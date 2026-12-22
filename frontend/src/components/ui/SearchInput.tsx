import { Search, X } from 'lucide-react';
import React from 'react';
import { cn } from '../../utils/cn';

export interface SearchInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onClear?: () => void;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  onClear,
  placeholder = 'Search...',
  className = '',
  ...props
}) => {
  return (
    <div className="relative w-full">
      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
        <Search className="h-4 w-4 text-ink-subtle" />
      </div>
      <input
        type="text"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={cn(
          'block w-full rounded-xl border border-[var(--glass-border-strong)] bg-white/80 backdrop-blur-xs py-2 pl-9 pr-9 text-sm text-ink-primary placeholder:text-ink-subtle shadow-glass-sm transition-all duration-150 focus:bg-white/95 focus:border-brandTeal-500 focus:outline-none focus:ring-2 focus:ring-brandTeal-500/20',
          className
        )}
        {...props}
      />
      {value && onClear && (
        <button
          type="button"
          onClick={onClear}
          className="absolute inset-y-0 right-0 flex items-center pr-3 text-ink-subtle hover:text-ink-secondary"
          aria-label="Clear search"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};
