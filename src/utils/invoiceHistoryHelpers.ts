import {
  ActivityEntry,
  BookJob,
  BookLog,
  InvoiceRecord,
  PaketType,
} from '../types';
import { normalizeIsoDate } from './bookHelpers';
import { DEFAULT_STATUS_SELESAI, isStatusSelesai } from '../config/masterData';

const INVOICE_CUSTOM_FIELD_KEYS = new Set([
  'noinvoice',
  'nomorinvoice',
  'nomerinvoice',
  'invoiceno',
  'invoicenumber',
  'noinv',
  'nomorinv',
  'nofaktur',
  'nomorfaktur',
  'kodeinvoice',
]);

export interface CompletionDateResolveOptions {
  activity?: ActivityEntry[];
  logs?: BookLog[];
  statusSelesai?: string;
}

/**
 * Mengecek apakah status buku termasuk status selesai akhir (Selesai / Finish / custom statusSelesai).
 */
export function isBookCompletedStatus(
  status: string | undefined | null,
  customStatusSelesai: string = DEFAULT_STATUS_SELESAI
): boolean {
  const norm = String(status || '').trim().toLowerCase();
  if (!norm) return false;
  return (
    norm === 'selesai' ||
    norm === 'finish' ||
    isStatusSelesai(status, customStatusSelesai)
  );
}

/**
 * Mengembalikan angka "Final ke-N" untuk chip hanya jika buku sudah mencapai final lebih dari satu kali (>= 2).
 */
export function getFinalCycleBadgeNumber(
  book: Pick<BookJob, 'riwayatFinal' | 'statusProgres'>,
  customStatusSelesai: string = DEFAULT_STATUS_SELESAI
): number | null {
  const entries = Array.isArray(book.riwayatFinal) ? book.riwayatFinal : [];
  if (entries.length === 0) return null;

  const isCompleted = isBookCompletedStatus(book.statusProgres, customStatusSelesai);
  const completedCount = entries.filter((e) => Boolean(e.tglSelesai) || !e.tglDibukaKembali).length;
  const maxKe = entries.reduce((m, e) => Math.max(m, e.finalKe || 1), 0);

  if (isCompleted) {
    const latestHasReopen = Boolean(entries[entries.length - 1]?.tglDibukaKembali);
    const activeKe = latestHasReopen ? maxKe + 1 : Math.max(maxKe, completedCount);
    return activeKe >= 2 ? activeKe : null;
  }

  // Jika sedang dalam koreksi setelah >= 2 kali final sebelumnya
  return completedCount >= 2 ? maxKe : null;
}

function normalizeDateLike(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      const dt = (raw as { toDate: () => Date }).toDate();
      return normalizeIsoDate(dt).value;
    } catch {
      return null;
    }
  }
  return normalizeIsoDate(raw).value;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textIndicatesTransitionToSelesai(
  rawText: string,
  customStatusSelesai?: string
): boolean {
  const text = rawText.trim().toLowerCase();
  if (!text) return false;
  if (text.includes('belum selesai')) return false;
  if (text.includes('dibuka kembali')) return false;

  const targets = ['selesai', 'finish'];
  const customClean = customStatusSelesai?.trim().toLowerCase();
  if (customClean && !targets.includes(customClean)) {
    targets.push(customClean);
  }

  const targetPattern = targets.map(escapeRegex).join('|');
  const explicitTargetRegex = new RegExp(
    `(?:->|=>|\\bke\\b|\\bmenjadi\\b|:)\\s*(?:${targetPattern})\\b`,
    'i'
  );
  if (explicitTargetRegex.test(text)) return true;

  const fromSelesaiRegex = new RegExp(`\\bdari\\s+(?:${targetPattern})\\b`, 'i');
  if (fromSelesaiRegex.test(text)) return false;

  const bareTargetRegex = new RegExp(`\\b(?:${targetPattern})\\b`, 'i');
  return bareTargetRegex.test(text);
}

