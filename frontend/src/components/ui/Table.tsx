import { ChevronLeft, ChevronRight } from 'lucide-react';
import React from 'react';
import { Button } from './Button';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems?: number;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  totalItems,
}) => {
  if (totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-between border-t border-[var(--glass-border)] bg-white/50 px-4 py-3 sm:px-6 rounded-b-2xl">
      <div className="hidden sm:block">
        {totalItems !== undefined && (
          <p className="text-sm text-ink-secondary tabular-nums">
            Showing page <span className="font-semibold text-ink-primary">{currentPage}</span> of{' '}
            <span className="font-semibold text-ink-primary">{totalPages}</span> ({totalItems} total)
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4 mr-1" /> Previous
        </Button>
        <span className="text-xs text-ink-secondary sm:hidden tabular-nums">
          {currentPage} / {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          aria-label="Next page"
        >
          Next <ChevronRight className="h-4 w-4 ml-1" />
        </Button>
      </div>
    </div>
  );
};
