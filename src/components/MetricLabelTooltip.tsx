import React, { useEffect, useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';

interface MetricLabelTooltipProps {
  label: string;
  definition: string;
  align?: 'left' | 'center' | 'right';
}

/**
 * Label metrik interaktif dengan tooltip definisi singkat.
 * Mendukung hover/focus di desktop dan ketuk (tap) di layar sentuh tanpa memicu clipping di tepi layar.
 */
export const MetricLabelTooltip: React.FC<MetricLabelTooltipProps> = ({
  label,
  definition,
  align = 'left',
}) => {
  const [isPinnedOpen, setIsPinnedOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipId = useId();

  const isOpen = isPinnedOpen || isHovered || isFocused;

  useEffect(() => {
    if (!isPinnedOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsPinnedOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPinnedOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPinnedOpen]);

  const positionClass =
    align === 'right'
      ? 'right-0'
      : align === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'left-0';

  return (
    <div
      ref={containerRef}
      className="relative inline-flex max-w-full"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <button
        type="button"
        aria-describedby={isOpen ? tooltipId : undefined}
        aria-expanded={isOpen}
        onClick={() => setIsPinnedOpen((prev) => !prev)}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        className="group inline-flex items-center gap-1 text-left text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 leading-tight rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors"
      >
        <span className="underline decoration-dotted decoration-slate-300 dark:decoration-slate-600 underline-offset-2">
          {label}
        </span>
        <Info
          aria-hidden="true"
          className="w-3 h-3 shrink-0 text-slate-400/80 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors"
        />
      </button>

      {isOpen && (
        <div
          id={tooltipId}
          role="tooltip"
          className={`absolute top-full mt-1.5 ${positionClass} w-52 sm:w-60 z-30 rounded-xl bg-slate-900 dark:bg-slate-800 text-slate-100 border border-slate-700/80 shadow-lg px-3 py-2 text-[11px] font-normal leading-relaxed pointer-events-none`}
        >
          <div className="font-semibold text-white mb-0.5">{label}</div>
          <p className="text-slate-300">{definition}</p>
        </div>
      )}
    </div>
  );
};
