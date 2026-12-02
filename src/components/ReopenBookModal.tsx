import React, { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import { BookJob } from '../types';
import { getTodayIsoDate } from '../utils/bookHelpers';

export type ReopenDariOption = 'Penulis' | 'Editor' | 'Penerbit' | 'Lainnya';

export interface ReopenBookPayload {
  alasan: string;
  dari: ReopenDariOption;
  tanggal: string;
}

interface ReopenBookModalProps {
  book: BookJob | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (payload: ReopenBookPayload) => Promise<boolean> | boolean | Promise<void> | void;
}

const DARI_OPTIONS: readonly ReopenDariOption[] = [
  'Penulis',
  'Editor',
  'Penerbit',
  'Lainnya',
];

export const ReopenBookModal: React.FC<ReopenBookModalProps> = ({
  book,
  isOpen,
  onClose,
  onConfirm,
}) => {
  const isSudahSiapCetak =
    String(book?.statusProgres || '').trim().toLowerCase() === 'sudah siap cetak';

  const [acknowledgedPrintWarning, setAcknowledgedPrintWarning] = useState(false);
  const [alasan, setAlasan] = useState('');
  const [dari, setDari] = useState<ReopenDariOption>('Penulis');
  const [tanggal, setTanggal] = useState<string>(() => getTodayIsoDate());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setAcknowledgedPrintWarning(!isSudahSiapCetak);
    setAlasan('');
    setDari('Penulis');
    setTanggal(getTodayIsoDate());
    setIsSubmitting(false);
    setErrorText(null);
  }, [isOpen, book?.id, book?.no, isSudahSiapCetak]);

  if (!isOpen || !book) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = alasan.trim();
    if (!trimmed) {
      setErrorText('Alasan pembukaan kembali wajib diisi.');
      return;
    }

    setErrorText(null);
    setIsSubmitting(true);
    try {
      const result = await onConfirm({
        alasan: trimmed,
        dari,
        tanggal: tanggal || getTodayIsoDate(),
      });
      if (result !== false) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
        onClick={(e) => e.stopPropagation()}
      >
        {!acknowledgedPrintWarning ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-extrabold text-rose-700 dark:text-rose-300">
                  Peringatan Buku Siap Cetak
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed font-medium">
                  Buku ini sudah dikirim final cetak. Pastikan percetakan diberi tahu sebelum melanjutkan.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-200">
              <strong>#{book.no} {book.judul}</strong> — Status saat ini: <strong>{book.statusProgres}</strong>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => setAcknowledgedPrintWarning(true)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                Lanjut
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400 uppercase tracking-wider flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Buka Kembali Buku Final</span>
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                  #{book.no} {book.judul}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorText && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {errorText}
              </div>
            )}

            <div>
              <label
                htmlFor="reopen-alasan"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5"
              >
                Alasan Koreksi Pasca-Final <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="reopen-alasan"
                required
                rows={3}
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                placeholder="Mis. Perbaikan typo halaman 45 dan penyesuaian tabel bab 3..."
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="reopen-dari"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5"
                >
                  Permintaan Dari
                </label>
                <select
                  id="reopen-dari"
                  value={dari}
                  onChange={(e) => setDari(e.target.value as ReopenDariOption)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold text-slate-900 dark:text-white"
                >
                  {DARI_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="reopen-tanggal"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5"
                >
                  Tanggal Dibuka Kembali
                </label>
                <input
                  id="reopen-tanggal"
                  type="date"
                  required
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Status buku akan berubah ke <strong className="text-orange-600 dark:text-orange-400">Koreksi Pasca-Final</strong>, catatan revisi otomatis ditambahkan, dan riwayat final sebelumnya tetap tersimpan.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !alasan.trim()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Memproses...' : 'Buka Kembali Buku'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
