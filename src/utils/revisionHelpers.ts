import { BookJob, BookLog, PaketType, RevisionSettings } from '../types';
import { KODE_DARI_MAP, PAKET_LIST } from '../config/masterData';
import { normalizeLogJenis } from '../config/logConstants';
import { sortLogsLatestFirst } from './logHelpers';
import { resolveSavedInvoiceNumber } from './invoiceHistoryHelpers';

export const DEFAULT_REVISION_SETTINGS: RevisionSettings = {
  Basic: { batasGratis: 3, biayaPerRevisi: 0 },
  Standart: { batasGratis: 3, biayaPerRevisi: 0 },
  Premium: { batasGratis: 3, biayaPerRevisi: 0 },
};

const EXTERNAL_REVISION_SENDERS = new Set([
  'penulis',
  'editor',
  'coped',
  'penerbit',
  'p',
  'e',
  'c',
  'n',
]);

export function cloneDefaultRevisionSettings(): RevisionSettings {
  return {
    Basic: { ...DEFAULT_REVISION_SETTINGS.Basic },
    Standart: { ...DEFAULT_REVISION_SETTINGS.Standart },
    Premium: { ...DEFAULT_REVISION_SETTINGS.Premium },
  };
}

export function normalizeRevisionSettings(raw?: unknown): RevisionSettings {
  const base = cloneDefaultRevisionSettings();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  for (const paket of PAKET_LIST) {
    const entry = obj[paket];
    if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      const rawBatas = Number(e.batasGratis);
      const rawBiaya = Number(e.biayaPerRevisi);
      base[paket] = {
        batasGratis:
          Number.isFinite(rawBatas) && rawBatas >= 0
            ? Math.min(999, Math.trunc(rawBatas))
            : DEFAULT_REVISION_SETTINGS[paket].batasGratis,
        biayaPerRevisi:
          Number.isFinite(rawBiaya) && rawBiaya >= 0
            ? Math.round(rawBiaya)
            : DEFAULT_REVISION_SETTINGS[paket].biayaPerRevisi,
      };
    }
  }
  return base;
}

export function getUnconfiguredRevisionPackages(settings: RevisionSettings): PaketType[] {
  return PAKET_LIST.filter((paket) => (settings[paket]?.biayaPerRevisi ?? 0) <= 0);
}

export function hasUnconfiguredRevisionFee(settings: RevisionSettings): boolean {
  return getUnconfiguredRevisionPackages(settings).length > 0;
}

/**
 * Mengecek apakah catatan log termasuk Revisi (R) yang berasal dari pihak luar:
 * Penulis (P), Editor (E), Coped (C), atau Penerbit (N).
 * Jenis selain Revisi (Pertanyaan, Tambahan naskah, Masalah, Info) dan catatan dari
 * Saya (S), Korektor (K), kosong (-), atau Lama tidak dihitung.
 */
export function isExternalRevisionLog(
  log: Pick<BookLog, 'jenis' | 'dari'> & { isi?: string }
): boolean {
  const jenisNorm = String(log.jenis || '').trim().toLowerCase();
  if (jenisNorm !== 'revisi' && jenisNorm !== 'r') return false;

  const dariNorm = String(log.dari || '').trim().toLowerCase();
  if (EXTERNAL_REVISION_SENDERS.has(dariNorm)) return true;

  // B3: Catatan otomatis dari fitur Buka Kembali setelah final ikut dihitung meskipun Dari = "Lainnya"
  if (
    typeof log.isi === 'string' &&
    log.isi.trim().toLowerCase().startsWith('dibuka kembali setelah final:')
  ) {
    return true;
  }

  return false;
}

/**
 * Mengelompokkan daftar log ke setiap buku secara aman tanpa menghitung ganda
 * ketika log cocok dengan `book.id` sekaligus `book.no`.
 */
export function buildLogsByBookKeyMap(
  books: readonly BookJob[],
  logs: readonly BookLog[]
): Map<string, BookLog[]> {
  const map = new Map<string, BookLog[]>();
  const bookById = new Map<string, BookJob>();
  const bookByNo = new Map<number, BookJob>();

  for (const book of books) {
    const key = book.id || `no_${book.no}`;
    map.set(key, []);
    if (book.id) bookById.set(book.id, book);
    if (book.no > 0) bookByNo.set(book.no, book);
  }

  for (const log of logs) {
    const matched =
      (log.bookId ? bookById.get(log.bookId) : undefined) ||
      (log.bookNo > 0 ? bookByNo.get(log.bookNo) : undefined);
    if (!matched) continue;
    const key = matched.id || `no_${matched.no}`;
    const list = map.get(key);
    if (list) list.push(log);
  }

  return map;
}

export function getBookRevisionMapKey(book: Pick<BookJob, 'id' | 'no'>): string {
  return book.id || `no_${book.no}`;
}

