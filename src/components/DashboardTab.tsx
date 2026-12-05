import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  BookPlus,
  Clock,
  Receipt,
  CheckCircle2,
  AlertCircle,
  Coins,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
  Activity,
  Eye,
  EyeOff,
} from 'lucide-react';
import { ActivityEntry, BookJob, BookLog, InvoiceRecord, KeuanganSubTab, RevisionSettings, StatusProgresType, TabType } from '../types';
import {
  computeDashboardMetrics,
  computeMonthlyPagesTrendSeries,
  computePeriodActivitySeries,
  computePeriodRecapStats,
  computeStatusDistribution,
  computeAttentionItems,
  filterBooksByPeriod,
  SharedAnalyticsOptions,
} from '../utils/analytics';
import {
  DashboardPeriod,
  DashboardPeriodMode,
  canStepDashboardPeriodNext,
  canStepDashboardPeriodPrev,
  clampDashboardPeriod,
  formatDashboardPeriodLabel,
  formatDashboardPeriodShortTitle,
  getDashboardDataBounds,
  getEffectiveTargetMonthsCount,
  getNextDashboardPeriod,
  getPreviousDashboardPeriod,
  switchDashboardPeriodMode,
} from '../utils/dashboardPeriod';
import {
  formatLogDateShort,
  formatRupiah,
  formatRupiahShort,
  getStatusProgresConfig,
} from '../utils/formatters';
import { buildCombinedStatusList } from '../utils/bookHelpers';
import { isBookCompletedStatus } from '../utils/invoiceHistoryHelpers';
import {
  DEFAULT_REVISION_SETTINGS,
  buildLogsByBookKeyMap,
  computeBookRevisionInfo,
  getBookRevisionMapKey,
} from '../utils/revisionHelpers';
import { StatusGroupKey } from '../config/masterData';
import {
  DEFAULT_BATAS_HARI_STUCK,
  buildStuckEvaluationMap,
  normalizeBatasHariStuck,
} from '../utils/stuckHelpers';
import {
  TargetGauge,
  WeeklyBarChart,
  StatusDonutChart,
  ProductionTrendChart,
} from './DashboardCharts';
import { DashboardRecapPoster } from './DashboardRecapPoster';
import { StuckBadge } from './StuckBadge';
import { StuckFollowUpModal } from './StuckFollowUpModal';

