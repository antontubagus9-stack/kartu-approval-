/* Kartu Approval · pengirim latar (v186, server Cloudflare v187)
 * Mengirim file yang masih antre di HP walaupun aplikasi sudah ditutup (Android: Chrome, Edge, Samsung Internet).
 * iPhone/iPad belum mendukung pengiriman latar: di sana file tetap aman di HP dan terkirim saat aplikasi dibuka lagi.
 * File ini TIDAK menyimpan cache apa pun, jadi pembaruan aplikasi tetap langsung masuk. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const TOLAK = /tidak ditemukan|terdaftar|nonaktif|kedaluwarsa|bukan tugas|ditugaskan ke orang lain|Link harus|belum punya Link Folder|tidak valid|tidak diizinkan|lebih dari 25 MB/i;
const buka = (n, st, kp) => new Promise((ok, no) => { const r = indexedDB.open(n, 1); r.onupgradeneeded = () => r.result.createObjectStore(st, kp ? { keyPath: kp } : undefined); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ambil = (db, st, k) => new Promise((ok, no) => { const t = db.transaction(st, 'readonly'), s = t.objectStore(st), r = k === undefined ? s.getAll() : s.get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const taruh = (db, st, v, k) => new Promise((ok, no) => { const t = db.transaction(st, 'readwrite'), s = t.objectStore(st); k === undefined ? s.put(v) : s.put(v, k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); });
const buang = (db, st, k) => new Promise((ok, no) => { const t = db.transaction(st, 'readwrite'); t.objectStore(st).delete(k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); });
const jendela = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
async function kirim() {
  if ((await jendela()).some(c => c.visibilityState === 'visible')) return; // aplikasi sedang dibuka: aplikasi sendiri yang mengirim
  const L = await buka('ka-latar', 'k'), s = await ambil(L, 'k', 'sesi'); if (!s || !s.sesi || !s.api) return;
  const A = await buka('ka-antre', 'a', 'qid'), xs = ((await ambil(A, 'a')) || []).filter(x => x && x.p && !x.gagal && (!x.email || x.email === s.email));
  let ulang = false, n = 0;
  for (const x of xs) {
    if ((await jendela()).some(c => c.visibilityState === 'visible')) break; // aplikasi dibuka lagi di tengah jalan
    let r;
    try {
      let res;
      if (/script\.google(usercontent)?\.com/.test(s.api) || !x.p.data) res = await fetch(s.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ aksi: x.p.data ? 'unggah' : 'unggahLink', args: [x.p], sesi: s.sesi }) });
      else { // server Cloudflare (v187): file mentah ke /unggah
        const b = atob(x.p.data), u8 = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
        const sidik = [...new Uint8Array(await crypto.subtle.digest('SHA-256', u8))].map(v => v.toString(16).padStart(2, '0')).join(''), meta = Object.assign({}, x.p, { sidik }); delete meta.data;
        res = await fetch(s.api.replace(/\/+$/, '') + '/unggah', { method: 'PUT', headers: { Authorization: 'Bearer ' + s.sesi, 'X-KA-Meta': btoa(unescape(encodeURIComponent(JSON.stringify(meta)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), 'Content-Type': 'application/octet-stream' }, body: u8 });
      }
      r = JSON.parse(await res.text());
    }
    catch (e) { ulang = true; break; } // belum ada sinyal / server penuh: dicoba lagi nanti oleh HP
    if (r.sesi) { s.sesi = r.sesi; await taruh(L, 'k', s, 'sesi'); }
    if (r.ok) { await buang(A, 'a', x.qid); n++; continue; }
    if (r.auth) break; // sesi habis: tunggu pemilik masuk lagi
    if (TOLAK.test(String(r.error || ''))) { x.gagal = true; x.pesan = String(r.error); await taruh(A, 'a', x); continue; }
    ulang = true; break; // galat sementara di server
  }
  if (n) (await jendela()).forEach(c => c.postMessage({ ka: 'terkirim', n }));
  if (ulang) throw new Error('dicoba lagi nanti');
}
self.addEventListener('sync', e => { if (e.tag === 'ka-kirim') e.waitUntil(kirim()); });
