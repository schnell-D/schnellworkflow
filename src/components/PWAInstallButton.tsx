import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, Share, Smartphone, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type PWAInstallVariant = 'header' | 'menu-item' | 'banner' | 'card';

interface PWAInstallButtonProps {
  variant?: PWAInstallVariant;
  onActionComplete?: () => void;
}

const BANNER_DISMISSED_KEY = 'layout_tracker_pwa_banner_dismissed';
const BANNER_EVENT = 'layout-tracker-pwa-banner-change';

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onActionComplete,
}) => {
  const { isInstallable, isInstalled, isAndroid, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncDismissed = () => {
      try {
        setBannerDismissed(window.localStorage.getItem(BANNER_DISMISSED_KEY) === '1');
      } catch {
        // Ignore storage access errors
      }
    };
    window.addEventListener(BANNER_EVENT, syncDismissed);
    return () => window.removeEventListener(BANNER_EVENT, syncDismissed);
  }, []);

  const handleDismissBanner = () => {
    setBannerDismissed(true);
    try {
      window.localStorage.setItem(BANNER_DISMISSED_KEY, '1');
      window.dispatchEvent(new Event(BANNER_EVENT));
    } catch {
      // Ignore storage access errors
    }
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      setIsInstalling(true);
      try {
        const accepted = await install();
        if (!accepted && (isAndroid || isIOS || variant === 'card')) {
          setShowGuideModal(true);
        }
      } finally {
        setIsInstalling(false);
      }
      onActionComplete?.();
      return;
    }

    setShowGuideModal(true);
  };

  // Hide header, menu-item, and banner prompts automatically when running in standalone mode
  if (isInstalled && variant !== 'card') {
    return null;
  }

  // On desktop browsers where beforeinstallprompt isn't available yet, hide header/banner/menu-item clutter
  if (!isInstallable && !isAndroid && !isIOS && variant !== 'card') {
    return null;
  }

  if (variant === 'banner' && bannerDismissed) {
    return null;
  }

  const guideModal =
    showGuideModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => setShowGuideModal(false)}
          >
            <div
              className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {isIOS
                        ? 'Pasang App di iPhone / iPad'
                        : 'Pasang App ke Layar Utama Android'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Tampil sebagai aplikasi mandiri tanpa bilah Chrome
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  aria-label="Tutup panduan pasang app"
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-800">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>
                      Pastikan halaman dibuka menggunakan browser <strong>Safari</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      Ketuk tombol <strong>Bagikan</strong>{' '}
                      <Share className="w-3.5 h-3.5 inline text-blue-600 dark:text-blue-400" /> di bilah bawah Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>
                      Pilih <strong>Tambah ke Layar Utama</strong> (Add to Home Screen) lalu ketuk <strong>Tambah</strong>.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-800">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>
                      Buka alamat aplikasi ini langsung di <strong>Google Chrome</strong> Android (bukan dari pratinjau aplikasi chat/sosmed).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      Ketuk ikon menu{' '}
                      <MoreVertical className="w-3.5 h-3.5 inline text-slate-700 dark:text-slate-200" />{' '}
                      di pojok kanan atas browser.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      3
                    </span>
                    <span>
                      Pilih <strong>Tambahkan ke layar utama</strong> atau <strong>Instal aplikasi</strong>, lalu pilih <strong>Instal</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-emerald-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      4
                    </span>
                    <span>
                      Ikon <strong>LayoutTrack</strong> akan muncul di daftar aplikasi Android Anda dan terbuka mandiri tanpa Chrome.
                    </span>
                  </li>
                </ol>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowGuideModal(false);
                    onActionComplete?.();
                  }}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (variant === 'card') {
    return (
      <>
        <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Pasang App di Android / HP</span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isInstalled
                ? 'Aplikasi sudah berjalan dalam mode aplikasi mandiri (standalone) di perangkat ini.'
                : 'Tambahkan ke layar utama dan daftar aplikasi Android agar terbuka mandiri tanpa Chrome.'}
            </div>
          </div>

          {isInstalled ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              <span>Sudah Terpasang</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={isInstalling}
              onClick={handleInstallClick}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isInstalling ? 'Menyiapkan...' : 'Pasang App'}</span>
            </button>
          )}
        </div>
        {guideModal}
      </>
    );
  }

  if (variant === 'menu-item') {
    return (
      <>
        <button
          type="button"
          disabled={isInstalling}
          onClick={handleInstallClick}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-xl transition-colors disabled:opacity-60"
        >
          <Smartphone className="w-4 h-4" />
          <span>{isInstalling ? 'Menyiapkan...' : 'Pasang App'}</span>
        </button>
        {guideModal}
      </>
    );
  }

  if (variant === 'banner') {
    return (
      <>
        <div className="no-print print:hidden mb-4 bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-900/70 rounded-2xl p-3.5 sm:px-4 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                Pasang Layout Tracker sebagai App Android
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Buka langsung dari layar utama sebagai aplikasi mandiri, bukan tab Chrome.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isInstalling}
              onClick={handleInstallClick}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isInstalling ? 'Memasang...' : 'Pasang App'}</span>
            </button>
            <button
              type="button"
              onClick={handleDismissBanner}
              aria-label="Tutup ajakan pasang aplikasi"
              title="Tutup"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {guideModal}
      </>
    );
  }

  // Default: 'header'
  return (
    <>
      <button
        type="button"
        disabled={isInstalling}
        onClick={handleInstallClick}
        title="Pasang sebagai Aplikasi Android"
        aria-label="Pasang App"
        className="min-h-[36px] h-9 px-2.5 sm:px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{isInstalling ? 'Memasang...' : 'Pasang App'}</span>
      </button>
      {guideModal}
    </>
  );
};
