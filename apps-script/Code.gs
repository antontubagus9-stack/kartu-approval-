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
  'terakhir diperbarui': 'terakhir', 'link folder': 'folder', 'dasar aturan (dokumen, halaman)': 'dasar', 'dasar aturan': 'dasar',
  'jatuh tempo': 'jatuh'
};

/* ============================== API (dipanggil dari GitHub Pages) ============================== */

let CTX_EMAIL = '';
const AKSI = { muatData, unggah, putuskan, adminSimpanPengguna, adminSimpanTenggat, adminSimpanSetelan, adminTesTelegram, adminTambahJadwal,
  adminHapusJadwal, adminEditTugas, adminTambahTugas, adminHapusTugas };

function doGet() {
  return json_({ ok: true, app: 'Kartu Approval API', versi: 3 });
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
    setelan: { tgAktif: set.tgAktif !== 'tidak', tgGrup: set.tgGrup || '', tokenAda: !!token_(), hariKerja: set.hariKerja || 'senin,selasa,rabu,kamis,jumat,sabtu', sheetUrl: me.admin ? ss_().getUrl() : '' },
    sekarang: new Date().toISOString()
  };
  try { out.jadwal = jadwalUntuk_(me, kerja, unggah); } catch (e) { out.jadwal = []; }
  if (me.admin) { try { out.pilihan = pilihan_(kerja); } catch (e) {} }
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
    if (!/^(tgAktif|tgGrup|hariKerja|chat_(semua|ag|ak|al|ka))$/.test(k)) return;
    let found = false;
    for (let i = 1; i < v.length; i++) if (v[i][0] === k) { sh.getRange(i + 1, 2).setValue(String(s[k])); found = true; }
    if (!found) sh.appendRow([k, String(s[k])]);
  });
  log_(me, 'Pengaturan', 'Mengubah setelan ' + Object.keys(s).join(', '));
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


/* ============================== JADWAL + PENGINGAT EMAIL ============================== */
/*
 * Tab "Jadwal" di spreadsheet ini = kalender tugas. Satu baris = satu tugas terjadwal:
 *   Tanggal | Hari | Minggu ke- | Bulan | Peran | Kelompok (folder) | Dokumen | Batas jam | Ingatkan | Catatan | Status | Pengingat terkirim | ID
 * Isi "Kelompok" saja  → semua dokumen di kelompok itu untuk peran tsb.
 * Isi "Dokumen"        → satu dokumen itu saja.
 * Kolom Hari, Minggu ke-, Bulan, Status, Pengingat terkirim, ID diisi otomatis.
 */
const TAB_JADWAL = 'Jadwal';
const TAB_DAFTAR = '_Daftar';
const KOL_J = ['Tanggal', 'Hari', 'Minggu ke-', 'Bulan', 'Peran', 'Kelompok (folder)', 'Dokumen', 'Batas jam', 'Ingatkan', 'Catatan', 'Status', 'Pengingat terkirim', 'ID'];
const PERAN_DARI_NAMA = { 'ahli gizi': 'ag', 'akuntan': 'ak', 'asisten lapangan': 'al', 'aslap': 'al', 'kepala sppg': 'ka', 'ka sppg': 'ka', ag: 'ag', ak: 'ak', al: 'al', ka: 'ka' };
const OPSI_INGAT = ['H-1 dan Hari H', 'Hari H saja', 'H-1 saja', 'Tidak'];
const URL_APLIKASI = () => PropertiesService.getScriptProperties().getProperty('APP_URL') || 'https://antontubagus9-stack.github.io/kartu-approval-/';

