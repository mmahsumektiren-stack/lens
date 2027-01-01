/* Lens — okuyucu eklentileri: sözlükler, sürükleyerek kalıp seçme, yazı sonu özeti, zorluk etiketi. */
'use strict';

/* ---------- sözlükler ---------- */
const DICTS = [
  { id: 'cambridge', name: 'Cambridge', url: (q) => `https://dictionary.cambridge.org/search/direct/?datasetsearch=english&q=${q}` },
  { id: 'oxford', name: 'Oxford Learner’s', url: (q) => `https://www.oxfordlearnersdictionaries.com/search/english/direct/?q=${q}` },
  { id: 'youglish', name: 'YouGlish (pronunciation)', url: (q) => `https://youglish.com/pronounce/${q}/english` },
  { id: 'tureng', name: 'Tureng', url: (q) => `https://tureng.com/tr/turkce-ingilizce/${q}` },
  { id: 'cambridge-tr', name: 'Cambridge En→Tr', url: (q) => `https://dictionary.cambridge.org/search/direct/?datasetsearch=english-turkish&q=${q}` },
  { id: 'longman', name: 'Longman', url: (q) => `https://www.ldoceonline.com/search/english/direct/?q=${q}` },
  { id: 'mw', name: 'Merriam-Webster', url: (q) => `https://www.merriam-webster.com/dictionary/${q}` },
  { id: 'collins', name: 'Collins', url: (q) => `https://www.collinsdictionary.com/search/?dictCode=english&q=${q}` }
];
// sözlüğe gönderilecek hali: tek kelimede kök (squeezing → squeeze), kalıpta olduğu gibi
function dictQuery(term) {
  const t = term.trim().replace(/[“”"‘’.,!?;:()]+$|^[“”"‘’(]+/g, '');
  if (/\s/.test(t)) return t.toLowerCase();
  const ox = oxLookup(t);
  return (ox ? ox.word : t).toLowerCase();
}
function dictPanelHTML(term) {
  const q = dictQuery(term);
  const enc = encodeURIComponent(q);
  const used = store.get('dictLast', ''); // sıra sabit; son kullanılan sadece vurgulanır
  return `<div class="sub dict-q">For “${esc(q)}”:</div>
    <div class="dict-grid">${DICTS.map((d) => `<a class="dict${d.id === used ? ' last' : ''}" data-dict="${d.id}" href="${esc(d.url(enc))}" target="_blank" rel="noopener">${esc(d.name)}</a>`).join('')}</div>`;
}

/* ---------- sürükleyerek kalıp seçme ---------- */
function bindDragSelect() {
  const body = $('#readerBody');
  let timer = null, drag = null, sx = 0, sy = 0, suppress = false;
  body.addEventListener('touchstart', (e) => {
    const w = e.target.closest('.w');
    if (!w || e.touches.length > 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      drag = { b: +w.dataset.b, i: +w.dataset.i };
      rd.extend = false;
      rd.sel = { b: drag.b, i0: drag.i, i1: drag.i };
      markSelection();
      document.body.classList.add('dragging');
      if (navigator.vibrate) navigator.vibrate(12);
    }, 320);
  }, { passive: true });
  body.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (!drag) {
      if (timer && Math.hypot(t.clientX - sx, t.clientY - sy) > 10) { clearTimeout(timer); timer = null; }
      return;
    }
    e.preventDefault(); // sürüklerken sayfa kaymasın
    const el = document.elementFromPoint(t.clientX, t.clientY);
    const w = el && el.closest ? el.closest('.w') : null;
    if (w && +w.dataset.b === drag.b) {
      const i = +w.dataset.i;
      rd.sel = { b: drag.b, i0: Math.min(drag.i, i), i1: Math.max(drag.i, i) };
      markSelection();
    }
  }, { passive: false });
  const end = () => {
    clearTimeout(timer); timer = null;
    if (!drag) return;
    drag = null;
    document.body.classList.remove('dragging');
    suppress = true;
    setTimeout(() => (suppress = false), 450);
    openSheet();
  };
  body.addEventListener('touchend', end);
  body.addEventListener('touchcancel', end);
  // uzun basıştan sonra gelen "click" kelimeyi tekrar tek seçime çevirmesin
  body.addEventListener('click', (e) => { if (suppress) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  body.addEventListener('contextmenu', (e) => { if (e.target.closest('.w')) e.preventDefault(); });
}

/* ---------- okurken bakılan kelimeler ---------- */
let lookedSaveT = null;
function recordLooked(term, sentence) {
  const a = rd.art;
  if (!a || !term) return;
  a.looked = a.looked || [];
  const k = term.toLowerCase();
  const ch = a.kind === 'book' ? bk.ch : undefined; // kitapta her bölümün kendi listesi
  if (!a.looked.some((x) => x.term.toLowerCase() === k && x.ch === ch)) {
    a.looked.push(ch == null ? { term, sentence, at: now() } : { term, sentence, at: now(), ch });
    if (a.looked.length > (ch == null ? 150 : 1500)) a.looked.shift();
    clearTimeout(lookedSaveT);
    lookedSaveT = setTimeout(() => saveArticle(a), 600);
    updateEndSummary();
  }
}
const cardFor = (term) => cards.find((c) => c.term.toLowerCase() === term.toLowerCase());
function lookedMeaning(x) {
  const c = cardFor(x.term);
  const ai = (c && c.ai) || rd.cache.get(x.term.toLowerCase() + '|' + x.sentence) || aiCacheGet(x.term.toLowerCase() + '|' + x.sentence);
  return ai ? ai.meaning_tr : '';
}
function endSummaryHTML(a) {
  const book = a.kind === 'book';
  const L = (a.looked || []).map((x, i) => [x, i]).filter(([x]) => !book || x.ch === bk.ch);
  if (!L.length) return `<div class="sub">Words you tap while reading collect here. At the end${book ? ' of the chapter' : ''} you can turn them all into cards at once.</div>`;
  const fresh = L.filter(([x]) => !cardFor(x.term));
  return `<h3>${plural(L.length, 'word')} you looked up in this ${book ? 'chapter' : a.tweet ? 'tweet' : 'article'}</h3>
    <ul class="sum-list">${L.map(([x, i]) => {
      const inCards = !!cardFor(x.term);
      const m = lookedMeaning(x);
      return `<li><label><input type="checkbox" data-sum="${i}" ${inCards ? 'disabled' : 'checked'}>
        <span class="sum-t">${esc(x.term)}</span>${m ? ` <span class="sub">— ${esc(m)}</span>` : ''}${inCards ? ` <span class="sub in-cards">${icon('check', 13)}in your cards</span>` : ''}</label></li>`;
    }).join('')}</ul>
    ${fresh.length ? `<button class="primary" id="sumAdd">Add selected to cards (${fresh.length})</button>` : '<div class="sub">All of them are in your cards.</div>'}`;
}
function updateEndSummary() {
  const box = $('#rSum');
  if (box && rd.art) box.innerHTML = endSummaryHTML(rd.art);
  if (rd.art?.kind === 'book') bookRecount();
}
async function addLookedToCards() {
  const a = rd.art;
  const picks = $$('#rSum input[data-sum]:checked:not(:disabled)').map((el) => a.looked[+el.dataset.sum]).filter(Boolean);
  if (!picks.length) return toast('No words selected');
  let n = 0;
  for (const x of picks) {
    if (cardFor(x.term)) continue;
    const ai = rd.cache.get(x.term.toLowerCase() + '|' + x.sentence) || aiCacheGet(x.term.toLowerCase() + '|' + x.sentence) || null;
    await saveCard({
      id: uid(), term: x.term, context: x.sentence, source: a.url, tweet: a.tweet || null,
      article: a.tweet ? null : { id: a.id, title: a.title, site: a.site },
      createdAt: now(), status: ai ? 'ready' : 'pending', ai, error: null, seen: 1, srs: SRS.fresh()
    });
    n++;
  }
  toast(`${plural(n, 'word')} added to cards`);
  refreshBadges();
  enrichPending();
  const y = window.scrollY;
  renderArticle();
  window.scrollTo(0, y);
}

/* ---------- zorluk etiketi ---------- */
const DIFF_V = 5;
// İngilizce olmayan yazı: kelimelerin çoğu Oxford listesinde yok ve başka bir dilin sık kelimeleri İngilizcedekilerden fazla
const LANG_WORDS = {
  EN: 'the of to and in is you that it for on with are this be was have not at by from we they',
  PT: 'que não você de para uma um com isso mesmo depois ainda faz os as do da em por mais como eu se é',
  ES: 'que de la el los las en un una por con para no es lo se del como más pero su yo',
  FR: 'le la les des de et est un une que pour dans pas je vous nous qui sur ce avec du au',
  DE: 'der die das und ist nicht ein eine zu den mit von für auf im ich sie es dem auch',
  IT: 'che di il la le un una per non è con del della sono gli si come più ma anche',
  TR: 'bir ve bu için ile da de çok ne daha gibi ama o var yok olarak kadar sonra değil mi'
};
function foreignLang(a) {
  const ws = a.blocks.filter((b) => b.text && b.t !== 'cap').slice(0, 40).map((b) => b.text.replace(/https?:\/\/\S+|@\w+/g, '')).join(' ').toLowerCase().match(/\p{L}{1,}/gu) || [];
  if (ws.length < 5) return '';
  const score = Object.entries(LANG_WORDS).map(([k, v]) => { const set = new Set(v.split(' ')); return [k, ws.filter((w) => set.has(w)).length]; }).sort((x, y) => y[1] - x[1]);
  const listed = ws.filter((w) => oxLookup(w)).length / ws.length;
  return listed < .6 && score[0][0] !== 'EN' && score[0][1] >= 2 && score[0][1] > score.find(([k]) => k === 'EN')[1] ? score[0][0] : '';
}
function computeDifficulty(a) {
  const lang = foreignLang(a);
  if (lang) return { v: DIFF_V, level: '', lang, hard: 0 };
  const counts = [0, 0, 0, 0, 0, 0, 0]; // 1..5 = A1..C1, 6 = listede yok
  const hard = new Set();
  const known = knownSet();
  let total = 0;
  for (const bl of a.blocks) {
    if (!bl.text || bl.t === 'cap') continue;
    const toks = bl.text.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
    toks.forEach((raw, idx) => {
      const w = raw.replace(/[’]/g, "'").replace(/'s$/i, '');
      if (w.length < 2) return;
      const lower = w.toLowerCase();
      const o = oxLookup(lower);
      // cümle ortasında büyük harfle başlayan ve listede olmayan: büyük ihtimalle özel isim → sayma
      if (!o && /^[A-Z]/.test(w) && idx > 0) return;
      const lvl = o ? o.level : 6;
      counts[lvl]++;
      total++;
      const lemma = o ? o.word : lower;
      if ((lvl >= 4 || (!o && lower.length >= 5)) && !lemmaCandidates(lower).some((k) => known.has(k))) hard.add(lemma);
    });
  }
  if (!total) return null;
  const cov = (L) => counts.slice(1, L + 1).reduce((s, n) => s + n, 0) / total;
  let level = 'C1+';
  for (const [L, name] of [[2, 'A2'], [3, 'B1'], [4, 'B2'], [5, 'C1']]) if (cov(L) >= 0.92) { level = name; break; }
  if (level === 'C1+' && cov(5) >= 0.88) level = 'C1'; // birkaç alan terimi yüzünden C1+ demeyelim
  return { v: DIFF_V, level, hard: hard.size };
}
async function ensureDifficulty(list) {
  await loadOxford();
  for (const a of list) {
    if (a.diff && a.diff.v === DIFF_V) continue;
    const d = computeDifficulty(a);
    if (d) { a.diff = d; saveArticle(a); }
  }
}
const diffClass = (a) => ({ A2: 'l2', B1: 'l3', B2: 'l4', C1: 'l5', 'C1+': 'l5' }[a.diff?.level] || '');

/* ---------- kartladığın kelimelere yeni yazılarda rastlamak ----------
   Yazı açılınca kartlarındaki kelime/kalıpların geçtiği cümleler bulunur ve karta "başka yerlerde" örneği olarak eklenir.
   Kelimeler çekimleriyle eşleşir (brake kartı → "brakes"), kalıplar olduğu gibi aranır. */
const SIGHT_MAX = 8;
let cardIdxCache = null;
function cardIndex() {
  const key = cards.length + ':' + (cards[0]?.id || '') + ':' + (cards[cards.length - 1]?.id || '');
  if (cardIdxCache && cardIdxCache.key === key) return cardIdxCache;
  const single = new Map(), multi = [];
  for (const c of cards) {
    const t = normalizeText(c.term).toLowerCase();
    if (!t || t.length < 2) continue;
    if (/\s/.test(t)) { if (t.split(/\s+/).length <= 6) multi.push([t, c]); }
    else if (!single.has(t)) single.set(t, c); // yalnız kartın kendi biçimi: "had" kartı "having"i, "have"i almaz
  }
  return (cardIdxCache = { key, single, multi });
}
function splitSentences(text) {
  return String(text || '').split(/(?<=[.!?…]["”’)]?)\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 3);
}
const isOrigin = (c, a) => (c.article && c.article.id === a.id) || (c.source && a.url && normUrl(c.source) === normUrl(a.url));
// yazıda geçen kartlar: Map(kartId → { card, hits: [{ s: cümle, w: geçtiği biçim }] })
function cardHits(a) {
  const idx = cardIndex();
  const out = new Map();
  if (!idx.single.size && !idx.multi.length) return out;
  const add = (c, s, w) => {
    let h = out.get(c.id);
    if (!h) out.set(c.id, (h = { card: c, hits: [] }));
    if (h.hits.length < 3 && !h.hits.some((x) => x.s === s)) h.hits.push({ s, w });
  };
  const texts = (a.blocks || []).filter((b) => b.text && b.t !== 'img').map((b) => b.text);
  for (const s of texts.flatMap(splitSentences)) {
    for (const m of s.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
      // metindeki kelime kartın kendisi ya da kartın (kök) çekimi olmalı: brake → brakes, have → had; had ↛ having
      const lw = normWord(m[0]);
      const c = idx.single.get(lw) || lemmaCandidates(lw).map((k) => idx.single.get(k)).find(Boolean);
      if (c) add(c, s, m[0]);
    }
    const low = s.toLowerCase();
    for (const [t, c] of idx.multi) { const i = low.indexOf(t); if (i >= 0) add(c, s, s.slice(i, i + t.length)); }
  }
  return out;
}
const hitCountCache = new Map();
function cardHitCount(a) {
  const k = a.id + '|' + cardIndex().key;
  if (!hitCountCache.has(k)) hitCountCache.set(k, cardHits(a).size);
  return hitCountCache.get(k);
}
// açılan yazıdaki cümleleri ilgili kartlara "başka yerlerde gördün" olarak ekle (kaynağı bu yazı olan kart hariç)
async function recordSightings(a) {
  if (!a || !cards.length) return;
  for (const { card: c, hits } of cardHits(a).values()) {
    if (isOrigin(c, a)) continue;
    c.sightings = c.sightings || [];
    if (c.sightings.some((x) => x.aid === a.id)) continue;
    const h = hits.find((x) => normalizeText(x.s) !== normalizeText(c.context || '')) || null;
    if (!h) continue;
    c.sightings.unshift({ s: h.s, w: h.w, aid: a.id, url: a.url || '', title: a.title || '', site: a.site || '', at: now() });
    if (c.sightings.length > SIGHT_MAX) c.sightings.length = SIGHT_MAX;
    await saveCard(c);
  }
}
// metindeki biçim karta uyuyor mu (eski kurala göre kaydedilmiş yanlış rastlamaları ayıklamak için)
function sightFits(c, w) {
  const t = normalizeText(c.term).toLowerCase();
  if (!w || /\s/.test(t)) return true;
  const lw = normWord(w);
  return lw === t || lemmaCandidates(lw).includes(t);
}
async function pruneSightings() {
  for (const c of cards) {
    if (!c.sightings?.length) continue;
    const keep = c.sightings.filter((x) => sightFits(c, x.w));
    if (keep.length !== c.sightings.length) { c.sightings = keep; await saveCard(c); }
  }
}
// kartın geçtiği tüm yerler (canlı): kütüphanedeki yazılar + diğer kartların metinleri + önceden kaydedilmiş rastlamalar.
// Yazının okuyucuda açılmış olması gerekmez; kart, sonradan eklenen yazıları da görür.
const hitsCache = new Map();
function hitsFor(src) {
  const k = src.id + '|' + cardIndex().key;
  let m = hitsCache.get(k);
  if (!m) hitsCache.set(k, (m = cardHits(src)));
  return m;
}
const cardText = (c) => c.tweet?.text || c.context || '';
function allSightings(c) {
  const own = [cardText(c), c.context || ''].map((t) => normalizeText(t).toLowerCase()).filter(Boolean);
  const seen = new Set();
  const out = [];
  // kartın kendi metninin (tweet/cümle) parçası olan cümle "başka yer" değildir: o kaynakta zaten işaretli
  const push = (x) => { const k = normalizeText(x.s); if (!k || seen.has(k) || own.some((t) => t.includes(k.toLowerCase()))) return; seen.add(k); out.push(x); };
  for (const a of articles) {
    if (isOrigin(c, a)) continue;
    const h = hitsFor(a).get(c.id);
    if (h) for (const x of h.hits) push({ s: x.s, w: x.w, aid: a.id, url: a.url || '', title: a.title || '', site: a.site || '', at: a.createdAt });
  }
  for (const o of cards) {
    const t = cardText(o);
    if (o.id === c.id || !t || normalizeText(t) === normalizeText(o.term)) continue;
    const h = hitsFor({ id: 'card:' + o.id, blocks: [{ t: 'p', text: t }] }).get(c.id);
    if (h) for (const x of h.hits) push({ s: x.s, w: x.w, cid: o.id, url: o.tweet?.url || o.source || '', title: o.term,
      site: o.tweet ? (o.tweet.handle ? '@' + o.tweet.handle : 'x.com') : o.article?.site || hostOf(o.source || '') || 'Card “' + o.term + '”', at: o.createdAt });
  }
  for (const x of c.sightings || []) push({ ...x, aid: x.aid && articles.some((a) => a.id === x.aid) ? x.aid : '' });
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}
const SIGHT_SHOW = 3;
function sightLine(x, c) {
  const src = x.aid ? `<a href="#" data-open-art="${esc(x.aid)}">${icon('article', 14)}<span>${esc(x.site || x.title || 'open article')}</span></a>`
    : x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"><span>${esc(x.site || x.title || 'source')}</span>${icon('external', 12)}</a>`
    : `<span>${esc(x.site || '')}</span>`;
  return `<div class="sight"><p>${highlight(x.s, x.w || c.term)}</p><div class="sight-meta">${src}${x.at ? `<span class="dot">·</span><span>${esc(fmtAdded(x.at))}</span>` : ''}</div></div>`;
}
function sightingsHTML(c, all = false) {
  const S = allSightings(c);
  if (!S.length) return '';
  const shown = all ? S : S.slice(0, SIGHT_SHOW);
  return `<section class="sec sights"><div class="sec-h"><span>Seen elsewhere</span><b class="cnt">${S.length}</b></div>
    <div class="cv-box">${shown.map((x) => sightLine(x, c)).join('')}</div>
    ${S.length > shown.length ? `<button class="more-btn" data-act="more" data-id="${esc(c.id)}">Show ${S.length - shown.length} more ${icon('down', 16)}</button>` : ''}
  </section>`;
}

/* ---------- yazıdaki kalıplar (Gemini) ----------
   Yazı açılınca bir kez: öğrenmeye değer kalıplar, phrasal verb'ler, deyimler. Metinde noktalı alt çizgiyle işaretlenir,
   kelime panelinde "bu kelime bir kalıbın parçası" olarak önerilir, yazı sonunda liste halinde karta eklenebilir. */
const PH_V = 3; // talimat değişince eski sonuçlar yeniden hesaplanır
const PH_TYPES = ['phrasal_verb', 'idiom'];
const phrasesTried = new Set();
function phrasePrompt(text) {
  return `You help a Turkish learner (B1–C1) read English. Find in the text below ONLY these two kinds of multi-word expressions:
1. phrasal verbs: verb + particle(s) with their own meaning (e.g. "put off", "come up with", "run out of", "give in")
2. idioms: expressions whose meaning cannot be understood from the separate words (e.g. "cut corners", "put the brakes on", "on the fence", "the ball is in your court")

List NOTHING else: no collocations, no fixed polite phrases ("thank you for your patience", "keep you updated"), no ordinary word combinations ("security issue", "fully resolve"), no literal verb + preposition ("go to the store", "look at the screen"), no proper names.
Be strict: if unsure, leave it out. An empty list is normal and fine. Never pad the list. Maximum 8.
"text" MUST be copied exactly as it appears in the text (same inflection, same words). "base" is the dictionary form (e.g. "put the brakes on").
Return JSON: {"phrases":[{"text":"…","base":"…","type":"phrasal_verb|idiom","meaning_tr":"kısa Türkçe anlam (base biçimine göre)","level":"B1|B2|C1|C2"}]}

TEXT:
${text}`;
}
// Gemini cevabından yalnız metinde gerçekten geçen phrasal verb / deyimler
function cleanPhrases(j, text) {
  const low = text.toLowerCase().replace(/[’]/g, "'");
  const seen = new Set();
  return (j.phrases || []).filter((p) => p && p.text && /\s/.test(p.text.trim()))
    .map((p) => ({ text: p.text.trim().replace(/[’]/g, "'"), base: (p.base || p.text).trim(), type: p.type || 'expression', meaning_tr: p.meaning_tr || '', level: p.level || '' }))
    .filter((p) => PH_TYPES.includes(p.type) && low.includes(p.text.toLowerCase()) && !seen.has(p.base.toLowerCase()) && seen.add(p.base.toLowerCase()))
    .slice(0, 8);
}
async function ensurePhrases(a) {
  if (a?.kind === 'book') return bookPhrases(a, bk.ch);
  if (!a || (a.phrases && a.phV === PH_V) || !settings.apiKey || phrasesTried.has(a.id)) return;
  const text = (a.blocks || []).filter((b) => b.text && b.t !== 'img').map((b) => b.text).join('\n').slice(0, 9000);
  if (wordCount(text) < 12) return;
  phrasesTried.add(a.id);
  updatePhrases();
  let list = [];
  try {
    list = cleanPhrases(await geminiJSON(phrasePrompt(text), 0.1), text);
  } catch (e) {
    a.phErr = friendlyGeminiError(e);
    if (rd.art === a) updatePhrases();
    return;
  }
  a.phrases = list; a.phV = PH_V; delete a.phErr;
  await saveArticle(a);
  if (rd.art === a && currentView === 'reader') {
    const y = window.scrollY, sel = rd.sel;
    renderArticle(); rd.sel = sel; markSelection(); window.scrollTo(0, y);
  }
}
// bir bloktaki kelime sırası → kalıp eşleşmeleri: Map(token index → kalıp index)
function phraseMarks(text, phrases) {
  const marks = new Map();
  if (!phrases?.length) return marks;
  const toks = tokenize(text);
  const words = [];
  toks.forEach((t, i) => { if (t.word) words.push([t.raw.toLowerCase().replace(/[’]/g, "'"), i]); });
  phrases.forEach((p, pi) => {
    const pw = tokenize(p.text).filter((t) => t.word).map((t) => t.raw.toLowerCase());
    if (!pw.length) return;
    for (let k = 0; k + pw.length <= words.length; k++) {
      if (pw.every((w, j) => words[k + j][0] === w)) {
        for (let i = words[k][1]; i <= words[k + pw.length - 1][1]; i++) if (!marks.has(i)) marks.set(i, pi);
      }
    }
  });
  return marks;
}
function phraseItemHTML(p, i) {
  const inCards = !!cardFor(p.base) || !!cardFor(p.text);
  return `<li><div class="ph-txt"><b>${esc(p.base)}</b>${p.level ? ` <span class="lv">${esc(p.level)}</span>` : ''}
      <div class="sub">${esc(typeLabel(p.type))}${p.meaning_tr ? ' — ' + esc(p.meaning_tr) : ''}</div></div>
    ${inCards ? `<span class="sub in-cards">${icon('check', 13)}in your cards</span>` : `<button class="icon-btn ph-add" data-ph-add="${i}" aria-label="Add to cards">${icon('plus', 20)}</button>`}</li>`;
}
function phrasesHTML(a) {
  if (!settings.apiKey) return '';
  if (a.kind === 'book') return bookPhrasesHTML(a);
  if (!a.phrases) return phrasesTried.has(a.id)
    ? (a.phErr ? `<div class="sub">Couldn’t look for phrases: ${esc(a.phErr.replace(/^Couldn’t get the meaning: /, ''))}</div>` : `<div class="sub">${icon('phrase', 14)} Looking for phrases in this text…</div>`) : '';
  if (!a.phrases.length) return `<div class="sub">No notable phrases found in this text.</div>`;
  return `<h3>Phrases in this text (${a.phrases.length})</h3>
    <ul class="ph-list">${a.phrases.map(phraseItemHTML).join('')}</ul>`;
}
function updatePhrases() {
  const box = $('#rPh');
  if (box && rd.art) { box.innerHTML = phrasesHTML(rd.art); box.hidden = !box.innerHTML; }
  if (rd.art?.kind === 'book') bookRecount();
}
function phraseSentence(a, p) {
  const ch = a.kind === 'book' && p.ch != null ? a.chapters[p.ch] : null;
  for (const b of ch ? a.blocks.slice(ch.b0, ch.b1) : a.blocks || []) {
    if (!b.text) continue;
    const s = splitSentences(b.text).find((x) => x.toLowerCase().replace(/[’]/g, "'").includes(p.text.toLowerCase()));
    if (s) return s;
  }
  return p.text;
}
async function addPhraseToCards(i) {
  const a = rd.art, p = a?.phrases?.[i];
  if (!p || cardFor(p.base)) return;
  await saveCard({
    id: uid(), term: p.base, context: phraseSentence(a, p), source: a.url, tweet: a.tweet || null,
    article: a.tweet ? null : { id: a.id, title: a.title, site: a.site },
    createdAt: now(), status: 'pending', ai: null, error: null, seen: 1, srs: SRS.fresh()
  });
  toast('Phrase added to cards');
  refreshBadges();
  enrichPending();
  updatePhrases();
}
// seçili kelime bir kalıbın parçasıysa o kalıbın token aralığı
function phraseAtSelection() {
  const a = rd.art;
  if (!a?.phrases?.length || !rd.sel || rd.sel.b < 0) return null;
  const { b, i0, i1 } = rd.sel;
  const marks = phraseMarks(a.blocks[b].text, a.phrases);
  const pi = marks.get(i0);
  if (pi == null) return null;
  let s = i0, e = i0; // işaretler kalıbın kelimeleri arasındaki boşlukları da kapsar: bitişik aralığı genişlet
  while (marks.get(s - 1) === pi) s--;
  while (marks.get(e + 1) === pi) e++;
  if (s === i0 && e === i1 && i0 !== i1) return null; // zaten kalıbın tamamı seçili
  return { p: a.phrases[pi], b, i0: s, i1: e };
}

/* ---------- okurken: bu kelimeyi daha önce nerelerde gördün ---------- */
// karttaki kelime: önce birebir, sonra aynı kökten (conducted ↔ conducting); kalıplar birebir
function cardForWord(term) {
  const t = normalizeText(term).toLowerCase();
  const exact = cards.find((c) => c.term.trim().toLowerCase() === t);
  if (exact || /\s/.test(t)) return exact || null;
  const idx = cardIndex(); // kart kökse çekimleri de sayılır (conduct → conducted); farklı zaman sayılmaz (had ↛ having)
  return lemmaCandidates(normWord(t)).map((k) => idx.single.get(k)).find(Boolean) || null;
}
// kartın özgün cümlesi + sonradan rastlanan cümleler (şu an okunan yazı hariç)
function seenPlaces(c) {
  const cur = rd.art;
  const libId = (url) => (url ? articles.find((a) => a.url && normUrl(a.url) === normUrl(url))?.id : null);
  const out = [];
  if (c.context && normalizeText(c.context) !== normalizeText(c.term)) {
    const aid = c.article?.id || libId(c.source);
    out.push({ s: c.tweet?.text && c.context.length < 20 ? c.tweet.text : c.context, w: c.term, aid, url: c.source || c.tweet?.url || '',
      site: c.article?.site || (c.tweet ? 'x.com' + (c.tweet.handle ? ' · @' + c.tweet.handle : '') : hostOf(c.source || '')), at: c.createdAt, first: true });
  }
  for (const x of allSightings(c)) out.push({ ...x, aid: x.aid || libId(x.url) });
  return out.filter((x) => !cur || (x.aid !== cur.id && !(x.url && cur.url && normUrl(x.url) === normUrl(cur.url))));
}
function seenPlacesHTML(c) {
  const P = seenPlaces(c);
  if (!P.length) return '';
  const label = c.term.toLowerCase() === (selectionInfo().term || '').toLowerCase() ? 'Where you’ve seen it before' : `Your card “${esc(c.term)}” · where you’ve seen it`;
  return `<button class="seen-btn" id="shSeen">${icon('eye', 16)}<span>${label}</span><b>${P.length}</b>${icon('down', 16)}</button>
    <div id="shSeenList" class="seen-list" hidden>${P.map((x) => `<div class="sight"><p>${highlight(x.s, x.w || c.term)}</p>
      <div class="sub">${x.first ? '<span class="first">first</span> ' : ''}${x.aid ? `<a href="#" data-open-art="${esc(x.aid)}">${icon('article', 14)} ${esc(x.site || x.title || 'open article')}</a>` : x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.site || x.title || 'source')} ${icon('external', 12)}</a>` : esc(x.site || '')}${x.at ? ' · ' + esc(fmtAdded(x.at)) : ''}</div></div>`).join('')}</div>`;
}
