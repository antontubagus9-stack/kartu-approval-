/**
 * KARTU APPROVAL · SPPG Dapur Kesambi
 * SERVER (API) untuk aplikasi di GitHub Pages — data asli di Google Drive, Google Sheet, dan Telegram.
 *
 * Dipasang SEBAGAI SKRIP TERIKAT pada spreadsheet "Laporan Evaluasi dan Tindak Lanjut"
 * (Ekstensi › Apps Script), diterapkan sebagai Aplikasi web: Jalankan sebagai SAYA, akses SIAPA SAJA.
 * Setiap permintaan wajib membawa ID token Google; hanya email di tab App_Pengguna yang dilayani.
 * Script Properties: GOOGLE_CLIENT_ID (wajib), TELEGRAM_BOT_TOKEN (opsional). Lihat PANDUAN.md.
 *
 * Sumber daftar pekerjaan : tab "Hasil Kerja" (dibaca otomatis, tidak perlu diketik ulang)
 * Tab yang dibuat aplikasi : App_Pengguna, App_Unggahan, App_Setelan, App_Log
 * Rahasia (token bot)      : Project Settings › Script Properties › TELEGRAM_BOT_TOKEN
 */

// ID spreadsheet "Laporan Evaluasi dan Tindak Lanjut" (dipakai walau skrip ini dibuat di tempat lain)
const SPREADSHEET_ID = '1z68t_2rtJDgWaYBldLufQNMRGkSuQXzYhjXz8Ur0gt4';
const TAB_KERJA = 'Hasil Kerja';
const TAB_USER = 'App_Pengguna';
const TAB_UP = 'App_Unggahan';
const TAB_SET = 'App_Setelan';
const TAB_LOG = 'App_Log';
const TZ = 'Asia/Jakarta';
const BATAS_TELEGRAM = 50 * 1024 * 1024;

const ROLE_DARI_JUDUL = [
  [/AHLI GIZI/i, 'ag', 'Ahli Gizi'],
  [/AKUNTAN/i, 'ak', 'Akuntan'],
  [/ASISTEN LAPANGAN|ASLAP/i, 'al', 'Asisten Lapangan'],
  [/KEPALA SPPG/i, 'ka', 'Kepala SPPG']
];
const NAMA_PERAN = { ag: 'Ahli Gizi', ak: 'Akuntan', al: 'Asisten Lapangan', ka: 'Kepala SPPG' };

const KOLOM = { // judul di baris 8 → nama field
  'petugas': 'petugas', 'bentuk file': 'bentuk', 'frekuensi': 'frek', 'tenggat / batas waktu': 'tenggat',
  'pemeriksa / penyetuju': 'pemeriksa', 'dikirim ke': 'tujuan', 'dikirim ke (link)': 'tujuan',
  'bentuk file dikirim': 'bentukKirim', 'link tujuan kirim': 'linkTujuan',
  'terakhir diperbarui': 'terakhir', 'link folder': 'folder', 'dasar aturan (dokumen, halaman)': 'dasar'
};

/* ============================== API (dipanggil dari GitHub Pages) ============================== */

let CTX_EMAIL = '';
const AKSI = { muatData, unggah, putuskan, adminSimpanPengguna, adminSimpanTenggat, adminSimpanSetelan, adminTesTelegram };

function doGet() {
  return json_({ ok: true, app: 'Kartu Approval API', versi: 2 });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData && e.postData.contents || '{}');
    CTX_EMAIL = emailDariToken_(req.idToken);
    const fn = AKSI[req.aksi];
    if (!fn) throw new Error('Aksi tidak dikenal: ' + req.aksi);
    return json_({ ok: true, data: fn.apply(null, req.args || []) });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err), auth: /^AUTH:/.test(String(err && err.message)) });
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Periksa ID token Google dari tombol "Masuk dengan Google" di aplikasi. */
function emailDariToken_(t) {
  if (!t) throw new Error('AUTH: belum masuk');
  const cache = CacheService.getScriptCache();
  const kunci = 'tk_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t)).slice(0, 40);
  const ada = cache.get(kunci); if (ada) return ada;
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(t), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('AUTH: sesi masuk kedaluwarsa, silakan masuk lagi');
  const j = JSON.parse(r.getContentText());
  const cid = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!cid) throw new Error('GOOGLE_CLIENT_ID belum diisi di Script Properties.');
  if (j.aud !== cid) throw new Error('AUTH: token bukan untuk aplikasi ini');
  if (String(j.email_verified) !== 'true') throw new Error('AUTH: email belum terverifikasi');
  const email = String(j.email).toLowerCase();
  const sisa = Math.max(60, Math.min(3000, Number(j.exp) - Math.floor(Date.now() / 1000) - 60));
  cache.put(kunci, email, sisa);
  return email;
}

