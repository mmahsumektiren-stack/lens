/* Lens — Keşfet: seçili kaynaklardan en yeni yazılar.
   Akışlar GitHub Actions'ta 3 saatte bir toplanır (tools/feeds.py) ve `feed` dalına yazılır. */
'use strict';

const FEED_URL = 'https://raw.githubusercontent.com/mmahsumektiren-stack/lens/feed/feed.json';
const DISC_TABS = [
  ['all', 'Tümü'], ['trend', 'Gündem'], ['tech', 'Teknoloji'], ['world', 'Dünya'],
  ['ent', 'Magazin'], ['blogs', 'Bloglar'], ['read', 'Okuma']
];
const CAT_NAMES = Object.fromEntries(DISC_TABS);
const disc = { data: null, tab: 'all', shown: 15, loading: false }; // tab, bindDiscover'da ayardan okunur

function feedCache() { return store.get('feedCache', null); }
async function loadFeed(force = false) {
  const c = feedCache();
  if (c && !disc.data) disc.data = c.data;
  if (!force && c && now() - c.at < 30 * 60000) return disc.data;
  if (disc.loading) return disc.data;
  disc.loading = true;
  try {
    const r = await fetchWithTimeout(FEED_URL + '?t=' + Math.floor(now() / 600000), {}, 15000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    disc.data = data;
    store.set('feedCache', { at: now(), data });
    logSvc('feed', true);
  } catch (e) {
    logSvc('feed', false, e.message || 'erişilemedi');
    if (!disc.data) throw e;
  } finally {
    disc.loading = false;
  }
  return disc.data;
}

const srcOff = () => new Set(store.get('srcOff', []));
// akışı olan ve yazıları açılabilen kaynaklar. Uygulamada telefon kendisi açar, Jina denetimi önemsiz;
// 401/402/429 Jina'nın denetleyen bilgisayarı reddetmesidir, kaynağın kendisi sağlam sayılır (yoksa bütün Keşfet boşalıyordu)
function usableSources(data) {
  const shut = (j) => Array.isArray(j) && j[0] === false && !/Error (401|402|429)/.test(j[1] || '');
  return (data?.sources || []).filter((s) => s.count > 0 && (window.lensNative || !shut(s.jina)));
}

function timeAgo(iso) {
  if (!iso) return '';
  const d = (now() - Date.parse(iso)) / 60000;
  if (!(d >= 0)) return '';
  if (d < 60) return Math.max(1, Math.round(d)) + ' dk önce';
  if (d < 1440) return Math.round(d / 60) + ' sa önce';
  if (d < 1440 * 30) return Math.round(d / 1440) + ' gün önce';
  return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function discItems() {
  const data = disc.data;
  if (!data) return [];
  const ok = new Set(usableSources(data).map((s) => s.id));
  const off = srcOff();
  const t = (x) => Date.parse(x.date || '') || 0;
  const byLink = new Map();
  for (const it of data.items.slice().sort((a, b) => t(b) - t(a))) {
    if (!ok.has(it.src) || off.has(it.src)) continue;
    if (disc.tab !== 'all' && it.cat !== disc.tab) continue;
    const k = normUrl(it.link);
    const prev = byLink.get(k);
    if (prev) { // aynı yazı birden çok kaynakta: ilkini tut, Hacker News puanını kaybetme
      if (it.points && !prev.points) byLink.set(k, { ...prev, points: it.points });
      continue;
    }
    byLink.set(k, it);
  }
  return [...byLink.values()];
}

// son bakıştan beri gelen yazılar (açık kaynaklar, tüm sekmeler)
function discNewCount() {
  if (!disc.data) return 0;
  const seen = store.get('discSeen', 0);
  if (!seen) return 0; // ilk kez: hepsine "yeni" demeyelim
  const ok = new Set(usableSources(disc.data).map((s) => s.id)), off = srcOff();
  const links = new Set();
  for (const it of disc.data.items) if (ok.has(it.src) && !off.has(it.src) && (Date.parse(it.date || '') || 0) > seen) links.add(normUrl(it.link));
  return links.size;
}
function updateDiscBadge() {
  const n = $('#paneDisc').hidden ? discNewCount() : 0;
  const el = $('#discNew');
  el.hidden = !n;
  el.textContent = n > 99 ? '99+ yeni' : n + ' yeni';
}
function markDiscSeen() {
  store.set('discSeen', now());
  $('#discNew').hidden = true;
}

async function renderDiscover() {
  const tabs = $('#discTabs');
  tabs.innerHTML = DISC_TABS.map(([k, l]) => `<button class="chip${disc.tab === k ? ' on' : ''}" data-tab="${k}">${l}</button>`).join('');
  const list = $('#discList');
  if (!disc.data) {
    disc.data = feedCache()?.data || null;
    if (!disc.data) list.innerHTML = '<li class="loading-line"><span class="spinner sm"></span>Yazılar getiriliyor…</li>';
  }
  drawDiscList();
  try {
    const before = disc.data?.generated;
    await loadFeed();
    if (disc.data?.generated !== before) drawDiscList();
    updateDiscBadge();
  } catch {
    if (!disc.data) { list.innerHTML = `<li>${failHTML({ title: 'Yazılar getirilemedi', text: 'İnternet bağlantını kontrol edip tekrar dene.', secondary: [{ label: 'Tekrar dene', ico: 'refresh', id: 'discRetry' }] })}</li>`; $('#discRetry').onclick = () => renderDiscover(); }
  }
}

function drawDiscList() {
  const list = $('#discList');
  const data = disc.data;
  if (!data) return;
  const names = Object.fromEntries((data.sources || []).map((s) => [s.id, s.name]));
  const have = new Set(articles.map((a) => a.url));
  const items = discItems();
  $('#discAge').textContent = data.generated ? 'Güncellendi: ' + timeAgo(data.generated) : '';
  list.innerHTML = items.length ? items.slice(0, disc.shown).map((it) => {
    const done = have.has(normUrl(it.link));
    const meta = [
      it.cat === 'trend' ? esc(it.site) + ` <span class="via">· ${esc(names[it.src] || '')}</span>` : esc(names[it.src] || it.site),
      timeAgo(it.date),
      it.points ? `${it.points} puan` : ''
    ].filter(Boolean).join(' · ');
    return `<li class="disc-item${done ? ' done' : ''}" data-link="${esc(it.link)}" data-title="${esc(it.title)}">
      <div class="lib-pic">${libCover({ site: it.cat === 'trend' ? it.site : names[it.src] || it.site })}</div><div class="disc-txt">
        <div class="disc-title" role="button" tabindex="0">${esc(it.title)}</div>
        <div class="disc-meta">${meta}${done ? ` · <b class="in-lib">${icon('check', 13)}kütüphanede</b>` : ''}</div>
      </div>
    </li>`;
  }).join('') : `<li>${emptyHTML({ ico: 'article', title: 'Bu sekmede yazı yok', text: 'Başka bir sekmeye bak ya da Ayarlar → Keşfet kaynakları’ndan kaynak aç.' })}</li>`;
  $('#discMore').hidden = items.length <= disc.shown;
}

function bindDiscover() {
  disc.tab = store.get('discTab', 'all');
  $('#discTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    disc.tab = b.dataset.tab;
    disc.shown = 15;
    store.set('discTab', disc.tab);
    $$('#discTabs .chip').forEach((x) => x.classList.toggle('on', x === b));
    drawDiscList();
  });
  $('#discList').addEventListener('click', (e) => {
    const it = e.target.closest('[data-link]');
    if (it) { readReturn = 'disc'; importArticle(it.dataset.link, it.dataset.title); }
  });
  $('#discMore').addEventListener('click', () => { disc.shown += 15; drawDiscList(); });
  $('#discRefresh').addEventListener('click', async () => {
    $('#discAge').textContent = 'yenileniyor…';
    try { await loadFeed(true); } catch { toast('Yazılar getirilemedi'); }
    drawDiscList();
  });
}

/* ----- Ayarlar: kaynak aç/kapat ----- */
async function renderSourceSettings() {
  const box = $('#srcSettings');
  try { await loadFeed(); } catch {}
  const data = disc.data;
  if (!data) { box.innerHTML = '<div class="sub">Kaynak listesi için internet gerekli.</div>'; return; }
  const off = srcOff();
  const usableN = usableSources(data).length;
  const onN = usableSources(data).filter((s) => !off.has(s.id)).length;
  $('#srcSummary').textContent = `${onN} / ${usableN} kaynak açık`;
  const canUse = new Set(usableSources(data).map((s) => s.id));
  const groups = {};
  for (const s of data.sources) (groups[s.cat] = groups[s.cat] || []).push(s);
  box.innerHTML = DISC_TABS.filter(([k]) => groups[k]).map(([k, l]) => `
    <div class="src-group"><div class="sub">${l}</div>
    ${groups[k].map((s) => {
      const usable = canUse.has(s.id);
      return `<label class="toggle"><input type="checkbox" data-src="${s.id}" ${off.has(s.id) ? '' : 'checked'} ${usable ? '' : 'disabled'}>
        <span>${esc(s.name)}${usable ? '' : ' <small class="sub">şu an alınamıyor</small>'}</span></label>`;
    }).join('')}</div>`).join('');
}
function bindSourceSettings() {
  $('#srcSettings').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-src]');
    if (!cb) return;
    const off = srcOff();
    cb.checked ? off.delete(cb.dataset.src) : off.add(cb.dataset.src);
    store.set('srcOff', [...off]);
    const n = $$('#srcSettings [data-src]'), on = n.filter((x) => x.checked && !x.disabled).length;
    $('#srcSummary').textContent = `${on} / ${n.filter((x) => !x.disabled).length} kaynak açık`;
  });
}
