import { BookJob, InvoiceRecord, RevisionSettings, StatusProgresType, PaketType } from '../types';
import { PAKET_LIST, StatusGroupKey, resolveStatusGroup } from '../config/masterData';
import { computeDaysInStatus, getTodayIsoDate, normalizeIsoDate } from './bookHelpers';
import {
  CompletionDateResolveOptions,
  buildInvoiceHistorySections,
  isBookCompletedStatus,
  resolveBookCompletionDate,
} from './invoiceHistoryHelpers';
import {
  computeSharedMonthlyMetrics,
  getBookMasukMonthKey,
  getBookSelesaiMonthKey,
  getInvoiceDibayarMonthKey,
  getIsoMonthKey,
} from './monthlyMetrics';
import {
  DashboardPeriod,
  MONTH_NAMES_SHORT_ID,
  WEEKDAY_NAMES_FULL_ID,
  WEEKDAY_NAMES_SHORT_ID,
  addDaysToIsoDate,
  doesIsoDateMatchDashboardPeriod,
  doesMonthKeyMatchPeriod,
  enumerateMonthKeys,
  extractIsoDateKey,
  formatMonthKey,
  getDashboardDataBounds,
  getPeriodMonthBounds,
  getPreviousDashboardPeriod,
  monthDiffInclusive,
  normalizeToDashboardPeriod,
  parseMonthKey,
} from './dashboardPeriod';
import {
  DEFAULT_REVISION_SETTINGS,
  buildLogsByBookKeyMap,
  computeBookRevisionInfo,
  getBookRevisionMapKey,
} from './revisionHelpers';
import {
  BookStuckEvaluation,
  buildStuckEvaluationMap,
} from './stuckHelpers';

export interface SharedAnalyticsOptions extends CompletionDateResolveOptions {
  invoices?: InvoiceRecord[];
  legacyInvoiceTglKirim?: Record<string, string>;
  statusGroupOverrides?: Record<string, StatusGroupKey>;
  batasHariStuck?: number;
}

export interface MonthOption {
  key: string; // e.g. "2026-10" or "all"
  label: string; // e.g. "Oktober 2026" or "Semua Bulan"
  year: number;
  month: number; // 1-12
}

const MONTH_NAMES_FULL = [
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
];

/**
 * Daftar bulan dasar (Juli - November 2026)
 */
export const AVAILABLE_MONTHS: MonthOption[] = [
  { key: '2026-07', label: 'Juli 2026', year: 2026, month: 7 },
  { key: '2026-08', label: 'Agustus 2026', year: 2026, month: 8 },
  { key: '2026-09', label: 'September 2026', year: 2026, month: 9 },
  { key: '2026-10', label: 'Oktober 2026', year: 2026, month: 10 },
  { key: '2026-11', label: 'November 2026', year: 2026, month: 11 },
];

/**
 * Menggabungkan daftar bulan bawaan dengan bulan lain yang muncul di data buku maupun invoice
 */
export function getAvailableMonths(
  books: BookJob[],
  options?: SharedAnalyticsOptions
): MonthOption[] {
  const monthMap = new Map<string, MonthOption>();
  AVAILABLE_MONTHS.forEach((m) => monthMap.set(m.key, m));

  const addDate = (rawDate: string | null | undefined) => {
    const key = getIsoMonthKey(rawDate);
    if (!key || monthMap.has(key)) return;
    const year = parseInt(key.substring(0, 4), 10);
    const month = parseInt(key.substring(5, 7), 10);
    if (year >= 2000 && month >= 1 && month <= 12) {
      monthMap.set(key, {
        key,
        label: `${MONTH_NAMES_FULL[month - 1]} ${year}`,
        year,
        month,
      });
    }
  };

  books.forEach((b) => {
    [
      b.tglTerima,
      resolveBookCompletionDate(b, options),
      b.tglSelesaiLayout,
      b.tglInvoice,
      b.tglDibayar,
    ].forEach(addDate);
  });

  options?.invoices?.forEach((inv) => {
    addDate(inv.tglInvoice);
    addDate(inv.tglKirim);
  });

  return Array.from(monthMap.values()).sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Mengambil buku yang relevan dengan periode yang dipilih (fungsi bersama).
 * Jika 'all', semua buku dikembalikan.
 * Jika periode spesifik, buku yang masuk pada periode tersebut atau selesai (Tgl Selesai) pada periode tersebut.
 */
export function filterBooksByPeriod(
  books: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: CompletionDateResolveOptions
): BookJob[] {
  const period = normalizeToDashboardPeriod(periodInput);
  if (period.mode === 'all') return books;
  if (period.mode === 'week') {
    return books.filter((b) => {
      const completionDate = resolveBookCompletionDate(b, options);
      return (
        doesIsoDateMatchDashboardPeriod(b.tglTerima, period) ||
        doesIsoDateMatchDashboardPeriod(completionDate, period)
      );
    });
  }
  return books.filter((b) => {
    const terimaMonth = getBookMasukMonthKey(b);
    const selesaiMonth = getBookSelesaiMonthKey(b, options);
    return (
      doesMonthKeyMatchPeriod(terimaMonth, period) ||
      doesMonthKeyMatchPeriod(selesaiMonth, period)
    );
  });
}

export function filterBooksByMonth(
  books: BookJob[],
  monthKey: string,
  options?: CompletionDateResolveOptions
): BookJob[] {
  return filterBooksByPeriod(books, monthKey, options);
}

export interface DashboardMetrics {
  bukuMasuk: number;
  bukuMasukDelta: number | null; // % perubahan dibanding periode sebelumnya yang sama panjang
  masihAktif: number;
  masihAktifDelta: number | null;
  ditagihNominal: number;
  ditagihInvoiceCount: number;
  ditagihDelta: number | null;
  dibayarNominal: number;
  dibayarInvoiceCount: number;
  dibayarDelta: number | null;
  belumDitagihCount: number;
  belumDitagihNominal: number;
  belumDitagihDelta: number | null;
  siapDitagihCount: number;
  siapDitagihNominal: number;
  siapDitagihDelta: number | null;
  selesaiCount: number;
  missingInvoiceDateCount: number;
}

/**
 * Menghitung selisih persentase antara dua nilai.
 * Mengembalikan null bila periode pembanding kosong/0, data periode saat ini kosong/0 (menghindari "-100%"), atau selisih 0%.
 */
function calcDelta(current: number, previous: number): number | null {
  if (previous <= 0 || current <= 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0 || pct <= -100) return null;
  return pct;
}

/**
 * Menghitung 6 metrik utama untuk periode yang dipilih menggunakan fungsi bersama computeSharedMonthlyMetrics
 */
export function computeDashboardMetrics(
  allBooks: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: SharedAnalyticsOptions
): DashboardMetrics {
  const period = normalizeToDashboardPeriod(periodInput);
  const isAll = period.mode === 'all';
  const periodBounds = getPeriodMonthBounds(period);
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };

  const shared = computeSharedMonthlyMetrics({
    books: allBooks,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
    selectedMonth: period,
    completionOptions,
  });

  // Buku Masuk (berdasarkan tanggal naskah masuk / tglTerima)
  const bukuMasuk = shared.bukuMasukCount;

  // Masih Aktif (status belum Selesai/Finish, diterima s.d. akhir periode terpilih)
  const masihAktif = isAll || !periodBounds
    ? allBooks.filter((b) => !isBookCompletedStatus(b.statusProgres, options?.statusSelesai)).length
    : period.mode === 'week'
    ? allBooks.filter((b) => {
        const tIso = extractIsoDateKey(b.tglTerima);
        return (
          !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
          !!tIso &&
          tIso <= period.endDate
        );
      }).length
    : allBooks.filter((b) => {
        const tMonth = getBookMasukMonthKey(b);
        return (
          !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
          !!tMonth &&
          tMonth <= periodBounds.endMonthKey
        );
      }).length;

  const ditagihNominal = shared.ditagihNominal;
  const dibayarNominal = shared.dibayarNominal;
  const belumDitagihCount = shared.belumDitagihCount;
  const belumDitagihNominal = shared.belumDitagihNominal;
  const siapDitagihCount = shared.siapDitagihCount;
  const siapDitagihNominal = shared.siapDitagihNominal;
  const selesaiCount = shared.bukuSelesaiCount;

  // Hitung perbandingan dengan periode sebelumnya yang sama panjang (minggu/bulan/kuartal/semester/tahun lalu)
  let bukuMasukDelta: number | null = null;
  let masihAktifDelta: number | null = null;
  let ditagihDelta: number | null = null;
  let dibayarDelta: number | null = null;
  let belumDitagihDelta: number | null = null;
  let siapDitagihDelta: number | null = null;

  const prevPeriod = getPreviousDashboardPeriod(period);
  if (!isAll && prevPeriod) {
    const prevBounds = getPeriodMonthBounds(prevPeriod);
    if (prevBounds) {
      const prevShared = computeSharedMonthlyMetrics({
        books: allBooks,
        invoices: options?.invoices,
        legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
        selectedMonth: prevPeriod,
        completionOptions,
        sections: shared.sections,
      });

      const prevActive =
        prevPeriod.mode === 'week'
          ? allBooks.filter((b) => {
              const tIso = extractIsoDateKey(b.tglTerima);
              return (
                !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
                !!tIso &&
                tIso <= prevPeriod.endDate
              );
            }).length
          : allBooks.filter((b) => {
              const tMonth = getBookMasukMonthKey(b);
              return (
                !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
                !!tMonth &&
                tMonth <= prevBounds.endMonthKey
              );
            }).length;

      bukuMasukDelta = calcDelta(bukuMasuk, prevShared.bukuMasukCount);
      masihAktifDelta = calcDelta(masihAktif, prevActive);
      ditagihDelta = calcDelta(ditagihNominal, prevShared.ditagihNominal);
      dibayarDelta = calcDelta(dibayarNominal, prevShared.dibayarNominal);
      belumDitagihDelta = calcDelta(belumDitagihNominal, prevShared.belumDitagihNominal);
      siapDitagihDelta = calcDelta(siapDitagihCount, prevShared.siapDitagihCount);
    }
  }

  return {
    bukuMasuk,
    bukuMasukDelta,
    masihAktif,
    masihAktifDelta,
    ditagihNominal,
    ditagihInvoiceCount: shared.ditagihInvoiceCount,
    ditagihDelta,
    dibayarNominal,
    dibayarInvoiceCount: shared.dibayarInvoiceCount,
    dibayarDelta,
    belumDitagihCount,
    belumDitagihNominal,
    belumDitagihDelta,
    siapDitagihCount,
    siapDitagihNominal,
    siapDitagihDelta,
    selesaiCount,
    missingInvoiceDateCount: shared.missingInvoiceDateCount,
  };
}

