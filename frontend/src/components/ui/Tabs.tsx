import React from 'react';

export interface TabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  count?: number;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
}

export const Tabs: React.FC<TabsProps> = ({ tabs, activeTab, onChange }) => {
  return (
    <div className="border-b border-[var(--glass-border)]">
      <nav className="-mb-px flex space-x-6 overflow-x-auto" aria-label="Tabs">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              onClick={() => onChange(tab.id)}
              className={`flex items-center gap-2 whitespace-nowrap border-b-2 py-3 px-1 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-brandTeal-600 text-brandBlue-700 font-semibold'
                  : 'border-transparent text-ink-muted hover:border-brandTeal-300/60 hover:text-ink-primary'
              }`}
            >
              {tab.icon}
              {tab.label}
              {tab.count !== undefined && (
                <span
                  className={`ml-1.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                    isActive
                      ? 'bg-brandTeal-50 text-brandTeal-700 border border-brandTeal-200/70'
                      : 'bg-white/70 text-ink-secondary border border-[var(--glass-border)]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
