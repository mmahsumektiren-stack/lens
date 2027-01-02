/* Lens Capture — paylaş menüsünden İngilizce yakala, Gemini ile kart üret, aralıklı tekrarla öğren. */
'use strict';

/* ---------- küçük yardımcılar ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
const now = () => Date.now();
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(now()) + Math.random().toString(16).slice(2));

/* ---------- ortak ekran şablonları (tasarım dili) ----------
   Boş ekran: ikon + başlık + tek cümle + en fazla bir eylem.
   Hata ekranı: başlık + neden + ana eylem + ikincil eylemler + katlanır teknik ayrıntı. */
function emptyHTML({ ico = 'inbox', title = '', text = '', action = '' }) {
  return `<div class="empty">${icon(ico, 32, 'empty-ico e-' + ico)}
    ${title ? `<div class="empty-t">${title}</div>` : ''}${text ? `<p>${text}</p>` : ''}${action}</div>`;
}
// eylem: { label, ico, id | href, primary }
function actionHTML(a, cls = '') {
  const inner = (a.ico ? icon(a.ico, 18) : '') + `<span>${esc(a.label)}</span>`;
  const c = (a.primary ? 'primary' : 'ghost') + ' act' + (cls ? ' ' + cls : '');
  return a.href
    ? `<a class="${c}" href="${esc(a.href)}"${/^https?:/.test(a.href) ? ' target="_blank" rel="noopener"' : ''}${a.id ? ` id="${a.id}"` : ''}>${inner}</a>`
    : `<button class="${c}"${a.id ? ` id="${a.id}"` : ''}>${inner}</button>`;
}
function failHTML({ title, text = '', steps = [], primary = null, secondary = [], details = '', note = '' }) {
  return `<div class="fail">
    <div class="fail-t">${icon('warn', 20)}<span>${title}</span></div>
    ${text ? `<p>${text}</p>` : ''}
    ${steps.length ? `<ol class="steps">${steps.map((x) => `<li>${x}</li>`).join('')}</ol>` : ''}
    <div class="fail-acts">${primary ? actionHTML(primary, 'wide') : ''}${secondary.length ? `<div class="pair">${secondary.map((x) => actionHTML(x)).join('')}</div>` : ''}</div>
    ${note ? `<p class="sub">${note}</p>` : ''}
    ${details ? `<details class="tech"><summary>Technical details</summary><div>${esc(details)}</div></details>` : ''}
  </div>`;
}

function toast(msg, ms = 2200, act = null) { // act: { label, fn } → "Geri al" düğmesi
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('has-act', !!act);
  if (act) {
    const b = document.createElement('button');
    b.textContent = act.label;
    b.onclick = () => { t.hidden = true; act.fn(); };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}

/* ---------- test kopyası (…/lens/dev/) ----------
   Aynı sitede durduğu için verisi bilerek ayrı tutulur: gerçek kartlara/kütüphaneye dokunmaz.
   Yalnızca Gemini anahtarı ve modeli, test kopyasında ayarlanmamışsa asıl Lens'ten okunur. */
const IS_DEV = /\/dev\/(?:index\.html)?$/.test(location.pathname);
const STORE_PREFIX = IS_DEV ? 'lensdev.' : 'lens.';
const SHARED_KEYS = ['apiKey', 'model'];
if (IS_DEV) document.documentElement.classList.add('dev'); // ekranın üstünde küçük TEST etiketi

/* ---------- ayarlar ---------- */
const store = {
  get(k, d) {
    try {
      let v = localStorage.getItem(STORE_PREFIX + k);
      if (v === null && IS_DEV && SHARED_KEYS.includes(k)) v = localStorage.getItem('lens.' + k);
      return v === null ? d : JSON.parse(v);
    } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(STORE_PREFIX + k, JSON.stringify(v)); } catch {} }
};
const settings = {
  get apiKey() { return store.get('apiKey', ''); },
  get model() { return store.get('model', 'gemini-2.5-flash-lite') || 'gemini-2.5-flash-lite'; },
  get closeAfterSave() { return store.get('closeAfterSave', true); },
  get autoSpeak() { return store.get('autoSpeak', false); }
};
// görünüm: koyu (varsayılan), açık ya da telefona göre; ilk seçim index.html başında yapılır
const UI_DEF = window.LensNative ? 'auto' : 'dark'; // uygulama telefonun temasıyla başlar (index.html ile aynı)
const lightMedia = matchMedia('(prefers-color-scheme: light)');
/* Hareket: yalnız durum değişimini anlatır. Telefonda "animasyonları azalt" açıksa hiçbiri çalışmaz.
   Açılıp kapanan paneller CSS'te ([hidden] geçişi); burada yalnız JS'in bildiği yönlü hareketler. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function motion(el, from, opt = {}) {
  if (!el || calm.matches || !el.animate) return;
  el.animate([from, {}], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards', ...opt });
}
/* Android geri tuşu açık paneli kapatsın (Chrome'un CloseWatcher'ı; yoksa eskisi gibi) */
const backWatch = {};
function onBack(key, fn) {
  if (backWatch[key] || !window.CloseWatcher) return;
  try {
    const w = backWatch[key] = new CloseWatcher();
    w.onclose = () => { if (backWatch[key] === w) { delete backWatch[key]; fn(); } };
  } catch {}
}
const safeTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0;
function offBack(key) { const w = backWatch[key]; delete backWatch[key]; w?.destroy(); }
/* telefonun üst çubuğu ekranın rengini alır: açık kartta seviye, okuyucuda okuyucu teması */
function syncBarColor() {
  const el = openCard ? $('#cardView') : currentView === 'reader' ? $('#view-reader') : document.documentElement;
  const v = getComputedStyle(el).getPropertyValue(openCard ? '--lv' : currentView === 'reader' ? '--r-bg' : '--bg').trim();
  if (v) $('meta[name=theme-color]').content = v;
}
function applyUiTheme() {
  const t = store.get('uiTheme', UI_DEF);
  const ui = t === 'auto' ? (lightMedia.matches ? 'light' : 'dark') : t;
  document.documentElement.dataset.ui = ui;
  syncBarColor();
}
lightMedia.addEventListener('change', applyUiTheme);

/* ---------- servis kaydı ----------
   Dış servislerin (Jina, tweet, Reddit, Gemini…) son 7 gündeki başarı/hata durumu.
   Ayarlar → Bağlantılar'da görünür: bir şey bozulunca ekran görüntüsü beklemeden neyin bozulduğu belli olur. */
const SVC_NAMES = {
  telefon: 'Opening on phone (Lens Seçim)', jina: 'Jina (page text)', 'jina-html': 'Jina (page HTML)',
  reddit: 'Reddit (direct)', 'reddit-telefon': 'Reddit (Lens Seçim)', fxtwitter: 'fxtwitter (tweet)', vxtwitter: 'vxtwitter (tweet)',
  oembed: 'X oEmbed (tweet)', gemini: 'Gemini (AI)', mymemory: 'MyMemory (basic translation)', dictionary: 'Free Dictionary (basic definition)',
  feed: 'Discover feed'
};
function logSvc(name, ok, msg = '') {
  try {
    const log = store.get('svcLog', {});
    const e = log[name] || { ok: 0, fails: [] };
    const t = now();
    if (ok) e.ok = t;
    else e.fails.push({ at: t, msg: String(msg).slice(0, 120) });
    e.fails = e.fails.filter((f) => t - f.at < 7 * DAY).slice(-20);
    log[name] = e;
    store.set('svcLog', log);
  } catch {}
}
function svcLogHTML() {
  const log = store.get('svcLog', {});
  const t = now();
  const rows = Object.entries(log)
    .map(([k, e]) => ({ k, e, fails: e.fails.filter((f) => t - f.at < 7 * DAY) }))
    .filter((r) => r.e.ok > t - 7 * DAY || r.fails.length)
    .map((r) => ({ ...r, broken: r.fails.length && r.fails[r.fails.length - 1].at > (r.e.ok || 0) ? 1 : 0 }))
    .sort((a, b) => b.broken - a.broken || b.fails.length - a.fails.length);
  if (!rows.length) return '<div class="sub">Nothing logged in the last 7 days.</div>';
  const ago = (x) => { const m = Math.round((t - x) / 60000); return m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' hr' : plural(Math.round(m / 1440), 'day'); };
  return rows.map(({ k, e, fails }) => {
    const last = fails[fails.length - 1];
    const lastFailNewer = last && last.at > (e.ok || 0);
    const st = !fails.length ? ['ok', 'ok'] : lastFailNewer ? ['fail', 'bad'] : ['warn', 'warn'];
    return `<div class="svc">${icon(st[0], 18, 'st-' + st[1])}<div>${esc(SVC_NAMES[k] || k)} <span class="sub">${e.ok ? 'last success ' + ago(e.ok) + ' ago' : 'never succeeded'}${fails.length ? ` · ${plural(fails.length, 'error')}` : ''}</span>
      ${last ? `<div class="sub svc-err">last error ${ago(last.at)} ago: ${esc(last.msg)}</div>` : ''}</div></div>`;
  }).join('');
}

/* ---------- IndexedDB ---------- */
const DB = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open(IS_DEV ? 'lens-capture-dev' : 'lens-capture', 2);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('articles')) db.createObjectStore('articles', { keyPath: 'id' });
      };
      r.onsuccess = () => res((this._db = r.result));
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn, store = 'cards') {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  all(store = 'cards') { return this.tx('readonly', (s) => s.getAll(), store); },
  put(c, store = 'cards') { return this.tx('readwrite', (s) => s.put(c), store); },
  del(id, store = 'cards') { return this.tx('readwrite', (s) => s.delete(id), store); }
};

/* ---------- arayüz Türkçeyken kaydedilmiş yazılar ----------
   Kart ve yazıların içine yazılmış eski arayüz metinleri (tür, kaynak adı, "Bölüm 3", "12 puan") İngilizce gösterilir.
   Türkçe anlam, açıklama ve çevirilere dokunulmaz. */
const POS_EN = { 'öbek fiil': 'phrasal verb', 'deyimsel fiil': 'phrasal verb', 'özel isim': 'proper noun', 'yardımcı fiil': 'auxiliary verb', isim: 'noun', ad: 'noun', fiil: 'verb', eylem: 'verb', 'sıfat': 'adjective', zarf: 'adverb',
  zamir: 'pronoun', edat: 'preposition', 'bağlaç': 'conjunction', 'ünlem': 'interjection', 'kalıp': 'phrase', 'kalıp ifade': 'phrase', ifade: 'phrase', 'söz öbeği': 'phrase', deyim: 'idiom', 'kısaltma': 'abbreviation', argo: 'slang', 'cümle': 'sentence', 'çoğul': 'plural' };
