/* Lens yedek — kartlar, yazılar, kitaplar ve ayarların tamamı tek dosyada (Ayarlar → Yedek).
   İçe aktarma birleştirir: telefondaki hiçbir kayıt silinmez. */
'use strict';

// Yedeğe girmeyen geçici kayıtlar: akış önbelleği, kota bloğu, servis günlüğü, son paylaşım/pano, yarım kalan içe aktarma
const BACKUP_SKIP = new Set(['feedCache', 'modelBlocked', 'svcLog', 'lastShare', 'lastClip', 'failedImport', 'clipStamp', 'updCheck']);
const BACKUP_MSG = 'lens.backupMsg'; // sessionStorage: yeniden yüklemeden sonra gösterilecek sonuç
const isPlainObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const idbReq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

function backupCounts({ cards: c = 0, articles: a = 0, books: b = 0 }) { return `${plural(c, 'card')}, ${plural(a, 'article')}, ${plural(b, 'book')}`; }

/* ---------- dışa aktar ---------- */
// Android uygulaması dosyayı kendisi kaydeder (window.nativeSaveBlob); tarayıcıda indirme olarak iner
async function saveBlob(name, blob) {
  if (typeof window.nativeSaveBlob === 'function') return window.nativeSaveBlob(name, blob);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); // büyük kitaplıkta indirme geç başlayabilir
}
function backupStore() {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX)).map((k) => k.slice(STORE_PREFIX.length));
  if (IS_DEV) keys.push(...SHARED_KEYS); // test kopyası bunları asıl Lens'ten okuyabilir
  const out = {};
  for (const k of keys) {
    const v = BACKUP_SKIP.has(k) ? null : store.get(k, null);
    if (v !== null) out[k] = v;
  }
  return out;
}
// Kayıtlar tek tek okunup ayrı parçalara yazılır: resimli kitaplar onlarca MB olabilir, tek dev metin kurulmaz
async function backupRecords(name, parts, onRec) {
  const s = (await DB.open()).transaction(name).objectStore(name);
  let first = true;
  for (const id of await idbReq(s.getAllKeys())) {
    const r = await idbReq(s.get(id));
    parts.push(new Blob([(first ? '' : ',\n') + JSON.stringify(r)]));
    first = false;
    onRec(r);
  }
}
async function buildBackup() {
  const n = { cards: 0, articles: 0, books: 0 };
  const parts = [`{"app":"lens-capture","version":2,"exportedAt":${JSON.stringify(new Date().toISOString())},"store":${JSON.stringify(backupStore())},\n"cards":[`];
  await backupRecords('cards', parts, () => n.cards++);
  parts.push('],\n"articles":[');
  await backupRecords('articles', parts, (a) => (a.kind === 'book' ? n.books++ : n.articles++));
  parts.push(']}');
  return { blob: new Blob(parts, { type: 'application/json' }), n };
}
async function exportBackup() {
  const { blob, n } = await buildBackup();
  toast('Backup ready: ' + backupCounts(n), 3500);
  await saveBlob(`lens-backup-${new Date().toLocaleDateString('sv-SE')}.json`, blob); // yerel tarih, YYYY-AA-GG
}

/* ---------- içe aktar: denetle ---------- */
// bozuk kayıt → null (atlanır); eksik alanlar varsayılanla tamamlanır
function backupCard(c) {
  if (!isPlainObj(c) || typeof c.id !== 'string' || !c.id || typeof c.term !== 'string' || !c.term) return null;
  const srs = isPlainObj(c.srs) ? { ...c.srs } : {};
  for (const [k, v] of Object.entries(SRS.fresh())) if (!Number.isFinite(srs[k])) srs[k] = v;
  const out = { ...c, srs };
  if (!isPlainObj(c.ai)) out.ai = null;
  if (!out.ai) out.status = 'pending';
  else if (c.status !== 'pending') out.status = 'ready';
  if (typeof c.context !== 'string') out.context = '';
  if (!Number.isFinite(c.createdAt)) out.createdAt = now();
  if ('sightings' in c && !Array.isArray(c.sightings)) delete out.sightings;
  return out;
}
function backupArticle(a) {
  if (!isPlainObj(a) || typeof a.id !== 'string' || !a.id || !Array.isArray(a.blocks) || !a.blocks.every(isPlainObj)) return null;
  if (a.kind === 'book' && !(Array.isArray(a.chapters) && a.chapters.length && a.chapters.every(isPlainObj))) return null;
  return Number.isFinite(a.createdAt) ? a : { ...a, createdAt: a.lastOpened || now() };
}
// sürüm 2, sürüm 1 ({cards}) ya da düz kart dizisi; not a Lens backupse hata verir
function readBackup(data) {
  const d = Array.isArray(data) ? { cards: data } : data;
  if (!isPlainObj(d) || !(Array.isArray(d.cards) || Array.isArray(d.articles))) throw new Error('not a Lens backup');
  const list = (x) => (Array.isArray(x) ? x : []);
  const cs = list(d.cards).map(backupCard), as = list(d.articles).map(backupArticle);
  const out = { cards: cs.filter(Boolean), articles: as.filter(Boolean), store: isPlainObj(d.store) ? d.store : {} };
  out.skipped = cs.length + as.length - out.cards.length - out.articles.length;
  if (out.skipped && !out.cards.length && !out.articles.length) throw new Error('no valid entries');
  return out;
}

