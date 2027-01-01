/* Lens Reader — paylaşılan web sayfalarını sade okuyucuda aç, kelimeye dokun, öğren. */
'use strict';

/* ---------- Oxford 3000/5000 (resmi CEFR listeleri, offline) ----------
   Kaynak: oxfordlearnersdictionaries.com — The Oxford 3000 / 5000 by CEFR level (PDF), © Oxford University Press.
   oxford.json (tools/oxford_parse.py üretir): { h: {başlık: seviye}, f: {çekimli biçim: başlık} }  1=A1 … 5=C1
   Bir kelime listede sayılır ancak ya kendisi başlıksa ya da bir başlığın kelime türüne uygun dilbilgisel çekimiyse
   (structures → structure, stopped → stop, bigger → big, children → child). Türetmeler (-ly, -ness, "yapan" -er)
   köke indirilmez: stably ≠ stab, killer ≠ kill — Oxford Text Checker da böyle çalışır. */
const LEVELS = ['', 'A1', 'A2', 'B1', 'B2', 'C1'];
let OX = null, OXF = {}, OX5 = new Set(), OXE = {};
async function loadOxford() {
  if (OX) return OX;
  try {
    const j = await (await fetch('oxford.json?v=7')).json();
    if (j && j.h) { OX = j.h; OXF = j.f || {}; OX5 = new Set(j.x || []); OXE = j.e || {}; } else OX = j || {}; // eski biçime karşı koruma
  } catch { OX = {}; }
  return OX;
}
// Oxford listesindeki satırlar, PDF'teki gibi: [{list:'3'|'5', level:1–5, pos:'adj., n.'}] — tür yazısı listeden aynen alınır
function oxEntries(word) {
  return String(OXE[word] || '').split(';').filter(Boolean).map((x) => { const [list, lv, pos] = x.split('|'); return { list, level: +lv, pos }; });
}
// rozet(ler): "Oxford 5000 · B2 · adj., n."; seviyesi farklı satırlar ayrı gösterilir (close: A1 v. · A2 adj. · B1 adv. · B2 n.)
function oxTagsHTML(word) {
  const E = oxEntries(word);
  if (!E.length) { const five = OX5.has(word); return `<span class="oxb L${OX[word] || 0}"><b>Oxford ${five ? '5000' : '3000'}</b><i>${LEVELS[OX[word]] || ''}</i></span>`; }
  const out = [];
  let prev = null;
  for (const e of E) {
    if (e.list !== prev) out.push(`<span class="oxb L${e.level}"><b>Oxford ${e.list}000</b><i>${LEVELS[e.level]}</i></span><span class="pos">${esc(e.pos)}</span>`);
    else out.push(`<span class="oxl L${e.level}">${LEVELS[e.level]}</span><span class="pos">${esc(e.pos)}</span>`);
    prev = e.list;
  }
  return out.join('');
}
// kartın Oxford satırları; listede yoksa null (tahmin yok)
function oxOfCard(c) {
  const t = String(c.term || '').trim();
  const ox = oxLookup(t);
  if (!ox) return null;
  const E = oxEntries(ox.word);
  return { word: ox.word, base: ox.word !== normWord(t), rows: E.length ? E : [{ list: OX5.has(ox.word) ? '5' : '3', level: OX[ox.word], pos: '' }] };
}
// düz yazı: "Oxford 5000 · C1 · adj."; seviyesi farklı satırlar sırayla (close: A1 v. · A2 adj. …).
// tile: tek satırlıkta seviye yazılmaz, soldaki renkli kutuda durur
function oxCardText(ox, tile = false) {
  if (!ox) return '';
  const many = ox.rows.length > 1;
  let prev = null;
  const parts = [];
  for (const e of ox.rows) {
    if (e.list !== prev) parts.push(`Oxford ${e.list}000`);
    prev = e.list;
    if (many) parts.push(`${LEVELS[e.level]} ${e.pos}`.trim());
    else parts.push(...[tile ? '' : LEVELS[e.level], e.pos].filter(Boolean));
  }
  return parts.map((x) => esc(x).replace(/ /g, '\u00a0')).join(' · ') + (ox.base ? ` · “${esc(ox.word)}”` : '');
}
// alt panelde: Oxford 3000 mü, 5000 mi (5000 = 3000'e eklenen B2–C1 kelimeler), hangi seviye, hangi başlıkla
function oxBadgeHTML(term, ox) {
  if (!ox) return ''; // listede yoksa hiçbir şey gösterme
  const base = ox.word !== normWord(term) ? `<span class="sub">as “${esc(ox.word)}”</span>` : '';
  return `<div class="sh-ox">${oxTagsHTML(ox.word)}${base}</div>`;
}
function normWord(w) {
  w = w.toLowerCase().replace(/[’]/g, "'").replace(/'s$/, '').replace(/'$/, '');
  // kısaltmalar: don't → do, we'll → we, can't → can, won't → will
  if (/n't$/.test(w)) return { "won't": 'will', "can't": 'can', "shan't": 'shall', "ain't": 'be' }[w] || w.slice(0, -3);
  return w.replace(/'(ll|re|ve|d|m)$/, '');
}
function oxLookup(w) {
  if (!OX) return null;
  w = normWord(w);
  const k = OX[w] ? w : OXF[w];
  return k && OX[k] ? { word: k, level: OX[k] } : null;
}
// "kartlarında var" eşleşmesi için anahtarlar: kelimenin kendisi, Oxford başlığı;
// listede olmayan kelimelerde yalnız çekim ekleri (s/ed/ing) gevşekçe soyulur — türetme ekleri asla.
function lemmaCandidates(w) {
  w = normWord(w);
  const c = [w];
  const o = oxLookup(w);
  if (o) { if (o.word !== w) c.unshift(o.word); return c; }
  const add = (x) => x.length > 2 && !c.includes(x) && c.push(x);
  if (w.endsWith('ies')) add(w.slice(0, -3) + 'y');
  if (/(s|x|z|ch|sh)es$/.test(w)) add(w.slice(0, -2));
  if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1));
  if (w.endsWith('ied')) add(w.slice(0, -3) + 'y');
  if (w.endsWith('ed')) { add(w.slice(0, -2)); add(w.slice(0, -1)); if (/(.)\1ed$/.test(w)) add(w.slice(0, -3)); }
  if (w.endsWith('ing')) { add(w.slice(0, -3)); add(w.slice(0, -3) + 'e'); if (/(.)\1ing$/.test(w)) add(w.slice(0, -4)); }
  return c;
}
function knownSet() {
  const set = new Set();
  for (const c of cards) {
    const t = c.term.trim().toLowerCase();
    if (!/\s/.test(t)) set.add(normWord(t)); // yalnız kartın kendi biçimi: "had"/"been" kartı "was", "is" kelimelerini bilinen yapmaz
  }
  return set;
}