const posEn = (p) => String(p || '').replace(/[^,/()+·]+/g, (x) => { const t = x.trim(), en = POS_EN[t.toLocaleLowerCase('tr')]; return en ? x.replace(t, en) : x; });
const OLD_SITES = { 'Paylaşılan metin': 'Shared text', 'Kitap': 'Book' };
function oldCardTexts(c) {
  if (c.ai?.basic && c.ai.explanation_tr) c.ai.explanation_tr = c.ai.explanation_tr.replace(/^İngilizce tanım: /, 'Definition: ').replace(/\(Temel kart — .*\)$/, '(Basic card. It upgrades automatically when the AI quota resets.)');
  if (c.article) oldSource(c.article);
  if (/alınamadı|kotası|anahtarı|ulaşılamadı/.test(c.error || '')) c.error = null;
}
function oldSource(a) {
  a.site = OLD_SITES[a.site] || a.site;
  if (a.title === 'Paylaşılan yazı') a.title = 'Shared article';
}
function oldArticleTexts(a) {
  oldSource(a);
  for (const c of a.chapters || []) c.title = String(c.title || '').replace(/^Bölüm (\d+)$/, 'Chapter $1');
  if (!/^reddit\.com/.test(a.site || '')) return;
  for (const b of a.blocks || []) {
    if (b.t === 'h' && b.text === 'En iyi yorumlar') b.text = 'Top comments';
    else if (b.t === 'cap') b.text = b.text.replace(/(-?\d+) puan\b/, (_, n) => plural(+n, 'point')).replace(/(\d+) yorum\b/, (_, n) => plural(+n, 'comment')).replace(/^Kaynak: Reddit sayfası/, 'Source: Reddit page').replace(/^Kaynak: Reddit RSS \(puanlar yok\)/, 'Source: Reddit RSS (no scores)');
    else if (b.t === 'p') b.text = b.text.replace(/^Bu gönderi bir bağlantı paylaşıyor: /, 'This post shares a link: ');
  }
}

let cards = [];
async function loadCards() {
  cards = (await DB.all()) || [];
  for (const c of cards) { // eski kayıtlarda kalmış "&amp;"
    oldCardTexts(c);
    if (c.context) c.context = unAmp(c.context);
    if (c.tweet?.text) c.tweet.text = unAmp(c.tweet.text);
    for (const x of c.sightings || []) if (x.s) x.s = unAmp(x.s);
  }
}
async function saveCard(c) {
  await DB.put(c);
  const i = cards.findIndex((x) => x.id === c.id);
  if (i >= 0) cards[i] = c; else cards.push(c);
}

/* ---------- aralıklı tekrar (SM-2 sadeleştirilmiş) ---------- */
const SRS = {
  fresh() { return { due: now(), interval: 0, ease: 2.5, reps: 0, lapses: 0 }; },
  next(srs, grade) {
    const s = { ...srs };
    if (grade === 0) {
      s.reps = 0; s.interval = 0; s.lapses++;
      s.ease = Math.max(1.3, s.ease - 0.2);
      s.due = now() + 10 * 60000; // 10 dk sonra tekrar
      return s;
    }
    if (grade === 1) {
      s.interval = s.reps === 0 ? 1 : Math.max(1, Math.round(s.interval * 1.2));
      s.ease = Math.max(1.3, s.ease - 0.15);
    } else if (grade === 2) {
      s.interval = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.round(s.interval * s.ease);
    } else {
      s.interval = s.reps === 0 ? 3 : Math.round(Math.max(s.interval, 1) * s.ease * 1.3);
      s.ease += 0.15;
    }
    s.reps++;
    s.due = now() + s.interval * DAY;
    return s;
  },
  label(srs, grade) {
    if (grade === 0) return '10 min';
    const d = this.next(srs, grade).interval;
    return d < 30 ? plural(d, 'day') : d < 365 ? Math.round(d / 30) + ' mo' : (d / 365).toFixed(1) + ' yr';
  }
};

/* ---------- Gemini ---------- */
function buildPrompt(term, context) {
  return `You are an English tutor for a native Turkish speaker (intermediate level, software developer).
The learner saw this while browsing on their phone.

TERM (what they want to learn): ${JSON.stringify(term)}
CONTEXT (where they saw it): ${JSON.stringify(context)}

Explain the TERM *as it is used in this CONTEXT*. If it is an idiom, phrasal verb, slang or internet/X jargon, say so.
If the TERM is a whole sentence, translate it naturally and pick up to 3 notable words/phrases from it in "key_phrases".

Return ONLY JSON with exactly these keys:
{
  "type": "word" | "phrase" | "idiom" | "phrasal_verb" | "slang" | "sentence",
  "term": "the term, base form if a word (keep phrases as written)",
  "ipa": "IPA pronunciation, empty string for sentences",
  "pos": "part of speech in English (noun, verb, adjective, adverb, phrase, idiom…) or empty",
  "meaning_tr": "short natural Turkish meaning (max 8 words)",
  "explanation_tr": "1-2 Turkish sentences: nuance, when/how it's used, register",
  "context_tr": "natural Turkish translation of the CONTEXT",
  "examples": [{"en": "new everyday example sentence", "tr": "Turkish translation"}, {"en": "...", "tr": "..."}],
  "synonyms": ["up to 3 English synonyms or similar expressions"],
  "key_phrases": [{"en": "...", "tr": "..."}]
}`;
}

/* Gemini: kota dolunca sıradaki modele geç, yeniden açılma zamanını hatırla */
const MODEL_CHAIN = ['gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash'];
function modelOrder() {
  const first = settings.model;
  return [first, ...MODEL_CHAIN.filter((m) => m !== first)];
}
function parseRetryMs(err) {
  const d = (err.details || []).find((x) => /RetryInfo/.test(x['@type'] || ''));
  const src = d?.retryDelay || (String(err.message || '').match(/retry in ([\dhms.]+)/i) || [])[1] || '';
  let ms = 0;
  for (const [, n, u] of src.matchAll(/([\d.]+)\s*(h|m(?!s)|s)/g)) ms += +n * (u === 'h' ? 3600e3 : u === 'm' ? 60e3 : 1e3);
  return ms || 3600e3;
}
class GeminiError extends Error {
  constructor(msg, kind, until) { super(msg); this.kind = kind; this.until = until; }
}
async function geminiJSON(prompt, temperature = 0.3) {
  const key = settings.apiKey;
  if (!key) throw new GeminiError('NO_KEY', 'nokey');
  const blocked = store.get('modelBlocked', {});
  let soonest = Infinity, lastErr = null;
  for (const model of modelOrder()) {
    if (blocked[model] && blocked[model] > now()) { soonest = Math.min(soonest, blocked[model]); continue; }
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature } })
    });
    if (res.ok) {
      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      store.set('lastModel', model);
      logSvc('gemini', true);
      return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    }
    let err = {};
    try { err = (await res.json()).error || {}; } catch {}
    logSvc('gemini', false, model + ': ' + (res.status === 429 ? 'quota used up' : 'HTTP ' + res.status + ' ' + (err.message || '')));
    if (res.status === 429) {
      blocked[model] = now() + parseRetryMs(err);
      soonest = Math.min(soonest, blocked[model]);
    } else if (res.status === 404 || (res.status === 400 && /not found|not supported/i.test(err.message || ''))) {
      blocked[model] = now() + 7 * DAY; // bu model hesapta yok
    } else if (res.status === 400 || res.status === 403) {
      store.set('modelBlocked', blocked);
      throw new GeminiError(err.message || 'HTTP ' + res.status, /API key/i.test(err.message || '') ? 'badkey' : 'other');
    } else {
      lastErr = err.message || 'HTTP ' + res.status;
      continue;
    }
    store.set('modelBlocked', blocked);
  }
  store.set('modelBlocked', blocked);
  if (soonest < Infinity) throw new GeminiError('QUOTA', 'quota', soonest);
  throw new GeminiError(lastErr || 'Gemini didn’t respond', 'other');
}
function friendlyGeminiError(e) {
  if (e.kind === 'nokey' || e.message === 'NO_KEY') return 'Add a Gemini key in Settings.';
  if (e.kind === 'badkey') return 'The Gemini key looks invalid. Check it in Settings.';
  if (e.kind === 'quota') {
    const ms = Math.max(0, e.until - now());
    const h = Math.floor(ms / 3600e3), m = Math.ceil((ms % 3600e3) / 60e3);
    return `The free daily Gemini quota is used up (all models). It resets in about ${h ? h + ' hr ' : ''}${m} min.`;
  }
  if (!navigator.onLine || /failed to fetch|networkerror|load failed/i.test(e.message || '')) return 'Can’t reach the internet. Check your connection.';
  return 'Couldn’t get the meaning: ' + String(e.message || '').slice(0, 140);
}

// Aynı terim + cümle için tekrar istek atma (kota dostu)
const AI_CACHE_MAX = 400;
function aiCacheGet(k) { return store.get('aiCache', {})[k] || null; }
function aiCacheSet(k, v) {
  const c = store.get('aiCache', {});
  c[k] = v;
  const keys = Object.keys(c);
  if (keys.length > AI_CACHE_MAX) keys.slice(0, keys.length - AI_CACHE_MAX).forEach((x) => delete c[x]);
  store.set('aiCache', c);
}
async function askGemini(term, context) {
  const k = term.toLowerCase() + '|' + context;
  const hit = aiCacheGet(k);
  if (hit) return hit;
  const json = await geminiJSON(buildPrompt(term, context));
  if (!json.meaning_tr) throw new Error('Empty response');
  aiCacheSet(k, json);
  return json;
}

/* ---------- Gemini kotası dolunca: temel kart ----------
   Türkçe anlam MyMemory'den (ücretsiz çeviri), İngilizce tanım/telaffuz/tür Free Dictionary'den.
   Kart hemen tekrar edilebilir; kota açılınca kendiliğinden tam AI kartına yükseltilir (ai.basic). */