/** Jalankan SEKALI: membuat tab Jadwal (dengan dropdown) dan memasang pengingat otomatis tiap jam. */
function setupJadwal() {
  const ss = ss_();
  let sh = ss.getSheetByName(TAB_JADWAL);
  if (!sh) {
    sh = ss.insertSheet(TAB_JADWAL, 0);
    sh.getRange(1, 1, 1, KOL_J.length).setValues([KOL_J]).setFontWeight('bold').setBackground('#071E49').setFontColor('#ffffff').setWrap(true);
    sh.setFrozenRows(1); sh.setRowHeight(1, 36);
    [110, 80, 80, 120, 140, 260, 260, 80, 130, 200, 170, 220, 80].forEach((w, i) => sh.setColumnWidth(i + 1, w));
    // rumus otomatis Hari / Minggu ke- / Bulan
    sh.getRange('B2').setFormula('=ARRAYFORMULA(IF(A2:A="";"";TEXT(A2:A;"dddd")))');
    sh.getRange('C2').setFormula('=ARRAYFORMULA(IF(A2:A="";"";ISOWEEKNUM(A2:A)))');
    sh.getRange('D2').setFormula('=ARRAYFORMULA(IF(A2:A="";"";TEXT(A2:A;"mmmm yyyy")))');
    sh.getRange('A2:A').setNumberFormat('ddd, dd mmm yyyy');
    sh.getRange('H2:H').setNumberFormat('@');
    sh.getRange('K2:M').setFontColor('#5B6678');
    sh.getRange('A1').setNote('Ketik tanggal (cth. 20/12/2026) atau klik dua kali untuk memilih dari kalender.');
    sh.getRange('F1').setNote('Pilih kelompok/folder: semua dokumen di kelompok itu wajib dikumpulkan peran tsb pada tanggal ini.');
    sh.getRange('G1').setNote('Atau pilih satu dokumen saja. Untuk beberapa dokumen, buat beberapa baris dengan tanggal yang sama.');
    sh.getRange('H1').setNote('Jam batas pengumpulan, cth. 14.00. Kosong = 23.59.');
    sh.getRange('K1').setNote('Diisi otomatis tiap jam: Terjadwal / Belum x/y / Terkumpul / Terlambat.');
    sh.getRange('B2:D').setFontColor('#5B6678');
  }
  perbaruiDaftar_();
  const n = 400;
  sh.getRange(2, 1, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).setHelpText('Isi tanggal yang valid').build());
  sh.getRange(2, 5, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Ahli Gizi', 'Akuntan', 'Asisten Lapangan', 'Kepala SPPG'], true).build());
  const d = ss.getSheetByName(TAB_DAFTAR);
  sh.getRange(2, 6, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(d.getRange('A2:A'), true).setAllowInvalid(true).build());
  sh.getRange(2, 7, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(d.getRange('B2:B'), true).setAllowInvalid(true).build());
  sh.getRange(2, 9, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(OPSI_INGAT, true).build());
  // pemicu tiap jam
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'jalankanPengingat').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('jalankanPengingat').timeBased().everyHours(1).create();
  jalankanPengingat();
  Logger.log('Tab Jadwal siap dan pengingat aktif tiap jam. Email dikirim dari ' + Session.getEffectiveUser().getEmail());
}

/** Isi tab tersembunyi _Daftar: daftar kelompok & dokumen untuk dropdown (ikut berubah bila Hasil Kerja berubah). */
function perbaruiDaftar_() {
  const ss = ss_();
  let d = ss.getSheetByName(TAB_DAFTAR);
  if (!d) { d = ss.insertSheet(TAB_DAFTAR); d.hideSheet(); }
  const kerja = bacaPekerjaan_();
  const grup = [...new Set(kerja.map(t => t.grup).filter(Boolean))];
  const dok = [...new Set(kerja.map(t => t.nama))];
  d.clearContents();
  d.getRange(1, 1, 1, 3).setValues([['Kelompok', 'Dokumen', 'Diperbarui']]);
  if (grup.length) d.getRange(2, 1, grup.length, 1).setValues(grup.map(x => [x]));
  if (dok.length) d.getRange(2, 2, dok.length, 1).setValues(dok.map(x => [x]));
  d.getRange(2, 3).setValue(new Date());
}

function jamBatas_(v) {
  if (v instanceof Date) return [v.getHours(), v.getMinutes()];
  const m = String(v || '').match(/(\d{1,2})[.:](\d{2})/);
  return m ? [Math.min(23, +m[1]), Math.min(59, +m[2])] : [23, 59];
}
const ymd_ = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');

