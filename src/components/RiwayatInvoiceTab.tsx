import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Printer,
  Copy,
  Check,
  Search,
  Receipt,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Pencil,
  Send,
  Ban,
  FilePlus2,
  X,
  CheckSquare,
  Square,
  AlertTriangle,
  MoreVertical,
  Download,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import {
  ActivityEntry,
  BookJob,
  BookLog,
  InvoiceRecord,
} from '../types';
import { getAvailableMonths, SharedAnalyticsOptions } from '../utils/analytics';
import { formatRupiah, formatDateIndo } from '../utils/formatters';
import { getTodayIsoDate } from '../utils/bookHelpers';
import {
  CompletionDateResolveOptions,
  InvoiceGroup,
  bookMatchesSearchFilter,
  buildInvoiceHistorySections,
  groupMatchesSearchFilter,
  isBookCompletedStatus,
  resolveBookCompletionDate,
  resolveSavedInvoiceNumber,
} from '../utils/invoiceHistoryHelpers';
import { computeSharedMonthlyMetrics } from '../utils/monthlyMetrics';
import type {
  InvoicePrintableSheetProps,
  PrintableInvoiceRow,
} from './InvoicePrintableSheet';
import {
  buildPrintablePropsFromInvoiceRecord,
  triggerWindowPrintWithTitle,
} from '../utils/invoicePrintHelpers';
import { exportInvoiceToPdf } from '../utils/invoicePdfExporter';

export interface UpdateInvoiceGroupPayload {
  group: InvoiceGroup;
  noInvoice: string | null;
  tglInvoice: string | null;
  statusBayar: 'Belum Dibayar' | 'Lunas';
  tglDibayar: string | null;
}

export interface MarkInvoiceSentPayload {
  group: InvoiceGroup;
  tglKirim: string;
}

export interface VoidInvoicePayload {
  group: InvoiceGroup;
  voidReason: string;
}

export interface AssignLegacyInvoiceNoPayload {
  books: BookJob[];
  noInvoice: string;
  tglInvoice: string;
  tglDibayar: string | null;
  mergeTargetRecordId?: string | null;
}

interface RiwayatInvoiceTabProps {
  books: BookJob[];
  invoices?: InvoiceRecord[];
  legacyInvoiceTglKirim?: Record<string, string>;
  onSelectBook?: (book: BookJob) => void;
  onGoToInvoiceTab?: (bookId: number) => void;
  onUpdateInvoiceGroup?: (payload: UpdateInvoiceGroupPayload) => Promise<boolean>;
  onMarkInvoiceSent?: (payload: MarkInvoiceSentPayload) => Promise<boolean>;
  onVoidInvoice?: (payload: VoidInvoicePayload) => Promise<boolean>;
  onAssignLegacyInvoiceNo?: (payload: AssignLegacyInvoiceNoPayload) => Promise<boolean>;
  openLegacyInvoiceTrigger?: { nonce: number } | null;
  onConsumeLegacyInvoiceTrigger?: () => void;
  hideNominals?: boolean;
  activity?: ActivityEntry[];
  logs?: BookLog[];
  statusSelesai?: string;
}

type RiwayatStatusFilter = 'Semua' | 'Belum Ditagih' | 'Belum Dibayar' | 'Lunas';

const FILTER_OPTIONS: readonly RiwayatStatusFilter[] = [
  'Semua',
  'Belum Ditagih',
  'Belum Dibayar',
  'Lunas',
] as const;

function addDaysIso(baseIso: string, days: number): string {
  try {
    const parts = baseIso.split('-').map((n) => parseInt(n, 10));
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
      return dt.toISOString().split('T')[0];
    }
    return getTodayIsoDate();
  } catch {
    return getTodayIsoDate();
  }
}

