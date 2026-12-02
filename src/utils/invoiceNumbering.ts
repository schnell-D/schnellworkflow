import { BookJob, InvoiceRecord } from '../types';
import { getTodayIsoDate } from './bookHelpers';
import { resolveSavedInvoiceNumber } from './invoiceHistoryHelpers';

const SEQUENTIAL_INVOICE_REGEX = /^INV\/SCH\/(\d{4})\/(\d{2})\/(\d+)$/i;

/**
 * Mengekstrak angka urut NNN dari format INV/SCH/TAHUN/BULAN/NNN.
 * Mengembalikan null bila format berbeda (mis. nomor lama bebas teks).
 */
export function parseSequentialInvoiceSuffix(noInvoice: string | null | undefined): number | null {
  if (!noInvoice) return null;
  const trimmed = noInvoice.trim();
  const match = trimmed.match(SEQUENTIAL_INVOICE_REGEX);
  if (!match) return null;
  const num = parseInt(match[3], 10);
  return Number.isFinite(num) && num >= 1 ? num : null;
}

/**
 * Memformat nomor invoice resmi berurutan: INV/SCH/TAHUN/BULAN/NNN (minimal 3 digit).
 */
export function formatSequentialInvoiceNo(seq: number, dateStr?: string | null): string {
  const safeSeq = Math.max(1, Math.trunc(seq || 1));
  const padded = String(safeSeq).padStart(3, '0');
  const iso = dateStr && /^\d{4}-\d{2}/.test(dateStr) ? dateStr : getTodayIsoDate();
  const year = iso.slice(0, 4);
  const month = iso.slice(5, 7);
  return `INV/SCH/${year}/${month}/${padded}`;
}

/**
 * Mengumpulkan semua nomor invoice yang pernah terpakai (baik di koleksi invoices maupun data buku & tagihanTambahan),
 * lalu mencari angka urut NNN tertinggi dan mengembalikan tertinggi + 1 (atau 1 jika belum ada).
 */
export function computeDefaultNextInvoiceSeq(
  invoices: readonly InvoiceRecord[],
  books: readonly BookJob[]
): number {
  let highest = 0;

  const inspect = (rawNo: string | null | undefined) => {
    const parsed = parseSequentialInvoiceSuffix(rawNo);
    if (parsed !== null && parsed > highest) {
      highest = parsed;
    }
  };

  invoices.forEach((inv) => {
    inspect(inv.noInvoice);
  });

  books.forEach((book) => {
    inspect(resolveSavedInvoiceNumber(book));
    if (Array.isArray(book.tagihanTambahan)) {
      book.tagihanTambahan.forEach((item) => inspect(item.noInvoice));
    }
  });

  return highest > 0 ? highest + 1 : 1;
}

/**
 * Menentukan nomor urut invoice berikutnya dengan mempertimbangkan pengaturan akun `nextInvoiceNumber`.
 */
export function resolveNextInvoiceSeq(
  invoices: readonly InvoiceRecord[],
  books: readonly BookJob[],
  configuredNextSeq?: number | null
): number {
  if (
    typeof configuredNextSeq === 'number' &&
    Number.isFinite(configuredNextSeq) &&
    configuredNextSeq >= 1
  ) {
    return Math.trunc(configuredNextSeq);
  }
  return computeDefaultNextInvoiceSeq(invoices, books);
}

/**
 * Mengecek apakah nomor invoice sudah dipakai oleh invoice lain (snapshot resmi termasuk Batal, atau buku lama).
 */
export function findDuplicateInvoiceConflict(
  candidateNo: string,
  invoices: readonly InvoiceRecord[],
  books: readonly BookJob[],
  excludeInvoiceId?: string
): { conflictType: 'invoice' | 'book'; detail: string } | null {
  const norm = candidateNo.trim().toLowerCase();
  if (!norm) return null;

  const matchedRecord = invoices.find(
    (inv) =>
      inv.id !== excludeInvoiceId &&
      inv.noInvoice.trim().toLowerCase() === norm
  );
  if (matchedRecord) {
    return {
      conflictType: 'invoice',
      detail:
        matchedRecord.status === 'Batal'
          ? `Nomor invoice "${matchedRecord.noInvoice}" sudah tercatat sebagai invoice Batal.`
          : `Nomor invoice "${matchedRecord.noInvoice}" sudah dipakai oleh invoice tertanggal ${matchedRecord.tglInvoice}.`,
    };
  }

  for (const book of books) {
    const bookInv = resolveSavedInvoiceNumber(book);
    if (bookInv && bookInv.trim().toLowerCase() === norm) {
      return {
        conflictType: 'book',
        detail: `Nomor invoice "${bookInv}" sudah dipakai pada buku #${book.no} (${book.judul}).`,
      };
    }
    if (Array.isArray(book.tagihanTambahan)) {
      const matchedExtra = book.tagihanTambahan.find(
        (item) => item.noInvoice && item.noInvoice.trim().toLowerCase() === norm
      );
      if (matchedExtra) {
        return {
          conflictType: 'book',
          detail: `Nomor invoice "${matchedExtra.noInvoice}" sudah dipakai pada tagihan tambahan buku #${book.no}.`,
        };
      }
    }
  }

  return null;
}
