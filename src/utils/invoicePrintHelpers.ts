import { BookJob, InvoiceRecord } from '../types';
import { formatRupiah } from './formatters';
import {
  CompletionDateResolveOptions,
  resolveBookCompletionDate,
} from './invoiceHistoryHelpers';
import type {
  InvoicePrintableSheetProps,
  PrintableInvoiceRow,
} from '../components/InvoicePrintableSheet';

/**
 * Mengubah nomor invoice menjadi nama file PDF yang aman
 * (mengganti `/` dan karakter terlarang dengan `-`, mis. `INV/SCH/2026/12/025` -> `INV-SCH-2026-12-025`).
 */
export function sanitizeInvoicePdfFilename(invoiceNo: string): string {
  const cleaned = invoiceNo
    .trim()
    .replace(/[/\\:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'Invoice';
}

/**
 * Membuka dialog cetak / Simpan PDF sambil mengubah `document.title` sementara
 * menjadi nomor invoice yang aman agar nama file PDF bawaan browser sesuai.
 * Mengembalikan fungsi cleanup untuk memulihkan judul & tema bila komponen ditutup lebih awal.
 */
export function triggerWindowPrintWithTitle(invoiceNo?: string | null): () => void {
  const previousTitle = document.title;
  const isDarkActive = document.documentElement.classList.contains('dark');
  const safeTitle = invoiceNo ? sanitizeInvoicePdfFilename(invoiceNo) : '';

  if (isDarkActive) {
    document.documentElement.classList.remove('dark');
  }
  if (safeTitle) {
    document.title = safeTitle;
  }

  let restored = false;
  let printTimer: number | null = null;
  let focusArmTimer: number | null = null;
  let safetyTimer: number | null = null;

  const restore = () => {
    if (restored) return;
    restored = true;
    document.title = previousTitle;
    if (isDarkActive) {
      document.documentElement.classList.add('dark');
    }
    if (printTimer !== null) window.clearTimeout(printTimer);
    if (focusArmTimer !== null) window.clearTimeout(focusArmTimer);
    if (safetyTimer !== null) window.clearTimeout(safetyTimer);
    window.removeEventListener('afterprint', restore);
    window.removeEventListener('focus', handleWindowFocus);
  };

  const handleWindowFocus = () => {
    restore();
  };

  window.addEventListener('afterprint', restore);

  printTimer = window.setTimeout(() => {
    // Pasang listener focus setelah dialog print terbuka agar HP/Android ikut pulih saat kembali
    focusArmTimer = window.setTimeout(() => {
      if (!restored) {
        window.addEventListener('focus', handleWindowFocus, { once: true });
      }
    }, 450);

    safetyTimer = window.setTimeout(restore, 60000);
    window.print();
  }, 80);

  return restore;
}

export interface BuildPrintableFromRecordOptions {
  books?: readonly BookJob[];
  completionDateOptions?: CompletionDateResolveOptions;
  derivedPaymentStatus?: 'Belum Dibayar' | 'Lunas' | 'Batal';
}

/**
 * Membangun props lembar invoice resmi murni dari snapshot `InvoiceRecord`
 * agar isi cetakan selalu identik dengan saat terbit.
 */
export function buildPrintablePropsFromInvoiceRecord(
  record: InvoiceRecord,
  options?: BuildPrintableFromRecordOptions
): InvoicePrintableSheetProps {
  const books = options?.books || [];
  const rows: PrintableInvoiceRow[] = record.items.map((item, idx) => {
    const revFee = item.biayaRevisiSnapshot || 0;
    const paidCount = item.revisiBerbayarSnapshot || 0;
    const tarif = item.tarifRevisiSnapshot || 0;

    // Utamakan tglSelesai dari snapshot; fallback ke lookup buku hanya jika snapshot lawas tidak menyimpannya
    let resolvedTglSelesai: string | null = item.tglSelesai ?? null;
    if (item.tglSelesai === undefined && books.length > 0) {
      const matchedBook = books.find(
        (b) => (item.bookId && b.id === item.bookId) || b.no === item.bookNo
      );
      if (matchedBook) {
        resolvedTglSelesai = resolveBookCompletionDate(
          matchedBook,
          options?.completionDateOptions
        );
      }
    }

    return {
      rowKey: `snap-${record.id || record.noInvoice}-${item.bookId || item.bookNo}-${idx}`,
      task: item.task || record.defaultTask || 'Layout',
      tglSelesai: resolvedTglSelesai,
      judul: item.judul,
      penulis: item.penulis,
      paket: item.paket,
      halaman: item.halaman,
      nilaiJasa: item.nilaiJasa,
      isTagihanTambahan: item.itemType === 'tagihan_tambahan',
      keteranganTambahan: item.keteranganTambahan || null,
      revisionLine:
        revFee > 0
          ? {
              fee: revFee,
              paidCount,
              description:
                tarif > 0
                  ? `${paidCount} revisi melebihi batas gratis × ${formatRupiah(tarif)}`
                  : `${paidCount} revisi berbayar`,
            }
          : null,
      extraLines: (item.extraFees || []).map((ef) => ({
        id: ef.id,
        keterangan: ef.keterangan,
        nominal: ef.nominal,
      })),
    };
  });

  const isVoided =
    record.status === 'Batal' || options?.derivedPaymentStatus === 'Batal';
  const isPaid = !isVoided && options?.derivedPaymentStatus === 'Lunas';

  return {
    noInvoice: record.noInvoice,
    tglInvoice: record.tglInvoice,
    dueDate: record.dueDate,
    dueDateDays: record.dueDateDays,
    clientName: record.clientName,
    clientAddress: record.clientAddress || '',
    statusLabel: isVoided
      ? 'Dibatalkan'
      : isPaid
      ? 'Lunas'
      : 'Menunggu Pembayaran',
    statusTone: isVoided ? 'slate' : isPaid ? 'emerald' : 'amber',
    isDraft: false,
    watermarkText: isVoided ? 'DIBATALKAN' : null,
    rows,
    totalTagihan: record.totalTagihan,
  };
}