async function freeTranslate(text) {
  const r = await fetchWithTimeout('https://api.mymemory.translated.net/get?langpair=en|tr&q=' + encodeURIComponent(text.slice(0, 450)), {}, 10000);
  if (!r.ok) { logSvc('mymemory', false, 'HTTP ' + r.status); throw new Error('translation HTTP ' + r.status); }
  const j = await r.json();
  const t = String(j.responseData?.translatedText || '').trim();
  if (!t || j.responseStatus !== 200 || /MYMEMORY WARNING|INVALID|QUERY LENGTH/i.test(t)) { logSvc('mymemory', false, t.slice(0, 80) || 'empty'); throw new Error('translation quota/error'); }
  logSvc('mymemory', true);
  return t;
}
async function freeDefine(word) {
  const r = await fetchWithTimeout('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word), {}, 10000);
  if (!r.ok) { if (r.status !== 404) logSvc('dictionary', false, 'HTTP ' + r.status); return null; } // 404 = sözlükte yok, hata değil
  logSvc('dictionary', true);
  const e = (await r.json())[0];
  if (!e) return null;
  const m = e.meanings?.[0];
  const d = m?.definitions?.[0];
  return {
    ipa: e.phonetic || e.phonetics?.find((p) => p.text)?.text || '',
    pos: m?.partOfSpeech || '',
    def: d?.definition || '',
    example: d?.example || '',
    synonyms: (m?.synonyms || []).slice(0, 3)
  };
}
async function basicAI(term, context) {
  const single = !/\s/.test(term.trim());
  const lemma = single ? (oxLookup(term)?.word || term.toLowerCase()) : term;
  const [mean, def, ctx] = await Promise.all([
    freeTranslate(term).catch(() => ''),
    single ? freeDefine(lemma).catch(() => null) : Promise.resolve(null),
    context && context !== term && context.length < 450 ? freeTranslate(context).catch(() => '') : Promise.resolve('')
  ]);
  if (!mean && !def) throw new Error('couldn’t reach the basic sources');
  return {
    basic: true,
    type: single ? 'word' : term.split(/\s+/).length > 6 ? 'sentence' : 'phrase',
    term: single ? lemma : term,
    ipa: def?.ipa || '',
    pos: def?.pos || '',
    meaning_tr: mean || '—',
    explanation_tr: (def?.def ? 'Definition: ' + def.def + ' ' : '') + '(Basic card. It upgrades automatically when the AI quota resets.)',
    context_tr: ctx,
    examples: def?.example ? [{ en: def.example, tr: '' }] : [],
    synonyms: def?.synonyms || [],
    key_phrases: []
  };
}

let enriching = false, enrichTimer = null;
async function enrichPending() {
  if (enriching || !navigator.onLine || !settings.apiKey) return;
  enriching = true;
  let quotaUntil = 0;
  try {
    // önce hiç anlamı olmayanlar, sonra temel kartların yükseltilmesi
    const queue = [...cards.filter((x) => x.status === 'pending'), ...cards.filter((x) => x.status === 'ready' && x.ai?.basic)];
    for (const c of queue) {
      const wasBasic = !!c.ai?.basic;
      if (quotaUntil && wasBasic) break; // kota dolu: yükseltmeyi sonraya bırak
      if (!quotaUntil) {
        try {
          c.ai = await askGemini(c.term, c.context);
          c.status = 'ready';
          c.error = null;
          await saveCard(c);
          refreshUI();
          continue;
        } catch (e) {
          c.error = friendlyGeminiError(e);
          if (e.kind === 'nokey' || e.kind === 'badkey') { await saveCard(c); break; }
          if (e.kind === 'quota') quotaUntil = e.until || now() + 3600e3;
          else if (wasBasic) { await saveCard(c); continue; }
        }
      }
      // AI yok: kart beklemede kalmasın, temel kartla hemen tekrar edilebilsin
      if (!wasBasic) {
        try {
          c.ai = await basicAI(c.term, c.context);
          c.status = 'ready';
        } catch {}
      }
      await saveCard(c);
      refreshUI();
    }
  } finally {
    enriching = false;
  }
  // kota açılınca (uygulama açıksa) kendiliğinden tekrar dene
  if (quotaUntil) {
    clearTimeout(enrichTimer);
    enrichTimer = setTimeout(enrichPending, Math.min(Math.max(quotaUntil - now(), 60e3) + 5e3, 6 * 3600e3));
  }
}
function refreshUI() {
  refreshBadges();
  if (currentView === 'review' && !reviewState.card) renderReview();
  if (currentView === 'list') renderList();
}

/* ---------- metin hazırlama ---------- */
const URL_RE = /https?:\/\/\S+/g;
// X bazı metinleri "&amp;" gibi kodlarla veriyor
const unAmp = (t) => String(t ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[k]));
function cleanShared(text) {
  return unAmp(text).replace(URL_RE, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
function tokenize(text) {
  // kelimeleri noktalama olmadan, ama orijinal sırasıyla
  // satır sonları ayrı token olarak tutulur ki X'teki düzen korunsun
  return (text.match(/\s+|[A-Za-z0-9’'\-]+|[^\sA-Za-z0-9’'\-]+/g) || []).map((raw) =>
    /^\s/.test(raw) ? { raw, space: true, word: false } : { raw, word: /[A-Za-z]/.test(raw) });
}
function normalizeText(t) {
  // satır sonlarını koru, satır içi fazla boşlukları sadeleştir
  return String(t).split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function sentenceAround(text, phrase) {
  if (!phrase || phrase === text) return text;
  const sentences = text.split(/(?<=[.!?…])\s+|\n+/);
  const hit = sentences.find((s) => s.toLowerCase().includes(phrase.toLowerCase()));
  return (hit || text).trim();
}
function highlight(context, term, asBlank = false) {
  const safe = esc(context);
  if (!term || normalizeText(term) === normalizeText(context)) return safe;
  const re = new RegExp(esc(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return re.test(safe)
    ? safe.replace(re, (m) => (asBlank ? '<span class="blank">&nbsp;</span>' : `<mark>${m}</mark>`))
    : safe;
}

/* ---------- ses ---------- */
function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = 0.92;
  const v = speechSynthesis.getVoices().find((x) => /^en[-_]US/i.test(x.lang)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

/* ---------- görünümler ---------- */
let currentView = 'read';
const TITLES = { review: 'Review', read: 'Read', add: 'Add', list: 'Cards', settings: 'Settings', reader: '' };
function show(view) {
  currentView = view;
  endSelect();
  hideCard();
  document.body.classList.remove('reviewing');
  $('#clipBanner').hidden = true; // pano önerisi yalnızca göründüğü ekranda kalır
  $$('.view').forEach((v) => (v.hidden = v.id !== 'view-' + view));
  $$('.tabs button').forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle('active', on);
    on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  });
  $('#title').textContent = TITLES[view];
  document.body.classList.toggle('reading', view === 'reader');
  if (view !== 'reader') importSeq++; // yüklenirken çıkıldı: yazı kaydedilir ama ekranın önüne geçmez
  $('#searchBtn').hidden = view !== 'list';
  $('.top-acts').hidden = view !== 'list';
  if (view !== 'reader' && typeof closeSheet === 'function') { closeSheet(); stopReadAloud(); bookSavePos(); }
  if (view === 'read') { setReadPane(readReturn || 'lib'); readReturn = null; renderDiscover(); renderLibrary().then(drawDiscList); }
  if (view === 'review') { reviewState.done = 0; reviewState.last = null; renderReview(); if (reviewState.card) onBack('review', () => show('read')); if (!articles.length) loadArticles().then(() => { if (articles.length && currentView === 'review' && !reviewState.revealed) renderReview(); }); } // yazılar: kartın fotoğrafı için
  if (view === 'list') { renderList(); if (!articles.length) loadArticles().then(() => { if (articles.length && currentView === 'list') renderList(); }); }
  if (view === 'settings') { renderSettings(); renderSourceSettings(); renderSvcLog(); }
  if (view === 'add') renderTokens();
  if (view !== 'review') offBack('review');
  closePanels();
  syncBarColor();
}

// Oku ekranı: Kütüphanem / Keşfet. Keşfet'ten açılan yazıdan geri dönünce Keşfet'te kalınır.
let readReturn = null;
function setReadPane(p) {
  endSelect();
  $('#paneLib').hidden = $('#readTop').hidden = p !== 'lib';
  $('#paneDisc').hidden = p !== 'disc';
  $('#paneLibBtn').setAttribute('aria-selected', p === 'lib');
  $('#paneDiscBtn').setAttribute('aria-selected', p === 'disc');
  if (p === 'disc') markDiscSeen();
}

function dueCards() {
  const t = now();
  return cards.filter((c) => c.status === 'ready' && c.srs.due <= t).sort((a, b) => a.srs.due - b.srs.due);
}
function refreshBadges() {
  const n = dueCards().length;
  const b = $('#dueBadge');
  b.hidden = n === 0;
  b.textContent = n > 99 ? '99+' : n;
}

/* ----- Ekle / Yakala ----- */
const addState = { fromShare: false, source: '', selected: new Set(), tokens: [] };

function renderTokens() {
  const text = $('#addText').value;
  addState.tokens = tokenize(text);
  for (const i of [...addState.selected]) if (!addState.tokens[i]?.word) addState.selected.delete(i);
  const body = addState.tokens.map((t, i) => (t.word
    ? `<span class="w${addState.selected.has(i) ? ' on' : ''}" data-i="${i}">${esc(t.raw)}</span>`
    : esc(t.raw))).join('');
  const hasWords = addState.tokens.some((t) => t.word);
  // metin bir kez görünür: yazarken kutu, sonra dokunulabilir kelimeler ("Düzenle" kutuyu geri açar)
  const editing = !hasWords || addState.editing;
  const box = $('#tokens');
  box.hidden = editing;
  box.innerHTML = editing ? '' : addState.tweet ? tweetHTML(addState.tweet, body) : `<div class="plainpost">${body}</div>`;
  $('#addText').hidden = !editing;
  $('#addOpen').hidden = hasWords; // link ve kitap yalnız kutu boşken
  if (hasWords) $('.lib-add').classList.remove('open');
  $('#editTextBtn').hidden = editing;
  $('#clearSelBtn').hidden = !addState.selected.size;
  $('#addHint').textContent = editing
    ? ''
    : 'Tap the word you want to learn. For a phrase, tap its first and last words.';
  const tgt = $('#targetPreview');
  if (addState.selected.size) { tgt.textContent = currentTarget(); tgt.classList.remove('all'); }
  else { tgt.textContent = hasWords ? `Whole text · ${plural(wordCount(text), 'word')}` : ''; tgt.classList.add('all'); }
  // seçilen kelimenin Oxford bilgisi, kart listesindeki kutuyla aynı
  const ox = addState.selected.size ? oxOfCard({ term: currentTarget() }) : null;
  $('.target').hidden = !hasWords;
  $('#targetLv').hidden = !ox;
  $('#targetLv').className = 'lvt L' + (ox ? ox.rows[0].level : 0);
  $('#targetLv').textContent = ox ? LEVELS[ox.rows[0].level] : '';
  $('#targetOx').innerHTML = oxCardText(ox, true);
  $('#saveBtn').classList.toggle('dim', !hasWords);
  $('#saveBtn').textContent = addState.selected.size || !hasWords ? 'Save' : 'Save whole text';
  $('#toReaderBtn').hidden = !!addState.tweet || wordCount(text) < 60;
}
function currentTarget() {
  const text = $('#addText').value.trim();
  if (!addState.selected.size) return normalizeText(text);
  const idx = [...addState.selected].sort((a, b) => a - b);
  // ilk ve son seçili kelime arası (aradaki her şey dahil) — kalıp seçmek için iki uca dokunmak yeter
  return normalizeText(addState.tokens.slice(idx[0], idx[idx.length - 1] + 1).map((t) => t.raw).join(''));
}

/* ---------- X gönderisi görünümü ---------- */
function tweetDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · ' +
    d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
}
function tweetHTML(t, bodyHTML) {
  const initial = esc((t.name || t.handle || '?').trim()[0] || '?');
  const avatar = t.avatar
    ? `<img class="tw-av" src="${esc(t.avatar)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'tw-av tw-av-f',textContent:'${initial}'}))">`
    : `<div class="tw-av tw-av-f">${initial}</div>`;
  const photos = (t.photos || []).slice(0, 4);
  return `<article class="tw">
    <header class="tw-head">${avatar}
      <div class="tw-id"><div class="tw-name">${esc(t.name || t.handle || 'X')}</div>
      ${t.handle ? `<div class="tw-handle">@${esc(t.handle)}</div>` : ''}</div>
      <span class="tw-x" aria-hidden="true">𝕏</span>
    </header>
    <div class="tw-text">${bodyHTML}</div>
    ${photos.length ? `<div class="tw-media n${photos.length}">${photos.map((u) => `<img src="${esc(u)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">`).join('')}</div>` : ''}
    <footer class="tw-foot"><span class="tw-when">${esc(tweetDate(t.date))}</span>${t.url ? `<i class="tw-dot"> · </i><a href="${esc(t.url)}" target="_blank" rel="noopener">Open on X ${icon('external', 14)}</a>` : ''}</footer>
  </article>`;
}

async function onSave() {
  const text = $('#addText').value.trim();
  if (!text) return toast('Add some text first');
  const term = currentTarget();
  const context = sentenceAround(cleanShared(text), term);
  const dup = cards.find((c) => c.term.toLowerCase() === term.toLowerCase());
  if (dup) {
    dup.srs.due = Math.min(dup.srs.due, now()); // tekrar karşılaştın → öne al
    dup.seen = (dup.seen || 1) + 1;
    await saveCard(dup);
    toast('Already in your cards. Moved up for review');
  } else {
    const card = {
      id: uid(), term, context, source: addState.source || '', tweet: addState.tweet || null,
      createdAt: now(), status: 'pending', ai: null, error: null, seen: 1, srs: SRS.fresh()
    };
    store.set('lastClip', cleanShared(text || term)); // az önce kaydedilen metni panodan tekrar önerme
    await saveCard(card);
    toast(settings.apiKey ? 'Saved. Preparing the card…' : 'Saved. Add an API key in Settings to get the card');
  }
  const wasShare = addState.fromShare;
  resetAdd();
  refreshBadges();
  enrichPending();
  if (wasShare && settings.closeAfterSave) {
    // AI isteği bitmeden kapanmasın diye kısa bekle; kapanmazsa sorun yok, sonraki açılışta tamamlanır
    setTimeout(() => { window.close(); }, 1800);
  }
}
function resetAdd() {
  $('#addText').value = '';
  addState.selected.clear();
  addState.source = '';
  addState.fromShare = false;
  addState.tweet = null;
  addState.editing = false;
  $('#sourceLine').hidden = true;
  renderTokens();
}

/* ----- Tekrar ----- */
const reviewState = { card: null, revealed: false, mode: 'card', done: 0, last: null };
// kelimeyi gördüğün yazının ya da tweet'in fotoğrafı (kitap kapağı sayılmaz)
function cardPhoto(c) {
  const a = c.article?.id && articles.find((x) => x.id === c.article.id);
  return (a && a.kind !== 'book' && a.image) || c.tweet?.photos?.[0] || '';
}
const termClass = (t) => (t.length > 60 ? ' long' : t.length > 12 ? ' mid' : '');
const longestWord = (t) => Math.max(4, ...String(t).split(/\s+/).map((w) => w.length)); // en uzun kelime satıra sığsın, ortadan bölünmesin

function pickMode(c) {
  const canCloze = c.ai && c.ai.type !== 'sentence' && c.context && c.context.length > c.term.length + 8 &&
    c.context.toLowerCase().includes(c.term.toLowerCase());
  return canCloze && c.srs.reps >= 1 && Math.random() < 0.5 ? 'cloze' : 'card';
}

// kart geçişi: yeni kart yandan gelir; "Göster"de fotoğraf küçülürken metin yukarı kayar, cevap belirir
function reviewMotion(kind, before) {
  const kids = [...document.querySelectorAll('#reviewArea :is(.rv-top, .rv-main) > *')];
  if (kind === 'show') {
    const photo = $('#reviewArea .rv-photo');
    if (photo) motion(photo, { height: '48dvh' }, { duration: 360 });
    kids.forEach((k, i) => (i < before
      ? (photo ? motion(k, { translate: '0 14dvh' }, { duration: 360 }) : 0)
      : motion(k, { opacity: 0, translate: '0 28px' }, { duration: 340, delay: 60 + Math.min(i - before, 4) * 35 })));
    return;
  }
  const x = kind === 'undo' ? '-36px 0' : '36px 0';
  kids.forEach((k, i) => motion(k, { opacity: 0, translate: x }, { delay: Math.min(i, 4) * 25 }));
  motion($('#reviewArea .rv-photo img'), { opacity: 0, scale: 1.06 }, { duration: 420 });
  motion($('#reviewArea .rv-prog span'), { width: before }, { duration: 420 });
  motion($('#reviewArea .empty'), { opacity: 0, scale: .94 }, { duration: 360 });
}
function renderReview() {
  const due = dueCards();
  const pending = cards.filter((c) => c.status === 'pending').length;
  const learned = cards.filter((c) => c.srs.interval >= 21).length;
  $('#reviewStats').innerHTML = `<span><b>${cards.length}</b> total</span><span><b>${learned}</b> learned</span>`;
  const area = $('#reviewArea');

  if (!reviewState.card || !due.includes(reviewState.card)) {
    reviewState.card = due[0] || null;
    reviewState.revealed = false;
    if (reviewState.card) reviewState.mode = pickMode(reviewState.card);
  }
  const c = reviewState.card;
  document.body.classList.toggle('reviewing', !!c);
  $('#reviewStats').hidden = !!c || !cards.length; // sayılar yalnız tekrar bitince; hiç kart yokken sıfır gösterme
  if (!c) {
    const next = cards.filter((x) => x.status === 'ready').sort((a, b) => a.srs.due - b.srs.due)[0];
    area.innerHTML = cards.length
      ? emptyHTML({ ico: 'done', title: 'All done for now', action: actionHTML({ label: 'Back to reading', ico: 'read', id: 'emptyRead' }), text: (next ? `Next card ${esc(fmtDue(next.srs.due))}.` : 'No cards to review.') +
          (pending ? ` ${plural(pending, 'card')} waiting for AI${settings.apiKey ? '' : ' (no API key)'}.` : '') })
      : emptyHTML({ ico: 'cards', title: 'No cards yet', text: 'Select text on X or in the browser → Share → <b>Lens</b>. Words you save line up here for review.',
          action: actionHTML({ label: 'Add text', ico: 'plus', id: 'emptyAdd' }) });
    return;
  }

  const a = c.ai || {};
  const wholeTweet = c.tweet && normalizeText(c.term) === normalizeText(c.tweet.text);
  const kind = `<div class="mode">${oxCardText(oxOfCard(c)) || (isPhrase(c) ? esc(typeLabel(a.type)) : '')}</div>`; // terimin altında: Oxford satırı, listede yoksa türü
  const cloze = reviewState.mode === 'cloze', open = reviewState.revealed;
  const termHTML = (say) => `<div class="term${termClass(c.term)}" style="--n:${longestWord(c.term)}"><div>${esc(c.term)}${a.ipa ? `<span class="ipa">${esc(a.ipa)}</span>` : ''}</div>
      <button class="speak" data-speak="${esc(say)}" aria-label="Read aloud">${icon('speak', 20)}</button></div>${kind}`;
  // üstte sorulan şey (kelime ya da "Boşluğu doldur" + ipucu), gövdede cümle ve cevap
  const head = cloze && !open ? `<div class="rv-ask">Fill in the blank</div><div class="mode">Hint: ${esc(a.meaning_tr)}</div>`
    : wholeTweet ? `<div class="rv-ask">What does it mean?</div>` : termHTML(cloze ? c.context : c.term);
  const text = c.tweet
    ? tweetHTML(c.tweet, highlight(c.tweet.text, c.term, cloze && !open)) + (wholeTweet ? `<button class="speak with-label" data-speak="${esc(c.term)}">${icon('speak', 18)}<span>Listen</span></button>` : '')
    : cloze || (c.context && c.context !== c.term) ? `<div class="ctx">${highlight(c.context, c.term, cloze && !open)}</div>` : '';
  const foot = open ? `<div class="rv-foot"><div class="grades glass">
      ${['Again', 'Hard', 'Good', 'Easy'].map((l, g) => `<button class="g${g}" data-grade="${g}">${l}<small>${SRS.label(c.srs, g)}</small></button>`).join('')}
    </div></div>` : `<div class="rv-foot"><button id="revealBtn" class="primary block-btn glass">Show answer</button></div>`;

  const photo = cardPhoto(c), total = reviewState.done + due.length;
  // üst bölüm açık kartın kuruluşunda ama hep turuncu (MME'nin seçimi); fotoğraf varsa fotoğraf kalır
  area.innerHTML = `${photo ? `<div class="rv-amb"><img src="${esc(photo)}" alt="" referrerpolicy="no-referrer"></div><div class="rv-photo${reviewState.revealed ? ' small' : ''}"><img src="${esc(photo)}" alt="" referrerpolicy="no-referrer" onerror="document.querySelector('#reviewArea .card').classList.remove('photo'); document.querySelector('.rv-amb')?.remove(); this.parentNode.remove()"></div>` : ''}
    <div class="rv-bar"><button class="icon-btn glass" id="rvClose" aria-label="Close review">${icon('close', 24)}</button>
      <div class="rv-prog"><span style="width:${Math.round(reviewState.done / total * 100)}%"></span></div><span>${reviewState.done + 1} / ${total}</span>
      ${reviewState.last ? `<button class="icon-btn glass" id="rvUndo" aria-label="Undo last rating">${icon('review', 21)}</button>` : ''}</div>
    <div class="card${photo ? ' photo' : ''}${reviewState.revealed ? ' open' : ''}"><header class="rv-top">${head}</header><div class="rv-main">${text}${open ? detailHTML(c) : ""}</div><div class="rv-gap"></div>${foot}</div>`;
  window.scrollTo(0, 0);
  rvTone();
  if (settings.autoSpeak && !reviewState.revealed && reviewState.mode === 'card') speak(c.term);
}

const rvTone = () => $('.rv-bar')?.classList.toggle('on', scrollY > 24); // kaydırınca üst çubuk dolu

function detailHTML(c) { // tekrar ekranının cevabı: açık kartla aynı parçalar
  return `<div class="reveal">${meaningHTML(c)}</div>
    ${examplesHTML(c, true)}
    ${sightingsHTML(c)}
    ${c.source && !c.tweet ? `<a class="src-link" href="${esc(c.source)}" target="_blank" rel="noopener">${c.article ? icon('article', 14) + `<span>${esc(c.article.title)} · ${esc(c.article.site)}</span>` : '<span>Go to source</span>'}${icon('external', 12)}</a>` : c.article && !c.tweet ? `<span class="src-link">${icon('book', 14)}<span>${esc(c.article.title)} · ${esc(c.article.site)}</span></span>` : ''}`;
}

// Kartlar ekranında "Türkçe anlamı göster" ile açılan kısım: yalnız anlam/açıklama (örnekler ve geçtiği yerler ayrı)
function meaningHTML(c) {
  const a = c.ai || {};
  return `<div class="m-head"><div class="meaning">${esc(a.meaning_tr)}</div>${a.pos ? `<span class="pos-pill">${esc(posEn(a.pos))}</span>` : ''}</div>
    ${a.explanation_tr ? `<p class="m-exp">${esc(a.explanation_tr)}</p>` : ''}
    ${a.context_tr && c.context !== c.term ? `<div class="m-sub"><div class="sec-h"><span>In this sentence</span></div><p>${esc(a.context_tr)}</p></div>` : ''}
    ${(a.key_phrases || []).length ? `<div class="m-sub"><div class="sec-h"><span>Key phrases</span></div>${a.key_phrases.map((k) => `<p><b>${esc(k.en)}</b> — ${esc(k.tr)}</p>`).join('')}</div>` : ''}
    ${(a.synonyms || []).length ? `<div class="chips">${a.synonyms.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>` : ''}`;
}
function examplesHTML(c, open = openReveal.has(c.id)) {
  const ex = c.ai?.examples || [];
  if (!ex.length) return '';
  return `<section class="sec exs"><div class="sec-h"><span>Examples</span>${open ? '' : '<small>Tap for Turkish</small>'}</div>
    <div class="cv-box">${ex.map((x, i) => { const on = open || openEx.has(c.id + ':' + i); return `<div class="ex2${on ? ' on' : ''}">
      <button class="ex-en" data-act="ex" data-id="${esc(c.id)}" data-i="${i}" aria-expanded="${on}">${esc(x.en)}</button>
      <button class="speak" data-speak="${esc(x.en)}" aria-label="Read aloud">${icon('speak', 16)}</button>
      ${on && x.tr ? `<div class="ex-tr">${esc(x.tr)}</div>` : ''}</div>`; }).join('')}</div>
  </section>`;
}
// metinde kartın geçtiği her yeri işaretle: kelime çekimleriyle (compromise → compromises), kalıp olduğu gibi
function markAll(text, term) {
  const t = normalizeText(term).toLowerCase();
  if (!t || t === normalizeText(text).toLowerCase()) return esc(text);
  if (/\s/.test(t)) {
    const re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi');
    let out = '', i = 0;
    for (const m of text.matchAll(re)) { out += esc(text.slice(i, m.index)) + `<mark>${esc(m[0])}</mark>`; i = m.index + m[0].length; }
    return out + esc(text.slice(i));
  }
  let out = '', i = 0;
  for (const m of text.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
    const lw = normWord(m[0]);
    if (lw !== t && !lemmaCandidates(lw).includes(t)) continue;
    out += esc(text.slice(i, m.index)) + `<mark>${esc(m[0])}</mark>`; i = m.index + m[0].length;
  }
  return i ? out + esc(text.slice(i)) : highlight(text, term);
}
function sourceHTML(c) {
  const body = c.tweet ? tweetHTML(c.tweet, markAll(c.tweet.text, c.term)) : c.context && c.context !== c.term ? `<div class="ctx">${markAll(c.context, c.term)}</div>` : '';
  const link = !c.tweet && c.source ? `<a class="src-link" href="${esc(c.source)}" target="_blank" rel="noopener">${c.article ? icon('article', 14) + `<span>${esc(c.article.title)} · ${esc(c.article.site)}</span>` : `<span>${esc(hostOf(c.source) || 'Go to source')}</span>`}${icon('external', 12)}</a>`
    : !c.tweet && c.article ? `<span class="src-link">${icon('book', 14)}<span>${esc(c.article.title)} · ${esc(c.article.site)}</span></span>` : ''; // kitap: bağlantısız
  return body || link ? `<section class="sec src">${body}${link}</section>` : '';
}

function typeLabel(t) {
  return ({ word: 'Word', phrase: 'Phrase', idiom: 'Idiom', phrasal_verb: 'Phrasal verb', slang: 'Slang', sentence: 'Sentence' })[t] || 'Card';
}
// kartın eklenme zamanı: bugün/dün, bu yıl "29 Oct", daha eskisi "29 Oct 2025"
function fmtAdded(ts) {
  if (!ts) return '';
  const d = new Date(ts), n = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / DAY);
  if (diff === 0) return 'Today ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', d.getFullYear() === n.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtDue(ts) {
  const d = ts - now();
  if (d <= 0) return 'now';
  if (d < 3600000) return 'in ' + Math.ceil(d / 60000) + ' min';
  if (d < DAY) return 'in ' + plural(Math.round(d / 3600000), 'hour');
  return 'in ' + plural(Math.round(d / DAY), 'day');
}

async function grade(g) {
  const c = reviewState.card;
  if (!c) return;
  reviewState.last = { id: c.id, srs: { ...c.srs }, lastReviewed: c.lastReviewed };
  reviewState.done++;
  c.srs = SRS.next(c.srs, g);
  c.lastReviewed = now();
  await saveCard(c);
  reviewState.card = null;
  refreshBadges();
  const w = $('#reviewArea .rv-prog span')?.style.width || '0%';
  renderReview();
  if (!reviewState.card) offBack('review');
  reviewMotion('next', w);
}

async function undoGrade() {
  const l = reviewState.last, c = l && cards.find((x) => x.id === l.id);
  reviewState.last = null;
  if (!c) return renderReview();
  c.srs = l.srs;
  c.lastReviewed = l.lastReviewed;
  await saveCard(c);
  reviewState.done = Math.max(0, reviewState.done - 1);
  Object.assign(reviewState, { card: c, revealed: false, mode: 'card' });
  refreshBadges();
  const w = $('#reviewArea .rv-prog span')?.style.width || '100%';
  renderReview();
  onBack('review', () => show('read'));
  reviewMotion('undo', w);
}

/* ----- Kartlar listesi ----- */
let openCard = null; // tam ekran açık kartın id'si
let levelFilter = 'all'; // all | 1…5 (A1…C1) | ph (kalıplar)
const openDicts = new Set();
const openReveal = new Set(); // anlamı açılmış kartlar; kart kapanınca sıfırlanır (kendini yoklamak için)
const openEx = new Set(); // Türkçesi açılmış örnekler (kartId:sıra)
const openMore = new Set(); // tüm geçtiği yerleri gösterilen kartlar
const LEVEL_CHIPS = [['all', 'All'], ['5', 'C1'], ['4', 'B2'], ['3', 'B1'], ['2', 'A2'], ['1', 'A1'], ['ph', 'Phrases']];
const isPhrase = (c) => ['phrase', 'idiom', 'phrasal_verb'].includes(c.ai?.type) || (/\s/.test(c.term.trim()) && c.ai?.type !== 'sentence' && wordCount(c.term) < 7);
// listede kelimenin altındaki tek satır: kaydedildiği cümle; kelime satıra sığmayacak kadar sondaysa cümle ona yakın başlar
function rowSentence(c) {
  const term = normalizeText(c.term), all = normalizeText(c.context || '');
  if (!all || all === term) return '';
  const s = sentenceAround(all, term).replace(URL_RE, '').replace(/\s+/g, ' ').trim();
  const end = s.toLowerCase().indexOf(term.toLowerCase()) + term.length;
  const cut = end > 32 ? s.indexOf(' ', end - 28) + 1 : 0;
  return cut > 0 && cut <= end - term.length ? '… ' + s.slice(cut) : s;
}
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  if (q) $('#view-list').classList.add('searching');
  $('#levelBar').innerHTML = LEVEL_CHIPS.map(([k, l]) => `<button class="chip${+k ? ' L' + k : k === 'ph' ? ' LP' : ''}${levelFilter === k ? ' on' : ''}" data-lv="${k}" aria-pressed="${levelFilter === k}">${l}</button>`).join('');
  const lv = +levelFilter || 0;
  const list = cards
    .filter((c) => !q || c.term.toLowerCase().includes(q) || (c.ai?.meaning_tr || '').toLowerCase().includes(q) || (c.context || '').toLowerCase().includes(q))
    .map((c) => ({ c, ox: oxOfCard(c) }))
    .filter(({ c, ox }) => (lv ? ox?.rows.some((e) => e.level === lv) : levelFilter === 'ph' ? isPhrase(c) : true))
    .sort((a, b) => b.c.createdAt - a.c.createdAt);
  const pending = cards.filter((c) => c.status === 'pending');
  const bar = $('#pendingBar');
  bar.hidden = !pending.length;
  bar.innerHTML = pending.length
    ? `<span>${plural(pending.length, 'card')} waiting for AI${pending[0].error ? ` · ${esc(pending[0].error.slice(0, 80))}` : ''}</span><button class="ghost sm" id="retryBtn">Try again</button>`
    : '';
  $('#cardList').innerHTML = list.length ? list.map(({ c, ox }) => {
    const level = ox && (lv || ox.rows[0].level); // süzgeç açıkken kutu o seviyeyi gösterir (close: A1 v. · B2 n.)
    const meta = [oxCardText(ox, true), c.status !== 'ready' ? '<span class="tag-pending">waiting for AI</span>' : c.ai.basic ? '<span class="tag-pending">basic</span>' : ''].filter(Boolean).join(' · ');
    const cls = level ? 'L' + level : isPhrase(c) ? 'LP' : 'L0';
    return `<li class="item ${cls}${sel.ids.has(c.id) ? ' sel' : ''}" data-id="${c.id}">
      <button class="head" data-toggle="${c.id}">
        <span class="lvt">${level ? LEVELS[level] : isPhrase(c) ? '<em>Phrase</em>' : c.ai?.type === 'sentence' ? icon('article', 21) : 'Aa'}</span>
        <span class="t">${esc(c.term)}</span><span class="m">${meta}</span><span class="s">${highlight(rowSentence(c), normalizeText(c.term))}</span>
      </button>
    </li>`;
  }).join('') : q
    ? emptyHTML({ ico: 'cards', title: 'No matching cards', text: `None of your cards contain “${esc(q)}”.` })
    : cards.length ? emptyHTML({ ico: 'cards', title: levelFilter === 'ph' ? 'No phrases yet' : `No ${LEVELS[lv]} cards`, text: 'Try another level.' })
    : emptyHTML({ ico: 'cards', title: 'No cards yet', text: 'Words and phrases you save are listed here.', action: actionHTML({ label: 'Add text', ico: 'plus', id: 'emptyAdd' }) });
  if (openCard) renderCard();
}

/* ----- açık kart: tam ekran ----- */
function renderCard() {
  const c = cards.find((x) => x.id === openCard);
  if (!c) return hideCard();
  const box = $('#cardView'), top = box.scrollTop;
  const foc = box.contains(document.activeElement) && document.activeElement.dataset.act;
  const ox = oxOfCard(c), n = c.term.length, shown = openReveal.has(c.id), dict = openDicts.has(c.id);
  box.className = 'cv L' + (ox ? ox.rows[0].level : isPhrase(c) ? 'P' : 0) + (c.tweet && normalizeText(c.term) === normalizeText(c.tweet.text) ? ' whole' : '');
  box.innerHTML = `
    <div class="cv-bar"><button class="icon-btn glass" id="cvBack" aria-label="Back to cards">${icon('back', 24)}</button><b class="cv-mini">${esc(c.term)}</b></div>
    <header class="cv-top"><span class="cv-date">${esc(fmtAdded(c.createdAt))}</span>
      <h1 style="--n:${longestWord(c.term)}"${n > 60 ? ' class="x"' : n > 22 ? ' class="s"' : n > 10 ? ' class="m"' : ''}>${esc(c.term)}</h1>
      <div class="cv-ox">${oxCardText(ox)}</div>
    </header>
    <div class="cv-main">
      ${sourceHTML(c)}
      ${c.status !== 'ready' ? '<div class="sub">Preparing the meaning…</div>' : shown ? `<div class="reveal">${meaningHTML(c)}</div>` : ''}
      ${sightingsHTML(c, openMore.has(c.id))}
      ${c.status === 'ready' ? examplesHTML(c) : ''}
      ${dict ? `<div class="dict-box">${dictPanelHTML(c.term)}</div>` : ''}
      <div class="cv-tools">
        <button class="foot-btn" data-act="regen" data-id="${c.id}">${icon('sparkle', 18)}<span>Redo with AI</span></button>
        <button class="foot-btn del" data-act="del" data-id="${c.id}">${icon('trash', 18)}<span>Delete card</span></button>
      </div>
    </div>
    <div class="cv-foot">
      ${c.status === 'ready' ? `<button class="reveal-btn glass${shown ? ' open' : ''}" data-act="reveal" data-id="${c.id}" aria-expanded="${shown}">${icon('eye', 22)}<span>${shown ? 'Hide Turkish' : 'Show Turkish'}</span></button>` : '<span></span>'}
      <button class="glass" data-speak="${esc(c.term)}" aria-label="Read aloud">${icon('speak', 22)}</button>
      <button class="glass${dict ? ' on' : ''}" data-act="dict" data-id="${c.id}" aria-label="Dictionary" aria-pressed="${dict}">${icon('dict', 22)}</button>
    </div>`;
  box.scrollTop = top;
  if (foc) box.querySelector(`[data-act="${foc}"]`)?.focus({ preventScroll: true });
}
function showCard(id) {
  openCard = id;
  $('#cardView').hidden = false;
  document.body.classList.add('card-open');
  renderCard();
  $('#cardView').scrollTop = 0;
  $('#cvBack').focus({ preventScroll: true });
  syncBarColor();
}
// kart, listedeki renkli kutusundan büyüyerek açılır, kapanınca oraya döner (hareketin kendisi CSS'te)
function cardFrom(id) {
  const r = document.querySelector(`#cardList [data-id="${id}"] .lvt`)?.getBoundingClientRect();
  const st = $('#cardView').style;
  st.setProperty('--cx', Math.round(r?.left ?? 16) + 'px');
  st.setProperty('--cy', Math.round(r ? Math.min(Math.max(r.top, 0), innerHeight - 60) : innerHeight * .4) + 'px');
}
function openCardView(id) {
  history.pushState({ card: id }, '');
  cardFrom(id);
  showCard(id);
  if (settings.autoSpeak) speak(cards.find((c) => c.id === id)?.term || '');
}
function closeCardView() { if (history.state?.card) history.back(); else hideCard(); } // popstate → hideCard
function hideCard() {
  if (!openCard) return;
  const id = openCard;
  openCard = null;
  if (currentView !== 'list') $('#cardView').classList.add('quick'); // başka ekrana geçiliyor: kutuya dönme
  $('#cardView').scrollTop = 0; // kutuya renkli üst kısmıyla dönsün
  $('#cardView').hidden = true;
  $('#cardView').style.translate = $('#cardView').style.borderRadius = ''; // aşağı çekerek kapatıldıysa bırakıldığı yerden kutuya döner
  document.body.classList.remove('card-open');
  // kart kapanınca anlam yine gizlenir
  openReveal.delete(id); openMore.delete(id); openDicts.delete(id);
  for (const k of [...openEx]) if (k.startsWith(id + ':')) openEx.delete(k);
  if (currentView !== 'list') return;
  renderList();
  syncBarColor();
  document.querySelector(`#cardList [data-toggle="${id}"]`)?.focus({ preventScroll: true });
}
async function delCards(ids) {
  const gone = cards.filter((c) => ids.includes(c.id));
  for (const id of ids) await DB.del(id);
  cards = cards.filter((c) => !ids.includes(c.id));
  refreshBadges();
  return async () => { // "Geri al"
    for (const c of gone) await DB.put(c);
    cards.push(...gone.filter((g) => !cards.some((c) => c.id === g.id)));
    refreshBadges();
    if (currentView === 'list') renderList();
  };
}

/* ----- basılı tutunca seçme ve silme (kartlar ve kütüphane) ----- */
const sel = { ids: new Set(), opt: null };
function bindHold(box, itemSel, idOf, opt) {
  let timer = null, x = 0, y = 0, held = false;
  const stop = () => { clearTimeout(timer); timer = null; };
  box.addEventListener('pointerdown', (e) => {
    const it = e.target.closest(itemSel);
    held = false;
    stop();
    if (!it || sel.opt || e.button > 0) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => { held = true; navigator.vibrate?.(15); toggleSelect(idOf(it), opt); }, 450);
  });
  box.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) box.addEventListener(t, stop);
  box.addEventListener('contextmenu', (e) => { if (e.target.closest(itemSel)) e.preventDefault(); });
  // seçim açıkken dokunuş açmaz, seçer; parmağı kaldırınca gelen ilk tık yok sayılır
  box.addEventListener('click', (e) => {
    const it = e.target.closest(itemSel);
    if (!it || (!held && !sel.opt)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (held) { held = false; return; }
    toggleSelect(idOf(it), opt);
  }, true);
}
function toggleSelect(id, opt) {
  sel.opt = opt;
  sel.ids.has(id) ? sel.ids.delete(id) : sel.ids.add(id);
  if (!sel.ids.size) endSelect();
  else {
    document.body.classList.add('selecting');
    onBack('sel', () => { endSelect(); opt.render(); });
    $('#selBar').hidden = false;
    $('#selBar').innerHTML = `<div class="sel-in glass"><span>${plural(sel.ids.size, opt.noun)} selected</span><button data-sel="no">Cancel</button><button class="del" data-sel="del">${icon('trash', 20)}<span>Delete</span></button></div>`;
  }
  opt.render();
}
function endSelect() {
  sel.ids.clear();
  sel.opt = null;
  $('#selBar').hidden = true;
  offBack('sel');
  document.body.classList.remove('selecting');
}

/* ----- Ayarlar ----- */
function renderSettings() {
  $('#apiKey').value = settings.apiKey;
  $('#model').value = settings.model;
  $('#closeAfterSave').checked = settings.closeAfterSave;
  $('#autoSpeak').checked = settings.autoSpeak;
  $('#solidGlass').checked = store.get('solidGlass', false);
  $$('#uiTheme button').forEach((b) => { const on = b.dataset.uiTheme === store.get('uiTheme', UI_DEF); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const ready = cards.filter((c) => c.status === 'ready');
  const reviewedToday = cards.filter((c) => c.lastReviewed && now() - c.lastReviewed < DAY).length;
  $('#statsBox').textContent = `${plural(cards.length, 'card')} · ${ready.length} ready · ${plural(reviewedToday, 'review')} in the last 24 hours`;
}

/* ---------- olaylar ---------- */
function bind() {
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
  $$('.seg-tabs [data-pane]').forEach((b) => b.addEventListener('click', () => { setReadPane(b.dataset.pane); window.scrollTo(0, 0); }));

  $('#addText').addEventListener('input', () => { addState.selected.clear(); addState.editing = true; renderTokens(); });
  // yazma bitince (kutudan çıkınca) dokunulabilir kelimelere geç
  $('#addText').addEventListener('blur', () => { setTimeout(() => { if (addState.editing && $('#addText').value.trim()) { addState.editing = false; renderTokens(); } }, 150); });
  $('#tokens').addEventListener('click', (e) => {
    const b = e.target.closest('.w');
    if (!b) return;
    const i = +b.dataset.i;
    addState.selected.has(i) ? addState.selected.delete(i) : addState.selected.add(i);
    renderTokens();
  });
  $('#editTextBtn').addEventListener('click', () => {
    addState.editing = true;
    renderTokens();
    $('#addText').focus();
  });
  // boş ekranlardaki "Metin ekle"
  document.addEventListener('click', (e) => {
    if (e.target.closest('#emptyAdd')) show('add');
    if (e.target.closest('#emptyRead')) show('read');
    if (e.target.closest('#emptyDisc')) setReadPane('disc');
  });
  $('#addText').addEventListener('change', () => {
    // metin elle değiştiyse artık birebir tweet değil
    if (addState.tweet && normalizeText($('#addText').value) !== normalizeText(addState.tweet.text)) { addState.tweet = null; renderTokens(); }
  });
  $('#clearSelBtn').addEventListener('click', () => { addState.selected.clear(); renderTokens(); });
  $('#pasteBtn').addEventListener('click', pasteFromClipboard);
  $('#clipAdd').addEventListener('click', () => {
    const t = $('#clipBanner').dataset.text || '';
    store.set('lastClip', t);
    $('#clipBanner').hidden = true;
    addState.selected.clear();
    addState.source = '';
    $('#sourceLine').hidden = true;
    show('add');
    $('#addText').value = t;
    renderTokens();
  });
  $('#clipNo').addEventListener('click', () => {
    store.set('lastClip', $('#clipBanner').dataset.text || '');
    $('#clipBanner').hidden = true;
  });
  $('#saveBtn').addEventListener('click', onSave);
  $('#toReaderBtn').addEventListener('click', () => {
    const t = $('#addText').value, src = addState.source;
    resetAdd();
    importTextArticle(t, '', src);
  });
  $('#netTest').addEventListener('click', runNetTest);

  $('#reviewArea').addEventListener('click', (e) => {
    const sp = e.target.closest('[data-speak]');
    if (sp) return speak(sp.dataset.speak);
    if (e.target.closest('#revealBtn')) {
      const n = document.querySelectorAll('#reviewArea :is(.rv-top, .rv-main) > *').length;
      reviewState.revealed = true;
      renderReview();
      reviewMotion('show', n);
      if (settings.autoSpeak) speak(reviewState.card.term);
      return;
    }
    if (e.target.closest('#rvClose')) return show('read');
    if (e.target.closest('#rvUndo')) return undoGrade();
    const g = e.target.closest('[data-grade]');
    if (g) { haptic('tick'); grade(+g.dataset.grade); }
  });

  window.addEventListener('scroll', () => { if (currentView === 'review') rvTone(); }, { passive: true });
  $('#uiTheme').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ui-theme]');
    if (b) { store.set('uiTheme', b.dataset.uiTheme); applyUiTheme(); renderSettings(); }
  });

  $('#search').addEventListener('input', renderList);
  $('#searchBtn').addEventListener('click', () => {
    const on = $('#view-list').classList.toggle('searching');
    $('#searchBtn').setAttribute('aria-expanded', on);
    if (on) $('#search').focus(); else if ($('#search').value) { $('#search').value = ''; renderList(); }
  });
  $('#levelBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lv]');
    if (b) { levelFilter = b.dataset.lv; endSelect(); renderList(); window.scrollTo(0, 0); }
  });
  $('#selBar').addEventListener('click', async (e) => {
    if (e.target.closest('[data-sel=no]')) { const r = sel.opt.render; endSelect(); return r(); }
    if (e.target.closest('[data-sel=del]')) {
      const { opt, ids } = sel, n = ids.size;
      const undo = await opt.del([...ids]);
      endSelect();
      toast(`${plural(n, opt.noun)} deleted`, 6000, { label: 'Undo', fn: undo });
      opt.render();
    }
  });
  // klavye / ekran okuyucu: yazı başlıkları da düğme gibi açılır
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.lib-title, .disc-title')) { e.preventDefault(); e.target.click(); }
  });
  bindHold($('#cardList'), '.item', (el) => el.dataset.id, { noun: 'card', del: delCards, render: renderList });
  $('#cardList').addEventListener('click', (e) => { const h = e.target.closest('[data-toggle]'); if (h) openCardView(h.dataset.toggle); });
  const onList = async (e) => {
    if (e.target.closest('#cvBack')) return closeCardView();
    const sp = e.target.closest('[data-speak]');
    if (sp) return speak(sp.dataset.speak);
    if (e.target.closest('#retryBtn')) {
      if (!settings.apiKey) return toast('Add an API key in Settings first');
      toast('Trying…');
      return enrichPending();
    }
    const dl = e.target.closest('[data-dict]');
    if (dl) { store.set('dictLast', dl.dataset.dict); return; } // bağlantı normal açılır
    const oa = e.target.closest('[data-open-art]');
    if (oa) { e.preventDefault(); return openArticle(oa.dataset.openArt); }
    const act = e.target.closest('[data-act]');
    if (act) {
      const c = cards.find((x) => x.id === act.dataset.id);
      if (!c) return;
      if (act.dataset.act === 'del') {
        toast('Card deleted', 6000, { label: 'Undo', fn: await delCards([c.id]) });
        closeCardView();
      } else if (act.dataset.act === 'reveal') {
        openReveal.has(c.id) ? openReveal.delete(c.id) : openReveal.add(c.id);
      } else if (act.dataset.act === 'ex') {
        const k = c.id + ':' + act.dataset.i;
        openEx.has(k) ? openEx.delete(k) : openEx.add(k);
      } else if (act.dataset.act === 'more') {
        openMore.add(c.id);
      } else if (act.dataset.act === 'dict') {
        openDicts.has(c.id) ? openDicts.delete(c.id) : openDicts.add(c.id);
        renderCard();
        $('#cardView .dict-box')?.scrollIntoView({ block: 'center' });
        return;
      } else if (act.dataset.act === 'regen') {
        c.status = 'pending';
        await saveCard(c);
        toast('Preparing again…');
        enrichPending();
      }
      refreshBadges();
      return renderCard();
    }
  };
  $('#view-list').addEventListener('click', onList);
  $('#cardView').addEventListener('click', onList);
  // gövde geri düğmesinin altına gelince düğmenin camı zemine uyar
  $('#cardView').addEventListener('scroll', () => { const m = $('#cardView .cv-main'); if (m) $('#cardView .cv-bar').classList.toggle('on', m.getBoundingClientRect().top < 44 + safeTop()); }, { passive: true });

  // ayarlar ayrı bir "Kaydet" düğmesi olmadan, değiştikleri anda kaydedilir
  const saveField = (id, fn) => $(id).addEventListener('change', () => { fn(); toast('Saved'); });
  saveField('#apiKey', () => { store.set('apiKey', $('#apiKey').value.trim()); enrichPending(); });
  saveField('#model', () => store.set('model', $('#model').value.trim() || 'gemini-2.5-flash-lite'));
  saveField('#closeAfterSave', () => store.set('closeAfterSave', $('#closeAfterSave').checked));
  $('#solidGlass').addEventListener('change', () => { store.set('solidGlass', $('#solidGlass').checked); applyGlass(); });
  saveField('#autoSpeak', () => store.set('autoSpeak', $('#autoSpeak').checked));
  $('#testKey').addEventListener('click', async () => {
    store.set('apiKey', $('#apiKey').value.trim());
    store.set('model', $('#model').value.trim() || 'gemini-2.5-flash-lite');
    toast('Testing…', 5000);
    try {
      const r = await askGemini('give up', 'Never give up on your side project.');
      toast('The key works (' + store.get('lastModel', '') + '): "give up" = ' + r.meaning_tr, 4000);
    } catch (e) {
      toast(friendlyGeminiError(e), 6000);
    }
  });

  bindBackup();

  window.addEventListener('online', () => { $('#netBadge').hidden = true; enrichPending(); });
  window.addEventListener('offline', () => { $('#netBadge').hidden = false; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { refreshBadges(); if (currentView === 'review') renderReview(); enrichPending(); checkClipboard(); }
  });
}

