import {
  BellAllowedDari,
  BellNotificationSettings,
  BookJob,
  BookLog,
  LogJenisType,
} from '../types';
import { normalizeLogJenis, normalizeLogStatus } from '../config/logConstants';

export const BELL_JENIS_OPTIONS: readonly LogJenisType[] = [
  'Revisi',
  'Pertanyaan',
  'Tambahan naskah',
  'Masalah',
  'Info',
];

export const BELL_DARI_OPTIONS: readonly BellAllowedDari[] = [
  'Penulis',
  'Editor',
  'Coped',
  'Penerbit',
  'Korektor',
];

export const DEFAULT_BELL_NOTIFICATION_SETTINGS: BellNotificationSettings = {
  jenis: {
    Revisi: true,
    Pertanyaan: true,
    'Tambahan naskah': true,
    Masalah: true,
    Info: false,
  },
  dari: {
    Penulis: true,
    Editor: true,
    Coped: true,
    Penerbit: true,
    Korektor: false,
  },
};

export function cloneDefaultBellNotificationSettings(): BellNotificationSettings {
  return {
    jenis: { ...DEFAULT_BELL_NOTIFICATION_SETTINGS.jenis },
    dari: { ...DEFAULT_BELL_NOTIFICATION_SETTINGS.dari },
  };
}

export function normalizeBellNotificationSettings(
  raw?: Partial<BellNotificationSettings> | null
): BellNotificationSettings {
  const base = cloneDefaultBellNotificationSettings();
  if (!raw || typeof raw !== 'object') return base;

  const rawJenis =
    raw.jenis && typeof raw.jenis === 'object'
      ? (raw.jenis as Partial<Record<LogJenisType, unknown>>)
      : {};
  const rawDari =
    raw.dari && typeof raw.dari === 'object'
      ? (raw.dari as Partial<Record<BellAllowedDari, unknown>>)
      : {};

  BELL_JENIS_OPTIONS.forEach((jenis) => {
    if (typeof rawJenis[jenis] === 'boolean') {
      base.jenis[jenis] = rawJenis[jenis] as boolean;
    }
  });

  BELL_DARI_OPTIONS.forEach((dari) => {
    if (typeof rawDari[dari] === 'boolean') {
      base.dari[dari] = rawDari[dari] as boolean;
    }
  });

  return base;
}

export function areBellNotificationSettingsEqual(
  a: BellNotificationSettings,
  b: BellNotificationSettings
): boolean {
  const na = normalizeBellNotificationSettings(a);
  const nb = normalizeBellNotificationSettings(b);
  return (
    BELL_JENIS_OPTIONS.every((j) => na.jenis[j] === nb.jenis[j]) &&
    BELL_DARI_OPTIONS.every((d) => na.dari[d] === nb.dari[d])
  );
}

/**
 * Memetakan nilai field `BookLog.dari` ke pengirim kanonik.
 * - Penulis (P), Editor (E), Coped (C), Penerbit (N), Korektor (K)
 * - Saya (S), kosong (''), '-', atau 'Lama' dipetakan secara eksplisit agar ditolak dari lonceng.
 */
export function canonicalizeLogDariForBell(
  rawDari: string | null | undefined
): BellAllowedDari | 'Saya' | '' {
  const trimmed = String(rawDari || '').trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'lama') {
    return '';
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'p' || lower === 'penulis') return 'Penulis';
  if (lower === 'e' || lower === 'editor') return 'Editor';
  if (lower === 'c' || lower === 'coped') return 'Coped';
  if (lower === 'n' || lower === 'penerbit') return 'Penerbit';
  if (lower === 'k' || lower === 'korektor') return 'Korektor';
  if (lower === 's' || lower === 'saya') return 'Saya';
  return '';
}

export type BellLogExclusionReason =
  | 'included'
  | 'not_baru'
  | 'empty_or_old_dari'
  | 'saya'
  | 'disabled_dari'
  | 'disabled_jenis';

export function evaluateLogForBell(
  log: BookLog,
  settings: BellNotificationSettings = DEFAULT_BELL_NOTIFICATION_SETTINGS
): { included: boolean; reason: BellLogExclusionReason; canonicalDari: string; jenis: LogJenisType } {
  const normalizedSettings = normalizeBellNotificationSettings(settings);
  const status = normalizeLogStatus(log.status);
  const jenis = normalizeLogJenis(log.jenis);
  const canonicalDari = canonicalizeLogDariForBell(log.dari);

  if (status !== 'Baru') {
    return { included: false, reason: 'not_baru', canonicalDari, jenis };
  }

  if (canonicalDari === 'Saya') {
    return { included: false, reason: 'saya', canonicalDari, jenis };
  }

  if (!canonicalDari) {
    return { included: false, reason: 'empty_or_old_dari', canonicalDari, jenis };
  }

  if (!normalizedSettings.dari[canonicalDari]) {
    return { included: false, reason: 'disabled_dari', canonicalDari, jenis };
  }

  if (!normalizedSettings.jenis[jenis]) {
    return { included: false, reason: 'disabled_jenis', canonicalDari, jenis };
  }

  return { included: true, reason: 'included', canonicalDari, jenis };
}

export function shouldLogEnterBell(
  log: BookLog,
  settings: BellNotificationSettings = DEFAULT_BELL_NOTIFICATION_SETTINGS
): boolean {
  return evaluateLogForBell(log, settings).included;
}

export interface BellBookLogItem {
  log: BookLog;
  canonicalDari: BellAllowedDari;
  jenis: LogJenisType;
}

