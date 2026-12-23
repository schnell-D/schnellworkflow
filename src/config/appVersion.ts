export interface AppVersionEntry {
  version: string;
  date: string;
  description: string;
}

/**
 * Nomor versi aplikasi (sumber tunggal untuk chip versi di header).
 * Aturan pembaruan:
 * - "Besar:" menaikkan angka depan dan mereset angka belakang ke 0 (mis. 1.0 -> 2.0)
 * - "Kecil:" menaikkan angka belakang saja (mis. 1.0 -> 1.1 -> 1.2)
 */
export const APP_VERSION = '6.4';

/**
 * Riwayat versi aplikasi (diurutkan dari terbaru ke terlama).
 */
export const APP_VERSION_HISTORY: readonly AppVersionEntry[] = [
  {
    version: '6.4',
    date: '23 Des 2026',
    description: 'Tambah tombol utama Tandai Lunas pada kartu dan baris invoice belum dibayar di Riwayat Invoice beserta dialog konfirmasi Nomor Invoice, Total Tagihan, dan input Tgl Bayar',
  },
  {
    version: '6.3',
    date: '16 Des 2026',
    description: 'Ganti cetak ulang dengan tombol Unduh PDF langsung sisi klien (html2canvas + jsPDF) ukuran A4 tanpa dialog cetak, pemotongan halaman rapi antar baris buku dengan header tabel berulang & total sekali di akhir',
  },
  {
    version: '6.2',
    date: '16 Des 2026',
    description: 'Tambah ekspor PDF invoice resmi dari snapshot tersimpan, dialog sukses pasca-terbit, tombol Cetak / Simpan PDF & menu titik tiga di Riwayat Invoice, watermark DIBATALKAN, nama file PDF otomatis, dan tata letak A4 di HP',
  },
  {
    version: '6.1',
    date: '5 Des 2026',
    description: 'Tambah tampilan poster Rekap ringkas untuk periode Tahun dan Semester di Dashboard dengan angka gabungan, grafik bulanan, komposisi paket & bidang, dan tombol lipat detail operasional',
  },
  {
    version: '6.0',
    date: '5 Des 2026',
    description: 'Ganti pemilih periode Dashboard (Bulan/Semester/Tahun/Semua), selaraskan kartu ringkasan & tren, target periode dinamis, grafik aktivitas adaptif, dan label Kondisi saat ini',
  },
  {
    version: '5.2',
    date: '5 Des 2026',
    description: 'Saring notifikasi lonceng agar hanya menampilkan catatan penting per buku, tambah tombol Tandai semua dibaca, dan tambah pengaturan Notifikasi lonceng di Akun',
  },
  {
    version: '5.1',
    date: '2 Des 2026',
    description: 'Perbaiki penanda Stuck otomatis berdasarkan aktivitas terbaru (>N hari, bawaan 7), tambah penjelasan aktivitas terakhir, tombol tindak lanjut manual, pengaturan Batas Stuck di Akun, dan sinkronkan ke notifikasi',
  },
  {
    version: '5.0',
    date: '2 Des 2026',
    description: 'Pusatkan Tarif & Aturan Paket di Akun, hitung nilai jasa otomatis dengan indikator selisih & harga khusus, konfirmasi naik paket Basic ke Standart saat revisi, hitung ulang massal dengan pratinjau, dan peringatan selisih tarif di Invoice',
  },
  {
    version: '4.2',
    date: '2 Des 2026',
    description: 'Samakan hitungan bulanan Dashboard dan Keuangan lewat satu fungsi bersama, tambah keterangan basis tanggal per kartu Dashboard, dan tambah pengingat invoice tanpa tanggal invoice',
  },
  {
    version: '4.1',
    date: '2 Des 2026',
    description: 'Perbaiki aturan penghitung revisi agar hanya menghitung Revisi dari Penulis/Editor/Coped/Penerbit, tambah ikon edit cepat pada semua catatan, dan tampilkan rincian penjelasan hitungan di detail buku',
  },
  {
    version: '4.0',
    date: '1 Des 2026',
    description: 'Pisahkan pratinjau draf & terbit invoice resmi, penomoran otomatis berurutan, catat Tgl Kirim, batalkan invoice, isi nomor invoice lama, dan fitur Buka Kembali koreksi pasca-final',
  },
  {
    version: '3.0',
    date: '28 Nov 2026',
    description: 'Tambah penghitung revisi per buku, peringatan batas revisi gratis, notifikasi & filter, penyesuaian manual, dan biaya revisi tambahan di invoice',
  },
  {
    version: '2.3',
    date: '23 Nov 2026',
    description: 'Perbaiki tata letak cetak/PDF pada Cetak Invoice & Cetak Rekap A4 agar total hanya sekali di akhir dan baris buku tidak terpotong',
  },
  {
    version: '2.2',
    date: '17 Nov 2026',
    description: 'Sempurnakan prioritas Tgl Selesai, tambah input manual & isi otomatis tglSelesai, serta peringatan buku tanpa tanggal selesai',
  },
  {
    version: '2.1',
    date: '17 Nov 2026',
    description: 'Perbaiki sumber tanggal Tgl Selesai pada Invoice, Riwayat Invoice, Salin Rekap WA, dan Cetak Rekap A4',
  },
  {
    version: '2.0',
    date: '16 Nov 2026',
    description: 'Desain ulang Riwayat Invoice per nomor invoice, 3 bagian berurutan, dan tombol sembunyikan nominal',
  },
  {
    version: '1.1',
    date: '16 Nov 2026',
    description: 'Perbaiki badge tab Buku agar menghitung buku berstatus Di Saya secara realtime',
  },
  {
    version: '1.0',
    date: '16 Nov 2026',
    description: 'Versi awal',
  },
];