/* ---------- makaleyi getir ---------- */
const READ_SVCS = [
  ['jina', async (url) => {
    const r = await fetchWithTimeout('https://r.jina.ai/' + url, { headers: { Accept: 'application/json' } }, 25000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const d = j.data || j;
    const blocks = markdownToBlocks(d.content || '');
    return { title: d.title, blocks, published: d.publishedTime || '', site: hostOf(d.url || url) };
  }],
  ['jina-html', async (url) => {
    const html = await jinaHTML(url, 25000);
    return htmlToArticle(html, url);
  }]
];
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);
}
const normTxt = (s) => String(s || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
// Jina'dan sayfanın HTML'i (Markdown yetersiz kalırsa Readability ile ayrıştırmak için)
async function jinaHTML(url, ms = 20000) {
  const r = await fetchWithTimeout('https://r.jina.ai/' + url, { headers: { Accept: 'application/json', 'X-Return-Format': 'html' } }, ms);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  if (/json/.test(r.headers.get('content-type') || '')) {
    const j = await r.json();
    const d = j.data || j;
    const h = d.html || d.content || '';
    if (!/<\w+[\s>]/.test(h)) throw new Error('no HTML');
    return h;
  }
  return r.text();
}
async function fetchWithTimeout(url, opts, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); } finally { clearTimeout(t); }
}
function cleanTitle(t, site) {
  t = String(t || '').trim();
  const parts = t.split(/\s+[|–—]\s+/);
  if (parts.length > 1) {
    // en uzun parça genelde asıl başlıktır
    t = parts.reduce((a, b) => (b.length > a.length ? b : a));
  }
  return t;
}
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }

function htmlToArticle(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.createElement('base');
  base.href = url;
  doc.head.prepend(base);
  return extractArticle(doc, url); // page-extract.js (Lens Seçim de aynısını kullanır)
}
function absUrl(u, base) { return peAbsUrl(u, base); }
function markdownToBlocks(md) {
  const out = [];
  const clean = (s) => s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<https?:[^>]+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ').trim();
  let para = [];
  const flush = () => { const t = clean(para.join(' ')); if (t) out.push({ t: 'p', text: t }); para = []; };
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const img = line.match(/^!\[[^\]]*\]\(([^)\s]+)/);
    if (img) { flush(); out.push({ t: 'img', src: img[1] }); continue; }
    if (/^#{1,6}\s/.test(line)) { flush(); const t = clean(line.replace(/^#+\s*/, '')); if (t) out.push({ t: 'h', text: t }); continue; }
    if (/^([-*+]|\d+\.)\s+/.test(line)) { flush(); const t = clean(line.replace(/^([-*+]|\d+\.)\s+/, '')); if (t) out.push({ t: 'li', text: t }); continue; }
    if (/^>/.test(line)) { flush(); const t = clean(line.replace(/^>+\s*/, '')); if (t) out.push({ t: 'q', text: t }); continue; }
    if (/^(-{3,}|={3,}|\*{3,}|\|)/.test(line)) { flush(); continue; }
    if (/^\[[^\]]*\]\([^)]*\)$/.test(line)) { flush(); continue; } // tek başına link = menü kırıntısı
    // kısa, noktalamasız satırları ("Share", "Menu") ayrı blok yap ki ayıklansın
    if (clean(line).split(' ').length <= 3 && !/[.!?:"”]$/.test(clean(line))) { flush(); para.push(line); flush(); continue; }
    para.push(line);
  }
  flush();
  return out;
}
// menü, paylaş butonları gibi kırıntıları ayıkla
function tidyBlocks(blocks, title) {
  const seen = new Set();
  const norm = (s) => s.toLowerCase().replace(/\W+/g, ' ').trim();
  const res = [];
  for (const b of blocks) {
    if (b.t === 'img') { if (!seen.has(b.src)) { seen.add(b.src); res.push(b); } continue; }
    const n = norm(b.text);
    if (!n || seen.has(n)) continue;
    if (title && n === norm(title)) continue;
    if (b.t !== 'h' && b.text.split(' ').length < 4 && !/[.!?:]$/.test(b.text)) continue; // "Share", "Menu" vb.
    seen.add(n);
    res.push(b);
  }
  return res;
}