async function pasteFromClipboard() {
  try {
    const t = await navigator.clipboard.readText();
    if (!t) return toast('The clipboard is empty');
    $('#addText').value = cleanShared(t);
    store.set('lastClip', cleanShared(t));
    $('#clipBanner').hidden = true;
    addState.selected.clear();
    renderTokens();
  } catch {
    toast('Can’t access the clipboard. Press and hold the text box to paste');
    $('#addText').focus();
  }
}

/* ---------- X (Twitter) linkinden tweet metni ---------- */
async function fetchJSON(url, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}
function oembedJSONP(tweetUrl, ms = 7000) {
  return new Promise((res, rej) => {
    const cb = '__lens_cb' + Date.now();
    const s = document.createElement('script');
    const done = (fn, v) => { clearTimeout(timer); delete window[cb]; s.remove(); fn(v); };
    const timer = setTimeout(() => done(rej, new Error('timeout')), ms);
    window[cb] = (d) => done(res, d);
    s.onerror = () => done(rej, new Error('oembed'));
    s.src = `https://publish.twitter.com/oembed?omit_script=1&dnt=1&callback=${cb}&url=${encodeURIComponent(tweetUrl.replace('x.com', 'twitter.com'))}`;
    document.head.appendChild(s);
  });
}
async function getTweetText(tweetUrl, id) {
  const tries = [
    ['fxtwitter', async () => {
      const t = (await fetchJSON(`https://api.fxtwitter.com/status/${id}`)).tweet;
      return t && {
        text: t.raw_text?.text || t.text, name: t.author?.name, handle: t.author?.screen_name,
        avatar: t.author?.avatar_url, date: (t.created_timestamp || 0) * 1000 || Date.parse(t.created_at) || 0,
        photos: [...(t.media?.photos || []).map((m) => m.url), ...(t.media?.videos || []).map((m) => m.thumbnail_url)].filter(Boolean),
        url: t.url || tweetUrl
      };
    }],
    ['vxtwitter', async () => {
      const t = await fetchJSON(`https://api.vxtwitter.com/Twitter/status/${id}`);
      return t && {
        text: t.text, name: t.user_name, handle: t.user_screen_name, avatar: t.user_profile_image_url,
        date: (t.date_epoch || 0) * 1000, url: t.tweetURL || tweetUrl,
        photos: (t.media_extended || []).map((m) => (m.type === 'image' ? m.url : m.thumbnail_url)).filter(Boolean)
      };
    }],
    ['oembed', async () => {
      const d = await oembedJSONP(tweetUrl);
      const div = document.createElement('div');
      div.innerHTML = d.html || '';
      const p = div.querySelector('p');
      if (p) p.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
      return { text: p?.textContent, name: d.author_name, handle: (d.author_url || '').split('/').pop(), url: tweetUrl, photos: [] };
    }]
  ];
  const errs = [];
  for (const [name, fn] of tries) {
    try {
      const tw = await fn();
      const txt = cleanShared(tw?.text);
      if (txt) { logSvc(name, true); return { text: txt, tweet: { ...tw, text: txt }, errs }; }
      errs.push(name + ': empty');
      logSvc(name, false, 'empty response');
    } catch (e) {
      const m = e.name === 'AbortError' ? 'timed out' : e.message || 'unreachable (CORS/network)';
      errs.push(name + ': ' + m);
      logSvc(name, false, m);
    }
  }
  return { text: '', errs };
}
async function loadTweetText(tweetUrl, id) {
  const ta = $('#addText');
  const diag = $('#diag');
  ta.placeholder = 'Getting the tweet…';
  diag.hidden = false;
  diag.innerHTML = '<div class="loading-line"><span class="spinner sm"></span>Getting the tweet…</div>';
  const { text, tweet, errs } = await getTweetText(tweetUrl, id);
  ta.placeholder = 'English word, phrase or sentence…';
  if (text) {
    diag.hidden = true;
    if (!ta.value.trim()) {
      ta.value = text;
      addState.tweet = tweet;
      addState.selected.clear();
      renderTokens();
    }
  } else {
    diag.innerHTML = failHTML({ title: 'Couldn’t get the tweet', text: 'You can open the tweet on X, copy its text and paste it here.',
      secondary: [{ label: 'Try again', ico: 'refresh', id: 'retryTweet' }, { label: 'Paste', ico: 'paste', id: 'pasteInstead' }], details: errs.join(' · ') });
    $('#retryTweet').onclick = () => loadTweetText(tweetUrl, id);
    $('#pasteInstead').onclick = pasteFromClipboard;
  }
}

