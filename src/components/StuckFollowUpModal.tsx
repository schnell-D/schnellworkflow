import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { BookJob } from '../types';

interface StuckFollowUpModalProps {
  book: BookJob | null;
  onClose: () => void;
  onConfirm: (book: BookJob, reason: string) => Promise<boolean> | boolean;
}

export const StuckFollowUpModal: React.FC<StuckFollowUpModalProps> = ({
  book,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (book) {
      setReason('');
      setIsSaving(false);
    }
  }, [book?.id, book?.no]);

  if (!book) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const ok = await onConfirm(book, reason.trim());
      if (ok) {
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="followup-modal-title"
        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="followup-modal-title"
              className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Tandai Sudah Ditindaklanjuti</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              #{book.no} · {book.judul}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
            Hitungan Stuck akan di-reset dan dicatat ke Log tanpa mengubah status{' '}
            <strong className="text-slate-800 dark:text-slate-100">{book.statusProgres}</strong>.
          </div>

          <div className="space-y-1">
            <label
              htmlFor="followup-reason-input"
              className="text-xs font-bold text-slate-700 dark:text-slate-300 block"
            >
              Alasan / keterangan singkat (opsional)
            </label>
            <input
              id="followup-reason-input"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="mis. sudah follow up penulis"
              autoFocus
              disabled={isSaving}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-base sm:text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Menyimpan...' : 'Sudah Ditindaklanjuti'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
