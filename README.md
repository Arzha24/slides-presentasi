# Web Slide Deck Engine

Sistem presentasi berbasis HTML, CSS, dan JavaScript murni tanpa *framework* eksternal. Proyek ini dirancang sebagai *presentation engine* modular yang ringan di atas kanvas tetap `1920×1080` (`#stage`) dengan skala otomatis mengikuti ukuran layar.

Dek presentasi seputar infrastruktur jaringan yang ada di dalam direktori `slides/` disertakan sebagai **contoh implementasi nyata**. Siapa pun dapat memodifikasi, menggabungkan, atau mengganti seluruh isi slidenya untuk topik presentasi lain dengan tetap menggunakan mesin utama (*core engine*) yang sama.

---

## Cara Kerja Sistem (*Architecture Overview*)

Engine presentasi ini memisahkan **kerangka navigasi (*shell*)** dari **konten tiap halaman (*slide*)**:

1. **Shell & Auto-Scaling (`index.html`, `css/base.css`)**: Membungkus area presentasi ke dalam stage `1920×1080` yang otomatis disesuaikan ukurannya dengan *viewport* browser, dilengkapi *progress bar*, penghitung halaman (*HUD*), dan tombol navigasi.
2. **Slide Registry (`js/slides.js`)**: Satu-satunya daftar yang mengatur urutan tampil presentasi melalui array `SLIDES`. Nomor halaman dan indikator progres otomatis mengikuti urutan di array ini.
3. **Dynamic Loader (`js/engine.js`)**: Memuat setiap file HTML slide menggunakan `fetch()`, menyisipkannya ke dalam DOM, serta mengelola siklus hidup (*lifecycle*) dan transisi antarhalaman.
4. **Transition & Step Engine (`css/transitions.css`)**: Mengatur perpindahan antar layar (`slide`, `fade`, `zoom`, `flip`) serta memunculkan elemen secara bertahap lewat atribut `data-in` dan `data-step`.

---

## Mekanisme Isolasi Variabel & Gaya Antar-Slide

Salah satu keunggulan utama sistem ini adalah setiap file `slides/slideN.html` bersifat **independen dan terisolasi**, sehingga kamu bebas memakai nama variabel JavaScript atau selektor CSS yang sama di berbagai slide tanpa risiko bentrok:

* **Isolasi Variabel JavaScript (`Function Scope` Sandbox)**:
  Saat `engine.js` memuat file `slideN.html`, seluruh tag `<script>` di dalam slide tersebut tidak langsung dijalankan di *global scope* (`window`). Engine mengekstrak teks kodenya lalu membungkus dan mengeksekusinya lewat konstruktor `new Function('root', 'onEnter', 'onLeave', 'onStep', code)`. Karena berjalan di dalam *function scope* tersendiri, deklarasi seperti `const page = ...` atau `let timer = 0` di `slide1.html` hanya hidup di lingkup fungsi slide tersebut dan tidak akan bertabrakan dengan variabel bernama sama di `slide2.html`.
* **Isolasi Selektor DOM (`root`)**:
  Setiap slide menerima parameter lokal `root` yang merujuk langsung ke elemen `<section>` milik slide itu sendiri. Dengan menggunakan `root.querySelector(...)` alih-alih `document.querySelector(...)`, manipulasi elemen hanya berdampak pada slide yang bersangkutan.
* **Isolasi Gaya CSS (*Native CSS Nesting*)**:
  Aturan gaya di tiap file slide dibungkus di dalam kelas unik pada elemen pembungkus terluar (misalnya `.s1 { ... }`, `.s2 { ... }`). Dengan *CSS nesting*, selektor umum seperti `h2`, `.card`, atau `.grid` di dalam satu slide tidak akan memengaruhi tampilan slide lainnya.

---

## Menjalankan Presentasi

Karena slide dimuat secara asinkron menggunakan `fetch()`, proyek ini **wajib dijalankan lewat server HTTP lokal** (tidak bisa dibuka langsung melalui `file://`):

```bash
cd slides-presentasi
python -m http.server 8000
# buka http://localhost:8000 di browser
```