function logTextIndicatesStatusToSelesai(
  rawText: string,
  customStatusSelesai?: string
): boolean {
  const text = rawText.trim().toLowerCase();
  if (!text || text.includes('belum selesai')) return false;

  const targets = ['selesai', 'finish'];
  const customClean = customStatusSelesai?.trim().toLowerCase();
  if (customClean && !targets.includes(customClean)) {
    targets.push(customClean);
  }
  const targetPattern = targets.map(escapeRegex).join('|');
  const statusChangeRegex = new RegExp(
    `\\bstatus\\b[^\\n]*?\\b(?:berubah|ubah|diubah|menjadi|ke|->|:)\\s*(?:${targetPattern})\\b`,
    'i'
  );
  return statusChangeRegex.test(text);
}

function matchesBookRef(
  book: BookJob,
  refBookId?: string,
  refBookNo?: number
): boolean {
  if (book.id && refBookId && refBookId === book.id) return true;
  if (book.no > 0 && typeof refBookNo === 'number' && refBookNo === book.no) return true;
  return false;
}

/**
 * Sumber tunggal tanggal selesai buku ("Tgl Selesai"):
 * 1. Field `tglSelesai` pada buku, jika terisi (termasuk yang diisi manual).
 * 2. Riwayat perubahan status ke Selesai/Finish (aktivitas `book_status` dan log status eksplisit); jika ada beberapa, ambil yang terbaru.
 * 3. Tanggal "Update" (`updateTerakhir`, field yang sama dengan "Lama di Status Ini"), hanya jika status buku saat ini Selesai/Finish.
 * 4. Field `tglSelesaiLayout`, hanya jika valid dan tidak sama dengan `tglTerima`.
 * 5. Jika semuanya tidak ada, mengembalikan null (tampil "-") dan TIDAK pernah memakai `tglTerima`.
 */
export function resolveBookCompletionDate(
  book: BookJob,
  options?: CompletionDateResolveOptions
): string | null {
  const tglTerimaNorm = normalizeDateLike(book.tglTerima);

  // 1. Field tglSelesai pada buku jika terisi
  const directCompletion = normalizeDateLike(book.tglSelesai);
  if (directCompletion) {
    return directCompletion;
  }

  // Bila buku sudah pernah dibuka kembali pasca-final dan saat ini belum selesai lagi,
  // jangan tampilkan tanggal selesai lama sebagai Tgl Selesai aktif.
  const hasReopenHistory = Array.isArray(book.riwayatFinal) && book.riwayatFinal.length > 0;
  const currentlyCompleted = isBookCompletedStatus(book.statusProgres, options?.statusSelesai);
  if (hasReopenHistory && !currentlyCompleted) {
    return null;
  }

  const latestReopenDate = hasReopenHistory
    ? book.riwayatFinal!
        .map((e) => normalizeDateLike(e.tglDibukaKembali))
        .filter((d): d is string => Boolean(d))
        .sort((a, b) => b.localeCompare(a))[0] || null
    : null;

  // 2. Riwayat perubahan status ke Selesai/Finish (gabungkan activity book_status & log status eksplisit, ambil terbaru)
  const historyDates: string[] = [];

  if (options?.activity && options.activity.length > 0) {
    for (const entry of options.activity) {
      if (
        entry.type === 'book_status' &&
        matchesBookRef(book, entry.bookId, entry.bookNo) &&
        textIndicatesTransitionToSelesai(
          `${entry.title || ''} ${entry.detail || ''}`,
          options.statusSelesai
        )
      ) {
        const dt = normalizeDateLike(entry.createdAt);
        if (dt && (!latestReopenDate || dt >= latestReopenDate)) {
          historyDates.push(dt);
        }
      }
    }
  }

  if (options?.logs && options.logs.length > 0) {
    for (const log of options.logs) {
      if (
        Boolean(log.tanggal) &&
        matchesBookRef(book, log.bookId, log.bookNo) &&
        logTextIndicatesStatusToSelesai(log.isi || '', options.statusSelesai)
      ) {
        const dt = normalizeDateLike(log.tanggal);
        if (dt && (!latestReopenDate || dt >= latestReopenDate)) {
          historyDates.push(dt);
        }
      }
    }
  }

  if (historyDates.length > 0) {
    historyDates.sort((a, b) => b.localeCompare(a));
    return historyDates[0];
  }

  // 3. Tanggal "Update" pada Status Saat Ini (updateTerakhir), hanya jika status buku saat ini Selesai/Finish
  if (currentlyCompleted) {
    const updateDate = normalizeDateLike(book.updateTerakhir);
    if (updateDate) {
      return updateDate;
    }
  }

  // 4. Field tglSelesaiLayout hanya jika valid dan tidak sama dengan tglTerima (bila bukan buku pasca-reopen)
  if (!hasReopenHistory) {
    const layoutCompletion = normalizeDateLike(book.tglSelesaiLayout);
    if (layoutCompletion && (!tglTerimaNorm || layoutCompletion !== tglTerimaNorm)) {
      return layoutCompletion;
    }
  }

  // 5. Kosong -> tampil "-" (jangan pernah memakai tglTerima)
  return null;
}

