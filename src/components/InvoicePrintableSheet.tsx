import React from 'react';
import { CreditCard } from 'lucide-react';
import { PaketType } from '../types';
import { angkaTerbilang, formatDateIndo, formatRupiah } from '../utils/formatters';

export interface PrintableInvoiceExtraLine {
  id: string;
  keterangan: string;
  nominal: number;
}

export interface PrintableInvoiceRow {
  rowKey: string;
  task: 'Layout' | 'Desain';
  tglSelesai: string | null;
  judul: string;
  penulis: string;
  paket: PaketType;
  halaman: number;
  nilaiJasa: number;
  isTagihanTambahan?: boolean;
  keteranganTambahan?: string | null;
  revisionLine?: {
    fee: number;
    paidCount: number;
    description: string;
  } | null;
  extraLines?: PrintableInvoiceExtraLine[];
}

export interface InvoicePrintableSheetProps {
  noInvoice: string;
  tglInvoice: string;
  dueDate: string;
  dueDateDays: number;
  clientName: string;
  clientAddress?: string | null;
  statusLabel?: string;
  statusTone?: 'amber' | 'emerald' | 'slate';
  isDraft: boolean;
  watermarkText?: string | null;
  rows: PrintableInvoiceRow[];
  totalTagihan: number;
  forceDesktopLayout?: boolean;
  isPdfCapture?: boolean;
  showDocumentHeader?: boolean;
  showTable?: boolean;
  showDocumentFooter?: boolean;
  startRowNumber?: number;
}

