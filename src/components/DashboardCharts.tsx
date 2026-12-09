import React, { useId, useState } from 'react';
import { BarChart3, BookCheck, TrendingUp, Wallet } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  WeeklyDataPoint,
  StatusDistribution,
  MonthlyPagesTrendPoint,
  MonthlyPagesTrendResult,
  MonthlyBooksTrendPoint,
  MonthlyBooksTrendResult,
  MonthlyRevenueTrendPoint,
  MonthlyRevenueTrendResult,
} from '../utils/analytics';
import { formatRupiah, formatRupiahShort } from '../utils/formatters';

/**
 * 1. Gauge Setengah Lingkaran "Target Periode"
 */
interface TargetGaugeProps {
  completed: number;
  monthlyTarget: number;
  monthsInPeriod: number;
  periodTitle: string;
  targetOverride?: number;
  formulaHint?: string;
  onEditTarget?: () => void;
}

export const TargetGauge: React.FC<TargetGaugeProps> = ({
  completed,
  monthlyTarget,
  monthsInPeriod,
  periodTitle,
  targetOverride,
  formulaHint,
  onEditTarget,
}) => {
  const safeMonthly = Math.max(0, Math.round(monthlyTarget));
  const safeMonths = Math.max(1, Math.round(monthsInPeriod));
  const periodTarget =
    typeof targetOverride === 'number' && Number.isFinite(targetOverride)
      ? Math.max(0, Math.round(targetOverride))
      : safeMonthly * safeMonths;
  const effectiveFormula =
    formulaHint || `${safeMonthly} buku × ${safeMonths} bulan = ${periodTarget}`;
  const percentage = periodTarget > 0 ? Math.round((completed / periodTarget) * 100) : 0;
  const radius = 64;
  const strokeWidth = 12;
  const arcLength = Math.PI * radius;
  const cappedPercent = Math.min(Math.max(percentage, 0), 100);
  const strokeDashoffset = arcLength - (arcLength * cappedPercent) / 100;

  const getGaugeColor = (pct: number) => {
    if (pct >= 100) return '#1A9E7A';
    if (pct >= 70) return '#2F6BDE';
    if (pct >= 40) return '#F59E0B';
    return '#E5484D';
  };

  const gaugeColor = getGaugeColor(percentage);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
            Target {periodTitle}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            Buku selesai · berdasarkan tgl selesai
          </p>
        </div>
        {onEditTarget && (
          <button
            type="button"
            onClick={onEditTarget}
            className="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors duration-150 motion-reduce:transition-none shrink-0"
          >
            Ubah
          </button>
        )}
      </div>

      <div className="relative flex flex-col items-center justify-center my-3">
        <svg viewBox="0 0 160 90" className="w-44 h-24 overflow-visible">
          <path
            d="M 16 80 A 64 64 0 0 1 144 80"
            fill="none"
            stroke="currentColor"
            className="text-slate-100 dark:text-slate-800"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <path
            d="M 16 80 A 64 64 0 0 1 144 80"
            fill="none"
            stroke={gaugeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={arcLength}
            strokeDashoffset={strokeDashoffset}
            className="transition-[stroke-dashoffset] duration-150 ease-out motion-reduce:transition-none"
          />
        </svg>

        <div className="flex flex-col items-center -mt-9 text-center">
          <span className="text-3xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
            {percentage}%
          </span>
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums leading-snug">
            {completed} dari target {periodTarget} buku
          </span>
          <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums leading-snug">
            {effectiveFormula}
          </span>
        </div>
      </div>

      <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between text-xs gap-2">
        <span className="text-slate-500 dark:text-slate-400">Capaian:</span>
        <span
          className="font-bold px-2.5 py-0.5 rounded-full text-[11px]"
          style={{
            backgroundColor: `${gaugeColor}18`,
            color: gaugeColor,
          }}
        >
          {percentage >= 100
            ? 'Target Terlampaui'
            : percentage >= 70
            ? 'Sesuai Jalur'
            : percentage >= 40
            ? 'Perlu Dikejar'
            : 'Di Bawah Target'}
        </span>
      </div>
    </div>
  );
};

/**
 * 2. Grafik Batang Aktivitas: Buku Masuk vs Buku Selesai Layout
 */