let articles = [];
async function loadArticles() {
  try { articles = (await DB.all('articles')) || []; } catch { articles = []; }
  for (const a of articles) oldArticleTexts(a);
  for (const a of articles) if (a.tweet) { // eski tweet'lerde kalmış "&amp;"
    a.title = unAmp(a.title); a.tweet.text = unAmp(a.tweet.text);
    for (const b of a.blocks || []) if (typeof b.t === 'string' && typeof b.text === 'string') b.text = unAmp(b.text);
  }
}
// geçici yazı desteği (ephemeral: true); tweet'ler artık Kütüphanem'e kaydedilir
const tempArticles = new Map();
async function saveArticle(a) {
  if (a.ephemeral) { tempArticles.set(a.id, a); return; }
  await DB.put(a, 'articles');
  const i = articles.findIndex((x) => x.id === a.id);
  if (i >= 0) articles[i] = a; else articles.push(a);
}
function normUrl(u) { try { const x = new URL(u); x.hash = ''; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid'].forEach((k) => x.searchParams.delete(k)); return x.href; } catch { return u; } }

// Reddit gönderisini (ham JSON: [gönderi, yorumlar]) kütüphaneye kaydedip açar
async function saveRedditArticle(j, path, url, note = '', fresh = false, seq = importSeq) {
  const a = redditToArticle(j, path);
  if (note) a.blocks.push({ t: 'cap', text: note });
  const key = 'reddit:' + ((path.match(/\/comments\/([a-z0-9]+)/i) || [])[1] || path);
  await loadArticles();
  const same = articles.find((x) => x.key === key);
  if (same && !fresh) return openArticle(same.id); // aynı gönderi başka bir bağlantıyla eklenmiş
  const blocks = a.blocks.filter((b) => b.t === 'img' || (b.text && b.text.trim()));
  const words = blocks.filter((b) => b.text).reduce((n, b) => n + b.text.split(/\s+/).length, 0);
  const art = {
    id: same ? same.id : uid(), url: normUrl(url || a.url), key, title: a.title, site: a.site, byline: a.byline, published: a.published, image: a.image,
    blocks, words, minutes: Math.max(1, Math.round(words / 200)), createdAt: same ? same.createdAt : now(), progress: 0, scrollY: 0, trans: {}, via: 'reddit'
  };
  await saveArticle(art);
  return openIfWanted(art.id, seq);
}
// kullanıcı bu sırada başka ekrana geçtiyse yazı yalnız kütüphanede görünür
function openIfWanted(id, seq) {
  if (seq === importSeq) return openArticle(id);
  if (currentView === 'read') renderLibrary();
}
// Lens Seçim uygulamasının telefondan çekip gönderdiği Reddit verisi (?reddit=…)
async function importRedditData(raw, url, seq = importSeq) {
  try {
    const d = JSON.parse(raw);
    if (!Array.isArray(d.j) || !d.j[0]?.data?.children?.[0]) throw new Error('empty data');
    // JSON dışındaki yollarda kaynağı ve (teşhis için) nedenini sonda küçük bir notla göster
    logSvc('reddit-telefon', true);
    const note = d.via && d.via !== 'json'
      ? 'Source: ' + (d.via === 'page' ? 'Reddit page' : 'Reddit RSS (no scores)') + (d.diag ? ' · ' + d.diag.replace(/ · $/, '') : '') : '';
    return await saveRedditArticle(d.j, d.path || '', url || ('https://www.reddit.com' + (d.path || '')), note, true, seq); // Lens Seçim'den gelen taze veri eskisinin yerine geçer
  } catch (e) {
    toast('Couldn’t read the Reddit data');
    if (url) return importArticle(url);
  }
}

const svcLabel = (n) => (n === 'telefon' ? 'phone' : n); // ekranda görünen adı; kayıt anahtarı aynı kalır
const justSaved = new Map(); // adres → az önce kaydedilen yazı
let importSeq = 0; // yeni bir yazı istenince eskisinin geç gelen sonucu ekranı değiştirmesin
async function importArticle(url, titleHint = '', opts = {}) {
  url = normUrl(url);
  await loadArticles();
  const existing = articles.find((a) => a.url === url);
  if (existing && !looksBlocked(existing.title, existing.blocks)) return openArticle(existing.id);
  if (existing) { await DB.del(existing.id, 'articles'); articles = articles.filter((x) => x !== existing); } // eski engel sayfası kaydını at
  const seq = ++importSeq;
  show('reader');
  $('#view-reader').classList.remove('book');
  $('#rToc').hidden = true;
  rd.art = null; // yükleme ekranındayken eski yazının kaldığın yeri bozulmasın
  const host = $('#readerBody');
  $('#readerSite').textContent = hostOf(url);
  host.innerHTML = `<div class="r-loading"><div class="spinner"></div><p>Simplifying the page…</p><p class="sub r-url">${esc(titleHint || url)}</p></div>`;
  const errs = window.launchErr ? [window.launchErr] : [];
  if (window.launchErr) logSvc(/^Lens Seçim/.test(window.launchErr) ? 'reddit-telefon' : 'telefon', false, hostOf(url) + ': ' + window.launchErr.replace(/^(telefon|Lens Seçim): /, ''));
  window.launchErr = '';
  // Reddit Jina'yı engelliyor: gönderinin JSON'unu telefondan doğrudan iste
  // (Android uygulaması önce kendi bağlantısıyla alır; Reddit tarayıcıdaki sayfaya izin vermiyor)
  if (isReddit(url) && window.lensNative) {
    try {
      const raw = await lensNative.fetchReddit(url);
      return await importRedditData(raw, url, seq);
    } catch (e) {
      errs.push('reddit: ' + e.message);
      logSvc('reddit-telefon', false, e.message);
    }
  } else if (isReddit(url)) {
    try {
      const { j, path } = await fetchReddit(url);
      logSvc('reddit', true);
      return await saveRedditArticle(j, path, url, '', false, seq);
    } catch (e) {
      errs.push('reddit: ' + (e.message || 'unreachable'));
      logSvc('reddit', false, e.message || 'unreachable');
    }
  }

  // Lens Seçim'in telefonda açıp çıkardığı yazı varsa önce onu dene (bot korumasına takılmaz)
  let svcs = opts.page ? [['telefon', async () => opts.page], ...READ_SVCS] : READ_SVCS;
  if (window.lensNative && !isReddit(url)) { // uygulama sayfayı kendi içinde açabilir: paylaşımda ilk, diğerlerinde son çare
    const phone = ['telefon', (u) => lensNative.fetchPage(u)];
    svcs = opts.phoneFirst && !/^(x|twitter|t)\.(com|co)$/.test(hostOf(url)) ? [phone, ...READ_SVCS] : [...READ_SVCS, phone];
  }
  for (const [name, fn] of svcs) {
    try {
      const a = await fn(url);
      const blocks = tidyBlocks(a.blocks || [], cleanTitle(a.title || titleHint));
      const words = blocks.filter((b) => b.text).reduce((n, b) => n + b.text.split(/\s+/).length, 0);
      if (looksBlocked(a.title, blocks)) { errs.push(svcLabel(name) + ': got a block page (bot check)'); logSvc(name, false, hostOf(url) + ': block page'); continue; }
      if (words < 40) { errs.push(svcLabel(name) + ': text too short (probably a bot check)'); logSvc(name, false, hostOf(url) + ': text too short'); continue; }
      logSvc(name, true);
      const art = {
        id: uid(), url, title: cleanTitle(a.title || titleHint, a.site) || hostOf(url), site: a.site || hostOf(url), byline: a.byline || '',
        published: a.published || '', image: a.image || blocks.find((x) => x.t === 'img')?.src || '', blocks, words, minutes: Math.max(1, Math.round(words / 200)),
        createdAt: now(), progress: 0, scrollY: 0, trans: {}, via: name
      };
      await loadArticles();
      // aynı bağlantı peş peşe iki kez istendiyse tek kayıt (ikisi aynı anda bitse bile)
      const twin = articles.find((x) => x.url === url);
      if (!twin && !justSaved.has(url)) {
        justSaved.set(url, { id: art.id, done: saveArticle(art) });
        setTimeout(() => justSaved.delete(url), 5000);
      }
      const mine = justSaved.get(url);
      if (!twin) await mine.done;
      return openIfWanted(twin ? twin.id : mine.id, seq);
    } catch (e) {
      const m = e.name === 'AbortError' ? 'timed out' : e.message || 'unreachable';
      errs.push(svcLabel(name) + ': ' + m);
      logSvc(name, false, hostOf(url) + ': ' + m);
    }
  }
  store.set('failedImport', { url, title: titleHint, at: now() });
  if (seq !== importSeq) return;
  if (isReddit(url) && !window.lensNative) {
    host.innerHTML = `<div class="r-loading">${failHTML({
      title: 'Couldn’t open this Reddit post here',
      text: 'Reddit doesn’t let web apps like Lens read posts. <b>Lens Seçim</b> gets the post through your phone and opens it here.',
      primary: { label: 'Open with Lens Seçim', ico: 'phone', href: resolveIntentUrl(url), primary: true },
      secondary: [{ label: 'Try again', ico: 'refresh', id: 'rRetry' }],
      note: `Tip: in Reddit, use <b>Share → ${IS_DEV ? 'Lens Test' : 'Lens'}</b> to open the post directly and skip this screen.`,
      details: errs.join(' · ')
    })}</div>`;
    $('#rRetry').onclick = () => importArticle(url, titleHint);
    return;
  }
  const blocked = errs.some((e) => /text too short|block page|HTTP 40[13]|HTTP 451/.test(e));
  host.innerHTML = `<div class="r-loading">${failHTML({
    title: 'Couldn’t get this page',
    text: blocked
      ? 'The site blocks automated access (bot protection).' + (opts.page || window.lensNative ? '' : ' <b>Open with phone</b> loads the page over your own connection, which works on most sites.')
      : (window.lensNative ? 'Couldn’t reach the page. Check your connection and try again.' : 'Couldn’t reach the reading services. Try again, or open the page with your phone.'),
    primary: opts.page || window.lensNative ? null : { label: 'Open with phone', ico: 'phone', href: fetchIntentUrl(url), primary: true },
    secondary: [{ label: 'Open page', ico: 'external', href: url }, { label: 'Try again', ico: 'refresh', id: 'rRetry' }],
    note: 'If that fails too: open the page in Chrome → press and hold the text → <b>Select all</b> → <b>Share → Lens</b>.',
    details: errs.join(' · ')
  })}</div>`;
  $('#rRetry').onclick = () => importArticle(url, titleHint);
}

/* ---------- tweet'i okuyucuda aç (Kütüphanem'e kaydedilir) ---------- */
async function openTweet(url, id) {
  await loadOxford();
  const seq = ++importSeq;
  show('reader');
  $('#view-reader').classList.remove('book');
  $('#rToc').hidden = true;
  rd.art = null;
  $('#readerSite').textContent = 'x.com';
  const host = $('#readerBody');
  host.innerHTML = `<div class="r-loading"><div class="spinner"></div><p>Getting the tweet…</p></div>`;
  const { tweet, errs } = await getTweetText(url, id);
  if (seq !== importSeq) return;
  if (!tweet) {
    host.innerHTML = `<div class="r-loading">${failHTML({
      title: 'Couldn’t get the tweet',
      text: 'You can open the tweet on X, copy its text and paste it into Add.',
      secondary: [{ label: 'Try again', ico: 'refresh', id: 'rRetry' }, { label: 'Open in Add', ico: 'plus', id: 'rToAdd' }],
      details: errs.join(' · ')
    })}</div>`;
    $('#rRetry').onclick = () => openTweet(url, id);
    $('#rToAdd').onclick = () => { addState.source = url; $('#sourceLine').hidden = false; $('#sourceLine').textContent = 'Source: ' + url; show('add'); loadTweetText(url, id); };
    return;
  }
  const paras = tweet.text.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const art = {
    id: 'tweet:' + id, url: tweet.url || url, tweet,
    title: (tweet.name || '@' + (tweet.handle || 'x')) + ': ' + tweet.text.replace(/\s+/g, ' ').slice(0, 80),
    site: 'x.com' + (tweet.handle ? ' · @' + tweet.handle : ''), byline: '', published: '', image: '',
    blocks: paras.map((text) => ({ t: 'p', text })), words: wordCount(tweet.text), minutes: 1,
    createdAt: now(), progress: 0, scrollY: 0, trans: {}
  };
  const prev = tempArticles.get(art.id);
  if (prev) Object.assign(art, { trans: prev.trans, showTr: prev.showTr, looked: prev.looked });
  await saveArticle(art);
  return openArticle(art.id);
}

/* ---------- paylaşılan uzun metinden yazı (bot korumalı siteler için: Tümünü seç → Paylaş) ---------- */
const wordCount = (s) => (String(s || '').match(/[A-Za-z]{2,}/g) || []).length;
function textToBlocks(text) {
  const out = [];
  for (let line of String(text).split(/\n+/)) {
    line = line.replace(/[ \t]+/g, ' ').trim();
    if (!line) continue;
    if (/^[•·\-*–]\s+/.test(line)) { out.push({ t: 'li', text: line.replace(/^[•·\-*–]\s+/, '') }); continue; }
    const n = line.split(' ').length;
    const heading = n >= 3 && n <= 14 && !/[.!?:;,"”)]$/.test(line) && /^[A-Z0-9“"‘']/.test(line);
    out.push({ t: heading ? 'h' : 'p', text: line });
  }
  return out;
}
const isLongPara = (s) => s.split(' ').length >= 18 && /[.!?"”]$/.test(s);
function slugWords(url) {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).sort((a, b) => b.length - a.length)[0] || '';
    return new Set(decodeURIComponent(seg).toLowerCase().replace(/\.[a-z]+$/, '').split(/[-_]+/).filter((w) => w.length > 2 && !/^\d{4,}$/.test(w)));
  } catch { return new Set(); }
}
function pickTitle(lines, url) {
  const firstLong = lines.findIndex((l) => isLongPara(l));
  const pool = (firstLong > 0 ? lines.slice(0, firstLong) : lines.slice(0, 12))
    .filter((l) => { const n = l.split(' ').length; return n >= 5 && n <= 25 && !/[.]$/.test(l); });
  if (!pool.length) return '';
  const slug = slugWords(url);
  if (slug.size) {
    const score = (l) => l.toLowerCase().split(/[^a-z0-9]+/).filter((w) => slug.has(w)).length;
    const best = pool.reduce((a, b) => (score(b) > score(a) ? b : a));
    if (score(best) >= 3) return best;
  }
  const clean = pool.filter((l) => !/[A-Z]{3,}\/|rights|illustration|photo|image|getty|reuters\/|©|cookie|subscribe|sign in|newsletter/i.test(l));
  return (clean.length ? clean : pool).reduce((a, b) => (b.split(' ').length > a.split(' ').length ? b : a));
}
async function importTextArticle(text, title = '', url = '') {
  await loadArticles();
  // bu metin az önce içeri alınamayan bir sayfadan geliyorsa onun linkini kullan
  const failed = store.get('failedImport', null);
  if (!url && failed && now() - failed.at < 20 * 60000) { url = failed.url; title = title || failed.title || ''; }
  url = url ? normUrl(url) : '';
  const lines0 = String(text).split(/\n+/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const textKey = 'text:' + normTxt(lines0.find((l) => isLongPara(l)) || text).slice(0, 160);
  const key = url || textKey;
  const existing = articles.find((a) => (url && a.url === url) || a.textKey === textKey);
  if (existing) return openArticle(existing.id);

  const lines = String(text).split(/\n+/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const pickedTitle = cleanTitle(title) || pickTitle(lines, url);
  // gövde ilk gerçek paragraftan başlar (öncesi menü, tarih, fotoğraf açıklaması)
  const firstLong = lines.findIndex((l) => isLongPara(l));
  const bodyLines = firstLong > 0 ? lines.slice(firstLong) : lines.filter((l) => l !== pickedTitle);
  let blocks = textToBlocks(bodyLines.join('\n'));
  const t = pickedTitle || 'Shared article';
  blocks = tidyBlocks(blocks, t);
  const words = blocks.filter((b) => b.text).reduce((n, b) => n + b.text.split(/\s+/).length, 0);
  const art = {
    id: uid(), url, key, textKey, title: t, site: url ? hostOf(url) : 'Shared text', byline: '', published: '', image: '',
    blocks, words, minutes: Math.max(1, Math.round(words / 200)), createdAt: now(), progress: 0, scrollY: 0, trans: {}, via: 'paylaşım', layout: null
  };
  if (failed && url === normUrl(failed.url)) store.set('failedImport', null);
  await saveArticle(art);
  return openArticle(art.id);
}

/* ---------- kütüphane ---------- */
/* Üst kutunun zemini. Kitap: kapağının koyu tonu (düz renk, yanında kapağın kendisi). Yazı: fotoğrafı; yoksa ya da yüklenmezse
   sitenin koyu tonu. */
function heroHue(a) {
  let h = 0;
  for (const c of a.tweet?.name || a.site || a.title || '') h = (h * 31 + c.codePointAt(0)) % 997;
  return [18, 155, 190, 225, 250, 280, 320, 350][h % 8]; // çamurlu sarı-yeşil yok
}
// kapağın ortalama rengi, beyaz yazı okunacak kadar koyultulmuş; bir kez hesaplanıp kitapla saklanır
async function bookTint(a) {
  if (a.tint || !a.image) return;
  try {
    const img = new Image();
    img.src = a.image;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 16, height: 24 });
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, 16, 24);
    const d = x.getImageData(0, 0, 16, 24).data, s = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k];
    const m = Math.max(...s, 1);
    a.tint = `rgb(${s.map((v) => Math.round(v / m * 64)).join(' ')})`;
    saveArticle(a);
  } catch { /* kapak açılamadı: sitenin tonu kalır */ }
}
async function renderLibrary() {
  await loadArticles();
  // eski sürümlerde yazı sanılıp kaydedilmiş engel sayfalarını temizle
  const blocked = (x) => x.kind !== 'book' && looksBlocked(x.title, x.blocks);
  for (const a of articles.filter(blocked)) await DB.del(a.id, 'articles');
  articles = articles.filter((x) => !blocked(x));
  const list = articles.slice().sort((a, b) => (b.lastOpened || b.createdAt) - (a.lastOpened || a.createdAt));
  await ensureDifficulty(list);
  await loadOxford();
  const bookBy = (a) => esc(a.author || 'Book');
  const done = (a) => a.progress > 0.97, reading = (a) => a.progress > 0.02 && !done(a);
  const tw = (a) => a.tweet;
  const title = (a) => esc(tw(a)?.text ? tw(a).text.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 220) || a.title : a.title);
  const from = (a) => a.kind === 'book' ? bookBy(a) : esc(tw(a) ? tw(a).name || '@' + tw(a).handle : a.site);
  const bar = (a) => `<div class="lib-bar"><span style="width:${Math.round((a.progress || 0) * 100)}%"></span></div>`;
  const hits = (a) => { const n = cardHitCount(a); return n ? `<span class="hits">${plural(n, 'card')}</span>` : ''; };
  const cls = (a) => (sel.ids.has(a.id) ? ' sel' : '') + (done(a) ? ' done' : '');
  // seviye kutusu okudukça alttan dolar; İngilizce olmayan yazıda seviye yerine dil
  const lvBox = (a) => {
    const d = a.diff, p = done(a) ? 100 : reading(a) ? Math.round(a.progress * 100) : 0;
    return `<div class="lib-lv ${d?.lang ? '' : diffClass(a).toUpperCase()}" style="--p:${p}%">${d ? esc(d.lang || d.level) : icon('article', 22)}</div>`;
  };
  const itemHTML = (a) => `
    <li class="lib-item${cls(a)}" data-open="${a.id}">
      ${lvBox(a)}<div class="lib-txt">
        <div class="lib-title" role="button" tabindex="0">${title(a)}</div>
        <div class="sub"><span>${from(a)}</span><span>${done(a) ? 'finished' : reading(a) ? `${Math.round(a.progress * 100)}%` : `${a.minutes} min`}</span>${a.diff?.lang ? '<span>Not in English</span>' : hits(a)}</div>
      </div>
    </li>`;
  // kapaklı kutu: en son okunan yarım yazı; yoksa sıradaki okunmamış yazı
  const hero = list.find(reading) || list.find((a) => !done(a));
  const left = hero && (!reading(hero) ? `${hero.minutes} min` : hero.kind === 'book' ? `${Math.round(hero.progress * 100)}%` : `${Math.max(1, Math.round(hero.minutes * (1 - hero.progress)))} min left`);
  const book = hero?.kind === 'book' && hero.image, photo = hero && !book && (hero.image || hero.tweet?.photos?.[0]);
  if (book) await bookTint(hero);
  $('#readTop').innerHTML = (hero ? `<div class="hero${book ? ' bk' : photo ? ' ph' : ''}${cls(hero)}" data-open="${hero.id}" style="--h:${heroHue(hero)}${book ? `;--n:${Math.max(6, ...hero.title.split(/\s+/).map((w) => w.length))}` : ''}${book && hero.tint ? `;--tint:${hero.tint}` : ''}">
      ${photo ? `<img class="lib-bg" src="${esc(photo)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.classList.remove('ph');this.remove()">` : ''}${book ? `<img class="lib-cover" src="${esc(hero.image)}" alt="">` : ''}
      <div class="lib-txt"><div class="lib-title">${title(hero)}</div>
      <div class="sub"><span>${from(hero)}</span>${reading(hero) ? '' : `<span>${left}</span>`}</div>${reading(hero) ? `<div class="lib-prog">${bar(hero)}<span>${left}</span></div>` : ''}
      <button class="hero-go">${reading(hero) ? 'Continue' : 'Read'}</button></div></div>` : '');
  // tek liste: önce okunacaklar, sonra bitenler
  const rest = list.filter((a) => a !== hero && !done(a)).concat(list.filter(done));
  $('#libList').innerHTML = !list.length ? emptyHTML({ ico: 'article', title: 'Your library is empty', text: 'Send a page from Chrome with ⋮ → Share → <b>Lens</b>, use the + button below to paste a link or open an EPUB book, or pick an article in Discover.',
      action: actionHTML({ label: 'Browse Discover', ico: 'read', id: 'emptyDisc' }) })
    : rest.map(itemHTML).join('');
}