/** Baca semua baris Jadwal lengkap dengan dokumen yang dimaksud dan statusnya. */
function bacaJadwal_(kerja, unggah) {
  const sh = ss_().getSheetByName(TAB_JADWAL);
  if (!sh || sh.getLastRow() < 2) return [];
  kerja = kerja || bacaPekerjaan_(); unggah = unggah || bacaUnggahan_();
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, KOL_J.length).getValues();
  const now = new Date(), out = [];
  v.forEach((r, i) => {
    if (!(r[0] instanceof Date)) return;
    const role = PERAN_DARI_NAMA[String(r[4]).trim().toLowerCase()];
    if (!role) return;
    const grup = String(r[5]).trim(), dok = String(r[6]).trim();
    const items = kerja.filter(t => t.role === role && (dok ? t.nama === dok : (grup && t.grup === grup)));
    const [hh, mm] = jamBatas_(r[7]);
    const tgl = new Date(r[0]); tgl.setHours(0, 0, 0, 0);
    const batas = new Date(tgl); batas.setHours(hh, mm, 0, 0);
    const mulai = new Date(tgl.getTime() - 864e5);
    const it = items.map(t => {
      const u = unggah.filter(x => x.key === t.key && new Date(x.waktu) >= mulai).sort((a, b) => a.waktu < b.waktu ? -1 : 1)[0];
      return { key: t.key, nama: t.nama, done: !!u, telat: !!u && new Date(u.waktu) > batas, status: u ? u.status : '' };
    });
    const sel = it.filter(x => x.done).length, tot = it.length;
    let status;
    if (!tot) status = 'Dokumen tidak ditemukan';
    else if (sel === tot) status = it.some(x => x.telat) ? 'Terkumpul (telat)' : 'Terkumpul';
    else if (now > batas) status = 'Terlambat ' + sel + '/' + tot;
    else if (ymd_(now) === ymd_(tgl) || now > mulai) status = 'Belum ' + sel + '/' + tot;
    else status = 'Terjadwal';
    out.push({ baris: i + 2, id: String(r[12] || ''), tanggal: ymd_(tgl), batasIso: batas.toISOString(), batas: Utilities.formatDate(batas, TZ, 'HH.mm'),
      peran: NAMA_PERAN[role], role, judul: dok || grup, catatan: String(r[9] || ''), ingat: String(r[8] || 'H-1 dan Hari H'),
      items: it, selesai: sel, total: tot, status, terkirim: String(r[11] || ''), _tgl: tgl, _batas: batas });
  });
  return out;
}

/** Dipanggil pemicu tiap jam: perbarui status di sheet + kirim email pengingat. */
function jalankanPengingat() {
  const sh = ss_().getSheetByName(TAB_JADWAL); if (!sh) return;
  const kerja = bacaPekerjaan_(), unggah = bacaUnggahan_();
  try { perbaruiDaftar_(); } catch (e) {}
  const jadwal = bacaJadwal_(kerja, unggah);
  const users = bacaPengguna_().filter(u => u.aktif && !/^ISI_EMAIL/i.test(u.email));
  const kepala = users.filter(u => u.role === 'ka').map(u => u.email);
  const now = new Date(), hari = ymd_(now), besok = ymd_(new Date(now.getTime() + 864e5));
  jadwal.forEach(j => {
    const kirim = j.terkirim;
    const log = [];
    const tujuan = users.filter(u => u.role === j.role).map(u => u.email);
    const ke = tujuan.length ? tujuan : kepala;
    const ing = j.ingat.toLowerCase();
    const belumSemua = j.total && j.selesai < j.total;
    if (belumSemua && /h-1/.test(ing) && j.tanggal === besok && now.getHours() >= 7 && kirim.indexOf('H-1') < 0) {
      if (emailJadwal_(ke, [], j, 'Besok')) log.push('H-1 ' + Utilities.formatDate(now, TZ, 'dd/MM HH.mm'));
    }
    if (belumSemua && /hari h/.test(ing) && j.tanggal === hari && now.getHours() >= 6 && now < j._batas && kirim.indexOf('Hari H') < 0) {
      if (emailJadwal_(ke, [], j, 'Hari ini')) log.push('Hari H ' + Utilities.formatDate(now, TZ, 'dd/MM HH.mm'));
    }
    if (belumSemua && !/^tidak/.test(ing) && now > j._batas && (now - j._batas) < 3 * 864e5 && kirim.indexOf('Terlambat') < 0) {
      if (emailJadwal_(ke, kepala.filter(e => ke.indexOf(e) < 0), j, 'Terlambat')) log.push('Terlambat ' + Utilities.formatDate(now, TZ, 'dd/MM HH.mm'));
    }
    const id = j.id || Utilities.getUuid().slice(0, 6);
    const baru = [j.status, log.length ? (kirim ? kirim + '; ' : '') + log.join('; ') : kirim, id];
    sh.getRange(j.baris, 11, 1, 3).setValues([baru]);
  });
}

