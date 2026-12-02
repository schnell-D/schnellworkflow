import React from 'react';

interface RevisionChipProps {
  totalRevisi: number;
  batasGratis: number;
  compact?: boolean;
  showOverLimitText?: boolean;
}

export const RevisionChip: React.FC<RevisionChipProps> = ({
  totalRevisi,
  batasGratis,
  compact = false,
  showOverLimitText = true,
}) => {
  const isOver = totalRevisi > batasGratis;
  const isLimit = totalRevisi === batasGratis;

  const sizeClass = compact
    ? 'px-1.5 py-0.5 text-[10px]'
    : 'px-2 py-0.5 text-[11px]';

  if (isOver) {
    return (
      <span
        className={`inline-flex flex-wrap items-center gap-1 rounded-md font-bold border bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 ${sizeClass}`}
      >
        <span className="tabular-nums whitespace-nowrap">
          Revisi {totalRevisi}/{batasGratis}
        </span>
        {showOverLimitText && (
          <span className="whitespace-nowrap">
            · Revisi ke-{totalRevisi}, kena biaya tambahan
          </span>
        )}
      </span>
    );
  }

  if (isLimit) {
    return (
      <span
        className={`inline-flex items-center rounded-md font-bold border tabular-nums whitespace-nowrap bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 ${sizeClass}`}
      >
        Revisi {totalRevisi}/{batasGratis}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded-md font-semibold border tabular-nums whitespace-nowrap bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 ${sizeClass}`}
    >
      Revisi {totalRevisi}/{batasGratis}
    </span>
  );
};