/* ---------- okuyucu ---------- */
const rd = { art: null, sel: null, extend: false, saveT: null, cache: new Map(), reading: false };
const readPrefs = {
  get size() { return store.get('readSize', 17); },
  get font() { const f = store.get('readFont', 'sans'); return f === 'serif' ? 'serif' : 'sans'; },
  get theme() { return store.get('readTheme', 'auto'); },
  get ox() { return store.get('oxLevel', 3); } // 0 = kapalı, 1 = A1+ … 5 = C1
};

function applyReadPrefs() {
  const v = $('#view-reader');
  v.style.setProperty('--r-size', readPrefs.size + 'px');
  v.dataset.font = readPrefs.font;
  v.dataset.theme = readPrefs.theme;
  v.style.setProperty('--bk-lh', store.get('bookLH', 1.6));
  v.dataset.bfont = store.get('bookFont', 'serif');
  v.dataset.balign = store.get('bookAlign', 'justify');
  syncBarColor();
}

async function openArticle(id, enter = false) { // enter: kütüphaneden açılışta kapak ve başlık yerine oturur
  importSeq++; // süren bir getirme varsa sonucu yalnız Kütüphanem'e kaydedilsin
  await loadOxford();
  if (!articles.length) await loadArticles();
  const a = articles.find((x) => x.id === id) || tempArticles.get(id);
  if (!a) return show('read');
  rd.art = a;
  rd.sel = null;
  a.lastOpened = now();
  saveArticle(a);
  show('reader');
  if (history.state?.reader !== a.id) history.pushState({ reader: a.id }, '');
  applyReadPrefs();
  $('#view-reader').classList.toggle('enter', enter && !(a.scrollY > 200));
  setTimeout(() => $('#view-reader').classList.remove('enter'), 700);
  $('#view-reader').classList.toggle('book', a.kind === 'book');
  $('#view-reader').classList.remove('over');
  $('#rToc').hidden = a.kind !== 'book';
  if (a.kind === 'book') return bookOpen(a);
  $('#readerSite').textContent = a.site;
  renderArticle();
  requestAnimationFrame(() => window.scrollTo(0, a.scrollY || 0));
  recordSightings(a).catch(() => {});
  ensurePhrases(a);
}

