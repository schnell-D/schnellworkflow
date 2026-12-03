import { ActivityEntry, BookJob, BookLog } from '../types';
import {
  DEFAULT_STATUS_SELESAI,
  StatusGroupKey,
  resolveStatusGroup,
} from '../config/masterData';
import { diffIsoDays, getTodayIsoDate, normalizeIsoDate } from './bookHelpers';
import { formatDateIndo } from './formatters';
import { isBookCompletedStatus } from './invoiceHistoryHelpers';
import { buildLogsByBookKeyMap, getBookRevisionMapKey } from './revisionHelpers';

export const DEFAULT_BATAS_HARI_STUCK = 7;

export function normalizeBatasHariStuck(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return DEFAULT_BATAS_HARI_STUCK;
  return Math.min(365, Math.max(1, Math.round(num)));
}

export function formatBookPositionLabel(statusProgres: string | null | undefined): string {
  const trimmed = String(statusProgres || '').trim();
  if (!trimmed) return 'di Proses';
  if (/^di\s+/i.test(trimmed)) {
    return `di ${trimmed.replace(/^di\s+/i, '')}`;
  }
  return trimmed;
}

export interface LastActivityInfo {
  label: string;
  dateIso: string;
  timeMs: number;
  summaryText: string;
}

export interface BookStuckEvaluation {
  isStuck: boolean;
  isFinished: boolean;
  inactiveDays: number;
  thresholdDays: number;
  positionLabel: string;
  chipText: string;
  lastActivity: LastActivityInfo | null;
}

export interface StuckEvaluationOptions {
  logs?: readonly BookLog[];
  logsForBook?: readonly BookLog[];
  activity?: readonly ActivityEntry[];
  activityForBook?: readonly ActivityEntry[];
  statusSelesai?: string;
  statusGroupOverrides?: Record<string, StatusGroupKey>;
  batasHariStuck?: number;
  todayIso?: string;
}

interface ActivityCandidate {
  dateIso: string;
  timeMs: number;
  sourcePriority: number;
  label: string;
}

