/**
 * Tipe data untuk aplikasi Laporan Pekerjaan Layout Buku non-fiksi Schnell
 */

export type PaketType = 'Basic' | 'Standart' | 'Premium';

export type StandardStatusProgresType =
  | 'Kirim file awal layout'
  | 'Di Saya'
  | 'Di Coped'
  | 'Finishing Saya'
  | 'Di Penulis'
  | 'Finishing Korektor'
  | 'Nunggu ISBN'
  | 'Nunggu ACC Cetak'
  | 'Sudah siap cetak'
  | 'Selesai'
  | 'Koreksi Pasca-Final'
  | 'Masalah saat Kor penulis';

export type StatusProgresType = StandardStatusProgresType | (string & {});

export type StatusBayarType = 'Belum Ditagih' | 'Belum Dibayar' | 'Lunas';

export type StandardKategoriType =
  | 'Ilmu Sosial'
  | 'Olah Raga'
  | 'Administrasi'
  | 'Agama'
  | 'Antropologi & Kebudayaan'
  | 'Arsitektur'
  | 'Bahasa & Sastra'
  | 'Ekonomi Islam'
  | 'Ekonomi/Manajemen'
  | 'Ensiklopedia & Kamus'
  | 'Filsafat'
  | 'Hukum'
  | 'Kesehatan/Kedokteran'
  | 'Komunikasi'
  | 'Metodologi'
  | 'Pariwisata'
  | 'Pendidikan'
  | 'Perpajakan'
  | 'Pertanian'
  | 'Psikologi'
  | 'Sosiologi dan Politik'
  | 'Statistik'
  | 'Teknik dan Ekologi'
  | 'Teknologi Informasi'
  | 'Transportasi';

export type KategoriType = StandardKategoriType | (string & {});

export type HalamanWarnaType = 'BW' | 'Half BW' | 'Full Color';
export type StatusIsbnType = 'ISBN Terbit' | 'Pengajuan ISBN' | 'Belum ada ISBN';

export interface PaketRevisionSetting {
  batasGratis: number;
  biayaPerRevisi: number;
}

export type RevisionSettings = Record<PaketType, PaketRevisionSetting>;

export type PackageRates = Record<PaketType, number>;

export type BellAllowedDari = 'Penulis' | 'Editor' | 'Coped' | 'Penerbit' | 'Korektor';

export interface BellNotificationSettings {
  jenis: Record<LogJenisType, boolean>;
  dari: Record<BellAllowedDari, boolean>;
}

export interface FinalHistoryEntry {
  finalKe: number;
  tglSelesai: string | null;
  tglDibukaKembali?: string | null;
  alasan?: string | null;
  dari?: string | null;
}

export interface TagihanTambahanItem {
  id: string;
  nominal: number;
  keterangan: string;
  tanggal: string; // YYYY-MM-DD
  status: StatusBayarType;
  noInvoice?: string | null;
  tglInvoice?: string | null;
  tglDibayar?: string | null;
}

export interface InvoiceRecordExtraFee {
  id: string;
  keterangan: string;
  nominal: number;
}

export interface InvoiceRecordItem {
  itemType: 'book' | 'tagihan_tambahan';
  bookId?: string;
  bookNo: number;
  judul: string;
  penulis: string;
  halaman: number;
  paket: PaketType;
  task: 'Layout' | 'Desain';
  tglSelesai: string | null;
  nilaiJasa: number;
  revisiBerbayarSnapshot?: number;
  biayaRevisiSnapshot?: number;
  tarifRevisiSnapshot?: number;
  extraFees?: InvoiceRecordExtraFee[];
  tagihanTambahanId?: string | null;
  keteranganTambahan?: string | null;
  subtotal: number;
}

export type InvoiceRecordStatus = 'Terbit' | 'Batal';