/**
 * Data batang per bucket waktu untuk grafik: Buku Masuk vs Buku Selesai Layout
 */
export interface WeeklyDataPoint {
  label: string;
  tooltipLabel?: string;
  masuk: number;
  selesai: number;
}

export interface ActivitySeriesResult {
  points: WeeklyDataPoint[];
  subtitle: string;
  footerBasis: string;
}

export function computePeriodActivitySeries(
  books: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: SharedAnalyticsOptions
): ActivitySeriesResult {
  const period = normalizeToDashboardPeriod(periodInput);

  if (period.mode === 'week') {
    const bucketMap = new Map<string, WeeklyDataPoint>();
    const points: WeeklyDataPoint[] = [];
    for (let i = 0; i < 7; i++) {
      const iso = addDaysToIsoDate(period.startDate, i);
      const parts = iso.split('-').map(Number);
      const dayNum = parts[2] || 1;
      const monthIdx = (parts[1] || 1) - 1;
      const point: WeeklyDataPoint = {
        label: `${WEEKDAY_NAMES_SHORT_ID[i]} ${dayNum}`,
        tooltipLabel: `${WEEKDAY_NAMES_FULL_ID[i]}, ${dayNum} ${MONTH_NAMES_SHORT_ID[monthIdx] || ''}`,
        masuk: 0,
        selesai: 0,
      };
      bucketMap.set(iso, point);
      points.push(point);
    }

    books.forEach((b) => {
      const masukIso = extractIsoDateKey(b.tglTerima);
      if (masukIso && doesIsoDateMatchDashboardPeriod(masukIso, period)) {
        const bucket = bucketMap.get(masukIso);
        if (bucket) bucket.masuk++;
      }
      if (isBookCompletedStatus(b.statusProgres, options?.statusSelesai)) {
        const completionDate = resolveBookCompletionDate(b, options);
        const selesaiIso = extractIsoDateKey(completionDate);
        if (selesaiIso && doesIsoDateMatchDashboardPeriod(selesaiIso, period)) {
          const bucket = bucketMap.get(selesaiIso);
          if (bucket) bucket.selesai++;
        }
      }
    });

    return {
      points,
      subtitle: 'Buku Masuk vs Selesai Layout (per hari)',
      footerBasis: 'Berdasarkan tgl naskah masuk & tgl selesai',
    };
  }

  if (period.mode === 'month') {
    const points: WeeklyDataPoint[] = [
      { label: '1-7', tooltipLabel: 'Tanggal 1–7', masuk: 0, selesai: 0 },
      { label: '8-14', tooltipLabel: 'Tanggal 8–14', masuk: 0, selesai: 0 },
      { label: '15-21', tooltipLabel: 'Tanggal 15–21', masuk: 0, selesai: 0 },
      { label: '22-28', tooltipLabel: 'Tanggal 22–28', masuk: 0, selesai: 0 },
      { label: '29-akhir', tooltipLabel: 'Tanggal 29–akhir bulan', masuk: 0, selesai: 0 },
    ];

    const getDayBucketIdx = (isoDate: string): number => {
      const day = parseInt(isoDate.substring(8, 10), 10);
      if (!Number.isFinite(day) || day <= 7) return 0;
      if (day <= 14) return 1;
      if (day <= 21) return 2;
      if (day <= 28) return 3;
      return 4;
    };

    books.forEach((b) => {
      if (b.tglTerima && doesIsoDateMatchDashboardPeriod(b.tglTerima, period)) {
        points[getDayBucketIdx(b.tglTerima)].masuk++;
      }
      if (isBookCompletedStatus(b.statusProgres, options?.statusSelesai)) {
        const completionDate = resolveBookCompletionDate(b, options);
        if (completionDate && doesIsoDateMatchDashboardPeriod(completionDate, period)) {
          points[getDayBucketIdx(completionDate)].selesai++;
        }
      }
    });

    return {
      points,
      subtitle: 'Buku Masuk vs Selesai Layout (per minggu)',
      footerBasis: 'Berdasarkan tgl naskah masuk & tgl selesai (resolveBookCompletionDate)',
    };
  }

  if (
    period.mode === 'quarter' ||
    period.mode === 'semester' ||
    period.mode === 'year'
  ) {
    const bounds = getPeriodMonthBounds(period)!;
    const monthKeys = enumerateMonthKeys(bounds.startMonthKey, bounds.endMonthKey);
    const bucketMap = new Map<string, WeeklyDataPoint>();
    const points: WeeklyDataPoint[] = monthKeys.map((mk) => {
      const parsed = parseMonthKey(mk)!;
      const point: WeeklyDataPoint = {
        label: MONTH_NAMES_SHORT_ID[parsed.month - 1],
        tooltipLabel: `${MONTH_NAMES_FULL[parsed.month - 1]} ${parsed.year}`,
        masuk: 0,
        selesai: 0,
      };
      bucketMap.set(mk, point);
      return point;
    });

    books.forEach((b) => {
      const masukMk = getBookMasukMonthKey(b);
      if (masukMk && doesMonthKeyMatchPeriod(masukMk, period)) {
        const bucket = bucketMap.get(masukMk);
        if (bucket) bucket.masuk++;
      }
      if (isBookCompletedStatus(b.statusProgres, options?.statusSelesai)) {
        const completionDate = resolveBookCompletionDate(b, options);
        const selesaiMk = getIsoMonthKey(completionDate);
        if (selesaiMk && doesMonthKeyMatchPeriod(selesaiMk, period)) {
          const bucket = bucketMap.get(selesaiMk);
          if (bucket) bucket.selesai++;
        }
      }
    });

    return {
      points,
      subtitle: 'Buku Masuk vs Selesai Layout (per bulan)',
      footerBasis: 'Berdasarkan tgl naskah masuk & tgl selesai (resolveBookCompletionDate)',
    };
  }

  // period.mode === 'all'
  const dataBounds = getDashboardDataBounds(books, {
    invoices: options?.invoices,
    completionOptions: options,
  });
  const totalMonths = monthDiffInclusive(dataBounds.minMonthKey, dataBounds.maxMonthKey);

  if (totalMonths <= 24) {
    const monthKeys = enumerateMonthKeys(dataBounds.minMonthKey, dataBounds.maxMonthKey);
    const bucketMap = new Map<string, WeeklyDataPoint>();
    const points: WeeklyDataPoint[] = monthKeys.map((mk) => {
      const parsed = parseMonthKey(mk)!;
      const shortYear = String(parsed.year).slice(-2);
      const point: WeeklyDataPoint = {
        label: `${MONTH_NAMES_SHORT_ID[parsed.month - 1]} '${shortYear}`,
        tooltipLabel: `${MONTH_NAMES_FULL[parsed.month - 1]} ${parsed.year}`,
        masuk: 0,
        selesai: 0,
      };
      bucketMap.set(mk, point);
      return point;
    });

    books.forEach((b) => {
      const masukMk = getBookMasukMonthKey(b);
      if (masukMk && doesMonthKeyMatchPeriod(masukMk, period)) {
        const bucket = bucketMap.get(masukMk);
        if (bucket) bucket.masuk++;
      }
      if (isBookCompletedStatus(b.statusProgres, options?.statusSelesai)) {
        const completionDate = resolveBookCompletionDate(b, options);
        const selesaiMk = getIsoMonthKey(completionDate);
        if (selesaiMk && doesMonthKeyMatchPeriod(selesaiMk, period)) {
          const bucket = bucketMap.get(selesaiMk);
          if (bucket) bucket.selesai++;
        }
      }
    });

    return {
      points,
      subtitle: 'Buku Masuk vs Selesai Layout (per bulan sejak data pertama)',
      footerBasis: 'Berdasarkan tgl naskah masuk & tgl selesai (resolveBookCompletionDate)',
    };
  }

  // > 24 bulan -> per tahun
  const bucketMap = new Map<number, WeeklyDataPoint>();
  const points: WeeklyDataPoint[] = [];
  for (let y = dataBounds.minYear; y <= dataBounds.maxYear; y++) {
    const point: WeeklyDataPoint = {
      label: String(y),
      tooltipLabel: `Tahun ${y}`,
      masuk: 0,
      selesai: 0,
    };
    bucketMap.set(y, point);
    points.push(point);
  }

  books.forEach((b) => {
    const masukMk = getBookMasukMonthKey(b);
    if (masukMk) {
      const parsed = parseMonthKey(masukMk);
      const bucket = parsed ? bucketMap.get(parsed.year) : undefined;
      if (bucket) bucket.masuk++;
    }
    if (isBookCompletedStatus(b.statusProgres, options?.statusSelesai)) {
      const completionDate = resolveBookCompletionDate(b, options);
      const selesaiMk = getIsoMonthKey(completionDate);
      if (selesaiMk) {
        const parsed = parseMonthKey(selesaiMk);
        const bucket = parsed ? bucketMap.get(parsed.year) : undefined;
        if (bucket) bucket.selesai++;
      }
    }
  });

  return {
    points,
    subtitle: 'Buku Masuk vs Selesai Layout (per tahun)',
    footerBasis: 'Berdasarkan tgl naskah masuk & tgl selesai (resolveBookCompletionDate)',
  };
}

