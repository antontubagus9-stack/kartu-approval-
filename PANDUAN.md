# Kartu Approval — versi sungguhan di GitHub Pages

Tampilan aplikasi ada di **GitHub Pages** (folder ini). Penyimpanan dikerjakan oleh **Google Apps Script** milik akun dapur:
file masuk ke folder Google Drive pekerjaannya, tercatat di Google Sheet, dan dikirim ke Telegram. Setiap orang masuk dengan **akun Google**-nya; hanya email yang terdaftar di tab `App_Pengguna` yang dilayani.

Isi folder:
- `index.html`, `config.js`, `manifest.webmanifest`, `icon-*.png`, `.nojekyll` → diunggah ke GitHub
- `apps-script/Code.gs` → ditempel di Apps Script (boleh ikut diunggah ke GitHub sebagai arsip; tidak berisi rahasia)

Pakai **akun Google dapur** (pemilik spreadsheet & folder Drive) untuk langkah A–C.

---

## A. Pasang server (Apps Script) — ± 5 menit
1. Buka spreadsheet **Laporan Evaluasi dan Tindak Lanjut** › **Ekstensi › Apps Script**.
2. Di `Code.gs`: hapus semua isinya, tempel isi `apps-script/Code.gs`. Kalau sebelumnya pernah membuat file **Index**, boleh dihapus (tidak dipakai lagi). **Simpan**.
3. Pilih fungsi **`setup`** › **Jalankan** › izinkan (Lanjutan › Buka … (tidak aman) › Izinkan).
4. Di spreadsheet, tab **App_Pengguna**: isi email Google Elian, Sobirin, Amrullah dan ubah **Aktif** jadi `ya`.
   Folder Drive **tidak perlu** dibagikan ke mereka — semua file disimpan atas nama akun dapur.

## B. Buat "Client ID" untuk tombol Masuk dengan Google — ± 7 menit
1. Buka **console.cloud.google.com** › pilih proyek di kiri atas › **Proyek baru** › nama `Kartu Approval` › **Buat**.
2. Menu **API & Layanan › Layar izin OAuth** (atau **Google Auth Platform**) › **Mulai**:
   nama aplikasi `Kartu Approval`, email dukungan = email dapur, **Audiens: Eksternal**, email kontak › **Buat**.
3. **Audiens** › **Publikasikan aplikasi** › Konfirmasi. (Aplikasi hanya meminta email, jadi tidak perlu verifikasi Google.)
4. **Klien** › **Buat klien** › jenis **Aplikasi web** › nama `Kartu Approval GitHub` ›
   **Asal JavaScript yang diizinkan** › **Tambahkan URI** › `https://NAMA-AKUN-GITHUB.github.io` (tanpa garis miring dan tanpa nama repo di belakang) › **Buat**.
5. Salin **Client ID** (berakhiran `.apps.googleusercontent.com`).

## C. Simpan kunci & terbitkan server
1. Di Apps Script › **Setelan proyek** (roda gigi) › **Properti skrip** › **Tambahkan**:
   - `GOOGLE_CLIENT_ID` = Client ID dari B.5 (wajib)
   - `TELEGRAM_BOT_TOKEN` = token dari @BotFather (opsional, untuk Telegram)
2. **Terapkan › Deployment baru** › roda gigi › **Aplikasi web**:
   - **Jalankan sebagai: Saya** (akun dapur)
   - **Yang memiliki akses: Siapa saja**
   › **Terapkan** › salin **URL aplikasi web** (berakhiran `/exec`).
   *"Siapa saja" aman: setiap permintaan tetap wajib membawa tanda masuk Google yang sah dari email terdaftar.*

## D. Unggah ke GitHub
1. Buka file **`config.js`**, isi:
   ```js
   API_URL: 'https://script.google.com/macros/s/……/exec',
   CLIENT_ID: '……apps.googleusercontent.com'
   ```
2. Di repo **kartu-approval** › **Add file › Upload files** › seret **semua isi folder ini** (menimpa versi simulasi) › **Commit changes**.
3. Tunggu 1–2 menit, buka `https://NAMA-AKUN-GITHUB.github.io/kartu-approval/`.
   Tulisan kuning "SIMULASI" sudah hilang; yang muncul halaman **Masuk dengan Google**.

## E. Pasang di iPhone
Buka alamat tadi di **Safari** › **Masuk dengan Google** › ketuk **Bagikan › Tambahkan ke Layar Utama**.
Buka dari ikon di layar utama, lalu masuk sekali lagi bila diminta (iPhone memisahkan data Safari dan ikon layar utama).

## Telegram (opsional)
Masukkan bot ke grup, kirim satu pesan di grup, jalankan fungsi **`cariChatId`** di Apps Script, salin angkanya
(mis. `-1001234567890`) ke aplikasi: **Admin › Telegram › Chat ID grup utama** › Simpan › **Kirim pesan tes**.

## Kalau mengubah Code.gs
**Terapkan › Kelola deployment** › pensil › **Versi: Versi baru** › **Terapkan** (URL `/exec` tetap sama, `config.js` tidak perlu diubah).

