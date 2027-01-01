"""Android uygulaması katmanı (native.js): LensNative köprüsünün taklidiyle, uygulama tarafını tarayıcıda dener."""
import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
import subprocess, sys, time, json
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8829', '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = 'http://localhost:8829/'
MOCK = """
window.calls = []; window.mock = { launch: '', clip: '', stamp: '', page: {}, reddit: {}, saved: '', tts: 'end', upd: '{"code":1,"name":"1.1","current":1}' };
const log = (n, ...a) => calls.push([n, ...a]);
const later = (f, ms = 30) => setTimeout(f, ms);
const reply = (id, r) => later(() => r.err ? lensNative.done(id, null, r.err) : lensNative.done(id, JSON.stringify(r), null), r.ms || 30);
window.LensNative = {
  versionCode: () => 1, versionName: () => '1.1', ready: () => log('ready'), closeApp: () => log('close'), setBars: (c, t, b) => log('bars', c, t, b), insets: () => '40,20', haptic: (k) => log('haptic', k),
  takeLaunch: () => { const l = mock.launch; mock.launch = ''; return l; },
  fetchPage: (id, u) => { log('page', u); reply(id, mock.page[u] || { err: 'yok' }); },
  fetchReddit: (id, u) => { log('reddit', u); reply(id, mock.reddit[u] || { err: 'yok' }); },
  speak: (id, t) => { log('speak', t); later(() => lensNative.tts(id, mock.tts)); }, stopSpeak: () => log('stop'),
  hasFocus: () => true, clipText: () => { log('clip'); return mock.clip; }, clipStamp: () => mock.stamp,
  saveBegin: (n, m) => { mock.saved = ''; mock.name = n; return true; }, saveChunk: (b) => { mock.saved += atob(b); return true; }, saveEnd: () => true,
  addTile: () => true, checkUpdate: (id) => later(() => lensNative.done(id, mock.upd, null)), installUpdate: (id) => { log('install'); reply(id, {}); }
};
"""
art = lambda t: {"title": t, "site": "Site", "blocks": [{"t": "p", "text": f"Paragraph {i}: stocks climbed on Monday as investors weighed the latest inflation figures and central bank signals."} for i in range(30)]}
errs = []
def push(pg, o): pg.evaluate("o => { mock.launch = JSON.stringify(o); lensNative.launch(); }", o)
def calls(pg, n): return pg.evaluate("n => calls.filter(c => c[0] === n)", n)
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 393, 'height': 852}, service_workers='block')
    jina = []
    c.route(lambda u: not u.startswith(U), lambda r: r.abort())
    c.route('https://r.jina.ai/**', lambda r: (jina.append(r.request.url), r.fulfill(status=451, body='x')))
    c.route('https://api.fxtwitter.com/**', lambda r: r.fulfill(json={'tweet': {'text': 'Never give up on your side project, it will pay off.', 'author': {'name': 'A', 'screen_name': 'a'}}}))
    c.add_init_script(MOCK)
    pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(U); pg.wait_for_function('window.lensReady === true')
    assert calls(pg, 'ready'); pg.wait_for_function("calls.some(c => c[0] === 'bars')"); assert pg.evaluate('currentView') == 'read'
    assert not pg.evaluate('navigator.serviceWorker ? navigator.serviceWorker.controller : null')
    # paylaşılan sayfa: önce telefon, Jina'ya hiç gitmez
    A, B, C = 'https://www.reuters.com/a', 'https://www.reuters.com/b', 'https://www.reuters.com/c'
    pg.evaluate("([k, a, k2, b]) => { mock.page[k] = a; mock.page[k2] = b; }", [A, art('First article about markets today'), B, {**art('Second article about rates today'), 'ms': 400}])
    push(pg, {'text': 'First article ' + A, 'title': 'First article'})
    pg.wait_for_selector('.r-title'); assert 'First article' in pg.inner_text('.r-title'); assert not jina
    pg.evaluate('window.scrollTo(0, 600)'); pg.wait_for_timeout(100)
    # okuyucu açıkken ikinci paylaşım: ilk yazının yeri korunur; geç gelen sonuç yeni açılanın üstüne yazmaz
    push(pg, {'text': B}); pg.wait_for_timeout(100)
    push(pg, {'text': A}); pg.wait_for_selector('.r-title'); pg.wait_for_timeout(700)
    assert 'First article' in pg.inner_text('.r-title'), pg.inner_text('.r-title')
    assert abs(pg.evaluate('scrollY') - 600) < 5, pg.evaluate('scrollY')
    assert pg.evaluate("articles.some(a => a.title.startsWith('Second'))"), 'geç gelen yazı kütüphaneye kaydedilmeli'
    # geri: kelime paneli → okuyucu → kütüphane → çıkış
    pg.click('#readerBody .w >> nth=12'); pg.wait_for_selector('#sheet:not([hidden])')
    assert pg.evaluate('lensNative.back()') and pg.evaluate("$('#sheet').hidden && currentView === 'reader'")
    assert pg.evaluate('lensNative.back()'); pg.wait_for_function("currentView === 'read'")
    pg.evaluate("show('list')"); assert pg.evaluate('lensNative.back()') and pg.evaluate("currentView === 'read'")
    assert pg.evaluate('lensNative.back()') is False
    # hepsi başarısız: Jina sonrası telefon da denenir, hata ekranında Lens Seçim'e yönlendirme yok
    pg.evaluate("u => { importArticle(u) }", C); pg.wait_for_selector('#readerBody .fail', timeout=20000)
    assert jina and calls(pg, 'page')[-1][1] == C; assert 'intent:' not in pg.inner_html('#readerBody .fail') and 'Open with phone' not in pg.inner_text('#readerBody .fail')
    # Reddit
    R = 'https://www.reddit.com/r/x/comments/abc1/t'
    pg.evaluate("([u, d]) => { mock.reddit[u] = d; }", [R, {'path': '/r/x/comments/abc1/t', 'via': 'json', 'j': [{'data': {'children': [{'kind': 't3', 'data': {'title': 'Reddit title', 'selftext': 'Some body text here for reading.', 'is_self': True, 'author': 'u', 'subreddit': 'x', 'score': 5}}]}}, {'data': {'children': []}}]}])
    push(pg, {'text': R}); pg.wait_for_selector('.r-title'); assert 'Reddit title' in pg.inner_text('.r-title')
    # tweet
    push(pg, {'text': 'https://x.com/a/status/123'}); pg.wait_for_function("rd.art && rd.art.id === 'tweet:123'")
    # metin paylaş → kaydet → uygulama arka plana
    push(pg, {'text': 'give up'}); assert pg.evaluate("currentView") == 'add' and pg.input_value('#addText') == 'give up'
    pg.click('#saveBtn'); pg.wait_for_function("calls.some(c => c[0] === 'close')", timeout=5000)
    assert pg.evaluate("currentView") == 'read'
    # yeni paylaşım öncekinin seçimini ve tweet'ini taşımaz
    push(pg, {'text': 'one two three four five'}); pg.evaluate("addState.selected.add(1); addState.tweet = {text: 'x'}")
    push(pg, {'text': 'six seven eight nine ten'}); assert pg.evaluate("addState.selected.size === 0 && !addState.tweet && addState.fromShare")
    # yüklenirken çıkınca ekranın önüne geçmez ama kaydedilir; iki kez paylaşılan bağlantı tek kayıt; sondaki noktalama atılır
    D = 'https://www.reuters.com/d'; pg.evaluate("([k, a]) => { mock.page[k] = a; }", [D, {**art('Fourth article about bonds today'), 'ms': 400}])
    push(pg, {'text': 'Fourth (' + D + ').'}); push(pg, {'text': D}); pg.wait_for_timeout(150); pg.evaluate("lensNative.back(); show('add')")
    pg.wait_for_function("articles.some(a => a.title.startsWith('Fourth'))"); pg.wait_for_timeout(500)
    st = pg.evaluate("[currentView, articles.filter(a => a.title.startsWith('Fourth')).map(a => a.id + a.url), history.state]"); assert st[0] == 'add' and len(st[1]) == 1, st
    # ses
    pg.evaluate("window.ends = 0; for (const t of ['one', 'two']) { const u = new SpeechSynthesisUtterance(t); u.onend = () => ends++; speechSynthesis.speak(u); }")
    pg.wait_for_function('ends === 2'); assert [x[1] for x in calls(pg, 'speak')][-2:] == ['one', 'two']
    pg.evaluate("mock.tts = 'error'; openArticle(articles[0].id).then(() => readBlocksFrom(0))"); pg.wait_for_function('rd.reading === true'); pg.wait_for_function('rd.reading === false')
    # pano: yalnız değişince okunur, bir kez önerilir
    pg.evaluate("show('list')"); n = len(calls(pg, 'clip')); pg.evaluate('checkClipboard()'); pg.wait_for_timeout(100); assert len(calls(pg, 'clip')) == n
    pg.evaluate("mock.clip = 'a brand new phrase'; mock.stamp = '5'; lensNative.focus()"); pg.wait_for_selector('#clipBanner:not([hidden])')
    n = len(calls(pg, 'clip')); pg.evaluate('lensNative.focus()'); pg.wait_for_timeout(100); assert len(calls(pg, 'clip')) == n
    push(pg, {'view': 'add', 'paste': '1'}); pg.wait_for_function("$('#addText').value === 'a brand new phrase'")
    # dosya kaydetme: parçalı, Türkçe karakterli büyük içerik bozulmaz
    ok = pg.evaluate("""async () => { const s = 'şğıİ çöü — “x” '.repeat(150000); await nativeSaveBlob('y.json', new Blob([s], { type: 'application/json' }));
      return new TextDecoder().decode(Uint8Array.from(mock.saved, c => c.charCodeAt(0))) === s && mock.name === 'y.json'; }"""); assert ok
    # klavye ve ayarlar
    pg.evaluate('lensNative.keyboard(true)'); assert not pg.is_visible('.tabs'); pg.evaluate('lensNative.keyboard(false)'); assert pg.is_visible('.tabs')
    pg.evaluate("show('settings')"); pg.click('#appUpd'); pg.wait_for_function("$('#toast').textContent.includes('up to date')")
    pg.evaluate("mock.upd = JSON.stringify({ code: 9, name: '1.9', current: 1 })"); pg.click('#appUpd'); pg.wait_for_function("calls.some(c => c[0] === 'install')")
    pg.locator('#appUpd').scroll_into_view_if_needed(); pg.screenshot(path=OUT + '/native_settings.png')
    # kenardan kenara: boşluklar CSS'e gelir; geri tuşu açık kartı ve seçimi kapatır; kapağın üstünde saat beyaz
    assert pg.evaluate("[safeTop(), getComputedStyle(document.documentElement).getPropertyValue('--safe-b').trim()]") == [40, '20px']
    pg.evaluate("lensNative.insets(30, 10)"); assert pg.evaluate('safeTop()') == 30
    pg.evaluate("show('read')"); pg.wait_for_selector('.hero'); pg.wait_for_function("calls.filter(c => c[0] === 'bars').pop()[2] === false")
    pg.evaluate("show('list'); openCardView(cards[0].id)"); assert pg.evaluate('lensNative.back()'); pg.wait_for_function("!openCard && currentView === 'list'")
    pg.evaluate("toggleSelect(cards[0].id, { noun: 'kart', render: renderList })"); assert pg.evaluate('lensNative.back()') and pg.evaluate("!sel.opt && currentView === 'list'")
    # okuyucu teması çubuk rengine yansır
    pg.evaluate("store.set('readTheme', 'sepia'); openArticle(articles[0].id)"); pg.wait_for_function("calls.filter(c => c[0] === 'bars').pop()[1] === '#f4ecd8'")
    b.close()
srv.terminate(); print('errs', errs)