/** Dipanggil aplikasi saat dibuka: siapa saya + semua data yang boleh saya lihat. */
function muatData() {
  const me = saya_();
  if (!me.ok) return { me: me };
  const kerja = bacaPekerjaan_();
  const tampil = me.role === 'ka' ? kerja : kerja.filter(t => t.role === me.role);
  const unggah = bacaUnggahan_().filter(u => me.role === 'ka' || u.role === me.role);
  const set = bacaSetelan_();
  const out = {
    me: me,
    tugas: tampil,
    unggahan: unggah.slice(-600),
    setelan: { tgAktif: set.tgAktif !== 'tidak', tgGrup: set.tgGrup || '', tokenAda: !!token_() },
    sekarang: new Date().toISOString()
  };
  if (me.admin) {
    out.pengguna = bacaPengguna_();
    out.log = bacaLog_().slice(-150).reverse();
    out.setelanLengkap = set;
  }
  return out;
}

/** Unggah satu file ke folder Drive pekerjaannya. data = base64 tanpa prefix. */
function unggah(p) {
  const me = wajibMasuk_();
  const kerja = bacaPekerjaan_();
  const t = kerja.find(x => x.key === p.key);
  if (!t) throw new Error('Pekerjaan tidak ditemukan. Muat ulang aplikasi.');
  if (me.role !== 'ka' && t.role !== me.role) throw new Error('Pekerjaan ini bukan milik peranmu.');
  if (!t.folderId) throw new Error('Pekerjaan ini belum punya Link Folder di sheet Hasil Kerja.');

  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const now = new Date();
    const ext = (String(p.namaAsli || '').match(/\.([A-Za-z0-9]{1,6})$/) || [, 'bin'])[1].toLowerCase();
    const nama = Utilities.formatDate(now, TZ, 'yyyy-MM-dd_HHmm') + '_' + slug_(t.nama) + '_' + slug_(me.nama.split(',')[0]) + '.' + ext;
    const blob = Utilities.newBlob(Utilities.base64Decode(p.data), p.mime || 'application/octet-stream', nama);
    const file = DriveApp.getFolderById(t.folderId).createFile(blob);
    file.setDescription('Diunggah lewat Kartu Approval oleh ' + me.email + (p.catatan ? '\nCatatan: ' + p.catatan : ''));

    const id = Utilities.getUuid().slice(0, 8);
    const statusAwal = me.role === 'ka' ? 'Disetujui' : 'Menunggu';
    tab_(TAB_UP).appendRow([id, now, me.email, me.nama, t.role, t.key, t.nama, t.grup, file.getId(), file.getUrl(), nama,
      file.getSize(), p.catatan || '', statusAwal, me.role === 'ka' ? me.email : '', me.role === 'ka' ? now : '', '']);

    // isi "Terakhir Diperbarui" di Hasil Kerja
    if (t.kolTerakhir) {
      const c = tab_(TAB_KERJA).getRange(t.baris, t.kolTerakhir);
      c.setValue(now); c.setNumberFormat('dd/mm/yyyy hh:mm');
    }
    log_(me, 'Unggah', t.nama + ' → ' + nama);

    let tg = 'mati';
    if (p.kirimTelegram !== false) tg = kirimTelegram_(t, me, file, p.catatan);
    return { ok: true, id: id, nama: nama, url: file.getUrl(), telegram: tg, status: statusAwal, waktu: now.toISOString() };
  } finally { lock.releaseLock(); }
}

/** Ka SPPG: setujui atau kembalikan unggahan. */
function putuskan(id, setuju, catatan) {
  const me = wajibMasuk_();
  if (me.role !== 'ka') throw new Error('Hanya Kepala SPPG yang bisa menyetujui.');
  const sh = tab_(TAB_UP);
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === String(id)) {
      const now = new Date();
      sh.getRange(i + 1, 14, 1, 4).setValues([[setuju ? 'Disetujui' : 'Dikembalikan', me.email, now, catatan || '']]);
      log_(me, 'Approval', (setuju ? 'Menyetujui ' : 'Mengembalikan ') + v[i][6] + ' dari ' + v[i][3] + (catatan ? ' — ' + catatan : ''));
      if (!setuju) {
        const set = bacaSetelan_();
        if (set.tgAktif !== 'tidak') kirimPesan_(chatUntuk_(set, v[i][4]),
          '↩️ ' + v[i][6] + ' dari ' + v[i][3] + ' dikembalikan untuk diperbaiki.' + (catatan ? '\nCatatan: ' + catatan : ''));
      }
      return { ok: true, status: setuju ? 'Disetujui' : 'Dikembalikan' };
    }
  }
  throw new Error('Unggahan tidak ditemukan.');
}