export function computeWeeklyComparison(
  books: BookJob[],
  monthKey: string,
  options?: CompletionDateResolveOptions
): WeeklyDataPoint[] {
  return computePeriodActivitySeries(books, monthKey, options).points;
}

/**
 * Komposisi status progres buku untuk donat chart
 */
export interface StatusDistribution {
  status: StatusProgresType;
  count: number;
  percentage: number;
  color: string;
}

const STATUS_COLORS: Record<string, string> = {
  'Selesai': '#1A9E7A',
  'Sudah siap cetak': '#059669',
  'Nunggu ACC Cetak': '#A855F7',
  'Nunggu ISBN': '#D97706',
  'Finishing Korektor': '#6366F1',
  'Di Penulis': '#F97316',
  'Finishing Saya': '#0D9488',
  'Di Coped': '#F59E0B',
  'Di Saya': '#2F6BDE',
  'Kirim file awal layout': '#0EA5E9',
  'Koreksi Pasca-Final': '#EA580C',
  'Masalah saat Kor penulis': '#E5484D',
};

export function computeStatusDistribution(books: BookJob[]): StatusDistribution[] {
  const counts: Record<string, number> = {};
  books.forEach((b) => {
    counts[b.statusProgres] = (counts[b.statusProgres] || 0) + 1;
  });

  const total = books.length || 1;
  const result: StatusDistribution[] = [];

  const orderedStatuses: string[] = [
    'Selesai',
    'Sudah siap cetak',
    'Nunggu ACC Cetak',
    'Nunggu ISBN',
    'Finishing Korektor',
    'Di Penulis',
    'Finishing Saya',
    'Di Coped',
    'Di Saya',
    'Kirim file awal layout',
    'Koreksi Pasca-Final',
    'Masalah saat Kor penulis',
  ];

  // Sertakan status kustom tambahan yang mungkin ada di data buku
  Object.keys(counts).forEach((st) => {
    if (!orderedStatuses.includes(st)) {
      orderedStatuses.push(st);
    }
  });

  orderedStatuses.forEach((st) => {
    const c = counts[st] || 0;
    if (c > 0) {
      result.push({
        status: st,
        count: c,
        percentage: Math.round((c / total) * 100),
        color: STATUS_COLORS[st] || '#64748B',
      });
    }
  });

  return result;
}

/**
 * Tabel Keuangan per Paket
 */
export interface PaketSummary {
  paket: PaketType;
  jumlahBuku: number;
  totalHalaman: number;
  rataRataHari: number;
  nilaiTotal: number;
  persenNilai: number;
}

export function computePaketSummary(books: BookJob[]): PaketSummary[] {
  const pakets: PaketType[] = ['Basic', 'Standart', 'Premium'];
  const grandTotal = books.reduce((s, b) => s + b.nilaiJasa, 0) || 1;

  return pakets.map((pkt) => {
    const filtered = books.filter((b) => b.paket === pkt);
    const count = filtered.length;
    const totalHalaman = filtered.reduce((s, b) => s + (b.halamanFinal || b.halamanAwal || 0), 0);
    const totalHari = filtered.reduce((s, b) => s + (b.hariBerjalan || 0), 0);
    const rataRataHari = count > 0 ? Math.round((totalHari / count) * 10) / 10 : 0;
    const nilaiTotal = filtered.reduce((s, b) => s + b.nilaiJasa, 0);
    const persenNilai = Math.round((nilaiTotal / grandTotal) * 1000) / 10;

    return {
      paket: pkt,
      jumlahBuku: count,
      totalHalaman,
      rataRataHari,
      nilaiTotal,
      persenNilai,
    };
  });
}

/**
 * Pendapatan pembayaran masuk per bulan
 */
export interface MonthlyIncome {
  monthKey: string;
  label: string;
  totalDibayar: number;
  count: number;
}

export function computeMonthlyIncome(
  books: BookJob[],
  options?: SharedAnalyticsOptions
): MonthlyIncome[] {
  const months = getAvailableMonths(books, options);
  const sections = buildInvoiceHistorySections(books, {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
  });

  return months.map((m) => {
    const matchedGroups = sections.lunas.filter(
      (g) => getInvoiceDibayarMonthKey(g) === m.key
    );
    const totalDibayar = matchedGroups.reduce((s, g) => s + g.totalTagihan, 0);
    const itemCount = matchedGroups.reduce((s, g) => s + g.rows.length, 0);
    return {
      monthKey: m.key,
      label: m.label.replace(/\s+\d{4}$/, ''),
      totalDibayar,
      count: itemCount,
    };
  });
}

export type AttentionReason = 'stuck' | 'masalah' | 'siap_ditagih' | 'piutang' | 'waiting';

export interface AttentionItem {
  book: BookJob;
  reason: AttentionReason;
  reasonLabel: string;
  metricLabel: string;
  priority: number;
  stuckEvaluation?: BookStuckEvaluation;
}

/**
 * Mengambil daftar buku prioritas untuk bagian "Perlu Perhatian" di Dashboard:
 * 1. Buku Stuck (memakai fungsi bersama evaluateBookStuck)
 * 2. Buku berstatus kelompok Masalah yang belum termasuk Stuck
 * 3. Buku selesai namun Belum Ditagih (Siap Ditagih)
 * 4. Piutang belum dibayar tertua
 * 5. Buku aktif yang menunggu paling lama (>= 7 hari di status saat ini)
 */
