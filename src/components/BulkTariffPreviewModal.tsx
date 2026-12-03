import React from 'react';
import { Calculator, CheckCircle2, X } from 'lucide-react';
import { formatRupiah } from '../utils/formatters';
import { BulkTariffPreviewItem } from '../utils/packagePricingHelpers';

interface BulkTariffPreviewModalProps {
  isOpen: boolean;
  title: string;
  subtitle: string;
  items: BulkTariffPreviewItem[];
  isApplying?: boolean;
  onApply: () => void;
  onClose: () => void;
}

export const BulkTariffPreviewModal: React.FC<BulkTariffPreviewModalProps> = ({
  isOpen,
  title,
  subtitle,
  items,
  isApplying = false,
  onApply,
  onClose,
}) => {
  if (!isOpen) return null;

  const totalDiff = items.reduce((sum, item) => sum + item.diff, 0);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-tariff-preview-title"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[88dvh] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="bulk-tariff-preview-title"
                className="text-base font-extrabold text-slate-900 dark:text-white"
              >
                {title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isApplying}
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
            aria-label="Tutup pratinjau"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {items.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Tidak ada buku yang perlu diubah
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Semua buku yang belum ditagih (tanpa status Harga khusus) sudah sesuai dengan tarif paket saat ini. Buku yang sudah ditagih/lunas tidak ikut diubah.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 px-3.5 py-2.5 rounded-xl">
                <span className="font-bold text-blue-900 dark:text-blue-200">
                  {items.length} buku belum ditagih akan diperbarui (buku Harga khusus &amp; sudah ditagih dilewati)
                </span>
                <span
                  className={`font-extrabold tabular-nums ${
                    totalDiff >= 0
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  Total selisih: {totalDiff >= 0 ? `+${formatRupiah(totalDiff)}` : `-${formatRupiah(Math.abs(totalDiff))}`}
                </span>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-3">Judul</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">Paket</th>
                      <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Halaman</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Nilai Jasa Lama</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Nilai Jasa Baru</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Selisih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((item) => {
                      const diffSign = item.diff >= 0 ? '+' : '-';
                      return (
                        <tr
                          key={item.book.id || item.book.no}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="py-2.5 px-3 min-w-[180px]">
                            <div className="font-bold text-slate-900 dark:text-white">
                              #{item.book.no} {item.book.judul}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {item.book.penulis}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap font-bold text-slate-700 dark:text-slate-200">
                            {item.book.paket}
                          </td>
                          <td className="py-2.5 px-2.5 text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200">
                            {item.pages} hlm
                            {item.isEstimate && (
                              <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                                estimasi
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                            {formatRupiah(item.oldNilaiJasa)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums font-bold text-slate-900 dark:text-white">
                            {formatRupiah(item.newNilaiJasa)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right whitespace-nowrap tabular-nums font-extrabold ${
                              item.diff >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {diffSign}
                            {formatRupiah(Math.abs(item.diff))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isApplying}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
          >
            Batal
          </button>
          {items.length > 0 && (
            <button
              type="button"
              disabled={isApplying}
              onClick={onApply}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors shadow-xs disabled:opacity-50"
            >
              {isApplying ? 'Menerapkan...' : `Terapkan (${items.length} Buku)`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