## Kalau ada masalah
| Pesan / gejala | Penyebab | Perbaikan |
|---|---|---|
| Tombol Google tidak muncul / "origin not allowed" | Alamat GitHub belum didaftarkan | B.4: cek `https://NAMA-AKUN-GITHUB.github.io` persis |
| "Akun … belum terdaftar" | Email belum di App_Pengguna atau Aktif = tidak | Isi di tab App_Pengguna / Admin › Pengguna |
| "GOOGLE_CLIENT_ID belum diisi" | Properti skrip kosong | C.1 |
| "Tidak tersambung ke server" | API_URL salah / deployment bukan "Siapa saja" | C.2 dan D.1 |
| "Pekerjaan ini belum punya Link Folder" | Kolom Link Folder kosong di Hasil Kerja | Isi link folder Drive-nya |

## Jadwal & pengingat email (tab "Jadwal")
1. Tempel `apps-script/Code.gs` versi terbaru › Simpan › pilih fungsi **`setupJadwal`** › **Jalankan** › izinkan (kali ini Google meminta izin **mengirim email** dan **menjalankan pemicu**).
2. **Terapkan › Kelola deployment** › pensil › **Versi baru** › **Terapkan** (URL tetap).
3. Di spreadsheet muncul tab **Jadwal** paling depan. Satu baris = satu tugas:
   - **Tanggal** (pilih dari kalender) · **Peran** · **Kelompok** (semua dokumen di folder itu) *atau* **Dokumen** (satu saja) · **Batas jam** (cth. `14.00`) · **Ingatkan** (`H-1 dan Hari H`, `Hari H saja`, `H-1 saja`, `Tidak`) · **Catatan**.
   - Kolom **Hari, Minggu ke-, Bulan, Status, Pengingat terkirim, ID** terisi otomatis — jangan diketik.
4. Tiap jam sistem: memperbarui **Status** (Terjadwal / Belum x/y / Terkumpul / Terlambat), mengirim email **H-1** (mulai 07.00), **Hari H** (mulai 06.00), dan **Terlambat** (ke petugas + Ka SPPG) — masing-masing sekali saja.
5. Email dikirim ke semua email **aktif** di `App_Pengguna` dengan peran itu. Pastikan email tim sudah benar.
Admin juga bisa menambah jadwal dari aplikasi: menu **Jadwal › +**.

---

## Pembaruan: Agenda + Mode edit (versi 3)

**Yang berubah di aplikasi**
- Halaman pertama sekarang **Agenda**: Hari ini · Besok · Lusa · Minggu depan · Bulan depan. Isinya dokumen yang jatuh tempo pada hari itu, ditambah tugas tambahan dari tab Jadwal.
- Ka SPPG (admin) melihat aplikasi yang **sama persis** dengan petugas, dengan dua tombol tambahan di kanan atas:
  - **Semua ▾ (Lihat sebagai):** pilih Aslap/Akuntan/Ahli Gizi untuk melihat tampilan peran itu.
  - **✎ (Mode edit):** ketuk dokumen mana pun untuk mengubah nama, frekuensi, jatuh tempo, jam batas, petugas, pemeriksa, tujuan kirim, dan dasar aturan. Perubahan langsung ditulis ke sheet **Hasil Kerja**. Dari layar yang sama kamu juga bisa **menambah dokumen** di sebuah folder, **menghapus dokumen** dari daftar, serta menambah atau menghapus **tugas tambahan** per tanggal.
- Ada menu **Admin › Hari kerja** (bawaan Senin–Sabtu).

**Kolom baru "Jatuh Tempo" di Hasil Kerja**
- Kolom ini dibuat otomatis tepat setelah kolom Frekuensi, saat kamu pertama kali menyimpan jatuh tempo dari aplikasi. Kalau ingin langsung membuatnya, jalankan fungsi `setupAgenda` sekali.
- Contoh isi: `Hari kerja` · `Sabtu` · `Senin, Kamis` · `Senin-Jumat` · `tgl 5` · `tgl 1 dan 15` · `akhir bulan` · `Jan, Jul tgl 10`.
- Kalau dibiarkan kosong, aplikasi mengisinya otomatis dari Frekuensi:

| Frekuensi | Jatuh tempo otomatis |
|---|---|
| Harian | Hari kerja |
| Mingguan | Hari kerja terakhir (Sabtu) |
| 2 Mingguan | tgl 15 dan akhir bulan |
| Bulanan | tgl 5 |
| 6 Bulanan | Jan & Jul tgl 10 |
| Tahunan | Des tgl 20 |
| Per kejadian | Tidak muncul di Agenda |

- **Jam batas** diambil dari kolom Tenggat (misalnya `14.00`). Setelah jam itu lewat, dokumen yang belum masuk ditandai **Telat**.

**Cara memasang pembaruan**
1. Apps Script: ganti seluruh isi `Code.gs` dengan file baru, lalu Simpan.
2. Buka Terapkan › Kelola deployment › ✎ › Versi: **Versi baru** › Terapkan. URL tetap sama.
3. GitHub: unggah `index.html` yang baru (file lain tidak berubah).