export const RiwayatInvoiceTab: React.FC<RiwayatInvoiceTabProps> = ({
  books,
  invoices = [],
  legacyInvoiceTglKirim = {},
  onSelectBook,
  onUpdateInvoiceGroup,
  onMarkInvoiceSent,
  onVoidInvoice,
  onAssignLegacyInvoiceNo,
  openLegacyInvoiceTrigger,
  onConsumeLegacyInvoiceTrigger,
  hideNominals = true,
  activity,
  logs,
  statusSelesai,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<RiwayatStatusFilter>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [showVoided, setShowVoided] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isMissingDateExpanded, setIsMissingDateExpanded] = useState(false);

  // Action menu & PDF download states
  const [downloadingGroupKey, setDownloadingGroupKey] = useState<string | null>(null);
  const [pdfToastMessage, setPdfToastMessage] = useState<string | null>(null);
  const [pdfErrorMessage, setPdfErrorMessage] = useState<string | null>(null);
  const [openActionMenuKey, setOpenActionMenuKey] = useState<string | null>(null);
  const reprintCleanupRef = useRef<(() => void) | null>(null);
  const pdfToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleCloseMenu = () => setOpenActionMenuKey(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenActionMenuKey(null);
      }
    };
    document.addEventListener('click', handleCloseMenu);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleCloseMenu);
      document.removeEventListener('keydown', handleKeyDown);
      reprintCleanupRef.current?.();
      reprintCleanupRef.current = null;
      if (pdfToastTimerRef.current !== null) {
        window.clearTimeout(pdfToastTimerRef.current);
      }
    };
  }, []);

  const [editGroup, setEditGroup] = useState<InvoiceGroup | null>(null);
  const [editNoInvoice, setEditNoInvoice] = useState('');
  const [editTglInvoice, setEditTglInvoice] = useState('');
  const [editStatusBayar, setEditStatusBayar] = useState<'Belum Dibayar' | 'Lunas'>('Belum Dibayar');
  const [editTglDibayar, setEditTglDibayar] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [sendGroup, setSendGroup] = useState<InvoiceGroup | null>(null);
  const [sendDate, setSendDate] = useState(() => getTodayIsoDate());
  const [isSavingSend, setIsSavingSend] = useState(false);

  const [voidGroup, setVoidGroup] = useState<InvoiceGroup | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);
  const [isSavingVoid, setIsSavingVoid] = useState(false);

  const [payGroup, setPayGroup] = useState<InvoiceGroup | null>(null);
  const [payDate, setPayDate] = useState(() => getTodayIsoDate());
  const [payError, setPayError] = useState<string | null>(null);
  const [isSavingPay, setIsSavingPay] = useState(false);

  const [isLegacyModalOpen, setIsLegacyModalOpen] = useState(false);
  const [legacySelectedBookKeys, setLegacySelectedBookKeys] = useState<string[]>([]);
  const [legacyNoInvoice, setLegacyNoInvoice] = useState('');
  const [legacyTglInvoice, setLegacyTglInvoice] = useState(() => getTodayIsoDate());
  const [legacyTglDibayar, setLegacyTglDibayar] = useState('');
  const [legacyMergeConfirm, setLegacyMergeConfirm] = useState<{
    existingNo: string;
    recordId: string | null;
    countLabel: string;
  } | null>(null);
  const [legacyError, setLegacyError] = useState<string | null>(null);
  const [isSavingLegacy, setIsSavingLegacy] = useState(false);

  const completionDateOptions = useMemo<CompletionDateResolveOptions>(
    () => ({ activity, logs, statusSelesai }),
    [activity, logs, statusSelesai]
  );

  const sharedAnalyticsOptions = useMemo<SharedAnalyticsOptions>(
    () => ({
      activity,
      logs,
      statusSelesai,
      invoices,
      legacyInvoiceTglKirim,
    }),
    [activity, logs, statusSelesai, invoices, legacyInvoiceTglKirim]
  );

  // Buku selesai untuk pengingat tanpa tanggal selesai
  const finishedBooks = useMemo(() => {
    return books.filter((b) => isBookCompletedStatus(b.statusProgres, statusSelesai));
  }, [books, statusSelesai]);

  const booksWithoutCompletionDate = useMemo(() => {
    return finishedBooks.filter(
      (b) => !resolveBookCompletionDate(b, completionDateOptions)
    );
  }, [finishedBooks, completionDateOptions]);

  // Pengelompokan utama: terima seluruh books agar buku pasca-final yang sudah masuk invoice tetap tampil di Belum Dibayar / Lunas
  const sections = useMemo(() => {
    return buildInvoiceHistorySections(books, {
      ...completionDateOptions,
      invoices,
      legacyInvoiceTglKirim,
    });
  }, [books, completionDateOptions, invoices, legacyInvoiceTglKirim]);

  const sharedMonthly = useMemo(() => {
    return computeSharedMonthlyMetrics({
      books,
      invoices,
      legacyInvoiceTglKirim,
      selectedMonth,
      completionOptions: completionDateOptions,
      sections,
    });
  }, [books, invoices, legacyInvoiceTglKirim, selectedMonth, completionDateOptions, sections]);

  const monthOptions = useMemo(
    () => getAvailableMonths(books, sharedAnalyticsOptions),
    [books, sharedAnalyticsOptions]
  );

  // Buku Belum Dibayar / Lunas yang belum punya nomor invoice (untuk modal Isi Nomor Invoice Lama)
  const unnumberedBilledBooks = useMemo(() => {
    return books
      .filter(
        (b) =>
          (b.statusBayar === 'Belum Dibayar' || b.statusBayar === 'Lunas') &&
          !resolveSavedInvoiceNumber(b)
      )
      .sort((a, b) => a.no - b.no);
  }, [books]);

  const missingDateWithNumberGroups = useMemo(() => {
    return sharedMonthly.missingInvoiceDateGroups.filter((g) => g.hasSavedInvoiceNo);
  }, [sharedMonthly.missingInvoiceDateGroups]);

  // Terapkan filter periode bulan (dari fungsi bersama) & pencarian
  const periodAndSearchFiltered = useMemo(() => {
    const bukuSelesai = sharedMonthly.bukuSelesaiBooks.filter((b) =>
      bookMatchesSearchFilter(b, searchQuery)
    );
    const belumDitagih = sharedMonthly.belumDitagihBooks.filter((b) =>
      bookMatchesSearchFilter(b, searchQuery)
    );
    const belumDibayar = sharedMonthly.belumDibayarGroups.filter((g) =>
      groupMatchesSearchFilter(g, searchQuery)
    );
    const lunas = sharedMonthly.dibayarGroups.filter((g) =>
      groupMatchesSearchFilter(g, searchQuery)
    );
    const batal = sharedMonthly.batalGroups.filter((g) =>
      groupMatchesSearchFilter(g, searchQuery)
    );
    const ditagih = sharedMonthly.ditagihGroups.filter((g) =>
      groupMatchesSearchFilter(g, searchQuery)
    );
    return { bukuSelesai, belumDitagih, belumDibayar, lunas, batal, ditagih };
  }, [sharedMonthly, searchQuery]);

  // Hitungan 5 kartu ringkasan (konsisten dengan Dashboard lewat fungsi bersama; Batal selalu dikecualikan)
  const summaryStats = useMemo(() => {
    const bukuSelesaiCount = periodAndSearchFiltered.bukuSelesai.length;
    const belumDitagihCount = periodAndSearchFiltered.belumDitagih.length;
    const belumDitagihNominal = periodAndSearchFiltered.belumDitagih.reduce(
      (sum, b) => sum + (b.nilaiJasa || 0),
      0
    );

    const belumDibayarInvoiceCount = periodAndSearchFiltered.belumDibayar.length;
    const belumDibayarBookCount = periodAndSearchFiltered.belumDibayar.reduce(
      (sum, g) => sum + g.rows.length,
      0
    );
    const belumDibayarNominal = periodAndSearchFiltered.belumDibayar.reduce(
      (sum, g) => sum + g.totalTagihan,
      0
    );

    const lunasInvoiceCount = periodAndSearchFiltered.lunas.length;
    const lunasBookCount = periodAndSearchFiltered.lunas.reduce(
      (sum, g) => sum + g.rows.length,
      0
    );
    const lunasNominal = periodAndSearchFiltered.lunas.reduce(
      (sum, g) => sum + g.totalTagihan,
      0
    );

    const ditagihNominal = periodAndSearchFiltered.ditagih.reduce(
      (sum, g) => sum + g.totalTagihan,
      0
    );
    const totalNilaiJasa = belumDitagihNominal + belumDibayarNominal + lunasNominal;

    return {
      bukuSelesaiCount,
      totalNilaiJasa,
      ditagihNominal,
      belumDitagihCount,
      belumDitagihNominal,
      belumDibayarInvoiceCount,
      belumDibayarBookCount,
      belumDibayarNominal,
      lunasInvoiceCount,
      lunasBookCount,
      lunasNominal,
    };
  }, [periodAndSearchFiltered]);

  const monthLabel =
    selectedMonth === 'all'
      ? 'Semua Periode'
      : monthOptions.find((m) => m.key === selectedMonth)?.label || selectedMonth;

  const renderNominal = (amount: number): React.ReactNode => {
    if (!hideNominals) {
      return formatRupiah(amount);
    }
    return (
      <>
        <span className="print:hidden">Rp •••••</span>
        <span className="hidden print:inline">{formatRupiah(amount)}</span>
      </>
    );
  };

  const triggerWindowPrint = () => {
    reprintCleanupRef.current?.();
    reprintCleanupRef.current = triggerWindowPrintWithTitle(null);
  };

  const showPdfSavedToast = () => {
    setPdfToastMessage('PDF tersimpan di Unduhan');
    if (pdfToastTimerRef.current !== null) {
      window.clearTimeout(pdfToastTimerRef.current);
    }
    pdfToastTimerRef.current = window.setTimeout(() => {
      setPdfToastMessage(null);
      pdfToastTimerRef.current = null;
    }, 4000);
  };

  const handleDownloadGroupPdf = async (group: InvoiceGroup) => {
    if (downloadingGroupKey) return;
    setOpenActionMenuKey(null);
    setPdfErrorMessage(null);
    setDownloadingGroupKey(group.groupKey);
    try {
      const sheetProps = buildReprintSheetProps(group);
      await exportInvoiceToPdf(sheetProps);
      showPdfSavedToast();
    } catch (err) {
      console.error('Gagal membuat PDF invoice:', err);
      setPdfErrorMessage('Gagal membuat file PDF invoice. Silakan coba lagi.');
    } finally {
      setDownloadingGroupKey(null);
    }
  };

  const handleCopyWhatsApp = () => {
    const showBelumDitagih = statusFilter === 'Semua' || statusFilter === 'Belum Ditagih';
    const showBelumDibayar = statusFilter === 'Semua' || statusFilter === 'Belum Dibayar';
    const showLunas = statusFilter === 'Semua' || statusFilter === 'Lunas';

    const formatInvoiceGroupWA = (group: InvoiceGroup, idx: number): string[] => {
      const paidInfo =
        group.status === 'Lunas' && group.tglDibayar
          ? ` (Bayar: ${formatDateIndo(group.tglDibayar)})`
          : '';
      const sentInfo = group.tglKirim ? ` | Kirim: ${formatDateIndo(group.tglKirim)}` : '';
      const voidInfo =
        group.status === 'Batal' && group.voidReason ? ` | Batal: ${group.voidReason}` : '';
      const lines = [
        `${idx + 1}. *${group.invoiceNo}* | Tgl Inv: ${formatDateIndo(group.tglInvoice)} | *${formatRupiah(group.totalTagihan)}* [${group.status}]${paidInfo}${sentInfo}${voidInfo}`,
      ];
      group.rows.forEach((row) => {
        const revLabel =
          row.biayaRevisi > 0
            ? ` — Biaya revisi tambahan: +${formatRupiah(row.biayaRevisi)}`
            : '';
        const extraLabel =
          row.extraFeesTotal > 0
            ? ` — Tambahan biaya: +${formatRupiah(row.extraFeesTotal)}`
            : '';
        lines.push(
          `   - ${row.judul} (${row.penulis}, ${row.halaman} hlm.)${revLabel}${extraLabel}`
        );
      });
      return lines;
    };

    const textLines: string[] = [
      `📑 *REKAP RIWAYAT INVOICE BUKU SELESAI*`,
      `*Periode:* ${monthLabel}`,
      `────────────────────────`,
      `📊 *RINGKASAN:*`,
      `• Buku Selesai: *${summaryStats.bukuSelesaiCount} buku*`,
      `• Total Nilai Jasa: *${formatRupiah(summaryStats.totalNilaiJasa)}*`,
      `• Belum Ditagih: *${formatRupiah(summaryStats.belumDitagihNominal)}* (${summaryStats.belumDitagihCount} buku)`,
      `• Belum Dibayar: *${formatRupiah(summaryStats.belumDibayarNominal)}* (${summaryStats.belumDibayarInvoiceCount} invoice / ${summaryStats.belumDibayarBookCount} item)`,
      `• Lunas: *${formatRupiah(summaryStats.lunasNominal)}* (${summaryStats.lunasInvoiceCount} invoice / ${summaryStats.lunasBookCount} item)`,
    ];

    if (showBelumDitagih) {
      textLines.push(`────────────────────────`);
      textLines.push(`📝 *BELUM DITAGIH (${periodAndSearchFiltered.belumDitagih.length})*`);
      if (periodAndSearchFiltered.belumDitagih.length === 0) {
        textLines.push(`Tidak ada buku belum ditagih.`);
      } else {
        periodAndSearchFiltered.belumDitagih.forEach((b, idx) => {
          textLines.push(
            `${idx + 1}. *${b.judul}* — ${b.penulis} | Selesai: ${formatDateIndo(resolveBookCompletionDate(b, completionDateOptions))} | *${formatRupiah(b.nilaiJasa)}*`
          );
        });
      }
    }

    if (showBelumDibayar) {
      textLines.push(`────────────────────────`);
      textLines.push(`⏳ *BELUM DIBAYAR (${periodAndSearchFiltered.belumDibayar.length})*`);
      if (periodAndSearchFiltered.belumDibayar.length === 0) {
        textLines.push(`Tidak ada invoice belum dibayar.`);
      } else {
        periodAndSearchFiltered.belumDibayar.forEach((g, idx) => {
          textLines.push(...formatInvoiceGroupWA(g, idx));
        });
      }
    }

    if (showLunas) {
      textLines.push(`────────────────────────`);
      textLines.push(`✅ *LUNAS (${periodAndSearchFiltered.lunas.length})*`);
      if (periodAndSearchFiltered.lunas.length === 0) {
        textLines.push(`Tidak ada invoice lunas.`);
      } else {
        periodAndSearchFiltered.lunas.forEach((g, idx) => {
          textLines.push(...formatInvoiceGroupWA(g, idx));
        });
      }
    }

    if (showVoided && periodAndSearchFiltered.batal.length > 0) {
      textLines.push(`────────────────────────`);
      textLines.push(`🚫 *BATAL (${periodAndSearchFiltered.batal.length})*`);
      periodAndSearchFiltered.batal.forEach((g, idx) => {
        textLines.push(...formatInvoiceGroupWA(g, idx));
      });
    }

    navigator.clipboard.writeText(textLines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  // ==================== MODAL OPENERS & HANDLERS ====================

  const openLegacyModal = (preselectedBook?: BookJob) => {
    if (preselectedBook) {
      const k = preselectedBook.id || `no:${preselectedBook.no}`;
      setLegacySelectedBookKeys([k]);
      setLegacyTglInvoice(preselectedBook.tglInvoice || getTodayIsoDate());
      setLegacyTglDibayar(preselectedBook.tglDibayar || '');
    } else {
      setLegacySelectedBookKeys([]);
      setLegacyTglInvoice(getTodayIsoDate());
      setLegacyTglDibayar('');
    }
    setLegacyNoInvoice('');
    setLegacyMergeConfirm(null);
    setLegacyError(null);
    setIsLegacyModalOpen(true);
  };

  useEffect(() => {
    if (openLegacyInvoiceTrigger) {
      openLegacyModal();
      onConsumeLegacyInvoiceTrigger?.();
    }
  }, [openLegacyInvoiceTrigger]);

  const handleToggleLegacyBook = (key: string) => {
    setLegacySelectedBookKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSubmitLegacyModal = async (e: React.FormEvent, confirmMerge = false) => {
    e.preventDefault();
    if (!onAssignLegacyInvoiceNo || isSavingLegacy) return;

    const cleanNo = legacyNoInvoice.trim();
    if (!cleanNo) {
      setLegacyError('Nomor invoice wajib diisi.');
      return;
    }
    if (!legacyTglInvoice.trim()) {
      setLegacyError('Tanggal invoice wajib diisi.');
      return;
    }

    const selectedBooks = unnumberedBilledBooks.filter((b) =>
      legacySelectedBookKeys.includes(b.id || `no:${b.no}`)
    );
    if (selectedBooks.length === 0) {
      setLegacyError('Pilih minimal 1 buku yang akan diberi nomor invoice.');
      return;
    }

    const normNo = cleanNo.toLowerCase();
    const voidedMatch = invoices.find(
      (inv) => inv.status === 'Batal' && inv.noInvoice.trim().toLowerCase() === normNo
    );
    if (voidedMatch) {
      setLegacyError(
        `Nomor invoice "${voidedMatch.noInvoice}" berstatus Batal dan tidak dapat dipakai lagi.`
      );
      return;
    }

    const existingActiveGroup = [...sections.belumDibayar, ...sections.lunas].find(
      (g) => g.hasSavedInvoiceNo && g.invoiceNo.trim().toLowerCase() === normNo
    );

    if (existingActiveGroup && !confirmMerge) {
      setLegacyError(null);
      setLegacyMergeConfirm({
        existingNo: existingActiveGroup.invoiceNo,
        recordId: existingActiveGroup.invoiceRecord?.id || null,
        countLabel: `${existingActiveGroup.rows.length} item (${formatRupiah(existingActiveGroup.totalTagihan)})`,
      });
      return;
    }

    setLegacyError(null);
    setIsSavingLegacy(true);
    const ok = await onAssignLegacyInvoiceNo({
      books: selectedBooks,
      noInvoice: cleanNo,
      tglInvoice: legacyTglInvoice.trim(),
      tglDibayar: legacyTglDibayar.trim() || null,
      mergeTargetRecordId: existingActiveGroup?.invoiceRecord?.id || null,
    });
    setIsSavingLegacy(false);
    if (ok) {
      setIsLegacyModalOpen(false);
      setLegacyMergeConfirm(null);
    }
  };

  const openEditModal = (group: InvoiceGroup) => {
    setEditGroup(group);
    setEditNoInvoice(group.hasSavedInvoiceNo ? group.invoiceNo : '');
    setEditTglInvoice(group.tglInvoice || getTodayIsoDate());
    setEditStatusBayar(group.status === 'Lunas' ? 'Lunas' : 'Belum Dibayar');
    setEditTglDibayar(group.tglDibayar || '');
    setEditError(null);
  };

  const handleSubmitEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editGroup || !onUpdateInvoiceGroup || isSavingEdit) return;

    const cleanNo = editNoInvoice.trim();
    if (cleanNo) {
      const normNo = cleanNo.toLowerCase();
      const conflictInvoice = invoices.find(
        (inv) =>
          inv.id !== editGroup.invoiceRecord?.id &&
          inv.noInvoice.trim().toLowerCase() === normNo
      );
      if (conflictInvoice) {
        setEditError(
          `Nomor invoice "${conflictInvoice.noInvoice}" sudah dipakai invoice lain (${conflictInvoice.status}).`
        );
        return;
      }

      const groupBookIds = new Set(
        editGroup.books.map((b) => b.id || `no:${b.no}`)
      );
      const conflictBook = books.find((b) => {
        const key = b.id || `no:${b.no}`;
        if (groupBookIds.has(key)) return false;
        const bInv = resolveSavedInvoiceNumber(b);
        return bInv && bInv.trim().toLowerCase() === normNo;
      });
      if (conflictBook) {
        setEditError(
          `Nomor invoice "${cleanNo}" sudah dipakai oleh buku #${conflictBook.no} (${conflictBook.judul}).`
        );
        return;
      }
    }

    setEditError(null);
    setIsSavingEdit(true);
    const ok = await onUpdateInvoiceGroup({
      group: editGroup,
      noInvoice: cleanNo || null,
      tglInvoice: editTglInvoice.trim() || null,
      statusBayar: editStatusBayar,
      tglDibayar:
        editStatusBayar === 'Lunas'
          ? editTglDibayar.trim() || getTodayIsoDate()
          : editTglDibayar.trim() || null,
    });
    setIsSavingEdit(false);
    if (ok) {
      setEditGroup(null);
    }
  };

  const openSendModal = (group: InvoiceGroup) => {
    setSendGroup(group);
    setSendDate(group.tglKirim || getTodayIsoDate());
  };

  const handleSubmitSendModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendGroup || !onMarkInvoiceSent || isSavingSend) return;
    setIsSavingSend(true);
    const ok = await onMarkInvoiceSent({
      group: sendGroup,
      tglKirim: sendDate || getTodayIsoDate(),
    });
    setIsSavingSend(false);
    if (ok) {
      setSendGroup(null);
    }
  };

  const openVoidModal = (group: InvoiceGroup) => {
    setVoidGroup(group);
    setVoidReason('');
    setVoidError(null);
  };

  const handleSubmitVoidModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidGroup || !onVoidInvoice || isSavingVoid) return;
    const cleanReason = voidReason.trim();
    if (!cleanReason) {
      setVoidError('Alasan pembatalan wajib diisi.');
      return;
    }
    setVoidError(null);
    setIsSavingVoid(true);
    const ok = await onVoidInvoice({
      group: voidGroup,
      voidReason: cleanReason,
    });
    setIsSavingVoid(false);
    if (ok) {
      setVoidGroup(null);
    }
  };

  const openPayModal = (group: InvoiceGroup) => {
    setPayGroup(group);
    setPayDate(getTodayIsoDate());
    setPayError(null);
  };

  const handleSubmitPayModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payGroup || !onUpdateInvoiceGroup || isSavingPay) return;

    const cleanPayDate = payDate.trim() || getTodayIsoDate();
    if (!cleanPayDate) {
      setPayError('Tanggal bayar wajib diisi.');
      return;
    }

    setPayError(null);
    setIsSavingPay(true);
    const ok = await onUpdateInvoiceGroup({
      group: payGroup,
      noInvoice: payGroup.hasSavedInvoiceNo ? payGroup.invoiceNo : null,
      tglInvoice: payGroup.tglInvoice,
      statusBayar: 'Lunas',
      tglDibayar: cleanPayDate,
    });
    setIsSavingPay(false);
    if (ok) {
      setPayGroup(null);
    } else {
      setPayError('Gagal menyimpan status pelunasan. Silakan coba lagi.');
    }
  };

  const buildReprintSheetProps = (group: InvoiceGroup): InvoicePrintableSheetProps => {
    const rec = group.invoiceRecord;
    if (rec) {
      return buildPrintablePropsFromInvoiceRecord(rec, {
        books,
        completionDateOptions,
        derivedPaymentStatus: group.status,
      });
    }

    const baseDate = group.tglInvoice || getTodayIsoDate();
    const isVoided = group.status === 'Batal';
    const rows: PrintableInvoiceRow[] = group.rows.map((r) => ({
      rowKey: r.rowKey,
      task: 'Layout',
      tglSelesai: r.book
        ? resolveBookCompletionDate(r.book, completionDateOptions)
        : null,
      judul: r.isTagihanTambahan && r.book ? r.book.judul : r.judul,
      penulis: r.penulis,
      paket: r.paket,
      halaman: r.halaman,
      nilaiJasa: r.nilaiJasa,
      isTagihanTambahan: r.isTagihanTambahan,
      keteranganTambahan: r.keteranganTambahan || null,
      revisionLine:
        r.biayaRevisi > 0
          ? {
              fee: r.biayaRevisi,
              paidCount: r.revisiBerbayarCount,
              description: `${r.revisiBerbayarCount} revisi berbayar`,
            }
          : null,
    }));

    return {
      noInvoice: group.invoiceNo,
      tglInvoice: baseDate,
      dueDate: addDaysIso(baseDate, 14),
      dueDateDays: 14,
      clientName: 'Penerbit Akademia Pustaka',
      clientAddress: '',
      statusLabel: isVoided
        ? 'Dibatalkan'
        : group.status === 'Lunas'
        ? 'Lunas'
        : 'Menunggu Pembayaran',
      statusTone: (isVoided
        ? 'slate'
        : group.status === 'Lunas'
        ? 'emerald'
        : 'amber') as 'amber' | 'emerald' | 'slate',
      isDraft: false,
      watermarkText: isVoided ? 'DIBATALKAN' : null,
      rows,
      totalTagihan: group.totalTagihan,
    };
  };

  // ==================== SECTION RENDERER ====================

  const renderInvoiceSection = (
    title: string,
    groups: InvoiceGroup[],
    sectionTotalNominal: number,
    emptyText: string,
    accent: 'amber' | 'emerald' | 'slate'
  ) => {
    const isVoidSection = accent === 'slate';
    const statusBadgeClass =
      accent === 'emerald'
        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
        : accent === 'slate'
        ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';

    return (
      <section className="space-y-3">
        <div className="print-avoid-break-after flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {title} ({groups.length})
          </h3>
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            Total: {renderNominal(sectionTotalNominal)}
          </span>
        </div>

        {groups.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-800">
            {emptyText}
          </div>
        ) : (
          <>
            {/* Tabel Desktop & Cetak A4 (sel digabung per invoice) */}
            <div className="hidden lg:block print:block">
              <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-700">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800/90 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <th className="py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 w-9">
                      No
                    </th>
                    <th className="py-2.5 px-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Nomor Invoice
                    </th>
                    <th className="py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Tanggal Invoice
                    </th>
                    <th className="py-2.5 px-2.5 border border-slate-200 dark:border-slate-700">
                      Judul Buku
                    </th>
                    <th className="py-2.5 px-2.5 border border-slate-200 dark:border-slate-700">
                      Penulis
                    </th>
                    <th className="py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap w-12">
                      Hlm
                    </th>
                    <th className="py-2.5 px-2.5 text-right border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Jumlah Tagihan
                    </th>
                    <th className="py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Status
                    </th>
                    <th className="py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Tgl Bayar
                    </th>
                    <th className="py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Tgl Kirim
                    </th>
                    <th className="no-print print:hidden py-2.5 px-2 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                      Aksi
                    </th>
                  </tr>
                </thead>
                {groups.map((group, groupIdx) => {
                  const rowCount = Math.max(1, group.rows.length);
                  const groupBg = isVoidSection
                    ? 'bg-slate-100/80 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400'
                    : groupIdx % 2 === 1
                    ? 'bg-slate-50/70 dark:bg-slate-800/30'
                    : 'bg-white dark:bg-slate-900';
                  const singleUnnumberedBook =
                    !group.hasSavedInvoiceNo && group.books.length === 1 ? group.books[0] : undefined;

                  return (
                    <tbody key={group.groupKey} className="print-avoid-break">
                      {group.rows.map((row, rowIdx) => (
                        <tr
                          key={row.rowKey}
                          className={`${groupBg} align-top print-avoid-break`}
                        >
                          {rowIdx === 0 && (
                            <>
                              <td
                                rowSpan={rowCount}
                                className="py-2.5 px-2 text-center font-bold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 align-top"
                              >
                                {groupIdx + 1}
                              </td>
                              <td
                                rowSpan={rowCount}
                                className="py-2.5 px-2.5 font-mono text-[11px] font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top"
                              >
                                <span
                                  className={
                                    isVoidSection
                                      ? 'line-through text-slate-400 dark:text-slate-500'
                                      : ''
                                  }
                                >
                                  {group.invoiceNo}
                                </span>
                                {!group.hasSavedInvoiceNo &&
                                  !isVoidSection &&
                                  onAssignLegacyInvoiceNo &&
                                  singleUnnumberedBook && (
                                    <button
                                      type="button"
                                      onClick={() => openLegacyModal(singleUnnumberedBook)}
                                      className="no-print print:hidden mt-1 block px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-sans font-bold hover:bg-blue-100 transition-colors"
                                    >
                                      Isi nomor
                                    </button>
                                  )}
                              </td>
                              <td
                                rowSpan={rowCount}
                                className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300 whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top"
                              >
                                {formatDateIndo(group.tglInvoice)}
                              </td>
                            </>
                          )}

                          <td className="py-2.5 px-2.5 font-semibold text-slate-900 dark:text-slate-100 whitespace-normal break-words border border-slate-200 dark:border-slate-700">
                            <div className={isVoidSection ? 'text-slate-500 dark:text-slate-400' : ''}>
                              {row.judul}
                            </div>
                            {row.biayaRevisi > 0 && (
                              <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[10px] font-semibold border border-rose-200/80 dark:border-rose-800/60 print:bg-transparent print:border-slate-300 print:text-slate-700">
                                <span>
                                  Biaya revisi tambahan ({row.revisiBerbayarCount}x): +
                                  {renderNominal(row.biayaRevisi)}
                                </span>
                              </div>
                            )}
                            {row.extraFeesTotal > 0 && (
                              <div className="mt-1 ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-semibold border border-amber-200/80 dark:border-amber-800/60 print:bg-transparent print:border-slate-300 print:text-slate-700">
                                <span>Tambahan biaya: +{renderNominal(row.extraFeesTotal)}</span>
                              </div>
                            )}
                            {rowIdx === 0 && isVoidSection && group.voidReason && (
                              <div className="mt-1 text-[10px] font-medium text-slate-500 dark:text-slate-400 italic">
                                Alasan batal: {group.voidReason}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-300 whitespace-normal break-words border border-slate-200 dark:border-slate-700">
                            {row.penulis}
                          </td>

                          <td className="py-2.5 px-2 text-center text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap border border-slate-200 dark:border-slate-700">
                            {row.halaman}
                          </td>

                          {rowIdx === 0 && (
                            <>
                              <td
                                rowSpan={rowCount}
                                className={`py-2.5 px-2.5 text-right font-extrabold tabular-nums whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top ${
                                  isVoidSection
                                    ? 'line-through text-slate-400 dark:text-slate-500'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {renderNominal(group.totalTagihan)}
                              </td>
                              <td
                                rowSpan={rowCount}
                                className="py-2.5 px-2 text-center whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top"
                              >
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${statusBadgeClass}`}
                                >
                                  {group.status}
                                </span>
                              </td>
                              <td
                                rowSpan={rowCount}
                                className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300 whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top"
                              >
                                {formatDateIndo(group.tglDibayar)}
                              </td>
                              <td
                                rowSpan={rowCount}
                                className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300 whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top"
                              >
                                {group.tglKirim && !isVoidSection && onMarkInvoiceSent ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openSendModal(group)}
                                      title="Klik untuk ubah tanggal kirim"
                                      className="no-print print:hidden text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                                    >
                                      {formatDateIndo(group.tglKirim)}
                                    </button>
                                    <span className="hidden print:inline">
                                      {formatDateIndo(group.tglKirim)}
                                    </span>
                                  </>
                                ) : (
                                  formatDateIndo(group.tglKirim)
                                )}
                              </td>
                              <td
                                rowSpan={rowCount}
                                className="no-print print:hidden py-2 px-2 border border-slate-200 dark:border-slate-700 align-top"
                              >
                                <div className="relative flex flex-wrap items-center justify-center gap-1 min-w-[168px]">
                                  {!isVoidSection &&
                                    group.status === 'Belum Dibayar' &&
                                    onUpdateInvoiceGroup && (
                                      <button
                                        type="button"
                                        onClick={() => openPayModal(group)}
                                        title="Tandai invoice ini sudah dibayar (Lunas)"
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center gap-1 shadow-2xs transition-colors whitespace-nowrap"
                                      >
                                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                                        <span>Tandai Lunas</span>
                                      </button>
                                    )}

                                  <button
                                    type="button"
                                    disabled={Boolean(downloadingGroupKey)}
                                    onClick={() => {
                                      void handleDownloadGroupPdf(group);
                                    }}
                                    title="Unduh invoice sebagai file PDF"
                                    className="px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-60 disabled:cursor-wait text-blue-700 dark:text-blue-300 text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                  >
                                    {downloadingGroupKey === group.groupKey ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        <span>Membuat PDF...</span>
                                      </>
                                    ) : (
                                      <>
                                        <Download className="w-3 h-3" />
                                        <span>Unduh PDF</span>
                                      </>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const menuId = `desktop-${group.groupKey}`;
                                      setOpenActionMenuKey((prev) =>
                                        prev === menuId ? null : menuId
                                      );
                                    }}
                                    aria-label={`Menu aksi invoice ${group.invoiceNo}`}
                                    aria-expanded={openActionMenuKey === `desktop-${group.groupKey}`}
                                    title="Menu aksi invoice"
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                                  >
                                    <MoreVertical className="w-3.5 h-3.5" />
                                  </button>

                                  {openActionMenuKey === `desktop-${group.groupKey}` && (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      className="absolute right-0 top-full mt-1 z-30 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 text-left"
                                    >
                                      {!isVoidSection &&
                                        group.status === 'Belum Dibayar' &&
                                        onUpdateInvoiceGroup && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setOpenActionMenuKey(null);
                                              openPayModal(group);
                                            }}
                                            className="w-full px-3 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-2 transition-colors"
                                          >
                                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                            <span>Tandai Lunas</span>
                                          </button>
                                        )}
                                      <button
                                        type="button"
                                        disabled={Boolean(downloadingGroupKey)}
                                        onClick={() => {
                                          void handleDownloadGroupPdf(group);
                                        }}
                                        className="w-full px-3 py-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-60 flex items-center gap-2 transition-colors"
                                      >
                                        {downloadingGroupKey === group.groupKey ? (
                                          <>
                                            <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                                            <span>Membuat PDF...</span>
                                          </>
                                        ) : (
                                          <>
                                            <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                            <span>Unduh PDF</span>
                                          </>
                                        )}
                                      </button>
                                      {!isVoidSection && onUpdateInvoiceGroup && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenActionMenuKey(null);
                                            openEditModal(group);
                                          }}
                                          className="w-full px-3 py-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors"
                                        >
                                          <Pencil className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                          <span>Edit Invoice</span>
                                        </button>
                                      )}
                                      {!isVoidSection && onMarkInvoiceSent && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenActionMenuKey(null);
                                            openSendModal(group);
                                          }}
                                          className="w-full px-3 py-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors"
                                        >
                                          <Send className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                          <span>{group.tglKirim ? 'Ubah Tgl Kirim' : 'Tandai Terkirim'}</span>
                                        </button>
                                      )}
                                      {!isVoidSection && group.status === 'Belum Dibayar' && onVoidInvoice && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenActionMenuKey(null);
                                            openVoidModal(group);
                                          }}
                                          className="w-full px-3 py-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 transition-colors"
                                        >
                                          <Ban className="w-3.5 h-3.5 shrink-0" />
                                          <span>Batalkan Invoice</span>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
              </table>
            </div>

            {/* Kartu Bersusun HP & Tablet (tanpa scroll horizontal) */}
            <div className="lg:hidden print:hidden space-y-3">
              {groups.map((group, groupIdx) => {
                const singleUnnumberedBook =
                  !group.hasSavedInvoiceNo && group.books.length === 1 ? group.books[0] : undefined;

                return (
                  <div
                    key={`card-${group.groupKey}`}
                    className={`rounded-2xl border p-3.5 space-y-2.5 ${
                      isVoidSection
                        ? 'border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/50 text-slate-500'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                            #{groupIdx + 1}
                          </span>
                          <span
                            className={`font-mono text-xs font-extrabold whitespace-nowrap ${
                              isVoidSection
                                ? 'line-through text-slate-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {group.invoiceNo}
                          </span>
                          {!group.hasSavedInvoiceNo &&
                            !isVoidSection &&
                            onAssignLegacyInvoiceNo &&
                            singleUnnumberedBook && (
                              <button
                                type="button"
                                onClick={() => openLegacyModal(singleUnnumberedBook)}
                                className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold"
                              >
                                Isi nomor
                              </button>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Tgl Invoice: {formatDateIndo(group.tglInvoice)}</span>
                          {group.tglDibayar && (
                            <span>Tgl Bayar: {formatDateIndo(group.tglDibayar)}</span>
                          )}
                          <span>Tgl Kirim: {formatDateIndo(group.tglKirim)}</span>
                        </div>
                      </div>

                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${statusBadgeClass}`}
                      >
                        {group.status}
                      </span>
                    </div>

                    {isVoidSection && group.voidReason && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                        Alasan batal: {group.voidReason}
                      </div>
                    )}

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {group.rows.map((row) => (
                        <div
                          key={`card-row-${row.rowKey}`}
                          className="py-2 first:pt-0 last:pb-0 space-y-0.5"
                        >
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 whitespace-normal break-words">
                            {row.judul}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="whitespace-normal break-words">{row.penulis}</span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                              {row.halaman} hlm.
                            </span>
                          </div>
                          {row.biayaRevisi > 0 && (
                            <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                              Biaya revisi tambahan ({row.revisiBerbayarCount}x): +
                              {renderNominal(row.biayaRevisi)}
                            </div>
                          )}
                          {row.extraFeesTotal > 0 && (
                            <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Tambahan biaya: +{renderNominal(row.extraFeesTotal)}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Jumlah Tagihan ({group.rows.length} item)
                      </span>
                      <span
                        className={`text-sm font-extrabold tabular-nums ${
                          isVoidSection
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {renderNominal(group.totalTagihan)}
                      </span>
                    </div>

                    <div className="no-print pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 relative">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                        {!isVoidSection &&
                          group.status === 'Belum Dibayar' &&
                          onUpdateInvoiceGroup && (
                            <button
                              type="button"
                              onClick={() => openPayModal(group)}
                              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>Tandai Lunas</span>
                            </button>
                          )}
                        <button
                          type="button"
                          disabled={Boolean(downloadingGroupKey)}
                          onClick={() => {
                            void handleDownloadGroupPdf(group);
                          }}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 disabled:opacity-60 disabled:cursor-wait text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          {downloadingGroupKey === group.groupKey ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Membuat PDF...</span>
                            </>
                          ) : (
                            <>
                              <Download className="w-4 h-4" />
                              <span>Unduh PDF</span>
                            </>
                          )}
                        </button>
                        {!isVoidSection && onUpdateInvoiceGroup && (
                          <button
                            type="button"
                            onClick={() => openEditModal(group)}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const menuId = `mobile-${group.groupKey}`;
                            setOpenActionMenuKey((prev) =>
                              prev === menuId ? null : menuId
                            );
                          }}
                          aria-label={`Menu aksi invoice ${group.invoiceNo}`}
                          aria-expanded={openActionMenuKey === `mobile-${group.groupKey}`}
                          className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center transition-colors"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openActionMenuKey === `mobile-${group.groupKey}` && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 bottom-full mb-1.5 z-30 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-left"
                          >
                            {!isVoidSection &&
                              group.status === 'Belum Dibayar' &&
                              onUpdateInvoiceGroup && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuKey(null);
                                    openPayModal(group);
                                  }}
                                  className="w-full min-h-[44px] px-3.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-2.5"
                                >
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  <span>Tandai Lunas</span>
                                </button>
                              )}
                            <button
                              type="button"
                              disabled={Boolean(downloadingGroupKey)}
                              onClick={() => {
                                void handleDownloadGroupPdf(group);
                              }}
                              className="w-full min-h-[44px] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-blue-950/50 disabled:opacity-60 flex items-center gap-2.5"
                            >
                              {downloadingGroupKey === group.groupKey ? (
                                <>
                                  <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                                  <span>Membuat PDF...</span>
                                </>
                              ) : (
                                <>
                                  <Download className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                  <span>Unduh PDF</span>
                                </>
                              )}
                            </button>
                            {!isVoidSection && onUpdateInvoiceGroup && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuKey(null);
                                  openEditModal(group);
                                }}
                                className="w-full min-h-[44px] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                              >
                                <Pencil className="w-4 h-4 text-slate-500 shrink-0" />
                                <span>Edit Invoice</span>
                              </button>
                            )}
                            {!isVoidSection && onMarkInvoiceSent && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuKey(null);
                                  openSendModal(group);
                                }}
                                className="w-full min-h-[44px] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                              >
                                <Send className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                <span>{group.tglKirim ? 'Ubah Tgl Kirim' : 'Tandai Terkirim'}</span>
                              </button>
                            )}
                            {!isVoidSection && group.status === 'Belum Dibayar' && onVoidInvoice && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuKey(null);
                                  openVoidModal(group);
                                }}
                                className="w-full min-h-[44px] px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5"
                              >
                                <Ban className="w-4 h-4 shrink-0" />
                                <span>Batalkan Invoice</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    );
  };

  const showBelumDitagihSection =
    statusFilter === 'Semua' || statusFilter === 'Belum Ditagih';
  const showBelumDibayarSection =
    statusFilter === 'Semua' || statusFilter === 'Belum Dibayar';
  const showLunasSection = statusFilter === 'Semua' || statusFilter === 'Lunas';

  return (
    <div className="space-y-6">
      {/* 1. Header Filter, Pencarian, & 5 Kartu Ringkasan (Disembunyikan saat cetak) */}
      <div className="no-print print:hidden bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-6 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Receipt className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <span>Data Riwayat Invoice Buku Selesai</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Dikelompokkan berdasarkan invoice resmi terbit, nomor invoice tersimpan, dan buku selesai belum ditagih.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-end lg:self-auto shrink-0">
            {onAssignLegacyInvoiceNo && (
              <button
                type="button"
                onClick={() => openLegacyModal()}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors flex items-center gap-1.5"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>
                  Isi Nomor Invoice Lama
                  {unnumberedBilledBooks.length > 0 ? ` (${unnumberedBilledBooks.length})` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600 dark:text-emerald-400">Tersalin!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Rekap WA</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={triggerWindowPrint}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all flex items-center gap-2 shadow-sm"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Rekap A4</span>
            </button>
          </div>
        </div>

        {/* Kontrol Cari, Periode Bulan, Filter Status, & Tampilkan Batal */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="relative lg:col-span-4">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul, penulis, nomor invoice..."
              className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-base sm:text-xs text-slate-900 dark:text-white border-none focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter periode bulan"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[38px] py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-base sm:text-xs font-bold border-none focus:outline-none cursor-pointer"
            >
              <option value="all">Semua Periode Bulan</option>
              {monthOptions.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            {FILTER_OPTIONS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] sm:min-h-[30px] px-2 py-1 text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Toggle Tampilkan batal */}
        <div className="flex items-center justify-end">
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-600 dark:text-slate-300 select-none">
            <input
              type="checkbox"
              checked={showVoided}
              onChange={(e) => setShowVoided(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>
              Tampilkan batal
              {periodAndSearchFiltered.batal.length > 0
                ? ` (${periodAndSearchFiltered.batal.length})`
                : ''}
            </span>
          </label>
        </div>

        {/* 5 Kartu Ringkasan Berurutan */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200/70 dark:border-slate-800 flex flex-col justify-between">
            <div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider block">
                Buku Selesai
              </span>
              <span className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5 block">
                {summaryStats.bukuSelesaiCount} buku
              </span>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-1">
              berdasarkan tgl selesai
            </span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200/70 dark:border-slate-800 flex flex-col justify-between">
            <div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider block">
                Total Nilai Jasa
              </span>
              <span className="text-lg sm:text-xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums mt-0.5 block">
                {renderNominal(summaryStats.totalNilaiJasa)}
              </span>
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-1 truncate">
              Ditagih (tgl inv): {renderNominal(summaryStats.ditagihNominal)}
            </span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
            <div>
              <span className="text-[10px] text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider block">
                Belum Ditagih ({summaryStats.belumDitagihCount} buku)
              </span>
              <span className="text-lg sm:text-xl font-extrabold text-slate-800 dark:text-slate-100 tabular-nums mt-0.5 block">
                {renderNominal(summaryStats.belumDitagihNominal)}
              </span>
            </div>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-1">
              berdasarkan tgl selesai
            </span>
          </div>

          <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 rounded-2xl border border-amber-200/80 dark:border-amber-900/40 flex flex-col justify-between">
            <div>
              <span className="text-[10px] text-amber-800 dark:text-amber-400 font-bold uppercase tracking-wider block">
                Belum Dibayar ({summaryStats.belumDibayarInvoiceCount} inv)
              </span>
              <span className="text-lg sm:text-xl font-extrabold text-[#F59E0B] dark:text-amber-400 tabular-nums mt-0.5 block">
                {renderNominal(summaryStats.belumDibayarNominal)}
              </span>
              <span className="text-[10px] text-amber-700/80 dark:text-amber-300/70 block mt-0.5">
                {summaryStats.belumDibayarBookCount} item · berdasarkan tgl invoice
              </span>
            </div>
          </div>

          <div className="col-span-2 sm:col-span-1 p-3 bg-emerald-50/60 dark:bg-emerald-950/20 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/40 flex flex-col justify-between">
            <div>
              <span className="text-[10px] text-emerald-800 dark:text-emerald-400 font-bold uppercase tracking-wider block">
                Lunas ({summaryStats.lunasInvoiceCount} inv)
              </span>
              <span className="text-lg sm:text-xl font-extrabold text-[#1A9E7A] dark:text-emerald-400 tabular-nums mt-0.5 block">
                {renderNominal(summaryStats.lunasNominal)}
              </span>
              <span className="text-[10px] text-emerald-700/80 dark:text-emerald-300/70 block mt-0.5">
                {summaryStats.lunasBookCount} item · berdasarkan tgl bayar
              </span>
            </div>
          </div>
        </div>

        {/* Catatan kecil bila ada invoice lama yang belum punya tanggal invoice */}
        {sharedMonthly.missingInvoiceDateCount > 0 && (
          <button
            type="button"
            onClick={() => openLegacyModal()}
            className="w-full text-left px-3.5 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-900/60 hover:border-amber-400 flex items-center justify-between gap-2 text-xs transition-colors"
          >
            <span className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-semibold min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">
                {sharedMonthly.missingInvoiceDateCount} invoice belum punya tanggal invoice
              </span>
            </span>
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 shrink-0 inline-flex items-center gap-0.5">
              <span>Isi Nomor Invoice Lama</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </button>
        )}
      </div>

      {/* Peringatan buku selesai yang belum punya tanggal selesai */}
      {booksWithoutCompletionDate.length > 0 && (
        <div className="no-print print:hidden rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 overflow-hidden">
          <button
            type="button"
            onClick={() => setIsMissingDateExpanded((prev) => !prev)}
            aria-expanded={isMissingDateExpanded}
            className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-amber-100/50 dark:hover:bg-amber-900/25 transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-xs font-bold text-amber-900 dark:text-amber-200 truncate">
                {booksWithoutCompletionDate.length} buku selesai belum punya tanggal selesai
              </span>
            </div>
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 shrink-0">
              <span>{isMissingDateExpanded ? 'Tutup' : 'Lihat'}</span>
              {isMissingDateExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </button>

          {isMissingDateExpanded && (
            <div className="border-t border-amber-200/80 dark:border-amber-900/50 divide-y divide-amber-200/60 dark:divide-amber-900/40 bg-white/70 dark:bg-slate-900/50 max-h-64 overflow-y-auto">
              {booksWithoutCompletionDate.map((book, idx) => (
                <button
                  key={`missing-date-${book.id || book.no}-${idx}`}
                  type="button"
                  onClick={() => onSelectBook?.(book)}
                  className="w-full min-h-[44px] px-4 py-2 text-left flex items-center justify-between gap-3 hover:bg-amber-50/80 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {book.judul}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {book.penulis}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {pdfErrorMessage && (
        <div className="no-print print:hidden p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{pdfErrorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setPdfErrorMessage(null)}
            aria-label="Tutup pesan error"
            className="p-1 text-rose-600 dark:text-rose-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Konten Tabel Riwayat */}
      <div className="printable-report bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-3xl p-4 sm:p-6 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-8 print:shadow-none print:border-none print:rounded-none print:p-0 print:bg-white print:text-slate-900">
        <div className="hidden print:block pb-2 border-b border-slate-300">
          <h1 className="text-base font-extrabold text-slate-900">
            Data Riwayat Invoice Buku Selesai — {monthLabel}
          </h1>
        </div>

        {/* Bagian 1: Belum Ditagih */}
        {showBelumDitagihSection && (
          <section className="space-y-3">
            <div className="print-avoid-break-after flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                Belum Ditagih ({periodAndSearchFiltered.belumDitagih.length})
              </h3>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                Total: {renderNominal(summaryStats.belumDitagihNominal)}
              </span>
            </div>

            {periodAndSearchFiltered.belumDitagih.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-800">
                Tidak ada buku selesai yang belum ditagih.
              </div>
            ) : (
              <>
                <div className="hidden lg:block print:block">
                  <table className="w-full text-left text-xs border-collapse border border-slate-200 dark:border-slate-700">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800/90 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        <th className="py-2.5 px-2.5 text-center border border-slate-200 dark:border-slate-700 w-10">
                          No
                        </th>
                        <th className="py-2.5 px-3 border border-slate-200 dark:border-slate-700">
                          Judul Buku
                        </th>
                        <th className="py-2.5 px-3 border border-slate-200 dark:border-slate-700">
                          Penulis
                        </th>
                        <th className="py-2.5 px-3 text-center border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                          Tgl Selesai
                        </th>
                        <th className="py-2.5 px-3 text-right border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                          Nilai Jasa
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {periodAndSearchFiltered.belumDitagih.map((book, idx) => (
                        <tr
                          key={`unbilled-${book.id || book.no}-${idx}`}
                          className={`print-avoid-break ${
                            idx % 2 === 1
                              ? 'bg-slate-50/70 dark:bg-slate-800/30'
                              : 'bg-white dark:bg-slate-900'
                          }`}
                        >
                          <td className="py-2.5 px-2.5 text-center font-bold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 align-top">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-normal break-words border border-slate-200 dark:border-slate-700 align-top">
                            {book.judul}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-normal break-words border border-slate-200 dark:border-slate-700 align-top">
                            {book.penulis}
                          </td>
                          <td className="py-2.5 px-3 text-center text-slate-600 dark:text-slate-300 whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top">
                            {formatDateIndo(
                              resolveBookCompletionDate(book, completionDateOptions)
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-extrabold text-slate-900 dark:text-white tabular-nums whitespace-nowrap border border-slate-200 dark:border-slate-700 align-top">
                            {renderNominal(book.nilaiJasa)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="lg:hidden print:hidden space-y-2.5">
                  {periodAndSearchFiltered.belumDitagih.map((book, idx) => (
                    <div
                      key={`unbilled-card-${book.id || book.no}-${idx}`}
                      className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 p-3.5 space-y-1.5"
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 whitespace-normal break-words">
                        {book.judul}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-normal break-words">
                        {book.penulis}
                      </div>
                      <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Selesai:{' '}
                          {formatDateIndo(
                            resolveBookCompletionDate(book, completionDateOptions)
                          )}
                        </span>
                        <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {renderNominal(book.nilaiJasa)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {/* Bagian 2: Belum Dibayar */}
        {showBelumDibayarSection &&
          renderInvoiceSection(
            'Belum Dibayar',
            periodAndSearchFiltered.belumDibayar,
            summaryStats.belumDibayarNominal,
            'Tidak ada invoice yang belum dibayar.',
            'amber'
          )}

        {/* Bagian 3: Lunas */}
        {showLunasSection &&
          renderInvoiceSection(
            'Lunas',
            periodAndSearchFiltered.lunas,
            summaryStats.lunasNominal,
            'Tidak ada invoice berstatus lunas pada periode ini.',
            'emerald'
          )}

        {/* Bagian 4 (Opsional): Batal */}
        {showVoided &&
          renderInvoiceSection(
            'Batal',
            periodAndSearchFiltered.batal,
            periodAndSearchFiltered.batal.reduce((s, g) => s + g.totalTagihan, 0),
            'Tidak ada invoice yang dibatalkan pada periode ini.',
            'slate'
          )}
      </div>

      {/* Notifikasi Kecil PDF Tersimpan di Unduhan */}
      {pdfToastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print print:hidden fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-full bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold shadow-xl flex items-center gap-2 whitespace-nowrap"
        >
          <Check className="w-4 h-4 text-emerald-400 dark:text-white shrink-0" />
          <span>{pdfToastMessage}</span>
        </div>
      )}

      {/* ==================== MODAL 2: ISI NOMOR INVOICE LAMA ==================== */}
      {isLegacyModalOpen && (
        <div
          className="no-print print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => !isSavingLegacy && setIsLegacyModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmitLegacyModal(e, false)}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 max-h-[88dvh] overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">
                  Lengkapi Nomor Invoice Lama
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Isi Nomor &amp; Tanggal Invoice Buku Lama
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingLegacy}
                onClick={() => setIsLegacyModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {legacyError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {legacyError}
              </div>
            )}

            {legacyMergeConfirm && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold">Gabungkan ke invoice yang sudah ada?</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed">
                      Nomor invoice <strong className="font-mono">{legacyMergeConfirm.existingNo}</strong> sudah tercatat ({legacyMergeConfirm.countLabel}). Buku yang dipilih akan digabungkan ke kelompok invoice tersebut tanpa mengubah nilai jasa atau status bayarnya.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSavingLegacy}
                    onClick={() => setLegacyMergeConfirm(null)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    Ubah Nomor
                  </button>
                  <button
                    type="button"
                    disabled={isSavingLegacy}
                    onClick={(e) => void handleSubmitLegacyModal(e, true)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                  >
                    {isSavingLegacy ? 'Menyimpan...' : 'Ya, Gabungkan'}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label
                  htmlFor="legacy-no-invoice"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Nomor Invoice <span className="text-rose-500">*</span>
                </label>
                <input
                  id="legacy-no-invoice"
                  type="text"
                  required
                  value={legacyNoInvoice}
                  onChange={(e) => {
                    setLegacyNoInvoice(e.target.value);
                    setLegacyMergeConfirm(null);
                  }}
                  placeholder="Mis. INV-004/2026"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="legacy-tgl-invoice"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Tanggal Invoice <span className="text-rose-500">*</span>
                </label>
                <input
                  id="legacy-tgl-invoice"
                  type="date"
                  required
                  value={legacyTglInvoice}
                  onChange={(e) => setLegacyTglInvoice(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="legacy-tgl-bayar"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Tgl Bayar (opsional)
                </label>
                <input
                  id="legacy-tgl-bayar"
                  type="date"
                  value={legacyTglDibayar}
                  onChange={(e) => setLegacyTglDibayar(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Pilih Buku Tanpa Nomor Invoice ({unnumberedBilledBooks.length})
                </span>
                {unnumberedBilledBooks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allKeys = unnumberedBilledBooks.map((b) => b.id || `no:${b.no}`);
                      setLegacySelectedBookKeys((prev) =>
                        prev.length === allKeys.length ? [] : allKeys
                      );
                    }}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {legacySelectedBookKeys.length === unnumberedBilledBooks.length
                      ? 'Kosongkan Semua'
                      : 'Pilih Semua'}
                  </button>
                )}
              </div>

              {unnumberedBilledBooks.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-700">
                  Semua buku Belum Dibayar dan Lunas sudah memiliki nomor invoice.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                  {unnumberedBilledBooks.map((b) => {
                    const key = b.id || `no:${b.no}`;
                    const checked = legacySelectedBookKeys.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleToggleLegacyBook(key)}
                        className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors ${
                          checked
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              #{b.no} {b.judul}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {b.penulis} · {b.statusBayar}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                          {renderNominal(b.nilaiJasa)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {missingDateWithNumberGroups.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 space-y-2">
                <div className="text-xs font-bold text-amber-800 dark:text-amber-200">
                  Invoice bernomor yang belum punya tanggal invoice ({missingDateWithNumberGroups.length})
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-amber-200/70 dark:divide-amber-900/50 rounded-lg bg-white/80 dark:bg-slate-900/60 border border-amber-200/80 dark:border-amber-900/50">
                  {missingDateWithNumberGroups.map((g) => (
                    <div
                      key={`missing-date-group-${g.groupKey}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {g.invoiceNo}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                          {g.rows.map((r) => r.judul).join(', ')}
                        </span>
                      </div>
                      {onUpdateInvoiceGroup && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsLegacyModalOpen(false);
                            openEditModal(g);
                          }}
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[11px] font-bold hover:bg-amber-200 transition-colors"
                        >
                          Isi tgl invoice
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSavingLegacy}
                onClick={() => setIsLegacyModalOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingLegacy || legacySelectedBookKeys.length === 0}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold"
              >
                {isSavingLegacy ? 'Menyimpan...' : 'Simpan Nomor Invoice'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 3: EDIT INVOICE ==================== */}
      {editGroup && (
        <div
          className="no-print print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => !isSavingEdit && setEditGroup(null)}
        >
          <form
            onSubmit={handleSubmitEditModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider block">
                  Edit Data Invoice
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white font-mono truncate mt-0.5">
                  {editGroup.invoiceNo} ({editGroup.rows.length} item)
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditGroup(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-inv-no"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Nomor Invoice
                </label>
                <input
                  id="edit-inv-no"
                  type="text"
                  value={editNoInvoice}
                  onChange={(e) => setEditNoInvoice(e.target.value)}
                  placeholder="Kosongkan jika belum ada"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-inv-tgl"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Tanggal Invoice
                </label>
                <input
                  id="edit-inv-tgl"
                  type="date"
                  value={editTglInvoice}
                  onChange={(e) => setEditTglInvoice(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-inv-status"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Status Pembayaran
                </label>
                <select
                  id="edit-inv-status"
                  value={editStatusBayar}
                  onChange={(e) => {
                    const next = e.target.value as 'Belum Dibayar' | 'Lunas';
                    setEditStatusBayar(next);
                    if (next === 'Lunas' && !editTglDibayar) {
                      setEditTglDibayar(getTodayIsoDate());
                    }
                  }}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="Belum Dibayar">Belum Dibayar</option>
                  <option value="Lunas">Lunas</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="edit-inv-bayar"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1"
                >
                  Tanggal Bayar
                </label>
                <input
                  id="edit-inv-bayar"
                  type="date"
                  value={editTglDibayar}
                  onChange={(e) => setEditTglDibayar(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditGroup(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold"
              >
                {isSavingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 4: TANDAI TERKIRIM ==================== */}
      {sendGroup && (
        <div
          className="no-print print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => !isSavingSend && setSendGroup(null)}
        >
          <form
            onSubmit={handleSubmitSendModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider block">
                  Tandai Terkirim ke Klien
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white font-mono truncate mt-0.5">
                  {sendGroup.invoiceNo}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingSend}
                onClick={() => setSendGroup(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="send-inv-date"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5"
              >
                Tanggal Kirim Invoice
              </label>
              <input
                id="send-inv-date"
                type="date"
                required
                value={sendDate}
                onChange={(e) => setSendDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingSend}
                onClick={() => setSendGroup(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingSend}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSavingSend ? 'Menyimpan...' : 'Simpan Tgl Kirim'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 5: BATALKAN INVOICE ==================== */}
      {voidGroup && (
        <div
          className="no-print print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => !isSavingVoid && setVoidGroup(null)}
        >
          <form
            onSubmit={handleSubmitVoidModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">
                  Batalkan Invoice
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white font-mono truncate mt-0.5">
                  {voidGroup.invoiceNo} · {formatRupiah(voidGroup.totalTagihan)}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingVoid}
                onClick={() => setVoidGroup(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {voidError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {voidError}
              </div>
            )}

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Invoice akan ditandai <strong>Batal</strong> dan semua buku/item di dalamnya otomatis kembali ke status <strong>Belum Ditagih</strong> sehingga bisa dimasukkan ke invoice baru.
            </p>

            <div>
              <label
                htmlFor="void-reason-input"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5"
              >
                Alasan Pembatalan <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="void-reason-input"
                required
                rows={2}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Mis. Salah pilih buku / nominal tagihan direvisi..."
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingVoid}
                onClick={() => setVoidGroup(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={isSavingVoid || !voidReason.trim()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{isSavingVoid ? 'Membatalkan...' : 'Batalkan Invoice'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL 6: KONFIRMASI TANDAI LUNAS ==================== */}
      {payGroup && (
        <div
          className="no-print print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => !isSavingPay && setPayGroup(null)}
        >
          <form
            onSubmit={handleSubmitPayModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
                  Konfirmasi Pelunasan Invoice
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                  Tandai Invoice Sudah Dibayar
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingPay}
                onClick={() => setPayGroup(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {payError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {payError}
              </div>
            )}

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">
                  Nomor Invoice
                </span>
                <span className="font-mono font-extrabold text-slate-900 dark:text-white text-right">
                  {payGroup.invoiceNo}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">
                  Total Tagihan
                </span>
                <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums text-right">
                  {formatRupiah(payGroup.totalTagihan)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {payGroup.rows.length} item · Tgl Invoice: {formatDateIndo(payGroup.tglInvoice)}
              </div>
            </div>

            <div>
              <label
                htmlFor="mark-paid-tgl-bayar"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5"
              >
                Tgl Bayar <span className="text-rose-500">*</span>
              </label>
              <input
                id="mark-paid-tgl-bayar"
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSavingPay}
                onClick={() => setPayGroup(null)}
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingPay}
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSavingPay ? 'Menyimpan...' : 'Konfirmasi Lunas'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
