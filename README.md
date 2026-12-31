# Game Rintangan Anak (4–6 tahun)

Game rintangan berbasis gerakan tubuh. Kamera mendeteksi 1–4 pemain, lalu tiap pemain menggerakkan karakternya dengan melompat, menunduk, atau menghindar ke kiri/kanan. Video diproses langsung di browser dan tidak diunggah ke server mana pun.

## Struktur
- `index.html` : tampilan, menu, dan overlay
- `game.js` : kamera, pelacakan pose, 3D (Three.js), dan perintah suara
- `fx.js` : efek jatuh, konfeti, suara, bayangan, langit, dan wajah karakter
- `scenes.js` : 5 dunia (latar, hewan, kendaraan, rintangan, air bergelombang)
- `audio.js` : musik dan suara hitung mundur
- `musik/musik.mp3` : musik latar (boleh diganti, nama file tetap sama)
- `README.md` : panduan ini

## Cara deploy (GitHub Pages)
1. Buat repository baru di GitHub, lalu unggah ketiga file di atas.
2. Buka **Settings → Pages**, pilih branch `main`, lalu simpan.
3. Buka alamat `https://USERNAME.github.io/NAMA-REPO/` menggunakan **Google Chrome**.
4. Izinkan akses kamera dan mikrofon saat diminta.

Kamera dan mikrofon hanya berjalan di HTTPS atau localhost. Karena itu, GitHub Pages cocok.

## Cara main
- **Pilih** jumlah pemain (1–4) dan gaya tampilan di menu.
- **Kalibrasi**: semua pemain berdiri di depan kamera selama beberapa detik. Posisi ini dikunci agar karakter tidak tertukar.
- **Rintangan**:
  - Loncat melewati palang rendah.
  - Tunduk di bawah palang tinggi.
  - Menghindar ke sisi yang ditunjukkan celah dinding.

## Perintah suara (bahasa Inggris)
| Kata | Fungsi |
|---|---|
| start | Mulai, atau lanjut dari jeda |
| pause | Jeda untuk istirahat |
| stop | Kembali ke menu awal |
| next | Ganti pola rintangan |

Tombol klik tersedia sebagai cadangan.

## Batasan yang perlu diketahui
- Pengenalan suara paling stabil di Chrome dan membutuhkan koneksi internet.
- Pelacakan 4 orang bergantung pada pencahayaan dan jarak. Posisi berdiri yang jelas dan tidak saling menutupi membantu hasil lebih akurat.
- Gaya "Unreal Engine 5" dan "Cinematic" berupa tampilan 3D dengan Three.js, bukan render asli UE5.
- Durasi game 5 menit. Setelah selesai, layar menampilkan bintang sesuai jumlah rintangan yang berhasil dilewati.