/* ============================== ADMIN ============================== */

function adminSimpanPengguna(u) {
  const me = wajibAdmin_();
  const email = String(u.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email tidak valid.');
  if (!NAMA_PERAN[u.role]) throw new Error('Peran tidak dikenal.');
  const sh = tab_(TAB_USER); const v = sh.getDataRange().getValues();
  const baris = [email, u.nama || email, u.role, u.aktif === false ? 'tidak' : 'ya', u.admin ? 'ya' : 'tidak'];
  for (let i = 1; i < v.length; i++) if (String(v[i][0]).toLowerCase() === email) {
    if (email === me.email && (baris[3] === 'tidak' || baris[4] !== 'ya')) throw new Error('Kamu tidak bisa mematikan akses admin akunmu sendiri.');
    sh.getRange(i + 1, 1, 1, 5).setValues([baris]); log_(me, 'Pengaturan', 'Mengubah pengguna ' + email); return bacaPengguna_();
  }
  sh.appendRow(baris); log_(me, 'Pengaturan', 'Menambah pengguna ' + email + ' sebagai ' + NAMA_PERAN[u.role]);
  return bacaPengguna_();
}

function adminSimpanTenggat(key, tenggat) {
  const me = wajibAdmin_();
  const t = bacaPekerjaan_().find(x => x.key === key);
  if (!t || !t.kolTenggat) throw new Error('Pekerjaan tidak ditemukan.');
  tab_(TAB_KERJA).getRange(t.baris, t.kolTenggat).setValue(tenggat);
  log_(me, 'Pengaturan', 'Tenggat ' + t.nama + ': ' + tenggat);
  return { ok: true };
}

function adminSimpanSetelan(s) {
  const me = wajibAdmin_();
  const sh = tab_(TAB_SET); const v = sh.getDataRange().getValues();
  Object.keys(s).forEach(k => {
    if (!/^(tgAktif|tgGrup|chat_(semua|ag|ak|al|ka))$/.test(k)) return;
    let found = false;
    for (let i = 1; i < v.length; i++) if (v[i][0] === k) { sh.getRange(i + 1, 2).setValue(String(s[k])); found = true; }
    if (!found) sh.appendRow([k, String(s[k])]);
  });
  log_(me, 'Pengaturan', 'Mengubah setelan Telegram');
  return bacaSetelan_();
}

function adminTesTelegram() {
  const me = wajibAdmin_();
  if (!token_()) throw new Error('TELEGRAM_BOT_TOKEN belum diisi di Script Properties.');
  const set = bacaSetelan_(); const hasil = [];
  ['semua', 'ag', 'ak', 'al', 'ka'].forEach(k => {
    const chat = set['chat_' + k]; if (!chat) return;
    hasil.push(k + ': ' + kirimPesan_(chat, '✅ Tes dari Kartu Approval SPPG Kesambi (' + (k === 'semua' ? 'grup utama' : NAMA_PERAN[k]) + ').'));
  });
  log_(me, 'Pengaturan', 'Tes Telegram');
  if (!hasil.length) throw new Error('Belum ada chat ID yang diisi.');
  return hasil.join('\n');
}

/* ============================== SETUP ============================== */

/** Jalankan SEKALI dari editor Apps Script. Membuat tab App_ dan menjadikan akunmu admin. */
function setup() {
  const ss = ss_();
  const buat = (nama, header) => {
    let sh = ss.getSheetByName(nama);
    if (!sh) { sh = ss.insertSheet(nama); sh.appendRow(header); sh.setFrozenRows(1); sh.getRange(1, 1, 1, header.length).setFontWeight('bold'); }
    return sh;
  };
  const u = buat(TAB_USER, ['Email', 'Nama', 'Peran (ag/ak/al/ka)', 'Aktif (ya/tidak)', 'Admin (ya/tidak)']);
  buat(TAB_UP, ['ID', 'Waktu', 'Email', 'Nama', 'Peran', 'Kunci Pekerjaan', 'Pekerjaan', 'Kelompok', 'File ID', 'Link File', 'Nama File', 'Ukuran (byte)', 'Catatan', 'Status', 'Diputuskan oleh', 'Waktu Keputusan', 'Catatan Keputusan']);
  const s = buat(TAB_SET, ['Kunci', 'Nilai']);
  buat(TAB_LOG, ['Waktu', 'Email', 'Jenis', 'Keterangan']);
  const email = Session.getEffectiveUser().getEmail().toLowerCase();
  if (u.getLastRow() < 2) {
    u.appendRow([email, 'Anton Tubagus Satrio, S.Si', 'ka', 'ya', 'ya']);
    u.appendRow(['ISI_EMAIL_ELIAN@gmail.com', 'Elian Bikry Labique, S.Ak', 'ak', 'tidak', 'tidak']);
    u.appendRow(['ISI_EMAIL_SOBIRIN@gmail.com', 'Sobirin, S.Gz', 'ag', 'tidak', 'tidak']);
    u.appendRow(['ISI_EMAIL_AMRULLAH@gmail.com', 'Amrullah', 'al', 'tidak', 'tidak']);
  }
  if (s.getLastRow() < 2) [['tgAktif', 'ya'], ['tgGrup', 'Grup Laporan SPPG Kesambi'], ['chat_semua', ''], ['chat_ag', ''], ['chat_ak', ''], ['chat_al', ''], ['chat_ka', '']].forEach(r => s.appendRow(r));
  const n = bacaPekerjaan_();
  Logger.log('Siap. ' + n.length + ' pekerjaan terbaca dari "' + TAB_KERJA + '", ' + n.filter(x => x.folderId).length + ' punya Link Folder. Admin: ' + email);
}

/** Bantu cari chat ID: masukkan bot ke grup, kirim pesan di grup, lalu jalankan ini dan lihat Log. */
function cariChatId() {
  if (!token_()) throw new Error('Isi TELEGRAM_BOT_TOKEN dulu di Script Properties.');
  const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + token_() + '/getUpdates', { muteHttpExceptions: true });
  const j = JSON.parse(r.getContentText());
  const seen = {};
  (j.result || []).forEach(u => { const c = (u.message || u.channel_post || u.my_chat_member || {}).chat; if (c) seen[c.id] = (c.title || c.username || c.first_name) + ' · ' + c.type; });
  Logger.log(Object.keys(seen).length ? Object.keys(seen).map(k => k + '  ←  ' + seen[k]).join('\n') : 'Belum ada pesan. Kirim pesan di grup dulu, lalu jalankan lagi.');
}