function emailJadwal_(to, cc, j, jenis) {
  if (!to.length) return false;
  const tgl = Utilities.formatDate(j._tgl, TZ, 'EEEE, d MMMM yyyy');
  const judul = jenis === 'Terlambat' ? '⚠️ Terlambat: ' + j.judul : (jenis === 'Besok' ? '⏰ Besok: ' : '📌 Hari ini: ') + j.judul;
  const daftar = j.items.map(x => '<li>' + (x.done ? '✅ ' : '⬜ ') + esc_(x.nama) + '</li>').join('');
  const html = '<div style="font-family:Arial,sans-serif;font-size:15px;color:#0F172A">'
    + '<p>Halo ' + esc_(j.peran) + ',</p>'
    + '<p>' + (jenis === 'Terlambat' ? 'Batas pengumpulan sudah lewat dan dokumen berikut <b>belum lengkap</b>:' : (jenis === 'Besok' ? 'Besok' : 'Hari ini') + ' ada administrasi yang harus dikumpulkan:') + '</p>'
    + '<p style="background:#F2F4F8;border-radius:10px;padding:12px"><b>' + esc_(j.judul) + '</b><br>' + tgl + ' · batas pukul <b>' + j.batas + '</b>'
    + (j.catatan ? '<br>Catatan: ' + esc_(j.catatan) : '') + '</p><ul>' + daftar + '</ul>'
    + '<p><a href="' + URL_APLIKASI() + '" style="background:#071E49;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;display:inline-block">Buka Kartu Approval</a></p>'
    + '<p style="color:#5B6678;font-size:13px">Email otomatis dari Kartu Approval · SPPG Dapur Kesambi</p></div>';
  try {
    MailApp.sendEmail({ to: to.join(','), cc: (cc || []).join(','), subject: '[Kartu Approval] ' + judul + ' (' + Utilities.formatDate(j._tgl, TZ, 'dd/MM') + ')', htmlBody: html, name: 'Kartu Approval SPPG Kesambi' });
    return true;
  } catch (e) { Logger.log('Email gagal: ' + e); return false; }
}
function esc_(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/** Admin: tambah jadwal dari aplikasi. */
function adminTambahJadwal(p) {
  const me = wajibAdmin_();
  const sh = tab_(TAB_JADWAL);
  const t = new Date(p.tanggal + 'T00:00:00');
  if (isNaN(t)) throw new Error('Tanggal tidak valid.');
  if (!NAMA_PERAN[p.role]) throw new Error('Peran tidak dikenal.');
  sh.appendRow([t, '', '', '', NAMA_PERAN[p.role], p.grup || '', p.dokumen || '', p.batas || '', p.ingat || OPSI_INGAT[0], p.catatan || '', 'Terjadwal', '', Utilities.getUuid().slice(0, 6)]);
  // rumus ARRAYFORMULA mengisi Hari/Minggu/Bulan; kosongkan sel B-D baris baru agar tidak menimpa
  sh.getRange(sh.getLastRow(), 2, 1, 3).clearContent();
  log_(me, 'Pengaturan', 'Jadwal ' + (p.dokumen || p.grup) + ' untuk ' + NAMA_PERAN[p.role] + ' pada ' + p.tanggal);
  return jadwalUntuk_(me);
}

function jadwalUntuk_(me, kerja, unggah) {
  const dari = new Date(Date.now() - 7 * 864e5), sampai = new Date(Date.now() + 75 * 864e5);
  return bacaJadwal_(kerja, unggah).filter(j => (me.role === 'ka' || j.role === me.role) && j._tgl >= dari && j._tgl <= sampai)
    .map(j => { const o = Object.assign({}, j); delete o._tgl; delete o._batas; return o; })
    .sort((a, b) => a.batasIso < b.batasIso ? -1 : 1);
}

/* ============================== ADMIN: UBAH DAFTAR DOKUMEN (Hasil Kerja) ============================== */
const KOLOM_EDIT = ['petugas', 'bentuk', 'frek', 'jatuh', 'tenggat', 'pemeriksa', 'tujuan', 'bentukKirim', 'linkTujuan', 'dasar'];
const KOLOM_TEKS = ['jatuh', 'tenggat', 'frek'];

function pilihan_(kerja) {
  return { grup: [...new Set(kerja.map(t => t.role + '|' + t.grup))], dok: kerja.map(t => t.role + '|' + t.nama) };
}
function hasilEdit_() { const k = bacaPekerjaan_(); try { perbaruiDaftar_(); } catch (e) {} return { tugas: k, pilihan: pilihan_(k) }; }

/** Pastikan setiap kartu di Hasil Kerja punya kolom "Jatuh Tempo" (disisipkan tepat setelah kolom Frekuensi). */
function pastikanJatuh_() {
  const sh = tab_(TAB_KERJA);
  const lastCol = sh.getLastColumn();
  const r5 = sh.getRange(5, 1, 1, lastCol).getDisplayValues()[0], r8 = sh.getRange(8, 1, 1, lastCol).getDisplayValues()[0];
  const awal = [];
  r5.forEach((v, c) => { if (/DOKUMEN/i.test(v) && ROLE_DARI_JUDUL.some(r => r[0].test(v))) awal.push(c); });
  let n = 0;
  for (let i = awal.length - 1; i >= 0; i--) { // dari kanan supaya nomor kolom kartu lain tidak bergeser
    const a = awal[i], z = i + 1 < awal.length ? awal[i + 1] : lastCol;
    const h = r8.slice(a, z).map(x => String(x).trim().toLowerCase());
    if (h.indexOf('jatuh tempo') >= 0) continue;
    const f = h.indexOf('frekuensi'); if (f < 0) continue;
    const kolF = a + f + 1;
    sh.insertColumnAfter(kolF);
    const baru = sh.getRange(8, kolF + 1);
    sh.getRange(8, kolF).copyTo(baru, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    baru.setValue('Jatuh Tempo').setNote('Kapan dokumen ini muncul di Agenda. Contoh: Hari kerja · Sabtu · Senin, Kamis · tgl 5 · tgl 1 dan 15 · akhir bulan · Jan, Jul tgl 10. Kosong = otomatis dari Frekuensi.');
    sh.setColumnWidth(kolF + 1, 130);
    n++;
  }
  return n;
}

/** Jalankan sekali (opsional): menambah kolom Jatuh Tempo sekarang juga. Kalau tidak, kolom dibuat otomatis saat pertama kali diedit dari aplikasi. */
function setupAgenda() { Logger.log('Kolom Jatuh Tempo ditambahkan di ' + pastikanJatuh_() + ' kartu.'); }

function tulisKolom_(sh, t, p) {
  KOLOM_EDIT.forEach(f => {
    if (p[f] === undefined || !t.kol[f]) return;
    const c = sh.getRange(t.baris, t.kol[f]);
    if (KOLOM_TEKS.indexOf(f) >= 0) c.setNumberFormat('@');
    c.setValue(String(p[f]).trim());
  });
}

/** Admin: ubah satu dokumen. p = { nama, petugas, bentuk, frek, jatuh, tenggat, pemeriksa, tujuan, bentukKirim, dasar } */
function adminEditTugas(key, p) {
  const me = wajibAdmin_();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    let kerja = bacaPekerjaan_(), t = kerja.find(x => x.key === key);
    if (!t) throw new Error('Dokumen tidak ditemukan. Muat ulang aplikasi.');
    if (p.jatuh !== undefined && !t.kol.jatuh) { pastikanJatuh_(); kerja = bacaPekerjaan_(); t = kerja.find(x => x.key === key); }
    const nama = String(p.nama || '').trim();
    if (!nama) throw new Error('Nama dokumen wajib diisi.');
    if (nama !== t.nama && kerja.some(x => x.role === t.role && x.nama === nama)) throw new Error('Sudah ada dokumen bernama "' + nama + '" di peran ini.');
    const sh = tab_(TAB_KERJA);
    sh.getRange(t.baris, t.kolNama).setValue(nama);
    tulisKolom_(sh, t, p);
    if (nama !== t.nama) gantiNama_(t, nama);
    log_(me, 'Pengaturan', 'Mengubah dokumen ' + t.peran + ' · ' + nama);
    return hasilEdit_();
  } finally { lock.releaseLock(); }
}

/** Ganti nama: riwayat unggahan & jadwal ikut pindah ke nama baru. */
function gantiNama_(t, nama) {
  const up = ss_().getSheetByName(TAB_UP);
  if (up && up.getLastRow() > 1) {
    const r = up.getRange(2, 6, up.getLastRow() - 1, 2), v = r.getValues(); let ubah = false;
    v.forEach(x => { if (x[0] === t.key) { x[0] = t.role + '|' + nama; x[1] = nama; ubah = true; } });
    if (ubah) r.setValues(v);
  }
  const j = ss_().getSheetByName(TAB_JADWAL);
  if (j && j.getLastRow() > 1) {
    const r = j.getRange(2, 5, j.getLastRow() - 1, 3), v = r.getValues(); let ubah = false;
    v.forEach(x => { if (PERAN_DARI_NAMA[String(x[0]).trim().toLowerCase()] === t.role && String(x[2]).trim() === t.nama) { x[2] = nama; ubah = true; } });
    if (ubah) r.setValues(v);
  }
}

/** Admin: tambah dokumen baru di sebuah kelompok/folder. p = { role, grup, nama, ...kolom } */
function adminTambahTugas(p) {
  const me = wajibAdmin_();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (p.jatuh !== undefined && p.jatuh !== '') pastikanJatuh_();
    const kerja = bacaPekerjaan_();
    const nama = String(p.nama || '').trim();
    if (!nama) throw new Error('Nama dokumen wajib diisi.');
    if (kerja.some(x => x.role === p.role && x.nama === nama)) throw new Error('Sudah ada dokumen bernama "' + nama + '" di peran ini.');
    const sama = kerja.filter(x => x.role === p.role && x.grup === p.grup);
    if (!sama.length) throw new Error('Kelompok/folder tidak ditemukan di Hasil Kerja.');
    const ref = sama[sama.length - 1], sh = tab_(TAB_KERJA);
    let r = ref.baris + 1;
    const kosong = r <= sh.getLastRow()
      && !String(sh.getRange(r, ref.kolNama).getDisplayValue()).trim()
      && !/^[A-Z]\.\s/.test(String(sh.getRange(r, ref.kolCek).getDisplayValue()).trim());
    if (!kosong) { sh.insertRowAfter(ref.baris); r = ref.baris + 1; }
    sh.getRange(r, ref.kolNama).setValue(nama);
    tulisKolom_(sh, Object.assign({}, ref, { baris: r }), p);
    if (ref.kol.folder) sh.getRange(ref.baris, ref.kol.folder).copyTo(sh.getRange(r, ref.kol.folder));
    log_(me, 'Pengaturan', 'Menambah dokumen ' + NAMA_PERAN[p.role] + ' · ' + nama);
    return hasilEdit_();
  } finally { lock.releaseLock(); }
}

