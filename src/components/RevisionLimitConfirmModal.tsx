import React, { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { formatRupiah } from '../utils/formatters';
import { RevisionExceedWarning } from '../utils/revisionHelpers';

interface RevisionLimitConfirmModalProps {
  warning: RevisionExceedWarning | null;
  isSubmitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const RevisionLimitConfirmModal: React.FC<RevisionLimitConfirmModalProps> = ({
  warning,
  isSubmitting = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!warning) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [warning, isSubmitting, onCancel]);

  if (!warning) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revision-limit-dialog-title"
    >
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!isSubmitting) onCancel();
        }}
      />
      <div className="relative z-10 w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3
              id="revision-limit-dialog-title"
              className="text-base font-extrabold text-slate-900 dark:text-white"
            >
              Melebihi Batas Revisi Gratis
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              #{warning.bookNo} {warning.bookJudul}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
          Ini revisi ke-{warning.nextTotalRevisi}, melebihi batas gratis paket{' '}
          <strong>{warning.paket}</strong>. Biaya tambahan{' '}
          <strong>{formatRupiah(warning.biayaPerRevisi)}</strong> per revisi. Lanjut?
        </p>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition-colors disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-50"
          >
            {isSubmitting ? 'Menyimpan...' : 'Lanjut'}
          </button>
        </div>
      </div>
    </div>
  );
};
