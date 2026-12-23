/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  TabType,
  BookJob,
  BookLog,
  FinalHistoryEntry,
  InvoiceRecord,
  InvoiceRecordItem,
  LogJenisType,
  LogStatusType,
  ActivityEntry,
  LastImportRecord,
  AuthUser,
  BellNotificationSettings,
  KeuanganSubTab,
  PackageRates,
  RevisionSettings,
  StatusProgresType,
  TagihanTambahanItem,
} from './types';
import { Header, RevisionAlertItem, StuckAlertItem } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { DashboardTab } from './components/DashboardTab';
import { BukuTab, BukuNavigationPreset } from './components/BukuTab';
import { LogTab } from './components/LogTab';
import { KeuanganTab } from './components/KeuanganTab';
import { AkunTab } from './components/AkunTab';
import { BookDetailPage, DetailTabType } from './components/BookDetailPage';
import { PublishInvoicePayload } from './components/InvoiceTab';
import {
  AssignLegacyInvoiceNoPayload,
  MarkInvoiceSentPayload,
  UpdateInvoiceGroupPayload,
  VoidInvoicePayload,
} from './components/RiwayatInvoiceTab';
import { ReopenBookPayload } from './components/ReopenBookModal';
import { BasicUpgradeModal, BasicUpgradePromptState } from './components/BasicUpgradeModal';
import { LoginScreen } from './components/LoginScreen';
import { DataImportModal, ImportMode } from './components/DataImportModal';
import { LogImportModal } from './components/LogImportModal';
import { WorkbookImportModal } from './components/WorkbookImportModal';
import { AddBookModal } from './components/AddBookModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  getUserMonthlyTarget,
  setUserMonthlyTarget,
  getUserBatasHariStuck,
  setUserBatasHariStuck,
  getUserBellNotifSettings,
  setUserBellNotifSettings,
  getUserPackageRates,
  setUserPackageRates,
  getUserRevisionSettings,
  setUserRevisionSettings,
  getSavedTheme,
  setSavedTheme,
  applyCloudUserData,
  cleanupLegacyLocalStorage,
} from './utils/userStorage';
import {
  fetchUserCloudData,
  subscribeUserCloudData,
  saveUserCloudData,
  subscribeUserBooks,
  subscribeUserLogs,
  subscribeUserActivity,
  subscribeUserInvoices,
  createInvoiceRecord,
  updateInvoiceRecord,
  addUserBook,
  updateUserBook,
  deleteUserBook,
  addUserLog,
  updateUserLog,
  deleteUserLog,
  deleteLogsForBook,
  markAllBookLogsDone,
  migrateLegacyNotesToLogsOnce,
  addUserActivity,
  rollbackLastImport,
  SyncedUserData,
  getFirestoreErrorMessage,
  testFirestoreConnection,
  subscribeAuthState,
  signOutFirebase,
} from './services/firebase';
import {
  computeDerivedBookFields,
  getTodayIsoDate,
} from './utils/bookHelpers';
import { countBooksDiSaya } from './config/masterData';
import {
  isBookCompletedStatus,
  resolveBookCompletionDate,
} from './utils/invoiceHistoryHelpers';
import { computeDefaultNextInvoiceSeq } from './utils/invoiceNumbering';
import {
  buildLogsByBookKeyMap,
  cloneDefaultRevisionSettings,
  computeBookRevisionInfo,
  getBookRevisionMapKey,
  getLogsForBook,
  normalizeRevisionSettings,
} from './utils/revisionHelpers';
import {
  cloneDefaultPackageRates,
  normalizePackageRates,
  willGainFirstCountedRevisionForCreate,
} from './utils/packagePricingHelpers';
import {
  DEFAULT_BATAS_HARI_STUCK,
  buildStuckEvaluationMap,
  normalizeBatasHariStuck,
} from './utils/stuckHelpers';
import {
  cloneDefaultBellNotificationSettings,
  computeBellLogNotifications,
  normalizeBellNotificationSettings,
} from './utils/bellNotificationHelpers';
import {
  DashboardPeriod,
  getDefaultDashboardPeriod,
} from './utils/dashboardPeriod';
import {
  downloadTemplateXlsx,
} from './utils/sheetHelpers';
import {
  AlertTriangle,
  RefreshCw,
  X,
  BookOpen,
  BookPlus,
  Upload,
  Download,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';

const VALID_DETAIL_TABS: DetailTabType[] = ['progres', 'naskah', 'produksi', 'catatan'];

function parseDetailRoute(
  pathname: string,
  hash: string
): { bookKey: string | null; tab: DetailTabType } {
  const cleanHash = hash.replace(/^#/, '').toLowerCase() as DetailTabType;
  const tab: DetailTabType = VALID_DETAIL_TABS.includes(cleanHash) ? cleanHash : 'progres';
  const match = pathname.match(/^\/buku\/([^/]+)\/?$/);
  if (match && match[1]) {
    try {
      return { bookKey: decodeURIComponent(match[1]), tab };
    } catch {
      return { bookKey: match[1], tab };
    }
  }
  return { bookKey: null, tab };
}

export default function App() {
  const initialRouteRef = useRef(
    typeof window !== 'undefined'
      ? parseDetailRoute(window.location.pathname, window.location.hash)
      : { bookKey: null, tab: 'progres' as DetailTabType }
  );

  // 1. Sesi Pengguna dikelola langsung oleh Firebase Auth
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<TabType>(
    initialRouteRef.current.bookKey ? 'buku' : 'dashboard'
  );
  const [keuanganSubTab, setKeuanganSubTab] = useState<KeuanganSubTab>('ringkasan');
  const [books, setBooks] = useState<BookJob[]>([]);
  const [logs, setLogs] = useState<BookLog[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [customStatuses, setCustomStatuses] = useState<string[]>([]);
  const [lastImport, setLastImport] = useState<LastImportRecord | null>(null);
  const [isRollingBackImport, setIsRollingBackImport] = useState<boolean>(false);
  const [cloudProfileData, setCloudProfileData] = useState<SyncedUserData | null>(null);
  const migrationDoneUidRef = useRef<string | null>(null);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Indikator kecil "Tersimpan" setelah mutasi Firestore berhasil
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  // Toast global 5 detik untuk aksi Ubah Status Satu Ketukan + Batalkan
  interface StatusUndoToast {
    bookId?: string;
    bookNo: number;
    nextStatus: StatusProgresType;
    prevStatusProgres: StatusProgresType;
    prevUpdateTerakhir: string | null;
    prevTglSelesaiLayout: string | null;
    prevTglSelesai?: string | null;
    prevRiwayatFinal?: FinalHistoryEntry[];
  }
  const [statusUndoToast, setStatusUndoToast] = useState<StatusUndoToast | null>(null);
  const statusToastTimerRef = useRef<number | null>(null);

  // Toast global 5 detik untuk toggle status Log (Baru <-> Selesai)
  interface LogStatusUndoToast {
    logId: string;
    prevStatus: LogStatusType;
    nextStatus: LogStatusType;
  }
  const [logStatusUndoToast, setLogStatusUndoToast] = useState<LogStatusUndoToast | null>(null);
  const logToastTimerRef = useRef<number | null>(null);

  const triggerSavedNotice = useCallback((text = 'Tersimpan') => {
    setSavedNotice(text);
    if (savedTimerRef.current) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedNotice(null);
      savedTimerRef.current = null;
    }, 2500);
  }, []);

  const dismissStatusUndoToast = useCallback(() => {
    if (statusToastTimerRef.current) {
      window.clearTimeout(statusToastTimerRef.current);
      statusToastTimerRef.current = null;
    }
    setStatusUndoToast(null);
  }, []);

  const dismissLogStatusUndoToast = useCallback(() => {
    if (logToastTimerRef.current) {
      window.clearTimeout(logToastTimerRef.current);
      logToastTimerRef.current = null;
    }
    setLogStatusUndoToast(null);
  }, []);

  // Filter periode di Dashboard (bawaan: bulan berjalan)
  const [selectedPeriod, setSelectedPeriod] = useState<DashboardPeriod>(() =>
    getDefaultDashboardPeriod()
  );

  // Target bulanan, batas Stuck, tarif paket & aturan revisi per Pengguna
  const [monthlyTarget, setMonthlyTarget] = useState<number>(10);
  const [batasHariStuck, setBatasHariStuck] = useState<number>(DEFAULT_BATAS_HARI_STUCK);
  const [bellNotifSettings, setBellNotifSettings] = useState<BellNotificationSettings>(() =>
    cloneDefaultBellNotificationSettings()
  );
  const [packageRates, setPackageRates] = useState<PackageRates>(() =>
    cloneDefaultPackageRates()
  );
  const [revisionSettings, setRevisionSettings] = useState<RevisionSettings>(() =>
    cloneDefaultRevisionSettings()
  );
  const [reopenBasicUpgradeState, setReopenBasicUpgradeState] = useState<{
    prompt: BasicUpgradePromptState;
    book: BookJob;
  } | null>(null);

  // Dark Mode Theme
  const [isDark, setIsDark] = useState<boolean>(() => {
    return getSavedTheme();
  });

  // Halaman Detail Buku (/buku/:id + URL hash #progres/#naskah/#produksi/#catatan)
  const [detailBookKey, setDetailBookKey] = useState<string | null>(
    initialRouteRef.current.bookKey
  );
  const [detailTab, setDetailTab] = useState<DetailTabType>(initialRouteRef.current.tab);
  const savedScrollYRef = useRef<number>(0);
  const pushedDetailHistoryRef = useRef<boolean>(false);

  const [initialStatusFilter, setInitialStatusFilter] = useState<string | null>(null);
  const [bukuNavigationPreset, setBukuNavigationPreset] =
    useState<BukuNavigationPreset | null>(null);
  const [selectedInvoiceBookId, setSelectedInvoiceBookId] = useState<number | null>(null);
  const [openLegacyInvoiceTrigger, setOpenLegacyInvoiceTrigger] = useState<{
    nonce: number;
  } | null>(null);
  // Pengaturan tunggal Tampilkan/Sembunyikan nominal untuk Dashboard & Keuangan (bawaan tersembunyi)
  const [hideNominals, setHideNominals] = useState<boolean>(true);

  // Modal Tambah Buku & Impor Data (CSV / Google Sheet / Log / Workbook)
  const [isAddBookModalOpen, setIsAddBookModalOpen] = useState<boolean>(false);
  const [isLogImportOpen, setIsLogImportOpen] = useState<boolean>(false);
  const [isWorkbookImportOpen, setIsWorkbookImportOpen] = useState<boolean>(false);
  const [importModalState, setImportModalState] = useState<{
    isOpen: boolean;
    mode: ImportMode;
  }>({
    isOpen: false,
    mode: 'csv',
  });

  // Efek Sinkronisasi Dark Mode ke DOM
  useEffect(() => {
    try {
      if (isDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      setSavedTheme(isDark);
    } catch (e) {
      console.warn('Gagal mengubah tema tampilan:', e);
    }
  }, [isDark]);

  // Cleanup timer notifikasi saat unmount
  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        window.clearTimeout(savedTimerRef.current);
      }
      if (statusToastTimerRef.current) {
        window.clearTimeout(statusToastTimerRef.current);
      }
      if (logToastTimerRef.current) {
        window.clearTimeout(logToastTimerRef.current);
      }
    };
  }, []);

  // 0. Uji koneksi awal Firestore, bersihkan cache lokal lama, dan pantau sesi Firebase Auth
  useEffect(() => {
    cleanupLegacyLocalStorage();
    testFirestoreConnection().catch((err) =>
      console.warn('Uji koneksi Firestore awal:', err)
    );

    const unsubscribeAuth = subscribeAuthState((fbUser) => {
      if (fbUser) {
        setCurrentUser(fbUser);
      } else {
        setCurrentUser(null);
        setBooks([]);
        setLogs([]);
        setActivity([]);
        setInvoices([]);
        setCustomStatuses([]);
        setLastImport(null);
        setCloudProfileData(null);
        setBatasHariStuck(DEFAULT_BATAS_HARI_STUCK);
        setBellNotifSettings(cloneDefaultBellNotificationSettings());
        setPackageRates(cloneDefaultPackageRates());
        setRevisionSettings(cloneDefaultRevisionSettings());
        setBukuNavigationPreset(null);
        migrationDoneUidRef.current = null;
        setError(null);
      }
      setIsAuthReady(true);
    });

    return () => unsubscribeAuth();
  }, []);

  // Sinkronisasi tombol Back/Forward browser untuk rute /buku/:id dan pemulihan scroll
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseDetailRoute(window.location.pathname, window.location.hash);
      setDetailBookKey(parsed.bookKey);
      setDetailTab(parsed.tab);
      if (!parsed.bookKey) {
        pushedDetailHistoryRef.current = false;
        requestAnimationFrame(() => {
          window.scrollTo({ top: savedScrollYRef.current, behavior: 'auto' });
        });
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openBookDetail = useCallback((book: BookJob, targetTab: DetailTabType = 'progres') => {
    savedScrollYRef.current = window.scrollY;
    const key = book.id || String(book.no);
    pushedDetailHistoryRef.current = true;
    const nextUrl = `/buku/${encodeURIComponent(key)}#${targetTab}`;
    window.history.pushState({ isBookDetail: true, bookKey: key }, '', nextUrl);
    setDetailBookKey(key);
    setDetailTab(targetTab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const closeBookDetail = useCallback(() => {
    if (window.location.pathname.startsWith('/buku/')) {
      if (pushedDetailHistoryRef.current) {
        pushedDetailHistoryRef.current = false;
        window.history.back();
        return;
      }
      window.history.replaceState(null, '', '/');
    }
    setDetailBookKey(null);
    requestAnimationFrame(() => {
      window.scrollTo({ top: savedScrollYRef.current, behavior: 'auto' });
    });
  }, []);

  const handleDetailTabChange = useCallback((tab: DetailTabType) => {
    setDetailTab(tab);
    if (window.location.pathname.startsWith('/buku/')) {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}#${tab}`
      );
    }
  }, []);

  // Efek sinkronisasi pengaturan akun (users/{uid}) & listener realtime koleksi buku (users/{uid}/books)
  useEffect(() => {
    if (!isAuthReady || !currentUser) return;

    const uid = currentUser.uid;
    let isMounted = true;

    // A. Muat preferensi lokal non-PII yang sudah ada
    setMonthlyTarget(getUserMonthlyTarget(uid, 10));
    setBatasHariStuck(getUserBatasHariStuck(uid));
    setBellNotifSettings(getUserBellNotifSettings(uid));
    setPackageRates(getUserPackageRates(uid));
    setRevisionSettings(getUserRevisionSettings(uid));

    // B. Ambil & langganan data pengaturan akun di users/{uid}
    fetchUserCloudData(uid)
      .then((cloudData) => {
        if (!isMounted || !cloudData) return;
        applyCloudUserData(uid, cloudData);
        setCloudProfileData(cloudData);
        if (cloudData.monthlyTarget !== undefined) {
          setMonthlyTarget(cloudData.monthlyTarget);
        }
        if (cloudData.batasHariStuck !== undefined) {
          setBatasHariStuck(normalizeBatasHariStuck(cloudData.batasHariStuck));
        }
        if (cloudData.bellNotifSettings !== undefined) {
          setBellNotifSettings(normalizeBellNotificationSettings(cloudData.bellNotifSettings));
        }
        if (cloudData.packageRates !== undefined) {
          setPackageRates(normalizePackageRates(cloudData.packageRates));
        }
        if (cloudData.revisionSettings !== undefined) {
          setRevisionSettings(normalizeRevisionSettings(cloudData.revisionSettings));
        }
        if (Array.isArray(cloudData.customStatuses)) {
          setCustomStatuses(cloudData.customStatuses);
        }
        if (cloudData.lastImport !== undefined) {
          setLastImport(cloudData.lastImport);
        }
      })
      .catch((err) => {
        console.warn('Gagal membaca pengaturan akun Firestore:', err);
      });

    const unsubscribeProfile = subscribeUserCloudData(uid, (cloudData) => {
      if (!isMounted || !cloudData) return;
      applyCloudUserData(uid, cloudData);
      setCloudProfileData(cloudData);
      if (cloudData.monthlyTarget !== undefined) {
        setMonthlyTarget(cloudData.monthlyTarget);
      }
      if (cloudData.batasHariStuck !== undefined) {
        setBatasHariStuck(normalizeBatasHariStuck(cloudData.batasHariStuck));
      }
      if (cloudData.bellNotifSettings !== undefined) {
        setBellNotifSettings(normalizeBellNotificationSettings(cloudData.bellNotifSettings));
      }
      if (cloudData.packageRates !== undefined) {
        setPackageRates(normalizePackageRates(cloudData.packageRates));
      }
      if (cloudData.revisionSettings !== undefined) {
        setRevisionSettings(normalizeRevisionSettings(cloudData.revisionSettings));
      }
      if (Array.isArray(cloudData.customStatuses)) {
        setCustomStatuses(cloudData.customStatuses);
      }
      if (cloudData.lastImport !== undefined) {
        setLastImport(cloudData.lastImport);
      }
    });

    // C. Satu listener realtime onSnapshot untuk users/{uid}/books, diurutkan berdasarkan no
    setLoading(true);
    setError(null);

    const unsubscribeBooks = subscribeUserBooks(
      uid,
      (loadedBooks) => {
        if (!isMounted) return;
        setBooks(loadedBooks);
        setLoading(false);
        setIsRefreshing(false);
      },
      (errMessage) => {
        if (!isMounted) return;
        setError(errMessage);
        setLoading(false);
        setIsRefreshing(false);
      }
    );

    // D. Satu listener realtime onSnapshot untuk users/{uid}/logs
    const unsubscribeLogs = subscribeUserLogs(
      uid,
      (loadedLogs) => {
        if (!isMounted) return;
        setLogs(loadedLogs);
      },
      (errMessage) => {
        if (!isMounted) return;
        console.warn('Listener log Firestore:', errMessage);
      }
    );

    // E. Listener Aktivitas Terbaru untuk panel Dashboard
    const unsubscribeActivity = subscribeUserActivity(uid, (entries) => {
      if (!isMounted) return;
      setActivity(entries);
    });

    // F. Listener Invoice Resmi (users/{uid}/invoices)
    const unsubscribeInvoices = subscribeUserInvoices(
      uid,
      (loadedInvoices) => {
        if (!isMounted) return;
        setInvoices(loadedInvoices);
      },
      (errMessage) => {
        if (!isMounted) return;
        console.warn('Listener invoice Firestore:', errMessage);
      }
    );

    return () => {
      isMounted = false;
      unsubscribeProfile();
      unsubscribeBooks();
      unsubscribeLogs();
      unsubscribeActivity();
      unsubscribeInvoices();
    };
  }, [isAuthReady, currentUser?.uid]);

  // Migrasi satu kali (idempoten) dari catatan lama (cloudProfileData.bookNotes) ke users/{uid}/logs
  useEffect(() => {
    if (!currentUser || !cloudProfileData || books.length === 0) return;
    if (cloudProfileData.logsMigrated || migrationDoneUidRef.current === currentUser.uid) {
      return;
    }
    migrationDoneUidRef.current = currentUser.uid;
    void migrateLegacyNotesToLogsOnce(currentUser.uid, books, cloudProfileData.bookNotes);
  }, [currentUser?.uid, cloudProfileData, books]);

  // Handler Login dasar (hanya Auth, tanpa scope Sheets)
  const handleLogin = (user: AuthUser) => {
    setCurrentUser(user);
    setMonthlyTarget(getUserMonthlyTarget(user.uid, 10));
    setBatasHariStuck(getUserBatasHariStuck(user.uid));
    setPackageRates(getUserPackageRates(user.uid));
    setRevisionSettings(getUserRevisionSettings(user.uid));
  };

  // Handler Logout
  const handleLogout = async () => {
    try {
      await signOutFirebase();
    } catch (err) {
      console.warn('Gagal logout Firebase:', err);
    }
    setCurrentUser(null);
    setBooks([]);
    setLogs([]);
    setActivity([]);
    setInvoices([]);
    setCustomStatuses([]);
    setLastImport(null);
    setCloudProfileData(null);
    setBatasHariStuck(DEFAULT_BATAS_HARI_STUCK);
    setPackageRates(cloneDefaultPackageRates());
    setRevisionSettings(cloneDefaultRevisionSettings());
    setBukuNavigationPreset(null);
    migrationDoneUidRef.current = null;
    setDetailBookKey(null);
    if (window.location.pathname.startsWith('/buku/')) {
      window.history.replaceState(null, '', '/');
    }
    setError(null);
    setSavedNotice(null);
    setHideNominals(true);
    dismissStatusUndoToast();
    dismissLogStatusUndoToast();
  };

  // Handler refresh manual (verifikasi koneksi; data utama berjalan realtime via onSnapshot)
  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    setError(null);
    try {
      await testFirestoreConnection();
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  // Helper: susun pembaruan riwayatFinal & tglSelesai saat buku masuk status Finish/Selesai lagi
  const enrichCompletedBookUpdates = (
    targetBook: BookJob,
    updates: Partial<BookJob>,
    today: string
  ): Partial<BookJob> => {
    const statusChanged =
      updates.statusProgres !== undefined &&
      updates.statusProgres !== targetBook.statusProgres;

    const finalUpdates: Partial<BookJob> = { ...updates };
    if (statusChanged && !finalUpdates.updateTerakhir) {
      finalUpdates.updateTerakhir = today;
    }

    const nextStatus = finalUpdates.statusProgres ?? targetBook.statusProgres;
    if (statusChanged && isBookCompletedStatus(nextStatus, cloudProfileData?.statusSelesai)) {
      if (!targetBook.tglSelesai && !('tglSelesai' in finalUpdates)) {
        finalUpdates.tglSelesai = today;
      }
      if (
        !('riwayatFinal' in finalUpdates) &&
        Array.isArray(targetBook.riwayatFinal) &&
        targetBook.riwayatFinal.length > 0
      ) {
        const lastEntry = targetBook.riwayatFinal[targetBook.riwayatFinal.length - 1];
        if (lastEntry?.tglDibukaKembali) {
          const maxKe = targetBook.riwayatFinal.reduce(
            (m, e) => Math.max(m, e.finalKe || 1),
            0
          );
          finalUpdates.riwayatFinal = [
            ...targetBook.riwayatFinal,
            {
              finalKe: maxKe + 1,
              tglSelesai: finalUpdates.tglSelesai || targetBook.tglSelesai || today,
              tglDibukaKembali: null,
              alasan: null,
              dari: null,
            },
          ];
        }
      }
    }

    return finalUpdates;
  };

  // Handler update buku langsung ke Firestore dengan optimistic update & rollback
  const handleUpdateBook = async (
    targetBook: BookJob,
    updates: Partial<BookJob>,
    options?: { skipStatusActivity?: boolean }
  ): Promise<boolean> => {
    if (!currentUser) return false;

    const today = getTodayIsoDate();
    const finalUpdates = enrichCompletedBookUpdates(targetBook, updates, today);
    const statusChanged =
      updates.statusProgres !== undefined &&
      updates.statusProgres !== targetBook.statusProgres;
    const shouldLogStatusActivity = statusChanged && !options?.skipStatusActivity;

    const previousBooks = books;
    const previousActivity = activity;
    const nowIso = new Date().toISOString();

    const optimisticUpdated = computeDerivedBookFields({
      ...targetBook,
      ...finalUpdates,
    });

    setBooks((prev) =>
      prev.map((b) =>
        (targetBook.id ? b.id === targetBook.id : b.no === targetBook.no)
          ? optimisticUpdated
          : b
      )
    );
    if (shouldLogStatusActivity) {
      const nextStatusLabel = finalUpdates.statusProgres || targetBook.statusProgres;
      setActivity((prev) => [
        {
          id: `temp-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'book_status',
          title: `Ubah status: #${targetBook.no} ${targetBook.judul}`,
          detail: `${targetBook.statusProgres} -> ${nextStatusLabel}`,
          bookId: targetBook.id,
          bookNo: targetBook.no,
          judul: targetBook.judul,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    }
    setError(null);

    try {
      if (!targetBook.id) {
        throw new Error('ID dokumen buku tidak ditemukan di Firestore.');
      }
      await updateUserBook(currentUser.uid, targetBook.id, finalUpdates);
      if (shouldLogStatusActivity) {
        const nextStatusLabel = finalUpdates.statusProgres || targetBook.statusProgres;
        void addUserActivity(currentUser.uid, {
          type: 'book_status',
          title: `Ubah status: #${targetBook.no} ${targetBook.judul}`,
          detail: `${targetBook.statusProgres} -> ${nextStatusLabel}`,
          bookId: targetBook.id,
          bookNo: targetBook.no,
          judul: targetBook.judul,
        }).catch((actErr) =>
          console.warn('Gagal mencatat aktivitas perubahan status:', actErr)
        );
      }
      triggerSavedNotice('Tersimpan');
      return true;
    } catch (err) {
      // Rollback ke state sebelumnya bila penulisan Firestore gagal
      setBooks(previousBooks);
      if (shouldLogStatusActivity) {
        setActivity(previousActivity);
      }
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Handler update banyak buku sekaligus ke Firestore (mis. tandai satu invoice Lunas / simpan nomor invoice)
  const handleUpdateBooksBatch = async (
    items: Array<{ book: BookJob; updates: Partial<BookJob> }>
  ): Promise<boolean> => {
    if (!currentUser || items.length === 0) return false;

    const today = getTodayIsoDate();
    const prepared = items.map(({ book, updates }) => {
      const finalUpdates = enrichCompletedBookUpdates(book, updates, today);
      return {
        book,
        finalUpdates,
        optimistic: computeDerivedBookFields({ ...book, ...finalUpdates }),
      };
    });

    const previousBooks = books;
    setBooks((prev) =>
      prev.map((b) => {
        const matched = prepared.find((p) =>
          p.book.id ? p.book.id === b.id : p.book.no === b.no
        );
        return matched ? matched.optimistic : b;
      })
    );
    setError(null);

    try {
      await Promise.all(
        prepared.map(({ book, finalUpdates }) => {
          if (!book.id) {
            throw new Error('ID dokumen buku tidak ditemukan di Firestore.');
          }
          return updateUserBook(currentUser.uid, book.id, finalUpdates);
        })
      );
      triggerSavedNotice('Tersimpan');
      return true;
    } catch (err) {
      setBooks(previousBooks);
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Handler Ubah Status Satu Ketukan dengan toast "Batalkan" 5 detik
  const handleQuickStatusChange = async (
    targetBook: BookJob,
    nextStatus: StatusProgresType
  ): Promise<boolean> => {
    if (!currentUser || nextStatus === targetBook.statusProgres) return true;

    const prevSnapshot: StatusUndoToast = {
      bookId: targetBook.id,
      bookNo: targetBook.no,
      nextStatus,
      prevStatusProgres: targetBook.statusProgres,
      prevUpdateTerakhir: targetBook.updateTerakhir,
      prevTglSelesaiLayout: targetBook.tglSelesaiLayout,
      prevTglSelesai: targetBook.tglSelesai ?? null,
      prevRiwayatFinal: targetBook.riwayatFinal ? [...targetBook.riwayatFinal] : undefined,
    };

    const today = getTodayIsoDate();
    const updates: Partial<BookJob> = {
      statusProgres: nextStatus,
      updateTerakhir: today,
    };
    if (
      isBookCompletedStatus(nextStatus, cloudProfileData?.statusSelesai) &&
      !targetBook.tglSelesai
    ) {
      updates.tglSelesai = today;
    }

    const ok = await handleUpdateBook(targetBook, updates);
    if (ok) {
      if (statusToastTimerRef.current) {
        window.clearTimeout(statusToastTimerRef.current);
      }
      setStatusUndoToast(prevSnapshot);
      statusToastTimerRef.current = window.setTimeout(() => {
        setStatusUndoToast(null);
        statusToastTimerRef.current = null;
      }, 5000);
    }
    return ok;
  };

  // Handler tombol "Batalkan" pada toast ubah status
  const handleUndoStatusChange = async () => {
    if (!statusUndoToast || !currentUser) return;
    const snapshot = statusUndoToast;
    dismissStatusUndoToast();

    const targetBook = books.find((b) =>
      snapshot.bookId ? b.id === snapshot.bookId : b.no === snapshot.bookNo
    );
    if (!targetBook) return;

    await handleUpdateBook(targetBook, {
      statusProgres: snapshot.prevStatusProgres,
      updateTerakhir: snapshot.prevUpdateTerakhir,
      tglSelesai: snapshot.prevTglSelesai ?? null,
      ...(snapshot.prevRiwayatFinal ? { riwayatFinal: snapshot.prevRiwayatFinal } : {}),
    });
  };

  // Handler tambah buku baru langsung ke Firestore (no = tertinggi + 1) dengan optimistic update & rollback
  const handleAddNewBook = async (newBookData: Omit<BookJob, 'no'>) => {
    if (!currentUser) return;

    const nextNo = books.length > 0 ? Math.max(...books.map((b) => b.no)) + 1 : 1;
    const tempId = `temp-${Date.now()}`;
    const optimisticBook = computeDerivedBookFields({
      ...newBookData,
      id: tempId,
      no: nextNo,
    });

    const previousBooks = books;
    setBooks((prev) => [...prev, optimisticBook].sort((a, b) => a.no - b.no));
    setError(null);

    try {
      const createdId = await addUserBook(currentUser.uid, newBookData, nextNo);
      setBooks((prev) =>
        prev.map((b) => (b.id === tempId ? { ...b, id: createdId } : b))
      );
      triggerSavedNotice('Tersimpan');
    } catch (err) {
      // Rollback bila gagal menyimpan ke Firestore
      setBooks(previousBooks);
      setError(getFirestoreErrorMessage(err));
    }
  };

  // Handler hapus buku langsung ke Firestore (deleteDoc) dengan optimistic update & rollback
  const handleDeleteBook = async (targetBook: BookJob): Promise<boolean> => {
    if (!currentUser) return false;

    const previousBooks = books;
    const bookLogs = targetBook.id
      ? logs.filter((l) => l.bookId === targetBook.id || l.bookNo === targetBook.no)
      : [];

    setBooks((prev) =>
      prev.filter((b) =>
        targetBook.id ? b.id !== targetBook.id : b.no !== targetBook.no
      )
    );
    setError(null);

    try {
      if (!targetBook.id) {
        throw new Error('ID dokumen buku tidak ditemukan di Firestore.');
      }
      await deleteUserBook(currentUser.uid, targetBook.id);
      const relatedLogIds = bookLogs.map((l) => l.id).filter(Boolean) as string[];
      if (relatedLogIds.length > 0 || bookLogs.length > 0) {
        await deleteLogsForBook(currentUser.uid, targetBook.id, relatedLogIds);
      }
      triggerSavedNotice('Tersimpan');
      return true;
    } catch (err) {
      // Rollback bila hapus gagal
      setBooks(previousBooks);
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // ==================== HANDLER LOG CATATAN PER BUKU ====================

  const handleCreateLog = async (data: {
    bookId: string;
    bookNo: number;
    tanggal: string | null;
    dari: string;
    isi: string;
    jenis: LogJenisType;
    status: LogStatusType;
  }) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();
    const tempLogId = `temp-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tempActId = `temp-act-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const bookRef = books.find((b) => b.id === data.bookId || b.no === data.bookNo);

    const optimisticLog: BookLog = {
      id: tempLogId,
      ...data,
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const optimisticAct: ActivityEntry = {
      id: tempActId,
      type: 'log_created',
      title: `Log baru: #${data.bookNo} ${bookRef?.judul || ''}`.trim(),
      detail: `${data.dari} (${data.jenis}): ${data.isi}`,
      bookId: data.bookId,
      bookNo: data.bookNo,
      judul: bookRef?.judul,
      createdAt: nowIso,
    };

    const previousLogs = logs;
    const previousActivity = activity;
    setLogs((prev) => [optimisticLog, ...prev]);
    setActivity((prev) => [optimisticAct, ...prev]);

    try {
      const createdId = await addUserLog(currentUser.uid, {
        ...data,
        source: 'manual',
      });
      setLogs((prev) =>
        prev.map((l) => (l.id === tempLogId ? { ...l, id: createdId } : l))
      );
      await addUserActivity(currentUser.uid, {
        type: 'log_created',
        title: `Log baru: #${data.bookNo} ${bookRef?.judul || ''}`.trim(),
        detail: `${data.dari} (${data.jenis}): ${data.isi}`,
        bookId: data.bookId,
        bookNo: data.bookNo,
      });
      triggerSavedNotice('Catatan ditambahkan');
    } catch (err) {
      setLogs(previousLogs);
      setActivity(previousActivity);
      setError(getFirestoreErrorMessage(err));
    }
  };

  const handleUpdateLog = async (
    targetLog: BookLog,
    updates: Partial<BookLog>
  ): Promise<boolean> => {
    if (!currentUser || !targetLog.id) return false;
    const previousLogs = logs;
    const nowIso = new Date().toISOString();
    setLogs((prev) =>
      prev.map((l) =>
        l.id === targetLog.id ? { ...l, ...updates, updatedAt: nowIso } : l
      )
    );
    try {
      await updateUserLog(currentUser.uid, targetLog.id, updates);
      triggerSavedNotice('Catatan diperbarui');
      return true;
    } catch (err) {
      setLogs(previousLogs);
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  const handleToggleLogStatus = async (targetLog: BookLog) => {
    if (!currentUser || !targetLog.id) return;
    const prevStatus = targetLog.status;
    const prevUpdatedAt = targetLog.updatedAt;
    const nextStatus: LogStatusType = prevStatus === 'Baru' ? 'Selesai' : 'Baru';
    const nowIso = new Date().toISOString();

    setLogs((prev) =>
      prev.map((l) =>
        l.id === targetLog.id ? { ...l, status: nextStatus, updatedAt: nowIso } : l
      )
    );
    if (nextStatus === 'Selesai') {
      setActivity((prev) => [
        {
          id: `temp-act-done-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'log_done',
          title: `Log selesai (#${targetLog.bookNo})`,
          detail: targetLog.isi,
          bookId: targetLog.bookId,
          bookNo: targetLog.bookNo,
          createdAt: nowIso,
        },
        ...prev,
      ]);
    }

    try {
      await updateUserLog(currentUser.uid, targetLog.id, { status: nextStatus });
      if (nextStatus === 'Selesai') {
        await addUserActivity(currentUser.uid, {
          type: 'log_done',
          title: `Log selesai (#${targetLog.bookNo})`,
          detail: targetLog.isi,
          bookId: targetLog.bookId,
          bookNo: targetLog.bookNo,
        });
      }

      if (logToastTimerRef.current) {
        window.clearTimeout(logToastTimerRef.current);
      }
      setLogStatusUndoToast({
        logId: targetLog.id,
        prevStatus,
        nextStatus,
      });
      logToastTimerRef.current = window.setTimeout(() => {
        setLogStatusUndoToast(null);
        logToastTimerRef.current = null;
      }, 5000);
    } catch (err) {
      setLogs((prev) =>
        prev.map((l) =>
          l.id === targetLog.id
            ? { ...l, status: prevStatus, updatedAt: prevUpdatedAt }
            : l
        )
      );
      setError(getFirestoreErrorMessage(err));
    }
  };

  const handleUndoLogStatusChange = async () => {
    if (!logStatusUndoToast || !currentUser) return;
    const snap = logStatusUndoToast;
    dismissLogStatusUndoToast();
    try {
      await updateUserLog(currentUser.uid, snap.logId, { status: snap.prevStatus });
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
    }
  };

  const handleDeleteLog = async (targetLog: BookLog): Promise<boolean> => {
    if (!currentUser || !targetLog.id) return false;
    try {
      await deleteUserLog(currentUser.uid, targetLog.id);
      triggerSavedNotice('Catatan dihapus');
      return true;
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  const handleMarkAllBookLogsDone = async (logIds: string[]) => {
    if (!currentUser || logIds.length === 0) return;
    try {
      await markAllBookLogsDone(currentUser.uid, logIds);
      triggerSavedNotice(`${logIds.length} catatan ditandai selesai`);
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
    }
  };

  // Tandai semua catatan yang saat ini tampil di lonceng sebagai dibaca (status = 'Selesai')
  const handleMarkAllBellLogsRead = async (logIds: string[]) => {
    if (!currentUser || logIds.length === 0) return;
    const idSet = new Set(logIds);
    const previousLogs = logs;
    const nowIso = new Date().toISOString();

    setLogs((prev) =>
      prev.map((l) =>
        l.id && idSet.has(l.id) ? { ...l, status: 'Selesai', updatedAt: nowIso } : l
      )
    );
    setError(null);

    try {
      await markAllBookLogsDone(currentUser.uid, logIds);
      triggerSavedNotice(`${logIds.length} catatan lonceng ditandai dibaca`);
    } catch (err) {
      setLogs(previousLogs);
      setError(getFirestoreErrorMessage(err));
    }
  };

  const handleRollbackLastImport = async (importId: string) => {
    if (!currentUser || !importId) return;
    setIsRollingBackImport(true);
    try {
      const res = await rollbackLastImport(currentUser.uid, importId);
      setLastImport(null);
      triggerSavedNotice(
        `Impor dibatalkan (${res.deletedBooks} buku & ${res.deletedLogs} log dihapus)`
      );
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
    } finally {
      setIsRollingBackImport(false);
    }
  };

  const openLogTabOnBaru = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}#baru`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
    setActiveTab('log');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Simpan Target Bulanan
  const handleSaveMonthlyTarget = (target: number) => {
    if (!currentUser) return;
    setMonthlyTarget(target);
    setUserMonthlyTarget(currentUser.uid, target);
    triggerSavedNotice('Tersimpan');
  };

  // Simpan Batas Hari Stuck
  const handleSaveBatasHariStuck = (days: number) => {
    if (!currentUser) return;
    const normalized = normalizeBatasHariStuck(days);
    setBatasHariStuck(normalized);
    setUserBatasHariStuck(currentUser.uid, normalized);
    triggerSavedNotice('Batas hari Stuck disimpan');
  };

  // Simpan Pengaturan Notifikasi Lonceng
  const handleSaveBellNotifSettings = (next: BellNotificationSettings) => {
    if (!currentUser) return;
    const normalized = normalizeBellNotificationSettings(next);
    setBellNotifSettings(normalized);
    setUserBellNotifSettings(currentUser.uid, normalized);
    triggerSavedNotice('Pengaturan notifikasi lonceng disimpan');
  };

  // Simpan Tarif per Halaman per Paket
  const handleSavePackageRates = (next: PackageRates) => {
    if (!currentUser) return;
    const normalized = normalizePackageRates(next);
    setPackageRates(normalized);
    setUserPackageRates(currentUser.uid, normalized);
    triggerSavedNotice('Tarif paket disimpan');
  };

  // Pembaruan Tarif Massal untuk buku yang belum ditagih (plus 1 catatan di tab Log)
  const handleBulkApplyTariffValues = async (
    updates: Array<{ book: BookJob; nextNilaiJasa: number }>,
    reasonLabel: string
  ): Promise<boolean> => {
    if (!currentUser || updates.length === 0) return false;
    const ok = await handleUpdateBooksBatch(
      updates.map(({ book, nextNilaiJasa }) => ({
        book,
        updates: { nilaiJasa: nextNilaiJasa },
      }))
    );
    if (!ok) return false;

    try {
      await addUserActivity(currentUser.uid, {
        type: 'tariff_bulk_update',
        title: `Pembaruan tarif massal (${updates.length} buku)`,
        detail: `${reasonLabel}: ${updates.length} buku belum ditagih diperbarui nilainya mengikuti tarif paket terbaru.`,
      });
    } catch (err) {
      console.warn('Gagal mencatat log pembaruan tarif massal:', err);
    }
    triggerSavedNotice(`${updates.length} buku diperbarui`);
    return true;
  };

  // Simpan Aturan Batas Revisi & Biaya per Paket
  const handleSaveRevisionSettings = (next: RevisionSettings) => {
    if (!currentUser) return;
    const normalized = normalizeRevisionSettings(next);
    setRevisionSettings(normalized);
    setUserRevisionSettings(currentUser.uid, normalized);
    triggerSavedNotice('Tersimpan');
  };

  // Simpan Nomor Invoice Berikutnya di Akun
  const handleSaveNextInvoiceNumber = async (nextSeq: number | null) => {
    if (!currentUser) return;
    try {
      await saveUserCloudData(currentUser.uid, { nextInvoiceNumber: nextSeq });
      triggerSavedNotice(
        nextSeq === null
          ? 'Nomor urut invoice direset otomatis'
          : 'Nomor invoice berikutnya disimpan'
      );
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
    }
  };

  const addDaysIso = (isoDate: string, days: number): string => {
    const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return isoDate;
    const dt = new Date(
      Date.UTC(parseInt(match[1], 10), parseInt(match[2], 10) - 1, parseInt(match[3], 10))
    );
    dt.setUTCDate(dt.getUTCDate() + days);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  // Terbitkan Invoice Resmi (simpan snapshot ke users/{uid}/invoices, perbarui buku/tagihanTambahan, majukan nomor urut)
  const handlePublishInvoice = async (payload: PublishInvoicePayload): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      await createInvoiceRecord(currentUser.uid, payload.invoice);
      if (payload.bookUpdates.length > 0) {
        const ok = await handleUpdateBooksBatch(payload.bookUpdates);
        if (!ok) return false;
      }
      if (payload.usedSequentialNo !== null) {
        await saveUserCloudData(currentUser.uid, {
          nextInvoiceNumber: payload.usedSequentialNo + 1,
        });
      }
      triggerSavedNotice(`Invoice ${payload.invoice.noInvoice} diterbitkan`);
      return true;
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Edit Nomor / Tanggal / Status / Tgl Bayar kelompok invoice di Riwayat
  const handleUpdateInvoiceGroup = async (
    payload: UpdateInvoiceGroupPayload
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const { group, noInvoice, tglInvoice, statusBayar, tglDibayar } = payload;

      if (group.invoiceRecord?.id) {
        const recordUpdates: Partial<InvoiceRecord> = {};
        if (noInvoice && noInvoice !== group.invoiceRecord.noInvoice) {
          recordUpdates.noInvoice = noInvoice;
        }
        if (tglInvoice && tglInvoice !== group.invoiceRecord.tglInvoice) {
          recordUpdates.tglInvoice = tglInvoice;
          recordUpdates.dueDate = addDaysIso(
            tglInvoice,
            group.invoiceRecord.dueDateDays || 14
          );
        }
        if (Object.keys(recordUpdates).length > 0) {
          await updateInvoiceRecord(currentUser.uid, group.invoiceRecord.id, recordUpdates);
        }
      }

      if (
        !group.invoiceRecord?.id &&
        noInvoice &&
        group.invoiceNo &&
        noInvoice.trim().toLowerCase() !== group.invoiceNo.trim().toLowerCase()
      ) {
        const oldKey = group.invoiceNo.trim().toLowerCase();
        const existingMap = { ...(cloudProfileData?.legacyInvoiceTglKirim || {}) };
        if (existingMap[oldKey]) {
          existingMap[noInvoice.trim().toLowerCase()] = existingMap[oldKey];
          delete existingMap[oldKey];
          await saveUserCloudData(currentUser.uid, { legacyInvoiceTglKirim: existingMap });
        }
      }

      const mergedByBook = new Map<string, { book: BookJob; updates: Partial<BookJob> }>();
      group.rows.forEach((row) => {
        const targetBook =
          row.book ||
          books.find((b) => (row.bookId ? b.id === row.bookId : b.no === row.bookNo));
        if (!targetBook) return;
        const bookKey = targetBook.id || String(targetBook.no);
        const existing = mergedByBook.get(bookKey) || { book: targetBook, updates: {} };
        if (row.isTagihanTambahan && row.tagihanTambahanId) {
          const currentItems: TagihanTambahanItem[] =
            existing.updates.tagihanTambahan || targetBook.tagihanTambahan || [];
          existing.updates.tagihanTambahan = currentItems.map((item) =>
            item.id === row.tagihanTambahanId
              ? {
                  ...item,
                  status: statusBayar,
                  noInvoice: noInvoice,
                  tglInvoice: tglInvoice,
                  tglDibayar: tglDibayar,
                }
              : item
          );
        } else {
          existing.updates.noInvoice = noInvoice;
          existing.updates.tglInvoice = tglInvoice;
          existing.updates.statusBayar = statusBayar;
          existing.updates.tglDibayar = tglDibayar;
        }
        mergedByBook.set(bookKey, existing);
      });

      if (mergedByBook.size > 0) {
        const ok = await handleUpdateBooksBatch(Array.from(mergedByBook.values()));
        if (!ok) return false;
      }

      triggerSavedNotice('Data invoice diperbarui');
      return true;
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Tandai Invoice Terkirim (isi Tgl Kirim)
  const handleMarkInvoiceSent = async ({
    group,
    tglKirim,
  }: MarkInvoiceSentPayload): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      if (group.invoiceRecord?.id) {
        await updateInvoiceRecord(currentUser.uid, group.invoiceRecord.id, { tglKirim });
      } else if (group.hasSavedInvoiceNo && group.invoiceNo) {
        const nextMap = {
          ...(cloudProfileData?.legacyInvoiceTglKirim || {}),
          [group.invoiceNo.trim().toLowerCase()]: tglKirim,
        };
        await saveUserCloudData(currentUser.uid, { legacyInvoiceTglKirim: nextMap });
      }
      triggerSavedNotice('Tanggal kirim invoice disimpan');
      return true;
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Batalkan Invoice (Batal) + kembalikan buku/tagihanTambahan ke Belum Ditagih
  const handleVoidInvoice = async ({
    group,
    voidReason,
  }: VoidInvoicePayload): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const today = getTodayIsoDate();
      if (group.invoiceRecord?.id) {
        await updateInvoiceRecord(currentUser.uid, group.invoiceRecord.id, {
          status: 'Batal',
          voidReason,
          voidedAt: today,
        });
      } else {
        const tglInv = group.tglInvoice || today;
        const synthesizedItems: InvoiceRecordItem[] = group.rows.map((r) => {
          const linked =
            r.book ||
            books.find((b) => (r.bookId ? b.id === r.bookId : b.no === r.bookNo));
          const resolvedCompletion = linked
            ? resolveBookCompletionDate(linked, {
                activity,
                logs,
                statusSelesai: cloudProfileData?.statusSelesai,
              })
            : group.latestTglSelesai;
          return {
            itemType: r.isTagihanTambahan ? 'tagihan_tambahan' : 'book',
            ...(r.bookId ? { bookId: r.bookId } : {}),
            bookNo: r.bookNo,
            judul: r.judul,
            penulis: r.penulis,
            halaman: r.halaman,
            paket: r.paket,
            task: 'Layout',
            tglSelesai: resolvedCompletion,
            nilaiJasa: r.nilaiJasa,
            revisiBerbayarSnapshot: r.revisiBerbayarCount || 0,
            biayaRevisiSnapshot: r.biayaRevisi || 0,
            tarifRevisiSnapshot: linked?.tarifRevisiSnapshot || 0,
            extraFees: [],
            tagihanTambahanId: r.tagihanTambahanId || null,
            keteranganTambahan: r.keteranganTambahan || null,
            subtotal: r.rowTotal,
          };
        });
        const subtotalJasa = group.rows.reduce((s, r) => s + (r.nilaiJasa || 0), 0);
        const totalExtra = group.rows.reduce((s, r) => s + (r.extraFeesTotal || 0), 0);
        await createInvoiceRecord(currentUser.uid, {
          noInvoice: group.invoiceNo,
          tglInvoice: tglInv,
          dueDateDays: 14,
          dueDate: addDaysIso(tglInv, 14),
          clientName: 'Penerbit',
          clientAddress: null,
          defaultTask: 'Layout',
          items: synthesizedItems,
          subtotalJasa,
          totalBiayaRevisi: group.totalBiayaRevisiSnapshot,
          totalExtra,
          totalTagihan: group.totalTagihan,
          status: 'Batal',
          tglKirim: group.tglKirim,
          voidReason,
          voidedAt: today,
        });
      }

      const mergedByBook = new Map<string, { book: BookJob; updates: Partial<BookJob> }>();
      group.rows.forEach((row) => {
        const targetBook =
          row.book ||
          books.find((b) => (row.bookId ? b.id === row.bookId : b.no === row.bookNo));
        if (!targetBook) return;
        const bookKey = targetBook.id || String(targetBook.no);
        const existing = mergedByBook.get(bookKey) || { book: targetBook, updates: {} };
        if (row.isTagihanTambahan && row.tagihanTambahanId) {
          const currentItems: TagihanTambahanItem[] =
            existing.updates.tagihanTambahan || targetBook.tagihanTambahan || [];
          existing.updates.tagihanTambahan = currentItems.map((item) =>
            item.id === row.tagihanTambahanId
              ? {
                  ...item,
                  status: 'Belum Ditagih',
                  noInvoice: null,
                  tglInvoice: null,
                  tglDibayar: null,
                }
              : item
          );
        } else {
          existing.updates.statusBayar = 'Belum Ditagih';
          existing.updates.noInvoice = null;
          existing.updates.tglInvoice = null;
          existing.updates.tglDibayar = null;
          existing.updates.revisiBerbayarSnapshot = null;
          existing.updates.biayaRevisiSnapshot = null;
          existing.updates.tarifRevisiSnapshot = null;
        }
        mergedByBook.set(bookKey, existing);
      });

      if (mergedByBook.size > 0) {
        const ok = await handleUpdateBooksBatch(Array.from(mergedByBook.values()));
        if (!ok) return false;
      }

      triggerSavedNotice(`Invoice ${group.invoiceNo} dibatalkan`);
      return true;
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Isi Nomor Invoice Lama untuk buku Belum Dibayar / Lunas tanpa nomor (tanpa ubah nilaiJasa atau statusBayar)
  const handleAssignLegacyInvoiceNo = async ({
    books: targetBooks,
    noInvoice,
    tglInvoice,
    tglDibayar,
    mergeTargetRecordId,
  }: AssignLegacyInvoiceNoPayload): Promise<boolean> => {
    if (!currentUser || targetBooks.length === 0) return false;
    try {
      const batchItems = targetBooks.map((book) => ({
        book,
        updates: {
          noInvoice,
          tglInvoice,
          ...(tglDibayar ? { tglDibayar } : {}),
        } as Partial<BookJob>,
      }));
      const ok = await handleUpdateBooksBatch(batchItems);
      if (!ok) return false;

      if (mergeTargetRecordId) {
        const targetRecord = invoices.find((inv) => inv.id === mergeTargetRecordId);
        if (targetRecord && targetRecord.id) {
          const existingKeys = new Set(
            targetRecord.items.map((it) => `${it.bookId || ''}:${it.bookNo}:${it.itemType || 'book'}`)
          );
          const addedItems: InvoiceRecordItem[] = targetBooks
            .filter((b) => !existingKeys.has(`${b.id || ''}:${b.no}:book`))
            .map((b) => ({
              itemType: 'book',
              ...(b.id ? { bookId: b.id } : {}),
              bookNo: b.no,
              judul: b.judul,
              penulis: b.penulis,
              halaman: b.halamanFinal || b.halamanAwal || 0,
              paket: b.paket,
              task: targetRecord.defaultTask || 'Layout',
              tglSelesai: resolveBookCompletionDate(b, {
                activity,
                logs,
                statusSelesai: cloudProfileData?.statusSelesai,
              }),
              nilaiJasa: b.nilaiJasa || 0,
              revisiBerbayarSnapshot: b.revisiBerbayarSnapshot || 0,
              biayaRevisiSnapshot: b.biayaRevisiSnapshot || 0,
              tarifRevisiSnapshot: b.tarifRevisiSnapshot || 0,
              extraFees: [],
              tagihanTambahanId: null,
              keteranganTambahan: null,
              subtotal: (b.nilaiJasa || 0) + (b.biayaRevisiSnapshot || 0),
            }));
          if (addedItems.length > 0) {
            const nextItems = [...targetRecord.items, ...addedItems];
            const subtotalJasa = nextItems.reduce((s, it) => s + (it.nilaiJasa || 0), 0);
            const totalBiayaRevisi = nextItems.reduce(
              (s, it) => s + (it.biayaRevisiSnapshot || 0),
              0
            );
            const totalExtra = nextItems.reduce(
              (s, it) =>
                s + (it.extraFees || []).reduce((efSum, ef) => efSum + (ef.nominal || 0), 0),
              0
            );
            const totalTagihan = nextItems.reduce((s, it) => s + (it.subtotal || 0), 0);
            await updateInvoiceRecord(currentUser.uid, targetRecord.id, {
              items: nextItems,
              subtotalJasa,
              totalBiayaRevisi,
              totalExtra,
              totalTagihan,
            });
          }
        }
      }

      triggerSavedNotice(`Nomor invoice ${noInvoice} disimpan`);
      return true;
    } catch (err) {
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Buka Kembali buku yang sudah Finish untuk Koreksi Pasca-Final
  const handleReopenBook = async (
    targetBook: BookJob,
    { alasan, dari, tanggal }: ReopenBookPayload
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const today = getTodayIsoDate();
    const effectiveDate = tanggal || today;

    const existingHistory = Array.isArray(targetBook.riwayatFinal)
      ? [...targetBook.riwayatFinal]
      : [];
    const prevCompletion = resolveBookCompletionDate(targetBook, {
      activity,
      logs,
      statusSelesai: cloudProfileData?.statusSelesai,
    });

    const lastIdx = existingHistory.length - 1;
    let nextHistory: FinalHistoryEntry[];
    if (lastIdx >= 0 && !existingHistory[lastIdx].tglDibukaKembali) {
      nextHistory = existingHistory.map((entry, idx) =>
        idx === lastIdx
          ? {
              ...entry,
              tglSelesai: entry.tglSelesai || prevCompletion,
              tglDibukaKembali: effectiveDate,
              alasan,
              dari,
            }
          : entry
      );
    } else {
      const maxKe = existingHistory.reduce((m, e) => Math.max(m, e.finalKe || 1), 0);
      nextHistory = [
        ...existingHistory,
        {
          finalKe: existingHistory.length === 0 ? 1 : maxKe + 1,
          tglSelesai: prevCompletion,
          tglDibukaKembali: effectiveDate,
          alasan,
          dari,
        },
      ];
    }

    const ok = await handleUpdateBook(
      targetBook,
      {
        statusProgres: 'Koreksi Pasca-Final',
        updateTerakhir: effectiveDate,
        tglSelesai: null,
        riwayatFinal: nextHistory,
      },
      { skipStatusActivity: true }
    );
    if (!ok) return false;

    const nowIso = new Date().toISOString();
    const tempReopenLogId = `temp-reopen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const reopenIsi = `Dibuka kembali setelah final: ${alasan}`;
    const bookKeyId = targetBook.id || String(targetBook.no);
    setLogs((prev) => [
      {
        id: tempReopenLogId,
        bookId: bookKeyId,
        bookNo: targetBook.no,
        tanggal: effectiveDate,
        dari,
        isi: reopenIsi,
        jenis: 'Revisi',
        status: 'Baru',
        source: 'manual',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      ...prev,
    ]);
    setActivity((prev) => [
      {
        id: `temp-act-reopen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'book_status',
        title: `Dibuka kembali: #${targetBook.no} ${targetBook.judul}`,
        detail: `Koreksi pasca-final (${dari}): ${alasan}`,
        bookId: targetBook.id,
        bookNo: targetBook.no,
        judul: targetBook.judul,
        createdAt: nowIso,
      },
      ...prev,
    ]);

    try {
      const createdLogId = await addUserLog(currentUser.uid, {
        bookId: bookKeyId,
        bookNo: targetBook.no,
        tanggal: effectiveDate,
        dari,
        isi: reopenIsi,
        jenis: 'Revisi',
        status: 'Baru',
        source: 'manual',
      });
      setLogs((prev) =>
        prev.map((l) => (l.id === tempReopenLogId ? { ...l, id: createdLogId } : l))
      );
      await addUserActivity(currentUser.uid, {
        type: 'book_status',
        title: `Dibuka kembali: #${targetBook.no} ${targetBook.judul}`,
        detail: `Koreksi pasca-final (${dari}): ${alasan}`,
        bookId: targetBook.id,
        bookNo: targetBook.no,
        judul: targetBook.judul,
      });
    } catch (err) {
      console.warn('Gagal menulis catatan/aktivitas pembukaan kembali:', err);
    }

    const existingBookLogs = getLogsForBook(targetBook, logs);
    if (
      willGainFirstCountedRevisionForCreate(targetBook, existingBookLogs, {
        jenis: 'Revisi',
        dari,
        isi: reopenIsi,
      })
    ) {
      setReopenBasicUpgradeState({
        prompt: { bookNo: targetBook.no, bookJudul: targetBook.judul },
        book: {
          ...targetBook,
          statusProgres: 'Koreksi Pasca-Final',
          updateTerakhir: effectiveDate,
          tglSelesai: null,
          riwayatFinal: nextHistory,
        },
      });
    }

    triggerSavedNotice('Buku dibuka kembali untuk koreksi');
    return true;
  };

  // Tindak lanjut manual untuk buku Stuck (reset hitungan Stuck tanpa mengubah status, tulis 1 catatan di Log)
  const handleFollowUpBook = async (
    targetBook: BookJob,
    reason: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const today = getTodayIsoDate();
    const nowIso = new Date().toISOString();
    const cleanReason = reason.trim();
    const isi = cleanReason
      ? `Sudah ditindaklanjuti: ${cleanReason}`
      : 'Sudah ditindaklanjuti';
    const tempLogId = `temp-followup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tempActId = `temp-act-followup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const bookKeyId = targetBook.id || String(targetBook.no);

    const optimisticLog: BookLog = {
      id: tempLogId,
      bookId: bookKeyId,
      bookNo: targetBook.no,
      tanggal: today,
      dari: 'Saya',
      isi,
      jenis: 'Info',
      status: 'Selesai',
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const optimisticActivity: ActivityEntry = {
      id: tempActId,
      type: 'book_followup',
      title: `Sudah ditindaklanjuti: #${targetBook.no} ${targetBook.judul}`,
      detail: isi,
      bookId: targetBook.id,
      bookNo: targetBook.no,
      judul: targetBook.judul,
      createdAt: nowIso,
    };

    const previousLogs = logs;
    const previousActivity = activity;
    setLogs((prev) => [optimisticLog, ...prev]);
    setActivity((prev) => [optimisticActivity, ...prev]);
    setError(null);

    try {
      const createdLogId = await addUserLog(currentUser.uid, {
        bookId: bookKeyId,
        bookNo: targetBook.no,
        tanggal: today,
        dari: 'Saya',
        isi,
        jenis: 'Info',
        status: 'Selesai',
        source: 'manual',
      });
      setLogs((prev) =>
        prev.map((l) => (l.id === tempLogId ? { ...l, id: createdLogId } : l))
      );
      await addUserActivity(currentUser.uid, {
        type: 'book_followup',
        title: `Sudah ditindaklanjuti: #${targetBook.no} ${targetBook.judul}`,
        detail: isi,
        bookId: targetBook.id,
        bookNo: targetBook.no,
        judul: targetBook.judul,
      });
      triggerSavedNotice('Tindak lanjut dicatat');
      return true;
    } catch (err) {
      setLogs(previousLogs);
      setActivity(previousActivity);
      setError(getFirestoreErrorMessage(err));
      return false;
    }
  };

  // Tambah Tagihan Tambahan pada buku yang sudah pernah ditagih/lunas
  const handleAddTagihanTambahan = async (
    targetBook: BookJob,
    { nominal, keterangan }: { nominal: number; keterangan: string }
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const newItem: TagihanTambahanItem = {
      id: `tt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nominal: Math.max(0, Math.round(nominal)),
      keterangan: keterangan.trim() || 'Koreksi pasca-final',
      tanggal: getTodayIsoDate(),
      status: 'Belum Ditagih',
      noInvoice: null,
      tglInvoice: null,
      tglDibayar: null,
    };
    const nextList = [...(targetBook.tagihanTambahan || []), newItem];
    const ok = await handleUpdateBook(targetBook, { tagihanTambahan: nextList });
    if (ok) {
      triggerSavedNotice('Tagihan tambahan ditambahkan');
    }
    return ok;
  };

  // Unduh Template Excel (.xlsx)
  const handleDownloadTemplate = () => {
    void downloadTemplateXlsx('Template_Form_Schnell.xlsx');
  };

  // Hitung buku di posisi "Di Saya" (satu sumber dengan chip filter "Di Saya" di BukuTab)
  const diSayaCount = useMemo(
    () =>
      countBooksDiSaya(
        books,
        cloudProfileData?.statusDiSaya,
        cloudProfileData?.statusSelesai,
        cloudProfileData?.statusGroupOverrides
      ),
    [
      books,
      cloudProfileData?.statusDiSaya,
      cloudProfileData?.statusSelesai,
      cloudProfileData?.statusGroupOverrides,
    ]
  );
  const nextBookNo = books.length > 0 ? Math.max(...books.map((b) => b.no)) + 1 : 1;
  const computedNextInvoiceSeq = useMemo(
    () => computeDefaultNextInvoiceSeq(invoices, books),
    [invoices, books]
  );

  // Hitungan badge tab Log tetap menghitung SEMUA catatan Baru (tidak ikut tersaring oleh aturan lonceng)
  const newLogsCount = useMemo(
    () => logs.filter((l) => l.status === 'Baru').length,
    [logs]
  );

  // Hitungan dan pengelompokan catatan untuk ikon lonceng sesuai aturan penting & pengaturan pengguna
  const bellNotificationData = useMemo(
    () => computeBellLogNotifications(logs, books, bellNotifSettings),
    [logs, books, bellNotifSettings]
  );

  const revisionAlerts = useMemo<RevisionAlertItem[]>(() => {
    const logsByBookKey = buildLogsByBookKeyMap(books, logs);
    const alerts: RevisionAlertItem[] = [];
    books.forEach((book) => {
      if (isBookCompletedStatus(book.statusProgres, cloudProfileData?.statusSelesai)) {
        return;
      }
      const bookLogs = logsByBookKey.get(getBookRevisionMapKey(book)) || [];
      const info = computeBookRevisionInfo(book, bookLogs, revisionSettings);
      if (info.atOrOverLimit) {
        alerts.push({
          book,
          totalRevisi: info.totalRevisi,
          batasGratis: info.batasGratis,
          exceedsLimit: info.exceedsLimit,
        });
      }
    });
    return alerts.sort((a, b) => {
      if (a.exceedsLimit !== b.exceedsLimit) return a.exceedsLimit ? -1 : 1;
      if (b.totalRevisi !== a.totalRevisi) return b.totalRevisi - a.totalRevisi;
      return a.book.no - b.book.no;
    });
  }, [books, logs, revisionSettings, cloudProfileData?.statusSelesai]);

  const stuckAlerts = useMemo<StuckAlertItem[]>(() => {
    const stuckMap = buildStuckEvaluationMap(books, {
      logs,
      activity,
      statusSelesai: cloudProfileData?.statusSelesai,
      statusGroupOverrides: cloudProfileData?.statusGroupOverrides,
      batasHariStuck,
    });
    const alerts: StuckAlertItem[] = [];
    books.forEach((book) => {
      const evaluation = stuckMap.get(getBookRevisionMapKey(book));
      if (evaluation?.isStuck) {
        alerts.push({ book, evaluation });
      }
    });
    return alerts.sort(
      (a, b) => b.evaluation.inactiveDays - a.evaluation.inactiveDays || a.book.no - b.book.no
    );
  }, [
    books,
    logs,
    activity,
    cloudProfileData?.statusSelesai,
    cloudProfileData?.statusGroupOverrides,
    batasHariStuck,
  ]);

  // 0. Tampilkan layar muat singkat saat memeriksa sesi Firebase Auth
  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
          <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
          <span className="text-xs font-semibold">Menyiapkan sesi akun Google...</span>
        </div>
      </div>
    );
  }

  // 1. TAMPILKAN HANYA LOGIN SCREEN BILA BELUM LOGIN
  if (!currentUser) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        isDark={isDark}
        onToggleDark={() => setIsDark(!isDark)}
      />
    );
  }

  const isDetailOpen = detailBookKey !== null;
  const activeDetailBook = isDetailOpen
    ? books.find(
        (b) => b.id === detailBookKey || String(b.no) === detailBookKey
      ) || null
    : null;

  return (
    <>
      <div
        className={
          isDetailOpen
            ? 'hidden'
            : "min-h-screen bg-[#F2F5FA] dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col font-['Plus_Jakarta_Sans',sans-serif] transition-colors pb-20 md:pb-8"
        }
      >
        {/* 1. Header Aplikasi */}
        <Header
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          isDark={isDark}
          onToggleDark={() => setIsDark(!isDark)}
          onRefresh={handleManualRefresh}
          isRefreshing={isRefreshing}
          diSayaCount={diSayaCount}
          newLogsCount={newLogsCount}
          bellLogGroups={bellNotificationData.groups}
          bellNewLogsCount={bellNotificationData.totalBellLogsCount}
          bellLogIds={bellNotificationData.bellLogIds}
          revisionAlerts={revisionAlerts}
          onSelectRevisionBook={(b) => openBookDetail(b)}
          stuckAlerts={stuckAlerts}
          onSelectStuckBook={(b) => openBookDetail(b)}
          onSelectBellLogBook={(b) => openBookDetail(b, 'catatan')}
          onMarkAllBellLogsRead={handleMarkAllBellLogsRead}
          onOpenLogBaru={openLogTabOnBaru}
          currentUser={currentUser}
          onLogout={handleLogout}
        />

        {/* Indikator kecil "Tersimpan" */}
        {savedNotice && !isDetailOpen && (
          <div className="no-print print:hidden fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-lg shadow-emerald-600/25 flex items-center gap-1.5 animate-fade-in">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{savedNotice}</span>
          </div>
        )}

        {/* 2. Konten Utama */}
      <main
        className={`flex-1 w-full mx-auto py-5 sm:py-6 ${
          activeTab === 'dashboard'
            ? 'max-w-[1328px] px-4 sm:px-5 lg:px-6'
            : 'max-w-7xl px-3 sm:px-6'
        }`}
      >
        <PWAInstallButton variant="banner" />

        {/* Banner Error Firestore yang jelas */}
        {error && (
          <div className="mb-5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 flex items-start justify-between gap-3 shadow-xs animate-fade-in">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Gagal Memproses Data Firestore
                </h4>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5 leading-relaxed">
                  {error}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setError(null)}
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg transition-colors shrink-0"
              title="Tutup pesan"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* STATE LOADING PERTAMA KALI */}
        {loading ? (
          <div className="space-y-5 animate-pulse">
            <div className="h-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800" />
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={`skeleton-card-${i}`}
                  className="h-24 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3"
                />
              ))}
            </div>
            <div className="h-44 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 h-64 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800" />
              <div className="lg:col-span-8 h-64 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800" />
            </div>
          </div>
        ) : (
          /* TAB CONTENT */
          <div>
            {activeTab === 'dashboard' && (
              books.length === 0 ? (
                /* State Kosong yang Rapi saat belum ada buku */
                <div className="max-w-2xl mx-auto my-6 p-7 sm:p-10 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm text-center space-y-5 animate-fade-in">
                  <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 mx-auto flex items-center justify-center">
                    <BookOpen className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                      Belum Ada Data Buku di Cloud Firestore
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                      Halo, <strong>{currentUser.name}</strong>. Mulai dengan menambahkan buku pertama secara manual atau impor daftar buku Anda dari file Excel (.xlsx), CSV, atau Google Sheet.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsAddBookModalOpen(true)}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors"
                    >
                      <BookPlus className="w-4 h-4" />
                      <span>Tambah Buku</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setImportModalState({ isOpen: true, mode: 'csv' })}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Impor Excel / CSV / Sheet</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Download className="w-4 h-4 text-slate-500" />
                      <span>Template Excel (.xlsx)</span>
                    </button>
                  </div>
                </div>
              ) : (
                <DashboardTab
                  books={books}
                  invoices={invoices}
                  legacyInvoiceTglKirim={cloudProfileData?.legacyInvoiceTglKirim}
                  logs={logs}
                  activity={activity}
                  customStatuses={customStatuses}
                  statusGroupOverrides={cloudProfileData?.statusGroupOverrides}
                  statusSelesai={cloudProfileData?.statusSelesai}
                  batasHariStuck={batasHariStuck}
                  revisionSettings={revisionSettings}
                  selectedPeriod={selectedPeriod}
                  onPeriodChange={setSelectedPeriod}
                  monthlyTarget={monthlyTarget}
                  onTabChange={setActiveTab}
                  onOpenLogBaru={openLogTabOnBaru}
                  onOpenRevisionLimitBooks={() => {
                    setBukuNavigationPreset({ group: 'semua', revisiMencapaiBatasOnly: true });
                    setActiveTab('buku');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenStuckBooks={() => {
                    setBukuNavigationPreset({ group: 'semua', stuckOnly: true });
                    setActiveTab('buku');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenLegacyInvoiceModal={() => {
                    setKeuanganSubTab('riwayat');
                    setActiveTab('keuangan');
                    setOpenLegacyInvoiceTrigger({ nonce: Date.now() });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onNavigateKeuangan={(subTab) => {
                    setKeuanganSubTab(subTab);
                    setActiveTab('keuangan');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenSettings={() => setActiveTab('akun')}
                  onFilterStatusFromChart={(status) => {
                    setInitialStatusFilter(status);
                  }}
                  onSelectBook={(b) => openBookDetail(b)}
                  onQuickStatusChange={(book, nextStatus) => {
                    void handleQuickStatusChange(book, nextStatus);
                  }}
                  onFollowUpBook={handleFollowUpBook}
                  hideNominals={hideNominals}
                  onToggleHideNominals={() => setHideNominals((prev) => !prev)}
                />
              )
            )}

            {activeTab === 'buku' && (
              <BukuTab
                books={books}
                logs={logs}
                activity={activity}
                customStatuses={customStatuses}
                statusGroupOverrides={cloudProfileData?.statusGroupOverrides}
                statusDiSaya={cloudProfileData?.statusDiSaya}
                statusSelesai={cloudProfileData?.statusSelesai}
                batasHariStuck={batasHariStuck}
                revisionSettings={revisionSettings}
                packageRates={packageRates}
                onSelectBook={(b) => openBookDetail(b)}
                onAddNewBook={handleAddNewBook}
                onOpenImport={() => setIsWorkbookImportOpen(true)}
                onQuickStatusChange={(book, nextStatus) => {
                  void handleQuickStatusChange(book, nextStatus);
                }}
                onReopenBook={handleReopenBook}
                onFollowUpBook={handleFollowUpBook}
                initialStatusFilter={initialStatusFilter}
                onClearInitialStatusFilter={() => setInitialStatusFilter(null)}
                navigationPreset={bukuNavigationPreset}
                onClearNavigationPreset={() => setBukuNavigationPreset(null)}
              />
            )}

            {activeTab === 'log' && (
              <LogTab
                books={books}
                logs={logs}
                revisionSettings={revisionSettings}
                packageRates={packageRates}
                onUpdateBook={handleUpdateBook}
                onOpenBookCatatan={(b) => openBookDetail(b, 'catatan')}
                onCreateLog={handleCreateLog}
                onUpdateLog={handleUpdateLog}
                onToggleLogStatus={handleToggleLogStatus}
                onDeleteLog={handleDeleteLog}
              />
            )}

            {(activeTab === 'keuangan' || activeTab === 'invoice' || activeTab === 'riwayat') && (
              <KeuanganTab
                books={books}
                invoices={invoices}
                nextInvoiceNumber={cloudProfileData?.nextInvoiceNumber}
                legacyInvoiceTglKirim={cloudProfileData?.legacyInvoiceTglKirim}
                onSelectBook={(b) => openBookDetail(b)}
                onUpdateBook={handleUpdateBook}
                onUpdateBooksBatch={handleUpdateBooksBatch}
                onPublishInvoice={handlePublishInvoice}
                onUpdateInvoiceGroup={handleUpdateInvoiceGroup}
                onMarkInvoiceSent={handleMarkInvoiceSent}
                onVoidInvoice={handleVoidInvoice}
                onAssignLegacyInvoiceNo={handleAssignLegacyInvoiceNo}
                openLegacyInvoiceTrigger={openLegacyInvoiceTrigger}
                onConsumeLegacyInvoiceTrigger={() => setOpenLegacyInvoiceTrigger(null)}
                selectedInvoiceBookId={selectedInvoiceBookId}
                activeSubTab={
                  activeTab === 'invoice'
                    ? 'invoice'
                    : activeTab === 'riwayat'
                    ? 'riwayat'
                    : keuanganSubTab
                }
                onSubTabChange={(sub) => {
                  setKeuanganSubTab(sub);
                  if (activeTab !== 'keuangan') setActiveTab('keuangan');
                }}
                onSelectInvoiceBookId={(id) => setSelectedInvoiceBookId(id)}
                currentUid={currentUser.uid}
                hideNominals={hideNominals}
                onToggleHideNominals={() => setHideNominals((prev) => !prev)}
                activity={activity}
                logs={logs}
                statusSelesai={cloudProfileData?.statusSelesai}
                revisionSettings={revisionSettings}
                packageRates={packageRates}
                onOpenSettings={() => {
                  setActiveTab('akun');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {activeTab === 'akun' && (
              <AkunTab
                currentUser={currentUser}
                onLogout={handleLogout}
                isDark={isDark}
                onToggleDark={() => setIsDark(!isDark)}
                monthlyTarget={monthlyTarget}
                onSaveMonthlyTarget={handleSaveMonthlyTarget}
                books={books}
                invoices={invoices}
                logs={logs}
                activity={activity}
                lastImport={lastImport}
                isRollingBackImport={isRollingBackImport}
                statusGroupOverrides={cloudProfileData?.statusGroupOverrides}
                statusSelesai={cloudProfileData?.statusSelesai}
                batasHariStuck={batasHariStuck}
                onSaveBatasHariStuck={handleSaveBatasHariStuck}
                bellNotifSettings={bellNotifSettings}
                onSaveBellNotifSettings={handleSaveBellNotifSettings}
                packageRates={packageRates}
                onSavePackageRates={handleSavePackageRates}
                revisionSettings={revisionSettings}
                onSaveRevisionSettings={handleSaveRevisionSettings}
                onBulkApplyTariffValues={handleBulkApplyTariffValues}
                nextInvoiceNumber={cloudProfileData?.nextInvoiceNumber}
                computedNextInvoiceSeq={computedNextInvoiceSeq}
                onSaveNextInvoiceNumber={handleSaveNextInvoiceNumber}
                onTabChange={(tab) => {
                  setActiveTab(tab);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenImportCsv={() => setImportModalState({ isOpen: true, mode: 'csv' })}
                onOpenImportSheets={() => setImportModalState({ isOpen: true, mode: 'sheets' })}
                onOpenImportWorkbook={() => setIsWorkbookImportOpen(true)}
                onOpenImportLogs={() => setIsLogImportOpen(true)}
                onRollbackLastImport={handleRollbackLastImport}
              />
            )}
          </div>
        )}
      </main>

      {/* Modal Tambah Buku Baru (dapat diakses dari Empty State Dashboard) */}
      <AddBookModal
        isOpen={isAddBookModalOpen}
        onClose={() => setIsAddBookModalOpen(false)}
        onAddBook={handleAddNewBook}
        nextBookNo={nextBookNo}
        packageRates={packageRates}
      />

      {/* Modal Impor Data CSV / Google Sheet (20/22 kolom) */}
      <DataImportModal
        isOpen={importModalState.isOpen}
        initialMode={importModalState.mode}
        onClose={() => setImportModalState((prev) => ({ ...prev, isOpen: false }))}
        existingBooks={books}
        currentUid={currentUser.uid}
        onImportSuccess={({ created, updated }) => {
          const total = created + updated;
          triggerSavedNotice(`Tersimpan (${total} buku)`);
        }}
        onImportError={(msg) => setError(msg)}
      />

      {/* Modal Impor Log Catatan Per Buku */}
      <LogImportModal
        isOpen={isLogImportOpen}
        onClose={() => setIsLogImportOpen(false)}
        books={books}
        existingLogs={logs}
        currentUid={currentUser.uid}
        onImportSuccess={({ created }) => {
          triggerSavedNotice(`+${created} log catatan diimpor`);
        }}
        onImportError={(msg) => setError(msg)}
      />

      {/* Modal Impor Workbook Multi-Tab + Pemetaan Kolom */}
      <WorkbookImportModal
        isOpen={isWorkbookImportOpen}
        onClose={() => setIsWorkbookImportOpen(false)}
        existingBooks={books}
        existingLogs={logs}
        customStatuses={customStatuses}
        currentUid={currentUser.uid}
        onCustomStatusesAdded={(merged) => setCustomStatuses(merged)}
        onImportSuccess={(summary) => {
          setLastImport(summary);
          triggerSavedNotice(
            `Impor selesai (+${summary.createdBooks} buku, +${summary.createdLogs} log)`
          );
        }}
        onImportError={(msg) => setError(msg)}
      />

      {/* 4. Navigasi Bawah (Mobile Bottom Tabs) */}
      <BottomNav
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        diSayaCount={diSayaCount}
        newLogsCount={newLogsCount}
      />
      </div>

      {/* 3. Halaman / Panel Penuh Detail Buku (/buku/:id) */}
      {isDetailOpen && (
        <BookDetailPage
          book={activeDetailBook}
          bookLogs={
            activeDetailBook
              ? logs.filter(
                  (l) =>
                    l.bookId === activeDetailBook.id || l.bookNo === activeDetailBook.no
                )
              : []
          }
          activity={activity}
          statusGroupOverrides={cloudProfileData?.statusGroupOverrides}
          statusSelesai={cloudProfileData?.statusSelesai}
          batasHariStuck={batasHariStuck}
          revisionSettings={revisionSettings}
          packageRates={packageRates}
          customStatuses={customStatuses}
          isLoading={loading && books.length === 0}
          initialTab={detailTab}
          onTabChange={handleDetailTabChange}
          onBack={closeBookDetail}
          onUpdateBook={handleUpdateBook}
          onQuickStatusChange={handleQuickStatusChange}
          onDeleteBook={handleDeleteBook}
          onCreateBookLog={handleCreateLog}
          onUpdateBookLog={handleUpdateLog}
          onToggleBookLogStatus={handleToggleLogStatus}
          onDeleteBookLog={handleDeleteLog}
          onMarkAllBookLogsDone={handleMarkAllBookLogsDone}
          onReopenBook={handleReopenBook}
          onFollowUpBook={handleFollowUpBook}
          onAddTagihanTambahan={handleAddTagihanTambahan}
          currentUid={currentUser.uid}
        />
      )}

      {/* Konfirmasi Naik Paket Basic -> Standart setelah Buka Kembali */}
      <BasicUpgradeModal
        prompt={reopenBasicUpgradeState?.prompt || null}
        standartRate={packageRates.Standart}
        onKeepBasic={() => setReopenBasicUpgradeState(null)}
        onUpgrade={async () => {
          const target = reopenBasicUpgradeState?.book;
          setReopenBasicUpgradeState(null);
          if (target) {
            await handleUpdateBook(target, { paket: 'Standart' });
          }
        }}
      />

      {/* 4. Toast Global 5 Detik untuk Ubah Status Satu Ketukan + Batalkan */}
      {statusUndoToast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print print:hidden fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white shadow-xl border border-slate-700/80 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              Status diubah ke <strong>{statusUndoToast.nextStatus}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleUndoStatusChange}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors duration-150 motion-reduce:transition-none"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Batalkan</span>
            </button>
            <button
              type="button"
              onClick={dismissStatusUndoToast}
              className="min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-white flex items-center justify-center transition-colors"
              aria-label="Tutup notifikasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 5. Toast Global 5 Detik untuk Toggle Status Log (Baru <-> Selesai) */}
      {logStatusUndoToast && !statusUndoToast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print print:hidden fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-md px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white shadow-xl border border-slate-700/80 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-orange-400 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              Catatan ditandai <strong>{logStatusUndoToast.nextStatus}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleUndoLogStatusChange}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Batalkan</span>
            </button>
            <button
              type="button"
              onClick={dismissLogStatusUndoToast}
              className="min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-white flex items-center justify-center transition-colors"
              aria-label="Tutup notifikasi log"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </>
  );
}