// okuyucu metni: her kelime dokunulabilir <span class="w">; Oxford/kart/kalıp işaretleriyle (yazı ve kitap ortak)
function readerTextFn(a) {
  const known = knownSet();
  const min = readPrefs.ox;
  const wordSpan = (raw, b, i, ph) => {
    let cls = 'w' + (ph != null ? ' ph' : '');
    const lw = raw.toLowerCase();
    if (lemmaCandidates(lw).some((k) => known.has(k))) cls += ' kn';
    else if (min) { const o = oxLookup(lw); if (o && o.level >= min) cls += ' ox l' + o.level; }
    return `<span class="${cls}" data-b="${b}" data-i="${i}">${esc(raw)}</span>`;
  };
  return (text, b) => {
    const marks = b >= 0 ? phraseMarks(text, a.phrases) : new Map();
    return tokenize(text).map((t, i) => (t.word ? wordSpan(t.raw, b, i, marks.get(i)) : marks.has(i) && marks.has(i - 1) && marks.has(i + 1) ? `<span class="ph-gap">${esc(t.raw)}</span>` : esc(t.raw))).join('');
  };
}

function renderArticle() {
  const a = rd.art;
  if (a.kind === 'book') return bookRender();
  const date = a.published && !isNaN(Date.parse(a.published)) ? new Date(a.published).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const textHTML = readerTextFn(a);
  const tnorm = (s) => String(s || '').toLowerCase().replace(/\W+/g, ' ').trim();
  const parts = a.blocks.map((bl, b) => {
    if (bl.t === 'h' && b < 3 && tnorm(bl.text) === tnorm(a.title)) return ''; // başlığın içerikteki kopyası
    if (bl.t === 'img') return `<img class="r-img" src="${esc(bl.src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`;
    const tag = { h: 'h2', li: 'li', q: 'blockquote', cap: 'p', p: 'p' }[bl.t] || 'p';
    const tr = a.trans?.[b] && a.showTr?.[b] ? `<div class="r-tr" data-trof="${b}"><span class="r-tr-l">Turkish</span>${esc(a.trans[b])}</div>` : '';
    return `<${tag} class="rb rb-${bl.t}" data-block="${b}">${textHTML(bl.text, b)}</${tag}>${tr}`;
  });
  if (a.tweet) { // tweet: X'teki görünümüyle, kelimelere dokunulabilir
    const body = a.blocks.map((bl, b) => {
      const tr = a.trans?.[b] && a.showTr?.[b] ? `<div class="r-tr" data-trof="${b}"><span class="r-tr-l">Turkish</span>${esc(a.trans[b])}</div>` : '';
      return `<span class="rb" data-block="${b}">${textHTML(bl.text, b)}</span>${tr}`;
    }).join('\n\n');
    $('#readerBody').innerHTML = `<div class="r-tweet">${tweetHTML(a.tweet, body)}</div>
      <p class="sub r-tw-hint">Tap a word to see its meaning, pronunciation and dictionaries.</p>
      <section class="r-sum r-ph" id="rPh"${phrasesHTML(a) ? '' : ' hidden'}>${phrasesHTML(a)}</section>
      <section class="r-sum" id="rSum">${endSummaryHTML(a)}</section>`;
    if (rd.sel) markSelection();
    return;
  }
  // üstte yazının fotoğrafı: ayrı kapak görseli ya da yazının başındaki resim (o zaman metinde tekrarlanmaz)
  const lead = a.blocks.findIndex((x) => x.t === 'img');
  const cover = lead >= 0 ? (lead <= 1 ? a.blocks[lead].src : '') : a.image;
  if (cover && lead >= 0) parts[lead] = '';
  $('#readerBody').innerHTML = `
    ${cover ? `<div class="r-hero"><img src="${esc(cover)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.remove(); readerBarTone()"></div>` : ''}
    <header class="r-head">
      <div class="r-meta">${esc(a.site)}${date ? ' · ' + esc(date) : ''} · ${a.minutes} min</div>
      <h1 class="r-title">${textHTML(a.title = cleanTitle(a.title), -1)}</h1>
      ${a.byline ? `<div class="r-meta">${esc(a.byline)}</div>` : ''}
    </header>
    <div class="r-text">${parts.join('')}</div>
    <section class="r-sum r-ph" id="rPh"${phrasesHTML(a) ? '' : ' hidden'}>${phrasesHTML(a)}</section>
    <section class="r-sum" id="rSum">${endSummaryHTML(a)}</section>
    <footer class="r-end">${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">Original page ${icon('external', 14)}</a>` : ''}</footer>`;
  if (rd.sel) markSelection();
  readerBarTone();
}
// üst çubuk fotoğrafın üstündeyken saydam
function readerBarTone() {
  const h = $('#readerBody .r-hero');
  $('#view-reader').classList.toggle('scrolled', scrollY > 24);
  $('#view-reader').classList.toggle('over', !!h && h.getBoundingClientRect().bottom > 90 + safeTop());
}

function blockText(b) { return b === -1 ? rd.art.title : rd.art.blocks[b].text; }

function markSelection() {
  $$('#readerBody .w.sel').forEach((x) => x.classList.remove('sel'));
  if (!rd.sel) return;
  const { b, i0, i1 } = rd.sel;
  $$(`#readerBody .w[data-b="${b}"]`).forEach((x) => { const i = +x.dataset.i; if (i >= i0 && i <= i1) x.classList.add('sel'); });
}