interface WeeklyBarChartProps {
  data: WeeklyDataPoint[];
  subtitle?: string;
  footerBasis?: string;
  variant?: 'card' | 'embedded';
}

export const WeeklyBarChart: React.FC<WeeklyBarChartProps> = ({
  data,
  subtitle = 'Buku Masuk vs Selesai Layout',
  footerBasis = 'Berdasarkan tgl naskah masuk & tgl selesai (resolveBookCompletionDate)',
  variant = 'card',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const isEmbedded = variant === 'embedded';
  const hasAnyActivity = data.some((d) => d.masuk > 0 || d.selesai > 0);
  const maxValue = Math.max(
    ...data.map((d) => Math.max(d.masuk, d.selesai)),
    4
  );

  // Jaga lebar minimum per kolom berpasangan agar angka tidak bertabrakan dan bisa digeser ke samping di HP
  const colMinWidthPx = isEmbedded
    ? data.length > 8
      ? 48
      : 56
    : data.length > 8
    ? 58
    : 60;
  const minTrackWidthPx = data.length * colMinWidthPx;

  const wrapperClass = isEmbedded
    ? 'flex flex-col justify-between'
    : 'bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full';

  return (
    <div className={wrapperClass}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Aktivitas Masuk vs Selesai
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {subtitle}
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#2F6BDE]" />
            <span className="text-slate-600 dark:text-slate-300">Masuk</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#1A9E7A]" />
            <span className="text-slate-600 dark:text-slate-300">Selesai</span>
          </div>
        </div>
      </div>

      {!hasAnyActivity ? (
        <div
          className={`flex-1 ${
            isEmbedded ? 'min-h-[144px]' : 'min-h-[184px]'
          } flex flex-col items-center justify-center text-center py-6 px-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-800`}
        >
          <BarChart3 className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-2" />
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            Belum ada aktivitas pada periode ini
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
            Pilih periode lain atau klik Semua untuk melihat riwayat lengkap.
          </p>
        </div>
      ) : (
        <>
          <div className="w-full overflow-x-auto pb-1">
            <div
              className={`w-full ${
                isEmbedded ? 'h-40 gap-1.5 pt-8' : 'h-48 gap-2 pt-9'
              } flex items-end justify-between pb-2 px-1 border-b border-slate-100 dark:border-slate-800`}
              style={{ minWidth: `${minTrackWidthPx}px` }}
            >
              {data.map((bucket, idx) => {
                const masukHeightPct =
                  bucket.masuk > 0 ? Math.max(Math.round((bucket.masuk / maxValue) * 100), 8) : 0;
                const selesaiHeightPct =
                  bucket.selesai > 0
                    ? Math.max(Math.round((bucket.selesai / maxValue) * 100), 8)
                    : 0;
                const isHovered = hoveredIdx === idx;

                return (
                  <div
                    key={`${bucket.label}-${idx}`}
                    className={`flex-1 ${
                      isEmbedded ? 'min-w-[44px]' : 'min-w-[52px]'
                    } flex flex-col items-center justify-end h-full group cursor-pointer`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => setHoveredIdx((prev) => (prev === idx ? null : idx))}
                  >
                    <div
                      className={`w-full flex items-end justify-center ${
                        isEmbedded ? 'gap-1.5' : 'gap-2'
                      } h-full relative`}
                    >
                      {isHovered && (
                        <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-slate-900 dark:bg-slate-800 text-white text-[10px] py-1 px-2 rounded-md shadow-md whitespace-nowrap z-20 pointer-events-none tabular-nums">
                          {(bucket.tooltipLabel || bucket.label)}: Masuk {bucket.masuk} · Selesai{' '}
                          {bucket.selesai}
                        </div>
                      )}

                      {/* Batang Masuk */}
                      <div
                        className={`${
                          isEmbedded ? 'w-3.5 sm:w-4' : 'w-4 sm:w-5'
                        } bg-slate-100 dark:bg-slate-800/70 rounded-t-md relative flex flex-col justify-end h-full shrink-0`}
                      >
                        {bucket.masuk > 0 && (
                          <div
                            className="w-full bg-[#2F6BDE] rounded-t-md transition-[height] duration-150 motion-reduce:transition-none relative"
                            style={{ height: `${masukHeightPct}%` }}
                          >
                            <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap tabular-nums">
                              {bucket.masuk}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Batang Selesai */}
                      <div
                        className={`${
                          isEmbedded ? 'w-3.5 sm:w-4' : 'w-4 sm:w-5'
                        } bg-slate-100 dark:bg-slate-800/70 rounded-t-md relative flex flex-col justify-end h-full shrink-0`}
                      >
                        {bucket.selesai > 0 && (
                          <div
                            className="w-full bg-[#1A9E7A] rounded-t-md transition-[height] duration-150 motion-reduce:transition-none relative"
                            style={{ height: `${selesaiHeightPct}%` }}
                          >
                            <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap tabular-nums">
                              {bucket.selesai}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-2 text-center whitespace-nowrap">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500 mt-2 leading-snug">
            <span>{footerBasis}</span>
            <span className="tabular-nums font-mono shrink-0">Maks: {maxValue}</span>
          </div>
        </>
      )}
    </div>
  );
};

/**
 * 3. Donut Chart Recharts Komposisi Status Progres dengan Legenda Daftar Vertikal
 */
interface StatusDonutChartProps {
  distribution: StatusDistribution[];
  totalBooks: number;
  basisDescription: string;
  title?: string;
  emptyMessage?: string;
  onSelectStatus?: (status: string) => void;
}

interface StatusDonutTooltipPayloadItem {
  payload?: StatusDistribution;
}

const StatusDonutTooltip: React.FC<{
  active?: boolean;
  payload?: StatusDonutTooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg px-3 py-2 text-xs space-y-0.5 min-w-[150px]">
      <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: item.color }}
        />
        <span className="truncate max-w-[160px]">{item.status}</span>
      </div>
      <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums font-semibold">
        {item.count} buku ({item.percentage}%)
      </div>
    </div>
  );
};

export const StatusDonutChart: React.FC<StatusDonutChartProps> = ({
  distribution,
  totalBooks,
  basisDescription,
  title = 'Distribusi Status Buku Aktif',
  emptyMessage = 'Tidak ada buku aktif yang tersisa saat ini.',
  onSelectStatus,
}) => {
  const [activeStatus, setActiveStatus] = useState<string | null>(null);

  const nonZeroDistribution = distribution.filter((item) => item.count > 0);
  const hoveredItem = activeStatus
    ? nonZeroDistribution.find((d) => d.status === activeStatus) || null
    : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
      <div className="mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {title}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
          {totalBooks} buku · {basisDescription} · Ketuk status untuk memfilter daftar buku
        </p>
      </div>

      {nonZeroDistribution.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500 rounded-xl bg-slate-50/70 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-800">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex flex-col md:flex-row md:items-center gap-5 md:gap-8 my-1">
          {/* Recharts Donut Chart */}
          <div className="relative w-48 h-48 sm:w-52 sm:h-52 shrink-0 flex items-center justify-center self-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={nonZeroDistribution}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={82}
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={false}
                  onMouseEnter={(_, idx) => {
                    const item = nonZeroDistribution[idx];
                    if (item) setActiveStatus(item.status);
                  }}
                  onMouseLeave={() => setActiveStatus(null)}
                  onClick={(_, idx) => {
                    const item = nonZeroDistribution[idx];
                    if (item) {
                      onSelectStatus?.(item.status);
                    }
                  }}
                >
                  {nonZeroDistribution.map((item) => {
                    const isActive = activeStatus === item.status;
                    return (
                      <Cell
                        key={item.status}
                        fill={item.color}
                        fillOpacity={activeStatus && !isActive ? 0.4 : 1}
                        className="cursor-pointer outline-none"
                      />
                    );
                  })}
                </Pie>
                <Tooltip
                  content={<StatusDonutTooltip />}
                  wrapperStyle={{ zIndex: 30, pointerEvents: 'none' }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-6">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {hoveredItem ? hoveredItem.count : totalBooks}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 -mt-0.5 line-clamp-2 max-w-[92px] leading-tight">
                {hoveredItem ? hoveredItem.status : 'Buku Aktif'}
              </span>
            </div>
          </div>

          {/* Legenda sebagai daftar vertikal di samping donut (di bawah pada HP) */}
          <div className="flex-1 min-w-0 flex flex-col divide-y divide-slate-100 dark:divide-slate-800/70">
            {nonZeroDistribution.map((item) => {
              const isHovered = activeStatus === item.status;
              return (
                <button
                  key={item.status}
                  type="button"
                  onMouseEnter={() => setActiveStatus(item.status)}
                  onMouseLeave={() => setActiveStatus(null)}
                  onClick={() => onSelectStatus?.(item.status)}
                  className={`w-full min-h-[38px] px-2.5 py-1.5 flex items-center justify-between gap-3 text-left transition-colors duration-150 motion-reduce:transition-none first:rounded-t-lg last:rounded-b-lg ${
                    isHovered
                      ? 'bg-slate-100 dark:bg-slate-800'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {item.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums text-xs shrink-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {item.count}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 w-9 text-right">
                      {item.percentage}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * 4. Grafik Tren Produksi Halaman Bulanan vs Rata-rata 3 Bulan Terakhir (Recharts)
 */
interface ProductionTrendChartProps {
  trend: MonthlyPagesTrendResult;
}

interface CustomTooltipPayloadItem {
  payload?: MonthlyPagesTrendPoint;
}

const ProductionTrendTooltip: React.FC<{
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const diff = point.halamanSelesai - point.rataRata3Bulan;
  const diffPct =
    point.rataRata3Bulan > 0 && point.halamanSelesai > 0
      ? Math.round((diff / point.rataRata3Bulan) * 100)
      : null;

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg px-3 py-2.5 text-xs space-y-1.5 min-w-[190px]">
      <div className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
        {point.tooltipLabel}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2 h-2 rounded-full bg-[#2F6BDE]" />
          <span>Halaman selesai</span>
        </span>
        <span className="font-bold text-slate-900 dark:text-white tabular-nums">
          {point.halamanSelesai.toLocaleString('id-ID')} hlm
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2.5 h-0.5 bg-[#1A9E7A]" />
          <span>Rata-rata 3 bln</span>
        </span>
        <span className="font-bold text-[#1A9E7A] dark:text-emerald-400 tabular-nums">
          {point.rataRata3Bulan.toLocaleString('id-ID')} hlm
        </span>
      </div>
      <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        <span>{point.bukuSelesai} buku selesai</span>
        {diffPct !== null && (
          <span
            className={`font-bold ${
              diffPct >= 0
                ? 'text-[#1A9E7A] dark:text-emerald-400'
                : 'text-[#E5484D] dark:text-rose-400'
            }`}
          >
            {diffPct >= 0 ? `+${diffPct}%` : `${diffPct}%`}
          </span>
        )}
      </div>
    </div>
  );
};

export const ProductionTrendChart: React.FC<ProductionTrendChartProps> = ({
  trend,
}) => {
  const gradientId = useId().replace(/:/g, '');
  const hasAnyPages = trend.points.some(
    (p) => p.halamanSelesai > 0 || p.rataRata3Bulan > 0
  );

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#2F6BDE] shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tren Produksi Halaman
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {trend.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-medium shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#2F6BDE]" />
            <span className="text-slate-600 dark:text-slate-300">
              Halaman Selesai
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#1A9E7A]" />
            <span className="text-slate-600 dark:text-slate-300">
              Rata-rata 3 Bulan
            </span>
          </div>
        </div>
      </div>

      {!hasAnyPages ? (
        <div className="min-h-[220px] flex flex-col items-center justify-center text-center py-6 px-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-800">
          <BarChart3 className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-2" />
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            Belum ada data halaman final selesai pada rentang ini
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
            Isi halaman final pada buku selesai untuk melihat tren produksi bulanan.
          </p>
        </div>
      ) : (
        <>
          <div className="w-full h-64 sm:h-72 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trend.points}
                margin={{ top: 10, right: 12, left: -4, bottom: 2 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2F6BDE" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#2F6BDE" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#94A3B8"
                  strokeOpacity={0.22}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  tickLine={false}
                  axisLine={false}
                  dy={6}
                />
                <YAxis
                  width={48}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) =>
                    value >= 1000
                      ? `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}rb`
                      : String(value)
                  }
                />
                <Tooltip
                  content={<ProductionTrendTooltip />}
                  cursor={{
                    stroke: '#94A3B8',
                    strokeDasharray: '3 3',
                    strokeOpacity: 0.45,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="halamanSelesai"
                  name="Halaman Selesai"
                  stroke="#2F6BDE"
                  strokeWidth={2.25}
                  fill={`url(#${gradientId})`}
                  dot={{ r: 3, fill: '#2F6BDE', strokeWidth: 0 }}
                  activeDot={{
                    r: 5,
                    fill: '#2F6BDE',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="rataRata3Bulan"
                  name="Rata-rata 3 Bulan"
                  stroke="#1A9E7A"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={{
                    r: 4,
                    fill: '#1A9E7A',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 leading-snug">
            <span>Berdasarkan halaman final &amp; tgl selesai</span>
            {trend.latestPoint && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                <span>
                  <strong className="text-slate-700 dark:text-slate-200">
                    {trend.latestPoint.tooltipLabel}:
                  </strong>{' '}
                  {trend.latestPoint.halamanSelesai.toLocaleString('id-ID')} hlm
                </span>
                <span>
                  Rata-rata 3 bln:{' '}
                  <strong className="text-[#1A9E7A] dark:text-emerald-400">
                    {trend.latestPoint.rataRata3Bulan.toLocaleString('id-ID')} hlm/bln
                  </strong>
                </span>
                {trend.deltaPercentVsAvg !== null && (
                  <span
                    className={`font-bold ${
                      trend.deltaPercentVsAvg >= 0
                        ? 'text-[#1A9E7A] dark:text-emerald-400'
                        : 'text-[#E5484D] dark:text-rose-400'
                    }`}
                  >
                    ({trend.deltaPercentVsAvg >= 0
                      ? `+${trend.deltaPercentVsAvg}%`
                      : `${trend.deltaPercentVsAvg}%`}
                    )
                  </span>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};

/**
 * 5. Grafik Tren Jumlah Buku Selesai Bulanan vs Rata-rata 3 Bulan Terakhir (Recharts)
 */
interface CompletedBooksTrendChartProps {
  trend: MonthlyBooksTrendResult;
  monthlyTarget?: number;
}

interface CompletedBooksTooltipPayloadItem {
  payload?: MonthlyBooksTrendPoint;
}

const CompletedBooksTrendTooltip: React.FC<{
  active?: boolean;
  payload?: CompletedBooksTooltipPayloadItem[];
  monthlyTarget?: number;
}> = ({ active, payload, monthlyTarget = 0 }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const targetDiff =
    monthlyTarget > 0 ? point.bukuSelesai - monthlyTarget : null;

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg px-3 py-2.5 text-xs space-y-1.5 min-w-[190px]">
      <div className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
        {point.tooltipLabel}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2 h-2 rounded-full bg-[#1A9E7A]" />
          <span>Buku selesai</span>
        </span>
        <span className="font-bold text-slate-900 dark:text-white tabular-nums">
          {point.bukuSelesai} buku
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2.5 h-0.5 bg-[#2F6BDE]" />
          <span>Rata-rata 3 bln</span>
        </span>
        <span className="font-bold text-[#2F6BDE] dark:text-blue-400 tabular-nums">
          {point.rataRata3Bulan.toLocaleString('id-ID', {
            maximumFractionDigits: 1,
          })}{' '}
          buku
        </span>
      </div>
      {(monthlyTarget > 0 || point.halamanSelesai > 0) && (
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            {point.halamanSelesai > 0
              ? `${point.halamanSelesai.toLocaleString('id-ID')} hlm`
              : `Target: ${monthlyTarget} buku`}
          </span>
          {targetDiff !== null && (
            <span
              className={`font-bold ${
                targetDiff >= 0
                  ? 'text-[#1A9E7A] dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {targetDiff >= 0
                ? `+${targetDiff} vs target`
                : `${targetDiff} vs target`}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const CompletedBooksTrendChart: React.FC<CompletedBooksTrendChartProps> = ({
  trend,
  monthlyTarget = 0,
}) => {
  const gradientId = useId().replace(/:/g, '');
  const hasAnyBooks = trend.points.some(
    (p) => p.bukuSelesai > 0 || p.rataRata3Bulan > 0
  );
  const safeTarget =
    typeof monthlyTarget === 'number' && Number.isFinite(monthlyTarget) && monthlyTarget > 0
      ? Math.round(monthlyTarget)
      : 0;

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookCheck className="w-4 h-4 text-[#1A9E7A] shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tren Buku Selesai Bulanan
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {trend.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3.5 text-xs font-medium shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#1A9E7A]" />
            <span className="text-slate-600 dark:text-slate-300">
              Buku Selesai
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#2F6BDE]" />
            <span className="text-slate-600 dark:text-slate-300">
              Rata-rata 3 Bulan
            </span>
          </div>
          {safeTarget > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="w-3.5 border-t border-dotted border-slate-400" />
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                Target ({safeTarget})
              </span>
            </div>
          )}
        </div>
      </div>

      {!hasAnyBooks ? (
        <div className="min-h-[220px] flex flex-col items-center justify-center text-center py-6 px-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-800">
          <BookCheck className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-2" />
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            Belum ada buku selesai pada rentang ini
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
            Pilih periode lain atau klik Semua untuk melihat tren bulanan lengkap.
          </p>
        </div>
      ) : (
        <>
          <div className="w-full h-64 sm:h-72 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trend.points}
                margin={{ top: 10, right: 12, left: -12, bottom: 2 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1A9E7A" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#1A9E7A" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#94A3B8"
                  strokeOpacity={0.22}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  tickLine={false}
                  axisLine={false}
                  dy={6}
                  interval="preserveStartEnd"
                />
                <YAxis
                  width={36}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  content={<CompletedBooksTrendTooltip monthlyTarget={safeTarget} />}
                  cursor={{
                    stroke: '#94A3B8',
                    strokeDasharray: '3 3',
                    strokeOpacity: 0.45,
                  }}
                />
                {safeTarget > 0 && (
                  <ReferenceLine
                    y={safeTarget}
                    stroke="#94A3B8"
                    strokeDasharray="2 4"
                    strokeOpacity={0.65}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="bukuSelesai"
                  name="Buku Selesai"
                  stroke="#1A9E7A"
                  strokeWidth={2.25}
                  fill={`url(#${gradientId})`}
                  dot={{ r: 3, fill: '#1A9E7A', strokeWidth: 0 }}
                  activeDot={{
                    r: 5,
                    fill: '#1A9E7A',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="rataRata3Bulan"
                  name="Rata-rata 3 Bulan"
                  stroke="#2F6BDE"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={{
                    r: 4,
                    fill: '#2F6BDE',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 leading-snug">
            <span>Berdasarkan tgl selesai</span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>
                Total:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {trend.totalSelesai} buku
                </strong>
              </span>
              <span>
                Rata-rata:{' '}
                <strong className="text-[#2F6BDE] dark:text-blue-400">
                  {trend.avgPerMonth.toLocaleString('id-ID', {
                    maximumFractionDigits: 1,
                  })}{' '}
                  buku/bln
                </strong>
              </span>
              {trend.peakPoint && (
                <span>
                  Tertinggi:{' '}
                  <strong className="text-[#1A9E7A] dark:text-emerald-400">
                    {trend.peakPoint.label} ({trend.peakPoint.bukuSelesai})
                  </strong>
                </span>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};

/**
 * 6. Grafik Area Tren Pendapatan Bulanan vs Rata-rata 3 Bulan Terakhir (Recharts AreaChart)
 */
interface RevenueTrendAreaChartProps {
  trend: MonthlyRevenueTrendResult;
  hideNominals?: boolean;
}

interface RevenueTooltipPayloadItem {
  payload?: MonthlyRevenueTrendPoint;
}

const RevenueTrendTooltip: React.FC<{
  active?: boolean;
  payload?: RevenueTooltipPayloadItem[];
  hideNominals?: boolean;
}> = ({ active, payload, hideNominals = false }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg px-3 py-2.5 text-xs space-y-1.5 min-w-[200px]">
      <div className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
        {point.tooltipLabel}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2 h-2 rounded-full bg-[#1A9E7A]" />
          <span>Pendapatan lunas</span>
        </span>
        <span className="font-bold text-slate-900 dark:text-white tabular-nums">
          {hideNominals ? 'Rp •••' : formatRupiah(point.pendapatan)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2.5 h-0.5 bg-[#2F6BDE]" />
          <span>Rata-rata 3 bln</span>
        </span>
        <span className="font-bold text-[#2F6BDE] dark:text-blue-400 tabular-nums">
          {hideNominals ? 'Rp •••' : formatRupiah(point.rataRata3Bulan)}
        </span>
      </div>
      <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        <span>{point.invoiceCount} invoice lunas</span>
      </div>
    </div>
  );
};

export const RevenueTrendAreaChart: React.FC<RevenueTrendAreaChartProps> = ({
  trend,
  hideNominals = false,
}) => {
  const gradientId = useId().replace(/:/g, '');
  const avgGradientId = useId().replace(/:/g, '');
  const hasAnyRevenue = trend.points.some(
    (p) => p.pendapatan > 0 || p.rataRata3Bulan > 0
  );

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between h-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#1A9E7A] shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tren Pendapatan Bulanan
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {trend.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3.5 text-xs font-medium shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#1A9E7A]" />
            <span className="text-slate-600 dark:text-slate-300">
              Pendapatan Lunas
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-[#2F6BDE]" />
            <span className="text-slate-600 dark:text-slate-300">
              Rata-rata 3 Bulan
            </span>
          </div>
        </div>
      </div>

      {!hasAnyRevenue ? (
        <div className="min-h-[220px] flex flex-col items-center justify-center text-center py-6 px-4 rounded-xl bg-slate-50/80 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-800">
          <Wallet className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-2" />
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            Belum ada pendapatan lunas pada rentang ini
          </p>
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
            Invoice berstatus Lunas akan otomatis tervisualisasi pada grafik area ini.
          </p>
        </div>
      ) : (
        <>
          <div className="w-full h-64 sm:h-72 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trend.points}
                margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1A9E7A" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#1A9E7A" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id={avgGradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2F6BDE" stopOpacity={0} />
                    <stop offset="100%" stopColor="#2F6BDE" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#94A3B8"
                  strokeOpacity={0.22}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  tickLine={false}
                  axisLine={false}
                  dy={6}
                  interval="preserveStartEnd"
                />
                <YAxis
                  width={hideNominals ? 40 : 54}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) =>
                    hideNominals
                      ? value === 0
                        ? '0'
                        : '•••'
                      : formatRupiahShort(value)
                  }
                />
                <Tooltip
                  content={<RevenueTrendTooltip hideNominals={hideNominals} />}
                  cursor={{
                    stroke: '#94A3B8',
                    strokeDasharray: '3 3',
                    strokeOpacity: 0.45,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="pendapatan"
                  name="Pendapatan Lunas"
                  stroke="#1A9E7A"
                  strokeWidth={2.25}
                  fill={`url(#${gradientId})`}
                  dot={{ r: 3, fill: '#1A9E7A', strokeWidth: 0 }}
                  activeDot={{
                    r: 5,
                    fill: '#1A9E7A',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="rataRata3Bulan"
                  name="Rata-rata 3 Bulan"
                  stroke="#2F6BDE"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  fill={`url(#${avgGradientId})`}
                  fillOpacity={0}
                  dot={false}
                  activeDot={{
                    r: 4,
                    fill: '#2F6BDE',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 leading-snug">
            <span>Berdasarkan tgl dibayar (Lunas)</span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>
                Total:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {hideNominals ? 'Rp •••' : formatRupiahShort(trend.totalPendapatan)}
                </strong>
              </span>
              <span>
                Rata-rata:{' '}
                <strong className="text-[#2F6BDE] dark:text-blue-400">
                  {hideNominals ? 'Rp •••/bln' : `${formatRupiahShort(trend.avgPerMonth)}/bln`}
                </strong>
              </span>
              {trend.peakPoint && (
                <span>
                  Tertinggi:{' '}
                  <strong className="text-[#1A9E7A] dark:text-emerald-400">
                    {trend.peakPoint.label} (
                    {hideNominals ? 'Rp •••' : formatRupiahShort(trend.peakPoint.pendapatan)})
                  </strong>
                </span>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};