export function computeAttentionItems(
  books: BookJob[],
  limit = 5,
  options?: SharedAnalyticsOptions
): { items: AttentionItem[]; totalCount: number } {
  const candidates: AttentionItem[] = [];
  const seenKeys = new Set<string>();

  const getKey = (b: BookJob) => b.id || `no-${b.no}`;
  const stuckMap = buildStuckEvaluationMap(books, {
    logs: options?.logs,
    activity: options?.activity,
    statusSelesai: options?.statusSelesai,
    statusGroupOverrides: options?.statusGroupOverrides,
    batasHariStuck: options?.batasHariStuck,
  });

  // 1. Buku Stuck (fungsi bersama)
  books
    .map((b) => ({ book: b, stuckEval: stuckMap.get(b.id || `no_${b.no}`) }))
    .filter((entry): entry is { book: BookJob; stuckEval: BookStuckEvaluation } =>
      Boolean(entry.stuckEval?.isStuck)
    )
    .sort((a, b) => b.stuckEval.inactiveDays - a.stuckEval.inactiveDays)
    .forEach(({ book: b, stuckEval }) => {
      const key = getKey(b);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push({
        book: b,
        reason: 'stuck',
        reasonLabel: 'Stuck',
        metricLabel: stuckEval.chipText,
        priority: 1,
        stuckEvaluation: stuckEval,
      });
    });

  // 2. Masalah saat proses (bila belum terhitung Stuck)
  books
    .filter(
      (b) =>
        !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
        resolveStatusGroup(b.statusProgres, options?.statusGroupOverrides) === 'masalah'
    )
    .sort((a, b) => b.hariBerjalan - a.hariBerjalan)
    .forEach((b) => {
      const key = getKey(b);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push({
        book: b,
        reason: 'masalah',
        reasonLabel: 'Masalah',
        metricLabel: `${Math.max(1, b.hariBerjalan)} hr berjalan`,
        priority: 2,
      });
    });

  // 3. Siap Ditagih (Selesai & Belum Ditagih)
  books
    .filter(
      (b) =>
        isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
        b.statusBayar === 'Belum Ditagih'
    )
    .sort((a, b) => b.nilaiJasa - a.nilaiJasa)
    .forEach((b) => {
      const key = getKey(b);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push({
        book: b,
        reason: 'siap_ditagih',
        reasonLabel: 'Siap Ditagih',
        metricLabel: `Rp${Math.round(b.nilaiJasa).toLocaleString('id-ID')}`,
        priority: 3,
      });
    });

  // 4. Piutang Tertua (Belum Dibayar)
  books
    .filter((b) => b.statusBayar === 'Belum Dibayar')
    .sort((a, b) => b.umurPiutang - a.umurPiutang)
    .forEach((b) => {
      const key = getKey(b);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push({
        book: b,
        reason: 'piutang',
        reasonLabel: 'Piutang',
        metricLabel: b.umurPiutang > 0 ? `Piutang ${b.umurPiutang} hr` : `Rp${Math.round(b.nilaiJasa).toLocaleString('id-ID')}`,
        priority: 4,
      });
    });

  // 5. Buku aktif menunggu paling lama (>= 7 hari di status ini)
  books
    .filter((b) => !isBookCompletedStatus(b.statusProgres, options?.statusSelesai))
    .map((b) => ({ book: b, days: computeDaysInStatus(b) }))
    .filter(({ days }) => days >= 7)
    .sort((a, b) => b.days - a.days)
    .forEach(({ book: b, days }) => {
      const key = getKey(b);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      candidates.push({
        book: b,
        reason: 'waiting',
        reasonLabel: 'Menunggu lama',
        metricLabel: `${days} hr di status ini`,
        priority: 5,
      });
    });

  return {
    items: candidates.slice(0, limit),
    totalCount: candidates.length,
  };
}

export interface RecapCompositionItem {
  label: string;
  percentage: number;
  color: string;
}

export interface PeriodRecapStats {
  bukuSelesaiCount: number;
  validHalamanCount: number;
  totalHalaman: number | null;
  validDurationCount: number;
  avgCompletionDays: number | null;
  avgRevisionsPerBook: number | null;
  busiestMonth: {
    monthKey: string;
    monthName: string;
    count: number;
  } | null;
  withinRevisionLimit: {
    percent: number;
    withinCount: number;
    totalCount: number;
  } | null;
  paketComposition: RecapCompositionItem[];
  kategoriComposition: RecapCompositionItem[];
}

const PAKET_COLORS: Record<PaketType, string> = {
  Basic: '#64748B',
  Standart: '#2F6BDE',
  Premium: '#1A9E7A',
};

const KATEGORI_COLORS = [
  '#2F6BDE',
  '#1A9E7A',
  '#6366F1',
  '#F59E0B',
  '#0EA5E9',
  '#94A3B8',
];

function computeUtcDaysBetweenIso(startIso: string, endIso: string): number | null {
  const sParts = startIso.split('-').map(Number);
  const eParts = endIso.split('-').map(Number);
  if (sParts.length !== 3 || eParts.length !== 3) return null;
  const startUtc = Date.UTC(sParts[0], sParts[1] - 1, sParts[2]);
  const endUtc = Date.UTC(eParts[0], eParts[1] - 1, eParts[2]);
  if (!Number.isFinite(startUtc) || !Number.isFinite(endUtc)) return null;
  const diffDays = Math.round((endUtc - startUtc) / 86400000);
  return diffDays >= 0 ? diffDays : null;
}

/**
 * Menghitung ringkasan agregat poster Rekap untuk periode Semester atau Tahun.
 * Memakai fungsi bersama computeSharedMonthlyMetrics, resolveBookCompletionDate,
 * dan computeBookRevisionInfo. Tidak memuat judul buku, nama orang, nominal uang,
 * nomor invoice, isi catatan, atau info akun.
 */
