import React from 'react';

interface ProgressBarProps {
  label: string;
  current: number;
  target: number;
  currentText: string;
  targetText: string;
  gapText?: string;
  color?: 'navy' | 'blue' | 'gold' | 'emerald' | 'amber';
  compact?: boolean;
}

const BAR_COLORS: Record<NonNullable<ProgressBarProps['color']>, string> = {
  navy: 'bg-[#003B73]',
  blue: 'bg-[#0072CE]',
  gold: 'bg-[#D4AF37]',
  emerald: 'bg-emerald-600',
  amber: 'bg-amber-500',
};

export const ProgressBar: React.FC<ProgressBarProps> = ({
  label,
  current,
  target,
  currentText,
  targetText,
  gapText,
  color = 'blue',
  compact = false,
}) => {
  const ratio = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 100;
  const reached = target > 0 && current >= target;

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="font-mono text-slate-600">
          <strong className={reached ? 'text-emerald-700' : 'text-[#003B73]'}>{currentText}</strong>
          <span className="text-slate-400"> / {targetText}</span>
          <span className="ml-1.5 text-[11px] font-bold text-slate-500">({ratio}%)</span>
        </span>
      </div>
      <div className={`w-full overflow-hidden rounded-full bg-slate-200 ${compact ? 'h-2' : 'h-2.5'}`}>
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            reached ? 'bg-emerald-600' : BAR_COLORS[color]
          }`}
          style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }}
        />
      </div>
      {gapText && (
        <p className={`text-[11px] ${reached ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
          {gapText}
        </p>
      )}
    </div>
  );
};
