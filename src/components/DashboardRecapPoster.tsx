import React from 'react';
import { ActivitySeriesResult, PeriodRecapStats, RecapCompositionItem } from '../utils/analytics';
import { DashboardPeriod } from '../utils/dashboardPeriod';
import { WeeklyBarChart } from './DashboardCharts';

interface DashboardRecapPosterProps {
  period: Extract<DashboardPeriod, { mode: 'year' | 'semester' }>;
  stats: PeriodRecapStats;
  activitySeries: ActivitySeriesResult;
}

const CompositionColumn: React.FC<{
  title: string;
  items: RecapCompositionItem[];
}> = ({ title, items }) => {
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="text-sm font-semibold text-slate-400 dark:text-slate-500">-</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {item.label}
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                  {item.percentage}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none"
                  style={{
                    width: `${Math.max(4, Math.min(100, item.percentage))}%`,
                    backgroundColor: item.color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Poster Rekap ringkas khusus periode Tahun & Semester, siap di-screenshot untuk media sosial.
 * Hanya menampilkan angka gabungan tanpa judul buku, nama orang, nominal uang, nomor invoice,
 * isi catatan, atau informasi akun.
 */
export const DashboardRecapPoster: React.FC<DashboardRecapPosterProps> = ({
  period,
  stats,
  activitySeries,
}) => {
  const headline =
    period.mode === 'year'
      ? `Rekap ${period.year}`
      : `Semester ${period.semester} · ${period.year}`;

  const subtitle =
    stats.bukuSelesaiCount === 0
      ? 'Belum ada buku selesai pada periode ini'
      : stats.totalHalaman !== null
      ? `${stats.bukuSelesaiCount.toLocaleString('id-ID')} buku selesai · ${stats.totalHalaman.toLocaleString('id-ID')} halaman`
      : `${stats.bukuSelesaiCount.toLocaleString('id-ID')} buku selesai · - halaman`;

  const footerText = `Layout Tracker · Rekap ${period.year}`;

  const summaryCards: Array<{
    label: string;
    value: string;
    detail: string;
    accent?: boolean;
  }> = [
    {
      label: 'Buku Selesai',
      value:
        stats.bukuSelesaiCount > 0
          ? stats.bukuSelesaiCount.toLocaleString('id-ID')
          : '-',
      detail: stats.bukuSelesaiCount > 0 ? 'judul selesai' : 'belum ada data',
      accent: stats.bukuSelesaiCount > 0,
    },
    {
      label: 'Total Halaman',
      value:
        stats.totalHalaman !== null
          ? stats.totalHalaman.toLocaleString('id-ID')
          : '-',
      detail:
        stats.totalHalaman !== null
          ? stats.validHalamanCount < stats.bukuSelesaiCount
            ? `dari ${stats.validHalamanCount} buku berhalaman final`
            : 'halaman final'
          : 'belum ada halaman final',
    },
    {
      label: 'Rata-rata Selesai',
      value:
        stats.avgCompletionDays !== null
          ? `${stats.avgCompletionDays.toLocaleString('id-ID', {
              maximumFractionDigits: 1,
            })} hr`
          : '-',
      detail:
        stats.avgCompletionDays !== null
          ? 'naskah masuk hingga final'
          : 'data tanggal belum cukup',
    },
    {
      label: 'Putaran Koreksi',
      value:
        stats.avgRevisionsPerBook !== null
          ? `${stats.avgRevisionsPerBook.toLocaleString('id-ID', {
              maximumFractionDigits: 1,
            })}×`
          : '-',
      detail:
        stats.avgRevisionsPerBook !== null
          ? 'rata-rata per buku'
          : 'belum ada data',
    },
    {
      label: 'Bulan Tersibuk',
      value: stats.busiestMonth ? stats.busiestMonth.monthName : '-',
      detail: stats.busiestMonth
        ? `${stats.busiestMonth.count} buku selesai`
        : 'belum ada data',
    },
    {
      label: 'Dalam Batas Revisi',
      value:
        stats.withinRevisionLimit !== null
          ? `${stats.withinRevisionLimit.percent}%`
          : '-',
      detail:
        stats.withinRevisionLimit !== null
          ? `${stats.withinRevisionLimit.withinCount} dari ${stats.withinRevisionLimit.totalCount} buku`
          : 'belum ada data',
    },
  ];

  return (
    <article
      aria-label={headline}
      className="w-full max-w-[760px] mx-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_6px_24px_rgba(15,23,42,0.06)] dark:shadow-[0_6px_28px_rgba(0,0,0,0.35)] overflow-hidden"
    >
      <div className="h-1.5 w-full bg-gradient-to-r from-[#2F6BDE] via-[#0EA5E9] to-[#1A9E7A]" />

      <div className="p-5 sm:p-7 space-y-6">
        {/* Header Poster */}
        <header className="text-center space-y-1.5 pt-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2F6BDE] dark:text-blue-400">
            Ringkasan Produksi
          </p>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {headline}
          </h2>
          <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {subtitle}
          </p>
        </header>

        {/* 6 Kartu Ringkasan (2 baris pada desktop, 3 baris pada HP) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
          {summaryCards.map((card) => (
            <div
              key={card.label}
              className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/45 border border-slate-200/75 dark:border-slate-700/70 px-3.5 py-3 flex flex-col justify-between min-h-[88px]"
            >
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-tight">
                {card.label}
              </span>
              <div className="mt-1.5">
                <div
                  className={`text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums leading-tight ${
                    card.accent
                      ? 'text-[#1A9E7A] dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {card.value}
                </div>
                <span className="text-[11px] text-slate-400 dark:text-slate-500 block mt-0.5 leading-snug tabular-nums">
                  {card.detail}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Grafik Masuk vs Selesai per bulan */}
        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800">
          <WeeklyBarChart
            data={activitySeries.points}
            subtitle="Buku Masuk vs Selesai per bulan"
            footerBasis="Berdasarkan tgl naskah masuk & tgl selesai"
            variant="embedded"
          />
        </div>

        {/* Komposisi Paket & Komposisi Bidang Buku berdampingan */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200/80 dark:border-slate-800">
          <CompositionColumn
            title="Komposisi Paket"
            items={stats.paketComposition}
          />
          <CompositionColumn
            title="Komposisi Bidang Buku"
            items={stats.kategoriComposition}
          />
        </div>

        {/* Kaki Poster */}
        <footer className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-center">
          <span className="text-[11px] font-medium tracking-wide text-slate-400 dark:text-slate-500">
            {footerText}
          </span>
        </footer>
      </div>
    </article>
  );
};
