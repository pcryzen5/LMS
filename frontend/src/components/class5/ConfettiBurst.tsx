import React, { useEffect, useState } from 'react';

interface ConfettiBurstProps {
  active: boolean;
}

const COLORS = [
  'bg-brandGreen-400',
  'bg-yellow-400',
  'bg-brandBlue-400',
  'bg-rose-400',
  'bg-brandTeal-400',
  'bg-orange-400',
];

const PIECES = Array.from({ length: 36 }, (_, idx) => ({
  id: idx,
  leftPct: (idx * 2.8 + (idx % 3) * 1.5) % 98,
  delayMs: (idx % 8) * 65,
  colorClass: COLORS[idx % COLORS.length],
  isCircle: idx % 3 === 0,
}));

export const ConfettiBurst: React.FC<ConfettiBurstProps> = ({ active }) => {
  const [visible, setVisible] = useState(active);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const id = window.setTimeout(() => setVisible(false), 2800);
    return () => window.clearTimeout(id);
  }, [active]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden"
    >
      {PIECES.map((piece) => (
        <span
          key={piece.id}
          className={`absolute top-0 animate-duo-confetti ${piece.colorClass} ${
            piece.isCircle ? 'h-3 w-3 rounded-full' : 'h-3.5 w-2.5 rounded-xs'
          }`}
          style={{
            left: `${piece.leftPct}%`,
            animationDelay: `${piece.delayMs}ms`,
          }}
        />
      ))}
    </div>
  );
};
