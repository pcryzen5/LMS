import { ChevronRight, Home } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[];
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ items }) => {
  return (
    <nav className="flex items-center text-xs text-ink-muted mb-4" aria-label="Breadcrumb">
      <Link
        to="/dashboard"
        className="hover:text-brandBlue-700 flex items-center rounded-md px-1.5 py-1 hover:bg-white/60 transition-colors"
      >
        <Home className="h-3.5 w-3.5" />
      </Link>
      {items.map((item, index) => (
        <React.Fragment key={index}>
          <ChevronRight className="h-3.5 w-3.5 mx-1 text-ink-subtle flex-shrink-0" />
          {item.href ? (
            <Link
              to={item.href}
              className="hover:text-brandBlue-700 font-medium truncate rounded-md px-1.5 py-0.5 hover:bg-white/60 transition-colors"
            >
              {item.label}
            </Link>
          ) : (
            <span className="text-ink-primary font-semibold truncate px-1.5 py-0.5">
              {item.label}
            </span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
};