export function getLogsForBook(
  book: Pick<BookJob, 'id' | 'no'>,
  logs: readonly BookLog[]
): BookLog[] {
  const seenIds = new Set<string>();
  const result: BookLog[] = [];

  for (const log of logs) {
    const matches =
      (Boolean(book.id) && log.bookId === book.id) ||
      (book.no > 0 && log.bookNo === book.no);
    if (!matches) continue;
    if (log.id) {
      if (seenIds.has(log.id)) continue;
      seenIds.add(log.id);
    }
    result.push(log);
  }

  return result;
}

export interface BookRevisionInfo {
  autoCount: number;
  penyesuaian: number;
  totalRevisi: number;
  batasGratis: number;
  biayaPerRevisi: number;
  reachesLimit: boolean;
  exceedsLimit: boolean;
  atOrOverLimit: boolean;
  paidRevisionsCount: number;
  computedExtraFee: number;
  hasInvoiceSnapshot: boolean;
  effectivePaidCount: number;
  effectiveExtraFee: number;
  effectiveRatePerUnit: number;
}

export function computeBookRevisionInfo(
  book: BookJob,
  logsForBook: readonly BookLog[],
  settings: RevisionSettings = DEFAULT_REVISION_SETTINGS
): BookRevisionInfo {
  const autoCount = logsForBook.reduce(
    (sum, log) => (isExternalRevisionLog(log) ? sum + 1 : sum),
    0
  );

  const penyesuaian =
    typeof book.revisiPenyesuaian === 'number' && Number.isFinite(book.revisiPenyesuaian)
      ? Math.trunc(book.revisiPenyesuaian)
      : 0;

  const totalRevisi = Math.max(0, autoCount + penyesuaian);

  const paketSetting = settings[book.paket] || DEFAULT_REVISION_SETTINGS[book.paket] || {
    batasGratis: 3,
    biayaPerRevisi: 0,
  };
  const batasGratis = Math.max(0, Math.trunc(paketSetting.batasGratis));
  const biayaPerRevisi = Math.max(0, Math.round(paketSetting.biayaPerRevisi));

  const reachesLimit = totalRevisi === batasGratis;
  const exceedsLimit = totalRevisi > batasGratis;
  const atOrOverLimit = totalRevisi >= batasGratis;

  const paidRevisionsCount = Math.max(0, totalRevisi - batasGratis);
  const computedExtraFee = paidRevisionsCount * biayaPerRevisi;

  const hasExplicitSnapshot =
    (typeof book.biayaRevisiSnapshot === 'number' && Number.isFinite(book.biayaRevisiSnapshot)) ||
    (typeof book.revisiBerbayarSnapshot === 'number' && Number.isFinite(book.revisiBerbayarSnapshot));

  const alreadyBilled =
    hasExplicitSnapshot ||
    Boolean(resolveSavedInvoiceNumber(book)) ||
    (Boolean(book.statusBayar) && book.statusBayar !== 'Belum Ditagih');

  const effectivePaidCount =
    typeof book.revisiBerbayarSnapshot === 'number' && Number.isFinite(book.revisiBerbayarSnapshot)
      ? Math.max(0, Math.trunc(book.revisiBerbayarSnapshot))
      : alreadyBilled
      ? 0
      : paidRevisionsCount;

  const effectiveExtraFee =
    typeof book.biayaRevisiSnapshot === 'number' && Number.isFinite(book.biayaRevisiSnapshot)
      ? Math.max(0, Math.round(book.biayaRevisiSnapshot))
      : alreadyBilled
      ? 0
      : computedExtraFee;

  const effectiveRatePerUnit =
    typeof book.tarifRevisiSnapshot === 'number' && Number.isFinite(book.tarifRevisiSnapshot)
      ? Math.max(0, Math.round(book.tarifRevisiSnapshot))
      : biayaPerRevisi;

  return {
    autoCount,
    penyesuaian,
    totalRevisi,
    batasGratis,
    biayaPerRevisi,
    reachesLimit,
    exceedsLimit,
    atOrOverLimit,
    paidRevisionsCount,
    computedExtraFee,
    hasInvoiceSnapshot: alreadyBilled,
    effectivePaidCount,
    effectiveExtraFee,
    effectiveRatePerUnit,
  };
}

export interface RevisionExceedWarning {
  bookNo: number;
  bookJudul: string;
  paket: PaketType;
  nextTotalRevisi: number;
  batasGratis: number;
  biayaPerRevisi: number;
}

export function getRevisionExceedWarningForCreate(
  book: BookJob,
  existingLogsForBook: readonly BookLog[],
  candidateLog: Pick<BookLog, 'jenis' | 'dari'>,
  settings: RevisionSettings = DEFAULT_REVISION_SETTINGS
): RevisionExceedWarning | null {
  if (!isExternalRevisionLog(candidateLog)) return null;

  const info = computeBookRevisionInfo(book, existingLogsForBook, settings);
  const nextTotalRevisi = Math.max(0, info.autoCount + 1 + info.penyesuaian);

  if (nextTotalRevisi <= info.batasGratis) return null;

  return {
    bookNo: book.no,
    bookJudul: book.judul,
    paket: book.paket,
    nextTotalRevisi,
    batasGratis: info.batasGratis,
    biayaPerRevisi: info.biayaPerRevisi,
  };
}

