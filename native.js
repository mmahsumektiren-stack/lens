/* Lens — Android uygulaması katmanı (app-android/). Tarayıcıda hiçbir şey yapmaz.
   Uygulamada window.LensNative (Bridge.java) vardır; WebView'de olmayan tarayıcı özellikleri (ses, pano, dosya kaydetme,
   pencere kapatma) burada aynı adlarla tamamlanır, böylece diğer dosyalar iki yerde de aynı kalır.
   Diğer dosyalardan ÖNCE yüklenir: içlerindeki işlevler ancak çağrı anında kullanılabilir. */
'use strict';
if (window.LensNative) window.lensNative = (() => {
  const N = window.LensNative;
  document.documentElement.classList.add('app');
  const waiting = new Map(); // id → {ok, no, onCheck}
  let seq = 0;
  const ask = (start, onCheck) => new Promise((ok, no) => {
    const id = 'n' + (++seq);
    waiting.set(id, { ok, no, onCheck });
    start(id);
  });

  /* ----- ses: speechSynthesis ----- */
  let cur = null, queue = [], uttSeq = 0;
  const playNext = () => {
    if (cur || !queue.length) return;
    const u = queue.shift();
    cur = { id: 'u' + (++uttSeq), u };
    N.speak(cur.id, String(u.text || ''), u.lang || 'en-US', u.rate || 1);
  };
  const synth = {
    getVoices: () => [{ lang: 'en-US', name: 'Android', default: true, localService: true, voiceURI: 'android' }],
    speak(u) { queue.push(u); playNext(); },
    cancel() { queue = []; cur = null; N.stopSpeak(); },
    pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
    get speaking() { return !!cur; }, get pending() { return queue.length > 0; }, paused: false
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; this.onend = null; this.onerror = null; } };

  /* ----- pano ----- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    async readText() { // Android panoyu ancak pencere öndeyken verir
      for (let i = 0; i < 20 && !N.hasFocus(); i++) await sleep(100);
      if (!N.hasFocus()) throw new Error('window is not in front');
      return N.clipText();
    }
  } });
  if (navigator.permissions) {
    const q = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (d) => (d && d.name === 'clipboard-read' ? Promise.resolve({ state: 'granted' }) : q(d));
  }

  window.close = () => { show('read'); N.closeApp(); }; // sonraki açılış Kütüphanem ile başlasın

  /* ----- dosya kaydetme (yedek) → İndirilenler ----- */
  window.nativeSaveBlob = async (name, blob) => {
    const b64 = (part) => new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1] || '');
      r.onerror = () => no(r.error);
      r.readAsDataURL(part);
    });
    let good = N.saveBegin(name, blob.type.split(';')[0] || 'application/octet-stream');
    const STEP = 3 * 256 * 1024; // 3'ün katı: parçalar arka arkaya çözülebilsin
    for (let i = 0; good && i < blob.size; i += STEP) good = N.saveChunk(await b64(blob.slice(i, i + STEP)));
    good = good && N.saveEnd();
    toast(good ? 'Saved to Downloads' : 'Couldn’t save the file', 4000);
    return good;
  };

  /* ----- kenardan kenara ekran: sayfa saat ve gezinme çubuğunun arkasına da çizilir -----
     Boşlukları (--safe-t, --safe-b) Java ölçer; saat ve simgeler arkalarındaki renge göre koyu ya da açık olur. */
  const root = document.documentElement;
  function insets(t, b) { root.style.setProperty('--safe-t', t + 'px'); root.style.setProperty('--safe-b', b + 'px'); syncBars(); }
  let lastBars = '', barWait = 0;
  function syncBars() {
    if (barWait) return;
    barWait = requestAnimationFrame(() => { barWait = 0; if (window.lensReady) drawBars(); });
  }
  function drawBars() {
    const reading = currentView === 'reader', card = !$('#cardView').hidden;
    const m = getComputedStyle(reading && !card ? $('#view-reader') : document.body).backgroundColor.match(/\d+/g);
    if (!m) return;
    const hex = '#' + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, '0')).join('');
    const light = 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] > 140;
    const hero = currentView === 'read' && !$('#readTop').hidden && $('#readTop .hero');
    const clear = !!hero && hero.getBoundingClientRect().bottom > safeTop() + 60;
    document.body.classList.toggle('top-clear', clear);
    let top = light; // saatin arkası açık renk mi
    if (card) top = !$('#cardView .cv-bar')?.classList.contains('on') || light; // seviye renkleri hep açık
    else if (clear || (reading && $('#view-reader').classList.contains('over'))) top = false; // fotoğraf ya da kapak
    else if (currentView === 'review' && $('.rv-photo') && !$('.rv-bar')?.classList.contains('on')) top = false;
    else if (currentView === 'review' && $('.rv-bar')) top = true;
    const key = hex + top + light;
    if (key === lastBars) return;
    lastBars = key;
    N.setBars(hex, top, light);
  }
  const mo = new MutationObserver(syncBars);
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  mo.observe(root, { attributes: true, attributeFilter: ['data-ui'] });
  mo.observe(document.querySelector('#view-reader'), { attributes: true, attributeFilter: ['data-theme', 'class'] });
  mo.observe(document.querySelector('#cardView'), { attributes: true, attributeFilter: ['hidden'], childList: true });
  for (const id of ['#readTop', '#reviewArea']) mo.observe(document.querySelector(id), { attributes: true, attributeFilter: ['hidden'], childList: true });
  addEventListener('scroll', syncBars, { passive: true, capture: true });

  /* ----- titreşim: telefonun kendi dokunma ayarına uyar ----- */
  const haptic = (kind) => N.haptic(kind);
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => { haptic('hold'); return true; } });

  /* ----- yazılar: tarayıcıya özel anlatımlar ----- */
  function appTexts() {
    SVC_NAMES.telefon = 'Opening on phone';
    SVC_NAMES['reddit-telefon'] = 'Reddit';
    const g = document.createElement('div');
    g.className = 'group';
    g.innerHTML = `<div class="sec-head"><h2>App</h2></div><div class="panel">
      <div class="sub" id="appVer">Version ${esc(N.versionName())}</div>
      <button id="appUpd" class="ghost">Check for updates</button>
      <button id="appTile" class="ghost">Add Lens tile to Quick Settings</button>
      <p class="hint">The tile opens copied text in Lens. <b>Lens</b> also appears in the menu when you select text in other apps, and in the share list.</p>
    </div>`;
    $('#view-settings').prepend(g);
    $('#appTile').onclick = () => { if (!N.addTile()) toast('Open Quick Settings → edit → drag in the Lens tile', 4000); };
    $('#appUpd').onclick = () => (update ? installUpdate() : checkUpdate(true));
  }

  /* ----- güncelleme ----- */
  let update = null, busy = false;
  async function checkUpdate(loud) {
    if (busy) return;
    busy = true;
    try {
      const v = JSON.parse(await ask((id) => N.checkUpdate(id)));
      store.set('updCheck', now());
      if (v.code > v.current) {
        update = v;
        $('#appVer').textContent = `Version ${N.versionName()} · new version: ${v.name}`;
        $('#appUpd').textContent = 'Update';
        $('#appUpd').className = 'primary';
        if (loud) installUpdate(true); else toast('New version available: Settings → Update', 5000);
      } else if (loud) toast('Lens is up to date');
    } catch (e) {
      if (loud) toast('Couldn’t check: ' + e.message, 4000);
    } finally { busy = false; }
  }
  async function installUpdate(force) {
    if (busy && !force) return;
    busy = true;
    $('#appUpd').disabled = true;
    $('#appUpd').textContent = 'Downloading…';
    try { await ask((id) => N.installUpdate(id)); } catch (e) { toast('Couldn’t download the update: ' + e.message, 5000); }
    $('#appUpd').disabled = false;
    $('#appUpd').textContent = 'Update';
    busy = false;
  }

  /* ----- paylaşım / kısayol ----- */
  function launch() {
    const raw = N.takeLaunch();
    if (!raw) return false;
    if (currentView === 'reader') leaveReader();
    closeSheet();
    handleLaunchParams(new URLSearchParams(JSON.parse(raw)));
    return true;
  }
  // okuyucu açıkken yeni bir şey geldi: kaldığın yeri kaydet
  function leaveReader() {
    const a = rd.art;
    if (a && a.kind !== 'book') { clearTimeout(rd.saveT); a.scrollY = scrollY; saveArticle(a); }
    show('read');
  }

  { const [t, b] = N.insets().split(','); root.style.setProperty('--safe-t', t + 'px'); root.style.setProperty('--safe-b', b + 'px'); } // ilk çizimde yerleşim oynamasın

  return {
    /* app.js çağırır */
    start() {
      appTexts();
      syncBars();
      if (!launch()) handleLaunchParams(); // adres: yedek yüklendikten sonra ?view=settings
      window.lensReady = true;
      N.ready();
      if (now() - store.get('updCheck', 0) > 12 * 3600e3) setTimeout(() => checkUpdate(false), 5000);
    },
    clipChanged() {
      if (!N.hasFocus()) return false; // öne gelince focus() yeniden dener
      const s = N.clipStamp();
      if (!s || s === store.get('clipStamp', '')) return false;
      store.set('clipStamp', s);
      return true;
    },
    fetchReddit: (url) => ask((id) => N.fetchReddit(id, url)),
    fetchPage: async (url) => JSON.parse(await ask((id) => N.fetchPage(id, url), () => {
      const p = document.querySelector('#readerBody .r-loading p');
      if (p) p.textContent = 'The site is running a check, waiting…';
    })),
    /* Java çağırır */
    tile: (ok) => toast(ok ? 'Tile added: copy text → pull down the panel → Lens' : 'Open Quick Settings → edit → drag in the Lens tile', 5000),
    say: (m) => toast(m, 5000),
    insets, haptic,
    launch,
    focus: () => checkClipboard(),
    keyboard: (on) => document.documentElement.classList.toggle('kbd', on),
    checking: (id) => waiting.get(id)?.onCheck?.(),
    done(id, json, err) {
      const w = waiting.get(id);
      waiting.delete(id);
      if (w) err === null ? w.ok(json) : w.no(new Error(err));
    },
    tts(id, ev) {
      if (!cur || cur.id !== id) return;
      const u = cur.u;
      cur = null;
      if (ev === 'end') { u.onend?.({ type: 'end' }); return playNext(); }
      queue = [];
      if (u.onerror) u.onerror({ type: 'error', error: 'synthesis-failed' });
      stopReadAloud();
      toast('No English voice found on the phone (Settings → Text-to-speech)', 4000);
    },
    // geri tuşu: açık panel → kart → seçim → okuyucu → diğer sekmeler → Oku. false: uygulama arka plana geçsin
    back() {
      if (!$('#sheet').hidden) { closeSheet(); return true; }
      if (openCard) { closeCardView(); return true; }
      if (sel.opt) { const o = sel.opt; endSelect(); o.render(); return true; }
      for (const s of ['#bkToc', '#rPrefs']) if (currentView === 'reader' && !$(s).hidden) { $(s).hidden = true; return true; }
      if (currentView === 'reader') { $('#rBack').click(); return true; }
      if (currentView !== 'read') { show('read'); return true; }
      return false;
    }
  };
})();