/* ---------- panoda yeni metin varsa öner ---------- */
async function checkClipboard() {
  const banner = $('#clipBanner');
  if (!navigator.clipboard?.readText || document.visibilityState !== 'visible') return;
  if (currentView === 'add' && $('#addText').value.trim()) return;
  if (window.lensNative && !lensNative.clipChanged()) return; // uygulamada: pano değişmediyse hiç okuma
  try {
    // izin bir kez verildiyse dokunmadan okunabilir; verilmediyse sessizce geçer
    const perm = await navigator.permissions?.query({ name: 'clipboard-read' }).catch(() => null);
    if (perm && perm.state !== 'granted') return;
    const t = cleanShared(await navigator.clipboard.readText());
    if (!t || t.length > 1500 || !/[A-Za-z]{2}/.test(t) || t === store.get('lastClip', '')) return;
    const n = normalizeText(t).toLowerCase();
    if (cards.some((c) => normalizeText(c.term).toLowerCase() === n || normalizeText(c.context || '').toLowerCase() === n)) { store.set('lastClip', t); return; }
    store.set('lastClip', t); // her metin yalnızca bir kez önerilir
    banner.querySelector('span').textContent = t.length > 80 ? t.slice(0, 80) + '…' : t;
    banner.dataset.text = t;
    banner.hidden = false;
  } catch {}
}