function selectionInfo() {
  const { b, i0, i1 } = rd.sel;
  const toks = tokenize(blockText(b));
  const term = normalizeText(toks.slice(i0, i1 + 1).map((t) => t.raw).join(''));
  const start = toks.slice(0, i0).reduce((n, t) => n + t.raw.length, 0);
  const end = start + term.length;
  const text = blockText(b);
  // terimi içeren cümle
  let s = 0, e = text.length;
  const re = /[.!?…]["”’)]?\s+/g;
  let m;
  while ((m = re.exec(text))) {
    const pos = m.index + m[0].length;
    if (pos <= start) s = pos; else if (m.index >= end) { e = m.index + m[0].trimEnd().length; break; }
  }
  return { term, sentence: text.slice(s, e).trim() };
}

function onReaderTap(e) {
  const w = e.target.closest('.w');
  if (!w) {
    if (e.target.closest('#sheet')) return;
    const open = !$('#sheet').hidden;
    closeSheet();
    if (!open && rd.art?.kind === 'book') bookTap(e);
    return;
  }
  const b = +w.dataset.b, i = +w.dataset.i;
  if (rd.extend && rd.sel && rd.sel.b === b) {
    rd.sel = { b, i0: Math.min(rd.sel.i0, i), i1: Math.max(rd.sel.i1, i) };
    rd.extend = false;
  } else {
    rd.sel = { b, i0: i, i1: i };
    rd.extend = false;
  }
  markSelection();
  openSheet();
}

/* ----- alt panel ----- */
async function openSheet() {
  const { term, sentence } = selectionInfo();
  const single = !/\s/.test(term);
  const ox = single ? oxLookup(term) : null;
  const exact = cards.find((c) => c.term.toLowerCase() === term.toLowerCase());
  const inCards = cardForWord(term); // conducted → "conduct" kartı da sayılır
  const sh = $('#sheet');
  closePanels();
  sh.hidden = false;
  sh.scrollTop = 0;
  onBack('sheet', closeSheet);
  document.body.classList.add('sheet-open');
  sh.innerHTML = `
    <div class="sh-grip"></div>
    <div class="sh-top">
      <div class="sh-term">${esc(term)}</div>
      <button class="speak" data-speak="${esc(term)}" aria-label="Read aloud">${icon('speak', 18)}</button>
      <button class="sh-x icon-btn" id="shClose" aria-label="Close">${icon('close', 20)}</button>
    </div>
    ${single ? oxBadgeHTML(term, ox) : ''}
    ${inCards ? seenPlacesHTML(inCards) : ''}
    ${(() => { const ph = phraseAtSelection(); return ph ? `<button class="ph-chip" id="shPh">${icon('phrase', 16)}<span>Part of a phrase: <b>${esc(ph.p.base)}</b>${ph.p.meaning_tr ? ' — ' + esc(ph.p.meaning_tr) : ''}</span></button>` : ''; })()}
    <div class="sub sh-ipa"></div>
    <div id="shBody" class="sh-body"><div class="sub">${settings.apiKey ? 'Getting the meaning…' : 'Add a Gemini key in Settings to see meanings.'}</div></div>
    <div class="sh-actions">
      <button class="primary act${inCards ? ' have' : ''}" id="shAdd">${inCards ? icon('check', 18) + '<span>In your cards</span>' : icon('plus', 18) + '<span>Add to cards</span>'}</button>
      <button class="ghost act${rd.extend ? ' on' : ''}" id="shExt">${icon('phrase', 18)}<span>Select phrase</span></button>
      <button class="ghost act" id="shDictBtn">${icon('dict', 18)}<span>Dictionary</span></button>
      <button class="ghost act" id="shTr">${icon('translate', 18)}<span>Translate paragraph</span></button>
      <button class="ghost act" id="shRead">${icon('play', 18)}<span>Listen to paragraph</span></button>
    </div>
    <div id="shDict" class="sh-dict" hidden></div>`;
  if (rd.art?.kind === 'book') requestAnimationFrame(bookLift);
  recordLooked(term, sentence);
  if (!settings.apiKey) return;
  const key = term.toLowerCase() + '|' + sentence;
  try {
    let ai = rd.cache.get(key) || (exact?.ai ?? null);
    if (!ai) ai = await askGemini(term, sentence);
    rd.cache.set(key, ai);
    updateEndSummary(); // yazı sonu listesinde anlamı göster
    if (!rd.sel || selectionInfo().term !== term) return; // bu arada başka kelimeye dokunuldu
    if (ai.ipa && $('.sh-ipa')) $('.sh-ipa').textContent = ai.ipa;
    $('#shBody').innerHTML = `
      <div class="meaning">${esc(ai.meaning_tr)}</div>
      ${ai.pos ? `<div class="sub">${esc(posEn(ai.pos))}${ai.type && ai.type !== 'word' ? ' · ' + esc(typeLabel(ai.type)) : ''}</div>` : ''}
      ${ai.explanation_tr ? `<p>${esc(ai.explanation_tr)}</p>` : ''}
      ${ai.context_tr ? `<p class="sh-ctx"><span class="sub">Sentence:</span> ${esc(ai.context_tr)}</p>` : ''}`;
  } catch (e) {
    const gt = 'https://translate.google.com/?sl=en&tl=tr&op=translate&text=' + encodeURIComponent(sentence);
    // kota doluysa en azından temel anlamı göster (ücretsiz çeviri + sözlük)
    let basic = null;
    if (e.kind === 'quota' || e.kind === 'other') { try { basic = await basicAI(term, sentence); } catch {} }
    if (!rd.sel || selectionInfo().term !== term) return;
    if (basic) {
      if (basic.ipa && $('.sh-ipa')) $('.sh-ipa').textContent = basic.ipa;
      $('#shBody').innerHTML = `
        <div class="meaning">${esc(basic.meaning_tr)}</div>
        ${basic.pos ? `<div class="sub">${esc(basic.pos)}</div>` : ''}
        ${basic.explanation_tr.startsWith('Definition') ? `<p>${esc(basic.explanation_tr.replace(/ \(Basic card.*$/, ''))}</p>` : ''}
        <div class="sub">Basic translation. ${esc(friendlyGeminiError(e))}</div>`;
      return;
    }
    $('#shBody').innerHTML = `<div class="sub">${esc(friendlyGeminiError(e))}</div>
      <a class="sub" href="${gt}" target="_blank" rel="noopener">Open in Google Translate ${icon('external', 14)}</a>`;
  }
}
// "Aa" ve İçindekiler: kelime paneli gibi alttan açılır, metin üstte görünür kalır
function openPanel(el) {
  closeSheet();
  closePanels();
  el.hidden = false;
  onBack('panel', closePanels);
}
function closePanels() {
  for (const id of ['#rPrefs', '#bkToc']) $(id).hidden = true;
  offBack('panel');
}
const panelHead = (t, extra = '') => `<div class="r-panel-h"><b>${t}</b>${extra}<button class="icon-btn" data-panel-close aria-label="Close">${icon('close', 20)}</button></div>`;
function closeSheet() {
  const sh = $('#sheet');
  if (!sh || sh.hidden) return;
  sh.hidden = true;
  offBack('sheet');
  document.body.classList.remove('sheet-open');
  rd.sel = null;
  rd.extend = false;
  markSelection();
}

async function addSelectionToCards() {
  const { term, sentence } = selectionInfo();
  const a = rd.art;
  const dup = cardForWord(term);
  if (dup) {
    dup.srs.due = Math.min(dup.srs.due, now());
    dup.seen = (dup.seen || 1) + 1;
    await saveCard(dup);
    toast('Already in your cards. Moved up for review');
  } else {
    const ai = rd.cache.get(term.toLowerCase() + '|' + sentence) || null;
    await saveCard({
      id: uid(), term, context: sentence, source: a.url, tweet: a.tweet || null,
      article: a.tweet ? null : { id: a.id, title: a.title, site: a.site },
      createdAt: now(), status: ai ? 'ready' : 'pending', ai, error: null, seen: 1, srs: SRS.fresh()
    });
    toast('Added to cards');
    if (!ai) enrichPending();
  }
  refreshBadges();
  const y = window.scrollY;
  const sel = rd.sel;
  renderArticle();
  rd.sel = sel;
  markSelection();
  window.scrollTo(0, y);
  const btn = $('#shAdd');
  if (btn) { btn.innerHTML = icon('check', 18) + '<span>In your cards</span>'; btn.classList.add('have'); motion(btn.firstElementChild, { scale: .3, opacity: 0 }, { duration: 320 }); }
}

async function translateBlock(b) {
  const a = rd.art;
  if (b < 0) return toast('To translate, tap a word inside a paragraph');
  a.showTr = a.showTr || {};
  if (a.trans?.[b]) {
    a.showTr[b] = !a.showTr[b];
  } else {
    if (!settings.apiKey) return toast('Add a Gemini key in Settings to translate');
    toast('Translating…', 4000);
    try {
      a.trans = a.trans || {};
      a.trans[b] = await geminiTranslate(a.blocks[b].text);
      a.showTr[b] = true;
    } catch (e) {
      return toast(friendlyGeminiError(e), 5000);
    }
  }
  await saveArticle(a);
  const y = window.scrollY;
  const sel = rd.sel;
  renderArticle();
  rd.sel = sel;
  markSelection();
  window.scrollTo(0, y);
}
async function geminiTranslate(text) {
  const j = await geminiJSON(`Translate this English paragraph into natural, fluent Turkish. Keep names as they are. Return ONLY JSON {"tr": "..."}.\n\n${text}`, 0.2);
  return j.tr;
}

/* ----- sesli okuma ----- */
function readBlocksFrom(b) {
  stopReadAloud();
  if (!rd.art) return;
  if (!('speechSynthesis' in window)) return toast('This browser can’t read aloud');
  rd.reading = true;
  $('#rListen').innerHTML = icon('stop', 22);
  const step = (i) => {
    const blocks = rd.art.blocks;
    while (i < blocks.length && !blocks[i].text) i++;
    if (!rd.reading || i >= blocks.length) return stopReadAloud();
    $$('#readerBody .rb.reading').forEach((x) => x.classList.remove('reading'));
    const book = rd.art.kind === 'book';
    if (book) bookFollowBlock(i);
    const el = $(`#readerBody .rb[data-block="${i}"]`);
    if (el) { el.classList.add('reading'); if (!book) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    const u = new SpeechSynthesisUtterance(blocks[i].text);
    u.lang = 'en-US';
    u.rate = 0.95;
    const v = speechSynthesis.getVoices().find((x) => /^en[-_]US/i.test(x.lang));
    if (v) u.voice = v;
    u.onend = () => rd.reading && step(i + 1);
    speechSynthesis.speak(u);
  };
  step(Math.max(0, b));
}
function stopReadAloud() {
  rd.reading = false;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  $$('#readerBody .rb.reading').forEach((x) => x.classList.remove('reading'));
  const btn = $('#rListen');
  if (btn) btn.innerHTML = icon('listen', 22);
}
function firstVisibleBlock() {
  if (rd.art?.kind === 'book') return bookAnchor()?.b ?? rd.art.chapters[bk.ch].b0;
  const els = $$('#readerBody .rb');
  const el = els.find((x) => x.getBoundingClientRect().bottom > 70);
  return el ? +el.dataset.block : 0;
}

/* ----- yazı ayarları ----- */
function renderPrefs() {
  const p = $('#rPrefs');
  const sizes = [15, 16, 17, 18, 20, 22];
  const looks = [['sans', 'Original'], ['serif', 'Book']];
  p.innerHTML = panelHead('Text settings') + (rd.art?.kind === 'book' ? bookPrefsHTML(sizes) : `
    <div class="pref"><span>Style</span><div class="seg">${looks.map(([k, l]) => `<button data-font="${k}" class="${readPrefs.font === k ? 'on' : ''}"${k === 'serif' ? ' style="font-family:Georgia,serif"' : ''}>${l}</button>`).join('')}</div></div>
    <div class="pref"><span>Size</span><div class="seg">${sizes.map((s) => `<button data-size="${s}" class="${readPrefs.size === s ? 'on' : ''}" style="font-size:${Math.round(s * 0.75)}px">A</button>`).join('')}</div></div>
    <div class="pref"><span>Theme</span><div class="seg">
      ${[['auto', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']].map(([k, l]) => `<button data-theme="${k}" class="${readPrefs.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="pref"><span>Oxford highlight</span><div class="seg">
      ${[[0, 'Off'], [1, 'All'], [2, 'A2+'], [3, 'B1+'], [4, 'B2+'], [5, 'C1']].map(([k, l]) => `<button data-ox="${k}" class="${readPrefs.ox === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="legend"><span class="w ox l3">underlined</span> in the Oxford list, at your chosen level or above · <span class="w kn">orange</span> in your cards</div>`);
}

function bindReader() {
  // panel açıkken metne dokunmak yalnız paneli kapatır
  $('#readerBody').addEventListener('click', (e) => {
    if ($('#rPrefs').hidden && $('#bkToc').hidden) return;
    e.stopImmediatePropagation();
    closePanels();
  }, true);
  $('#readerBody').addEventListener('click', (e) => {
    if (e.target.closest('#sumAdd')) return addLookedToCards();
    const pa = e.target.closest('[data-ph-add]');
    if (pa) return addPhraseToCards(+pa.dataset.phAdd);
    if (e.target.closest('#rSum') || e.target.closest('#rPh')) return; // onay kutuları paneli kapatmasın
    onReaderTap(e);
  });
  bindDragSelect();
  $('#sheet').addEventListener('click', (e) => {
    const sp = e.target.closest('[data-speak]');
    if (sp) return speak(sp.dataset.speak);
    if (e.target.closest('#shClose')) return closeSheet();
    if (e.target.closest('#shSeen')) {
      const box = $('#shSeenList');
      box.hidden = !box.hidden;
      e.target.closest('#shSeen').classList.toggle('open', !box.hidden);
      if (!box.hidden) box.scrollIntoView({ block: 'nearest' });
      return;
    }
    const oa = e.target.closest('[data-open-art]');
    if (oa) { e.preventDefault(); closeSheet(); return openArticle(oa.dataset.openArt); }
    if (e.target.closest('#shPh')) {
      const ph = phraseAtSelection();
      if (ph) { rd.sel = { b: ph.b, i0: ph.i0, i1: ph.i1 }; markSelection(); openSheet(); }
      return;
    }
    if (e.target.closest('#shDictBtn')) {
      const box = $('#shDict');
      box.hidden = !box.hidden;
      if (!box.hidden) {
        box.innerHTML = dictPanelHTML(selectionInfo().term);
        box.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    const dl = e.target.closest('[data-dict]');
    if (dl) { store.set('dictLast', dl.dataset.dict); return; } // bağlantı normal açılır
    if (e.target.closest('#shAdd')) return addSelectionToCards();
    if (e.target.closest('#shExt')) {
      rd.extend = !rd.extend;
      e.target.closest('#shExt').classList.toggle('on', rd.extend);
      if (rd.extend) toast('Tap the last word of the phrase');
      return;
    }
    if (e.target.closest('#shTr')) return rd.sel && translateBlock(rd.sel.b);
    if (e.target.closest('#shRead')) return rd.sel && (rd.sel.b < 0 ? speak(rd.art.title) : readBlocksFrom(rd.sel.b));
  });
  $('#rBack').addEventListener('click', () => (history.state?.reader ? history.back() : show('read')));
  $('#rListen').addEventListener('click', () => (rd.reading ? stopReadAloud() : readBlocksFrom(firstVisibleBlock())));
  $('#rAa').addEventListener('click', () => {
    const p = $('#rPrefs');
    if (!p.hidden) return closePanels();
    renderPrefs();
    openPanel(p);
  });
  $('#rPrefs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.panelClose !== undefined) return closePanels();
    if (b.dataset.size) store.set('readSize', +b.dataset.size);
    if (b.dataset.font) store.set('readFont', b.dataset.font);
    if (b.dataset.theme) store.set('readTheme', b.dataset.theme);
    if (b.dataset.ox) store.set('oxLevel', +b.dataset.ox);
    if (b.dataset.bfont) store.set('bookFont', b.dataset.bfont);
    if (b.dataset.blh) store.set('bookLH', +b.dataset.blh);
    if (b.dataset.balign) store.set('bookAlign', b.dataset.balign);
    applyReadPrefs();
    renderPrefs();
    if (b.dataset.ox || rd.art?.kind === 'book') renderArticle();
  });
  window.addEventListener('scroll', () => {
    if (currentView !== 'reader' || !rd.art || rd.art.kind === 'book') return;
    readerBarTone();
    const h = document.documentElement.scrollHeight - innerHeight;
    const pr = h > 0 ? Math.min(1, scrollY / h) : 1;
    $('#rProgress').style.width = Math.round(pr * 100) + '%';
    // yer hemen not edilir, depoya kısa gecikmeyle yazılır: kaydırıp hemen çıkınca kaldığın yer kaybolmasın
    const a = rd.art;
    a.scrollY = scrollY;
    a.progress = Math.max(a.progress || 0, pr);
    clearTimeout(rd.saveT);
    rd.saveT = setTimeout(() => saveArticle(a), 700);
  }, { passive: true });

  // Android geri tuşu: açık kart → liste; karttan açılan yazı → aynı kart; okuyucu → kütüphane
  window.addEventListener('popstate', (e) => {
    if (openCard) return hideCard();
    if (currentView !== 'reader') return;
    const c = e.state?.card && cards.find((x) => x.id === e.state.card);
    if (c) { show('list'); showCard(c.id); } else show('read');
  });

  // kütüphane
  const onLib = (e) => {
    const it = e.target.closest('[data-open]');
    if (it) openArticle(it.dataset.open, true);
  };
  $('#libList').addEventListener('click', onLib);
  $('#readTop').addEventListener('click', onLib);
  const delArticles = async (ids) => {
    const gone = articles.filter((a) => ids.includes(a.id));
    for (const id of ids) await DB.del(id, 'articles');
    return async () => { for (const a of gone) await DB.put(a, 'articles'); if (currentView === 'read') renderLibrary(); else await loadArticles(); };
  };
  for (const box of ['#libList', '#readTop']) bindHold($(box), '[data-open]', (el) => el.dataset.open, { noun: 'item', del: delArticles, render: renderLibrary });
  // "Link ekle": link kutusu yalnız istenince açılır
  $('#libAddBtn').addEventListener('click', () => {
    const box = $('.lib-add');
    box.classList.toggle('open');
    if (box.classList.contains('open')) $('#libUrl').focus();
  });
  $('#libGo').addEventListener('click', () => {
    const v = $('#libUrl').value.trim();
    const m = v.match(/https?:\/\/\S+/);
    if (!m) return toast('Paste a valid link');
    $('#libUrl').value = '';
    $('.lib-add').classList.remove('open');
    importArticle(m[0]);
  });
}

/* seçili kelime panelin altında kalmasın: panel büyüdükçe metin gerektiği kadar yukarı kayar (kitapta bunu book.js yapar) */
new ResizeObserver(() => {
  const sh = document.querySelector('#sheet'), w = document.querySelector('#readerBody .w.sel');
  if (sh.hidden || !w || rd.art?.kind === 'book') return;
  const over = w.getBoundingClientRect().bottom + 18 - (innerHeight - sh.offsetHeight - 8);
  if (over > 0) scrollBy({ top: over, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}).observe(document.querySelector('#sheet'));
