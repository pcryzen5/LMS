// Simple progress bar component
import React from 'react';

interface ProgressBarProps {
  percent: number; // 0-100
}

export const ProgressBar: React.FC<ProgressBarProps> = ({ percent }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="w-full bg-brandTeal-900/10 rounded-full h-2.5 overflow-hidden border border-white/40">
      <div
        className="bg-[image:var(--gradient-brand)] h-full rounded-full transition-all duration-300"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
};
