import {
  BookJob,
  BookLog,
  InvoiceRecord,
  PackageRates,
  PaketType,
} from '../types';
import { PAKET_LIST } from '../config/masterData';
import { resolveSavedInvoiceNumber } from './invoiceHistoryHelpers';
import { isExternalRevisionLog } from './revisionHelpers';

export const DEFAULT_PACKAGE_RATES: PackageRates = {
  Basic: 2500,
  Standart: 4000,
  Premium: 5000,
};

export function cloneDefaultPackageRates(): PackageRates {
  return {
    Basic: DEFAULT_PACKAGE_RATES.Basic,
    Standart: DEFAULT_PACKAGE_RATES.Standart,
    Premium: DEFAULT_PACKAGE_RATES.Premium,
  };
}

export function normalizePackageRates(raw?: unknown): PackageRates {
  const base = cloneDefaultPackageRates();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  for (const paket of PAKET_LIST) {
    const val = Number(obj[paket]);
    if (Number.isFinite(val) && val >= 0) {
      base[paket] = Math.round(val);
    }
  }
  return base;
}

export function resolveBookBillingPages(
  book: Pick<BookJob, 'halamanFinal' | 'halamanAwal' | 'estimasiHalaman'>
): { pages: number; isEstimate: boolean } {
  const halFinal =
    typeof book.halamanFinal === 'number' &&
    Number.isFinite(book.halamanFinal) &&
    book.halamanFinal > 0
      ? Math.round(book.halamanFinal)
      : 0;
  if (halFinal > 0) {
    return { pages: halFinal, isEstimate: false };
  }

  const halEst =
    typeof book.estimasiHalaman === 'number' &&
    Number.isFinite(book.estimasiHalaman) &&
    book.estimasiHalaman > 0
      ? Math.round(book.estimasiHalaman)
      : typeof book.halamanAwal === 'number' &&
        Number.isFinite(book.halamanAwal) &&
        book.halamanAwal > 0
      ? Math.round(book.halamanAwal)
      : 0;

  return {
    pages: halEst,
    isEstimate: halEst > 0,
  };
}

export interface BookTariffCalculation {
  pages: number;
  isEstimate: boolean;
  paket: PaketType;
  ratePerPage: number;
  expectedNominal: number;
  savedNominal: number;
  diff: number; // savedNominal - expectedNominal
  absDiff: number;
  hasMismatch: boolean;
  hargaKhusus: boolean;
}

export function computeBookTariffCalculation(
  book: Pick<
    BookJob,
    'paket' | 'halamanFinal' | 'halamanAwal' | 'estimasiHalaman' | 'nilaiJasa' | 'hargaKhusus'
  >,
  rates: PackageRates = DEFAULT_PACKAGE_RATES
): BookTariffCalculation {
  const { pages, isEstimate } = resolveBookBillingPages(book);
  const paket: PaketType = book.paket || 'Basic';
  const rawRate = rates[paket] ?? DEFAULT_PACKAGE_RATES[paket] ?? 0;
  const ratePerPage = Number.isFinite(rawRate) && rawRate >= 0 ? Math.round(rawRate) : 0;
  const expectedNominal = Math.round(pages * ratePerPage);
  const savedNominal = Math.max(0, Math.round(Number(book.nilaiJasa) || 0));
  const diff = savedNominal - expectedNominal;
  const absDiff = Math.abs(diff);

  return {
    pages,
    isEstimate,
    paket,
    ratePerPage,
    expectedNominal,
    savedNominal,
    diff,
    absDiff,
    hasMismatch: savedNominal !== expectedNominal,
    hargaKhusus: Boolean(book.hargaKhusus),
  };
}