interface DashboardTabProps {
  books: BookJob[];
  invoices?: InvoiceRecord[];
  legacyInvoiceTglKirim?: Record<string, string>;
  logs?: BookLog[];
  activity?: ActivityEntry[];
  customStatuses?: string[];
  statusGroupOverrides?: Record<string, StatusGroupKey>;
  statusSelesai?: string;
  batasHariStuck?: number;
  revisionSettings?: RevisionSettings;
  selectedPeriod: DashboardPeriod;
  onPeriodChange: (period: DashboardPeriod) => void;
  monthlyTarget: number;
  onTabChange: (tab: TabType) => void;
  onOpenLogBaru?: () => void;
  onOpenRevisionLimitBooks?: () => void;
  onOpenStuckBooks?: () => void;
  onOpenLegacyInvoiceModal?: () => void;
  onNavigateKeuangan?: (subTab: KeuanganSubTab) => void;
  onOpenSettings: () => void;
  onFilterStatusFromChart?: (status: string) => void;
  onSelectBook?: (book: BookJob) => void;
  onQuickStatusChange?: (book: BookJob, nextStatus: StatusProgresType) => void;
  onFollowUpBook?: (book: BookJob, reason: string) => Promise<boolean> | boolean;
  hideNominals?: boolean;
  onToggleHideNominals?: () => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  books,
  invoices = [],
  legacyInvoiceTglKirim = {},
  logs = [],
  activity = [],
  customStatuses = [],
  statusGroupOverrides = {},
  statusSelesai,
  batasHariStuck = DEFAULT_BATAS_HARI_STUCK,
  revisionSettings = DEFAULT_REVISION_SETTINGS,
  selectedPeriod,
  onPeriodChange,
  monthlyTarget,
  onTabChange,
  onOpenLogBaru,
  onOpenRevisionLimitBooks,
  onOpenStuckBooks,
  onOpenLegacyInvoiceModal,
  onNavigateKeuangan,
  onOpenSettings,
  onFilterStatusFromChart,
  onSelectBook,
  onQuickStatusChange,
  onFollowUpBook,
  hideNominals: hideNominalsProp,
  onToggleHideNominals,
}) => {
  const [localHideNominals, setLocalHideNominals] = useState<boolean>(true);
  const [showOperationalDetails, setShowOperationalDetails] = useState<boolean>(false);
  const [followUpModalBook, setFollowUpModalBook] = useState<BookJob | null>(null);
  const hideNominals = hideNominalsProp ?? localHideNominals;
  const handleToggleHideNominals =
    onToggleHideNominals ?? (() => setLocalHideNominals((prev) => !prev));
  const resolvedStuckThreshold = normalizeBatasHariStuck(batasHariStuck);
  const sharedOptions: SharedAnalyticsOptions = {
    invoices,
    legacyInvoiceTglKirim,
    activity,
    logs,
    statusSelesai,
    statusGroupOverrides,
    batasHariStuck: resolvedStuckThreshold,
  };
  const dataBounds = getDashboardDataBounds(books, {
    invoices,
    completionOptions: sharedOptions,
  });
  const activePeriod = clampDashboardPeriod(selectedPeriod, dataBounds);
  const isRecapPeriod = activePeriod.mode === 'year' || activePeriod.mode === 'semester';
  const metrics = computeDashboardMetrics(books, activePeriod, sharedOptions);
  const activitySeries = computePeriodActivitySeries(books, activePeriod, sharedOptions);
  const pagesTrend = computeMonthlyPagesTrendSeries(books, activePeriod, sharedOptions);
  const recapStats = isRecapPeriod
    ? computePeriodRecapStats(books, activePeriod, {
        ...sharedOptions,
        revisionSettings,
      })
    : null;
  const statusDistribution = computeStatusDistribution(
    filterBooksByPeriod(books, activePeriod, sharedOptions)
  );
  const availableStatuses = buildCombinedStatusList(customStatuses);
  const newLogs = logs
    .filter((l) => l.status === 'Baru')
    .sort((a, b) => {
      const score = (l: BookLog) => {
        let s = 0;
        if (l.dari === 'Penerbit' || l.dari === 'Penulis') s += 2;
        if (l.jenis === 'Masalah') s += 3;
        return s;
      };
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return (b.tanggal || '').localeCompare(a.tanggal || '');
    });
  const bookMapById = new Map<string, BookJob>();
  books.forEach((b) => {
    if (b.id) bookMapById.set(b.id, b);
  });

  const attention = computeAttentionItems(books, 5, sharedOptions);

  const stuckSummary = React.useMemo(() => {
    const map = buildStuckEvaluationMap(books, {
      logs,
      activity,
      statusSelesai,
      statusGroupOverrides,
      batasHariStuck: resolvedStuckThreshold,
    });
    let total = 0;
    let maxDays = 0;
    map.forEach((ev) => {
      if (ev.isStuck) {
        total++;
        if (ev.inactiveDays > maxDays) maxDays = ev.inactiveDays;
      }
    });
    return { total, maxDays };
  }, [books, logs, activity, statusSelesai, statusGroupOverrides, resolvedStuckThreshold]);

  const revisionLimitSummary = React.useMemo(() => {
    const logsMap = buildLogsByBookKeyMap(books, logs);
    let total = 0;
    let exceeds = 0;
    let atLimit = 0;
    for (const book of books) {
      if (isBookCompletedStatus(book.statusProgres, statusSelesai)) continue;
      const bookLogs = logsMap.get(getBookRevisionMapKey(book)) || [];
      const info = computeBookRevisionInfo(book, bookLogs, revisionSettings);
      if (info.atOrOverLimit) {
        total++;
        if (info.exceedsLimit) exceeds++;
        else atLimit++;
      }
    }
    return { total, exceeds, atLimit };
  }, [books, logs, statusSelesai, revisionSettings]);

  // Navigasi periode (Bulan | Semester | Tahun | Semua)
  const isAll = activePeriod.mode === 'all';
  const currentPeriodLabel = formatDashboardPeriodLabel(activePeriod);
  const targetMonthsInPeriod = getEffectiveTargetMonthsCount(
    activePeriod,
    dataBounds.currentMonthKey
  );
  const canPrevPeriod = canStepDashboardPeriodPrev(activePeriod, dataBounds);
  const canNextPeriod = canStepDashboardPeriodNext(activePeriod, dataBounds);

  const handlePrevPeriod = () => {
    if (!canPrevPeriod) return;
    const prev = getPreviousDashboardPeriod(activePeriod);
    if (prev) onPeriodChange(clampDashboardPeriod(prev, dataBounds));
  };

  const handleNextPeriod = () => {
    if (!canNextPeriod) return;
    const next = getNextDashboardPeriod(activePeriod);
    if (next) onPeriodChange(clampDashboardPeriod(next, dataBounds));
  };

  const handleSwitchMode = (nextMode: DashboardPeriodMode) => {
    if (nextMode === 'year' || nextMode === 'semester') {
      setShowOperationalDetails(false);
    }
    onPeriodChange(switchDashboardPeriodMode(activePeriod, nextMode, dataBounds));
  };

  // Render badge delta HANYA bila ada perbandingan valid (tidak pernah menampilkan 0%)
  const renderDeltaBadge = (delta: number | null) => {
    if (isAll || delta === null || delta === 0) return null;

    if (delta > 0) {
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#1A9E7A] bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded-md tabular-nums shrink-0">
          <TrendingUp className="w-2.5 h-2.5" />
          <span>+{delta}%</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#E5484D] bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 rounded-md tabular-nums shrink-0">
        <TrendingDown className="w-2.5 h-2.5" />
        <span>{delta}%</span>
      </span>
    );
  };

  const goToBukuFilter = (filterKey: string) => {
    onFilterStatusFromChart?.(filterKey);
    onTabChange('buku');
  };

  const goToKeuangan = (subTab: KeuanganSubTab) => {
    if (onNavigateKeuangan) {
      onNavigateKeuangan(subTab);
    } else {
      onTabChange('keuangan');
    }
  };

  const displayNominal = (amount: number, short = false) =>
    hideNominals ? 'Rp •••' : short ? formatRupiahShort(amount) : formatRupiah(amount);

  const renderAttentionMetric = (label: string) =>
    hideNominals && label.startsWith('Rp') ? 'Rp •••' : label;

  return (
    <div className="space-y-5">
      {/* 1. Header & Pemilih Periode Segmented (Bulan | Semester | Tahun | Semua) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ringkasan {books.length} proyek buku · {currentPeriodLabel}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-end gap-2">
          {/* Segmented Mode Selector: Mingguan | Bulan | Kuartal | Semester | Tahun | Semua */}
          <div
            role="group"
            aria-label="Pilih rentang waktu"
            className="inline-flex flex-wrap items-center bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 p-1 rounded-xl gap-0.5 self-start sm:self-auto max-w-full"
          >
            {(
              [
                { mode: 'week', label: 'Minggu' },
                { mode: 'month', label: 'Bulan' },
                { mode: 'quarter', label: 'Kuartal' },
                { mode: 'semester', label: 'Semester' },
                { mode: 'year', label: 'Tahun' },
              ] as const
            ).map((opt) => {
              const active = activePeriod.mode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => handleSwitchMode(opt.mode)}
                  aria-pressed={active}
                  className={`min-h-[34px] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-lg transition-colors duration-150 whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-[#2F6BDE] dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => handleSwitchMode('all')}
              aria-pressed={isAll}
              className={`min-h-[30px] px-2 py-0.5 ml-0.5 text-[11px] font-semibold rounded-lg transition-colors duration-150 whitespace-nowrap ${
                isAll
                  ? 'bg-[#2F6BDE] text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Semua
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Prev / Label / Next */}
            <div className="flex items-center flex-1 sm:flex-initial justify-between bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-1 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <button
                type="button"
                onClick={handlePrevPeriod}
                disabled={!canPrevPeriod}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors duration-150 motion-reduce:transition-none"
                title="Periode sebelumnya"
                aria-label="Periode sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap text-center min-w-[130px]">
                {currentPeriodLabel}
              </span>
              <button
                type="button"
                onClick={handleNextPeriod}
                disabled={!canNextPeriod}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors duration-150 motion-reduce:transition-none"
                title="Periode berikutnya"
                aria-label="Periode berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleHideNominals}
              aria-pressed={hideNominals}
              aria-label={hideNominals ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
              title={hideNominals ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
              className="min-w-[44px] min-h-[44px] sm:min-h-[38px] px-2.5 md:px-3 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 text-xs font-bold shrink-0 transition-colors duration-150 motion-reduce:transition-none shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              {hideNominals ? (
                <>
                  <EyeOff className="w-4 h-4" />
                  <span className="hidden md:inline">Tampilkan</span>
                </>
              ) : (
                <>
                  <Eye className="w-4 h-4 text-[#2F6BDE] dark:text-blue-400" />
                  <span className="hidden md:inline">Sembunyikan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Blok Poster Rekap Khusus Periode Tahun & Semester (siap screenshot media sosial) */}
      {isRecapPeriod && recapStats && (activePeriod.mode === 'year' || activePeriod.mode === 'semester') && (
        <div className="space-y-4">
          <DashboardRecapPoster
            period={activePeriod}
            stats={recapStats}
            activitySeries={activitySeries}
          />

          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setShowOperationalDetails((prev) => !prev)}
              aria-expanded={showOperationalDetails}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 transition-colors duration-150 motion-reduce:transition-none shadow-[0_1px_2px_rgba(15,23,42,0.03)] whitespace-nowrap"
            >
              {showOperationalDetails ? (
                <>
                  <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>Sembunyikan detail operasional</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>Tampilkan detail operasional</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Detail Operasional (selalu tampil di Bulan/Semua; di Tahun/Semester disembunyikan di balik tombol) */}
      {(!isRecapPeriod || showOperationalDetails) && (
        <div className="space-y-5">
      {/* 2. Strip 6 KPI Ringkas & Dapat Diketuk */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {/* KPI 1: Buku Masuk */}
        <button
          type="button"
          onClick={() => goToBukuFilter('Semua')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 min-h-[98px] border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-blue-300 dark:hover:border-blue-800 transition-colors duration-150 motion-reduce:transition-none flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <BookPlus className="w-3.5 h-3.5 text-[#2F6BDE] shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Buku Masuk
              </span>
            </div>
            {renderDeltaBadge(metrics.bukuMasukDelta)}
          </div>
          <div className="mt-1">
            <div className="flex items-baseline gap-1">
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
                {metrics.bukuMasuk}
              </span>
              <span className="text-[11px] text-slate-400 font-medium">judul</span>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block leading-snug mt-0.5">
              berdasarkan tgl naskah masuk
            </span>
          </div>
        </button>

        {/* KPI 2: Masih Aktif */}
        <button
          type="button"
          onClick={() => goToBukuFilter('Masih Aktif')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 min-h-[98px] border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-amber-300 dark:hover:border-amber-800 transition-colors duration-150 motion-reduce:transition-none flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <Clock className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Masih Aktif
              </span>
            </div>
            {renderDeltaBadge(metrics.masihAktifDelta)}
          </div>
          <div className="mt-1">
            <div className="flex items-baseline gap-1">
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
                {metrics.masihAktif}
              </span>
              <span className="text-[11px] text-slate-400 font-medium">proses</span>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block leading-snug mt-0.5">
              {isAll
                ? 'berdasarkan status aktif'
                : activePeriod.mode === 'week'
                ? 'tgl masuk s.d. akhir minggu'
                : activePeriod.mode === 'month'
                ? 'tgl masuk s.d. bulan ini'
                : 'tgl masuk s.d. akhir periode'}
            </span>
          </div>
        </button>

        {/* KPI 3: Ditagih (Invoice) */}
        <button
          type="button"
          onClick={() => goToKeuangan('riwayat')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 min-h-[98px] border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-purple-300 dark:hover:border-purple-800 transition-colors duration-150 motion-reduce:transition-none flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <Receipt className="w-3.5 h-3.5 text-purple-600 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Ditagih
              </span>
            </div>
            {renderDeltaBadge(metrics.ditagihDelta)}
          </div>
          <div className="min-w-0 w-full mt-1">
            <span className="sm:hidden text-lg font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white block truncate">
              {displayNominal(metrics.ditagihNominal, true)}
            </span>
            <span className="hidden sm:block text-sm lg:text-[15px] font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white truncate">
              {displayNominal(metrics.ditagihNominal)}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block leading-snug mt-0.5">
              berdasarkan tgl invoice
            </span>
          </div>
        </button>

        {/* KPI 4: Dibayar (Lunas) */}
        <button
          type="button"
          onClick={() => goToKeuangan('riwayat')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 min-h-[98px] border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors duration-150 motion-reduce:transition-none flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#1A9E7A] shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Dibayar
              </span>
            </div>
            {renderDeltaBadge(metrics.dibayarDelta)}
          </div>
          <div className="min-w-0 w-full mt-1">
            <span className="sm:hidden text-lg font-extrabold tracking-tight tabular-nums text-[#1A9E7A] dark:text-emerald-400 block truncate">
              {displayNominal(metrics.dibayarNominal, true)}
            </span>
            <span className="hidden sm:block text-sm lg:text-[15px] font-extrabold tracking-tight tabular-nums text-[#1A9E7A] dark:text-emerald-400 truncate">
              {displayNominal(metrics.dibayarNominal)}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block leading-snug mt-0.5">
              berdasarkan tgl bayar
            </span>
          </div>
        </button>

        {/* KPI 5: Belum Ditagih */}
        <button
          type="button"
          onClick={() => goToKeuangan('riwayat')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 min-h-[98px] border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-rose-300 dark:hover:border-rose-800 transition-colors duration-150 motion-reduce:transition-none flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-[#E5484D] shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Belum Ditagih
              </span>
            </div>
            {renderDeltaBadge(metrics.belumDitagihDelta)}
          </div>
          <div className="min-w-0 w-full mt-1">
            <span className="sm:hidden text-lg font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white block truncate">
              {displayNominal(metrics.belumDitagihNominal, true)}
            </span>
            <span className="hidden sm:block text-sm lg:text-[15px] font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white truncate">
              {displayNominal(metrics.belumDitagihNominal)}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block leading-snug mt-0.5">
              berdasarkan tgl selesai
            </span>
          </div>
        </button>

        {/* KPI 6: Siap Ditagih */}
        <button
          type="button"
          onClick={() => goToBukuFilter('Siap Ditagih')}
          className="text-left bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-3.5 min-h-[98px] border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-blue-300 dark:hover:border-blue-800 transition-colors duration-150 motion-reduce:transition-none flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-1.5 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <Coins className="w-3.5 h-3.5 text-[#2F6BDE] shrink-0" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                Siap Ditagih
              </span>
            </div>
            {renderDeltaBadge(metrics.siapDitagihDelta)}
          </div>
          <div className="mt-1">
            <div className="flex items-baseline gap-1">
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-[#2F6BDE] dark:text-blue-400">
                {metrics.siapDitagihCount}
              </span>
              <span className="text-[11px] text-slate-400 font-medium">selesai</span>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block leading-snug mt-0.5">
              berdasarkan tgl selesai
            </span>
          </div>
        </button>
      </div>

      {/* Catatan kecil bila ada invoice lama yang belum punya tanggal invoice */}
      {metrics.missingInvoiceDateCount > 0 && (
        <button
          type="button"
          onClick={() => {
            if (onOpenLegacyInvoiceModal) {
              onOpenLegacyInvoiceModal();
            } else {
              goToKeuangan('riwayat');
            }
          }}
          className="w-full text-left px-3.5 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-900/60 hover:border-amber-400 flex items-center justify-between gap-2 text-xs transition-colors"
        >
          <span className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-semibold min-w-0">
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">
              {metrics.missingInvoiceDateCount} invoice belum punya tanggal invoice
            </span>
          </span>
          <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 shrink-0 inline-flex items-center gap-0.5">
            <span>Isi Nomor Invoice Lama</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>
      )}

      {/* 3. Bagian Kondisi Saat Ini (tidak terpengaruh pemilih periode) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Kondisi saat ini
          </span>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            Status terkini · tidak terpengaruh pemilih periode
          </span>
        </div>

        {/* Kartu Ringkas Peringatan: Buku Revisi Mencapai Batas & Buku Stuck */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            if (onOpenRevisionLimitBooks) {
              onOpenRevisionLimitBooks();
            } else {
              goToBukuFilter('Revisi Mencapai Batas');
            }
          }}
          className={`w-full text-left rounded-2xl px-4 py-3 border shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex items-center justify-between gap-3 transition-colors duration-150 motion-reduce:transition-none ${
            revisionLimitSummary.exceeds > 0
              ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/70 hover:border-rose-400'
              : revisionLimitSummary.total > 0
              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/70 hover:border-amber-400'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-800'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                revisionLimitSummary.exceeds > 0
                  ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-300'
                  : revisionLimitSummary.total > 0
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Buku revisi mencapai batas:{' '}
                <span className="tabular-nums">{revisionLimitSummary.total}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {revisionLimitSummary.total === 0
                  ? 'Belum ada buku aktif yang mencapai batas revisi gratis'
                  : `${revisionLimitSummary.exceeds} melewati batas (kena biaya) · ${revisionLimitSummary.atLimit} tepat di batas`}
              </div>
            </div>
          </div>
          <span className="text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0 inline-flex items-center gap-1">
            <span>Lihat</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (onOpenStuckBooks) {
              onOpenStuckBooks();
            } else {
              goToBukuFilter('Stuck');
            }
          }}
          className={`w-full text-left rounded-2xl px-4 py-3 border shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex items-center justify-between gap-3 transition-colors duration-150 motion-reduce:transition-none ${
            stuckSummary.total > 0
              ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/70 hover:border-rose-400'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-800'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                stuckSummary.total > 0
                  ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-300'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              <Clock className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Buku Stuck:{' '}
                <span className="tabular-nums">{stuckSummary.total}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {stuckSummary.total === 0
                  ? `Tidak ada buku aktif >${resolvedStuckThreshold} hari tanpa aktivitas`
                  : `Tidak ada aktivitas >${resolvedStuckThreshold} hari (terlama ${stuckSummary.maxDays} hr)`}
              </div>
            </div>
          </div>
          <span className="text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0 inline-flex items-center gap-1">
            <span>Lihat</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* 3. Bagian "Perlu Perhatian" (Action Queue tepat di bawah KPI) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                attention.totalCount > 0 ? 'text-amber-500' : 'text-[#1A9E7A]'
              }`}
            />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              Perlu Perhatian
            </h2>
            {attention.totalCount > 0 && (
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                ({attention.totalCount})
              </span>
            )}
          </div>

          {attention.totalCount > 0 && (
            <button
              type="button"
              onClick={() => goToBukuFilter('Perlu Perhatian')}
              className="text-xs font-bold text-[#2F6BDE] dark:text-blue-400 hover:underline shrink-0"
            >
              Lihat semua
            </button>
          )}
        </div>

        {newLogs.length > 0 && (
          <div className="px-4 sm:px-5 py-3 bg-orange-50/70 dark:bg-orange-950/25 border-b border-orange-100 dark:border-orange-900/50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-orange-800 dark:text-orange-200">
                <MessageSquareText className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                <span>Catatan Baru ({newLogs.length})</span>
              </div>
              <button
                type="button"
                onClick={() => (onOpenLogBaru ? onOpenLogBaru() : onTabChange('log'))}
                className="text-xs font-bold text-orange-700 dark:text-orange-300 hover:underline"
              >
                Buka Log Baru &rarr;
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {newLogs.slice(0, 3).map((l) => {
                const bk = bookMapById.get(l.bookId);
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      if (bk && onSelectBook) onSelectBook(bk);
                      else onOpenLogBaru?.();
                    }}
                    className="text-left p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-orange-200/80 dark:border-orange-800/60 hover:border-orange-400 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1.5 text-[10px] font-bold">
                      <span className="text-blue-600 dark:text-blue-400 truncate">
                        #{l.bookNo} {bk?.judul || ''}
                      </span>
                      <span className="text-slate-400 shrink-0">
                        {formatLogDateShort(l.tanggal)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-slate-300 line-clamp-1 mt-0.5">
                      <strong>{l.dari}</strong> ({l.jenis}): {l.isi}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {attention.items.length === 0 ? (
          newLogs.length === 0 ? (
            <div className="px-4 sm:px-5 py-5 flex items-center gap-3 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20">
              <CheckCircle2 className="w-4 h-4 text-[#1A9E7A] shrink-0" />
              <span className="font-semibold">
                Semua beres — tidak ada buku stuck, piutang tertunggak, atau catatan tertunda saat ini.
              </span>
            </div>
          ) : null
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {attention.items.map((item) => {
              const { book, reason, reasonLabel, metricLabel, stuckEvaluation } = item;
              const statusCfg = getStatusProgresConfig(book.statusProgres);

              const reasonTextClass =
                reason === 'stuck' || reason === 'masalah'
                  ? 'text-[#E5484D] bg-rose-50 dark:bg-rose-950/40'
                  : reason === 'siap_ditagih'
                  ? 'text-[#2F6BDE] bg-blue-50 dark:bg-blue-950/40'
                  : reason === 'piutang'
                  ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40'
                  : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800';

              return (
                <div
                  key={book.id || `att-${book.no}`}
                  onClick={() => onSelectBook?.(book)}
                  className="px-4 sm:px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors duration-150 motion-reduce:transition-none"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <span className="text-[11px] font-mono font-bold text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                      #{book.no}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate min-w-0">
                      {book.judul}
                    </span>
                    {reason === 'stuck' && stuckEvaluation ? (
                      <StuckBadge
                        evaluation={stuckEvaluation}
                        compact
                        showFollowUpButton={Boolean(onFollowUpBook)}
                        onFollowUp={onFollowUpBook ? () => setFollowUpModalBook(book) : undefined}
                      />
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${reasonTextClass}`}
                      >
                        {reasonLabel}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    {reason !== 'stuck' && (
                      <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {renderAttentionMetric(metricLabel)}
                      </span>
                    )}

                    {/* Ganti status cepat satu ketukan langsung dari baris Perlu Perhatian */}
                    <div
                      className="relative"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        aria-label={`Ubah status ${book.judul}`}
                        value={book.statusProgres}
                        onChange={(e) =>
                          onQuickStatusChange?.(book, e.target.value as StatusProgresType)
                        }
                        className={`min-h-[36px] appearance-none pl-2.5 pr-7 py-1 rounded-lg text-[11px] font-bold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 ${statusCfg.bg} ${statusCfg.text} ${statusCfg.border}`}
                      >
                        {availableStatuses.map((st) => (
                          <option
                            key={st}
                            value={st}
                            className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                          >
                            {st}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 opacity-70 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      </div>

      {/* 4. Grid Analitik 12 Kolom: Target (4 col) & Aktivitas Masuk vs Selesai (8/12 col) */}
      {isAll || targetMonthsInPeriod === null ? (
        <div className="space-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-400 px-0.5">
            Target tidak berlaku untuk Semua Periode
          </p>
          <WeeklyBarChart
            data={activitySeries.points}
            subtitle={activitySeries.subtitle}
            footerBasis={activitySeries.footerBasis}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4">
            <TargetGauge
              completed={metrics.selesaiCount}
              monthlyTarget={monthlyTarget}
              monthsInPeriod={targetMonthsInPeriod}
              periodTitle={formatDashboardPeriodShortTitle(activePeriod)}
              targetOverride={
                activePeriod.mode === 'week'
                  ? monthlyTarget > 0
                    ? Math.max(1, Math.round(monthlyTarget / 4))
                    : 0
                  : undefined
              }
              formulaHint={
                activePeriod.mode === 'week'
                  ? `${monthlyTarget} buku/bln ÷ 4 minggu = ${
                      monthlyTarget > 0 ? Math.max(1, Math.round(monthlyTarget / 4)) : 0
                    }`
                  : undefined
              }
              onEditTarget={onOpenSettings}
            />
          </div>

          <div className="lg:col-span-8">
            <WeeklyBarChart
              data={activitySeries.points}
              subtitle={activitySeries.subtitle}
              footerBasis={activitySeries.footerBasis}
            />
          </div>
        </div>
      )}

      {/* Grafik Tren Produksi Halaman Bulanan vs Rata-rata 3 Bulan Terakhir (Recharts) */}
      <ProductionTrendChart trend={pagesTrend} />

      {/* 5. Donut Komposisi Status Progres dengan daftar legenda vertikal */}
      <StatusDonutChart
        distribution={statusDistribution}
        totalBooks={statusDistribution.reduce((acc, curr) => acc + curr.count, 0)}
        basisDescription={
          isAll
            ? 'Basis: seluruh buku (semua periode)'
            : `Basis: buku masuk atau selesai pada periode ${currentPeriodLabel}`
        }
        onSelectStatus={(status) => goToBukuFilter(status)}
      />

      {/* 6. Panel Aktivitas Terbaru */}
      {activity.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Aktivitas Terbaru
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activity.slice(0, 8).map((act) => {
              const dateIso =
                typeof act.createdAt === 'string'
                  ? act.createdAt.slice(0, 10)
                  : null;
              return (
                <div
                  key={act.id}
                  className="px-4 sm:px-5 py-2.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {act.title}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {act.detail}
                    </p>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-400 shrink-0 mt-0.5">
                    {formatLogDateShort(dateIso)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
        </div>
      )}

      {onFollowUpBook && (
        <StuckFollowUpModal
          book={followUpModalBook}
          onClose={() => setFollowUpModalBook(null)}
          onConfirm={(targetBook, reason) => onFollowUpBook(targetBook, reason)}
        />
      )}
    </div>
  );
};