export function computePeriodRecapStats(
  allBooks: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: SharedAnalyticsOptions & { revisionSettings?: RevisionSettings }
): PeriodRecapStats {
  const period = normalizeToDashboardPeriod(periodInput);
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };

  const shared = computeSharedMonthlyMetrics({
    books: allBooks,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
    selectedMonth: period,
    completionOptions,
  });

  const finishedBooks = shared.bukuSelesaiBooks;
  const bukuSelesaiCount = finishedBooks.length;

  // 1. Total Halaman (hanya dari buku selesai yang memiliki halamanFinal > 0)
  let totalHalamanSum = 0;
  let validHalamanCount = 0;
  for (const book of finishedBooks) {
    if (typeof book.halamanFinal === 'number' && Number.isFinite(book.halamanFinal) && book.halamanFinal > 0) {
      totalHalamanSum += Math.round(book.halamanFinal);
      validHalamanCount++;
    }
  }
  const totalHalaman = validHalamanCount > 0 ? totalHalamanSum : null;

  // 2. Rata-rata hari dari naskah masuk (tglTerima) sampai final (resolveBookCompletionDate)
  let durationSum = 0;
  let validDurationCount = 0;
  for (const book of finishedBooks) {
    const startIso = normalizeIsoDate(book.tglTerima).value;
    const endIso = resolveBookCompletionDate(book, completionOptions);
    if (startIso && endIso) {
      const diffDays = computeUtcDaysBetweenIso(startIso, endIso);
      if (diffDays !== null) {
        durationSum += diffDays;
        validDurationCount++;
      }
    }
  }
  const avgCompletionDays =
    validDurationCount > 0
      ? Math.round((durationSum / validDurationCount) * 10) / 10
      : null;

  // 3. Rata-rata putaran koreksi & % selesai tanpa melewati batas revisi
  const logsMap = buildLogsByBookKeyMap(allBooks, options?.logs ?? []);
  const revSettings = options?.revisionSettings ?? DEFAULT_REVISION_SETTINGS;

  let totalRevisionSum = 0;
  let withinLimitCount = 0;
  const monthCounts = new Map<string, number>();
  const paketCounts = new Map<PaketType, number>();
  const kategoriCounts = new Map<string, number>();

  for (const book of finishedBooks) {
    const bookLogs = logsMap.get(getBookRevisionMapKey(book)) || [];
    const revInfo = computeBookRevisionInfo(book, bookLogs, revSettings);
    totalRevisionSum += revInfo.totalRevisi;
    if (!revInfo.exceedsLimit) {
      withinLimitCount++;
    }

    const completionDate = resolveBookCompletionDate(book, completionOptions);
    const completionMk = getIsoMonthKey(completionDate);
    if (completionMk) {
      monthCounts.set(completionMk, (monthCounts.get(completionMk) || 0) + 1);
    }

    if (PAKET_LIST.includes(book.paket)) {
      paketCounts.set(book.paket, (paketCounts.get(book.paket) || 0) + 1);
    }

    const rawKategori = String(book.kategori || '').trim() || 'Lainnya';
    kategoriCounts.set(rawKategori, (kategoriCounts.get(rawKategori) || 0) + 1);
  }

  const avgRevisionsPerBook =
    bukuSelesaiCount > 0
      ? Math.round((totalRevisionSum / bukuSelesaiCount) * 10) / 10
      : null;

  const withinRevisionLimit =
    bukuSelesaiCount > 0
      ? {
          percent: Math.round((withinLimitCount / bukuSelesaiCount) * 100),
          withinCount: withinLimitCount,
          totalCount: bukuSelesaiCount,
        }
      : null;

  // 4. Bulan tersibuk berdasarkan Tgl Selesai
  let busiestMonth: PeriodRecapStats['busiestMonth'] = null;
  if (monthCounts.size > 0) {
    const sortedMonths = Array.from(monthCounts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });
    const [topMk, topCount] = sortedMonths[0];
    const parsed = parseMonthKey(topMk);
    if (parsed && topCount > 0) {
      busiestMonth = {
        monthKey: topMk,
        monthName: MONTH_NAMES_FULL[parsed.month - 1],
        count: topCount,
      };
    }
  }

  // 5. Komposisi paket dalam persen
  const paketComposition: RecapCompositionItem[] =
    bukuSelesaiCount > 0
      ? PAKET_LIST.map((pkt) => {
          const count = paketCounts.get(pkt) || 0;
          return {
            label: pkt,
            percentage: Math.round((count / bukuSelesaiCount) * 100),
            color: PAKET_COLORS[pkt],
          };
        }).filter((item) => item.percentage > 0)
      : [];

  // 6. Komposisi bidang buku dalam persen (maksimal 5 + Lainnya agar ringkas)
  let kategoriComposition: RecapCompositionItem[] = [];
  if (bukuSelesaiCount > 0 && kategoriCounts.size > 0) {
    const sortedKat = Array.from(kategoriCounts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });

    if (sortedKat.length <= 5) {
      kategoriComposition = sortedKat.map(([label, count], idx) => ({
        label,
        percentage: Math.round((count / bukuSelesaiCount) * 100),
        color: KATEGORI_COLORS[idx % KATEGORI_COLORS.length],
      }));
    } else {
      const top5 = sortedKat.slice(0, 5);
      const restCount = sortedKat.slice(5).reduce((sum, [, c]) => sum + c, 0);
      kategoriComposition = [
        ...top5.map(([label, count], idx) => ({
          label,
          percentage: Math.round((count / bukuSelesaiCount) * 100),
          color: KATEGORI_COLORS[idx % KATEGORI_COLORS.length],
        })),
        {
          label: 'Lainnya',
          percentage: Math.round((restCount / bukuSelesaiCount) * 100),
          color: KATEGORI_COLORS[5],
        },
      ];
    }
  }

  return {
    bukuSelesaiCount,
    validHalamanCount,
    totalHalaman,
    validDurationCount,
    avgCompletionDays,
    avgRevisionsPerBook,
    busiestMonth,
    withinRevisionLimit,
    paketComposition,
    kategoriComposition,
  };
}

export interface MonthlyPagesTrendPoint {
  monthKey: string;
  label: string;
  tooltipLabel: string;
  halamanSelesai: number;
  rataRata3Bulan: number;
  bukuSelesai: number;
  bukuBerhalamanFinal: number;
}

export interface MonthlyPagesTrendResult {
  points: MonthlyPagesTrendPoint[];
  subtitle: string;
  latestPoint: MonthlyPagesTrendPoint | null;
  deltaPercentVsAvg: number | null;
}

function offsetMonthKey(monthKey: string, deltaMonths: number): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return monthKey;
  const total = parsed.year * 12 + (parsed.month - 1) + deltaMonths;
  const y = Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  return formatMonthKey(y, m);
}

/**
 * Menghitung tren bulanan jumlah halaman selesai (`halamanFinal`) dibandingkan
 * rata-rata bergerak 3 bulan terakhir (`rataRata3Bulan`), konsisten dengan
 * `isBookCompletedStatus` & `resolveBookCompletionDate`.
 */
export function computeMonthlyPagesTrendSeries(
  allBooks: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: SharedAnalyticsOptions
): MonthlyPagesTrendResult {
  const period = normalizeToDashboardPeriod(periodInput);
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };
  const dataBounds = getDashboardDataBounds(allBooks, {
    invoices: options?.invoices,
    completionOptions,
  });

  // Kelompokkan halaman selesai & jumlah buku selesai per bulan ('YYYY-MM')
  const pagesByMonth = new Map<string, number>();
  const finishedBooksByMonth = new Map<string, number>();
  const finalPagedBooksByMonth = new Map<string, number>();
  let earliestFinishedMk = '';

  for (const book of allBooks) {
    if (!isBookCompletedStatus(book.statusProgres, options?.statusSelesai)) continue;
    const completionDate = resolveBookCompletionDate(book, completionOptions);
    const mk = getIsoMonthKey(completionDate);
    if (!mk) continue;

    finishedBooksByMonth.set(mk, (finishedBooksByMonth.get(mk) || 0) + 1);
    if (
      typeof book.halamanFinal === 'number' &&
      Number.isFinite(book.halamanFinal) &&
      book.halamanFinal > 0
    ) {
      pagesByMonth.set(mk, (pagesByMonth.get(mk) || 0) + Math.round(book.halamanFinal));
      finalPagedBooksByMonth.set(mk, (finalPagedBooksByMonth.get(mk) || 0) + 1);
    }

    if (!earliestFinishedMk || mk < earliestFinishedMk) {
      earliestFinishedMk = mk;
    }
  }

  let displayStartMk = dataBounds.minMonthKey;
  let displayEndMk = dataBounds.maxMonthKey;
  let subtitle = 'Progres bulanan halaman selesai vs rata-rata 3 bulan terakhir';

  if (period.mode === 'week' || period.mode === 'month') {
    displayEndMk =
      period.mode === 'week'
        ? period.endDate.substring(0, 7)
        : getPeriodMonthBounds(period)!.endMonthKey;
    const sixMonthsAgo = offsetMonthKey(displayEndMk, -5);
    const baselineStart =
      earliestFinishedMk && earliestFinishedMk < dataBounds.minMonthKey
        ? earliestFinishedMk
        : dataBounds.minMonthKey;
    displayStartMk = sixMonthsAgo > baselineStart ? sixMonthsAgo : baselineStart;
    if (displayStartMk > displayEndMk) displayStartMk = displayEndMk;
    subtitle =
      period.mode === 'week'
        ? '6 bulan terakhir hingga minggu terpilih · basis halaman final & tgl selesai'
        : '6 bulan terakhir hingga periode terpilih · basis halaman final & tgl selesai';
  } else if (
    period.mode === 'quarter' ||
    period.mode === 'semester' ||
    period.mode === 'year'
  ) {
    const bounds = getPeriodMonthBounds(period)!;
    displayStartMk = bounds.startMonthKey;
    displayEndMk = bounds.endMonthKey;
    subtitle =
      period.mode === 'quarter'
        ? `Progres per bulan Kuartal ${period.quarter} · ${period.year} vs rata-rata 3 bulan`
        : period.mode === 'semester'
        ? `Progres per bulan Semester ${period.semester} · ${period.year} vs rata-rata 3 bulan`
        : `Progres per bulan Tahun ${period.year} vs rata-rata 3 bulan terakhir`;
  } else {
    subtitle = 'Seluruh periode · halaman selesai per bulan vs rata-rata 3 bulan terakhir';
  }

  // Hitung rata-rata bergerak 3 bulan mulai dari bulan data paling awal agar awal periode tetap akurat
  const historyStartMk =
    earliestFinishedMk && earliestFinishedMk < displayStartMk
      ? earliestFinishedMk
      : displayStartMk;
  const historyEndMk = displayEndMk >= historyStartMk ? displayEndMk : historyStartMk;
  const allMonthKeys = enumerateMonthKeys(historyStartMk, historyEndMk);

  const avg3Map = new Map<string, number>();
  for (let i = 0; i < allMonthKeys.length; i++) {
    const winStart = Math.max(0, i - 2);
    let sum = 0;
    let count = 0;
    for (let j = winStart; j <= i; j++) {
      sum += pagesByMonth.get(allMonthKeys[j]) || 0;
      count++;
    }
    avg3Map.set(allMonthKeys[i], count > 0 ? Math.round(sum / count) : 0);
  }

  const displayKeys = enumerateMonthKeys(displayStartMk, displayEndMk);
  const showShortYear =
    displayKeys.length > 12 ||
    (displayKeys.length > 0 &&
      displayKeys[0].slice(0, 4) !== displayKeys[displayKeys.length - 1].slice(0, 4));

  const points: MonthlyPagesTrendPoint[] = displayKeys.map((mk) => {
    const parsed = parseMonthKey(mk)!;
    const shortName = MONTH_NAMES_SHORT_ID[parsed.month - 1];
    const fullName = MONTH_NAMES_FULL[parsed.month - 1];
    const shortYear = String(parsed.year).slice(-2);

    return {
      monthKey: mk,
      label: showShortYear ? `${shortName} '${shortYear}` : shortName,
      tooltipLabel: `${fullName} ${parsed.year}`,
      halamanSelesai: pagesByMonth.get(mk) || 0,
      rataRata3Bulan: avg3Map.get(mk) || 0,
      bukuSelesai: finishedBooksByMonth.get(mk) || 0,
      bukuBerhalamanFinal: finalPagedBooksByMonth.get(mk) || 0,
    };
  });

  // Ambil titik terakhir yang paling relevan (bulan berjalan jika periode menyertakan bulan mendatang)
  const activePoints = points.filter((p) => p.monthKey <= dataBounds.maxMonthKey);
  const latestPoint =
    activePoints.length > 0
      ? activePoints[activePoints.length - 1]
      : points.length > 0
      ? points[points.length - 1]
      : null;

  let deltaPercentVsAvg: number | null = null;
  if (latestPoint && latestPoint.rataRata3Bulan > 0 && latestPoint.halamanSelesai > 0) {
    const pct = Math.round(
      ((latestPoint.halamanSelesai - latestPoint.rataRata3Bulan) / latestPoint.rataRata3Bulan) *
        100
    );
    deltaPercentVsAvg = pct;
  }

  return {
    points,
    subtitle,
    latestPoint,
    deltaPercentVsAvg,
  };
}

