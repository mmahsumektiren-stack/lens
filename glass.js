/* Lens — Liquid Glass malzemesi.
   Cam yalnız içeriğin üstünde yüzen düğme ve menülerdedir (.glass). Her camın kenarı arkasındaki görüntüyü gerçekten kırar:
   boyutuna göre bir yer değiştirme haritası çizilir, SVG süzgeci olarak backdrop-filter'a verilir (Chrome/Android'de çalışır).
   Desteklemeyen tarayıcıda ya da "Saydamlığı azalt" açıkken yalnız bulanık/dolu zemin kalır. Görünümün geri kalanı styles.css'te. */
'use strict';

// Uygulamada (WebView) kenar kırılması kapalı: SVG süzgeci bazı ekran sürücülerini çökertiyor (Android emülatöründe görüldü), cam bulanık kalır
const glassOK = !window.LensNative && !!(window.CSS?.supports?.('backdrop-filter', 'url(#a)') && /Chrom(e|ium)\/|HeadlessChrome/.test(navigator.userAgent));
const glassMaps = new Map(); // "genişlik×yükseklik×köşe" → süzgeç adı
let glassSvg = null;

// yuvarlak köşeli dikdörtgenin kenarına yakın noktalar merkeze doğru okunur; ortası düz cam (R = yatay, G = dikey kayma)
function glassMap(w, h, r) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d'), d = x.createImageData(w, h);
  const bezel = Math.min(22, h / 2);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px = i + .5 - w / 2, py = j + .5 - h / 2;
    const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
    const ax = Math.max(qx, 0), ay = Math.max(qy, 0), len = Math.hypot(ax, ay);
    const depth = r - len - Math.min(Math.max(qx, qy), 0); // kenardan içeriye uzaklık
    let nx = 0, ny = 0;
    if (len) { nx = ax / len * Math.sign(px); ny = ay / len * Math.sign(py); } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
    const t = 1 - Math.min(1, Math.max(0, depth / bezel));
    const m = (1 - Math.sqrt(1 - t * t)) * 127; // dışbükey cam kenarı
    const o = (j * w + i) * 4;
    d.data[o] = 128 - nx * m; d.data[o + 1] = 128 - ny * m; d.data[o + 2] = 128; d.data[o + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c.toDataURL();
}
function glassFilter(w, h, r) {
  const key = `${w}x${h}x${r}`;
  if (glassMaps.has(key)) return glassMaps.get(key);
  if (!glassSvg) {
    document.body.insertAdjacentHTML('beforeend', '<svg id="glassDefs" width="0" height="0" aria-hidden="true" style="position:absolute"></svg>');
    glassSvg = document.getElementById('glassDefs');
  }
  if (glassMaps.size > 40) { glassMaps.clear(); glassSvg.innerHTML = ''; document.querySelectorAll('.glass').forEach((e) => { e.style.removeProperty('--lens'); e.glassSize = ''; glassSize.unobserve(e); glassSize.observe(e); }); }
  const id = 'lens-' + key;
  glassSvg.insertAdjacentHTML('beforeend', `<filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
    <feImage href="${glassMap(w, h, r)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" scale="${Math.min(64, h)}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
  glassMaps.set(key, id);
  return id;
}
function glassApply(el) {
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return;
  if (!glassOK || h > 90 || document.documentElement.dataset.glass === 'solid') { el.glassSize = ''; el.style.removeProperty('--lens'); return; } // büyük panelde yazı okunaklı kalsın: yalnız bulanık
  el.glassSize = `${w}x${h}`;
  const r = Math.round(Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2));
  el.style.setProperty('--lens', `url(#${glassFilter(w, h, r)})`);
}
// boyutu değişen cam (küçülen menü gibi) önce sade kalır, durunca yeniden kırılır
const glassWait = new Map();
const glassSize = new ResizeObserver((list) => {
  for (const { target: el } of list) {
    clearTimeout(glassWait.get(el));
    if (!el.isConnected) { glassSize.unobserve(el); glassWait.delete(el); continue; }
    if (el.glassSize === `${el.offsetWidth}x${el.offsetHeight}` && !glassWait.has(el)) continue; // ilk ölçüm: zaten çizildi
    if (!el.style.getPropertyValue('--lens')) { glassApply(el); continue; }
    el.style.removeProperty('--lens');
    glassWait.set(el, setTimeout(() => { glassWait.delete(el); glassApply(el); }, 120));
  }
});
function glassScan(root) { root.querySelectorAll?.('.glass').forEach((e) => glassSize.observe(e)); }

function applyGlass() {
  const solid = store.get('solidGlass', false) || matchMedia('(prefers-reduced-transparency: reduce)').matches;
  document.documentElement.dataset.glass = solid ? 'solid' : glassOK ? 'lens' : 'blur';
  document.querySelectorAll('.glass').forEach(glassApply);
}

function initGlass() {
  applyGlass();
  glassScan(document);
  // kart, tekrar ve seçim barı her çizimde yeniden kurulur
  const mo = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('.glass')) glassSize.observe(n); glassScan(n); } });
  for (const id of ['#cardView', '#reviewArea', '#selBar']) mo.observe($(id), { childList: true });

  // dokununca cam parmağın altından ışır
  document.addEventListener('pointerdown', (e) => {
    const g = e.target.closest?.('.glass');
    if (!g) return;
    const b = g.getBoundingClientRect();
    g.style.setProperty('--px', e.clientX - b.left + 'px');
    g.style.setProperty('--py', e.clientY - b.top + 'px');
    g.classList.add('lit');
    const off = () => { g.classList.remove('lit'); removeEventListener('pointerup', off); removeEventListener('pointercancel', off); };
    addEventListener('pointerup', off); addEventListener('pointercancel', off);
  }, { passive: true });

  // telefonu eğince camın kenarındaki ışık yer değiştirir
  if (!calm.matches) {
    let last = 0, ang = 0;
    addEventListener('deviceorientation', (e) => {
      if (e.gamma == null || e.timeStamp - last < 66) return;
      const a = Math.round(Math.max(-40, Math.min(40, e.gamma)) * 1.6);
      if (Math.abs(a - ang) < 3) return;
      last = e.timeStamp; ang = a;
      document.documentElement.style.setProperty('--tilt', a + 'deg');
    }, { passive: true });
  }
  bindTabBar();
  initPull();
}