/* ============================== DATA ============================== */

function bacaPekerjaan_() {
  const sh = tab_(TAB_KERJA);
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  const vals = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const forms = sh.getRange(1, 1, lastRow, lastCol).getFormulas();
  const judul = vals[4] || [], kepala = vals[7] || [];
  // awal tiap kartu = kolom di baris 5 yang berisi "DOKUMEN …"
  const kartu = [];
  judul.forEach((v, c) => { const m = ROLE_DARI_JUDUL.find(r => r[0].test(v)); if (m && /DOKUMEN/i.test(v)) kartu.push({ c: c, role: m[1] }); });
  const out = [];
  kartu.forEach((k, i) => {
    const akhir = i + 1 < kartu.length ? kartu[i + 1].c : lastCol;
    const kol = {};
    for (let c = k.c; c < akhir; c++) { const f = KOLOM[String(kepala[c]).trim().toLowerCase()]; if (f && kol[f] === undefined) kol[f] = c; }
    if (kol.petugas === undefined) return;
    const cTugas = kol.petugas - 1, cCek = k.c;
    let grup = '';
    for (let r = 8; r < lastRow; r++) {
      const cek = String(vals[r][cCek]).trim(), nama = String(vals[r][cTugas]).trim();
      if (/^[A-Z]\.\s/.test(cek)) { grup = cek; continue; }
      if (!nama || /^belum ada rincian/i.test(nama)) continue;
      const g = c => (c === undefined ? '' : String(vals[r][c]).trim());
      const fl = kol.folder === undefined ? '' : (forms[r][kol.folder] || vals[r][kol.folder]);
      const fid = (String(fl).match(/folders\/([A-Za-z0-9_-]+)/) || [])[1] || '';
      out.push({
        key: k.role + '|' + nama, role: k.role, peran: NAMA_PERAN[k.role], grup: grup, nama: nama, baris: r + 1,
        petugas: g(kol.petugas), bentuk: g(kol.bentuk), frek: g(kol.frek), tenggat: g(kol.tenggat), pemeriksa: g(kol.pemeriksa),
        tujuan: g(kol.tujuan), bentukKirim: g(kol.bentukKirim), terakhir: g(kol.terakhir), dasar: g(kol.dasar),
        folderId: fid, folderUrl: fid ? 'https://drive.google.com/drive/folders/' + fid : '',
        kolTerakhir: kol.terakhir === undefined ? 0 : kol.terakhir + 1, kolTenggat: kol.tenggat === undefined ? 0 : kol.tenggat + 1
      });
    }
  });
  return out;
}