export function getRevisionExceedWarningForEdit(
  targetBook: BookJob,
  targetLogsForBook: readonly BookLog[],
  existingLog: BookLog,
  nextLog: Pick<BookLog, 'bookId' | 'bookNo' | 'jenis' | 'dari'>,
  settings: RevisionSettings = DEFAULT_REVISION_SETTINGS
): RevisionExceedWarning | null {
  if (!isExternalRevisionLog(nextLog)) return null;

  const sameBook =
    (Boolean(targetBook.id) && existingLog.bookId === targetBook.id) ||
    (targetBook.no > 0 && existingLog.bookNo === targetBook.no);

  // Bila tetap di buku yang sama dan sebelumnya memang sudah dihitung sebagai revisi luar, tidak menambah hitungan
  if (sameBook && isExternalRevisionLog(existingLog)) {
    return null;
  }

  const remainingLogs = targetLogsForBook.filter((l) =>
    existingLog.id ? l.id !== existingLog.id : l !== existingLog
  );
  const info = computeBookRevisionInfo(targetBook, remainingLogs, settings);
  const nextTotalRevisi = Math.max(0, info.autoCount + 1 + info.penyesuaian);

  if (nextTotalRevisi <= info.batasGratis) return null;

  return {
    bookNo: targetBook.no,
    bookJudul: targetBook.judul,
    paket: targetBook.paket,
    nextTotalRevisi,
    batasGratis: info.batasGratis,
    biayaPerRevisi: info.biayaPerRevisi,
  };
}

export interface RevisionLogBreakdownItem {
  log: BookLog;
  counted: boolean;
  reason: string;
}

export interface BookRevisionExplanation {
  info: BookRevisionInfo;
  countedItems: RevisionLogBreakdownItem[];
  excludedItems: RevisionLogBreakdownItem[];
}

function formatExternalSenderLabel(rawDari: string): string {
  const trimmed = rawDari.trim();
  if (!trimmed) return '-';
  const upper = trimmed.toUpperCase();
  if (upper in KODE_DARI_MAP && KODE_DARI_MAP[upper]) {
    return KODE_DARI_MAP[upper];
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'penulis') return 'Penulis';
  if (lower === 'editor') return 'Editor';
  if (lower === 'coped') return 'Coped';
  if (lower === 'penerbit') return 'Penerbit';
  return trimmed;
}

export function getRevisionLogBreakdown(
  log: BookLog
): RevisionLogBreakdownItem {
  if (isExternalRevisionLog(log)) {
    const dariNorm = String(log.dari || '').trim().toLowerCase();
    const isReopenLog =
      typeof log.isi === 'string' &&
      log.isi.trim().toLowerCase().startsWith('dibuka kembali setelah final:') &&
      !EXTERNAL_REVISION_SENDERS.has(dariNorm);

    return {
      log,
      counted: true,
      reason: isReopenLog
        ? 'Revisi (buka kembali pasca-final)'
        : `Revisi dari ${formatExternalSenderLabel(log.dari)}`,
    };
  }

  const jenisNorm = String(log.jenis || '').trim().toLowerCase();
  if (jenisNorm !== 'revisi' && jenisNorm !== 'r') {
    const jenisLabel = normalizeLogJenis(log.jenis);
    return {
      log,
      counted: false,
      reason: jenisLabel,
    };
  }

  const dariTrimmed = String(log.dari || '').trim();
  const dariNorm = dariTrimmed.toLowerCase();
  if (!dariNorm || dariNorm === '-') {
    return {
      log,
      counted: false,
      reason: 'tanpa pengirim (-)',
    };
  }
  if (dariNorm === 'lama') {
    return {
      log,
      counted: false,
      reason: 'catatan lama (Lama)',
    };
  }
  if (dariNorm === 'saya' || dariNorm === 's') {
    return {
      log,
      counted: false,
      reason: 'dari Saya',
    };
  }
  if (dariNorm === 'korektor' || dariNorm === 'k') {
    return {
      log,
      counted: false,
      reason: 'dari Korektor',
    };
  }

  return {
    log,
    counted: false,
    reason: `dari ${dariTrimmed}`,
  };
}

export function explainBookRevisionCalculation(
  book: BookJob,
  logsForBook: readonly BookLog[],
  settings: RevisionSettings = DEFAULT_REVISION_SETTINGS
): BookRevisionExplanation {
  const info = computeBookRevisionInfo(book, logsForBook, settings);
  const sorted = [...logsForBook].sort(sortLogsLatestFirst);

  const countedItems: RevisionLogBreakdownItem[] = [];
  const excludedItems: RevisionLogBreakdownItem[] = [];

  for (const log of sorted) {
    const item = getRevisionLogBreakdown(log);
    if (item.counted) {
      countedItems.push(item);
    } else {
      excludedItems.push(item);
    }
  }

  return {
    info,
    countedItems,
    excludedItems,
  };
}
