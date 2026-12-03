import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { BookStuckEvaluation } from '../utils/stuckHelpers';

interface StuckBadgeProps {
  evaluation: BookStuckEvaluation;
  compact?: boolean;
  showFollowUpButton?: boolean;
  onFollowUp?: () => void;
}

export const StuckBadge: React.FC<StuckBadgeProps> = ({
  evaluation,
  compact = false,
  showFollowUpButton = false,
  onFollowUp,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current || typeof window === 'undefined') return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const popoverWidth = 256;
      const margin = 12;
      const maxLeft = Math.max(margin, window.innerWidth - popoverWidth - margin);
      const clampedLeft = Math.min(Math.max(margin, rect.left), maxLeft);
      const top = Math.min(rect.bottom + 6, Math.max(margin, window.innerHeight - 170));
      setPopoverCoords({ top, left: clampedLeft });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      const insideWrapper = wrapperRef.current?.contains(target);
      const insidePopover = popoverRef.current?.contains(target);
      if (!insideWrapper && !insidePopover) {
        setIsOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  if (!evaluation.isStuck) return null;

  const summaryText =
    evaluation.lastActivity?.summaryText || 'Aktivitas terakhir: Tidak tercatat';

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressTriggeredRef.current = false;
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setIsOpen(true);
    }, 450);
  };

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    setIsOpen((prev) => !prev);
  };

  const popoverNode =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Keterangan status Stuck"
            style={
              popoverCoords
                ? { top: `${popoverCoords.top}px`, left: `${popoverCoords.left}px` }
                : { top: '-9999px', left: '-9999px' }
            }
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-64 max-w-[calc(100vw-24px)] p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl text-left space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 leading-relaxed">
                <Info className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                <span>{summaryText}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                aria-label="Tutup keterangan"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Melewati batas {evaluation.thresholdDays} hari tanpa aktivitas baru.
            </p>
            {onFollowUp && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onFollowUp();
                }}
                className="w-full min-h-[34px] px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Sudah ditindaklanjuti</span>
              </button>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={wrapperRef}
      className="relative inline-flex flex-wrap items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        onPointerDown={handlePointerDown}
        onPointerUp={clearLongPress}
        onPointerLeave={clearLongPress}
        onPointerCancel={clearLongPress}
        onClick={handleClick}
        aria-expanded={isOpen}
        title={`${summaryText}. Klik atau tekan lama untuk detail.`}
        className={
          compact
            ? 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-950/80 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900 inline-flex items-center gap-1 transition-colors cursor-pointer'
            : 'px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-950/80 dark:text-rose-400 border border-rose-200 dark:border-rose-900 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer'
        }
      >
        <AlertTriangle className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        <span className="tabular-nums">{evaluation.chipText}</span>
      </button>

      {showFollowUpButton && onFollowUp && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen(false);
            onFollowUp();
          }}
          className={
            compact
              ? 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1 transition-colors'
              : 'px-2.5 py-1 rounded-lg text-xs font-bold bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1 transition-colors whitespace-nowrap'
          }
        >
          <CheckCircle2 className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
          <span>Sudah ditindaklanjuti</span>
        </button>
      )}

      {popoverNode}
    </div>
  );
};