function bacaUnggahan_() {
  const sh = ss_().getSheetByName(TAB_UP);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 17).getValues().map(r => ({
    id: String(r[0]), waktu: r[1] instanceof Date ? r[1].toISOString() : String(r[1]), email: r[2], nama: r[3], role: r[4],
    key: r[5], pekerjaan: r[6], grup: r[7], url: r[9], namaFile: r[10], ukuran: r[11], catatan: r[12],
    status: r[13], oleh: r[14], waktuPutus: r[15] instanceof Date ? r[15].toISOString() : '', catatanPutus: r[16]
  }));
}

function bacaPengguna_() {
  const sh = ss_().getSheetByName(TAB_USER);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().filter(r => r[0]).map(r => ({
    email: String(r[0]).trim().toLowerCase(), nama: String(r[1]), role: String(r[2]).trim(),
    aktif: String(r[3]).trim().toLowerCase() !== 'tidak', admin: String(r[4]).trim().toLowerCase() === 'ya'
  }));
}

function bacaSetelan_() {
  const sh = ss_().getSheetByName(TAB_SET); const o = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => { if (r[0]) o[r[0]] = String(r[1]); });
  return o;
}

function bacaLog_() {
  const sh = ss_().getSheetByName(TAB_LOG);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().map(r => ({ waktu: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), email: r[1], jenis: r[2], ket: r[3] }));
}

/* ============================== PEMBANTU ============================== */

function saya_() {
  const email = (CTX_EMAIL || Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) return { ok: false, alasan: 'tanpa-email' };
  const u = bacaPengguna_().find(x => x.email === email);
  if (!u) return { ok: false, alasan: 'tidak-terdaftar', email: email };
  if (!u.aktif) return { ok: false, alasan: 'nonaktif', email: email };
  return { ok: true, email: email, nama: u.nama, role: u.role, peran: NAMA_PERAN[u.role] || u.role, admin: u.admin && u.role === 'ka' };
}
function wajibMasuk_() { const me = saya_(); if (!me.ok) throw new Error('Akunmu belum terdaftar atau nonaktif.'); return me; }
function wajibAdmin_() { const me = wajibMasuk_(); if (!me.admin) throw new Error('Hanya admin.'); return me; }
function ss_() { return SpreadsheetApp.openById(SPREADSHEET_ID); }
function tab_(n) { const sh = ss_().getSheetByName(n); if (!sh) throw new Error('Tab "' + n + '" belum ada di spreadsheet ' + ss_().getName() + '. Jalankan setup() dulu, atau periksa SPREADSHEET_ID.'); return sh; }
function log_(me, jenis, ket) { try { tab_(TAB_LOG).appendRow([new Date(), me.email, jenis, ket]); } catch (e) {} }
function slug_(s) { return String(s).normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40); }
function token_() { return PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN'); }
function chatUntuk_(set, role) { return set['chat_' + role] || set.chat_semua || ''; }

function kirimTelegram_(t, me, file, catatan) {
  const set = bacaSetelan_();
  if (set.tgAktif === 'tidak') return 'mati';
  const chat = chatUntuk_(set, t.role);
  if (!token_() || !chat) return 'belum diatur';
  const teks = '📥 ' + t.nama + '\n👤 ' + me.nama + ' (' + me.peran + ')\n📁 ' + t.grup + (catatan ? '\n📝 ' + catatan : '') + '\n🔗 ' + file.getUrl();
  if (file.getSize() > BATAS_TELEGRAM) return kirimPesan_(chat, teks + '\n(file > 50 MB, hanya link)');
  const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + token_() + '/sendDocument', {
    method: 'post', muteHttpExceptions: true,
    payload: { chat_id: chat, caption: teks.slice(0, 1000), document: file.getBlob() }
  });
  return r.getResponseCode() === 200 ? 'terkirim' : 'gagal: ' + r.getContentText().slice(0, 120);
}

function kirimPesan_(chat, teks) {
  if (!token_() || !chat) return 'belum diatur';
  const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + token_() + '/sendMessage', {
    method: 'post', muteHttpExceptions: true, payload: { chat_id: chat, text: teks.slice(0, 4000) }
  });
  return r.getResponseCode() === 200 ? 'terkirim' : 'gagal: ' + r.getContentText().slice(0, 120);
}
