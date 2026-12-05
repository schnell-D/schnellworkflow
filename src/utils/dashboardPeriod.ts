import { BookJob, InvoiceRecord } from '../types';
import { getTodayIsoDate } from './bookHelpers';
import {
  CompletionDateResolveOptions,
  resolveBookCompletionDate,
} from './invoiceHistoryHelpers';

export type DashboardPeriodMode = 'month' | 'semester' | 'year' | 'all';

export type DashboardPeriod =
  | { mode: 'month'; year: number; month: number }
  | { mode: 'semester'; year: number; semester: 1 | 2 }
  | { mode: 'year'; year: number }
  | { mode: 'all' };

export const MONTH_NAMES_FULL_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const MONTH_NAMES_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export interface PeriodMonthBounds {
  startMonthKey: string;
  endMonthKey: string;
  totalCalendarMonths: number;
}

export interface DashboardDataBounds {
  minMonthKey: string;
  maxMonthKey: string;
  minYear: number;
  maxYear: number;
  currentMonthKey: string;
  currentYear: number;
  currentMonth: number;
}

export function extractIsoMonthKey(rawDate: string | null | undefined): string | null {
  if (!rawDate || typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  if (!/^\d{4}-\d{2}/.test(trimmed)) return null;
  const month = parseInt(trimmed.substring(5, 7), 10);
  if (!Number.isFinite(month) || month < 1 || month > 12) return null;
  return trimmed.substring(0, 7);
}

export function formatMonthKey(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } | null {
  const valid = extractIsoMonthKey(monthKey);
  if (!valid) return null;
  const year = parseInt(valid.substring(0, 4), 10);
  const month = parseInt(valid.substring(5, 7), 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

export function getCurrentMonthKey(): string {
  return getTodayIsoDate().substring(0, 7);
}

export function getDefaultDashboardPeriod(): DashboardPeriod {
  const parsed = parseMonthKey(getCurrentMonthKey());
  if (!parsed) {
    const now = new Date();
    return { mode: 'month', year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  return { mode: 'month', year: parsed.year, month: parsed.month };
}

/**
 * Mengonversi filter legacy ('all' atau 'YYYY-MM') atau DashboardPeriod menjadi DashboardPeriod yang terstandarisasi.
 */
export function normalizeToDashboardPeriod(
  input: DashboardPeriod | string
): DashboardPeriod {
  if (typeof input === 'string') {
    if (input === 'all') return { mode: 'all' };
    const parsed = parseMonthKey(input);
    if (parsed) {
      return { mode: 'month', year: parsed.year, month: parsed.month };
    }
    return { mode: 'all' };
  }
  return input;
}

export function getPeriodMonthBounds(period: DashboardPeriod): PeriodMonthBounds | null {
  if (period.mode === 'all') return null;
  if (period.mode === 'month') {
    const mk = formatMonthKey(period.year, period.month);
    return { startMonthKey: mk, endMonthKey: mk, totalCalendarMonths: 1 };
  }
  if (period.mode === 'semester') {
    const startMonth = period.semester === 1 ? 1 : 7;
    const endMonth = period.semester === 1 ? 6 : 12;
    return {
      startMonthKey: formatMonthKey(period.year, startMonth),
      endMonthKey: formatMonthKey(period.year, endMonth),
      totalCalendarMonths: 6,
    };
  }
  return {
    startMonthKey: formatMonthKey(period.year, 1),
    endMonthKey: formatMonthKey(period.year, 12),
    totalCalendarMonths: 12,
  };
}

/**
 * Fungsi bersama penentu apakah suatu kunci bulan ('YYYY-MM') masuk ke dalam periode terpilih.
 */
export function doesMonthKeyMatchPeriod(
  monthKey: string | null | undefined,
  periodInput: DashboardPeriod | string
): boolean {
  const period = normalizeToDashboardPeriod(periodInput);
  if (period.mode === 'all') return true;
  if (!monthKey) return false;
  const bounds = getPeriodMonthBounds(period);
  if (!bounds) return true;
  return monthKey >= bounds.startMonthKey && monthKey <= bounds.endMonthKey;
}

/**
 * Fungsi bersama penentu apakah tanggal ISO ('YYYY-MM-DD') masuk ke dalam periode terpilih.
 */
export function doesIsoDateMatchDashboardPeriod(
  rawDate: string | null | undefined,
  periodInput: DashboardPeriod | string
): boolean {
  const period = normalizeToDashboardPeriod(periodInput);
  if (period.mode === 'all') return true;
  const monthKey = extractIsoMonthKey(rawDate);
  return doesMonthKeyMatchPeriod(monthKey, period);
}

export function monthDiffInclusive(startMonthKey: string, endMonthKey: string): number {
  const start = parseMonthKey(startMonthKey);
  const end = parseMonthKey(endMonthKey);
  if (!start || !end) return 0;
  const diff = (end.year - start.year) * 12 + (end.month - start.month) + 1;
  return Math.max(0, diff);
}

export function enumerateMonthKeys(startMonthKey: string, endMonthKey: string): string[] {
  const start = parseMonthKey(startMonthKey);
  const end = parseMonthKey(endMonthKey);
  if (!start || !end) return [];
  const result: string[] = [];
  let y = start.year;
  let m = start.month;
  while (y < end.year || (y === end.year && m <= end.month)) {
    result.push(formatMonthKey(y, m));
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return result;
}

export function getDashboardDataBounds(
  books: readonly BookJob[],
  options?: {
    invoices?: readonly InvoiceRecord[];
    completionOptions?: CompletionDateResolveOptions;
    currentMonthKey?: string;
  }
): DashboardDataBounds {
  const currentMonthKey = options?.currentMonthKey || getCurrentMonthKey();
  const parsedCurrent = parseMonthKey(currentMonthKey) || {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  };

  let earliestMonthKey = '';
  const considerDate = (rawDate: string | null | undefined) => {
    const mk = extractIsoMonthKey(rawDate);
    if (!mk) return;
    if (!earliestMonthKey || mk < earliestMonthKey) {
      earliestMonthKey = mk;
    }
  };

  books.forEach((b) => {
    considerDate(b.tglTerima);
    considerDate(resolveBookCompletionDate(b, options?.completionOptions));
    considerDate(b.tglSelesaiLayout);
    considerDate(b.tglInvoice);
    considerDate(b.tglDibayar);
  });

  options?.invoices?.forEach((inv) => {
    considerDate(inv.tglInvoice);
    considerDate(inv.tglKirim);
  });

  const minMonthKey =
    earliestMonthKey && earliestMonthKey <= currentMonthKey
      ? earliestMonthKey
      : currentMonthKey;
  const parsedMin = parseMonthKey(minMonthKey) || parsedCurrent;

  return {
    minMonthKey,
    maxMonthKey: currentMonthKey,
    minYear: parsedMin.year,
    maxYear: parsedCurrent.year,
    currentMonthKey,
    currentYear: parsedCurrent.year,
    currentMonth: parsedCurrent.month,
  };
}

export function formatDashboardPeriodLabel(period: DashboardPeriod): string {
  if (period.mode === 'all') return 'Semua Periode';
  if (period.mode === 'month') {
    return `${MONTH_NAMES_FULL_ID[period.month - 1]} ${period.year}`;
  }
  if (period.mode === 'semester') {
    const rangeLabel = period.semester === 1 ? 'Jan-Jun' : 'Jul-Des';
    return `Semester ${period.semester} · ${period.year} (${rangeLabel})`;
  }
  return `Tahun ${period.year}`;
}

export function formatDashboardPeriodShortTitle(period: DashboardPeriod): string {
  if (period.mode === 'all') return 'Semua Periode';
  if (period.mode === 'month') {
    return `${MONTH_NAMES_FULL_ID[period.month - 1]} ${period.year}`;
  }
  if (period.mode === 'semester') {
    return `Semester ${period.semester} · ${period.year}`;
  }
  return `Tahun ${period.year}`;
}

export function getPreviousDashboardPeriod(
  period: DashboardPeriod
): DashboardPeriod | null {
  if (period.mode === 'all') return null;
  if (period.mode === 'month') {
    if (period.month === 1) {
      return { mode: 'month', year: period.year - 1, month: 12 };
    }
    return { mode: 'month', year: period.year, month: period.month - 1 };
  }
  if (period.mode === 'semester') {
    if (period.semester === 1) {
      return { mode: 'semester', year: period.year - 1, semester: 2 };
    }
    return { mode: 'semester', year: period.year, semester: 1 };
  }
  return { mode: 'year', year: period.year - 1 };
}

export function getNextDashboardPeriod(
  period: DashboardPeriod
): DashboardPeriod | null {
  if (period.mode === 'all') return null;
  if (period.mode === 'month') {
    if (period.month === 12) {
      return { mode: 'month', year: period.year + 1, month: 1 };
    }
    return { mode: 'month', year: period.year, month: period.month + 1 };
  }
  if (period.mode === 'semester') {
    if (period.semester === 2) {
      return { mode: 'semester', year: period.year + 1, semester: 1 };
    }
    return { mode: 'semester', year: period.year, semester: 2 };
  }
  return { mode: 'year', year: period.year + 1 };
}

export function canStepDashboardPeriodPrev(
  period: DashboardPeriod,
  bounds: DashboardDataBounds
): boolean {
  const prev = getPreviousDashboardPeriod(period);
  if (!prev) return false;
  const prevBounds = getPeriodMonthBounds(prev);
  if (!prevBounds) return false;
  return prevBounds.endMonthKey >= bounds.minMonthKey;
}

export function canStepDashboardPeriodNext(
  period: DashboardPeriod,
  bounds: DashboardDataBounds
): boolean {
  const next = getNextDashboardPeriod(period);
  if (!next) return false;
  const nextBounds = getPeriodMonthBounds(next);
  if (!nextBounds) return false;
  return nextBounds.startMonthKey <= bounds.maxMonthKey;
}

export function clampDashboardPeriod(
  period: DashboardPeriod,
  bounds: DashboardDataBounds
): DashboardPeriod {
  if (period.mode === 'all') return period;

  if (period.mode === 'month') {
    const mk = formatMonthKey(period.year, period.month);
    const clampedMk =
      mk < bounds.minMonthKey
        ? bounds.minMonthKey
        : mk > bounds.maxMonthKey
        ? bounds.maxMonthKey
        : mk;
    const parsed = parseMonthKey(clampedMk);
    return parsed
      ? { mode: 'month', year: parsed.year, month: parsed.month }
      : { mode: 'month', year: bounds.currentYear, month: bounds.currentMonth };
  }

  if (period.mode === 'semester') {
    const pBounds = getPeriodMonthBounds(period)!;
    if (pBounds.endMonthKey < bounds.minMonthKey) {
      const minParsed = parseMonthKey(bounds.minMonthKey)!;
      return {
        mode: 'semester',
        year: minParsed.year,
        semester: minParsed.month <= 6 ? 1 : 2,
      };
    }
    if (pBounds.startMonthKey > bounds.maxMonthKey) {
      const maxParsed = parseMonthKey(bounds.maxMonthKey)!;
      return {
        mode: 'semester',
        year: maxParsed.year,
        semester: maxParsed.month <= 6 ? 1 : 2,
      };
    }
    return period;
  }

  // year
  const clampedYear = Math.min(bounds.maxYear, Math.max(bounds.minYear, period.year));
  return { mode: 'year', year: clampedYear };
}

export function switchDashboardPeriodMode(
  currentPeriod: DashboardPeriod,
  nextMode: DashboardPeriodMode,
  bounds: DashboardDataBounds
): DashboardPeriod {
  if (nextMode === 'all') return { mode: 'all' };
  if (currentPeriod.mode === nextMode) {
    return clampDashboardPeriod(currentPeriod, bounds);
  }

  if (currentPeriod.mode === 'all') {
    if (nextMode === 'month') {
      return { mode: 'month', year: bounds.currentYear, month: bounds.currentMonth };
    }
    if (nextMode === 'semester') {
      return {
        mode: 'semester',
        year: bounds.currentYear,
        semester: bounds.currentMonth <= 6 ? 1 : 2,
      };
    }
    return { mode: 'year', year: bounds.currentYear };
  }

  if (nextMode === 'month') {
    let targetMk: string;
    if (currentPeriod.mode === 'semester') {
      targetMk = formatMonthKey(
        currentPeriod.year,
        currentPeriod.semester === 1 ? 6 : 12
      );
    } else {
      targetMk = formatMonthKey(currentPeriod.year, 12);
    }
    const clampedMk =
      targetMk > bounds.maxMonthKey
        ? bounds.maxMonthKey
        : targetMk < bounds.minMonthKey
        ? bounds.minMonthKey
        : targetMk;
    const parsed = parseMonthKey(clampedMk)!;
    return { mode: 'month', year: parsed.year, month: parsed.month };
  }

  if (nextMode === 'semester') {
    if (currentPeriod.mode === 'month') {
      return clampDashboardPeriod(
        {
          mode: 'semester',
          year: currentPeriod.year,
          semester: currentPeriod.month <= 6 ? 1 : 2,
        },
        bounds
      );
    }
    // from year
    const candidateS2: DashboardPeriod = {
      mode: 'semester',
      year: currentPeriod.year,
      semester: 2,
    };
    const s2Bounds = getPeriodMonthBounds(candidateS2)!;
    if (s2Bounds.startMonthKey <= bounds.maxMonthKey) {
      return clampDashboardPeriod(candidateS2, bounds);
    }
    return clampDashboardPeriod(
      { mode: 'semester', year: currentPeriod.year, semester: 1 },
      bounds
    );
  }

  // nextMode === 'year'
  return clampDashboardPeriod({ mode: 'year', year: currentPeriod.year }, bounds);
}

/**
 * Menghitung jumlah bulan efektif dalam periode untuk rumus Target.
 * Periode berjalan dihitung sampai bulan berjalan.
 * Untuk 'all' mengembalikan null (Target tidak berlaku).
 */
export function getEffectiveTargetMonthsCount(
  period: DashboardPeriod,
  currentMonthKey: string = getCurrentMonthKey()
): number | null {
  if (period.mode === 'all') return null;
  const bounds = getPeriodMonthBounds(period);
  if (!bounds) return null;
  const effectiveEnd =
    bounds.endMonthKey > currentMonthKey ? currentMonthKey : bounds.endMonthKey;
  if (effectiveEnd < bounds.startMonthKey) return 0;
  return monthDiffInclusive(bounds.startMonthKey, effectiveEnd);
}