export interface MonthlyBooksTrendPoint {
  monthKey: string;
  label: string;
  tooltipLabel: string;
  bukuSelesai: number;
  rataRata3Bulan: number;
  halamanSelesai: number;
}

export interface MonthlyBooksTrendResult {
  points: MonthlyBooksTrendPoint[];
  subtitle: string;
  latestPoint: MonthlyBooksTrendPoint | null;
  totalSelesai: number;
  avgPerMonth: number;
  peakPoint: MonthlyBooksTrendPoint | null;
}

/**
 * Menghitung tren bulanan jumlah buku yang diselesaikan (`bukuSelesai`) beserta
 * rata-rata bergerak 3 bulan terakhir (`rataRata3Bulan`), konsisten dengan
 * `isBookCompletedStatus` & `resolveBookCompletionDate`.
 */
export function computeMonthlyBooksTrendSeries(
  allBooks: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: SharedAnalyticsOptions
): MonthlyBooksTrendResult {
  const period = normalizeToDashboardPeriod(periodInput);
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };
  const dataBounds = getDashboardDataBounds(allBooks, {
    invoices: options?.invoices,
    completionOptions,
  });

  const finishedBooksByMonth = new Map<string, number>();
  const pagesByMonth = new Map<string, number>();
  let earliestFinishedMk = '';

  for (const book of allBooks) {
    if (!isBookCompletedStatus(book.statusProgres, options?.statusSelesai)) continue;
    const completionDate = resolveBookCompletionDate(book, completionOptions);
    const mk = getIsoMonthKey(completionDate);
    if (!mk) continue;

    finishedBooksByMonth.set(mk, (finishedBooksByMonth.get(mk) || 0) + 1);
    if (
      typeof book.halamanFinal === 'number' &&
      Number.isFinite(book.halamanFinal) &&
      book.halamanFinal > 0
    ) {
      pagesByMonth.set(mk, (pagesByMonth.get(mk) || 0) + Math.round(book.halamanFinal));
    }

    if (!earliestFinishedMk || mk < earliestFinishedMk) {
      earliestFinishedMk = mk;
    }
  }

  let displayStartMk = dataBounds.minMonthKey;
  let displayEndMk = dataBounds.maxMonthKey;
  let subtitle = 'Jumlah buku selesai setiap bulan vs rata-rata 3 bulan terakhir';

  if (period.mode === 'week' || period.mode === 'month') {
    displayEndMk =
      period.mode === 'week'
        ? period.endDate.substring(0, 7)
        : getPeriodMonthBounds(period)!.endMonthKey;
    const sixMonthsAgo = offsetMonthKey(displayEndMk, -5);
    const baselineStart =
      earliestFinishedMk && earliestFinishedMk < dataBounds.minMonthKey
        ? earliestFinishedMk
        : dataBounds.minMonthKey;
    displayStartMk = sixMonthsAgo > baselineStart ? sixMonthsAgo : baselineStart;
    if (displayStartMk > displayEndMk) displayStartMk = displayEndMk;
    subtitle =
      period.mode === 'week'
        ? '6 bulan terakhir hingga minggu terpilih · jumlah buku selesai per bulan'
        : '6 bulan terakhir hingga periode terpilih · jumlah buku selesai per bulan';
  } else if (
    period.mode === 'quarter' ||
    period.mode === 'semester' ||
    period.mode === 'year'
  ) {
    const bounds = getPeriodMonthBounds(period)!;
    displayStartMk = bounds.startMonthKey;
    displayEndMk = bounds.endMonthKey;
    subtitle =
      period.mode === 'quarter'
        ? `Buku selesai per bulan Kuartal ${period.quarter} · ${period.year}`
        : period.mode === 'semester'
        ? `Buku selesai per bulan Semester ${period.semester} · ${period.year}`
        : `Buku selesai per bulan Tahun ${period.year}`;
  } else {
    subtitle = 'Seluruh periode · jumlah buku selesai per bulan';
  }

  const historyStartMk =
    earliestFinishedMk && earliestFinishedMk < displayStartMk
      ? earliestFinishedMk
      : displayStartMk;
  const historyEndMk = displayEndMk >= historyStartMk ? displayEndMk : historyStartMk;
  const allMonthKeys = enumerateMonthKeys(historyStartMk, historyEndMk);

  const avg3Map = new Map<string, number>();
  for (let i = 0; i < allMonthKeys.length; i++) {
    const winStart = Math.max(0, i - 2);
    let sum = 0;
    let count = 0;
    for (let j = winStart; j <= i; j++) {
      sum += finishedBooksByMonth.get(allMonthKeys[j]) || 0;
      count++;
    }
    avg3Map.set(allMonthKeys[i], count > 0 ? Math.round((sum / count) * 10) / 10 : 0);
  }

  const displayKeys = enumerateMonthKeys(displayStartMk, displayEndMk);
  const showShortYear =
    displayKeys.length > 12 ||
    (displayKeys.length > 0 &&
      displayKeys[0].slice(0, 4) !== displayKeys[displayKeys.length - 1].slice(0, 4));

  const points: MonthlyBooksTrendPoint[] = displayKeys.map((mk) => {
    const parsed = parseMonthKey(mk)!;
    const shortName = MONTH_NAMES_SHORT_ID[parsed.month - 1];
    const fullName = MONTH_NAMES_FULL[parsed.month - 1];
    const shortYear = String(parsed.year).slice(-2);

    return {
      monthKey: mk,
      label: showShortYear ? `${shortName} '${shortYear}` : shortName,
      tooltipLabel: `${fullName} ${parsed.year}`,
      bukuSelesai: finishedBooksByMonth.get(mk) || 0,
      rataRata3Bulan: avg3Map.get(mk) || 0,
      halamanSelesai: pagesByMonth.get(mk) || 0,
    };
  });

  const activePoints = points.filter((p) => p.monthKey <= dataBounds.maxMonthKey);
  const latestPoint =
    activePoints.length > 0
      ? activePoints[activePoints.length - 1]
      : points.length > 0
      ? points[points.length - 1]
      : null;

  const totalSelesai = points.reduce((sum, p) => sum + p.bukuSelesai, 0);
  const divisorMonths = activePoints.length > 0 ? activePoints.length : points.length;
  const avgPerMonth =
    divisorMonths > 0 ? Math.round((totalSelesai / divisorMonths) * 10) / 10 : 0;

  let peakPoint: MonthlyBooksTrendPoint | null = null;
  for (const p of points) {
    if (p.bukuSelesai > 0 && (!peakPoint || p.bukuSelesai > peakPoint.bukuSelesai)) {
      peakPoint = p;
    }
  }

  return {
    points,
    subtitle,
    latestPoint,
    totalSelesai,
    avgPerMonth,
    peakPoint,
  };
}

