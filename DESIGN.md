# Design

## Theme

Komik cetak pop-art: kertas koran, tinta hitam tebal, warna blok primer yang berani. Terang, ramah, cepat dipindai. Aplikasi terasa seperti halaman komik mingguan tentang uang; di desktop, halaman komik itu terbentang di atas kanvas kuning.

Scene: pekerja muda mencatat pengeluaran sambil menunggu KRL pagi, satu tangan memegang kopi, ponsel di bawah cahaya pagi. Cahaya terang menuntut tema terang dengan kontras tinggi, bukan tema gelap.

## Color

| Token | Nilai | Peran |
|---|---|---|
| `--yellow` | `#ffc900` | Kanvas utama, aksen catatan pemasukan |
| `--ink` | `#0f0d0a` | Tinta: teks, border 3px, bayangan offset keras |
| `--red` | `#dc341e` | Aksen ledakan, tombol rekam, pengeluaran |
| `--blue` | `#1e40c9` | Aksen komik, chip, tombol sekunder |
| `--paper` | `#ffffff` | Kartu, sheet, tombol putih |
| `--news` | `#f6f1e6` | Kertas koran: bidang latar sekunder |

Tone kategori (ikon tile dan donut) memakai varian kuning/merah/biru/putih dengan tinta. Kontras teks utama di atas kuning dan putih jauh di atas 4.5:1; metadata memakai `--muted` tinta 70%.

## Typography

Dua keluarga, keduanya self-hosted (`assets/fonts/archivo-black-latin.woff2`, `assets/fonts/inter-latin.woff2`):

| Peran | Font | Catatan |
|---|---|---|
| Display/judul | Archivo Black | Uppercase, tanpa tracking aneh, dipakai untuk saldo, judul layar, tombol besar |
| Isi/metadata | Inter 400-800 | Label kecil memakai uppercase + tracking 0.08em |

Angka memakai `font-variant-numeric: tabular-nums`. Nominal besar (saldo, struk) dalam Archivo Black.

## Pop-art devices

- Border tinta 3px pada semua kartu dan kontrol; sudut 10-26px.
- Bayangan offset keras tanpa blur (`box-shadow: 3px 3px 0 var(--ink)`).
- Bidang titik ben-day (radial-gradient dots) di hero dan aksen.
- Chip nomor miring (`transform: rotate(-2deg)`) kuning/biru/merah.
- Underline spidol merah di kata kunci judul.
- Starburst badge ("OFFLINE!", "GRATIS!") miring dengan teks Archivo Black.
- Speech bubble untuk contoh kalimat suara.
- Keadaan tekan tombol: translasi 2px + bayangan menyusut (efek "ditonjok").
- Struk sobek (zigzag) untuk sheet detail transaksi.

## Spacing & Shape

Skala 4pt. Padding layar 16px. Radius: kontrol 10-12px, kartu 18-26px, sheet 22px atas, pil penuh. Target sentuh minimal 44px; tombol rekam di tab bar 58px terangkat.

## Layout

- **Mobile (< 768px):** app shell memenuhi viewport, konten digulir di `.app-scroll`, tab bar bawah 5 slot dengan tombol mikrofon merah terangkat di tengah. Safe-area iOS dihormati.
- **Desktop (>= 1024px):** panggung dua kolom: panel komik kiri 430px (brand, headline + underline spidol, bubble demo suara -> struk demo, tiga poin bernomor, burst "OFFLINE!") dan bingkai aplikasi 430px tinggi maksimum 880px di kanan dengan bingkai tinta ganda.
- **Tablet (560-1023px):** bingkai aplikasi di tengah dengan header brand ringkas di atasnya.

## Components

- **Tombol:** `.btn.primary` tinta (teks kuning), `.btn.red` merah, `.btn.white` putih bergaris, `.btn.ghost` tembus; tinggi 48px+; hover, active (press-down), focus-visible (outline tinta 3px offset 2px), disabled.
- **Kartu saldo:** kuning dengan titik ben-day, bulan di kiri atas, nominal besar tinta, dua kolom pemasukan/pengeluaran.
- **Strip dompet:** tiga kartu Cash/GoPay/Dana dengan aksen warna masing-masing dan total saldo.
- **Voice CTA:** kartu putih dengan mikrofon merah besar dan contoh kalimat.
- **Kartu anggaran:** progress bar tinta dengan marker persentase.
- **Baris transaksi:** tile ikon kategori 44px, judul, metadata + badge VOICE/CONTOH, nominal tabular berwarna.
- **Tab bar:** ikon + label uppercase kecil; slot tengah tombol mikrofon 58px.
- **Sheet bawah:** header kicker + judul Archivo Black + tombol tutup; isi digulir; fokus terjebak (focus trap), Escape menutup, tombol kembali Android didukung lewat history state.
- **Voice sheet:** tombol rekam besar, timer, contoh kalimat yang bisa diketuk, input teks cadangan "ATAU KETIK SAJA".
- **Form draf:** segmen KELUAR/MASUK/PINDAH, opsi dompet bertekan, chip nominal cepat, preview transfer dua arah.
- **Detail sheet:** struk sobek, grid label-nilai, pemutar voice note, aksi ubah/hapus.
- **Chip filter:** pil; aktif = latar tinta atau warna dompet.
- **Dialog konfirmasi:** `<dialog>` native dengan backdrop tinta.
- **Toast:** kapsul di atas tab bar, aksi opsional (Urungkan).
- **Empty state:** ilustrasi struk + gelombang suara SVG inline.

## Motion

Durasi 160-280ms, easing pop (cubic-bezier cepat di akhir) untuk masuk. Sheet naik 220-280ms, toast 200ms, denyut mikrofon saat merekam. Semua animasi dimatikan pada `prefers-reduced-motion: reduce` (transisi 0.001ms, sheet langsung tampak).

## Z-index

`--z-tabbar: 20`, `--z-toast: 80` (absolute di dalam `.app-shell`), `--z-sheet-layer: 70`, `--z-onboarding: 90`, dialog native di top layer.

## Aksesibilitas (WCAG 2.2 AA)

- `:focus-visible` outline tinta 3px offset 2px di semua kontrol interaktif.
- Target sentuh minimal 44px; tombol kecil diberi area padding.
- Semua input punya label; ikon dekoratif `aria-hidden`; grafik donut dan trend punya `role="img"` + `aria-label` deskriptif; baris transaksi punya `aria-label` ringkas.
- Focus trap di sheet dan onboarding; fokus kembali ke pemicu saat sheet tutup.
- `prefers-reduced-motion` dihormati penuh.
- Teks dan ikon kontras >= 4.5:1 pada semua kombinasi latar.