export interface InvoiceRecord {
  id?: string;
  noInvoice: string;
  tglInvoice: string; // YYYY-MM-DD
  dueDateDays: number;
  dueDate: string; // YYYY-MM-DD
  clientName: string;
  clientAddress?: string | null;
  defaultTask: 'Layout' | 'Desain';
  items: InvoiceRecordItem[];
  subtotalJasa: number;
  totalBiayaRevisi: number;
  totalExtra: number;
  totalTagihan: number;
  status: InvoiceRecordStatus;
  tglKirim?: string | null;
  voidReason?: string | null;
  voidedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface BookJob {
  id?: string; // Firestore document ID
  no: number;
  judul: string;
  penulis: string;
  kategori: KategoriType;
  paket: PaketType;
  statusProgres: StatusProgresType;
  tglTerima: string | null; // YYYY-MM-DD atau null
  tglSelesaiLayout: string | null; // YYYY-MM-DD atau null
  tglSelesai?: string | null; // Field tanggal selesai buku tersimpan (opsional)
  updateTerakhir: string | null; // YYYY-MM-DD atau null
  hariBerjalan: number;
  halamanAwal: number;
  halamanFinal: number;
  stuck: 'Ya' | 'Tidak';
  nilaiJasa: number; // Rupiah
  hargaKhusus?: boolean; // Tandai harga khusus agar dilewati saat hitung ulang / ubah tarif massal
  statusBayar: StatusBayarType;
  tglInvoice: string | null; // YYYY-MM-DD atau null
  tglDibayar: string | null; // YYYY-MM-DD atau null
  noInvoice?: string | null; // Nomor invoice tersimpan (opsional)
  umurPiutang: number; // Hari sejak invoice jika belum dibayar, 0 jika lunas/belum ditagih
  catatanBelumSelesai: string;
  lamaLayoutAwal: number; // Hari
  // Penghitung Revisi & Snapshot Biaya Revisi Tambahan (opsional, tanpa migrasi massal)
  revisiPenyesuaian?: number; // Koreksi manual jumlah revisi (angka bulat, boleh negatif)
  revisiBerbayarSnapshot?: number | null; // Snapshot jumlah revisi berbayar saat masuk invoice
  biayaRevisiSnapshot?: number | null; // Snapshot nominal biaya revisi tambahan saat masuk invoice
  tarifRevisiSnapshot?: number | null; // Snapshot tarif per revisi saat masuk invoice
  // Riwayat Buka Kembali pasca-final & tagihan tambahan terpisah (opsional)
  riwayatFinal?: FinalHistoryEntry[];
  tagihanTambahan?: TagihanTambahanItem[];
  // Spesifikasi Teknis & Metadata Produksi
  ukuran?: string; // Alias sinkron dari ukuranBuku
  ukuranBuku?: string;
  halamanWarna?: HalamanWarnaType;
  estimasiHalaman?: number;
  kodeProduksi?: string;
  isbn?: string;
  statusIsbn?: StatusIsbnType;
  kelengkapanNaskah?: string[];
  adaPertanyaan?: boolean;
  // Field Tambahan & Metadata Impor
  catatanBuku?: string | null; // Catatan tetap tentang buku ini (bukan log bertanggal)
  catatanBiaya?: string | null;
  catatanLain?: string | null;
  customFields?: Record<string, string | number | null>;
  importId?: string;
}

export interface RevisionNote {
  id: string;
  timestamp: string; // ISO string atau format tanggal
  category:
    | 'Revisi Penulis'
    | 'Korektor / Coped'
    | 'Finishing'
    | 'Cetak Dummy'
    | 'ACC Cetak'
    | 'Kendala'
    | 'Catatan Umum';
  text: string;
}

export type LogJenisType =
  | 'Pertanyaan'
  | 'Revisi'
  | 'Tambahan naskah'
  | 'Masalah'
  | 'Info';
export type LogStatusType = 'Baru' | 'Selesai';

export interface BookLog {
  id?: string;
  bookId: string;
  bookNo: number;
  tanggal: string | null; // "YYYY-MM-DD" atau null
  dari: string; // Boleh string kosong ""
  isi: string;
  jenis: LogJenisType;
  status: LogStatusType;
  source: 'manual' | 'import';
  importId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityEntry {
  id?: string;
  type:
    | 'log_created'
    | 'log_status'
    | 'log_done'
    | 'book_status'
    | 'import_batch'
    | 'import_workbook'
    | 'payment_done'
    | 'book_created'
    | 'tariff_bulk_update'
    | 'book_followup';
  title: string;
  detail: string;
  bookId?: string;
  bookNo?: number;
  judul?: string;
  importId?: string;
  createdAt?: string;
}

export interface LastImportRecord {
  importId: string;
  timestamp: string;
  sourceName: string;
  createdBooks: number;
  updatedBooks: number;
  createdLogs: number;
  problemRowsCount?: number;
}

export interface AuthUser {
  uid: string;
  name: string;
  email: string;
  photoUrl: string;
}

export type KeuanganSubTab = 'ringkasan' | 'invoice' | 'riwayat';

export type TabType = 'dashboard' | 'buku' | 'log' | 'keuangan' | 'akun' | 'invoice' | 'riwayat';