export interface MonthlyRevenueTrendPoint {
  monthKey: string;
  label: string;
  tooltipLabel: string;
  pendapatan: number;
  rataRata3Bulan: number;
  invoiceCount: number;
}

export interface MonthlyRevenueTrendResult {
  points: MonthlyRevenueTrendPoint[];
  subtitle: string;
  latestPoint: MonthlyRevenueTrendPoint | null;
  totalPendapatan: number;
  avgPerMonth: number;
  peakPoint: MonthlyRevenueTrendPoint | null;
}

/**
 * Menghitung tren pendapatan bulanan (berdasarkan invoice Lunas & tanggal dibayar)
 * beserta rata-rata bergerak 3 bulan terakhir (`rataRata3Bulan`).
 */
export function computeMonthlyRevenueTrendSeries(
  allBooks: BookJob[],
  periodInput: DashboardPeriod | string,
  options?: SharedAnalyticsOptions
): MonthlyRevenueTrendResult {
  const period = normalizeToDashboardPeriod(periodInput);
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };
  const dataBounds = getDashboardDataBounds(allBooks, {
    invoices: options?.invoices,
    completionOptions,
  });

  const sections = buildInvoiceHistorySections(allBooks, {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
  });

  const revenueByMonth = new Map<string, number>();
  const invoiceCountByMonth = new Map<string, number>();
  let earliestRevenueMk = '';

  for (const group of sections.lunas) {
    const mk = getInvoiceDibayarMonthKey(group);
    if (!mk) continue;

    revenueByMonth.set(mk, (revenueByMonth.get(mk) || 0) + (group.totalTagihan || 0));
    invoiceCountByMonth.set(mk, (invoiceCountByMonth.get(mk) || 0) + 1);

    if (!earliestRevenueMk || mk < earliestRevenueMk) {
      earliestRevenueMk = mk;
    }
  }

  let displayStartMk =
    earliestRevenueMk && earliestRevenueMk < dataBounds.minMonthKey
      ? earliestRevenueMk
      : dataBounds.minMonthKey;
  let displayEndMk = dataBounds.maxMonthKey;
  let subtitle = 'Pendapatan lunas per bulan vs rata-rata 3 bulan terakhir';

  if (period.mode === 'week' || period.mode === 'month') {
    displayEndMk =
      period.mode === 'week'
        ? period.endDate.substring(0, 7)
        : getPeriodMonthBounds(period)!.endMonthKey;
    const sixMonthsAgo = offsetMonthKey(displayEndMk, -5);
    const baselineStart =
      earliestRevenueMk && earliestRevenueMk < dataBounds.minMonthKey
        ? earliestRevenueMk
        : dataBounds.minMonthKey;
    displayStartMk = sixMonthsAgo > baselineStart ? sixMonthsAgo : baselineStart;
    if (displayStartMk > displayEndMk) displayStartMk = displayEndMk;
    subtitle =
      period.mode === 'week'
        ? '6 bulan terakhir hingga minggu terpilih · basis invoice lunas'
        : '6 bulan terakhir hingga periode terpilih · basis invoice lunas';
  } else if (
    period.mode === 'quarter' ||
    period.mode === 'semester' ||
    period.mode === 'year'
  ) {
    const bounds = getPeriodMonthBounds(period)!;
    displayStartMk = bounds.startMonthKey;
    displayEndMk = bounds.endMonthKey;
    subtitle =
      period.mode === 'quarter'
        ? `Pendapatan lunas per bulan Kuartal ${period.quarter} · ${period.year}`
        : period.mode === 'semester'
        ? `Pendapatan lunas per bulan Semester ${period.semester} · ${period.year}`
        : `Pendapatan lunas per bulan Tahun ${period.year}`;
  } else {
    subtitle = 'Seluruh periode · tren pendapatan lunas per bulan';
  }

  const historyStartMk =
    earliestRevenueMk && earliestRevenueMk < displayStartMk
      ? earliestRevenueMk
      : displayStartMk;
  const historyEndMk = displayEndMk >= historyStartMk ? displayEndMk : historyStartMk;
  const allMonthKeys = enumerateMonthKeys(historyStartMk, historyEndMk);

  const avg3Map = new Map<string, number>();
  for (let i = 0; i < allMonthKeys.length; i++) {
    const winStart = Math.max(0, i - 2);
    let sum = 0;
    let count = 0;
    for (let j = winStart; j <= i; j++) {
      sum += revenueByMonth.get(allMonthKeys[j]) || 0;
      count++;
    }
    avg3Map.set(allMonthKeys[i], count > 0 ? Math.round(sum / count) : 0);
  }

  const displayKeys = enumerateMonthKeys(displayStartMk, displayEndMk);
  const showShortYear =
    displayKeys.length > 12 ||
    (displayKeys.length > 0 &&
      displayKeys[0].slice(0, 4) !== displayKeys[displayKeys.length - 1].slice(0, 4));

  const points: MonthlyRevenueTrendPoint[] = displayKeys.map((mk) => {
    const parsed = parseMonthKey(mk)!;
    const shortName = MONTH_NAMES_SHORT_ID[parsed.month - 1];
    const fullName = MONTH_NAMES_FULL[parsed.month - 1];
    const shortYear = String(parsed.year).slice(-2);

    return {
      monthKey: mk,
      label: showShortYear ? `${shortName} '${shortYear}` : shortName,
      tooltipLabel: `${fullName} ${parsed.year}`,
      pendapatan: revenueByMonth.get(mk) || 0,
      rataRata3Bulan: avg3Map.get(mk) || 0,
      invoiceCount: invoiceCountByMonth.get(mk) || 0,
    };
  });

  const activePoints = points.filter((p) => p.monthKey <= dataBounds.maxMonthKey);
  const latestPoint =
    activePoints.length > 0
      ? activePoints[activePoints.length - 1]
      : points.length > 0
      ? points[points.length - 1]
      : null;

  const totalPendapatan = points.reduce((sum, p) => sum + p.pendapatan, 0);
  const divisorMonths = activePoints.length > 0 ? activePoints.length : points.length;
  const avgPerMonth = divisorMonths > 0 ? Math.round(totalPendapatan / divisorMonths) : 0;

  let peakPoint: MonthlyRevenueTrendPoint | null = null;
  for (const p of points) {
    if (p.pendapatan > 0 && (!peakPoint || p.pendapatan > peakPoint.pendapatan)) {
      peakPoint = p;
    }
  }

  return {
    points,
    subtitle,
    latestPoint,
    totalPendapatan,
    avgPerMonth,
    peakPoint,
  };
}

export function hasBookPublishedIsbn(book: Pick<BookJob, 'statusIsbn' | 'isbn'>): boolean {
  const cleanIsbn = String(book.isbn || '').trim();
  const hasValidIsbnText =
    cleanIsbn.length >= 4 &&
    cleanIsbn !== '-' &&
    cleanIsbn.toLowerCase() !== 'belum' &&
    cleanIsbn.toLowerCase() !== 'belum ada';
  return book.statusIsbn === 'ISBN Terbit' || (!book.statusIsbn && hasValidIsbnText);
}

export interface CurrentMonthSummaryCardsData {
  currentMonthKey: string;
  currentMonthLabel: string;
  pendapatanBulanIni: number;
  pendapatanInvoiceCount: number;
  pendapatanDelta: number | null;
  selesaiBulanIni: number;
  selesaiDelta: number | null;
  avgCompletionDays: number | null;
  avgCompletionScope: 'month' | 'all' | 'none';
  avgCompletionSampleCount: number;
}

