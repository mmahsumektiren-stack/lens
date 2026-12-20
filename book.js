/* Lens — e-kitap (EPUB) okuma.
   Kitap telefondan seçilir (dosya hiçbir yere gönderilmez), bölümlerine ayrılır. Her bölüm Kütüphanem'deki yazılarla aynı
   yapıda saklanır (articles; bookId + ch alanlarıyla), böylece okuyucunun kelime paneli, karta ekleme, kalıplar,
   "baktığın kelimeler" özeti ve "başka yerlerde gördün" bölümlerde de aynen çalışır. Kitabın kendisi (başlık, yazar,
   kapak, bölüm listesi) IndexedDB'de ayrı 'books' deposunda durur. Bölümler kütüphane listesinde ayrı ayrı görünmez.
   Sınırlar: DRM'li (Kindle, Google Play'den alınan korumalı) kitaplar açılamaz; resimler (kapak hariç) gösterilmez. */
'use strict';

/* ---------- ZIP okuma (EPUB bir ZIP dosyasıdır; Chrome'un DecompressionStream'i ile, kütüphanesiz) ---------- */
async function unzipEntries(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Bu dosya EPUB değil (ZIP okunamadı)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = new Map();
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    files.set(name, { method, csize, off });
    p += 46 + nlen + xlen + clen;
  }
  const read = async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
    const raw = new Uint8Array(buf, start, f.csize);
    if (f.method === 0) return raw;
    if (f.method !== 8) throw new Error('Desteklenmeyen sıkıştırma');
    const out = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(out).arrayBuffer());
  };
  return { files, read, text: async (name) => { const b = await read(name); return b ? dec.decode(b) : null; } };
}

/* ---------- EPUB → kitap ---------- */
const epubPath = (base, href) => {
  const parts = (base.replace(/[^/]*$/, '') + decodeURIComponent(href.split('#')[0])).split('/');
  const out = [];
  for (const s of parts) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
  return out.join('/');
};
function parseXML(s, type = 'application/xml') {
  const d = new DOMParser().parseFromString(s, type);
  return d.querySelector('parsererror') ? null : d;
}
const byLocal = (root, name) => [...root.getElementsByTagName('*')].filter((e) => e.localName === name);

// XHTML gövdesini Lens bloklarına çevirir. İçinde başka blok öğe olmayan her blok öğe bir paragraftır
// (bazı kitaplar paragraf için <p> değil <div> kullanır).
const BOOK_BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'figcaption', 'td', 'dd', 'dt', 'section', 'article', 'aside']);
function bookBlocks(body) {
  const out = [];
  const walk = (el) => {
    for (const c of el.children) {
      const tag = c.localName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'nav' && /toc|landmarks|page-list/.test(c.getAttribute('epub:type') || '')) continue;
      if (!BOOK_BLOCK.has(tag)) { if (c.children.length && ![...c.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim())) walk(c); else pushText(c, 'p'); continue; }
      if ([...c.children].some((x) => BOOK_BLOCK.has(x.localName.toLowerCase()))) { walk(c); continue; }
      const t = /^h[1-6]$/.test(tag) ? 'h' : tag === 'li' ? 'li' : tag === 'blockquote' ? 'q' : tag === 'figcaption' ? 'cap' : 'p';
      pushText(c, t);
    }
  };
  const pushText = (el, t) => {
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const last = out[out.length - 1];
    // satır içi öğeler (span, a…) blok dışında kalmışsa önceki paragrafa ekle
    if (!BOOK_BLOCK.has(el.localName.toLowerCase()) && last && last.inl) { last.text += ' ' + text; return; }
    out.push(BOOK_BLOCK.has(el.localName.toLowerCase()) ? { t, text } : { t, text, inl: true });
  };
  walk(body);
  return out.map(({ t, text }) => ({ t, text }));
}

const blocksWords = (blocks) => blocks.reduce((n, b) => n + (b.text ? b.text.split(/\s+/).length : 0), 0);
// çok uzun bölümleri telefonda rahat açılsın diye parçalara böl (paragraf sınırında)
const PART_WORDS = 6000;
function splitLong(blocks) {
  const total = blocksWords(blocks);
  if (total <= PART_WORDS * 1.3) return [blocks];
  const n = Math.ceil(total / PART_WORDS), size = total / n;
  const parts = [[]];
  let w = 0;
  for (const b of blocks) {
    if (w >= size * parts.length && parts.length < n && b.t !== 'h') parts.push([]);
    parts[parts.length - 1].push(b);
    w += b.text ? b.text.split(/\s+/).length : 0;
  }
  return parts.filter((p) => p.length);
}

