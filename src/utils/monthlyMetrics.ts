import { ActivityEntry, BookJob, BookLog, InvoiceRecord } from '../types';
import {
  CompletionDateResolveOptions,
  InvoiceGroup,
  InvoiceHistorySections,
  buildInvoiceHistorySections,
  isBookCompletedStatus,
  resolveBookCompletionDate,
} from './invoiceHistoryHelpers';

/**
 * Mengekstrak kunci bulan 'YYYY-MM' dari string tanggal ISO.
 */
export function getIsoMonthKey(rawDate: string | null | undefined): string | null {
  if (!rawDate || typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  if (!/^\d{4}-\d{2}/.test(trimmed)) return null;
  const month = parseInt(trimmed.substring(5, 7), 10);
  if (!Number.isFinite(month) || month < 1 || month > 12) return null;
  return trimmed.substring(0, 7);
}

/**
 * Penentu bulan per buku:
 * - Buku Masuk -> tanggal naskah masuk (tglTerima)
 * - Buku Selesai & Belum Ditagih / Siap Ditagih -> Tgl Selesai (resolveBookCompletionDate)
 */
export function getBookMasukMonthKey(book: BookJob): string | null {
  return getIsoMonthKey(book.tglTerima);
}

export function getBookSelesaiMonthKey(
  book: BookJob,
  completionOptions?: CompletionDateResolveOptions
): string | null {
  return getIsoMonthKey(resolveBookCompletionDate(book, completionOptions));
}

/**
 * Penentu bulan per invoice:
 * - Ditagih -> tanggal invoice (tglInvoice)
 * - Dibayar -> tanggal bayar (tglDibayar)
 */
export function getInvoiceDitagihMonthKey(group: Pick<InvoiceGroup, 'tglInvoice'>): string | null {
  return getIsoMonthKey(group.tglInvoice);
}

export function getInvoiceDibayarMonthKey(group: Pick<InvoiceGroup, 'tglDibayar'>): string | null {
  return getIsoMonthKey(group.tglDibayar);
}

export interface SharedMonthlyMetricsInput {
  books: readonly BookJob[];
  invoices?: readonly InvoiceRecord[];
  legacyInvoiceTglKirim?: Record<string, string>;
  selectedMonth: string; // 'all' | 'YYYY-MM'
  completionOptions?: CompletionDateResolveOptions;
  sections?: InvoiceHistorySections;
  activity?: ActivityEntry[];
  logs?: BookLog[];
  statusSelesai?: string;
}

export interface SharedMonthlyMetrics {
  sections: InvoiceHistorySections;
  bukuMasukBooks: BookJob[];
  bukuMasukCount: number;
  bukuSelesaiBooks: BookJob[];
  bukuSelesaiCount: number;
  belumDitagihBooks: BookJob[];
  belumDitagihCount: number;
  belumDitagihNominal: number;
  siapDitagihCount: number;
  siapDitagihNominal: number;
  ditagihGroups: InvoiceGroup[];
  ditagihInvoiceCount: number;
  ditagihNominal: number;
  belumDibayarGroups: InvoiceGroup[];
  dibayarGroups: InvoiceGroup[];
  dibayarInvoiceCount: number;
  dibayarNominal: number;
  batalGroups: InvoiceGroup[];
  missingInvoiceDateGroups: InvoiceGroup[];
  missingInvoiceDateCount: number;
}

/**
 * Satu fungsi bersama untuk menentukan bulan setiap angka (per buku dan per invoice)
 * dan menghitung Belum Ditagih, Siap Ditagih, Ditagih, Dibayar, dan Buku Selesai.
 * Dipakai bersama oleh Dashboard dan tab Keuangan agar semua angka bulanan selalu identik.
 */
export function computeSharedMonthlyMetrics({
  books,
  invoices = [],
  legacyInvoiceTglKirim = {},
  selectedMonth,
  completionOptions,
  sections: precomputedSections,
  activity,
  logs,
  statusSelesai,
}: SharedMonthlyMetricsInput): SharedMonthlyMetrics {
  const resolvedCompletionOptions: CompletionDateResolveOptions = completionOptions ?? {
    activity,
    logs,
    statusSelesai,
  };

  const sections =
    precomputedSections ??
    buildInvoiceHistorySections(books, {
      ...resolvedCompletionOptions,
      invoices: [...invoices],
      legacyInvoiceTglKirim,
    });

  const isAll = selectedMonth === 'all';

  // 1. Buku Masuk -> tanggal naskah masuk (tglTerima)
  const bukuMasukBooks = isAll
    ? [...books]
    : books.filter((b) => getBookMasukMonthKey(b) === selectedMonth);

  // 2. Buku Selesai -> status Finish/Selesai, bulan ditentukan oleh Tgl Selesai (resolveBookCompletionDate)
  const allFinishedBooks = books.filter((b) =>
    isBookCompletedStatus(b.statusProgres, resolvedCompletionOptions.statusSelesai)
  );
  const bukuSelesaiBooks = isAll
    ? allFinishedBooks
    : allFinishedBooks.filter(
        (b) => getBookSelesaiMonthKey(b, resolvedCompletionOptions) === selectedMonth
      );

  // 3. Belum Ditagih / Siap Ditagih -> buku Finish yang belum punya invoice terbit, per bulan Tgl Selesai
  const belumDitagihBooks = isAll
    ? [...sections.belumDitagih]
    : sections.belumDitagih.filter(
        (b) => getBookSelesaiMonthKey(b, resolvedCompletionOptions) === selectedMonth
      );
  const belumDitagihCount = belumDitagihBooks.length;
  const belumDitagihNominal = belumDitagihBooks.reduce(
    (sum, b) => sum + (b.nilaiJasa || 0),
    0
  );

  // 4. Invoice aktif (Belum Dibayar + Lunas, tanpa Batal)
  const allActiveInvoiceGroups = [...sections.belumDibayar, ...sections.lunas];
  const missingInvoiceDateGroups = allActiveInvoiceGroups.filter(
    (g) => !getInvoiceDitagihMonthKey(g)
  );

  // Ditagih -> memakai tanggal invoice (tglInvoice)
  const ditagihGroups = isAll
    ? allActiveInvoiceGroups
    : allActiveInvoiceGroups.filter(
        (g) => getInvoiceDitagihMonthKey(g) === selectedMonth
      );
  const ditagihNominal = ditagihGroups.reduce((sum, g) => sum + g.totalTagihan, 0);

  // Belum Dibayar (filter bulanan memakai tglInvoice)
  const belumDibayarGroups = isAll
    ? [...sections.belumDibayar]
    : sections.belumDibayar.filter(
        (g) => getInvoiceDitagihMonthKey(g) === selectedMonth
      );

  // Dibayar (Lunas) -> memakai tgl bayar (tglDibayar)
  const dibayarGroups = isAll
    ? [...sections.lunas]
    : sections.lunas.filter((g) => getInvoiceDibayarMonthKey(g) === selectedMonth);
  const dibayarNominal = dibayarGroups.reduce((sum, g) => sum + g.totalTagihan, 0);

  // Batal -> memakai tanggal invoice (tglInvoice)
  const batalGroups = isAll
    ? [...sections.batal]
    : sections.batal.filter((g) => getInvoiceDitagihMonthKey(g) === selectedMonth);

  return {
    sections,
    bukuMasukBooks,
    bukuMasukCount: bukuMasukBooks.length,
    bukuSelesaiBooks,
    bukuSelesaiCount: bukuSelesaiBooks.length,
    belumDitagihBooks,
    belumDitagihCount,
    belumDitagihNominal,
    siapDitagihCount: belumDitagihCount,
    siapDitagihNominal: belumDitagihNominal,
    ditagihGroups,
    ditagihInvoiceCount: ditagihGroups.length,
    ditagihNominal,
    belumDibayarGroups,
    dibayarGroups,
    dibayarInvoiceCount: dibayarGroups.length,
    dibayarNominal,
    batalGroups,
    missingInvoiceDateGroups,
    missingInvoiceDateCount: missingInvoiceDateGroups.length,
  };
}