/**
 * Menghitung 3 kartu ringkasan atas Dashboard untuk bulan berjalan:
 * 1. Total pendapatan bulan berjalan (invoice Lunas berdasarkan tglDibayar)
 * 2. Jumlah buku selesai bulan ini (berdasarkan resolveBookCompletionDate)
 * 3. Rata-rata durasi penyelesaian buku (tglTerima -> tgl selesai);
 *    memakai sampel bulan ini bila tersedia, atau keseluruhan buku selesai bila bulan ini belum ada.
 */
export function computeCurrentMonthSummaryCards(
  allBooks: BookJob[],
  options?: SharedAnalyticsOptions
): CurrentMonthSummaryCardsData {
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };
  const dataBounds = getDashboardDataBounds(allBooks, {
    invoices: options?.invoices,
    completionOptions,
  });
  const currentMonthKey = dataBounds.currentMonthKey;
  const parsedCurrent = parseMonthKey(currentMonthKey);
  const currentMonthLabel = parsedCurrent
    ? `${MONTH_NAMES_FULL[parsedCurrent.month - 1]} ${parsedCurrent.year}`
    : currentMonthKey;

  const currentShared = computeSharedMonthlyMetrics({
    books: allBooks,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
    selectedMonth: currentMonthKey,
    completionOptions,
  });

  const prevMonthKey = offsetMonthKey(currentMonthKey, -1);
  const prevShared = computeSharedMonthlyMetrics({
    books: allBooks,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
    selectedMonth: prevMonthKey,
    completionOptions,
    sections: currentShared.sections,
  });

  const pendapatanBulanIni = currentShared.dibayarNominal;
  const pendapatanInvoiceCount = currentShared.dibayarInvoiceCount;
  const pendapatanDelta = calcDelta(pendapatanBulanIni, prevShared.dibayarNominal);

  const selesaiBulanIni = currentShared.bukuSelesaiCount;
  const selesaiDelta = calcDelta(selesaiBulanIni, prevShared.bukuSelesaiCount);

  const computeAverageDuration = (targetBooks: readonly BookJob[]) => {
    let totalDays = 0;
    let validCount = 0;
    for (const book of targetBooks) {
      const startIso = normalizeIsoDate(book.tglTerima).value;
      const endIso = resolveBookCompletionDate(book, completionOptions);
      if (startIso && endIso) {
        const diffDays = computeUtcDaysBetweenIso(startIso, endIso);
        if (diffDays !== null) {
          totalDays += diffDays;
          validCount++;
        }
      }
    }
    return {
      avgDays: validCount > 0 ? Math.round((totalDays / validCount) * 10) / 10 : null,
      validCount,
    };
  };

  const monthDuration = computeAverageDuration(currentShared.bukuSelesaiBooks);
  let avgCompletionDays: number | null = monthDuration.avgDays;
  let avgCompletionScope: CurrentMonthSummaryCardsData['avgCompletionScope'] =
    monthDuration.validCount > 0 ? 'month' : 'none';
  let avgCompletionSampleCount = monthDuration.validCount;

  if (avgCompletionScope === 'none') {
    const allFinishedBooks = allBooks.filter((b) =>
      isBookCompletedStatus(b.statusProgres, options?.statusSelesai)
    );
    const allDuration = computeAverageDuration(allFinishedBooks);
    if (allDuration.validCount > 0) {
      avgCompletionDays = allDuration.avgDays;
      avgCompletionScope = 'all';
      avgCompletionSampleCount = allDuration.validCount;
    }
  }

  return {
    currentMonthKey,
    currentMonthLabel,
    pendapatanBulanIni,
    pendapatanInvoiceCount,
    pendapatanDelta,
    selesaiBulanIni,
    selesaiDelta,
    avgCompletionDays,
    avgCompletionScope,
    avgCompletionSampleCount,
  };
}

export interface PriorityDeadlineBookItem {
  book: BookJob;
  hasPublishedIsbn: boolean;
  isbnNumber: string | null;
  estimatedDeadlineIso: string | null;
  daysRemaining: number | null;
  elapsedDays: number | null;
}

export interface PriorityDeadlinesResult {
  items: PriorityDeadlineBookItem[];
  totalEligibleCount: number;
  isbnReadyCount: number;
  estimatedAvgDays: number;
  isAvgFromData: boolean;
  avgSampleCount: number;
}

function computeSignedUtcDaysDiff(fromIso: string, toIso: string): number | null {
  const fParts = fromIso.split('-').map(Number);
  const tParts = toIso.split('-').map(Number);
  if (fParts.length !== 3 || tParts.length !== 3) return null;
  const fromUtc = Date.UTC(fParts[0], fParts[1] - 1, fParts[2]);
  const toUtc = Date.UTC(tParts[0], tParts[1] - 1, tParts[2]);
  if (!Number.isFinite(fromUtc) || !Number.isFinite(toUtc)) return null;
  return Math.round((toUtc - fromUtc) / 86400000);
}

/**
 * Mengambil maksimal `limit` (bawaan 3) buku aktif (belum masuk progres Selesai)
 * untuk diprioritaskan berdasarkan:
 * 1. Buku yang sudah memiliki ISBN Terbit namun belum selesai
 * 2. Estimasi tenggat waktu terdekat (tglTerima + rata-rata durasi penyelesaian buku)
 */
export function computePriorityDeadlineBooks(
  allBooks: BookJob[],
  limit = 3,
  options?: SharedAnalyticsOptions
): PriorityDeadlinesResult {
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };

  // Hitung rata-rata durasi penyelesaian dari seluruh buku selesai yang valid
  let totalDurationDays = 0;
  let avgSampleCount = 0;
  for (const book of allBooks) {
    if (!isBookCompletedStatus(book.statusProgres, options?.statusSelesai)) continue;
    const startIso = normalizeIsoDate(book.tglTerima).value;
    const endIso = resolveBookCompletionDate(book, completionOptions);
    if (startIso && endIso) {
      const diff = computeUtcDaysBetweenIso(startIso, endIso);
      if (diff !== null) {
        totalDurationDays += diff;
        avgSampleCount++;
      }
    }
  }

  const isAvgFromData = avgSampleCount > 0;
  const estimatedAvgDays = isAvgFromData
    ? Math.max(1, Math.round(totalDurationDays / avgSampleCount))
    : 14;

  const todayIso = getTodayIsoDate();
  const candidates: PriorityDeadlineBookItem[] = [];
  let isbnReadyCount = 0;

  for (const book of allBooks) {
    if (isBookCompletedStatus(book.statusProgres, options?.statusSelesai)) continue;

    const cleanIsbn = String(book.isbn || '').trim();
    const hasValidIsbnText =
      cleanIsbn.length >= 4 &&
      cleanIsbn !== '-' &&
      cleanIsbn.toLowerCase() !== 'belum' &&
      cleanIsbn.toLowerCase() !== 'belum ada';
    const hasPublishedIsbn = hasBookPublishedIsbn(book);

    if (hasPublishedIsbn) {
      isbnReadyCount++;
    }

    const startIso = normalizeIsoDate(book.tglTerima).value;
    const estimatedDeadlineIso = startIso
      ? addDaysToIsoDate(startIso, estimatedAvgDays)
      : null;
    const daysRemaining = estimatedDeadlineIso
      ? computeSignedUtcDaysDiff(todayIso, estimatedDeadlineIso)
      : null;
    const elapsedDays = startIso ? computeSignedUtcDaysDiff(startIso, todayIso) : null;

    if (!hasPublishedIsbn && estimatedDeadlineIso === null) {
      continue;
    }

    candidates.push({
      book,
      hasPublishedIsbn,
      isbnNumber: hasValidIsbnText ? cleanIsbn : null,
      estimatedDeadlineIso,
      daysRemaining,
      elapsedDays,
    });
  }

  // Urutkan prioritas:
  // 1. Buku dengan ISBN Terbit (belum selesai) diutamakan, diurutkan dari tenggat terdekat
  // 2. Buku dengan estimasi tenggat terdekat / paling mendesak (daysRemaining terkecil)
  candidates.sort((a, b) => {
    if (a.hasPublishedIsbn !== b.hasPublishedIsbn) {
      return a.hasPublishedIsbn ? -1 : 1;
    }
    const aDays = a.daysRemaining ?? Number.POSITIVE_INFINITY;
    const bDays = b.daysRemaining ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return (a.book.no || 0) - (b.book.no || 0);
  });

  return {
    items: candidates.slice(0, Math.max(1, limit)),
    totalEligibleCount: candidates.length,
    isbnReadyCount,
    estimatedAvgDays,
    isAvgFromData,
    avgSampleCount,
  };
}



