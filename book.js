/* Lens — e-kitap (EPUB).
   Kitap telefondaki dosyadan açılır, bölümlerine ayrılıp kütüphaneye (IndexedDB `articles`, kind: 'book') kaydedilir.
   Okuyucu kitapta sayfa sayfa çalışır (CSS sütunları): kaydırarak ya da kenarlara dokunarak sayfa çevrilir,
   kelimeye dokunmak yazılardaki gibi paneli açar. Blok numaraları kitap boyunca tektir (çeviri, seçim, kalıp aynı kodla çalışır). */
'use strict';

/* ---------- zip (EPUB bir zip dosyasıdır; dış kütüphane yok, tarayıcının açıcısı) ---------- */
function zipEntries(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw bookErr('notzip');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const map = new Map();
  for (let k = 0; k < n && p + 46 <= buf.byteLength; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    map.set(dec.decode(u8.subarray(p + 46, p + 46 + nl)), {
      method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true)
    });
    p += 46 + nl + el + cl;
  }
  return map;
}
async function zipData(buf, ent) {
  const dv = new DataView(buf);
  const start = ent.off + 30 + dv.getUint16(ent.off + 26, true) + dv.getUint16(ent.off + 28, true);
  const raw = new Uint8Array(buf, start, ent.csize);
  if (ent.method === 0) return raw;
  if (ent.method !== 8) throw bookErr('zipmethod');
  const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}
function bookErr(kind) { const e = new Error(kind); e.kind = kind; return e; }

/* ---------- EPUB → { title, author, blocks, chapters, cover, start } ---------- */
const BK_BLOCK = new Set('address article aside blockquote body center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tbody thead tfoot tr td th ul'.split(' '));
const BK_SKIP = new Set('script style head title noscript template audio video'.split(' '));
const XLINK = 'http://www.w3.org/1999/xlink';
const bkDir = (p) => p.slice(0, p.lastIndexOf('/') + 1);
function bkResolve(base, href) {
  const [path, frag = ''] = String(href || '').split('#');
  let out = path;
  try { out = decodeURIComponent(new URL(path, 'http://x/' + base).pathname.slice(1)); } catch {}
  return { path: out, frag: decodeURIComponent(frag) };
}
const bkTag = (el) => (el.localName || '').toLowerCase();
function bkNorm(t) {
  return String(t).replace(/[\u00ad\u200b\u200c\u200d\ufeff]/g, '').replace(/\s+/g, ' ')
    .split('\u0001').map((l) => l.trim()).filter(Boolean).join('\n').trim();
}
async function blobDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}
// büyük resimler küçültülür (kitap telefonun deposunda durur)
async function bookImage(bytes, path, maxSide = 1100, limit = 200000) {
  const ext = (path.match(/\.(\w+)$/) || [])[1]?.toLowerCase();
  const mime = { png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[ext] || 'image/jpeg';
  const blob = new Blob([bytes], { type: mime });
  if ((bytes.length <= limit && maxSide > 600) || mime === 'image/svg+xml') return blobDataURL(blob);
  try {
    const bmp = await createImageBitmap(blob);
    const sc = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc);
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } catch { return bytes.length <= limit * 3 ? blobDataURL(blob) : ''; }
}