/* ---------- içe aktar: birleştir ---------- */
// Hangi kopya daha ileride: son tekrar tarihi, sonra tekrar sayısı, sonra görülme. (Yalnız reps'e bakılmaz: "Bilmedim" onu sıfırlar.)
function cardAhead(a, b) {
  const k = (c) => [c.lastReviewed || 0, c.srs.reps + c.srs.lapses, c.srs.interval, c.seen || 1];
  const x = k(a), y = k(b), i = x.findIndex((v, j) => v !== y[j]);
  return i >= 0 && x[i] > y[i];
}
function mergeCard(old, inc) {
  if (!old) return inc;
  old = backupCard(old) || old;
  const [win, lose] = cardAhead(inc, old) ? [inc, old] : [old, inc];
  const out = { ...win };
  if (lose.ai && !lose.ai.basic && (!win.ai || win.ai.basic)) Object.assign(out, { ai: lose.ai, status: 'ready', error: null });
  if ((lose.seen || 1) > (win.seen || 1)) out.seen = lose.seen;
  const key = (x) => x.aid || x.s;
  const have = new Set((win.sightings || []).map(key));
  const extra = (lose.sightings || []).filter((x) => !have.has(key(x)));
  if (extra.length) out.sightings = [...(win.sightings || []), ...extra].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, SIGHT_MAX);
  return JSON.stringify(out) === JSON.stringify(old) ? null : out; // null: değişen bir şey yok
}
function mergeArticle(old, inc) {
  if (!old) return inc;
  const t = (a) => a.lastOpened || a.createdAt || 0;
  const d = t(inc) - t(old) || (inc.progress || 0) - (old.progress || 0); // aynı açılıştan iki yedek: daha çok okunmuş olan
  return d > 0 ? inc : null;
}
// Kartlar ve yazılar tek işlemde yazılır: yer biterse ya da hata olursa hiçbiri değişmez
async function writeBackup(b) {
  const t = (await DB.open()).transaction(['cards', 'articles'], 'readwrite');
  const done = new Promise((res, rej) => { t.oncomplete = res; t.onabort = () => rej(t.error || new Error('iptal')); });
  done.catch(() => {});
  const n = { cards: 0, articles: 0, books: 0 };
  const put = async (name, list, merge) => {
    const s = t.objectStore(name);
    for (const r of list) {
      const m = merge(await idbReq(s.get(r.id)), r);
      if (!m) continue;
      await idbReq(s.put(m));
      n[name === 'cards' ? 'cards' : r.kind === 'book' ? 'books' : 'articles']++;
    }
  };
  try {
    await put('cards', b.cards, mergeCard);
    await put('articles', b.articles, mergeArticle);
  } catch (e) {
    try { t.abort(); } catch {}
    throw e;
  }
  await done;
  return n;
}
function applyBackupStore(s) {
  for (const [k, v] of Object.entries(s)) {
    if (BACKUP_SKIP.has(k) || k === 'aiCache' || v === null || (k === 'apiKey' && !v)) continue;
    store.set(k, v);
  }
  if (isPlainObj(s.aiCache)) { // en son: yer kalmazsa ayarlar değil önbellek eksik kalsın
    const all = Object.entries({ ...s.aiCache, ...store.get('aiCache', {}) });
    store.set('aiCache', Object.fromEntries(all.slice(-AI_CACHE_MAX)));
  }
}
async function importBackup(file) {
  let b;
  try { b = readBackup(JSON.parse(await file.text())); } catch { return toast('Couldn’t read the file'); }
  toast('Importing…', 60000);
  let n;
  try { n = await writeBackup(b); } catch (e) {
    return toast(e?.name === 'QuotaExceededError' ? 'Not enough space on the phone. Nothing was changed' : 'Import failed. Nothing was changed', 5000);
  }
  applyBackupStore(b.store);
  const msg = (n.cards + n.articles + n.books ? backupCounts(n) + ' imported' : 'Nothing new, you already have everything') +
    (b.skipped ? ` · skipped ${plural(b.skipped, 'damaged entry', 'damaged entries')}` : '');
  // bellekteki kart/yazı/ayar kopyaları eskidi: uygulama yeni veriyle baştan açılır, sonuç orada gösterilir
  try { sessionStorage.setItem(BACKUP_MSG, msg); } catch {}
  location.replace(location.pathname + '?view=settings');
}

function bindBackup() {
  const exp = $('#exportBtn'), imp = $('#importFile');
  exp.addEventListener('click', async () => {
    exp.disabled = true;
    try { await exportBackup(); } catch { toast('Backup failed', 4000); }
    exp.disabled = false;
  });
  imp.addEventListener('change', async () => {
    const f = imp.files[0];
    if (!f) return;
    imp.disabled = true;
    await importBackup(f);
    imp.value = '';
    imp.disabled = false;
  });
  try {
    const msg = sessionStorage.getItem(BACKUP_MSG);
    if (msg) { sessionStorage.removeItem(BACKUP_MSG); toast(msg, 6000); }
  } catch {}
}