export function isBookLockedInIssuedInvoice(
  book: Pick<BookJob, 'id' | 'no'>,
  invoices: readonly InvoiceRecord[] = []
): boolean {
  for (const inv of invoices) {
    if (inv.status === 'Batal') continue;
    for (const item of inv.items || []) {
      if (item.itemType === 'tagihan_tambahan') continue;
      if (book.id && item.bookId && item.bookId === book.id) return true;
      if (book.no > 0 && item.bookNo === book.no) return true;
    }
  }
  return false;
}

export function isBookEligibleForBulkTariff(
  book: BookJob,
  invoices: readonly InvoiceRecord[] = []
): boolean {
  if (book.statusBayar !== 'Belum Ditagih') return false;
  if (resolveSavedInvoiceNumber(book)) return false;
  if (isBookLockedInIssuedInvoice(book, invoices)) return false;
  if (book.hargaKhusus) return false;
  return true;
}

export interface BulkTariffPreviewItem {
  book: BookJob;
  pages: number;
  isEstimate: boolean;
  oldNilaiJasa: number;
  newNilaiJasa: number;
  diff: number;
}

export function buildBulkTariffPreviewItems(
  books: readonly BookJob[],
  invoices: readonly InvoiceRecord[],
  prevRates: PackageRates,
  nextRates: PackageRates,
  mode: 'rate_change' | 'recalculate'
): BulkTariffPreviewItem[] {
  const result: BulkTariffPreviewItem[] = [];

  for (const book of books) {
    if (!isBookEligibleForBulkTariff(book, invoices)) continue;

    const prevCalc = computeBookTariffCalculation(book, prevRates);
    const nextCalc = computeBookTariffCalculation(book, nextRates);
    if (nextCalc.pages <= 0) continue;

    const oldNilaiJasa = nextCalc.savedNominal;
    const newNilaiJasa = nextCalc.expectedNominal;
    if (oldNilaiJasa === newNilaiJasa) continue;

    if (mode === 'rate_change') {
      // Hanya ubah buku yang nilai jasanya sebelumnya memang mengikuti tarif lama
      if (oldNilaiJasa !== prevCalc.expectedNominal) continue;
    }

    result.push({
      book,
      pages: nextCalc.pages,
      isEstimate: nextCalc.isEstimate,
      oldNilaiJasa,
      newNilaiJasa,
      diff: newNilaiJasa - oldNilaiJasa,
    });
  }

  return result.sort((a, b) => (a.book.no || 0) - (b.book.no || 0));
}

export function willGainFirstCountedRevisionForCreate(
  book: Pick<BookJob, 'paket'>,
  existingLogsForBook: readonly BookLog[],
  candidateLog: Pick<BookLog, 'jenis' | 'dari'> & { isi?: string }
): boolean {
  if (book.paket !== 'Basic') return false;
  if (!isExternalRevisionLog(candidateLog)) return false;
  const existingCounted = existingLogsForBook.reduce(
    (sum, log) => (isExternalRevisionLog(log) ? sum + 1 : sum),
    0
  );
  return existingCounted === 0;
}

export function willGainFirstCountedRevisionForEdit(
  targetBook: Pick<BookJob, 'id' | 'no' | 'paket'>,
  targetLogsForBook: readonly BookLog[],
  existingLog: BookLog,
  nextLog: Pick<BookLog, 'bookId' | 'bookNo' | 'jenis' | 'dari'> & { isi?: string }
): boolean {
  if (targetBook.paket !== 'Basic') return false;
  if (!isExternalRevisionLog(nextLog)) return false;

  const sameBook =
    (Boolean(targetBook.id) && existingLog.bookId === targetBook.id) ||
    (targetBook.no > 0 && existingLog.bookNo === targetBook.no);

  if (sameBook && isExternalRevisionLog(existingLog)) {
    return false;
  }

  const remainingCounted = targetLogsForBook.reduce((sum, l) => {
    const isSameEntry = existingLog.id ? l.id === existingLog.id : l === existingLog;
    if (isSameEntry) return sum;
    return isExternalRevisionLog(l) ? sum + 1 : sum;
  }, 0);

  return remainingCounted === 0;
}