/** Admin: hapus dokumen dari daftar (isi baris di kartu itu dikosongkan; riwayat unggahan tetap). */
function adminHapusTugas(key) {
  const me = wajibAdmin_();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const t = bacaPekerjaan_().find(x => x.key === key);
    if (!t) throw new Error('Dokumen tidak ditemukan.');
    tab_(TAB_KERJA).getRange(t.baris, t.kolAwal, 1, t.kolAkhir - t.kolAwal + 1).clearContent();
    log_(me, 'Pengaturan', 'Menghapus dokumen ' + t.peran + ' · ' + t.nama);
    return hasilEdit_();
  } finally { lock.releaseLock(); }
}

/** Admin: hapus satu baris jadwal tambahan. */
function adminHapusJadwal(id) {
  const me = wajibAdmin_();
  const sh = tab_(TAB_JADWAL);
  const v = sh.getRange(2, 13, Math.max(1, sh.getLastRow() - 1), 1).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === String(id)) {
    sh.deleteRow(i + 2); log_(me, 'Pengaturan', 'Menghapus jadwal ' + id); return jadwalUntuk_(me);
  }
  throw new Error('Jadwal tidak ditemukan. Muat ulang aplikasi.');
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
        jatuh: g(kol.jatuh),
        kolTerakhir: kol.terakhir === undefined ? 0 : kol.terakhir + 1, kolTenggat: kol.tenggat === undefined ? 0 : kol.tenggat + 1,
        kolNama: cTugas + 1, kolCek: cCek + 1, kolAwal: k.c + 1, kolAkhir: akhir,
        kol: Object.keys(kol).reduce((o, f) => { o[f] = kol[f] + 1; return o; }, {})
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