/**
 * Mengambil nomor invoice yang SUDAH TERSIMPAN pada data buku tanpa membuat atau mengubah nomor baru.
 */
export function resolveSavedInvoiceNumber(book: BookJob): string | null {
  const direct = book.noInvoice;
  if (typeof direct === 'string') {
    const trimmed = direct.trim();
    if (trimmed && trimmed !== '-' && trimmed.toLowerCase() !== 'null') {
      return trimmed;
    }
  }

  if (book.customFields && typeof book.customFields === 'object') {
    for (const [key, val] of Object.entries(book.customFields)) {
      const normKey = key.toLowerCase().replace(/[\s_.-]+/g, '');
      if (INVOICE_CUSTOM_FIELD_KEYS.has(normKey)) {
        const str = val !== null && val !== undefined ? String(val).trim() : '';
        if (str && str !== '-' && str.toLowerCase() !== 'null') {
          return str;
        }
      }
    }
  }

  return null;
}

export function getBookSavedRevisionFee(book: BookJob): number {
  return typeof book.biayaRevisiSnapshot === 'number' && Number.isFinite(book.biayaRevisiSnapshot)
    ? Math.max(0, Math.round(book.biayaRevisiSnapshot))
    : 0;
}

export function getBookTotalWithSavedRevision(book: BookJob): number {
  return (book.nilaiJasa || 0) + getBookSavedRevisionFee(book);
}

export interface InvoiceGroupRow {
  rowKey: string;
  book?: BookJob;
  bookId?: string;
  bookNo: number;
  judul: string;
  penulis: string;
  halaman: number;
  paket: PaketType;
  nilaiJasa: number;
  biayaRevisi: number;
  revisiBerbayarCount: number;
  extraFeesTotal: number;
  rowTotal: number;
  isTagihanTambahan: boolean;
  tagihanTambahanId?: string | null;
  keteranganTambahan?: string | null;
}

export interface InvoiceGroup {
  groupKey: string;
  invoiceNo: string;
  hasSavedInvoiceNo: boolean;
  tglInvoice: string | null;
  tglDibayar: string | null;
  tglKirim: string | null;
  status: 'Belum Dibayar' | 'Lunas' | 'Batal';
  voidReason?: string | null;
  voidedAt?: string | null;
  isRecorded: boolean;
  invoiceRecord?: InvoiceRecord;
  rows: InvoiceGroupRow[];
  books: BookJob[];
  totalTagihan: number;
  totalBiayaRevisiSnapshot: number;
  latestTglSelesai: string | null;
  maxBookNo: number;
}

export interface InvoiceHistorySections {
  belumDitagih: BookJob[];
  belumDibayar: InvoiceGroup[];
  lunas: InvoiceGroup[];
  batal: InvoiceGroup[];
}

export interface BuildInvoiceHistoryOptions extends CompletionDateResolveOptions {
  invoices?: InvoiceRecord[];
  legacyInvoiceTglKirim?: Record<string, string>;
}

function compareIsoDesc(a: string | null, b: string | null): number {
  const va = a || '0000-00-00';
  const vb = b || '0000-00-00';
  return vb.localeCompare(va);
}