> **Catatan:** Font menggunakan Google Fonts (*Bricolage Grotesque* & *JetBrains Mono*). Saat dibuka secara offline, tampilan otomatis beralih ke font bawaan sistem tanpa mengubah tata letak elemen.

---

## Kontrol Navigasi

| Tombol / Gestur | Fungsi |
| :--- | :--- |
| `→` / `←` | Menampilkan tahap berikutnya (`data-step`), lalu berpindah ke slide berikutnya / sebelumnya |
| `↑` / `↓` | Menggulir (*scroll*) vertikal pada slide yang kontennya lebih tinggi dari `1080px` |
| `PageUp` / `PageDown` | Menggulir satu layar penuh ke atas / bawah |
| `Home` / `End` | Melompat langsung ke slide pertama atau terakhir |
| `F` | Masuk / keluar mode layar penuh (*Fullscreen*) |
| *Swipe* kiri / kanan | Navigasi antar tahap dan slide pada perangkat layar sentuh |

URL hash selalu disinkronkan dengan nomor slide aktif (contoh: `#3`), sehingga halaman tidak kembali ke awal saat di-*refresh*.

---

## Struktur Direktori

```text
slides-presentasi/
├── index.html              # Shell utama: stage 1920x1080, HUD, progress bar, loader
├── css/
│   ├── base.css            # Variabel tema warna, skala kanvas, tipografi, dan HUD
│   └── transitions.css     # Animasi transisi antar slide & efek data-in / data-step
├── js/
│   ├── slides.js           # Registry urutan slide (array SLIDES)
│   └── engine.js           # Fetch loader, sandbox script, scaling, & navigasi
├── slides/
│   └── slide1.html ... slideN.html   # Modul slide mandiri (HTML + CSS + JS)
├── assets/                 # Media gambar dan dokumentasi
└── README.md               # Dokumentasi arsitektur & panduan penggunaan
```

---

## Panduan Membuat & Menggabungkan Slide

Untuk membuat slide baru atau menggabungkan slide dari proyek lain, cukup buat file HTML mandiri di folder `slides/`:

```html
<div class="frame s-baru" data-transition="slide">   <!-- kelas unik + tipe transisi -->
  <h1 data-in style="--d:.1">Judul Slide</h1>        <!-- muncul otomatis saat slide dibuka -->
  <p data-step="1">Muncul di tekanan → ke-1</p>    <!-- muncul bertahap per langkah -->
</div>

<style>
  .s-baru {                                          /* CSS nesting mengisolasi style slide */
    h1 { font-size: 68px; }
  }
</style>

<script>
  // Aman memakai nama variabel yang sama dengan slide lain (terisolasi di function scope)
  const judul = root.querySelector('h1');

  onEnter(() => { /* dijalankan saat slide aktif */ });
  onLeave(() => { /* bersihkan timer / requestAnimationFrame saat pindah slide */ });
  onStep((n, max) => { /* dipanggil setiap tahap data-step berubah */ });
</script>
```

### Aturan & Tips Pengembangan
1. **Mendaftarkan Slide**: Simpan file baru di `slides/nama_slide.html`, lalu tambahkan path-nya ke dalam array `SLIDES` di `js/slides.js` sesuai urutan yang diinginkan.
2. **Pemilihan Transisi (`data-transition`)**: Tersedia `slide` (default), `fade`, `zoom`, dan `flip`. Untuk slide dengan banyak elemen visual atau gambar beresolusi tinggi, gunakan `slide` atau `fade` agar rendering tetap ringan di GPU.
3. **Animasi Bertahap**: Gunakan `data-in` dengan `style="--d:0.2"` untuk animasi masuk otomatis, dan `data-step="1"`, `"2"`, dst. (dengan variasi opsional `data-anim="left" | "right" | "zoom"`) untuk kemunculan bertahap. Variabel CSS `--step` juga otomatis diperbarui di elemen slide untuk kebutuhan kalkulasi progres.
4. **Refresh Instan**: `engine.js` memuat file slide menggunakan `cache: 'no-store'`, sehingga setiap perubahan pada HTML, CSS, maupun JS langsung terlihat setelah me-*refresh* browser.