export const InvoicePrintableSheet: React.FC<InvoicePrintableSheetProps> = ({
  noInvoice,
  tglInvoice,
  dueDate,
  dueDateDays,
  clientName,
  clientAddress,
  statusLabel = 'Menunggu Pembayaran',
  statusTone = 'amber',
  isDraft,
  watermarkText,
  rows,
  totalTagihan,
  forceDesktopLayout = false,
  isPdfCapture = false,
  showDocumentHeader = true,
  showTable = true,
  showDocumentFooter = true,
  startRowNumber = 1,
}) => {
  const statusPillClass =
    statusTone === 'emerald'
      ? 'bg-emerald-100 text-emerald-800'
      : statusTone === 'slate'
      ? 'bg-slate-200 text-slate-700'
      : 'bg-amber-100 text-amber-800';

  const resolvedWatermark =
    watermarkText !== undefined ? watermarkText : isDraft ? 'DRAF / CONTOH' : null;

  const isDesktop = forceDesktopLayout || isPdfCapture;

  const outerClass = isPdfCapture
    ? 'relative overflow-hidden bg-white text-slate-900 rounded-none p-0 shadow-none border-none w-full min-h-[1033px] font-sans'
    : 'printable-report relative overflow-hidden bg-white text-slate-900 rounded-3xl p-5 sm:p-10 shadow-lg border border-slate-200 dark:border-slate-800 mx-auto max-w-4xl font-sans print:w-[210mm] print:min-w-[210mm] print:max-w-[210mm] print:shadow-none print:border-none print:rounded-none print:p-0 print:m-0 print:bg-white print:text-slate-900';

  return (
    <div className={outerClass}>
      {resolvedWatermark && (
        <div className="draft-watermark-overlay" aria-hidden="true">
          <span
            className="draft-watermark-text"
            style={isDesktop ? { fontSize: '60px' } : undefined}
          >
            {resolvedWatermark}
          </span>
        </div>
      )}

      {showDocumentHeader && (
        <div data-pdf-header="true" className="relative z-10 pb-6">
          {/* KOPSURAT: FAKTUR INVOICE */}
          <div
            className={`border-b-2 border-slate-900 pb-5 mb-6 flex justify-between gap-4 ${
              isDesktop
                ? 'flex-row items-end'
                : 'flex-col sm:flex-row print:flex-row sm:items-end print:items-end'
            }`}
          >
            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900 uppercase">
                FAKTUR INVOICE
              </h1>
              {isDraft && (
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600 mt-1">
                  Pratinjau Draf — Belum Diterbitkan
                </p>
              )}
            </div>

            <div className={isDesktop ? 'text-right' : 'text-left sm:text-right print:text-right'}>
              <p className="text-xs font-mono font-bold text-slate-900">
                No: {noInvoice || '-'}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tanggal: <strong>{formatDateIndo(tglInvoice)}</strong>
              </p>
            </div>
          </div>

          {/* DITAGIHKAN KEPADA + ALAMAT KANTOR */}
          <div
            className={`grid gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200 ${
              isDesktop ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
            }`}
          >
            <div>
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                DITAGIHKAN KEPADA:
              </span>
              <p className="text-sm font-extrabold text-slate-900 mt-1">
                {clientName || 'Klien / Penerbit Buku'}
              </p>
              {clientAddress && clientAddress.trim() ? (
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  {clientAddress}
                </p>
              ) : (
                <p className="text-xs text-slate-400 italic mt-0.5">
                  (Alamat kantor/klien belum diisi)
                </p>
              )}
            </div>

            <div className={isDesktop ? 'text-right' : 'sm:text-right print:text-right'}>
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                STATUS &amp; JATUH TEMPO:
              </span>
              <div
                className={`mt-1 flex items-center gap-2 ${
                  isDesktop ? 'justify-end' : 'sm:justify-end print:justify-end'
                }`}
              >
                <span className={`inline-block leading-tight px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${statusPillClass}`}>
                  {statusLabel}
                </span>
              </div>
              <p className="text-xs font-bold text-rose-600 mt-1">
                Jatuh Tempo: {formatDateIndo(dueDate)}
              </p>
              <p className="text-[11px] text-slate-500">
                Masa pelunasan {dueDateDays} hari kalender
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TABEL RINCIAN INVOICE */}
      {showTable && (
        <div
          className={`relative z-10 mb-0 ${
            isPdfCapture ? 'overflow-visible' : 'overflow-x-auto print:overflow-visible'
          }`}
        >
          <table
            className={`w-full text-left text-xs border-collapse ${
              isPdfCapture ? 'min-w-0' : 'min-w-[600px] print:min-w-0'
            }`}
          >
            <thead data-pdf-thead="true">
              <tr className="border-b-2 border-slate-900 bg-slate-100 text-[11px] font-bold text-slate-700">
                <th className="py-2.5 px-2 text-center w-8">No.</th>
                <th className="py-2.5 px-2 text-center w-16">Task</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Tgl Selesai</th>
                <th className="py-2.5 px-3">Judul Buku dan Penulis</th>
                <th className="py-2.5 px-2 text-center">Paket</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Halaman</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Nilai Jasa</th>
              </tr>
            </thead>
            {rows.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-slate-400">
                    Belum ada item buku yang dipilih untuk invoice ini.
                  </td>
                </tr>
              </tbody>
            ) : (
              rows.map((row, idx) => (
                <tbody
                  key={row.rowKey}
                  data-pdf-row-index={idx}
                  className="divide-y divide-slate-200 border-b border-slate-200 print-avoid-break"
                >
                  <tr className="hover:bg-slate-50/50 align-top print-avoid-break">
                    <td className="py-3 px-2 text-center font-bold text-slate-600">
                      {startRowNumber + idx}
                    </td>
                    <td className="py-3 px-2 text-center font-bold text-blue-700">
                      {row.task}
                    </td>
                    <td className="py-3 px-2 text-center text-slate-600 whitespace-nowrap">
                      {formatDateIndo(row.tglSelesai)}
                    </td>
                    <td className="py-3 px-3 whitespace-normal break-words">
                      <div className="font-extrabold text-slate-900 text-sm leading-snug">
                        {row.judul}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {row.penulis}
                      </div>
                      {row.isTagihanTambahan && row.keteranganTambahan && (
                        <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[10px] font-bold">
                          Tagihan tambahan: {row.keteranganTambahan}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <span className="inline-block leading-tight font-semibold text-slate-800 px-2 py-0.5 bg-slate-100 rounded text-[11px]">
                        {row.paket}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-right tabular-nums text-slate-800 font-semibold whitespace-nowrap">
                      {row.halaman} hlm.
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                      <span className="font-extrabold text-slate-900 text-sm block">
                        {formatRupiah(row.nilaiJasa)}
                      </span>
                    </td>
                  </tr>

                  {row.revisionLine && row.revisionLine.fee > 0 && (
                    <tr className="bg-rose-50/70 border-t border-dashed border-rose-200/90 text-slate-700 print-avoid-break">
                      <td className="py-1.5 px-2 text-center text-rose-500 font-mono text-[10px]">
                        ↳
                      </td>
                      <td colSpan={5} className="py-1.5 px-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-block leading-tight text-[9px] font-extrabold uppercase tracking-wider text-rose-800 bg-rose-200/90 px-1.5 py-0.5 rounded">
                            Biaya Revisi Tambahan
                          </span>
                          <span className="text-[10px] text-slate-700 font-medium">
                            {row.revisionLine.description}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 px-3 text-right tabular-nums font-bold text-rose-900 text-xs whitespace-nowrap">
                        +{formatRupiah(row.revisionLine.fee)}
                      </td>
                    </tr>
                  )}

                  {row.extraLines?.map((extra) => (
                    <tr
                      key={extra.id}
                      className="bg-amber-50/70 border-t border-dashed border-amber-200/90 text-slate-700 print-avoid-break"
                    >
                      <td className="py-1.5 px-2 text-center text-amber-500 font-mono text-[10px]">
                        ↳
                      </td>
                      <td colSpan={5} className="py-1.5 px-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-block leading-tight text-[9px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-200/90 px-1.5 py-0.5 rounded">
                            Tambahan Biaya
                          </span>
                          <span className="text-[10px] text-slate-700 font-medium">
                            {extra.keterangan}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 px-3 text-right tabular-nums font-bold text-amber-900 text-xs whitespace-nowrap">
                        +{formatRupiah(extra.nominal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))
            )}
          </table>
        </div>
      )}

      {showDocumentFooter && (
        <div data-pdf-footer="true" className="relative z-10">
          {/* BLOK TOTAL & TERBILANG (SATU KESATUAN, TIDAK TERPOTONG & TIDAK BERULANG) */}
          <div className="print-avoid-break mb-6">
            <div
              className={`border-t-2 border-slate-900 font-black bg-blue-50/70 text-slate-900 py-3 px-3 flex items-center justify-end mb-4 ${
                isDesktop ? 'gap-6' : 'gap-4 sm:gap-6 print:gap-6'
              }`}
            >
              <span className="uppercase text-xs text-blue-950 font-black text-right">
                TOTAL JUMLAH TAGIHAN:
              </span>
              <span
                className={`tabular-nums text-blue-700 font-black whitespace-nowrap text-right ${
                  isDesktop ? 'text-lg' : 'text-base sm:text-lg print:text-lg'
                }`}
              >
                {formatRupiah(totalTagihan)}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                TERBILANG:
              </span>
              <p
                className={`font-serif italic font-bold text-slate-800 mt-0.5 ${
                  isDesktop ? 'text-sm' : 'text-xs sm:text-sm print:text-sm'
                }`}
              >
                # {angkaTerbilang(totalTagihan)} #
              </p>
            </div>
          </div>

          {/* INFORMASI PEMBAYARAN */}
          <div
            className={`print-avoid-break grid gap-6 pt-4 border-t border-slate-200 text-xs ${
              isDesktop ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
            }`}
          >
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider block">
                Informasi Pembayaran:
              </span>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <CreditCard className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>Bank Transfer: BCA</span>
                  </span>
                  <mark
                    className={`inline-block leading-tight px-2.5 py-0.5 rounded-md bg-amber-200/95 text-amber-950 font-mono font-black tracking-wider border border-amber-300 shadow-2xs ${
                      isDesktop ? 'text-sm' : 'text-xs sm:text-sm print:text-sm'
                    }`}
                  >
                    604 - 203 - 5544
                  </mark>
                </div>
                <p className="text-xs text-slate-700">
                  Atas Nama: <strong className="font-bold text-slate-900">Achmad Fazri Ramadhani</strong>
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