/* ---------- bağlantı testi ---------- */
async function runNetTest() {
  const box = $('#netResult');
  const T = 'https://example.com/';
  const tests = [
    ['Jina (web page text)', () => fetch('https://r.jina.ai/' + T, { headers: { Accept: 'application/json' } }).then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((j) => /Example Domain/.test(JSON.stringify(j)))],
    ['fxtwitter (tweet text)', () => fetch('https://api.fxtwitter.com/status/20').then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((j) => !!j.tweet)]
  ];
  box.innerHTML = tests.map(([n]) => `<div class="svc"><span class="dot-wait"></span><div>${esc(n)}</div></div>`).join('');
  const res = await Promise.all(tests.map(async ([n, fn]) => {
    const t0 = performance.now();
    try {
      const ok = await withTimeout(fn(), 15000);
      return `<div class="svc">${icon(ok ? 'ok' : 'warn', 18, ok ? 'st-ok' : 'st-warn')}<div>${esc(n)} <span class="sub">${Math.round(performance.now() - t0)} ms${ok ? '' : ' · unexpected response'}</span></div></div>`;
    } catch (e) {
      return `<div class="svc">${icon('fail', 18, 'st-bad')}<div>${esc(n)} <span class="sub">${esc(e.message || 'unreachable')}</span></div></div>`;
    }
  }));
  box.innerHTML = res.join('');
  renderSvcLog();
}
function renderSvcLog() { const el = $('#svcLog'); if (el) el.innerHTML = svcLogHTML(); }

