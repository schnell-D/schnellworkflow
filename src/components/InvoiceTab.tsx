import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Printer,
  Check,
  Receipt,
  CheckSquare,
  Square,
  Plus,
  Trash2,
  AlertCircle,
  Search,
  X,
  ChevronDown,
  ChevronUp,
  Send,
  RotateCcw,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import {
  ActivityEntry,
  BookJob,
  BookLog,
  InvoiceRecord,
  InvoiceRecordItem,
  PackageRates,
  RevisionSettings,
  TagihanTambahanItem,
} from '../types';
import { formatRupiah, formatDateIndo } from '../utils/formatters';
import { getTodayIsoDate } from '../utils/bookHelpers';
import {
  isBookCompletedStatus,
  resolveBookCompletionDate,
  resolveSavedInvoiceNumber,
} from '../utils/invoiceHistoryHelpers';
import {
  BookRevisionInfo,
  DEFAULT_REVISION_SETTINGS,
  buildLogsByBookKeyMap,
  computeBookRevisionInfo,
  getBookRevisionMapKey,
} from '../utils/revisionHelpers';
import {
  DEFAULT_PACKAGE_RATES,
  computeBookTariffCalculation,
} from '../utils/packagePricingHelpers';
import {
  findDuplicateInvoiceConflict,
  formatSequentialInvoiceNo,
  parseSequentialInvoiceSuffix,
  resolveNextInvoiceSeq,
} from '../utils/invoiceNumbering';
import {
  InvoicePrintableSheet,
  PrintableInvoiceRow,
} from './InvoicePrintableSheet';
import {
  buildPrintablePropsFromInvoiceRecord,
  triggerWindowPrintWithTitle,
} from '../utils/invoicePrintHelpers';

export interface BookExtraFee {
  id: string;
  keterangan: string;
  nominal: number;
}

interface SelectableBillingItem {
  itemKey: string;
  itemType: 'book' | 'tagihan_tambahan';
  book: BookJob;
  tagihanTambahan?: TagihanTambahanItem;
  isReadyToBill: boolean;
}

export interface PublishInvoicePayload {
  invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'>;
  bookUpdates: Array<{ book: BookJob; updates: Partial<BookJob> }>;
  usedSequentialNo: number | null;
}

interface InvoiceTabProps {
  books: BookJob[];
  invoices?: InvoiceRecord[];
  nextInvoiceNumber?: number | null;
  selectedBookId?: number | null;
  selectedBookTrigger?: { bookNo: number; nonce: number } | null;
  onConsumeSelectedBookTrigger?: () => void;
  currentUid?: string;
  onUpdateBook?: (book: BookJob, updates: Partial<BookJob>) => Promise<boolean>;
  onPublishInvoice?: (payload: PublishInvoicePayload) => Promise<boolean>;
  onUpdateBooksBatch?: (
    items: Array<{ book: BookJob; updates: Partial<BookJob> }>
  ) => Promise<boolean>;
  onGoToRiwayat?: () => void;
  activity?: ActivityEntry[];
  logs?: BookLog[];
  statusSelesai?: string;
  revisionSettings?: RevisionSettings;
  packageRates?: PackageRates;
}

function addDaysIso(baseIso: string, days: number): string {
  try {
    const parts = baseIso.split('-').map((n) => parseInt(n, 10));
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
      return dt.toISOString().split('T')[0];
    }
    const d = new Date(baseIso);
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
  } catch {
    return getTodayIsoDate();
  }
}