function findMatchingBook(
  allBooks: readonly BookJob[],
  bookId?: string,
  bookNo?: number
): BookJob | undefined {
  if (bookId) {
    const byId = allBooks.find((b) => b.id === bookId);
    if (byId) return byId;
  }
  if (typeof bookNo === 'number' && bookNo > 0) {
    return allBooks.find((b) => b.no === bookNo);
  }
  return undefined;
}

/**
 * Mengelompokkan data riwayat invoice ke:
 * 1. Belum Ditagih (buku selesai yang belum masuk invoice, urut tgl selesai terlama -> terbaru)
 * 2. Belum Dibayar (gabungan snapshot invoice resmi + grup buku lama, urut terbaru -> terlama)
 * 3. Lunas (urut terbaru -> terlama)
 * 4. Batal (snapshot invoice yang dibatalkan, disembunyikan secara bawaan kecuali "Tampilkan batal" aktif)
 */
export function buildInvoiceHistorySections(
  allOrFinishedBooks: readonly BookJob[],
  options?: BuildInvoiceHistoryOptions
): InvoiceHistorySections {
  const invoices = options?.invoices || [];
  const legacyTglKirimMap = options?.legacyInvoiceTglKirim || {};

  const belumDitagih: BookJob[] = [];
  const belumDibayar: InvoiceGroup[] = [];
  const lunas: InvoiceGroup[] = [];
  const batal: InvoiceGroup[] = [];

  const activeRecordsByLowerNo = new Map<string, InvoiceRecord>();

  // 1. Proses semua InvoiceRecord resmi (Terbit & Batal)
  for (const record of invoices) {
    const normNo = record.noInvoice.trim().toLowerCase();
    if (!normNo) continue;

    const rows: InvoiceGroupRow[] = [];
    const linkedBooks: BookJob[] = [];
    const seenBookKeys = new Set<string>();
    const itemStatuses: Array<'Belum Dibayar' | 'Lunas'> = [];
    const paidDates: string[] = [];

    record.items.forEach((item, idx) => {
      const matchedBook = findMatchingBook(allOrFinishedBooks, item.bookId, item.bookNo);
      if (matchedBook) {
        const bKey = matchedBook.id || `no:${matchedBook.no}`;
        if (!seenBookKeys.has(bKey)) {
          seenBookKeys.add(bKey);
          linkedBooks.push(matchedBook);
        }
      }

      if (item.itemType === 'tagihan_tambahan') {
        const matchedExtra = matchedBook?.tagihanTambahan?.find(
          (t) => t.id === item.tagihanTambahanId
        );
        const isPaid = matchedExtra?.status === 'Lunas';
        if (record.status === 'Terbit') {
          itemStatuses.push(isPaid ? 'Lunas' : 'Belum Dibayar');
          if (isPaid && matchedExtra?.tglDibayar) paidDates.push(matchedExtra.tglDibayar);
        }
        rows.push({
          rowKey: `rec-${record.id || normNo}-extra-${item.tagihanTambahanId || idx}`,
          book: matchedBook,
          bookId: item.bookId,
          bookNo: item.bookNo,
          judul: item.keteranganTambahan
            ? `${item.judul} — Tagihan tambahan: ${item.keteranganTambahan}`
            : `${item.judul} — Tagihan tambahan`,
          penulis: item.penulis,
          halaman: item.halaman,
          paket: item.paket,
          nilaiJasa: item.nilaiJasa,
          biayaRevisi: 0,
          revisiBerbayarCount: 0,
          extraFeesTotal: (item.extraFees || []).reduce((s, e) => s + (e.nominal || 0), 0),
          rowTotal: item.subtotal,
          isTagihanTambahan: true,
          tagihanTambahanId: item.tagihanTambahanId,
          keteranganTambahan: item.keteranganTambahan,
        });
      } else {
        const isPaid = matchedBook?.statusBayar === 'Lunas';
        if (record.status === 'Terbit') {
          itemStatuses.push(isPaid ? 'Lunas' : 'Belum Dibayar');
          if (isPaid && matchedBook?.tglDibayar) paidDates.push(matchedBook.tglDibayar);
        }
        const extraTotal = (item.extraFees || []).reduce((s, e) => s + (e.nominal || 0), 0);
        rows.push({
          rowKey: `rec-${record.id || normNo}-book-${item.bookId || item.bookNo}-${idx}`,
          book: matchedBook,
          bookId: item.bookId,
          bookNo: item.bookNo,
          judul: item.judul,
          penulis: item.penulis,
          halaman: item.halaman,
          paket: item.paket,
          nilaiJasa: item.nilaiJasa,
          biayaRevisi: item.biayaRevisiSnapshot || 0,
          revisiBerbayarCount: item.revisiBerbayarSnapshot || 0,
          extraFeesTotal: extraTotal,
          rowTotal: item.subtotal,
          isTagihanTambahan: false,
        });
      }
    });

    const selesaiDates = rows
      .map((r) => (r.book ? resolveBookCompletionDate(r.book, options) : null))
      .filter((d): d is string => Boolean(d))
      .sort((a, b) => b.localeCompare(a));

    const maxBookNo = rows.reduce((m, r) => Math.max(m, r.bookNo || 0), 0);

    if (record.status === 'Batal') {
      batal.push({
        groupKey: `void:${record.id || normNo}`,
        invoiceNo: record.noInvoice,
        hasSavedInvoiceNo: true,
        tglInvoice: record.tglInvoice || null,
        tglDibayar: null,
        tglKirim: record.tglKirim || null,
        status: 'Batal',
        voidReason: record.voidReason || null,
        voidedAt: record.voidedAt || null,
        isRecorded: true,
        invoiceRecord: record,
        rows,
        books: linkedBooks,
        totalTagihan: record.totalTagihan,
        totalBiayaRevisiSnapshot: record.totalBiayaRevisi || 0,
        latestTglSelesai: selesaiDates[0] || null,
        maxBookNo,
      });
      continue;
    }

    activeRecordsByLowerNo.set(normNo, record);
    const allLunas = itemStatuses.length > 0 && itemStatuses.every((st) => st === 'Lunas');
    const derivedStatus: 'Belum Dibayar' | 'Lunas' = allLunas ? 'Lunas' : 'Belum Dibayar';
    paidDates.sort((a, b) => b.localeCompare(a));

    const group: InvoiceGroup = {
      groupKey: `rec:${record.id || normNo}`,
      invoiceNo: record.noInvoice,
      hasSavedInvoiceNo: true,
      tglInvoice: record.tglInvoice || null,
      tglDibayar: allLunas ? paidDates[0] || null : null,
      tglKirim: record.tglKirim || null,
      status: derivedStatus,
      isRecorded: true,
      invoiceRecord: record,
      rows,
      books: linkedBooks,
      totalTagihan: record.totalTagihan,
      totalBiayaRevisiSnapshot: record.totalBiayaRevisi || 0,
      latestTglSelesai: selesaiDates[0] || null,
      maxBookNo,
    };

    if (derivedStatus === 'Lunas') {
      lunas.push(group);
    } else {
      belumDibayar.push(group);
    }
  }

  // 2. Proses buku yang belum tercakup InvoiceRecord aktif + legacy buku tanpa InvoiceRecord
  const legacyBuckets = new Map<
    string,
    {
      savedInvNo: string | null;
      books: BookJob[];
      extraItems: Array<{ book: BookJob; item: NonNullable<BookJob['tagihanTambahan']>[number] }>;
    }
  >();

  for (const book of allOrFinishedBooks) {
    const savedInvNo = resolveSavedInvoiceNumber(book);
    const isCompleted = isBookCompletedStatus(book.statusProgres, options?.statusSelesai);

    if (!savedInvNo && book.statusBayar === 'Belum Ditagih') {
      if (isCompleted) {
        belumDitagih.push(book);
      }
    } else if (isCompleted || savedInvNo || book.statusBayar !== 'Belum Ditagih') {
      const coveredByActiveRecord =
        savedInvNo && activeRecordsByLowerNo.has(savedInvNo.trim().toLowerCase());
      if (!coveredByActiveRecord) {
        const groupKey = savedInvNo
          ? `inv:${savedInvNo.toLowerCase()}`
          : `unnumbered:${book.id || book.no}`;

        const bucket = legacyBuckets.get(groupKey);
        if (bucket) {
          bucket.books.push(book);
        } else {
          legacyBuckets.set(groupKey, { savedInvNo, books: [book], extraItems: [] });
        }
      }
    }

    // Legacy tagihanTambahan yang sudah ditagihkan di luar InvoiceRecord aktif
    if (Array.isArray(book.tagihanTambahan)) {
      for (const item of book.tagihanTambahan) {
        if (item.status === 'Belum Ditagih') continue;
        const itemInv = item.noInvoice?.trim() || null;
        if (itemInv && activeRecordsByLowerNo.has(itemInv.toLowerCase())) continue;
        const groupKey = itemInv
          ? `inv:${itemInv.toLowerCase()}`
          : `unnumbered-extra:${book.id || book.no}:${item.id}`;
        const bucket = legacyBuckets.get(groupKey);
        if (bucket) {
          bucket.extraItems.push({ book, item });
        } else {
          legacyBuckets.set(groupKey, {
            savedInvNo: itemInv,
            books: [],
            extraItems: [{ book, item }],
          });
        }
      }
    }
  }

  // Belum Ditagih: urutkan dari tanggal selesai TERLAMA ke TERBARU
  belumDitagih.sort((a, b) => {
    const da = resolveBookCompletionDate(a, options) || '9999-99-99';
    const db = resolveBookCompletionDate(b, options) || '9999-99-99';
    const cmp = da.localeCompare(db);
    if (cmp !== 0) return cmp;
    return a.no - b.no;
  });

  // 3. Konversi bucket legacy ke InvoiceGroup
  for (const [groupKey, bucket] of legacyBuckets.entries()) {
    const sortedBooks = [...bucket.books].sort((a, b) => a.no - b.no);
    const rows: InvoiceGroupRow[] = [
      ...sortedBooks.map((book) => {
        const revFee = getBookSavedRevisionFee(book);
        return {
          rowKey: `leg-book-${book.id || book.no}`,
          book,
          bookId: book.id,
          bookNo: book.no,
          judul: book.judul,
          penulis: book.penulis,
          halaman: book.halamanFinal || book.halamanAwal || 0,
          paket: book.paket,
          nilaiJasa: book.nilaiJasa || 0,
          biayaRevisi: revFee,
          revisiBerbayarCount: book.revisiBerbayarSnapshot || 0,
          extraFeesTotal: 0,
          rowTotal: (book.nilaiJasa || 0) + revFee,
          isTagihanTambahan: false,
        };
      }),
      ...bucket.extraItems.map(({ book, item }) => ({
        rowKey: `leg-extra-${book.id || book.no}-${item.id}`,
        book,
        bookId: book.id,
        bookNo: book.no,
        judul: `${book.judul} — Tagihan tambahan: ${item.keterangan}`,
        penulis: book.penulis,
        halaman: book.halamanFinal || book.halamanAwal || 0,
        paket: book.paket,
        nilaiJasa: item.nominal,
        biayaRevisi: 0,
        revisiBerbayarCount: 0,
        extraFeesTotal: 0,
        rowTotal: item.nominal,
        isTagihanTambahan: true,
        tagihanTambahanId: item.id,
        keteranganTambahan: item.keterangan,
      })),
    ];

    const totalBiayaRevisiSnapshot = sortedBooks.reduce(
      (sum, b) => sum + getBookSavedRevisionFee(b),
      0
    );
    const totalTagihan = rows.reduce((sum, r) => sum + r.rowTotal, 0);

    const allBooksLunas = sortedBooks.every((b) => b.statusBayar === 'Lunas');
    const allExtrasLunas = bucket.extraItems.every((e) => e.item.status === 'Lunas');
    const status: 'Belum Dibayar' | 'Lunas' =
      allBooksLunas && allExtrasLunas ? 'Lunas' : 'Belum Dibayar';

    const tglInvoice =
      sortedBooks.find((b) => Boolean(b.tglInvoice))?.tglInvoice ||
      bucket.extraItems.find((e) => Boolean(e.item.tglInvoice))?.item.tglInvoice ||
      null;

    let tglDibayar: string | null = null;
    if (status === 'Lunas') {
      const paidDates = [
        ...sortedBooks.map((b) => b.tglDibayar),
        ...bucket.extraItems.map((e) => e.item.tglDibayar),
      ]
        .filter((d): d is string => Boolean(d))
        .sort((a, b) => b.localeCompare(a));
      tglDibayar = paidDates[0] || null;
    }

    const selesaiDates = sortedBooks
      .map((b) => resolveBookCompletionDate(b, options))
      .filter((d): d is string => Boolean(d))
      .sort((a, b) => b.localeCompare(a));

    const maxBookNo = rows.reduce((m, r) => Math.max(m, r.bookNo || 0), 0);
    const tglKirim = bucket.savedInvNo
      ? legacyTglKirimMap[bucket.savedInvNo.trim().toLowerCase()] || null
      : null;

    const allLinkedBooks = Array.from(
      new Map<string, BookJob>(
        [...sortedBooks, ...bucket.extraItems.map((e) => e.book)].map((b) => [
          b.id || `no:${b.no}`,
          b,
        ])
      ).values()
    );

    const group: InvoiceGroup = {
      groupKey,
      invoiceNo: bucket.savedInvNo || '-',
      hasSavedInvoiceNo: Boolean(bucket.savedInvNo),
      tglInvoice,
      tglDibayar,
      tglKirim,
      status,
      isRecorded: false,
      rows,
      books: allLinkedBooks,
      totalTagihan,
      totalBiayaRevisiSnapshot,
      latestTglSelesai: selesaiDates[0] || null,
      maxBookNo,
    };

    if (status === 'Lunas') {
      lunas.push(group);
    } else {
      belumDibayar.push(group);
    }
  }

  // Urutkan terbaru -> terlama
  const sortNewestFirst = (a: InvoiceGroup, b: InvoiceGroup): number => {
    const primaryA = a.tglInvoice || a.latestTglSelesai;
    const primaryB = b.tglInvoice || b.latestTglSelesai;
    const cmp = compareIsoDesc(primaryA, primaryB);
    if (cmp !== 0) return cmp;
    const payCmp = compareIsoDesc(a.tglDibayar, b.tglDibayar);
    if (payCmp !== 0) return payCmp;
    return b.maxBookNo - a.maxBookNo;
  };

  belumDibayar.sort(sortNewestFirst);
  lunas.sort(sortNewestFirst);
  batal.sort(sortNewestFirst);

  return { belumDitagih, belumDibayar, lunas, batal };
}