/* ---------- paylaşımdan gelen veri ---------- */
function handleLaunchParams(p = new URLSearchParams(location.search)) {
  const text = p.get('text') || '';
  const title = p.get('title') || '';
  const url = p.get('url') || '';
  // Lens Seçim (Android) sayfayı/gönderiyi telefonda açıp veriyi adresin # kısmında gönderir
  // (# kısmı sunucuya gitmez, uzun yazılar adres sınırına takılmaz)
  const h = new URLSearchParams(location.hash.slice(1));
  const reddit = h.get('reddit') || p.get('reddit');
  const page = h.get('page');
  const perr = h.get('perr') || p.get('rerr');
  if (perr) window.launchErr = perr; // Lens Seçim'in hata nedeni (Teknik ayrıntı'da gösterilir)
  if (reddit) {
    history.replaceState(null, '', location.pathname);
    importRedditData(reddit, url);
    return;
  }
  if (page && url) {
    history.replaceState(null, '', location.pathname);
    let data = null;
    try { data = JSON.parse(page); } catch {}
    importArticle(url, p.get('title') || '', { page: data });
    return;
  }
  const linkInText = ((text.match(URL_RE) || [])[0] || '').replace(/[)\].,;!?"'”’]+$/, '');
  if (text || title || url) store.set('lastShare', { text, title, url, at: new Date().toISOString() });
  const source = url || linkInText;
  const tweetId = (source.match(/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/i) || [])[1];
  // Bir web sayfasının kendisi paylaşıldıysa (seçili metin yok, sadece link): okuyucuya aktar
  // Sitenin kendi "Paylaş" düğmesi bağlantıya başlığı ya da ilk cümleyi ekler: kısa metin + düz sayfa bağlantısı da
  // sayfa paylaşımıdır → okuyucu. (Seçilip paylaşılan metin ya bağlantısızdır ya da Chrome'un #:~:text= bağlantısını taşır.)
  const pageShare = source && !tweetId && !/#:~:text=/.test(source) && wordCount(cleanShared(text)) < 60;
  const phone = { phoneFirst: true }; // Android uygulamasında paylaşılan sayfa önce telefonda açılır (tarayıcıda etkisiz)
  if (pageShare && cleanShared(text)) {
    history.replaceState(null, '', location.pathname);
    importArticle(source, cleanShared(title) || cleanShared(text).slice(0, 160), phone);
    return;
  }
  if (!cleanShared(text) && source && !tweetId) {
    history.replaceState(null, '', location.pathname);
    importArticle(source, cleanShared(title), phone);
    return;
  }
  const body = cleanShared(text) || (tweetId ? '' : cleanShared(title));
  // Uzun metin (ör. sayfada "Tümünü seç → Paylaş") → okuyucuda yazı olarak aç
  if (!tweetId && wordCount(body) >= 60) {
    history.replaceState(null, '', location.pathname);
    importTextArticle(body, cleanShared(title) !== body ? cleanShared(title) : '', source);
    return;
  }

  // X'in paylaş düğmesi yalnızca bağlantı gönderir → tweet okuyucuda açılır (dokununca anlam, sözlük, çeviri)
  if (!body && tweetId) {
    history.replaceState(null, '', location.pathname);
    openTweet(source, tweetId);
    return;
  }
  if (body || tweetId) {
    resetAdd(); // önceki paylaşımdan seçim/tweet kalmasın
    $('#diag').hidden = true;
    addState.fromShare = true;
    addState.source = source;
    $('#addText').value = body;
    $('#sourceLine').hidden = !source;
    $('#sourceLine').textContent = source ? 'Source: ' + source : '';
    history.replaceState(null, '', location.pathname);
    show('add');
    // X'in paylaş düğmesi sadece link gönderir → tweet metnini kendimiz çekiyoruz
    if (!body && tweetId) loadTweetText(source, tweetId);
    return;
  }
  if (text || title || url) {
    // tanımadığımız bir paylaşım biçimi: gelen ham veriyi göster
    history.replaceState(null, '', location.pathname);
    show('add');
    $('#diag').hidden = false;
    $('#diag').innerHTML = `No text found in what was shared.<br><small>${esc(JSON.stringify({ text, title, url }))}</small>`;
    return;
  }
  const view = p.get('view');
  if (view && TITLES[view]) {
    history.replaceState(null, '', location.pathname);
    show(view);
    if (p.get('paste')) setTimeout(pasteFromClipboard, 300);
    return;
  }
  show('read'); // uygulama Oku ekranıyla (Kütüphanem) açılır
}

/* ---------- başlat ---------- */
(async function init() {
  hydrateIcons();
  applyUiTheme();
  bind();
  bindReader();
  bindBook();
  bindDiscover();
  bindSourceSettings();
  initGlass();
  $('#netBadge').hidden = navigator.onLine;
  try {
    await loadCards();
  } catch (e) {
    toast('Couldn’t open storage: ' + e.message, 5000);
  }
  await loadOxford(); // kart satırlarındaki Oxford etiketi için
  await pruneSightings().catch(() => {});
  refreshBadges();
  if (window.lensNative) lensNative.start(); else handleLaunchParams();
  enrichPending();
  checkClipboard();
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  if (!window.lensNative && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
})();