export interface BellBookLogGroup {
  groupKey: string;
  book?: BookJob;
  bookNo: number;
  headline: string;
  items: BellBookLogItem[];
  urgencyScore: number;
  latestDate: string;
}

export interface BellFilterSummary {
  totalBaruLogs: number;
  includedCount: number;
  filteredOutCount: number;
  byReason: {
    disabledJenis: number;
    saya: number;
    emptyOrOldDari: number;
    disabledDari: number;
  };
}

export interface BellLogsComputationResult {
  groups: BellBookLogGroup[];
  totalBellLogsCount: number;
  bellLogIds: string[];
  summary: BellFilterSummary;
}

function getJenisUrgencyRank(jenis: LogJenisType): number {
  switch (jenis) {
    case 'Masalah':
      return 5;
    case 'Revisi':
      return 4;
    case 'Pertanyaan':
      return 3;
    case 'Tambahan naskah':
      return 2;
    case 'Info':
    default:
      return 1;
  }
}

export function formatBellGroupHeadline(
  book: BookJob | undefined,
  bookNo: number,
  items: BellBookLogItem[]
): string {
  const bookLabel = book ? `#${book.no} ${book.judul}` : `#${bookNo}`;
  const uniqueJenis = Array.from(new Set(items.map((item) => item.jenis)));
  const jenisLabel =
    uniqueJenis.length === 1 ? uniqueJenis[0].toLowerCase() : 'catatan';
  const uniqueDari = Array.from(new Set(items.map((item) => item.canonicalDari)));
  const dariLabel = uniqueDari.join(', ');
  return `${bookLabel}: ${items.length} ${jenisLabel} baru dari ${dariLabel}`;
}

export function computeBellLogNotifications(
  logs: BookLog[],
  books: BookJob[],
  settings: BellNotificationSettings = DEFAULT_BELL_NOTIFICATION_SETTINGS
): BellLogsComputationResult {
  const normalizedSettings = normalizeBellNotificationSettings(settings);
  const bookById = new Map<string, BookJob>();
  const bookByNo = new Map<number, BookJob>();

  books.forEach((b) => {
    if (b.id) bookById.set(b.id, b);
    if (Number.isFinite(b.no)) bookByNo.set(b.no, b);
  });

  const summary: BellFilterSummary = {
    totalBaruLogs: 0,
    includedCount: 0,
    filteredOutCount: 0,
    byReason: {
      disabledJenis: 0,
      saya: 0,
      emptyOrOldDari: 0,
      disabledDari: 0,
    },
  };

  const groupedMap = new Map<
    string,
    {
      book?: BookJob;
      bookNo: number;
      items: BellBookLogItem[];
    }
  >();

  const bellLogIds: string[] = [];

  logs.forEach((log) => {
    const res = evaluateLogForBell(log, normalizedSettings);
    if (res.reason === 'not_baru') return;

    summary.totalBaruLogs++;

    if (!res.included) {
      summary.filteredOutCount++;
      if (res.reason === 'disabled_jenis') summary.byReason.disabledJenis++;
      else if (res.reason === 'saya') summary.byReason.saya++;
      else if (res.reason === 'empty_or_old_dari') summary.byReason.emptyOrOldDari++;
      else if (res.reason === 'disabled_dari') summary.byReason.disabledDari++;
      return;
    }

    summary.includedCount++;
    if (log.id) {
      bellLogIds.push(log.id);
    }

    const matchedBook =
      (log.bookId ? bookById.get(log.bookId) : undefined) ||
      (Number.isFinite(log.bookNo) ? bookByNo.get(log.bookNo) : undefined);
    const resolvedBookNo = matchedBook?.no ?? Number(log.bookNo || 0);
    const groupKey =
      matchedBook?.id ||
      (log.bookId ? `id:${log.bookId}` : `no:${resolvedBookNo}`);

    const existing = groupedMap.get(groupKey) || {
      book: matchedBook,
      bookNo: resolvedBookNo,
      items: [],
    };
    existing.items.push({
      log,
      canonicalDari: res.canonicalDari as BellAllowedDari,
      jenis: res.jenis,
    });
    groupedMap.set(groupKey, existing);
  });

  const groups: BellBookLogGroup[] = Array.from(groupedMap.entries()).map(
    ([groupKey, entry]) => {
      const sortedItems = [...entry.items].sort((a, b) => {
        const rankDiff = getJenisUrgencyRank(b.jenis) - getJenisUrgencyRank(a.jenis);
        if (rankDiff !== 0) return rankDiff;
        const dateDiff = (b.log.tanggal || '').localeCompare(a.log.tanggal || '');
        if (dateDiff !== 0) return dateDiff;
        return String(b.log.id || '').localeCompare(String(a.log.id || ''));
      });

      const urgencyScore = sortedItems.reduce(
        (maxScore, item) => Math.max(maxScore, getJenisUrgencyRank(item.jenis)),
        0
      );
      const latestDate = sortedItems.reduce(
        (latest, item) =>
          (item.log.tanggal || '') > latest ? item.log.tanggal || '' : latest,
        ''
      );

      return {
        groupKey,
        book: entry.book,
        bookNo: entry.bookNo,
        headline: formatBellGroupHeadline(entry.book, entry.bookNo, sortedItems),
        items: sortedItems,
        urgencyScore,
        latestDate,
      };
    }
  );

  groups.sort((a, b) => {
    if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
    const dateDiff = b.latestDate.localeCompare(a.latestDate);
    if (dateDiff !== 0) return dateDiff;
    return a.bookNo - b.bookNo;
  });

  return {
    groups,
    totalBellLogsCount: summary.includedCount,
    bellLogIds,
    summary,
  };
}
