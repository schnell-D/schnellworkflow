import { BookJob, InvoiceRecord } from '../types';
import { getTodayIsoDate, normalizeIsoDate } from './bookHelpers';
import {
  CompletionDateResolveOptions,
  resolveBookCompletionDate,
} from './invoiceHistoryHelpers';

export type DashboardPeriodMode =
  | 'week'
  | 'month'
  | 'quarter'
  | 'semester'
  | 'year'
  | 'all';

export type DashboardPeriod =
  | { mode: 'week'; startDate: string; endDate: string }
  | { mode: 'month'; year: number; month: number }
  | { mode: 'quarter'; year: number; quarter: 1 | 2 | 3 | 4 }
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

export const WEEKDAY_NAMES_SHORT_ID = [
  'Sen',
  'Sel',
  'Rab',
  'Kam',
  'Jum',
  'Sab',
  'Min',
] as const;

export const WEEKDAY_NAMES_FULL_ID = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
  'Minggu',
] as const;

export interface PeriodMonthBounds {
  startMonthKey: string;
  endMonthKey: string;
  totalCalendarMonths: number;
}

export interface DashboardDataBounds {
  minIsoDate: string;
  maxIsoDate: string;
  minWeekStart: string;
  currentWeekStart: string;
  minMonthKey: string;
  maxMonthKey: string;
  minYear: number;
  maxYear: number;
  currentIsoDate: string;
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

export function extractIsoDateKey(rawDate: string | null | undefined): string | null {
  if (!rawDate || typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const candidate = trimmed.substring(0, 10);
    return normalizeIsoDate(candidate).value;
  }
  return normalizeIsoDate(trimmed).value;
}

export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Mengembalikan hari Senin ('YYYY-MM-DD') dari minggu ISO (Senin–Minggu) yang memuat `isoDate`.
 */
export function getWeekMondayIso(isoDate: string): string {
  const valid = extractIsoDateKey(isoDate) || getTodayIsoDate();
  const parts = valid.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const dow = dt.getUTCDay(); // 0=Min, 1=Sen, ... 6=Sab
  const offsetToMon = dow === 0 ? -6 : 1 - dow;
  return addDaysToIsoDate(valid, offsetToMon);
}

export function buildWeekPeriodFromDate(isoDate: string): Extract<DashboardPeriod, { mode: 'week' }> {
  const startDate = getWeekMondayIso(isoDate);
  const endDate = addDaysToIsoDate(startDate, 6);
  return { mode: 'week', startDate, endDate };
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
  if (period.mode === 'week') {
    return {
      startMonthKey: period.startDate.substring(0, 7),
      endMonthKey: period.endDate.substring(0, 7),
      totalCalendarMonths: 1,
    };
  }
  if (period.mode === 'month') {
    const mk = formatMonthKey(period.year, period.month);
    return { startMonthKey: mk, endMonthKey: mk, totalCalendarMonths: 1 };
  }
  if (period.mode === 'quarter') {
    const startMonth = (period.quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    return {
      startMonthKey: formatMonthKey(period.year, startMonth),
      endMonthKey: formatMonthKey(period.year, endMonth),
      totalCalendarMonths: 3,
    };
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
 * Catatan: untuk periode 'week', gunakan `doesIsoDateMatchDashboardPeriod` agar akurat per tanggal.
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
  if (period.mode === 'week') {
    const isoDate = extractIsoDateKey(rawDate);
    if (!isoDate) return false;
    return isoDate >= period.startDate && isoDate <= period.endDate;
  }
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
    currentIsoDate?: string;
  }
): DashboardDataBounds {
  const currentIsoDate =
    options?.currentIsoDate ||
    (options?.currentMonthKey ? `${options.currentMonthKey}-15` : getTodayIsoDate());
  const currentMonthKey = options?.currentMonthKey || currentIsoDate.substring(0, 7);
  const parsedCurrent = parseMonthKey(currentMonthKey) || {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  };

  let earliestIsoDate = '';
  const considerDate = (rawDate: string | null | undefined) => {
    const iso = extractIsoDateKey(rawDate);
    if (!iso) return;
    if (!earliestIsoDate || iso < earliestIsoDate) {
      earliestIsoDate = iso;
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

  const minIsoDate =
    earliestIsoDate && earliestIsoDate <= currentIsoDate ? earliestIsoDate : currentIsoDate;
  const minMonthKey = minIsoDate.substring(0, 7);
  const parsedMin = parseMonthKey(minMonthKey) || parsedCurrent;

  return {
    minIsoDate,
    maxIsoDate: currentIsoDate,
    minWeekStart: getWeekMondayIso(minIsoDate),
    currentWeekStart: getWeekMondayIso(currentIsoDate),
    minMonthKey,
    maxMonthKey: currentMonthKey,
    minYear: parsedMin.year,
    maxYear: parsedCurrent.year,
    currentIsoDate,
    currentMonthKey,
    currentYear: parsedCurrent.year,
    currentMonth: parsedCurrent.month,
  };
}

function formatWeekRangeLabel(startDate: string, endDate: string): string {
  const s = startDate.split('-').map(Number);
  const e = endDate.split('-').map(Number);
  if (s.length !== 3 || e.length !== 3) return `${startDate} – ${endDate}`;
  const [sy, sm, sd] = s;
  const [ey, em, ed] = e;
  const sMonth = MONTH_NAMES_SHORT_ID[sm - 1] || '';
  const eMonth = MONTH_NAMES_SHORT_ID[em - 1] || '';
  if (sy === ey && sm === em) {
    return `${sd}–${ed} ${eMonth} ${ey}`;
  }
  if (sy === ey) {
    return `${sd} ${sMonth} – ${ed} ${eMonth} ${ey}`;
  }
  return `${sd} ${sMonth} ${sy} – ${ed} ${eMonth} ${ey}`;
}

export function formatDashboardPeriodLabel(period: DashboardPeriod): string {
  if (period.mode === 'all') return 'Semua Periode';
  if (period.mode === 'week') {
    return formatWeekRangeLabel(period.startDate, period.endDate);
  }
  if (period.mode === 'month') {
    return `${MONTH_NAMES_FULL_ID[period.month - 1]} ${period.year}`;
  }
  if (period.mode === 'quarter') {
    const rangeMap: Record<1 | 2 | 3 | 4, string> = {
      1: 'Jan-Mar',
      2: 'Apr-Jun',
      3: 'Jul-Sep',
      4: 'Okt-Des',
    };
    return `Kuartal ${period.quarter} · ${period.year} (${rangeMap[period.quarter]})`;
  }
  if (period.mode === 'semester') {
    const rangeLabel = period.semester === 1 ? 'Jan-Jun' : 'Jul-Des';
    return `Semester ${period.semester} · ${period.year} (${rangeLabel})`;
  }
  return `Tahun ${period.year}`;
}

export function formatDashboardPeriodShortTitle(period: DashboardPeriod): string {
  if (period.mode === 'all') return 'Semua Periode';
  if (period.mode === 'week') {
    return formatWeekRangeLabel(period.startDate, period.endDate);
  }
  if (period.mode === 'month') {
    return `${MONTH_NAMES_FULL_ID[period.month - 1]} ${period.year}`;
  }
  if (period.mode === 'quarter') {
    return `Kuartal ${period.quarter} · ${period.year}`;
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
  if (period.mode === 'week') {
    const prevStart = addDaysToIsoDate(period.startDate, -7);
    return {
      mode: 'week',
      startDate: prevStart,
      endDate: addDaysToIsoDate(prevStart, 6),
    };
  }
  if (period.mode === 'month') {
    if (period.month === 1) {
      return { mode: 'month', year: period.year - 1, month: 12 };
    }
    return { mode: 'month', year: period.year, month: period.month - 1 };
  }
  if (period.mode === 'quarter') {
    if (period.quarter === 1) {
      return { mode: 'quarter', year: period.year - 1, quarter: 4 };
    }
    return {
      mode: 'quarter',
      year: period.year,
      quarter: (period.quarter - 1) as 1 | 2 | 3 | 4,
    };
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
  if (period.mode === 'week') {
    const nextStart = addDaysToIsoDate(period.startDate, 7);
    return {
      mode: 'week',
      startDate: nextStart,
      endDate: addDaysToIsoDate(nextStart, 6),
    };
  }
  if (period.mode === 'month') {
    if (period.month === 12) {
      return { mode: 'month', year: period.year + 1, month: 1 };
    }
    return { mode: 'month', year: period.year, month: period.month + 1 };
  }
  if (period.mode === 'quarter') {
    if (period.quarter === 4) {
      return { mode: 'quarter', year: period.year + 1, quarter: 1 };
    }
    return {
      mode: 'quarter',
      year: period.year,
      quarter: (period.quarter + 1) as 1 | 2 | 3 | 4,
    };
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
  if (prev.mode === 'week') {
    return prev.endDate >= bounds.minIsoDate;
  }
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
  if (next.mode === 'week') {
    return next.startDate <= bounds.maxIsoDate;
  }
  const nextBounds = getPeriodMonthBounds(next);
  if (!nextBounds) return false;
  return nextBounds.startMonthKey <= bounds.maxMonthKey;
}

export function clampDashboardPeriod(
  period: DashboardPeriod,
  bounds: DashboardDataBounds
): DashboardPeriod {
  if (period.mode === 'all') return period;

  if (period.mode === 'week') {
    const normalizedStart = getWeekMondayIso(period.startDate);
    const clampedStart =
      normalizedStart < bounds.minWeekStart
        ? bounds.minWeekStart
        : normalizedStart > bounds.currentWeekStart
        ? bounds.currentWeekStart
        : normalizedStart;
    return {
      mode: 'week',
      startDate: clampedStart,
      endDate: addDaysToIsoDate(clampedStart, 6),
    };
  }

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

  if (period.mode === 'quarter') {
    const pBounds = getPeriodMonthBounds(period)!;
    if (pBounds.endMonthKey < bounds.minMonthKey) {
      const minParsed = parseMonthKey(bounds.minMonthKey)!;
      return {
        mode: 'quarter',
        year: minParsed.year,
        quarter: (Math.floor((minParsed.month - 1) / 3) + 1) as 1 | 2 | 3 | 4,
      };
    }
    if (pBounds.startMonthKey > bounds.maxMonthKey) {
      const maxParsed = parseMonthKey(bounds.maxMonthKey)!;
      return {
        mode: 'quarter',
        year: maxParsed.year,
        quarter: (Math.floor((maxParsed.month - 1) / 3) + 1) as 1 | 2 | 3 | 4,
      };
    }
    return period;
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

function getAnchorMonthForPeriod(
  period: Exclude<DashboardPeriod, { mode: 'all' }>,
  bounds: DashboardDataBounds
): { year: number; month: number } {
  if (period.mode === 'week') {
    const clampedEnd =
      period.endDate > bounds.maxIsoDate ? bounds.maxIsoDate : period.endDate;
    const parsed = parseMonthKey(clampedEnd.substring(0, 7));
    return parsed || { year: bounds.currentYear, month: bounds.currentMonth };
  }
  if (period.mode === 'month') {
    return { year: period.year, month: period.month };
  }
  if (period.mode === 'quarter') {
    const targetMk = formatMonthKey(period.year, period.quarter * 3);
    const clamped =
      targetMk > bounds.maxMonthKey
        ? bounds.maxMonthKey
        : targetMk < bounds.minMonthKey
        ? bounds.minMonthKey
        : targetMk;
    return parseMonthKey(clamped) || { year: period.year, month: period.quarter * 3 };
  }
  if (period.mode === 'semester') {
    const targetMk = formatMonthKey(period.year, period.semester === 1 ? 6 : 12);
    const clamped =
      targetMk > bounds.maxMonthKey
        ? bounds.maxMonthKey
        : targetMk < bounds.minMonthKey
        ? bounds.minMonthKey
        : targetMk;
    return parseMonthKey(clamped) || { year: period.year, month: period.semester === 1 ? 6 : 12 };
  }
  const targetMk = formatMonthKey(period.year, 12);
  const clamped =
    targetMk > bounds.maxMonthKey
      ? bounds.maxMonthKey
      : targetMk < bounds.minMonthKey
      ? bounds.minMonthKey
      : targetMk;
  return parseMonthKey(clamped) || { year: period.year, month: 12 };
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
    if (nextMode === 'week') {
      return buildWeekPeriodFromDate(bounds.currentIsoDate);
    }
    if (nextMode === 'month') {
      return { mode: 'month', year: bounds.currentYear, month: bounds.currentMonth };
    }
    if (nextMode === 'quarter') {
      return {
        mode: 'quarter',
        year: bounds.currentYear,
        quarter: (Math.floor((bounds.currentMonth - 1) / 3) + 1) as 1 | 2 | 3 | 4,
      };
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

  const anchor = getAnchorMonthForPeriod(currentPeriod, bounds);

  if (nextMode === 'week') {
    const anchorPeriodBounds = getPeriodMonthBounds(currentPeriod);
    if (
      anchorPeriodBounds &&
      bounds.currentMonthKey >= anchorPeriodBounds.startMonthKey &&
      bounds.currentMonthKey <= anchorPeriodBounds.endMonthKey
    ) {
      return clampDashboardPeriod(buildWeekPeriodFromDate(bounds.currentIsoDate), bounds);
    }
    const lastDayDt = new Date(Date.UTC(anchor.year, anchor.month, 0));
    const anchorIso = `${anchor.year}-${String(anchor.month).padStart(2, '0')}-${String(
      lastDayDt.getUTCDate()
    ).padStart(2, '0')}`;
    return clampDashboardPeriod(buildWeekPeriodFromDate(anchorIso), bounds);
  }

  if (nextMode === 'month') {
    return clampDashboardPeriod(
      { mode: 'month', year: anchor.year, month: anchor.month },
      bounds
    );
  }

  if (nextMode === 'quarter') {
    return clampDashboardPeriod(
      {
        mode: 'quarter',
        year: anchor.year,
        quarter: (Math.floor((anchor.month - 1) / 3) + 1) as 1 | 2 | 3 | 4,
      },
      bounds
    );
  }

  if (nextMode === 'semester') {
    return clampDashboardPeriod(
      {
        mode: 'semester',
        year: anchor.year,
        semester: anchor.month <= 6 ? 1 : 2,
      },
      bounds
    );
  }

  // nextMode === 'year'
  return clampDashboardPeriod({ mode: 'year', year: anchor.year }, bounds);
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
  if (period.mode === 'week') return 1;
  const bounds = getPeriodMonthBounds(period);
  if (!bounds) return null;
  const effectiveEnd =
    bounds.endMonthKey > currentMonthKey ? currentMonthKey : bounds.endMonthKey;
  if (effectiveEnd < bounds.startMonthKey) return 0;
  return monthDiffInclusive(bounds.startMonthKey, effectiveEnd);
}