export function bookMatchesMonthFilter(
  book: BookJob,
  selectedMonth: string,
  options?: CompletionDateResolveOptions
): boolean {
  if (selectedMonth === 'all') return true;
  const completionDate = resolveBookCompletionDate(book, options);
  return (
    completionDate?.substring(0, 7) === selectedMonth ||
    book.tglInvoice?.substring(0, 7) === selectedMonth ||
    book.tglDibayar?.substring(0, 7) === selectedMonth
  );
}

export function groupMatchesMonthFilter(
  group: InvoiceGroup,
  selectedMonth: string,
  options?: CompletionDateResolveOptions
): boolean {
  if (selectedMonth === 'all') return true;
  if (
    group.tglInvoice?.substring(0, 7) === selectedMonth ||
    group.tglDibayar?.substring(0, 7) === selectedMonth ||
    group.tglKirim?.substring(0, 7) === selectedMonth
  ) {
    return true;
  }
  return group.books.some((b) => bookMatchesMonthFilter(b, selectedMonth, options));
}

export function bookMatchesSearchFilter(book: BookJob, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const savedInv = resolveSavedInvoiceNumber(book);
  return (
    book.judul.toLowerCase().includes(q) ||
    book.penulis.toLowerCase().includes(q) ||
    (savedInv ? savedInv.toLowerCase().includes(q) : false)
  );
}

export function groupMatchesSearchFilter(group: InvoiceGroup, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (group.hasSavedInvoiceNo && group.invoiceNo.toLowerCase().includes(q)) {
    return true;
  }
  return group.rows.some(
    (r) =>
      r.judul.toLowerCase().includes(q) ||
      r.penulis.toLowerCase().includes(q)
  );
}
