import { BookJob, InvoiceRecord, StatusProgresType, PaketType } from '../types';
import { StatusGroupKey, resolveStatusGroup } from '../config/masterData';
import { computeDaysInStatus } from './bookHelpers';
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
 * Mengambil buku yang relevan dengan bulan yang dipilih.
 * Jika 'all', semua buku dikembalikan.
 * Jika bulan spesifik, buku yang masuk pada bulan tersebut atau selesai (Tgl Selesai) pada bulan tersebut.
 */
export function filterBooksByMonth(
  books: BookJob[],
  monthKey: string,
  options?: CompletionDateResolveOptions
): BookJob[] {
  if (monthKey === 'all') return books;
  return books.filter((b) => {
    const terimaMonth = getBookMasukMonthKey(b);
    const selesaiMonth = getBookSelesaiMonthKey(b, options);
    return terimaMonth === monthKey || selesaiMonth === monthKey;
  });
}

export interface DashboardMetrics {
  bukuMasuk: number;
  bukuMasukDelta: number | null; // % perubahan dibanding bulan lalu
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
 * Mengembalikan null bila tidak ada pembanding yang valid (previous === 0) atau selisih 0%.
 */
function calcDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return null;
  return pct;
}

/**
 * Menghitung 6 metrik utama untuk bulan yang dipilih menggunakan fungsi bersama computeSharedMonthlyMetrics
 */
export function computeDashboardMetrics(
  allBooks: BookJob[],
  currentMonthKey: string,
  options?: SharedAnalyticsOptions
): DashboardMetrics {
  const isAll = currentMonthKey === 'all';
  const completionOptions: CompletionDateResolveOptions = {
    activity: options?.activity,
    logs: options?.logs,
    statusSelesai: options?.statusSelesai,
  };

  const shared = computeSharedMonthlyMetrics({
    books: allBooks,
    invoices: options?.invoices,
    legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
    selectedMonth: currentMonthKey,
    completionOptions,
  });

  // Buku Masuk (berdasarkan tanggal naskah masuk / tglTerima)
  const bukuMasuk = shared.bukuMasukCount;

  // Masih Aktif (status belum Selesai/Finish, diterima s.d. bulan terpilih)
  const masihAktif = isAll
    ? allBooks.filter((b) => !isBookCompletedStatus(b.statusProgres, options?.statusSelesai)).length
    : allBooks.filter((b) => {
        const tMonth = getBookMasukMonthKey(b);
        return (
          !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
          !!tMonth &&
          tMonth <= currentMonthKey
        );
      }).length;

  const ditagihNominal = shared.ditagihNominal;
  const dibayarNominal = shared.dibayarNominal;
  const belumDitagihCount = shared.belumDitagihCount;
  const belumDitagihNominal = shared.belumDitagihNominal;
  const siapDitagihCount = shared.siapDitagihCount;
  const siapDitagihNominal = shared.siapDitagihNominal;
  const selesaiCount = shared.bukuSelesaiCount;

  // Hitung perbandingan dengan bulan lalu jika memilih bulan spesifik
  let bukuMasukDelta: number | null = null;
  let masihAktifDelta: number | null = null;
  let ditagihDelta: number | null = null;
  let dibayarDelta: number | null = null;
  let belumDitagihDelta: number | null = null;
  let siapDitagihDelta: number | null = null;

  if (!isAll) {
    const months = getAvailableMonths(allBooks, options);
    const curIdx = months.findIndex((m) => m.key === currentMonthKey);
    if (curIdx > 0) {
      const prevKey = months[curIdx - 1].key;
      const prevShared = computeSharedMonthlyMetrics({
        books: allBooks,
        invoices: options?.invoices,
        legacyInvoiceTglKirim: options?.legacyInvoiceTglKirim,
        selectedMonth: prevKey,
        completionOptions,
        sections: shared.sections,
      });

      const prevActive = allBooks.filter((b) => {
        const tMonth = getBookMasukMonthKey(b);
        return (
          !isBookCompletedStatus(b.statusProgres, options?.statusSelesai) &&
          !!tMonth &&
          tMonth <= prevKey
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
 * Data per minggu untuk grafik batang: Buku Masuk vs Buku Selesai Layout
 */
export interface WeeklyDataPoint {
  label: string; // e.g. "Minggu 1", "Minggu 2"
  masuk: number;
  selesai: number;
}

export function computeWeeklyComparison(
  books: BookJob[],
  monthKey: string,
  options?: CompletionDateResolveOptions
): WeeklyDataPoint[] {
  const weeks: WeeklyDataPoint[] = [
    { label: 'Minggu 1 (1-7)', masuk: 0, selesai: 0 },
    { label: 'Minggu 2 (8-14)', masuk: 0, selesai: 0 },
    { label: 'Minggu 3 (15-21)', masuk: 0, selesai: 0 },
    { label: 'Minggu 4+ (22+)', masuk: 0, selesai: 0 },
  ];

  books.forEach((b) => {
    // Buku Masuk (tglTerima)
    const masukMonth = getBookMasukMonthKey(b);
    if (b.tglTerima && masukMonth) {
      if (monthKey === 'all' || masukMonth === monthKey) {
        const day = parseInt(b.tglTerima.substring(8, 10), 10);
        if (day <= 7) weeks[0].masuk++;
        else if (day <= 14) weeks[1].masuk++;
        else if (day <= 21) weeks[2].masuk++;
        else weeks[3].masuk++;
      }
    }

    // Buku Selesai (resolveBookCompletionDate untuk buku berstatus Selesai/Finish)
    if (isBookCompletedStatus(b.statusProgres, options?.statusSelesai)) {
      const completionDate = resolveBookCompletionDate(b, options);
      const selesaiMonth = getIsoMonthKey(completionDate);
      if (completionDate && selesaiMonth && (monthKey === 'all' || selesaiMonth === monthKey)) {
        const day = parseInt(completionDate.substring(8, 10), 10);
        if (day <= 7) weeks[0].selesai++;
        else if (day <= 14) weeks[1].selesai++;
        else if (day <= 21) weeks[2].selesai++;
        else weeks[3].selesai++;
      }
    }
  });

  return weeks;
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