async function thumbFrom(bytes, type) {
  try {
    const bmp = await createImageBitmap(new Blob([bytes], { type: type || 'image/jpeg' }));
    const h = 240, w = Math.round(bmp.width * h / bmp.height);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
    return cv.toDataURL('image/jpeg', 0.8);
  } catch { return ''; }
}

async function parseEpub(buf) {
  const z = await unzipEntries(buf);
  const cont = parseXML(await z.text('META-INF/container.xml') || '');
  const opfPath = cont && byLocal(cont, 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('EPUB içeriği bulunamadı');
  if (z.files.has('META-INF/encryption.xml') && /EncryptedData/.test(await z.text('META-INF/encryption.xml') || '') &&
      !/fonts?\//i.test(await z.text('META-INF/encryption.xml'))) throw new Error('Bu kitap DRM korumalı, açılamıyor');
  const opf = parseXML(await z.text(opfPath) || '');
  if (!opf) throw new Error('EPUB içeriği okunamadı');
  const meta = (n) => byLocal(opf, n)[0]?.textContent.trim() || '';
  const items = new Map();
  for (const it of byLocal(opf, 'item')) items.set(it.getAttribute('id'), { href: epubPath(opfPath, it.getAttribute('href') || ''), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });

  // içindekiler: dosya → bölüm adı (EPUB3 nav, yoksa EPUB2 ncx)
  const tocTitle = new Map();
  const navItem = [...items.values()].find((x) => /\bnav\b/.test(x.props));
  const spineEl = byLocal(opf, 'spine')[0];
  const ncxItem = items.get(spineEl?.getAttribute('toc')) || [...items.values()].find((x) => /ncx/.test(x.type));
  try {
    if (navItem) {
      const nav = parseXML(await z.text(navItem.href), 'application/xhtml+xml') || new DOMParser().parseFromString(await z.text(navItem.href), 'text/html');
      const toc = byLocal(nav, 'nav').find((n) => /toc/.test(n.getAttribute('epub:type') || '')) || byLocal(nav, 'nav')[0];
      for (const a of toc ? byLocal(toc, 'a') : []) {
        const f = epubPath(navItem.href, a.getAttribute('href') || '');
        if (f && !tocTitle.has(f)) tocTitle.set(f, a.textContent.replace(/\s+/g, ' ').trim());
      }
    } else if (ncxItem) {
      const ncx = parseXML(await z.text(ncxItem.href));
      for (const np of ncx ? byLocal(ncx, 'navPoint') : []) {
        const src = byLocal(np, 'content')[0]?.getAttribute('src') || '';
        const f = epubPath(ncxItem.href, src);
        const label = byLocal(np, 'text')[0]?.textContent.replace(/\s+/g, ' ').trim();
        if (f && label && !tocTitle.has(f)) tocTitle.set(f, label);
      }
    }
  } catch {}

  const chapters = [];
  for (const ref of spineEl ? byLocal(spineEl, 'itemref') : []) {
    const it = items.get(ref.getAttribute('idref'));
    if (!it || it === navItem || !/x?html/.test(it.type)) continue;
    const src = await z.text(it.href);
    if (!src) continue;
    const doc = parseXML(src, 'application/xhtml+xml') || new DOMParser().parseFromString(src, 'text/html');
    const body = byLocal(doc, 'body')[0];
    if (!body) continue;
    const blocks = bookBlocks(body);
    if (!blocks.length || wordCount(blocks.map((b) => b.text).join(' ')) < 3) continue;
    const h = blocks.find((b) => b.t === 'h');
    const title = tocTitle.get(it.href) || (h && h.text.split(' ').length <= 14 ? h.text : '');
    const parts = splitLong(blocks);
    parts.forEach((pb, i) => chapters.push({ title: title ? (parts.length > 1 ? `${title} (${i + 1}/${parts.length})` : title) : '', blocks: pb }));
  }
  if (!chapters.length) throw new Error('Kitapta okunacak metin bulunamadı');
  // içindekilerde adı olmayan bölüm (ön söz, telif sayfası…): ilk birkaç kelimesi
  chapters.forEach((c, i) => {
    if (c.title) return;
    const w = (c.blocks.find((b) => b.text) || {}).text.split(' ');
    c.title = w.length > 7 ? w.slice(0, 6).join(' ') + '…' : w.join(' ') || `Bölüm ${i + 1}`;
  });

  let cover = '';
  const coverId = byLocal(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const coverItem = [...items.values()].find((x) => /cover-image/.test(x.props)) || items.get(coverId);
  if (coverItem && /^image\//.test(coverItem.type)) { const b = await z.read(coverItem.href); if (b) cover = await thumbFrom(b, coverItem.type); }

  return { title: meta('title') || 'Adsız kitap', author: byLocal(opf, 'creator').map((e) => e.textContent.trim()).filter(Boolean).join(', '), lang: meta('language'), cover, chapters };
}

/* ---------- kitaplar: kaydetme, listeleme, açma ---------- */
let books = [];
async function loadBooks() { try { books = (await DB.all('books')) || []; } catch { books = []; } }
const bookOf = (a) => (a && a.bookId ? books.find((b) => b.id === a.bookId) : null);

async function importEpubFile(file) {
  if (!file) return;
  if (!/\.epub$/i.test(file.name) && file.type !== 'application/epub+zip') return toast('Yalnız EPUB dosyası açılabiliyor');
  toast('Kitap açılıyor…', 6000);
  let book;
  try { book = await parseEpub(await file.arrayBuffer()); } catch (e) { return toast(e.message || 'Kitap açılamadı', 4000); }
  await loadBooks(); await loadArticles();
  const words = book.chapters.reduce((n, c) => n + blocksWords(c.blocks), 0);
  const key = (book.title + '|' + book.author + '|' + words).toLowerCase();
  const had = books.find((b) => b.key === key);
  if (had) { toast('Bu kitap zaten kütüphanende'); return openBook(had.id); }
  const id = uid();
  const t = now();
  const rec = { id, key, title: book.title, author: book.author, cover: book.cover, words, createdAt: t, lastOpened: t, lastCh: 0, chapters: [] };
  for (let i = 0; i < book.chapters.length; i++) {
    const c = book.chapters[i];
    const w = blocksWords(c.blocks);
    const art = {
      id: uid(), bookId: id, ch: i, url: '', key: 'book:' + id + ':' + i, title: c.title, site: book.title, byline: '', published: '', image: '',
      blocks: c.blocks, words: w, minutes: Math.max(1, Math.round(w / 200)), createdAt: t, progress: 0, scrollY: 0, trans: {}, via: 'kitap', layout: null
    };
    await saveArticle(art);
    rec.chapters.push({ id: art.id, title: c.title, words: w });
  }
  await DB.put(rec, 'books');
  books.push(rec);
  // ilk gerçek bölümden başla (kapak/telif sayfası gibi kısa bölümleri atla)
  const first = rec.chapters.findIndex((c) => c.words >= 300);
  rec.lastCh = first > 0 ? first : 0;
  await DB.put(rec, 'books');
  toast(`${rec.chapters.length} bölüm eklendi`);
  openBook(id);
}

function bookProgress(b) {
  let done = 0;
  for (const c of b.chapters) { const a = articles.find((x) => x.id === c.id); done += c.words * Math.min(1, (a && a.progress) || 0); }
  return b.words ? done / b.words : 0;
}

async function openBook(id) {
  if (!books.length) await loadBooks();
  const b = books.find((x) => x.id === id);
  if (!b) return;
  const ch = b.chapters[b.lastCh] || b.chapters[0];
  openArticle(ch.id);
}

// okuyucu bölüme geçtiğinde: kaldığın yeri kitaba yaz
function noteBookChapter(a) {
  const b = bookOf(a);
  if (!b) return;
  b.lastCh = a.ch; b.lastOpened = now();
  DB.put(b, 'books');
}

function goChapter(delta) {
  const b = bookOf(rd.art);
  const c = b && b.chapters[rd.art.ch + delta];
  if (!c) return;
  closeSheet();
  if (rd.reading) stopReadAloud();
  rd.art.progress = delta > 0 ? 1 : rd.art.progress; // sonraki bölüme geçmek: bu bölüm bitti
  saveArticle(rd.art);
  history.replaceState({ reader: c.id }, '');
  openArticle(c.id);
}

async function deleteBook(id) {
  const b = books.find((x) => x.id === id);
  if (!b || !confirm(`"${b.title}" kitabı silinsin mi?`)) return;
  for (const c of b.chapters) await DB.del(c.id, 'articles');
  await DB.del(b.id, 'books');
  books = books.filter((x) => x.id !== id);
  renderLibrary();
}

function bookItemHTML(b) {
  const pr = bookProgress(b);
  const ch = b.chapters[b.lastCh];
  return `
    <li class="lib-item lib-book" data-book="${b.id}">
      ${b.cover ? `<img class="lib-cover" src="${b.cover}" alt="">` : `<span class="lib-cover lib-cover-x">${icon('read', 26)}</span>`}
      <div class="lib-txt">
        <div class="lib-title">${esc(b.title)}</div>
        <div class="sub">${b.author ? esc(b.author) + ' · ' : ''}${b.chapters.length} bölüm · ${Math.max(1, Math.round(b.words / 200 / 60))} sa</div>
        ${pr > 0.002 && ch ? `<div class="sub lib-ch">Kaldığın yer: ${esc(ch.title)}</div>` : ''}
        <div class="lib-bar"><span style="width:${Math.round(pr * 100)}%"></span></div>
      </div>
      <button class="lib-del icon-btn" data-del-book="${b.id}" aria-label="Sil">${icon('close', 18)}</button>
    </li>`;
}

// okuyucu: bölüm başlığı üstü ve bölüm sonu gezinme
function bookHeadHTML(a) {
  const b = bookOf(a);
  if (!b) return '';
  return `<div class="r-meta r-book">${esc(b.title)} · Bölüm ${a.ch + 1}/${b.chapters.length} · ${a.minutes} dk</div>`;
}
function bookNavHTML(a) {
  const b = bookOf(a);
  if (!b) return '';
  const prev = b.chapters[a.ch - 1], next = b.chapters[a.ch + 1];
  return `<nav class="r-chnav">
    ${next ? `<button class="primary block-btn" data-ch="1">Sonraki bölüm<span class="sub">${esc(next.title)}</span></button>` : `<div class="sub">Kitabın sonu.</div>`}
    <div class="r-chnav-row">
      ${prev ? `<button class="ghost" data-ch="-1">${icon('back', 16)}Önceki bölüm</button>` : ''}
      <button class="ghost" data-toc>${icon('article', 16)}İçindekiler</button>
    </div>
  </nav>`;
}
function renderToc() {
  const b = bookOf(rd.art);
  const p = $('#rToc');
  if (!b) { p.hidden = true; return; }
  p.innerHTML = `<div class="toc-h">${esc(b.title)}</div><ol class="toc">${b.chapters.map((c, i) => {
    const a = articles.find((x) => x.id === c.id);
    const done = a && a.progress > 0.97;
    return `<li class="${i === rd.art.ch ? 'on' : ''}${done ? ' done' : ''}" data-goto="${c.id}"><span>${esc(c.title)}</span>${done ? icon('check', 14) : ''}</li>`;
  }).join('')}</ol>`;
  const on = p.querySelector('li.on');
  if (on) on.scrollIntoView({ block: 'center' });
}
function toggleToc(force) {
  const p = $('#rToc');
  p.hidden = force != null ? !force : !p.hidden;
  if (!p.hidden) { $('#rPrefs').hidden = true; renderToc(); }
}

function bindBooks() {
  $('#libBookBtn').addEventListener('click', () => $('#bookFile').click());
  $('#bookFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; importEpubFile(f); });
  $('#rTocBtn').addEventListener('click', () => toggleToc());
  $('#rToc').addEventListener('click', (e) => {
    const li = e.target.closest('[data-goto]');
    if (!li) return;
    toggleToc(false);
    if (li.dataset.goto === rd.art.id) return;
    history.replaceState({ reader: li.dataset.goto }, '');
    openArticle(li.dataset.goto);
  });
  $('#readerBody').addEventListener('click', (e) => {
    const c = e.target.closest('[data-ch]');
    if (c) { e.stopPropagation(); return goChapter(+c.dataset.ch); }
    if (e.target.closest('[data-toc]')) { e.stopPropagation(); window.scrollTo(0, 0); return toggleToc(true); }
  }, true);
}
