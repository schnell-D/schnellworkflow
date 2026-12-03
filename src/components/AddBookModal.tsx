import React, { useEffect, useState } from 'react';
import {
  X,
  BookPlus,
  Palette,
  Barcode,
  Check,
  Calculator,
} from 'lucide-react';
import {
  BookJob,
  HalamanWarnaType,
  StatusIsbnType,
  PaketType,
  KategoriType,
  StatusProgresType,
  PackageRates,
} from '../types';
import { getTodayIsoDate } from '../utils/bookHelpers';
import { formatRupiah } from '../utils/formatters';
import {
  DEFAULT_PACKAGE_RATES,
  computeBookTariffCalculation,
} from '../utils/packagePricingHelpers';
import {
  KATEGORI_BUKU_LIST,
  PAKET_LIST,
  STATUS_WORKFLOW_LIST,
  UKURAN_BUKU_LIST,
} from '../config/masterData';

interface AddBookModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddBook: (newBook: Omit<BookJob, 'no'>) => void;
  nextBookNo: number;
  packageRates?: PackageRates;
}

const UKURAN_OPTIONS = [...UKURAN_BUKU_LIST, 'Custom'];

export const AddBookModal: React.FC<AddBookModalProps> = ({
  isOpen,
  onClose,
  onAddBook,
  nextBookNo,
  packageRates = DEFAULT_PACKAGE_RATES,
}) => {
  const [judul, setJudul] = useState('');
  const [penulis, setPenulis] = useState('');
  const [ukuranBuku, setUkuranBuku] = useState<string>(UKURAN_BUKU_LIST[0]);
  const [customUkuran, setCustomUkuran] = useState('');
  const [halamanWarna, setHalamanWarna] = useState<HalamanWarnaType>('BW');
  const [estimasiHalaman, setEstimasiHalaman] = useState<string>('200');
  const [nilaiJasaInput, setNilaiJasaInput] = useState<string>('');
  const [isNilaiJasaManual, setIsNilaiJasaManual] = useState<boolean>(false);
  const [hargaKhusus, setHargaKhusus] = useState<boolean>(false);

  // Opsi Tambahan
  const [paket, setPaket] = useState<PaketType>('Standart');
  const [kategori, setKategori] = useState<KategoriType>(KATEGORI_BUKU_LIST[0]);
  const [kodeProduksi, setKodeProduksi] = useState(`PRD-2026-${String(nextBookNo).padStart(3, '0')}`);
  const [isbn, setIsbn] = useState('');
  const [statusIsbn, setStatusIsbn] = useState<StatusIsbnType>('Belum ada ISBN');
  const [statusProgres, setStatusProgres] = useState<StatusProgresType>('Di Saya');

  const parsedEstimasi = Math.max(0, parseInt(estimasiHalaman, 10) || 0);
  const cleanNilaiJasa = parseInt(nilaiJasaInput.replace(/\D/g, ''), 10) || 0;
  const tariffCalc = computeBookTariffCalculation(
    {
      paket,
      halamanFinal: 0,
      halamanAwal: parsedEstimasi,
      estimasiHalaman: parsedEstimasi,
      nilaiJasa: cleanNilaiJasa,
      hargaKhusus,
    },
    packageRates
  );

  useEffect(() => {
    if (!isOpen) return;
    setIsNilaiJasaManual(false);
    setHargaKhusus(false);
    setKodeProduksi(`PRD-2026-${String(nextBookNo).padStart(3, '0')}`);
  }, [isOpen, nextBookNo]);

  useEffect(() => {
    if (!isOpen || isNilaiJasaManual || hargaKhusus) return;
    setNilaiJasaInput(parsedEstimasi > 0 ? String(tariffCalc.expectedNominal) : '');
  }, [isOpen, isNilaiJasaManual, hargaKhusus, parsedEstimasi, tariffCalc.expectedNominal]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!judul.trim() || !penulis.trim()) return;

    const finalUkuran = ukuranBuku === 'Custom' ? customUkuran.trim() || 'Custom' : ukuranBuku;
    const hal = Math.max(0, parseInt(estimasiHalaman, 10) || 0);
    const today = getTodayIsoDate();

    const newBookData: Omit<BookJob, 'no'> = {
      judul: judul.trim(),
      penulis: penulis.trim(),
      kategori,
      paket,
      statusProgres,
      tglTerima: today,
      tglSelesaiLayout: null,
      updateTerakhir: today,
      hariBerjalan: 1,
      halamanAwal: hal,
      halamanFinal: 0,
      stuck: 'Tidak',
      nilaiJasa: cleanNilaiJasa,
      ...(hargaKhusus ? { hargaKhusus: true } : {}),
      statusBayar: 'Belum Ditagih',
      tglInvoice: null,
      tglDibayar: null,
      umurPiutang: 0,
      catatanBelumSelesai: '',
      lamaLayoutAwal: 0,
      ukuran: finalUkuran,
      ukuranBuku: finalUkuran,
      halamanWarna,
      estimasiHalaman: hal,
      kodeProduksi: kodeProduksi.trim() || undefined,
      isbn: isbn.trim() || undefined,
      statusIsbn,
    };

    onAddBook(newBookData);
    onClose();

    // Reset form
    setJudul('');
    setPenulis('');
    setIsbn('');
    setNilaiJasaInput('');
    setIsNilaiJasaManual(false);
    setHargaKhusus(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs transition-opacity animate-fade-in">
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden z-10 animate-scale-up">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <BookPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Tambah Buku Baru
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Registrasi proyek buku non-fiksi baru (#{nextBookNo})
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="px-6 py-5 overflow-y-auto space-y-4">
          {/* Judul Buku */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
              Judul Buku <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={judul}
              onChange={(e) => setJudul(e.target.value)}
              placeholder="Contoh: Hukum Perdata Internasional & Bisnis Modern"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Nama Penulis */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
              Nama Penulis <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={penulis}
              onChange={(e) => setPenulis(e.target.value)}
              placeholder="Contoh: Prof. Dr. Hendra Wijaya, S.H., M.H."
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Grid: Ukuran Buku & Estimasi Halaman */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Ukuran Buku */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
                Ukuran Buku
              </label>
              <select
                value={ukuranBuku}
                onChange={(e) => setUkuranBuku(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {UKURAN_OPTIONS.map((uk) => (
                  <option key={uk} value={uk}>
                    {uk === 'Custom' ? 'Custom...' : uk}
                  </option>
                ))}
              </select>

              {ukuranBuku === 'Custom' && (
                <input
                  type="text"
                  value={customUkuran}
                  onChange={(e) => setCustomUkuran(e.target.value)}
                  placeholder="mis. 17,5x25"
                  className="mt-2 w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              )}
            </div>

            {/* Estimasi Halaman */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
                Estimasi Halaman
              </label>
              <div className="relative">
                <input
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={2000}
                  value={estimasiHalaman}
                  onChange={(e) => setEstimasiHalaman(e.target.value)}
                  placeholder="200"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums pr-12"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-medium pointer-events-none">
                  hlm.
                </span>
              </div>
            </div>
          </div>

          {/* Halaman Warna (BW / Half BW / Full Color) */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-blue-500" />
              <span>Halaman Warna</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['BW', 'Half BW', 'Full Color'] as HalamanWarnaType[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setHalamanWarna(mode)}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all text-center ${
                    halamanWarna === mode
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Kategori, Paket & Nilai Jasa */}
          <div className="space-y-2.5 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
                  Kategori
                </label>
                <select
                  value={kategori}
                  onChange={(e) => setKategori(e.target.value as KategoriType)}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {KATEGORI_BUKU_LIST.map((kat) => (
                    <option key={kat} value={kat}>
                      {kat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
                  Paket Layanan
                </label>
                <select
                  value={paket}
                  onChange={(e) => setPaket(e.target.value as PaketType)}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {PAKET_LIST.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
                  Nilai Jasa (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={nilaiJasaInput}
                  onChange={(e) => {
                    setIsNilaiJasaManual(true);
                    setNilaiJasaInput(e.target.value.replace(/[^0-9]/g, ''));
                  }}
                  placeholder="Otomatis dari tarif"
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* Info hitungan tarif otomatis & opsi Harga khusus */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Calculator className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  <span className="tabular-nums">
                    Hitungan tarif: <strong>{tariffCalc.pages} hlm</strong> &times;{' '}
                    <strong>{formatRupiah(tariffCalc.ratePerPage)}</strong> ={' '}
                    <strong className="text-slate-900 dark:text-white">
                      {formatRupiah(tariffCalc.expectedNominal)}
                    </strong>
                  </span>
                  {tariffCalc.isEstimate && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold">
                      berdasarkan estimasi
                    </span>
                  )}
                </div>

                {tariffCalc.pages > 0 && cleanNilaiJasa !== tariffCalc.expectedNominal && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsNilaiJasaManual(false);
                      setNilaiJasaInput(String(tariffCalc.expectedNominal));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold transition-colors shrink-0"
                  >
                    Pakai hitungan
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="add-book-harga-khusus"
                  className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  <input
                    id="add-book-harga-khusus"
                    type="checkbox"
                    checked={hargaKhusus}
                    onChange={(e) => setHargaKhusus(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Harga khusus</span>
                  <span className="text-[11px] font-normal text-slate-400">
                    (lewati peringatan selisih &amp; pembaruan tarif massal)
                  </span>
                </label>

                {!hargaKhusus && tariffCalc.pages > 0 && tariffCalc.hasMismatch && (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold tabular-nums">
                    Selisih {formatRupiah(tariffCalc.absDiff)} dari tarif
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Section: Identitas Produksi & ISBN */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block flex items-center gap-1.5">
              <Barcode className="w-3.5 h-3.5 text-blue-500" />
              <span>Kode Produksi & Status ISBN</span>
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  Kode Produksi
                </label>
                <input
                  type="text"
                  value={kodeProduksi}
                  onChange={(e) => setKodeProduksi(e.target.value)}
                  placeholder="PRD-2026-045"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  Nomor ISBN (Jika Ada)
                </label>
                <input
                  type="text"
                  value={isbn}
                  onChange={(e) => setIsbn(e.target.value)}
                  placeholder="978-623-xxx-xxx-x"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                Status ISBN
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['Belum ada ISBN', 'Pengajuan ISBN', 'ISBN Terbit'] as StatusIsbnType[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusIsbn(st)}
                    className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all text-center ${
                      statusIsbn === st
                        ? st === 'ISBN Terbit'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : st === 'Pengajuan ISBN'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-slate-700 text-white border-slate-700'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Status Progres Awal */}
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block mb-1">
              Status Progres Awal
            </label>
            <select
              value={statusProgres}
              onChange={(e) => setStatusProgres(e.target.value as StatusProgresType)}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              {STATUS_WORKFLOW_LIST.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition-colors shadow-sm flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Simpan Buku Baru</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