/* Alt menü: seçili sekme bir mercek gibi kayar; parmağı barda gezdirerek de seçilir. */
function bindTabBar() {
  const bar = $('.tab-bar'), tabs = [...bar.querySelectorAll('button')];
  let drag = null;
  const at = (x) => { const b = bar.getBoundingClientRect(); return Math.max(0, Math.min(tabs.length - 1, (x - b.left - 4) / ((b.width - 8) / tabs.length) - .5)); };
  bar.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, on: false }; });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.on && Math.abs(e.clientX - drag.x) < 10) return;
    if (!drag.on) { drag.on = true; bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); }
    const p = at(e.clientX);
    if (Math.round(p) !== drag.i) { if (drag.i !== undefined) haptic('tick'); drag.i = Math.round(p); }
    bar.parentNode.style.setProperty('--i', p);
  });
  const end = (e) => {
    const d = drag;
    drag = null;
    bar.classList.remove('drag');
    if (!d?.on) return;
    const i = e.type === 'pointerup' ? Math.round(at(e.clientX)) : tabs.findIndex((t) => t.classList.contains('active'));
    if (i >= 0) { bar.parentNode.style.setProperty('--i', i); if (e.type === 'pointerup' && !tabs[i].classList.contains('active')) show(tabs[i].dataset.view); }
  };
  for (const t of ['pointerup', 'pointercancel']) bar.addEventListener(t, end);
}

/* ---------- aşağı çekerek kapatma (kelime paneli, okuyucu panelleri, açık kart) ----------
   Parmak basılıyken panel parmağın kendisidir (gecikmesiz); bırakınca hıza ve yola göre kapanır ya da yerine döner.
   İçerik kaydırılmışsa önce o kayar; hareket sürerken yeniden tutulabilir. */
const haptic = (kind) => window.lensNative?.haptic?.(kind); // yalnız uygulamada: telefonun kendi dokunma titreşimi
function bindPull(el, close, whole) { // whole: kart — bırakınca kendi kapanış hareketi (kutusuna dönüş) sürdürür
  let g = null;
  const pos = () => { const m = getComputedStyle(el).translate.split(' '); return Math.max(0, parseFloat(m[1]) || 0); };
  el.addEventListener('touchstart', (e) => {
    if (el.hidden || e.touches.length > 1 || e.target.closest('input, textarea, select')) { g = null; return; }
    const t = e.touches[0];
    g = { x: t.clientX, y: t.clientY, base: 0, on: false, dy: 0, v: 0, at: e.timeStamp, ly: t.clientY };
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (!g || e.touches.length > 1) return;
    const t = e.touches[0], dy = t.clientY - g.y;
    if (!g.on) {
      if (Math.hypot(t.clientX - g.x, dy) < 6) return;
      if (dy <= 0 || Math.abs(t.clientX - g.x) > dy || el.scrollTop > 0 || !e.cancelable) { g = null; return; }
      g.on = true; g.base = pos(); g.y = t.clientY;
      el.style.transition = 'none';
      if (whole) el.style.borderRadius = '40px 40px 0 0';
    }
    e.preventDefault();
    const dt = e.timeStamp - g.at;
    if (dt > 0) g.v = (t.clientY - g.ly) / dt; // px/ms, son hareketin hızı
    g.at = e.timeStamp; g.ly = t.clientY;
    const d = g.base + t.clientY - g.y;
    g.dy = d > 0 ? d : d * .2; // yukarı doğru direnir
    el.style.translate = `0 ${g.dy}px`;
  }, { passive: false });
  const end = (e) => {
    const d = g;
    g = null;
    if (!d?.on) return;
    if (e.timeStamp - d.at > 60) d.v = 0; // parmak durduktan sonra kalktı
    const h = whole ? innerHeight * .55 : el.offsetHeight;
    const go = e.type === 'touchend' && d.v > -.1 && (d.v > .4 || d.dy > h * .4);
    const off = innerHeight - el.getBoundingClientRect().top + 20;
    void el.offsetHeight;
    if (go && whole) { el.style.transition = ''; return close(); }
    if (!go || calm.matches) { el.style.transition = ''; el.style.translate = ''; if (go) close(); else if (whole) setTimeout(() => { if (!g?.on) el.style.borderRadius = ''; }, 400); return; }
    const ms = Math.round(Math.max(120, Math.min(260, off / Math.max(d.v, .9))));
    el.style.transition = `translate ${ms}ms cubic-bezier(.23,1,.32,1)`;
    el.style.translate = `0 ${d.dy + off}px`;
    setTimeout(() => {
      if (g?.on) return; // kapanırken yeniden tutuldu
      el.style.transition = 'none';
      close();
      el.style.translate = '';
      void el.offsetHeight;
      requestAnimationFrame(() => { el.style.transition = ''; });
    }, ms);
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
}
function initPull() {
  bindPull($('#sheet'), closeSheet);
  for (const id of ['#rPrefs', '#bkToc']) bindPull($(id), closePanels);
  bindPull($('#cardView'), closeCardView, true);
}
