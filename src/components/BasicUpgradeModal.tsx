import React from 'react';
import { ArrowUpRight, AlertCircle } from 'lucide-react';
import { formatRupiah } from '../utils/formatters';

export interface BasicUpgradePromptState {
  bookNo: number;
  bookJudul: string;
}

interface BasicUpgradeModalProps {
  prompt: BasicUpgradePromptState | null;
  standartRate: number;
  isSubmitting?: boolean;
  onUpgrade: () => void;
  onKeepBasic: () => void;
}

export const BasicUpgradeModal: React.FC<BasicUpgradeModalProps> = ({
  prompt,
  standartRate,
  isSubmitting = false,
  onUpgrade,
  onKeepBasic,
}) => {
  if (!prompt) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="basic-upgrade-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-blue-200 dark:border-blue-800 shadow-2xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h2
              id="basic-upgrade-title"
              className="text-base font-extrabold text-slate-900 dark:text-white"
            >
              Konfirmasi Naik Paket ke Standart
            </h2>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
              #{prompt.bookNo} {prompt.bookJudul}
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <p>
            Basic yang lanjut revisi dikenakan tarif Standart (
            <strong>{formatRupiah(standartRate)}/hlm</strong>). Naikkan ke Standart?
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onKeepBasic}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50"
          >
            Tidak
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onUpgrade}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-50"
          >
            {isSubmitting ? 'Memperbarui...' : 'Naikkan'}
          </button>
        </div>
      </div>
    </div>
  );
};
