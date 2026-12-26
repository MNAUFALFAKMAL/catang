# Catang

Catang adalah PWA catatan keuangan pribadi bergaya pop-art comic print. Cukup ucapkan atau ketik transaksi sehari-hari, sebut dompetnya (Cash, GoPay, Dana), dan Catang merapikan nominal, kategori, serta saldo tiap dompet.

## Fitur

- Catat pemasukan, pengeluaran, dan pindah saldo antar dompet lewat suara atau ketikan.
- Parser bahasa Indonesia santai: "Ngojek 85 ribu masuk gopay", "Bensin 20 ribu cash", "Tarik tunai gopay 100 ribu", "Dana tuker cash 50 ribu".
- Saldo berjalan per dompet (saldo awal + pemasukan - pengeluaran +/- transfer), total kekayaan, dan saldo bulanan.
- Anggaran bulanan opsional dengan peringatan saat pemakaian mendekati atau melewati batas.
- Laporan bulanan: komposisi pengeluaran/pemasukan, tren 6 bulan, rata-rata harian, dan pengeluaran terbesar.
- Pencarian, filter jenis, dan filter dompet di daftar transaksi.
- Voice note tersimpan bersama transaksi (diputar ulang dari struk detail).
- Cadangkan dan impor data lewat file JSON, plus reset total.
- Data contoh siap pakai yang otomatis terganti saat transaksi asli pertama disimpan.
- 100% lokal: tanpa akun, tanpa server, tanpa dependency eksternal. Bisa dipasang dan dipakai offline.

## Menjalankan

Butuh Node.js 20 atau lebih baru. Tidak ada dependency yang perlu diinstal.

```powershell
npm start
```

Buka `http://127.0.0.1:4173`. Untuk mencoba dari ponsel di jaringan yang sama:

```powershell
$env:HOST='0.0.0.0'; npm start
```

Lalu buka `http://<IP-komputer>:4173`. Catatan: mikrofon dan service worker butuh `localhost` atau HTTPS.

## Tes

```powershell
npm test
```

Tes unit memeriksa parser kalimat Indonesia, format rupiah/tanggal, katalog kategori, dan dompet.

## Struktur

```
index.html               kerangka aplikasi, sprite ikon, onboarding
manifest.webmanifest     metadata PWA
sw.js                    service worker precache shell
server.mjs               server statis Node tanpa dependency
assets/css/styles.css    sistem visual pop-art
assets/js/app.js         state, render, aksi, sheet, audio, impor/ekspor
assets/js/parser.js      parser kalimat jadi transaksi
assets/js/voice.js       rekam suara + transkripsi (Web Speech API)
assets/js/store.js       wrapper IndexedDB
assets/js/format.js      format rupiah, angka, tanggal, durasi
assets/js/categories.js  kategori dan dompet
assets/fonts/            Archivo Black dan Inter (woff2 lokal)
assets/icons/            ikon PWA
tests/parser.test.mjs    tes unit
```

## Cara pakai singkat

1. Pilih **Coba dengan data contoh** atau **Mulai dari nol** saat pertama buka.
2. Isi saldo awal tiap dompet di menu **Atur** bila perlu.
3. Tekan tombol mikrofon merah di tengah bawah (atau tombol **Catat pakai suara** di beranda).
   Bisa rekam suara, mengetik kalimat, atau memilih contoh.
4. Periksa hasil di lembar draf (nominal, jenis, dompet, kategori, tanggal), lalu simpan.
5. Pindah saldo: pilih jenis **Pindah**, tentukan dompet asal dan tujuan, isi nominal.

Contoh kalimat:

- `Ngojek 85 ribu masuk gopay`
- `Bensin 20 ribu cash`
- `Tarik tunai gopay 100 ribu`
- `Top up gopay 50 ribu dari cash`
- `Dana tuker cash 100 ribu`
- `cash dapat 10 ribu gopay berkurang`

## Batasan

- Transkripsi suara memakai Web Speech API bawaan browser dan butuh koneksi. Tanpa sinyal, rekaman tetap tersimpan dan nominal bisa diketik.
- Dukungan perekaman dan transkripsi berbeda tiap browser; aplikasi menampilkan statusnya di menu Atur.
- Data tersimpan di IndexedDB perangkat. Bersihkan data situs atau ganti browser berarti data hilang, jadi rutinlah memakai **Cadangkan**.
- Service worker menyimpan shell di cache `catang-shell-v2`. Saat online, HTML, JS, dan CSS diambil dari jaringan lalu diperbarui di cache (jatuh ke cache saat offline); font dan ikon diambil dari cache. Naikkan `CACHE_NAME` di `sw.js` bila perlu memaksa reset cache.

## Satu kali setelah update

Kalau memakai CLI `impeccable` versi lama (v3.9.1) di mesin pengembangan, jalankan sekali `npx impeccable update` untuk naik ke v4.13.20. Ini tidak memengaruhi aplikasi atau cara menjalankannya.
