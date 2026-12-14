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