export const InvoiceTab: React.FC<InvoiceTabProps> = ({
  books,
  invoices = [],
  nextInvoiceNumber = null,
  selectedBookId,
  selectedBookTrigger,
  onConsumeSelectedBookTrigger,
  onUpdateBook,
  onPublishInvoice,
  onGoToRiwayat,
  activity,
  logs = [],
  statusSelesai,
  revisionSettings = DEFAULT_REVISION_SETTINGS,
  packageRates = DEFAULT_PACKAGE_RATES,
}) => {
  // 1. Saring buku selesai + item tagihan tambahan yang siap/perlu ditagih
  const finishedBooks = useMemo(() => {
    return books.filter((b) => isBookCompletedStatus(b.statusProgres, statusSelesai));
  }, [books, statusSelesai]);

  const selectableItems = useMemo<SelectableBillingItem[]>(() => {
    const list: SelectableBillingItem[] = [];

    finishedBooks.forEach((book) => {
      const savedNo = resolveSavedInvoiceNumber(book);
      const isReady = book.statusBayar === 'Belum Ditagih' && !savedNo;
      list.push({
        itemKey: `book:${book.id || book.no}`,
        itemType: 'book',
        book,
        isReadyToBill: isReady,
      });
    });

    books.forEach((book) => {
      if (!Array.isArray(book.tagihanTambahan)) return;
      book.tagihanTambahan.forEach((item) => {
        if (item.status === 'Belum Ditagih' && !item.noInvoice) {
          list.push({
            itemKey: `extra:${book.id || book.no}:${item.id}`,
            itemType: 'tagihan_tambahan',
            book,
            tagihanTambahan: item,
            isReadyToBill: true,
          });
        }
      });
    });

    return list;
  }, [finishedBooks, books]);

  const readyToBillItems = useMemo(
    () => selectableItems.filter((item) => item.isReadyToBill),
    [selectableItems]
  );

  // Item terpilih untuk di-invoice
  const [selectedItemKeys, setSelectedItemKeys] = useState<string[]>(() => {
    if (selectedBookId) {
      const match = selectableItems.find(
        (item) => item.itemType === 'book' && item.book.no === selectedBookId
      );
      if (match) return [match.itemKey];
    }
    if (readyToBillItems.length > 0) return [readyToBillItems[0].itemKey];
    return [];
  });

  // Hapus key yang tidak lagi valid (mis. setelah terbit atau data berubah)
  useEffect(() => {
    const validSet = new Set(selectableItems.map((i) => i.itemKey));
    setSelectedItemKeys((prev) => prev.filter((k) => validSet.has(k)));
  }, [selectableItems]);

  // Task per item ('Layout' atau 'Desain')
  const [taskTypes, setTaskTypes] = useState<Record<string, 'Layout' | 'Desain'>>({});

  // Form tagihan & klien
  const [invoiceDate, setInvoiceDate] = useState<string>(() => getTodayIsoDate());
  const nextSeq = useMemo(
    () => resolveNextInvoiceSeq(invoices, books, nextInvoiceNumber),
    [invoices, books, nextInvoiceNumber]
  );
  const autoInvoiceNo = useMemo(
    () => formatSequentialInvoiceNo(nextSeq, invoiceDate),
    [nextSeq, invoiceDate]
  );

  const [isManualInvoiceNo, setIsManualInvoiceNo] = useState<boolean>(false);
  const [invoiceNoInput, setInvoiceNoInput] = useState<string>(() =>
    formatSequentialInvoiceNo(
      resolveNextInvoiceSeq(invoices, books, nextInvoiceNumber),
      getTodayIsoDate()
    )
  );

  useEffect(() => {
    if (!isManualInvoiceNo) {
      setInvoiceNoInput(autoInvoiceNo);
    }
  }, [autoInvoiceNo, isManualInvoiceNo]);

  const [dueDateDays, setDueDateDays] = useState<number>(14);
  const [recipientName, setRecipientName] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [defaultTask, setDefaultTask] = useState<'Layout' | 'Desain'>('Layout');

  // Tambahan biaya per item invoice (kosong secara bawaan, tanpa sample hardcode)
  const [itemExtras, setItemExtras] = useState<Record<string, BookExtraFee[]>>({});
  const [expandedExtras, setExpandedExtras] = useState<Record<string, boolean>>({});
  const [revisionFeeOverrides, setRevisionFeeOverrides] = useState<
    Record<string, { nominal?: number; deleted?: boolean }>
  >({});

  const [isPublishingInvoice, setIsPublishingInvoice] = useState(false);
  const [publishedSuccessRecord, setPublishedSuccessRecord] = useState<InvoiceRecord | null>(null);
  const [officialPrintRecord, setOfficialPrintRecord] = useState<InvoiceRecord | null>(null);
  const printCleanupRef = useRef<(() => void) | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [dismissedTariffWarnings, setDismissedTariffWarnings] = useState<Record<string, boolean>>({});
  const [updatingTariffItemKey, setUpdatingTariffItemKey] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      printCleanupRef.current?.();
      printCleanupRef.current = null;
    };
  }, []);

  // Filter & Pencarian Item
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [bookFilterStatus, setBookFilterStatus] = useState<'semua' | 'siapTagih' | 'terpilih'>(
    'siapTagih'
  );

  useEffect(() => {
    if (!selectedBookTrigger) return;
    const matchBook = selectableItems.find(
      (item) => item.itemType === 'book' && item.book.no === selectedBookTrigger.bookNo
    );
    if (matchBook) {
      setSelectedItemKeys((prev) =>
        prev.includes(matchBook.itemKey) ? prev : [...prev, matchBook.itemKey]
      );
      if (!matchBook.isReadyToBill) {
        setBookFilterStatus('semua');
      }
    }
    onConsumeSelectedBookTrigger?.();
  }, [selectedBookTrigger, selectableItems, onConsumeSelectedBookTrigger]);

  const revisionInfoByBookKey = useMemo(() => {
    const groupedLogs = buildLogsByBookKeyMap(books, logs);
    const map = new Map<string, BookRevisionInfo>();
    books.forEach((b) => {
      const key = getBookRevisionMapKey(b);
      map.set(key, computeBookRevisionInfo(b, groupedLogs.get(key) || [], revisionSettings));
    });
    return map;
  }, [books, logs, revisionSettings]);

  const getEffectiveBookRevisionData = (book: BookJob, itemKey: string) => {
    const revInfo = revisionInfoByBookKey.get(getBookRevisionMapKey(book));
    if (revInfo?.hasInvoiceSnapshot) {
      return {
        paidCount: revInfo.effectivePaidCount,
        fee: revInfo.effectiveExtraFee,
        rate: revInfo.effectiveRatePerUnit,
        isSnapshot: true,
        isDeleted: false,
        isEdited: false,
        defaultFee: revInfo.effectiveExtraFee,
      };
    }

    const defaultPaidCount = revInfo?.paidRevisionsCount ?? 0;
    const defaultFee = revInfo?.computedExtraFee ?? 0;
    const rate = revInfo?.biayaPerRevisi ?? 0;
    const override = revisionFeeOverrides[itemKey];

    if (override?.deleted) {
      return {
        paidCount: defaultPaidCount,
        fee: 0,
        rate,
        isSnapshot: false,
        isDeleted: true,
        isEdited: false,
        defaultFee,
      };
    }

    if (override?.nominal !== undefined) {
      const nextNominal = Math.max(0, Math.round(override.nominal));
      return {
        paidCount: defaultPaidCount,
        fee: nextNominal,
        rate,
        isSnapshot: false,
        isDeleted: false,
        isEdited: nextNominal !== defaultFee,
        defaultFee,
      };
    }

    return {
      paidCount: defaultPaidCount,
      fee: defaultFee,
      rate,
      isSnapshot: false,
      isDeleted: false,
      isEdited: false,
      defaultFee,
    };
  };

  // Item yang tampil di daftar pilihan
  const displayedItems = useMemo(() => {
    return selectableItems.filter((item) => {
      if (bookSearchQuery.trim()) {
        const q = bookSearchQuery.toLowerCase();
        const matchTitle = item.book.judul.toLowerCase().includes(q);
        const matchAuthor = item.book.penulis.toLowerCase().includes(q);
        const matchNo = `#${item.book.no}`.includes(q) || String(item.book.no) === q;
        const matchExtra = item.tagihanTambahan
          ? item.tagihanTambahan.keterangan.toLowerCase().includes(q)
          : false;
        if (!matchTitle && !matchAuthor && !matchNo && !matchExtra) return false;
      }

      if (bookFilterStatus === 'siapTagih' && !item.isReadyToBill) {
        return false;
      }
      if (bookFilterStatus === 'terpilih' && !selectedItemKeys.includes(item.itemKey)) {
        return false;
      }

      return true;
    });
  }, [selectableItems, bookSearchQuery, bookFilterStatus, selectedItemKeys]);

  // Item yang aktif dipilih dalam invoice ini
  const invoicedItems = useMemo(() => {
    return selectableItems.filter((item) => selectedItemKeys.includes(item.itemKey));
  }, [selectableItems, selectedItemKeys]);

  const activeInvoiceNo = invoiceNoInput.trim() || autoInvoiceNo;

  const duplicateConflict = useMemo(() => {
    if (!activeInvoiceNo) return null;
    return findDuplicateInvoiceConflict(activeInvoiceNo, invoices, books);
  }, [activeInvoiceNo, invoices, books]);

  const alreadyBilledSelectedBooks = useMemo(
    () => invoicedItems.filter((item) => item.itemType === 'book' && !item.isReadyToBill),
    [invoicedItems]
  );

  const dueDateStr = useMemo(
    () => addDaysIso(invoiceDate, dueDateDays),
    [invoiceDate, dueDateDays]
  );

  // Perhitungan total tagihan
  const subtotalJasaMurni = invoicedItems.reduce(
    (sum, item) =>
      sum +
      (item.itemType === 'tagihan_tambahan'
        ? item.tagihanTambahan?.nominal || 0
        : item.book.nilaiJasa || 0),
    0
  );

  const totalRevisionFees = invoicedItems.reduce(
    (sum, item) =>
      sum +
      (item.itemType === 'book'
        ? getEffectiveBookRevisionData(item.book, item.itemKey).fee
        : 0),
    0
  );

  const totalExtraAll = invoicedItems.reduce((sum, item) => {
    const extras = itemExtras[item.itemKey] || [];
    const itemExtraTotal = extras.reduce((eSum, e) => eSum + (e.nominal || 0), 0);
    return sum + itemExtraTotal;
  }, 0);

  const totalTagihan = subtotalJasaMurni + totalRevisionFees + totalExtraAll;

  const displayClientName =
    recipientName.trim() || invoicedItems[0]?.book.penulis || 'Klien / Penerbit Buku';

  const toggleSelectItem = (itemKey: string) => {
    setPublishError(null);
    setSelectedItemKeys((prev) =>
      prev.includes(itemKey) ? prev.filter((k) => k !== itemKey) : [...prev, itemKey]
    );
  };

  const handleSelectAllDisplayed = () => {
    const keys = displayedItems.map((item) => item.itemKey);
    setSelectedItemKeys((prev) => Array.from(new Set([...prev, ...keys])));
  };

  const handleDeselectAll = () => {
    setSelectedItemKeys([]);
  };

  const addExtraFeeToItem = (itemKey: string) => {
    const current = itemExtras[itemKey] || [];
    const newEntry: BookExtraFee = {
      id: `extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      keterangan: '',
      nominal: 0,
    };
    setItemExtras({
      ...itemExtras,
      [itemKey]: [...current, newEntry],
    });
    setExpandedExtras((prev) => ({ ...prev, [itemKey]: true }));
  };

  const toggleExpandExtras = (itemKey: string) => {
    setExpandedExtras((prev) => ({ ...prev, [itemKey]: !prev[itemKey] }));
  };

  const updateExtraFeeField = (
    itemKey: string,
    extraId: string,
    field: 'keterangan' | 'nominal',
    value: string
  ) => {
    const current = itemExtras[itemKey] || [];
    setItemExtras({
      ...itemExtras,
      [itemKey]: current.map((item): BookExtraFee => {
        if (item.id !== extraId) return item;
        if (field === 'nominal') {
          const num = parseInt(value.replace(/[^0-9]/g, ''), 10) || 0;
          return { ...item, nominal: num };
        }
        return { ...item, keterangan: value };
      }),
    });
  };

  const removeExtraFeeFromItem = (itemKey: string, extraId: string) => {
    const current = itemExtras[itemKey] || [];
    setItemExtras({
      ...itemExtras,
      [itemKey]: current.filter((item) => item.id !== extraId),
    });
  };

  // Pratinjau Cetak Draf (TIDAK menyimpan apa pun, TIDAK memajukan nomor urut, TIDAK mengubah status buku)
  const handlePrintDraft = () => {
    printCleanupRef.current?.();
    printCleanupRef.current = triggerWindowPrintWithTitle(null);
  };

  const handleTriggerOfficialPrint = (record: InvoiceRecord) => {
    printCleanupRef.current?.();
    printCleanupRef.current = triggerWindowPrintWithTitle(record.noInvoice);
  };

  const handleOpenOfficialPrintFromSuccess = () => {
    if (!publishedSuccessRecord) return;
    const normNo = publishedSuccessRecord.noInvoice.trim().toLowerCase();
    const syncedSnapshot =
      invoices.find(
        (inv) => inv.status === 'Terbit' && inv.noInvoice.trim().toLowerCase() === normNo
      ) || publishedSuccessRecord;

    setPublishedSuccessRecord(null);
    setOfficialPrintRecord(syncedSnapshot);
    handleTriggerOfficialPrint(syncedSnapshot);
  };

  const handleCloseOfficialPrintModal = () => {
    printCleanupRef.current?.();
    printCleanupRef.current = null;
    setOfficialPrintRecord(null);
  };

  // Terbitkan Invoice Resmi
  const handlePublishOfficialInvoice = async () => {
    if (!onPublishInvoice || invoicedItems.length === 0 || isPublishingInvoice) return;

    if (!activeInvoiceNo) {
      setPublishError('Nomor invoice wajib diisi.');
      return;
    }

    if (duplicateConflict) {
      setPublishError(duplicateConflict.detail);
      return;
    }

    if (alreadyBilledSelectedBooks.length > 0) {
      setPublishError(
        `Buku #${alreadyBilledSelectedBooks[0].book.no} (${alreadyBilledSelectedBooks[0].book.judul}) sudah masuk invoice (${alreadyBilledSelectedBooks[0].book.noInvoice || alreadyBilledSelectedBooks[0].book.statusBayar}) dan tidak bisa ditagih ulang nilai jasanya. Gunakan "Tambah Tagihan Tambahan" di detail buku bila ada biaya baru.`
      );
      return;
    }

    setPublishError(null);
    setIsPublishingInvoice(true);

    const invoiceItems: InvoiceRecordItem[] = [];
    const bookUpdatesMap = new Map<string, { book: BookJob; updates: Partial<BookJob> }>();

    const getBookUpdateEntry = (book: BookJob) => {
      const k = book.id || `no:${book.no}`;
      let entry = bookUpdatesMap.get(k);
      if (!entry) {
        entry = { book, updates: {} };
        bookUpdatesMap.set(k, entry);
      }
      return entry;
    };

    invoicedItems.forEach((sel) => {
      const task = taskTypes[sel.itemKey] || defaultTask;
      const validExtras = (itemExtras[sel.itemKey] || [])
        .filter((e) => e.nominal > 0 && e.keterangan.trim() !== '')
        .map((e) => ({
          id: e.id,
          keterangan: e.keterangan.trim(),
          nominal: e.nominal,
        }));
      const extraSum = validExtras.reduce((s, e) => s + e.nominal, 0);
      const tglSelesai = resolveBookCompletionDate(sel.book, {
        activity,
        logs,
        statusSelesai,
      });
      const hlm = sel.book.halamanFinal || sel.book.halamanAwal || 0;

      if (sel.itemType === 'tagihan_tambahan' && sel.tagihanTambahan) {
        const nominal = sel.tagihanTambahan.nominal || 0;
        invoiceItems.push({
          itemType: 'tagihan_tambahan',
          bookId: sel.book.id,
          bookNo: sel.book.no,
          judul: sel.book.judul,
          penulis: sel.book.penulis,
          halaman: hlm,
          paket: sel.book.paket,
          task,
          tglSelesai,
          nilaiJasa: nominal,
          revisiBerbayarSnapshot: 0,
          biayaRevisiSnapshot: 0,
          tarifRevisiSnapshot: 0,
          extraFees: validExtras,
          tagihanTambahanId: sel.tagihanTambahan.id,
          keteranganTambahan: sel.tagihanTambahan.keterangan,
          subtotal: nominal + extraSum,
        });

        const entry = getBookUpdateEntry(sel.book);
        const baseList = entry.updates.tagihanTambahan ?? sel.book.tagihanTambahan ?? [];
        entry.updates.tagihanTambahan = baseList.map((t) =>
          t.id === sel.tagihanTambahan!.id
            ? {
                ...t,
                status: 'Belum Dibayar',
                noInvoice: activeInvoiceNo,
                tglInvoice: invoiceDate,
              }
            : t
        );
      } else {
        const revData = getEffectiveBookRevisionData(sel.book, sel.itemKey);
        const nilaiJasa = sel.book.nilaiJasa || 0;
        invoiceItems.push({
          itemType: 'book',
          bookId: sel.book.id,
          bookNo: sel.book.no,
          judul: sel.book.judul,
          penulis: sel.book.penulis,
          halaman: hlm,
          paket: sel.book.paket,
          task,
          tglSelesai,
          nilaiJasa,
          revisiBerbayarSnapshot: revData.fee > 0 ? revData.paidCount : 0,
          biayaRevisiSnapshot: revData.fee,
          tarifRevisiSnapshot: revData.rate,
          extraFees: validExtras,
          subtotal: nilaiJasa + revData.fee + extraSum,
        });

        const entry = getBookUpdateEntry(sel.book);
        entry.updates.noInvoice = activeInvoiceNo;
        entry.updates.tglInvoice = invoiceDate;
        entry.updates.statusBayar = 'Belum Dibayar';
        if (!revData.isSnapshot) {
          entry.updates.revisiBerbayarSnapshot = revData.fee > 0 ? revData.paidCount : 0;
          entry.updates.biayaRevisiSnapshot = revData.fee;
          entry.updates.tarifRevisiSnapshot = revData.rate;
        }
      }
    });

    const publishedSnapshotPayload: Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'> = {
      noInvoice: activeInvoiceNo,
      tglInvoice: invoiceDate,
      dueDateDays,
      dueDate: dueDateStr,
      clientName: displayClientName,
      clientAddress: recipientAddress.trim() || null,
      defaultTask,
      items: invoiceItems,
      subtotalJasa: subtotalJasaMurni,
      totalBiayaRevisi: totalRevisionFees,
      totalExtra: totalExtraAll,
      totalTagihan,
      status: 'Terbit',
      tglKirim: null,
    };

    const usedSequentialNo = parseSequentialInvoiceSuffix(activeInvoiceNo);
    const ok = await onPublishInvoice({
      invoice: publishedSnapshotPayload,
      bookUpdates: Array.from(bookUpdatesMap.values()),
      usedSequentialNo,
    });

    setIsPublishingInvoice(false);
    if (ok) {
      setPublishedSuccessRecord(publishedSnapshotPayload);
      setIsManualInvoiceNo(false);
      setSelectedItemKeys([]);
      setItemExtras({});
      setExpandedExtras({});
      setRevisionFeeOverrides({});
    }
  };

  // Baris untuk komponen InvoicePrintableSheet (Pratinjau Draf)
  const printableRows = useMemo<PrintableInvoiceRow[]>(() => {
    return invoicedItems.map((sel) => {
      const task = taskTypes[sel.itemKey] || defaultTask;
      const tglSelesai = resolveBookCompletionDate(sel.book, {
        activity,
        logs,
        statusSelesai,
      });
      const hlm = sel.book.halamanFinal || sel.book.halamanAwal || 0;
      const validExtras = (itemExtras[sel.itemKey] || []).filter(
        (e) => e.nominal > 0 && e.keterangan.trim() !== ''
      );

      if (sel.itemType === 'tagihan_tambahan' && sel.tagihanTambahan) {
        return {
          rowKey: sel.itemKey,
          task,
          tglSelesai,
          judul: sel.book.judul,
          penulis: sel.book.penulis,
          paket: sel.book.paket,
          halaman: hlm,
          nilaiJasa: sel.tagihanTambahan.nominal || 0,
          isTagihanTambahan: true,
          keteranganTambahan: sel.tagihanTambahan.keterangan,
          extraLines: validExtras,
        };
      }

      const revData = getEffectiveBookRevisionData(sel.book, sel.itemKey);
      return {
        rowKey: sel.itemKey,
        task,
        tglSelesai,
        judul: sel.book.judul,
        penulis: sel.book.penulis,
        paket: sel.book.paket,
        halaman: hlm,
        nilaiJasa: sel.book.nilaiJasa || 0,
        revisionLine:
          revData.fee > 0
            ? {
                fee: revData.fee,
                paidCount: revData.paidCount,
                description: revData.isSnapshot
                  ? `${revData.paidCount} revisi berbayar`
                  : revData.isEdited
                  ? `${revData.paidCount} revisi melebihi batas gratis (nominal disesuaikan)`
                  : `${revData.paidCount} revisi melebihi batas gratis × ${formatRupiah(revData.rate)}`,
              }
            : null,
        extraLines: validExtras,
      };
    });
  }, [
    invoicedItems,
    taskTypes,
    defaultTask,
    activity,
    logs,
    statusSelesai,
    itemExtras,
    revisionFeeOverrides,
    revisionInfoByBookKey,
  ]);

  return (
    <div className="space-y-6">
      {/* =========================================================================
          PANEL FORM PENGATURAN INVOICE (DISEMBUNYIKAN SAAT CETAK)
          ========================================================================= */}
      <div className="no-print bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-6">
        {/* Header Panel */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Faktur Tagihan (Invoice)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pratinjau draf tidak menyimpan data. Tekan Terbitkan Invoice untuk mencatat nomor resmi.
              </p>
            </div>
          </div>

          {/* Tombol Aksi: Cetak Draf & Terbitkan Invoice */}
          <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto shrink-0">
            <button
              type="button"
              onClick={handlePrintDraft}
              className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-all flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Draf</span>
            </button>

            {onPublishInvoice && (
              <button
                type="button"
                disabled={
                  invoicedItems.length === 0 ||
                  isPublishingInvoice ||
                  Boolean(duplicateConflict) ||
                  alreadyBilledSelectedBooks.length > 0
                }
                onClick={() => {
                  void handlePublishOfficialInvoice();
                }}
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isPublishingInvoice ? 'Menerbitkan...' : 'Terbitkan Invoice'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Banner Error Validasi / Duplikat */}
        {publishError && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{publishError}</span>
          </div>
        )}

        {/* 1. INFORMASI TAGIHAN & KLIEN */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Informasi Tagihan &amp; Klien
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {/* Nomor Invoice */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                  Nomor Invoice:
                </label>
                {isManualInvoiceNo && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsManualInvoiceNo(false);
                      setInvoiceNoInput(autoInvoiceNo);
                      setPublishError(null);
                    }}
                    className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Pakai urutan ({autoInvoiceNo})
                  </button>
                )}
              </div>
              <input
                type="text"
                value={invoiceNoInput}
                placeholder={autoInvoiceNo}
                onChange={(e) => {
                  setIsManualInvoiceNo(true);
                  setInvoiceNoInput(e.target.value);
                  setPublishError(null);
                }}
                className={`w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-white border focus:outline-none focus:ring-2 ${
                  duplicateConflict
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-transparent focus:ring-blue-500'
                }`}
              />
              {duplicateConflict && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 mt-1">
                  {duplicateConflict.detail}
                </p>
              )}
            </div>

            {/* Tanggal Invoice */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Tanggal Invoice:
              </label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value || getTodayIsoDate())}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white border-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Jatuh Tempo */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Jatuh Tempo:
              </label>
              <select
                value={dueDateDays}
                onChange={(e) => setDueDateDays(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white border-none focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value={7}>7 Hari Kalender</option>
                <option value={14}>14 Hari Kalender (Bawaan)</option>
                <option value={30}>30 Hari Kalender</option>
              </select>
            </div>

            {/* Ditagihkan Kepada */}
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Ditagihkan Kepada (Klien):
              </label>
              <input
                type="text"
                value={recipientName}
                placeholder={invoicedItems[0]?.book.penulis || 'Nama Penulis / Penerbit'}
                onChange={(e) => setRecipientName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white border-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Alamat Klien */}
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Alamat Klien:
              </label>
              <input
                type="text"
                value={recipientAddress}
                placeholder="Jl. / Gedung / Kota kantor penerbit atau instansi klien"
                onChange={(e) => setRecipientAddress(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white border-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Opsi Task Bawaan */}
          <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Task Bawaan:</span>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                {(['Layout', 'Desain'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDefaultTask(t)}
                    className={`px-2.5 py-0.5 rounded-md font-bold text-xs transition-colors ${
                      defaultTask === t
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 2. LIST ITEM SIAP TAGIH & TAMBAHAN BIAYA PER BUKU */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Pilih Buku / Tagihan Tambahan
              </label>
              <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-md">
                {invoicedItems.length} item dipilih ({formatRupiah(totalTagihan)})
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleSelectAllDisplayed}
                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Pilih Semua
              </button>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={handleDeselectAll}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Kosongkan
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={bookSearchQuery}
                onChange={(e) => setBookSearchQuery(e.target.value)}
                placeholder="Cari judul buku, penulis, no (#1), atau tagihan tambahan..."
                className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-white border-none focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {bookSearchQuery && (
                <button
                  type="button"
                  onClick={() => setBookSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setBookFilterStatus('siapTagih')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  bookFilterStatus === 'siapTagih'
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Siap Tagih ({readyToBillItems.length})
              </button>
              <button
                type="button"
                onClick={() => setBookFilterStatus('semua')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  bookFilterStatus === 'semua'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Semua ({selectableItems.length})
              </button>
              <button
                type="button"
                onClick={() => setBookFilterStatus('terpilih')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  bookFilterStatus === 'terpilih'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Terpilih ({invoicedItems.length})
              </button>
            </div>
          </div>

          {displayedItems.length === 0 ? (
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 text-center text-xs text-slate-500 border border-slate-100 dark:border-slate-800 space-y-1.5">
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                {bookFilterStatus === 'siapTagih'
                  ? 'Semua buku selesai sudah memiliki tagihan invoice.'
                  : 'Tidak ada item yang cocok dengan filter atau pencarian.'}
              </p>
              {bookFilterStatus !== 'semua' && (
                <button
                  type="button"
                  onClick={() => {
                    setBookSearchQuery('');
                    setBookFilterStatus('semua');
                  }}
                  className="text-blue-600 dark:text-blue-400 font-bold hover:underline"
                >
                  Lihat Semua Buku Selesai
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto p-1.5 border border-slate-200/80 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-800/20">
              {displayedItems.map((sel) => {
                const { book, itemKey, itemType, tagihanTambahan, isReadyToBill } = sel;
                const isSelected = selectedItemKeys.includes(itemKey);
                const currentTask = taskTypes[itemKey] || defaultTask;
                const itemExtraList = itemExtras[itemKey] || [];
                const itemExtraTotal = itemExtraList.reduce((s, e) => s + (e.nominal || 0), 0);
                const revData =
                  itemType === 'book'
                    ? getEffectiveBookRevisionData(book, itemKey)
                    : { paidCount: 0, fee: 0, rate: 0, isSnapshot: false, isDeleted: false, isEdited: false, defaultFee: 0 };
                const baseNominal =
                  itemType === 'tagihan_tambahan'
                    ? tagihanTambahan?.nominal || 0
                    : book.nilaiJasa || 0;
                const isExpanded = !!expandedExtras[itemKey];
                const tariffCalc =
                  itemType === 'book'
                    ? computeBookTariffCalculation(book, packageRates)
                    : null;
                const hasTariffMismatch = Boolean(
                  tariffCalc &&
                    tariffCalc.pages > 0 &&
                    tariffCalc.hasMismatch &&
                    !tariffCalc.hargaKhusus &&
                    book.statusBayar === 'Belum Ditagih' &&
                    !resolveSavedInvoiceNumber(book)
                );

                return (
                  <div
                    key={itemKey}
                    className={`p-2.5 rounded-xl border text-xs transition-all space-y-2 ${
                      isSelected
                        ? 'bg-white dark:bg-slate-900 border-blue-400 dark:border-blue-700 ring-1 ring-blue-300 dark:ring-blue-900 shadow-xs'
                        : 'bg-white/70 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        onClick={() => toggleSelectItem(itemKey)}
                        className="cursor-pointer text-blue-600 shrink-0"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              onClick={() => toggleSelectItem(itemKey)}
                              className="font-bold text-slate-900 dark:text-white truncate cursor-pointer text-xs"
                            >
                              #{book.no} {book.judul}
                            </span>
                            {itemType === 'tagihan_tambahan' && tagihanTambahan ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 shrink-0">
                                Tagihan tambahan: {tagihanTambahan.keterangan}
                              </span>
                            ) : isReadyToBill ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-100 text-[#1A9E7A] dark:bg-emerald-950 dark:text-emerald-400 shrink-0">
                                Siap Tagih
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 shrink-0">
                                Sudah ditagih {book.noInvoice ? `(${book.noInvoice})` : `(${book.statusBayar})`}
                              </span>
                            )}
                            {hasTariffMismatch && tariffCalc && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 shrink-0 tabular-nums">
                                Selisih {formatRupiah(tariffCalc.absDiff)} dari tarif
                              </span>
                            )}
                          </div>
                          <p
                            onClick={() => toggleSelectItem(itemKey)}
                            className="text-[11px] text-slate-500 truncate cursor-pointer mt-0.5"
                          >
                            {book.penulis} <span className="opacity-40">·</span> {book.paket}{' '}
                            <span className="opacity-40">·</span> {book.halamanFinal || book.halamanAwal} hlm.
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                          <select
                            value={currentTask}
                            onChange={(e) =>
                              setTaskTypes({
                                ...taskTypes,
                                [itemKey]: e.target.value as 'Layout' | 'Desain',
                              })
                            }
                            className="py-0.5 px-1.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-800 dark:text-slate-200 border-none focus:outline-none"
                          >
                            <option value="Layout">Layout</option>
                            <option value="Desain">Desain</option>
                          </select>

                          {isSelected && (
                            <button
                              type="button"
                              onClick={() => {
                                if (itemExtraList.length === 0) {
                                  addExtraFeeToItem(itemKey);
                                } else {
                                  toggleExpandExtras(itemKey);
                                }
                              }}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors flex items-center gap-1 ${
                                itemExtraList.length > 0
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50'
                              }`}
                            >
                              <span>
                                {itemExtraList.length > 0
                                  ? `+${itemExtraList.length} Ekstra`
                                  : '+ Ekstra'}
                              </span>
                              {itemExtraList.length > 0 &&
                                (isExpanded ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                ))}
                            </button>
                          )}

                          <div className="text-right min-w-[85px]">
                            <span className="font-extrabold text-xs text-slate-900 dark:text-white tabular-nums block">
                              {formatRupiah(baseNominal + revData.fee + itemExtraTotal)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* PERINGATAN SELISIH NILAI JASA DARI TARIF PAKET */}
                    {isSelected &&
                      hasTariffMismatch &&
                      tariffCalc &&
                      !dismissedTariffWarnings[itemKey] && (
                        <div className="pl-6 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px]">
                            <span className="font-semibold text-amber-900 dark:text-amber-200">
                              Nilai jasa ({formatRupiah(tariffCalc.savedNominal)}) berbeda dari hitungan tarif paket ({tariffCalc.pages} hlm &times; {formatRupiah(tariffCalc.ratePerPage)} = {formatRupiah(tariffCalc.expectedNominal)}).
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {onUpdateBook && (
                                <button
                                  type="button"
                                  disabled={updatingTariffItemKey === itemKey}
                                  onClick={async () => {
                                    setUpdatingTariffItemKey(itemKey);
                                    await onUpdateBook(book, {
                                      nilaiJasa: tariffCalc.expectedNominal,
                                    });
                                    setUpdatingTariffItemKey(null);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold transition-colors"
                                >
                                  {updatingTariffItemKey === itemKey ? 'Menyimpan...' : 'Pakai hitungan'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setDismissedTariffWarnings((prev) => ({
                                    ...prev,
                                    [itemKey]: true,
                                  }))
                                }
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50"
                              >
                                Biarkan
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                    {/* BIAYA REVISI TAMBAHAN PER BUKU */}
                    {isSelected && itemType === 'book' && (revData.paidCount > 0 || revData.fee > 0) && (
                      <div className="pl-6 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                        {revData.isSnapshot ? (
                          revData.fee > 0 && (
                            <div className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 text-[11px]">
                              <span className="font-semibold text-rose-800 dark:text-rose-300">
                                Biaya revisi tambahan tersimpan ({revData.paidCount} revisi berbayar)
                              </span>
                              <span className="font-extrabold text-rose-900 dark:text-rose-200 tabular-nums">
                                +{formatRupiah(revData.fee)}
                              </span>
                            </div>
                          )
                        ) : revData.isDeleted ? (
                          <div className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              Biaya revisi tambahan ({revData.paidCount}x) dihapus dari invoice ini
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevisionFeeOverrides((prev) => {
                                  const next = { ...prev };
                                  delete next[itemKey];
                                  return next;
                                })
                              }
                              className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Pulihkan</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 p-1.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60">
                            <span className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
                              Biaya Revisi Tambahan ({revData.paidCount} revisi berbayar &times;{' '}
                              {formatRupiah(revData.rate)})
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] text-slate-400 font-semibold">Rp</span>
                              <input
                                type="number"
                                min={0}
                                value={revData.fee}
                                aria-label={`Nominal biaya revisi tambahan buku #${book.no}`}
                                onChange={(e) => {
                                  const nextNum = Math.max(0, parseInt(e.target.value, 10) || 0);
                                  setRevisionFeeOverrides((prev) => ({
                                    ...prev,
                                    [itemKey]: { nominal: nextNum, deleted: false },
                                  }));
                                }}
                                className="w-24 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white border border-rose-200 dark:border-rose-800 text-right focus:outline-none tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setRevisionFeeOverrides((prev) => ({
                                    ...prev,
                                    [itemKey]: { deleted: true },
                                  }))
                                }
                                className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                                title="Hapus biaya revisi tambahan dari invoice ini"
                                aria-label={`Hapus biaya revisi buku #${book.no}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* BIAYA TAMBAHAN PER ITEM */}
                    {isSelected && itemExtraList.length > 0 && isExpanded && (
                      <div className="pl-6 pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5 animate-fade-in">
                        <div className="flex items-center justify-between text-[10px] font-bold text-amber-800 dark:text-amber-400">
                          <span>Biaya Tambahan #{book.no}:</span>
                          <button
                            type="button"
                            onClick={() => addExtraFeeToItem(itemKey)}
                            className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Tambah Item</span>
                          </button>
                        </div>

                        {itemExtraList.map((extra) => (
                          <div
                            key={extra.id}
                            className="flex items-center gap-1.5 p-1.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60"
                          >
                            <input
                              type="text"
                              value={extra.keterangan}
                              placeholder="Keterangan (misal: Ongkir revisi fisik dummy)"
                              onChange={(e) =>
                                updateExtraFeeField(itemKey, extra.id, 'keterangan', e.target.value)
                              }
                              className="flex-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white border border-amber-200 dark:border-amber-800 focus:outline-none"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-[10px] text-slate-400 font-semibold">Rp</span>
                              <input
                                type="number"
                                value={extra.nominal || ''}
                                placeholder="0"
                                onChange={(e) =>
                                  updateExtraFeeField(itemKey, extra.id, 'nominal', e.target.value)
                                }
                                className="w-24 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white border border-amber-200 dark:border-amber-800 text-right focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => removeExtraFeeFromItem(itemKey, extra.id)}
                                className="p-1 text-slate-400 hover:text-rose-500 transition-colors"
                                title="Hapus biaya ekstra ini"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* =========================================================================
          PRATINJAU DOKUMEN DRAF UKURAN A4 (DENGAN WATERMARK "DRAF / CONTOH")
          Disembunyikan saat modal Invoice Resmi terbuka agar hanya snapshot resmi yang tercetak
          ========================================================================= */}
      <div className={officialPrintRecord ? 'no-print print:hidden' : ''}>
        <InvoicePrintableSheet
          noInvoice={activeInvoiceNo}
          tglInvoice={invoiceDate}
          dueDate={dueDateStr}
          dueDateDays={dueDateDays}
          clientName={displayClientName}
          clientAddress={recipientAddress}
          statusLabel="Pratinjau Draf"
          statusTone="amber"
          isDraft={true}
          rows={printableRows}
          totalTagihan={totalTagihan}
        />
      </div>

      {/* =========================================================================
          DIALOG SUKSES SETELAH TERBITKAN INVOICE
          ========================================================================= */}
      {publishedSuccessRecord && (
        <div
          className="no-print print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setPublishedSuccessRecord(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-publish-success-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                  Invoice Resmi Terbit
                </span>
                <h3
                  id="invoice-publish-success-title"
                  className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5"
                >
                  Invoice Berhasil Diterbitkan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Snapshot data invoice telah disimpan di Riwayat Invoice.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPublishedSuccessRecord(null)}
                aria-label="Tutup dialog"
                className="p-2 -mr-1 -mt-1 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Nomor Invoice
                </span>
                <span className="font-mono text-sm font-black text-slate-900 dark:text-white truncate block mt-0.5">
                  {publishedSuccessRecord.noInvoice}
                </span>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Total ({publishedSuccessRecord.items.length} item)
                </span>
                <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums block mt-0.5">
                  {formatRupiah(publishedSuccessRecord.totalTagihan)}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleOpenOfficialPrintFromSuccess}
                className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-sm font-extrabold shadow-md flex items-center justify-center gap-2 transition-colors"
              >
                <Printer className="w-5 h-5" />
                <span>Cetak / Simpan PDF</span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPublishedSuccessRecord(null);
                    onGoToRiwayat?.();
                  }}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>Lihat di Riwayat</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPublishedSuccessRecord(null)}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Tutup</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL CETAK / SIMPAN PDF INVOICE RESMI (DARI SNAPSHOT, TANPA WATERMARK)
          ========================================================================= */}
      {officialPrintRecord && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 print:static print:inset-auto print:bg-white print:p-0"
          onClick={handleCloseOfficialPrintModal}
        >
          <div
            className="mx-auto max-w-4xl space-y-3 print:max-w-none print:space-y-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print print:hidden bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:px-5 border border-slate-200 dark:border-slate-800 shadow-lg flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
                  Invoice Resmi (Snapshot Tersimpan)
                </span>
                <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono truncate block">
                  {officialPrintRecord.noInvoice}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => handleTriggerOfficialPrint(officialPrintRecord)}
                  className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak / Simpan PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseOfficialPrintModal}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <X className="w-4 h-4" />
                  <span>Tutup</span>
                </button>
              </div>
            </div>

            <InvoicePrintableSheet
              {...buildPrintablePropsFromInvoiceRecord(officialPrintRecord, {
                books,
                completionDateOptions: { activity, logs, statusSelesai },
                derivedPaymentStatus: 'Belum Dibayar',
              })}
            />
          </div>
        </div>
      )}
    </div>
  );
};