function parseTimestampMs(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }

  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }

  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = Number((obj as { toMillis: () => number }).toMillis());
        return Number.isFinite(ms) ? ms : null;
      } catch {
        return null;
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const dt = (obj as { toDate: () => Date }).toDate();
        const ms = dt instanceof Date ? dt.getTime() : NaN;
        return Number.isFinite(ms) ? ms : null;
      } catch {
        return null;
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const ns = typeof obj.nanoseconds === 'number' && Number.isFinite(obj.nanoseconds)
        ? obj.nanoseconds
        : 0;
      return obj.seconds * 1000 + Math.floor(ns / 1e6);
    }
    return null;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Jangan perlakukan tanggal saja ("YYYY-MM-DD") sebagai timestamp UTC jam 00:00
    // karena dapat bergeser zona waktu dan mendistorsi urutan di hari yang sama.
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(trimmed)) {
      return null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function toLocalIsoDateFromMs(ms: number): string | null {
  const dt = new Date(ms);
  if (Number.isNaN(dt.getTime())) return null;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isFollowUpLog(log: Pick<BookLog, 'jenis' | 'dari' | 'isi'>): boolean {
  const jenisNorm = String(log.jenis || '').trim().toLowerCase();
  const dariNorm = String(log.dari || '').trim().toLowerCase();
  const isiTrimmed = String(log.isi || '').trim().toLowerCase();
  return (
    jenisNorm === 'info' &&
    dariNorm === 'saya' &&
    (isiTrimmed === 'sudah ditindaklanjuti' || isiTrimmed.startsWith('sudah ditindaklanjuti:'))
  );
}

function isReopenLog(log: Pick<BookLog, 'isi'>): boolean {
  return String(log.isi || '').trim().toLowerCase().startsWith('dibuka kembali setelah final:');
}

function matchesBook(
  book: Pick<BookJob, 'id' | 'no'>,
  refBookId?: string,
  refBookNo?: number
): boolean {
  if (book.id && refBookId && refBookId === book.id) return true;
  if (book.no > 0 && typeof refBookNo === 'number' && refBookNo === book.no) return true;
  return false;
}

function mapActivityLabel(entry: ActivityEntry): string | null {
  const combinedText = `${entry.title || ''} ${entry.detail || ''}`.toLowerCase();
  switch (entry.type) {
    case 'book_followup':
      return 'Tindak lanjut';
    case 'book_status':
      return combinedText.includes('dibuka kembali') ? 'Buka kembali' : 'Perubahan status';
    case 'log_created':
      return combinedText.includes('sudah ditindaklanjuti') || combinedText.includes('tindak lanjut')
        ? 'Tindak lanjut'
        : 'Catatan baru';
    case 'log_done':
      return 'Catatan selesai';
    case 'log_status':
      return 'Catatan diedit';
    case 'book_created':
      return 'Buku masuk';
    default:
      return null;
  }
}

export function buildActivityByBookKeyMap(
  books: readonly BookJob[],
  activity: readonly ActivityEntry[]
): Map<string, ActivityEntry[]> {
  const map = new Map<string, ActivityEntry[]>();
  const bookById = new Map<string, BookJob>();
  const bookByNo = new Map<number, BookJob>();

  for (const book of books) {
    const key = getBookRevisionMapKey(book);
    map.set(key, []);
    if (book.id) bookById.set(book.id, book);
    if (book.no > 0) bookByNo.set(book.no, book);
  }

  for (const entry of activity) {
    const matched =
      (entry.bookId ? bookById.get(entry.bookId) : undefined) ||
      (typeof entry.bookNo === 'number' && entry.bookNo > 0
        ? bookByNo.get(entry.bookNo)
        : undefined);
    if (!matched) continue;
    const key = getBookRevisionMapKey(matched);
    const list = map.get(key);
    if (list) list.push(entry);
  }

  return map;
}

/**
 * Mengambil aktivitas terbaru sebuah buku dari seluruh sumber yang me-reset hitungan Stuck:
 * - Perubahan tanggal "Update" (`book.updateTerakhir`), perubahan status & posisi
 * - Riwayat Buka Kembali (`book.riwayatFinal`)
 * - Catatan baru atau catatan yang diedit (`BookLog`)
 * - Log aktivitas (`ActivityEntry`)
 * - Tindak lanjut manual ("Sudah ditindaklanjuti")
 * - Fallback baseline tanggal naskah masuk (`book.tglTerima`)
 */
export function resolveBookLastActivity(
  book: BookJob,
  options?: Pick<
    StuckEvaluationOptions,
    'logs' | 'logsForBook' | 'activity' | 'activityForBook'
  >
): LastActivityInfo | null {
  const candidates: ActivityCandidate[] = [];

  const pushCandidate = (
    rawDate: string | null | undefined,
    timeMs: number,
    sourcePriority: number,
    label: string
  ) => {
    const dateIso = normalizeIsoDate(rawDate).value;
    if (!dateIso) return;
    candidates.push({ dateIso, timeMs, sourcePriority, label });
  };

  // 1. riwayatFinal (Buka Kembali / Selesai)
  const reopenDates = new Set<string>();
  if (Array.isArray(book.riwayatFinal)) {
    for (const entry of book.riwayatFinal) {
      const reopenIso = normalizeIsoDate(entry.tglDibukaKembali).value;
      if (reopenIso) {
        reopenDates.add(reopenIso);
        pushCandidate(reopenIso, 0, 5, 'Buka kembali');
      }
      const finishIso = normalizeIsoDate(entry.tglSelesai).value;
      if (finishIso) {
        pushCandidate(finishIso, 0, 2, 'Status selesai');
      }
    }
  }

  // 2. Field updateTerakhir (perubahan status/posisi/tanggal Update manual)
  const updateIso = normalizeIsoDate(book.updateTerakhir).value;
  if (updateIso) {
    pushCandidate(
      updateIso,
      0,
      1,
      reopenDates.has(updateIso) ? 'Buka kembali' : 'Perubahan status / Update'
    );
  }

  // 3. Baseline tanggal masuk
  if (book.tglTerima) {
    pushCandidate(book.tglTerima, 0, 0, 'Buku masuk');
  }

  // 4. Catatan (BookLog): catatan baru, catatan diedit, tindak lanjut, buka kembali
  const bookLogs =
    options?.logsForBook ??
    (options?.logs
      ? options.logs.filter((l) => matchesBook(book, l.bookId, l.bookNo))
      : []);

  for (const log of bookLogs) {
    const isImportedOrMigrated =
      log.source === 'import' || Boolean(log.id && log.id.startsWith('mig_'));
    const createdMs = parseTimestampMs(log.createdAt);
    const updatedMs = parseTimestampMs(log.updatedAt);

    const followUp = isFollowUpLog(log);
    const reopen = isReopenLog(log);

    const wasEditedAfterCreate =
      updatedMs !== null &&
      (createdMs !== null ? updatedMs - createdMs > 60_000 : !isImportedOrMigrated);

    if (wasEditedAfterCreate && updatedMs !== null) {
      const editIso = toLocalIsoDateFromMs(updatedMs) || normalizeIsoDate(log.tanggal).value;
      if (editIso) {
        pushCandidate(
          editIso,
          updatedMs,
          followUp ? 7 : 4,
          followUp ? 'Tindak lanjut' : 'Catatan diedit'
        );
      }
      continue;
    }

    if (!isImportedOrMigrated && createdMs !== null) {
      const createIso = toLocalIsoDateFromMs(createdMs) || normalizeIsoDate(log.tanggal).value;
      if (createIso) {
        pushCandidate(
          createIso,
          createdMs,
          followUp ? 7 : reopen ? 5 : 3,
          followUp ? 'Tindak lanjut' : reopen ? 'Buka kembali' : 'Catatan baru'
        );
      }
      continue;
    }

    const logDateIso = normalizeIsoDate(log.tanggal).value;
    if (logDateIso) {
      pushCandidate(
        logDateIso,
        0,
        followUp ? 7 : reopen ? 5 : 3,
        followUp ? 'Tindak lanjut' : reopen ? 'Buka kembali' : 'Catatan baru'
      );
    }
  }

  // 5. ActivityEntry (status/log/reopen/follow-up dengan stempel waktu presisi)
  const bookActivities =
    options?.activityForBook ??
    (options?.activity
      ? options.activity.filter((a) => matchesBook(book, a.bookId, a.bookNo))
      : []);

  for (const act of bookActivities) {
    const label = mapActivityLabel(act);
    if (!label) continue;
    const actMs = parseTimestampMs(act.createdAt);
    if (actMs !== null) {
      const actIso = toLocalIsoDateFromMs(actMs);
      if (actIso) {
        pushCandidate(
          actIso,
          actMs,
          label === 'Tindak lanjut' ? 8 : 6,
          label
        );
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.dateIso !== b.dateIso) {
      return b.dateIso.localeCompare(a.dateIso);
    }
    if (a.timeMs !== b.timeMs) {
      return b.timeMs - a.timeMs;
    }
    return b.sourcePriority - a.sourcePriority;
  });

  const latest = candidates[0];
  return {
    label: latest.label,
    dateIso: latest.dateIso,
    timeMs: latest.timeMs,
    summaryText: `Aktivitas terakhir: ${latest.label}, ${formatDateIndo(latest.dateIso)}`,
  };
}

/**
 * Fungsi tunggal penentu status Stuck sebuah buku:
 * - Status belum Finish (Selesai / Finish / kelompok finish)
 * - Tidak ada aktivitas selama lebih dari N hari (`inactiveDays > batasHariStuck`, bawaan 7)
 */
export function evaluateBookStuck(
  book: BookJob,
  options?: StuckEvaluationOptions
): BookStuckEvaluation {
  const thresholdDays = normalizeBatasHariStuck(options?.batasHariStuck);
  const positionLabel = formatBookPositionLabel(book.statusProgres);
  const isFinished =
    isBookCompletedStatus(book.statusProgres, options?.statusSelesai) ||
    resolveStatusGroup(book.statusProgres, options?.statusGroupOverrides) === 'finish';

  const lastActivity = resolveBookLastActivity(book, options);

  if (isFinished) {
    return {
      isStuck: false,
      isFinished: true,
      inactiveDays: 0,
      thresholdDays,
      positionLabel,
      chipText: '',
      lastActivity,
    };
  }

  const today = normalizeIsoDate(options?.todayIso).value || getTodayIsoDate();
  const inactiveDays = lastActivity
    ? Math.max(0, diffIsoDays(lastActivity.dateIso, today))
    : 0;
  const isStuck = lastActivity !== null && inactiveDays > thresholdDays;

  return {
    isStuck,
    isFinished: false,
    inactiveDays,
    thresholdDays,
    positionLabel,
    chipText: isStuck ? `Stuck ${inactiveDays} hr · ${positionLabel}` : '',
    lastActivity,
  };
}

export function buildStuckEvaluationMap(
  books: readonly BookJob[],
  options?: Omit<StuckEvaluationOptions, 'logsForBook' | 'activityForBook'>
): Map<string, BookStuckEvaluation> {
  const logsByKey = buildLogsByBookKeyMap(books, options?.logs || []);
  const activityByKey = buildActivityByBookKeyMap(books, options?.activity || []);
  const result = new Map<string, BookStuckEvaluation>();

  for (const book of books) {
    const key = getBookRevisionMapKey(book);
    result.set(
      key,
      evaluateBookStuck(book, {
        ...options,
        logsForBook: logsByKey.get(key) || [],
        activityForBook: activityByKey.get(key) || [],
      })
    );
  }

  return result;
}

export function countStuckBooks(
  books: readonly BookJob[],
  options?: Omit<StuckEvaluationOptions, 'logsForBook' | 'activityForBook'>
): number {
  const map = buildStuckEvaluationMap(books, options);
  let count = 0;
  map.forEach((ev) => {
    if (ev.isStuck) count++;
  });
  return count;
}