async function parseEpub(file) {
  const buf = await file.arrayBuffer();
  const zip = zipEntries(buf);
  const lower = new Map([...zip.keys()].map((k) => [k.toLowerCase(), k]));
  const ent = (p) => zip.get(p) || zip.get(lower.get(String(p).toLowerCase()));
  const bytes = async (p) => { const en = ent(p); return en ? zipData(buf, en) : null; };
  const text = async (p) => { const b = await bytes(p); return b ? new TextDecoder().decode(b) : null; };
  const parse = (s, type = 'application/xml') => new DOMParser().parseFromString(s, type);
  const parseX = (s) => { // XHTML; bozuksa HTML olarak dene
    const d = parse(s, 'application/xhtml+xml');
    return d.getElementsByTagName('parsererror').length ? parse(s, 'text/html') : d;
  };
  const byTag = (root, name) => [...root.getElementsByTagNameNS('*', name)];

  const container = await text('META-INF/container.xml');
  if (!container) throw bookErr('notepub');
  const opfPath = byTag(parse(container), 'rootfile')[0]?.getAttribute('full-path');
  const opfTxt = opfPath && await text(opfPath);
  if (!opfTxt) throw bookErr('notepub');
  const enc = await text('META-INF/encryption.xml');
  if (enc && /URI="[^"]+\.(x?html?|xml)"/i.test(enc)) throw bookErr('drm');
  const opf = parse(opfTxt);
  const base = bkDir(opfPath);
  const title = byTag(opf, 'title')[0]?.textContent.trim().replace(/\s+/g, ' ') || file.name.replace(/\.epub$/i, '');
  const author = byTag(opf, 'creator').map((x) => x.textContent.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 2).join(', ');
  const items = new Map();
  for (const it of byTag(opf, 'item')) {
    items.set(it.getAttribute('id'), { path: bkResolve(base, it.getAttribute('href')).path, type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '', id: it.getAttribute('id') || '' });
  }
  const spineEl = byTag(opf, 'spine')[0];
  const spine = byTag(opf, 'itemref').filter((r) => r.getAttribute('linear') !== 'no')
    .map((r) => items.get(r.getAttribute('idref'))).filter((x) => x && /html|xml/i.test(x.type) && !/ncx/.test(x.type));
  if (!spine.length) throw bookErr('notepub');

  // içindekiler (EPUB3 nav, yoksa EPUB2 ncx) → { path, frag, label }
  const toc = [];
  let startRef = null;
  const tocPush = (dir, href, label) => {
    label = String(label || '').replace(/\s+/g, ' ').trim();
    if (href && label) toc.push({ ...bkResolve(dir, href), label });
  };
  const navItem = [...items.values()].find((x) => /\bnav\b/.test(x.props));
  if (navItem) {
    const d = parse(await text(navItem.path) || '', 'text/html');
    const navs = [...d.querySelectorAll('nav')];
    const tn = navs.find((n) => /toc/.test(n.getAttribute('epub:type') || '')) || navs[0];
    tn?.querySelectorAll('a[href]').forEach((a) => tocPush(bkDir(navItem.path), a.getAttribute('href'), a.textContent));
    const lm = navs.find((n) => /landmarks/.test(n.getAttribute('epub:type') || ''));
    const bm = lm && [...lm.querySelectorAll('a[href]')].find((a) => /bodymatter/.test(a.getAttribute('epub:type') || ''));
    if (bm) startRef = bkResolve(bkDir(navItem.path), bm.getAttribute('href')).path;
  }
  if (!toc.length) {
    const ncx = items.get(spineEl?.getAttribute('toc')) || [...items.values()].find((x) => /ncx/.test(x.type));
    const s = ncx && await text(ncx.path);
    if (s) for (const np of byTag(parse(s), 'navPoint')) tocPush(bkDir(ncx.path), byTag(np, 'content')[0]?.getAttribute('src'), byTag(np, 'text')[0]?.textContent);
  }
  if (!startRef) {
    const g = byTag(opf, 'reference').find((r) => /^(text|bodymatter|start)$/i.test(r.getAttribute('type') || ''));
    if (g) startRef = bkResolve(base, g.getAttribute('href')).path;
  }

  // kapak
  let coverItem = [...items.values()].find((x) => /cover-image/.test(x.props));
  if (!coverItem) { const m = byTag(opf, 'meta').find((x) => x.getAttribute('name') === 'cover'); if (m) coverItem = items.get(m.getAttribute('content')); }
  if (!coverItem) coverItem = [...items.values()].find((x) => /^image\//.test(x.type) && /cover/i.test(x.id + x.path));

  // bölümler ve bloklar
  const blocks = [], chapters = [];
  let cur = null;
  const startChapter = (label, path) => {
    if (cur && !cur.has) { if (label && !cur.title) cur.title = label; return; }
    cur = { title: label || '', b0: blocks.length, path, has: false };
    chapters.push(cur);
  };
  const imgSrc = (n) => n.getAttribute('src') || n.getAttributeNS(XLINK, 'href') || n.getAttribute('xlink:href') || n.getAttribute('href') || '';
  for (const it of spine) {
    const s = await text(it.path);
    if (s == null) continue;
    const doc = parseX(s);
    const dir = bkDir(it.path);
    const own = toc.filter((t) => t.path === it.path);
    const anchors = new Map(own.filter((t) => t.frag).map((t) => [t.frag, t.label]));
    const fileLabel = own.find((t) => !t.frag)?.label;
    if (!cur || fileLabel || !toc.length) startChapter(fileLabel || '', it.path);
    else if (!cur.path) cur.path = it.path;
    const hasAnchor = (el) => anchors.size > 0 && ((el.id && anchors.has(el.id)) || [...el.querySelectorAll('[id]')].some((x) => anchors.has(x.id)));
    const anchorIn = (el) => {
      if (!anchors.size) return;
      if (el.id && anchors.has(el.id)) startChapter(anchors.get(el.id), it.path);
      else for (const x of el.querySelectorAll('[id]')) if (anchors.has(x.id)) { startChapter(anchors.get(x.id), it.path); break; }
    };
    const emitImg = (src) => { if (src) { blocks.push({ t: 'img', src: bkResolve(dir, src).path }); cur.has = true; } };
    const emit = (tag, buf, ctx) => {
      const t = bkNorm(buf.t);
      if (t) {
        const ty = /^h[1-6]$/.test(tag) ? 'h' : tag === 'li' || tag === 'dt' ? 'li' : tag === 'figcaption' ? 'cap' : ctx === 'q' || tag === 'blockquote' ? 'q' : 'p';
        blocks.push(ty === 'h' ? { t: 'h', lv: +tag[1], text: t } : { t: ty, text: t });
        cur.has = true;
      }
      buf.imgs.forEach(emitImg);
    };
    const inline = (el, buf) => {
      for (const n of el.childNodes) {
        if (n.nodeType === 3) buf.t += n.nodeValue;
        else if (n.nodeType === 1) {
          const tg = bkTag(n);
          if (tg === 'br') buf.t += '\u0001';
          else if (tg === 'img' || tg === 'image') buf.imgs.push(imgSrc(n));
          else if (!BK_SKIP.has(tg)) inline(n, buf);
        }
      }
    };
    const walk = (el, ctx) => {
      const tag = bkTag(el);
      if (BK_SKIP.has(tag) || tag === 'hr') return;
      if (tag === 'img') { anchorIn(el); return emitImg(imgSrc(el)); }
      if (tag === 'svg') { anchorIn(el); const im = el.getElementsByTagNameNS('*', 'image')[0]; return im && emitImg(imgSrc(im)); }
      const c2 = tag === 'blockquote' ? 'q' : ctx;
      if ([...el.children].some((k) => BK_BLOCK.has(bkTag(k)))) {
        if (el.id && anchors.has(el.id)) startChapter(anchors.get(el.id), it.path);
        let buf = { t: '', imgs: [] };
        const flush = () => { emit('p', buf, c2); buf = { t: '', imgs: [] }; };
        for (const n of el.childNodes) {
          if (n.nodeType === 3) buf.t += n.nodeValue;
          else if (n.nodeType === 1) {
            const k = bkTag(n);
            if (BK_BLOCK.has(k) || k === 'svg' || k === 'img') { flush(); walk(n, c2); }
            else if (k === 'br') buf.t += '\u0001';
            else if (!BK_SKIP.has(k)) { if (hasAnchor(n)) { flush(); anchorIn(n); } inline(n, buf); }
          }
        }
        flush();
      } else {
        anchorIn(el);
        const buf = { t: '', imgs: [] };
        inline(el, buf);
        emit(tag, buf, c2);
      }
    };
    const body = doc.body || doc.getElementsByTagNameNS('*', 'body')[0];
    if (body) walk(body, '');
  }
  if (!blocks.some((b) => b.text)) throw bookErr('empty');

  // bölüm sınırları, adları; metinsiz (yalnız resim) bölümler sonrakiyle birleşir
  chapters.forEach((c, i) => (c.b1 = i + 1 < chapters.length ? chapters[i + 1].b0 : blocks.length));
  let chs = chapters.filter((c) => c.b1 > c.b0);
  for (let i = 0; i < chs.length; i++) {
    const c = chs[i];
    if (blocks.slice(c.b0, c.b1).some((b) => b.text)) continue;
    if (i + 1 < chs.length) { chs[i + 1].b0 = c.b0; chs[i + 1].title = chs[i + 1].title || c.title; } else if (i > 0) chs[i - 1].b1 = c.b1;
    chs.splice(i--, 1);
  }
  let words = 0;
  chs = chs.map((c) => {
    const bl = blocks.slice(c.b0, c.b1);
    const h = bl.slice(0, 4).find((b) => b.t === 'h');
    const w = bl.reduce((n, b) => n + (b.text ? wordCount(b.text) : 0), 0);
    const out = { title: c.title || (h ? h.text.replace(/\n/g, ' ') : ''), b0: c.b0, b1: c.b1, w, w0: words, path: c.path };
    words += w;
    return out;
  });
  chs.forEach((c, i) => { if (!c.title) c.title = i === 0 ? title : `Chapter ${i + 1}`; if (c.title.length > 80) c.title = c.title.slice(0, 77) + '…'; });
  let start = 0;
  if (startRef) { const k = chs.findIndex((c) => c.path === startRef); if (k > 0) start = k; }

  // resimler: veri adresine çevrilir (toplam ~12 MB sınırı)
  const cache = new Map();
  let budget = 12e6;
  for (const b of blocks.filter((x) => x.t === 'img')) {
    if (!cache.has(b.src)) {
      const by = budget > 0 ? await bytes(b.src) : null;
      const url = by ? await bookImage(by, b.src) : '';
      budget -= url.length;
      cache.set(b.src, url);
    }
    b.src = cache.get(b.src);
  }
  const keep = blocks.map((b) => !(b.t === 'img' && !b.src));
  const remap = []; let k = 0;
  keep.forEach((ok, i) => { remap[i] = k; if (ok) k++; });
  remap[blocks.length] = k;
  chs.forEach((c) => { c.b0 = remap[c.b0]; c.b1 = remap[c.b1]; delete c.path; });
  const fin = blocks.filter((_, i) => keep[i]);

  let cover = '';
  if (coverItem) { const by = await bytes(coverItem.path); if (by) cover = await bookImage(by, coverItem.path, 360, 0); }
  if (!cover) cover = fin.slice(0, 6).find((b) => b.t === 'img')?.src || '';
  return { title, author, blocks: fin, chapters: chs.filter((c) => c.b1 > c.b0), cover, start, words };
}

async function importBook(file) {
  if (!file) return;
  if (!/\.epub$/i.test(file.name) && file.type !== 'application/epub+zip') {
    return toast(/\.(mobi|azw3?|kfx|pdf)$/i.test(file.name) ? 'Only EPUB books can be opened (not MOBI/AZW/PDF)' : 'This isn’t an EPUB file', 4500);
  }
  toast('Preparing the book…', 20000);
  let b;
  try { b = await parseEpub(file); } catch (e) {
    console.warn('epub', e);
    return toast({ drm: 'This book is copy-protected (DRM) and can’t be opened', empty: 'No readable text found in the book' }[e.kind] || 'Couldn’t open the book: the EPUB file is unreadable', 5000);
  }
  await loadArticles();
  const key = 'book:' + (b.title + '|' + b.author).toLowerCase();
  const ex = articles.find((x) => x.kind === 'book' && x.key === key);
  if (ex) { toast('This book is already in your library'); return openArticle(ex.id); }
  const art = {
    id: uid(), kind: 'book', key, url: '', title: b.title, author: b.author, site: b.author || 'Book', byline: '', published: '',
    image: b.cover, blocks: b.blocks, chapters: b.chapters, words: b.words, minutes: Math.max(1, Math.round(b.words / 200)),
    pos: { ch: b.start }, createdAt: now(), progress: 0, trans: {}, via: 'kitap', layout: null
  };
  try { await saveArticle(art); } catch (e) { return toast('Couldn’t save the book: the phone may be out of space', 5000); }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  toast('Book added to your library');
  return openArticle(art.id);
}

/* ---------- kitap okuyucu (sayfalı) ---------- */
const bk = { ch: 0, page: 0, n: 1, W: 0, saveT: null, lift: 0, swipe: null };
const bookPrefs = {
  get font() { return store.get('bookFont', 'serif'); },
  get lh() { return store.get('bookLH', 1.6); },
  get align() { return store.get('bookAlign', 'justify'); }
};

function bookOpen(a) {
  $('#readerSite').textContent = a.title;
  closePanels();
  bk.ch = Math.min(Math.max(0, a.pos?.ch || 0), a.chapters.length - 1);
  bookRender(a.pos?.b != null ? { b: a.pos.b, i: a.pos.i } : 'start');
  bookChapterSide();
}
// bölüm açılınca: kalıpları bul, kart kelimelerine rastlamaları kaydet
function bookChapterSide() {
  const a = rd.art, ch = a.chapters[bk.ch];
  bookPhrases(a, bk.ch);
  recordSightings({ ...a, blocks: a.blocks.slice(ch.b0, ch.b1) }).catch(() => {});
}

function bookRender(anchor) {
  const a = rd.art, ch = a.chapters[bk.ch];
  if (!$('#bkPages')) anchor = anchor || 'start';
  // yeniden çizim: seçili kelime ya da son not edilen yer (yazı boyutu değişmiş olabilir, ekrandan ölçme)
  if (anchor === undefined) anchor = rd.sel && rd.sel.b >= ch.b0 && rd.sel.b < ch.b1 ? { b: rd.sel.b, i: rd.sel.i0 } : a.pos?.ch === bk.ch && a.pos.b != null ? { b: a.pos.b, i: a.pos.i } : 'start';
  const textHTML = readerTextFn(a);
  const parts = [];
  for (let b = ch.b0; b < ch.b1; b++) {
    const bl = a.blocks[b];
    if (bl.t === 'img') { parts.push(`<img class="r-img bk-img" data-block="${b}" src="${esc(bl.src)}" alt="">`); continue; }
    const tag = { h: 'h2', li: 'li', q: 'blockquote', cap: 'p', p: 'p' }[bl.t] || 'p';
    const first = b === ch.b0 || (b === ch.b0 + 1 && a.blocks[ch.b0].t === 'img');
    const tr = a.trans?.[b] && a.showTr?.[b] ? `<div class="r-tr" data-trof="${b}"><span class="r-tr-l">Turkish</span>${esc(a.trans[b])}</div>` : '';
    parts.push(`<${tag} class="rb rb-${bl.t}${bl.t === 'h' && first ? ' bk-chh' : ''}" data-block="${b}">${textHTML(bl.text, b)}</${tag}>${tr}`);
  }
  const next = a.chapters[bk.ch + 1];
  $('#readerBody').innerHTML = `
    <div class="bk-vp" id="bkVp"><div class="bk-pages r-text" id="bkPages" lang="en">${parts.join('')}
      <section class="bk-end">
        <div class="bk-end-h">${next ? 'End of chapter' : 'End of book'}</div>
        <section class="r-sum r-ph" id="rPh"${phrasesHTML(a) ? '' : ' hidden'}>${phrasesHTML(a)}</section>
        <section class="r-sum" id="rSum">${endSummaryHTML(a)}</section>
        ${next ? `<button class="primary bk-next" id="bkNext"><span>Next chapter</span><small>${esc(next.title)}</small></button>` : ''}
      </section></div></div>
    <div class="bk-foot"><span class="bk-chname">${esc(ch.title)}</span><span id="bkPg"></span></div>`;
  bookLayout(anchor);
  // yazı tipi ya da resimler sonradan yüklenince sayfalar değişir: aynı yere yeniden hizala
  const imgs = $$('#bkPages img').filter((i) => !i.complete);
  if (imgs.length || document.fonts?.status === 'loading') {
    const pg = $('#bkPages'), page = bk.page;
    Promise.all([document.fonts?.ready, ...imgs.map((i) => i.decode().catch(() => {}))]).then(() => {
      if ($('#bkPages') !== pg || bk.page !== page) return; // bu arada sayfa çevrildiyse dokunma
      bookLayout(rd.sel ? { b: rd.sel.b, i: rd.sel.i0 } : anchor);
    });
  }
  if (rd.sel) markSelection();
  bk.lift = 0;
  if (!$('#sheet').hidden) bookLift();
}

function bookLayout(anchor) {
  const vp = $('#bkVp'), pg = $('#bkPages');
  if (!vp || !pg) return;
  const W = vp.clientWidth, H = vp.clientHeight;
  const pad = W > 700 ? Math.round((W - 620) / 2) : W < 360 ? 18 : 22;
  bk.W = W;
  pg.style.cssText = `height:${H}px;padding:18px ${pad}px 10px;column-width:${W - 2 * pad}px;column-gap:${2 * pad}px;--bk-h:${H - 40}px`;
  bookRecount();
  let p = 0;
  if (anchor === 'end') p = bk.n - 1;
  else if (anchor && typeof anchor === 'object') p = bookPageOf(anchor);
  bookGo(p, false);
}
function bookRecount() {
  const pg = $('#bkPages');
  if (!pg || !bk.W) return;
  const last = pg.lastElementChild;
  const r = last && [...last.getClientRects()].pop();
  const byRect = r ? Math.floor((r.right - 2 - pg.getBoundingClientRect().left + pg.scrollLeft) / bk.W) + 1 : 1;
  bk.n = Math.max(1, byRect, Math.round(pg.scrollWidth / bk.W));
  bookFoot();
}
// bir öğenin bulunduğu sayfa
function bookPageOfEl(el) {
  const pg = $('#bkPages');
  const r = el && el.getClientRects()[0];
  if (!pg || !r) return 0;
  return Math.max(0, Math.min(bk.n - 1, Math.floor((r.left + 1 - pg.getBoundingClientRect().left + pg.scrollLeft) / bk.W)));
}
function bookPageOf({ b, i }) {
  const el = (i != null && $(`#bkPages .w[data-b="${b}"][data-i="${i}"]`)) || $(`#bkPages [data-block="${b}"]`);
  return el ? bookPageOfEl(el) : 0;
}
// sayfadaki ilk kelime: kaldığın yer olarak saklanır (yazı boyu değişse de aynı yerden açılır)
function bookAnchor() {
  const ws = $$('#bkPages .w');
  if (!ws.length || !bk.W) return null;
  let lo = 0, hi = ws.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (bookPageOfEl(ws[m]) >= bk.page) { ans = m; hi = m - 1; } else lo = m + 1; }
  if (ans < 0) { const els = $$('#bkPages [data-block]'); const el = els.find((x) => bookPageOfEl(x) >= bk.page) || els[els.length - 1]; return el ? { b: +el.dataset.block } : null; }
  const w = ws[ans];
  const blk = $$('#bkPages img[data-block]').find((x) => bookPageOfEl(x) === bk.page && +x.dataset.block < +w.dataset.b);
  return blk ? { b: +blk.dataset.block } : { b: +w.dataset.b, i: +w.dataset.i };
}
function bookGo(p, anim = true) {
  const pg = $('#bkPages');
  if (!pg) return;
  bk.page = Math.max(0, Math.min(bk.n - 1, p));
  pg.scrollTo({ left: bk.page * bk.W, behavior: anim && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  bookFoot();
  // konum hemen not edilir, depoya kısa bir gecikmeyle yazılır (her sayfada koca kitabı yazmamak için)
  const a = rd.art;
  a.pos = { ch: bk.ch, ...(bookAnchor() || {}) };
  a.progress = bookFrac();
  clearTimeout(bk.saveT);
  bk.saveT = setTimeout(bookSavePos, 900);
}
function bookFrac() {
  const a = rd.art, ch = a.chapters[bk.ch];
  return a.words ? Math.min(1, (ch.w0 + ch.w * ((bk.page + 1) / bk.n)) / a.words) : 0;
}
function bookFoot() {
  const a = rd.art;
  if (!a || a.kind !== 'book') return;
  const left = bk.n - bk.page - 1;
  const ch = a.chapters[bk.ch];
  const mins = Math.round((ch.w * left) / bk.n / 180);
  if ($('#bkPg')) $('#bkPg').textContent = `${bk.page + 1} / ${bk.n}` + (left > 0 && mins > 0 ? ` · ${mins} min left in chapter` : '');
  $('#rProgress').style.width = Math.round(bookFrac() * 100) + '%';
}
function bookSavePos() {
  if (!bk.saveT) return;
  clearTimeout(bk.saveT);
  bk.saveT = null;
  const a = rd.art;
  if (a?.kind === 'book') saveArticle(a);
}
function bookChapter(c, anchor) {
  const a = rd.art;
  if (c < 0 || c >= a.chapters.length) return;
  closeSheet();
  if (rd.reading) stopReadAloud();
  bk.ch = c;
  bookRender(anchor);
  bookChapterSide();
}
function bookNext() { if (bk.page < bk.n - 1) bookGo(bk.page + 1); else if (bk.ch < rd.art.chapters.length - 1) bookChapter(bk.ch + 1, 'start'); }
function bookPrev() { if (bk.page > 0) bookGo(bk.page - 1); else if (bk.ch > 0) bookChapter(bk.ch - 1, 'end'); }
// kelime dışına dokunma: sol kenar geri, sağ kenar ileri
function bookTap(e) {
  if (e.target.closest('button, a, input, label, .r-sum')) return;
  const x = e.clientX / innerWidth;
  if (x < 0.3) bookPrev(); else if (x > 0.7) bookNext();
}
// sesli okuma bölüm/sayfa değiştirdikçe takip et
function bookFollowBlock(b) {
  const a = rd.art;
  const c = a.chapters.findIndex((x) => b >= x.b0 && b < x.b1);
  if (c < 0) return;
  if (c !== bk.ch) { bk.ch = c; bookRender({ b }); bookChapterSide(); return; }
  const p = bookPageOf({ b });
  if (p !== bk.page) bookGo(p);
}
// alt panel açıkken seçili kelime panelin altında kalmasın: sayfa yukarı kayar
function bookLift() {
  const vp = $('#bkVp');
  if (!vp) return;
  const sh = $('#sheet');
  let lift = 0;
  const w = $('#bkPages .w.sel');
  if (!sh.hidden && w) {
    const top = sh.offsetTop; // açılış hareketinden etkilenmeyen konum
    const r = w.getBoundingClientRect();
    const bottom = r.bottom + bk.lift, wtop = r.top + bk.lift; // kaydırılmamış konum
    const bar = $('#view-reader .r-bar').getBoundingClientRect().bottom;
    if (bottom > top - 12) lift = Math.max(0, Math.min(bottom - top + 24, wtop - bar - 8));
  }
  bk.lift = lift;
  vp.style.transform = lift ? `translateY(${-lift}px)` : '';
}

/* ----- içindekiler ----- */
function bookTocHTML() {
  const a = rd.art;
  return `${panelHead('Contents', `<span class="sub">${Math.round(bookFrac() * 100)}% read</span>`)}
    <ol class="bk-toc-l">${a.chapters.map((c, i) => `<li><button data-ch="${i}" class="${i === bk.ch ? 'on' : ''}"><span>${esc(c.title)}</span><small>${Math.max(1, Math.round(c.w / 180))} min</small></button></li>`).join('')}</ol>`;
}
function bookPrefsHTML(sizes) {
  return `
    <div class="pref"><span>Font</span><div class="seg">${[['serif', 'Book'], ['sans', 'Plain']].map(([k, l]) => `<button data-bfont="${k}" class="${bookPrefs.font === k ? 'on' : ''}"${k === 'serif' ? ' style="font-family:var(--serif)"' : ''}>${l}</button>`).join('')}</div></div>
    <div class="pref"><span>Size</span><div class="seg">${sizes.map((s) => `<button data-size="${s}" class="${readPrefs.size === s ? 'on' : ''}" style="font-size:${Math.round(s * 0.75)}px">A</button>`).join('')}</div></div>
    <div class="pref"><span>Line spacing</span><div class="seg">${[[1.45, 'Tight'], [1.6, 'Normal'], [1.8, 'Wide']].map(([k, l]) => `<button data-blh="${k}" class="${bookPrefs.lh === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="pref"><span>Alignment</span><div class="seg">${[['justify', 'Justified'], ['left', 'Left']].map(([k, l]) => `<button data-balign="${k}" class="${bookPrefs.align === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="pref"><span>Theme</span><div class="seg">
      ${[['auto', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']].map(([k, l]) => `<button data-theme="${k}" class="${readPrefs.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="pref"><span>Oxford highlight</span><div class="seg">
      ${[[0, 'Off'], [1, 'All'], [2, 'A2+'], [3, 'B1+'], [4, 'B2+'], [5, 'C1']].map(([k, l]) => `<button data-ox="${k}" class="${readPrefs.ox === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="legend">To turn the page, swipe or tap the left or right edge of the screen.</div>`;
}

/* ----- kalıplar: kitapta bölüm bölüm ----- */
async function bookPhrases(a, c) {
  if (!a || !settings.apiKey) return;
  a.phCh = a.phCh || {};
  const key = a.id + ':' + c;
  if (a.phCh[c] === PH_V || phrasesTried.has(key)) return;
  const ch = a.chapters[c];
  const text = a.blocks.slice(ch.b0, ch.b1).filter((b) => b.text).map((b) => b.text).join('\n').slice(0, 9000);
  if (wordCount(text) < 40) { a.phCh[c] = PH_V; return; }
  phrasesTried.add(key);
  updatePhrases();
  let list;
  try { list = cleanPhrases(await geminiJSON(phrasePrompt(text), 0.1), text); } catch (e) {
    a.phErr = friendlyGeminiError(e);
    if (rd.art === a && bk.ch === c) updatePhrases();
    return;
  }
  delete a.phErr;
  a.phrases = (a.phrases || []).filter((p) => p.ch !== c).concat(list.map((p) => ({ ...p, ch: c })));
  a.phCh[c] = PH_V;
  await saveArticle(a);
  if (rd.art === a && bk.ch === c && currentView === 'reader') { const sel = rd.sel; bookRender(); rd.sel = sel; markSelection(); }
}
function bookPhrasesHTML(a) {
  const c = bk.ch;
  if (a.phCh?.[c] !== PH_V) return phrasesTried.has(a.id + ':' + c)
    ? (a.phErr ? `<div class="sub">Couldn’t look for phrases: ${esc(a.phErr.replace(/^Couldn’t get the meaning: /, ''))}</div>` : `<div class="sub">${icon('phrase', 14)} Looking for phrases in this chapter…</div>`) : '';
  const list = (a.phrases || []).map((p, i) => [p, i]).filter(([p]) => p.ch === c);
  if (!list.length) return wordCount(a.blocks.slice(a.chapters[c].b0, a.chapters[c].b1).map((b) => b.text || '').join(' ')) < 40 ? '' : `<div class="sub">No notable phrases found in this chapter.</div>`;
  return `<h3>Phrases in this chapter (${list.length})</h3><ul class="ph-list">${list.map(([p, i]) => phraseItemHTML(p, i)).join('')}</ul>`;
}

/* ----- olaylar ----- */
function bindBook() {
  $('#bookFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; importBook(f); });
  const body = $('#readerBody');
  body.addEventListener('click', (e) => { if (e.target.closest('#bkNext')) { e.stopPropagation(); bookChapter(bk.ch + 1, 'start'); } }, true);
  // kaydırarak sayfa çevirme
  body.addEventListener('touchstart', (e) => {
    if (rd.art?.kind !== 'book' || e.touches.length > 1) return;
    const t = e.touches[0];
    bk.swipe = { x: t.clientX, y: t.clientY, t: Date.now(), on: false, base: bk.page * bk.W };
  }, { passive: true });
  body.addEventListener('touchmove', (e) => {
    const s = bk.swipe;
    if (!s || document.body.classList.contains('dragging')) { bk.swipe = null; return; }
    const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      s.on = true;
      closeSheet();
    }
    e.preventDefault();
    const edge = (dx > 0 && bk.page === 0) || (dx < 0 && bk.page === bk.n - 1);
    $('#bkPages').scrollLeft = s.base - (edge ? dx / 3 : dx);
  }, { passive: false });
  const end = (e) => {
    const s = bk.swipe;
    bk.swipe = null;
    if (!s || !s.on) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? s.x) - s.x;
    const fast = Math.abs(dx) > 30 && Date.now() - s.t < 260;
    if (dx < 0 && (fast || -dx > bk.W * 0.18)) bookNext();
    else if (dx > 0 && (fast || dx > bk.W * 0.18)) bookPrev();
    else bookGo(bk.page);
  };
  body.addEventListener('touchend', end);
  body.addEventListener('touchcancel', end);
  document.addEventListener('keydown', (e) => {
    if (currentView !== 'reader' || rd.art?.kind !== 'book' || e.target.closest?.('input, textarea')) return;
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); closeSheet(); bookNext(); }
    if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); closeSheet(); bookPrev(); }
  });
  let rt = null;
  window.addEventListener('resize', () => {
    if (currentView !== 'reader' || rd.art?.kind !== 'book') return;
    clearTimeout(rt);
    rt = setTimeout(() => { const p = rd.art.pos; bookLayout(p?.ch === bk.ch && p.b != null ? { b: p.b, i: p.i } : 'start'); }, 150);
  });
  new ResizeObserver(() => { if (rd.art?.kind === 'book') bookLift(); }).observe($('#sheet'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') bookSavePos(); });
  // içindekiler
  $('#rToc').addEventListener('click', () => {
    const t = $('#bkToc');
    if (!t.hidden) return closePanels();
    openPanel(t);
    { t.innerHTML = bookTocHTML(); t.querySelector('button.on')?.scrollIntoView({ block: 'center' }); }
  });
  $('#bkToc').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ch]');
    if (e.target.closest('[data-panel-close]')) return closePanels();
    if (!b) return;
    closePanels();
    bookChapter(+b.dataset.ch, 'start');
  });
}
