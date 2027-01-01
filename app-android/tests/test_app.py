"""Lens Android uygulamasının uçtan uca testleri (emülatör ya da adb'ye bağlı telefon).
    python3 app-android/tests/test_app.py             # hepsi
    python3 app-android/tests/test_app.py book tts    # yalnız bu senaryolar
Her senaryo verisi silinmiş uygulamayla başlar; biri kalırsa diğerleri sürer. Çıktılar: app-android/tests/out/
DİKKAT: uygulamanın verisini siler — yalnız test paketiyle (LENS_PKG) çalıştır."""
import http.server, json, os, random, re, socketserver, sys, threading, time, traceback, urllib.request, zipfile
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import emu
from emu import Emu, TestFail, poll

ROOT = os.path.dirname(os.path.dirname(emu.HERE))
HOST = '10.0.2.2'  # emülatörden bilgisayara
SCENARIOS = {}
NET = {'offline', 'live_net'}  # yakalanmamış ağ hatası burada yalnız uyarıdır


def scenario(fn):
    SCENARIOS[fn.__name__] = fn
    return fn


def check(ok, msg):
    if not ok:
        raise TestFail(msg)


# ---------- örnek içerik ----------
PROSE = {
    'harbor': ['The harbor was quiet when she finally decided to walk along the narrow road toward the old lighthouse.',
               'Her grandfather had kept his notebooks there, full of careful observations about the weather and the tides.',
               'Most people in the village believed that the building would never open again, but she was not so sure.',
               'Every morning she carried a small lamp up the stairs and wrote down what she could see from the window.',
               'After a few weeks the fishermen began to ask her for advice before they took their boats out to sea.'],
    'garden': ['A small garden can change the way a whole street feels during the long summer months.',
               'When the neighbours started to plant tomatoes and herbs, they also started to talk to each other.',
               'Children learned where their food came from, and older people found a reason to spend time outside.',
               'The project needed very little money, although it did require patience and a great deal of water.',
               'By the end of the year the city had decided to support similar gardens in other parts of the town.'],
}


def prose(key, n):
    """n paragraf sade İngilizce; her paragraf farklı sırayla başlar."""
    s = PROSE[key]
    return [' '.join(s[(i + j) % len(s)] for j in range(4)) for i in range(n)]


class Pages(BaseHTTPRequestHandler):
    def do_GET(self):
        key = self.path.strip('/').split('.')[0]
        ok = key in PROSE
        title = f'The story of the {key} and its people'
        body = (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{title}</title><meta name="viewport" content="width=device-width"></head><body>'
                f'<nav><a href="/">Home</a> <a href="/about">About</a></nav><main><article><h1>{title}</h1>{"".join(f"<p>{p}</p>" for p in prose(key, 12))}</article></main>'
                '<footer>Example footer</footer></body></html>') if ok else 'yok'
        self.send_response(200 if ok else 404)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(body.encode())

    def log_message(self, *a): pass


def start_server():
    socketserver.ThreadingTCPServer.daemon_threads = True
    s = socketserver.ThreadingTCPServer(('0.0.0.0', 0), Pages)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_address[1]


def make_epub(path):
    """İki bölümlü, ilk bölümü birkaç ekran süren EPUB3."""
    x = lambda body: f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>{body}</body></html>'
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Quiet Harbor</dc:title><dc:creator>Ada Lowell</dc:creator><dc:identifier id="id">x</dc:identifier></metadata>'
                   '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cov" href="cover.png" media-type="image/png" properties="cover-image"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
        z.writestr('OEBPS/nav.xhtml', x('<nav epub:type="toc"><ol><li><a href="ch1.xhtml">The Road</a></li><li><a href="ch2.xhtml">The Garden</a></li></ol></nav>'))
        with open(os.path.join(ROOT, 'icon-192.png'), 'rb') as f: z.writestr('OEBPS/cover.png', f.read())
        z.writestr('OEBPS/ch1.xhtml', x('<h1>The Road</h1>' + ''.join(f'<p>{p}</p>' for p in prose('harbor', 30))))
        z.writestr('OEBPS/ch2.xhtml', x('<h1>The Garden</h1>' + ''.join(f'<p>{p}</p>' for p in prose('garden', 10))))


# ---------- ortak adımlar ----------
def seed_card(e, term='reluctant', context='She was reluctant to open the old door.'):
    """AI'sı hazır kart: internet ve anahtar gerekmez."""
    ai = {'type': 'word', 'term': term, 'ipa': '', 'pos': 'sıfat', 'meaning_tr': 'isteksiz', 'explanation_tr': 'Bir şeyi yapmak istemeyen.', 'context_tr': '', 'examples': [], 'synonyms': [], 'key_phrases': []}
    e.js("saveCard({ id: uid(), term: %s, context: %s, source: '', tweet: null, createdAt: now(), status: 'ready', ai: %s, error: null, seen: 1, srs: SRS.fresh() }).then(() => true)"
         % (json.dumps(term), json.dumps(context), json.dumps(ai)))


def seed_article(e, key='harbor', url='', open_=True):
    """Kütüphaneye uzun bir yazı koyar (okuyucuda açılır)."""
    e.js('importTextArticle(%s, %s, %s).then(() => true)' % (json.dumps('\n\n'.join(prose(key, 14))), json.dumps(f'The story of the {key} and its people'), json.dumps(url)))
    e.wait_for("currentView === 'reader' && rd.art && document.querySelectorAll('#readerBody .w').length > 100")
    if not open_:
        e.js("show('read')")


def tab(e, view):
    e.tap(f'.tabs button[data-view="{view}"]', scroll=False)
    e.wait_for(f"currentView === '{view}' && !document.querySelector('#view-{view}').hidden", 8, f'{view} sekmesi')


def mark(e):
    """Sayfanın yeniden yüklenmediğini anlamak için iz."""
    v = random.randrange(1 << 30)
    e.js(f'window.__testMark = {v}')
    return lambda msg: check(e.js('window.__testMark') == v, 'sayfa yeniden yüklendi, durum kayboldu: ' + msg)


def has_card(term):
    return f'cards.some((c) => c.term.toLowerCase() === {json.dumps(term.lower())})'


def no_bars(e, where, *sels):
    bad = e.behind_bars(*sels)
    check(not bad, f'{where}: sistem çubuğunun altında kalıyor → ' + '; '.join(bad[:4]))


# ---------- senaryolar ----------
@scenario
def start(e):
    e.stop()
    r = e.launch()
    e.note(f"açılış: {r['total']} ms ({r['state']}), kullanıma hazır {r['ready']} sn")
    check(e.js('currentView') == 'read' and e.js("!document.querySelector('#view-read').hidden && !document.querySelector('#paneLib').hidden"), 'uygulama Oku → Kütüphanem ile açılmadı')
    check(e.js("typeof window.LensNative !== 'undefined'"), 'LensNative köprüsü yok')
    fonts = e.js("""Promise.all(['Figtree Variable', 'Newsreader Variable'].map((f) => document.fonts.load(`16px '${f}'`).then((x) => x.length ? '' : f, () => f))).then((x) => x.filter(Boolean))""")
    check(not fonts, f'yazı tipi yüklenmedi: {fonts}')
    n = e.js('loadOxford().then(() => Object.keys(OX).length)')
    check(n > 4000 and e.js("oxLookup('structures')?.word") == 'structure', f'oxford.json eksik: {n} başlık')
    check(e.js('innerWidth > 300 && document.documentElement.scrollWidth <= innerWidth + 1'), 'sayfa ekrandan taşıyor')
    e.js('1')  # bekleyen hata bildirimlerini al
    check(not e.exceptions, f'JS hatası: {e.exceptions[:3]}')


@scenario
def tabs(e):
    problems = []
    for v in ('review', 'add', 'list', 'settings', 'read'):
        tab(e, v)
        e.shot('tabs-' + v)
        problems += [f'{v}: {b}' for b in e.behind_bars('#title', '.tabs button .ico', '.tabs button')]
    check(not problems, 'sistem çubuğunun altında kalıyor → ' + '; '.join(problems[:6]))


@scenario
def save_word(e):
    tab(e, 'add')
    e.tap('#addText')
    e.wait_for("document.activeElement === document.querySelector('#addText')", 8)
    e.type_text('give up')
    e.wait_for("document.querySelector('#addText').value.trim().toLowerCase() === 'give up'", 10, "yazılan metin kutuda")
    e.hide_ime()
    check(e.js('currentView') == 'add', 'geri tuşu klavyeyi kapatmak yerine ekrandan çıktı')
    e.tap('#saveBtn')
    e.wait_for(has_card('give up'), 10, 'kart kaydı')
    tab(e, 'list')
    e.wait_for("[...document.querySelectorAll('#cardList .t')].some((x) => /give up/i.test(x.textContent))", 8, 'kart listede')
    e.stop()
    e.launch()
    check(e.js(has_card('give up')), 'kart uygulama kapanınca kayboldu')


@scenario
def delete_card(e):
    seed_card(e)
    tab(e, 'list')
    x, y = e.js("(() => { const r = document.querySelector('#cardList .item .head').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    e.swipe_css(x, y, x, y, 900)  # basılı tut → seçilir
    e.wait_for("sel.ids.size === 1 && !document.querySelector('#selBar').hidden", 8, 'basılı tutunca seçme')
    e.shot('delete_card-secim')
    no_bars(e, 'seçim barı', '#selBar button')
    e.tap('#selBar [data-sel="del"]', scroll=False)
    e.wait_for('cards.length === 0', 10, 'kartın silinmesi')


@scenario
def share_text(e):
    e.stop()
    text = 'Don\'t "give up" on it — 100% of us & more + çay #1, okay?'
    e.share(text)
    e.wait_ready()
    e.wait_for(f"currentView === 'add' && document.querySelector('#addText').value === {json.dumps(text)}", 20, 'paylaşılan metin Ekle ekranında aynen')
    e.tap("js:[...document.querySelectorAll('#tokens .w')].find((x) => x.textContent === 'give')")
    e.tap("js:[...document.querySelectorAll('#tokens .w')].find((x) => x.textContent === 'up')")
    e.wait_for("document.querySelector('#targetPreview').textContent === 'give up'", 5, 'dokunarak kalıp seçme')


@scenario
def process_text(e):
    e.process_text('resilience')
    e.wait_for("currentView === 'add' && document.querySelector('#addText').value === 'resilience'", 20, 'seçilen metin Ekle ekranında')
    e.wait_front()


def share_page_once(e, key):
    url = f'http://{HOST}:{e.http}/{key}.html'
    e.share(url, f'The story of the {key}')
    e.wait_for(f"currentView === 'reader' && rd.art && rd.art.url === {json.dumps(url)} && document.querySelectorAll('#readerBody .w').length > 100", 60, f'{key} yazısı okuyucuda')
    e.wait_front()
    txt = e.js("document.querySelector('#readerBody').innerText")
    check(PROSE[key][2] in txt and 'Example footer' not in txt, 'yazı metni eksik ya da sade değil')
    check(e.js('rd.art.via') == 'telefon', f"yazı telefonda açılarak gelmedi: {e.js('rd.art.via')}")


@scenario
def share_page(e):
    e.stop()
    share_page_once(e, 'harbor')
    no_bars(e, 'okuyucu', '.r-bar .r-btn')
    check(e.js("DB.all('articles').then((a) => a.length)") == 1, 'yazı kütüphaneye kaydedilmedi')


@scenario
def share_while_running(e):
    seed_card(e)
    tab(e, 'list')
    same, pid = mark(e), e.pid()
    share_page_once(e, 'harbor')
    same('ilk paylaşımda')
    share_page_once(e, 'garden')
    same('ikinci paylaşımda')
    check(e.pid() == pid, 'uygulama süreci yeniden başladı')
    check(e.js(has_card('reluctant')), 'kart kayboldu')
    e.back()
    e.wait_for("currentView === 'read' && document.querySelectorAll('#view-read [data-open]').length === 2", 10, 'geri → kütüphanede iki yazı')


@scenario
def close_after_save(e):
    e.js("store.set('closeAfterSave', false)")
    e.share('stubborn')
    e.wait_for("currentView === 'add' && document.querySelector('#addText').value === 'stubborn'", 20)
    e.tap('#saveBtn')
    e.wait_for(has_card('stubborn'))
    time.sleep(4)  # kapanma 1,8 sn sonra olurdu
    check(e.is_front(), 'ayar kapalıyken uygulama yine de kapandı')
    e.js("store.set('closeAfterSave', true)")
    e.share('reluctant')
    e.wait_for("currentView === 'add' && document.querySelector('#addText').value === 'reluctant'", 20)
    e.tap('#saveBtn')
    e.wait_front(False, 12)
    e.launch()
    check(e.js(has_card('reluctant')), 'kart kaydedilmeden kapandı')


@scenario
def reader_word(e):
    seed_article(e)
    no_bars(e, 'okuyucu', '.r-bar .r-btn')
    time.sleep(2)
    before = e.pixels()
    e.js("window.__t = {}; new MutationObserver(() => { if (!__t.dom) { __t.dom = performance.now(); requestAnimationFrame(() => { __t.raf = performance.now(); }); } }).observe(document.querySelector('#sheet'), {attributes: true}); 1")
    e.tap("js:[...document.querySelectorAll('#readerBody .r-text .w')].find((x) => x.textContent === 'decided')")
    e.wait_for("!document.querySelector('#sheet').hidden && document.querySelector('.sh-term').textContent === 'decided'", 8, 'kelime paneli')
    ox = e.js("document.querySelector('.sh-ox')?.textContent || ''")
    check('Oxford 3000' in ox and 'decide' in ox, f'Oxford bilgisi yok: {ox!r}')
    # panel yalnız DOM'da değil, ekranda da görünmeli: alt yarıdaki pikseller değişene kadar geçen süre
    t0 = time.monotonic()
    def painted():
        w, h, d = e.pixels()
        at = [(y * w + x) * 4 for x in range(20, w - 20, 40) for y in range(int(h * .6), int(h * .9), 20)]
        return sum(before[2][i:i + 3] != d[i:i + 3] for i in at) > len(at) * .1
    try: poll(painted, 15, 'kelime panelinin ekrana çizilmesi')
    finally:
        e.note(f"panel ekranda: {time.monotonic() - t0:.1f} sn sonra · " + e.js("JSON.stringify({raf: __t.raf ? Math.round(__t.raf - __t.dom) : null, vis: document.visibilityState, focus: document.hasFocus(), h: innerHeight, rect: document.querySelector('#sheet').getBoundingClientRect().toJSON()})"))
        e.note('gfx: ' + ' '.join(re.findall(r'(?:Total frames rendered|Janky frames|90th percentile|50th percentile): [^\n]+', e.sh('dumpsys', 'gfxinfo', e.pkg))[:4]))
        e.shot('reader_word-panel')
    no_bars(e, 'kelime paneli', '#sheet .sh-actions button')
    e.back()
    e.wait_for("document.querySelector('#sheet').hidden", 8, 'geri → panel kapanır')
    check(e.js('currentView') == 'reader', 'geri tuşu paneli kapatırken okuyucudan da çıktı')
    w, h = e.js('[innerWidth, innerHeight]')
    for _ in range(3):
        e.swipe_css(w * .5, h * .8, w * .5, h * .25)
    e.wait_for('scrollY > 200', 10, 'kaydırma')
    last = [None]
    def still():  # parmak kalkınca kayma sürer: 1,5 sn yerinde durana kadar bekle
        was, last[0] = last[0], e.js('scrollY')
        if was == last[0]: return True
        time.sleep(1.5)
    poll(still, 20, 'kaymanın durması')
    y = last[0]
    check(abs(e.js('rd.art.scrollY') - y) < 2, 'okuma yeri not edilmedi')
    e.back()
    e.wait_for("currentView === 'read'", 8, 'geri → kütüphane')
    check(e.is_front(), 'okuyucudan geri uygulamadan çıkardı')
    e.tap('#view-read [data-open] .lib-title')
    e.wait_for(f"currentView === 'reader' && Math.abs(scrollY - {y}) < 40", 10, f'okuma yeri ({y:.0f} px) geri gelir')


@scenario
def back_exit(e):
    seed_card(e)
    tab(e, 'list')
    e.back()
    e.wait_for("currentView === 'read'", 8, 'başka sekmede geri → Oku')
    check(e.is_front(), 'Kartlar’da geri uygulamadan çıkardı')
    same, pid = mark(e), e.pid()
    e.back()
    e.wait_front(False, 10)
    check(e.pid() == pid, 'Oku’da geri uygulamayı öldürdü')
    r = e.launch()
    e.note(f"dönüş: {r['total']} ms ({r['state']})")
    same('ana ekrandan dönüşte')
    check(e.pid() == pid, 'dönüşte süreç yeni')


@scenario
def book(e):
    path = os.path.join(emu.OUT, 'lens-kitap.epub')
    make_epub(path)
    e.rm_downloads('lens-kitap')
    e.push(path, 'lens-kitap.epub')
    tab(e, 'add')
    e.tap('#bookAddBtn')
    e.pick_document('lens-kitap.epub')
    e.wait_for("currentView === 'reader' && rd.art?.kind === 'book' && document.querySelectorAll('#bkPages .w').length > 100 && bk.n >= 4", 30, 'kitabın açılması')
    check(e.js('rd.art.title') == 'The Quiet Harbor' and e.js('rd.art.chapters.length') == 2, 'kitap bilgisi yanlış')
    no_bars(e, 'kitap', '.r-bar .r-btn', '.bk-foot > *')
    e.shot('book-sayfa1')
    settled = "Math.abs(document.querySelector('#bkPages').scrollLeft - bk.page * bk.W) < 2"
    e.wait_for(f'document.fonts.status === "loaded" && {settled}')
    w, h = e.js('[innerWidth, innerHeight]')
    e.tap_css(w - 8, h * .5)
    e.wait_for(f'bk.page === 1 && {settled}', 8, 'sağ kenara dokununca 2. sayfa')
    e.swipe_css(w * .8, h * .5, w * .25, h * .5, 200)
    e.wait_for(f'bk.page === 2 && {settled}', 20, 'kaydırınca 3. sayfa')
    pos = e.js('rd.art.pos')
    e.wait_for(f"DB.all('articles').then((a) => JSON.stringify(a[0].pos) === {json.dumps(json.dumps(pos, separators=(',', ':')))})", 10, 'konumun depoya yazılması')
    e.stop()
    e.launch()
    e.tap('#view-read [data-open] .lib-title')
    e.wait_for("rd.art?.kind === 'book' && document.querySelectorAll('#bkPages .w').length > 100", 20, 'kitabın yeniden açılması')
    e.wait_for(f'bk.ch === {pos["ch"]} && bk.page === 2', 8, 'kaldığın sayfa')


@scenario
def tts(e):
    say = """new Promise((res) => {
        const t0 = Date.now(), done = (r) => res([r, Date.now() - t0]);
        setTimeout(() => done('hang'), 25000);
        const u = new SpeechSynthesisUtterance('Hello, this is a short test.');
        u.lang = 'en-US'; u.onend = () => done('end'); u.onerror = (x) => done('error: ' + (x.error || '?'));
        speechSynthesis.speak(u); })"""
    check(e.js("'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function'"), 'speechSynthesis yok')
    r, ms = e.js(say, timeout=35, gesture=True)
    check(r != 'hang', '25 sn içinde ne onend ne onerror geldi')
    e.note(f"{r} ({ms} ms), {e.js('speechSynthesis.getVoices().length')} ses")
    if r != 'end':
        e.warn('emülatörde konuşma sesi yok: ' + r)
        return
    # okuyucudaki "Sesli oku" + durdurma, sonra yeniden konuşabilme
    seed_article(e)
    e.tap('#rListen', scroll=False)
    e.wait_for("rd.reading && document.querySelector('.rb.reading') && speechSynthesis.speaking", 10, 'yazının sesli okunması')
    e.tap('#rListen', scroll=False)
    e.wait_for('!rd.reading && !speechSynthesis.speaking', 10, 'sesin durması')
    r, _ = e.js(say, timeout=35, gesture=True)
    check(r == 'end', f'durdurduktan sonra konuşmadı: {r}')


def set_clipboard(e, text):
    """Panoya metin koyar: önce pano API'si, olmazsa kopyalama komutu, o da olmazsa kopyala tuşu."""
    t = json.dumps(text)
    pre = f"(() => {{ const a = document.createElement('textarea'); a.id = '__t'; a.value = {t}; a.style.cssText = 'position:fixed;top:90px;left:0;z-index:99'; document.body.append(a); a.focus(); a.select(); return document.execCommand('copy'); }})()"
    try:
        if e.js(f"Promise.race([navigator.clipboard.writeText({t}).then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 3000))])", gesture=True):
            return
    except emu.JSError: pass
    try:
        if not e.js(pre, gesture=True):
            e.key('278')  # KEYCODE_COPY
            time.sleep(.5)
    finally:
        e.js("document.querySelector('#__t')?.remove()")


@scenario
def clipboard(e):
    text = 'a blessing in disguise'
    tab(e, 'add')
    set_clipboard(e, text)
    e.tap('#pasteBtn')
    e.wait_for(f"document.querySelector('#addText').value === {json.dumps(text)}", 8, 'Yapıştır düğmesi panodaki metni getirmeli')


@scenario
def shortcuts(e):
    e.stop()
    e.launch('--es', 'view', 'review')
    e.wait_for("currentView === 'review'", 10, 'Tekrar kısayolu (kapalıyken)')
    set_clipboard(e, 'against all odds')
    e.home()
    e.launch('--es', 'view', 'add', '--ez', 'paste', 'true')
    e.wait_for("currentView === 'add' && document.querySelector('#addText').value === 'against all odds'", 10, 'Yapıştır kısayolu (açıkken)')


@scenario
def export_import(e):
    e.rm_downloads('lens-backup')
    seed_card(e)
    seed_card(e, 'stubborn', 'He was too stubborn to ask for help.')
    tab(e, 'settings')
    e.tap('#exportBtn')
    name = poll(lambda: e.downloads('lens-backup-'), 20, 'yedek dosyasının İndirilenler’e yazılması')[0].strip()
    def valid():
        try: return json.loads(e.read_download(name))
        except ValueError: return None
    data = poll(valid, 10, 'yedeğin geçerli JSON olması')
    check(name.endswith('.json') and sorted(c['term'] for c in data['cards']) == ['reluctant', 'stubborn'], f'yedek içeriği yanlış: {name}')
    e.fresh()
    check(e.js('cards.length') == 0, 'veri silinmedi')
    tab(e, 'settings')
    e.tap("js:document.querySelector('#importFile').closest('label')")
    e.pick_document(name)
    e.wait_for('cards.length === 2', 15, 'kartların geri gelmesi')
    check(e.js("cards.find((c) => c.term === 'reluctant').ai.meaning_tr") == 'isteksiz', 'kartın anlamı (Türkçe karakterler) bozuldu')


@scenario
def external_link(e):
    url = f'http://{HOST}:{e.http}/garden.html'
    seed_article(e, url=url)
    same, page = mark(e), e.js('location.href')
    e.tap('#readerBody .r-end a')
    poll(lambda: e.foreground() not in (('', ''), (e.pkg, emu.CLS + '.MainActivity')), 15, 'bağlantının tarayıcıda açılması')
    fg = e.foreground()
    e.note('açan: ' + '/'.join(fg))
    e.note('kıyas, Chrome çizimi: ' + ' '.join(re.findall(r'(?:Total frames rendered|90th percentile|50th percentile): [^\n]+', e.sh('dumpsys', 'gfxinfo', 'com.android.chrome'))[:3]))
    check(fg[0] != e.pkg, f'bağlantı tarayıcı yerine uygulamada açıldı: {fg}')
    time.sleep(2)
    e.shot('external_link-tarayici')
    for _ in range(3):
        if e.is_front(): break
        e.back()
        time.sleep(1.5)
    if not e.is_front():
        e.warn('tarayıcıdan geri tuşuyla dönülmedi')
        e.launch()
    same('bağlantı açılınca')
    check(e.js('location.href') == page and e.js("currentView === 'reader'"), 'Lens açık yazıda kalmadı')


@scenario
def rotate_dark(e):
    seed_article(e, open_=False)
    tab(e, 'settings')  # Oku'da saatin arkasında kapak var
    same = mark(e)
    def looks(dark):
        e.night(dark)
        e.wait_for(f"matchMedia('(prefers-color-scheme: dark)').matches === {str(dark).lower()}", 15, f"sayfanın {'koyu' if dark else 'açık'} temaya geçmesi")
        same('tema değişince')
        ins, why = e.insets(), ['']
        geo = e.to_device((0, 0, e.js('innerWidth'), e.js('innerHeight')))
        areas = {'durum çubuğu': ins.get('statusBars'), 'gezinme çubuğu': ins.get('navigationBars'), 'sayfa': geo}
        def right():
            px, bad = e.pixels(), []
            for n, b in areas.items():
                if not b: continue
                bg, con = e.region_colors(px, b, 9 if n == 'sayfa' else 2)
                if (bg < 110) != dark: bad.append(f'{n} zemini {bg:.0f}/255')
                elif con < 80 and n != 'sayfa': bad.append(f'{n} simgeleri okunmuyor (kontrast {con:.0f})')
            why[0] = '; '.join(bad)
            return not bad
        poll(right, 10, lambda: f"{'koyu' if dark else 'açık'} temada {why[0]}", 0.7)
        e.shot('rotate_dark-' + ('koyu' if dark else 'acik'))
    looks(True)
    looks(False)
    e.rotate(True)
    time.sleep(2)
    e.shot('rotate_dark-yatay')
    same('ekran dönünce')
    e.note('yatay: ' + ('döndü' if e.js('innerWidth > innerHeight') else 'dik kaldı (kilitli)'))
    if e.js('innerWidth > innerHeight'):
        no_bars(e, 'yatay', '#title', '.tabs button .ico')
    e.rotate(False)
    e.wait_for('innerHeight > innerWidth', 10)
    same('ekran geri dönünce')


@scenario
def keyboard(e):
    tab(e, 'add')
    e.tap('#addText')
    poll(e.ime_shown, 15, 'ekran klavyesinin açılması')
    ime = poll(lambda: e.insets().get('ime'), 8, 'klavye ölçüsü')
    field = lambda: e.to_device(e.css_box('document.activeElement'))
    poll(lambda: field().b <= ime.t + 1 and field().t >= e.insets()['statusBars'].b - 1, 8, lambda: f'metin kutusu görünmeli (kutu {field()}, klavye üstü {ime.t})')
    e.type_text('hello')
    e.wait_for("/hello/i.test(document.querySelector('#addText').value)", 8)
    e.shot('keyboard-acik')
    # ekranın altındaki bir kutu da klavyenin altında kalmamalı
    e.hide_ime()
    tab(e, 'settings')
    e.tap('#apiKey')
    poll(e.ime_shown, 15, 'ayarlarda klavyenin açılması')
    poll(lambda: field().b <= e.insets().get('ime', ime).t + 1, 8, 'anahtar kutusu klavyenin üstünde görünmeli')


@scenario
def offline(e):
    seed_card(e)
    seed_article(e, open_=False)
    e.stop()
    e.network(False)
    try:
        r = e.launch()
        e.note(f"internetsiz açılış: {r['ready']} sn")
        e.wait_for("!navigator.onLine && !document.querySelector('#netBadge').hidden", 10, '"Offline" rozeti')
        check(e.js('Object.keys(OX).length') > 4000, 'Oxford listesi internetsiz yüklenmedi')
        tab(e, 'list')
        e.tap('#cardList .head .t')
        e.wait_for("openCard && document.querySelector('#cardView').textContent.includes('reluctant')", 8, 'kart açılır')
        time.sleep(1)
        no_bars(e, 'açık kart', '#cvBack', '.cv-foot button', '.cv-top h1')
        e.shot('offline-kart')
        e.back()
        e.wait_for("!openCard && currentView === 'list'", 8, 'geri → kart kapanır')
        tab(e, 'read')
        e.tap('#view-read [data-open] .lib-title')
        e.wait_for("currentView === 'reader' && document.querySelectorAll('#readerBody .w').length > 100", 10, 'yazı açılır')
        e.shot('offline-okuyucu')
    finally:
        e.network(True)
    e.wait_for("navigator.onLine && document.querySelector('#netBadge').hidden", 30, 'internet dönünce rozetin kalkması')


def runner_can(url):
    """Aynı adrese bilgisayardan ulaşılabiliyor mu? (Servis mi çökük, uygulama mı bozuk?)"""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=20) as r:
            return bool(json.load(r))
    except Exception:
        return False


@scenario
def live_net(e):
    e.network(True)
    bad = []
    def net(name, url, fn):
        try: fn()
        except TestFail as x:
            (bad.append if runner_can(url) else e.warn)(f'{name}: {x}')
    def feed():
        tab(e, 'read')
        e.tap('#paneDiscBtn')
        try: e.wait_for("document.querySelectorAll('#discList .disc-item').length > 0", 30, 'Keşfet akışı')
        except TestFail:
            e.js("loadFeed(true).then(() => drawDiscList(), () => 0).then(() => true)", timeout=25)
            e.wait_for("document.querySelectorAll('#discList .disc-item').length > 0", 5, 'Keşfet akışı')
        e.shot('live_net-kesfet')
    fx = 'https://api.fxtwitter.com/status/20'
    def tweet_fetch():
        r = e.js(f"fetch('{fx}').then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((j) => j.tweet ? 'ok' : 'boş yanıt', (x) => String(x))", timeout=30)
        check(r == 'ok', f'sayfadan istek: {r}')
    def tweet_share():
        e.share('https://x.com/jack/status/20')
        e.wait_for("currentView === 'reader' && rd.art?.tweet && /twttr/.test(rd.art.tweet.text)", 40, 'X bağlantısı okuyucuda tweet olarak açılır')
    net('Keşfet', e.js('FEED_URL'), feed)
    net('fxtwitter', fx, tweet_fetch)
    net('tweet paylaşımı', fx, tweet_share)
    check(not bad, ' · '.join(bad))


@scenario
def process_death(e):
    seed_card(e)
    seed_article(e, open_=False)
    e.wait_for("DB.all('articles').then((a) => a.length === 1)")
    old = e.pid()
    e.home()
    e.close()
    for _ in range(10):  # yalnız arka plandaysa öldürür; sistem uygulamayı arkaya alana kadar sürebilir
        e.sh('am', 'kill', e.pkg)
        time.sleep(1)
        if e.pid() != old: break
    else:
        e.sh('su', '0', 'kill', '-9', old)
        poll(lambda: e.pid() != old, 5, 'sürecin arka planda öldürülmesi')
        e.note('am kill yetmedi, kill -9 ile')
    r = e.launch()
    e.note(f"ölümden dönüş: {r['ready']} sn ({r['state']})")
    check(e.js(has_card('reluctant')), 'kart kayboldu')
    tab(e, 'read')
    e.wait_for("document.querySelectorAll('#view-read [data-open]').length === 1", 8, 'yazı kütüphanede')


@scenario
def update(e):
    """Ayarlar → Güncelle: test paketi güncellemeyi runner'daki sunucudan alır (Config.RELEASE). En sonda çalışır, uygulamayı yeni sürüme geçirir."""
    nxt = os.environ.get('LENS_NEXT')
    if not nxt: return e.warn('LENS_NEXT yok, atlandı')
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a): super().__init__(*a, directory=nxt)
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('0.0.0.0', 8777), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    e.sh('appops', 'set', e.pkg, 'REQUEST_INSTALL_PACKAGES', 'allow')
    seed_card(e)
    old = e.js('LensNative.versionCode()')
    tab(e, 'settings')
    e.tap('#appUpd')
    # Lens'in kendi düğmesinde de "Update" yazar: yalnız sistemin penceresine bakılır
    btn = poll(lambda: e.find([n for n in e.ui() if n.pkg != e.pkg], text=['Update', 'Install']), 60, 'sistemin kurulum penceresi')
    e.shot('update_dialog')
    e.tap_node(btn)
    want = f'versionCode={json.load(open(os.path.join(nxt, "version.json")))["code"]} '
    poll(lambda: want in e.sh('dumpsys', 'package', e.pkg), 60, 'yeni sürümün kurulması')
    e.close()
    time.sleep(8)  # sistem kurulumu bitirirken (paket yayınları) açılan süreci kapatır
    e.launch()
    check(e.js('LensNative.versionCode()') > old, 'sürüm değişmedi')
    check(e.js(has_card('reluctant')), 'güncellemede kart kayboldu')
    srv.shutdown()


# ---------- koşucu ----------
def reset(e):
    """Senaryo öncesi bilinen durum: dik, açık tema, internet var, ana ekran, boş veri."""
    e.night(False)
    e.rotate(False)
    e.network(True)
    e.ensure_net()
    e.key('HOME')
    e.clear_log()
    e.fresh()


def run(e, names):
    results = []
    for name in names:
        notes, warns = [], []
        e.note, e.warn = notes.append, warns.append
        t0, err = time.monotonic(), None
        try:
            try:
                reset(e)
                SCENARIOS[name](e)
            except Exception:
                # emülatör açılırken Google Play hizmetleri kendini günceller ve ona bağlı uygulamaları kapatır: bizim hatamız değil, bir kez yinele
                why = re.search(rf'Killing \d+:{re.escape(e.pkg)}/\S+ \(adj -?\d+\): (depends on provider com\.google\.\S+)', e.log())
                if not why: raise
                warns.append('sistem süreci kapattı, yinelendi: ' + why[1])
                reset(e)
                SCENARIOS[name](e)
        except Exception as x:
            err = str(x) if isinstance(x, TestFail) else f'{type(x).__name__}: {x}'
            if not isinstance(x, (TestFail, emu.PageGone, emu.JSError)): traceback.print_exc()
        secs, log = time.monotonic() - t0, ''
        try:
            e.shot(name)
            log = e.log()
            crash = e.crashes(log)
            if crash: err = ' · '.join(crash + ([err] if err else []))
            if e.exceptions:
                m = f'JS hatası: {e.exceptions[:3]}'
                if name in NET or err: warns.append(m)
                else: err = m
            if err:
                with open(os.path.join(emu.OUT, name + '.logcat.txt'), 'w') as f: f.write(log)
                keep = [l for l in log.splitlines() if e.pkg in l or 'ActivityTaskManager' in l or 'ActivityManager' in l or 'AndroidRuntime' in l or 'lowmemorykiller' in l]
                print('\n'.join('  | ' + l[:260] for l in keep[-45:]))
                with open(os.path.join(emu.OUT, name + '.ui.xml'), 'w') as f: f.write(e.ui_xml())
        except Exception as x:
            err = (err + ' · ' if err else '') + f'kayıt alınamadı: {x}'
        results.append((name, err, secs, notes, warns))
        print(f"{'FAIL' if err else 'OK  '} {name:20} {secs:5.1f} sn  {err or ''}" + ''.join(f'\n       {n}' for n in notes) + ''.join(f'\n       UYARI (WARN): {w}' for w in warns), flush=True)
    bad = [r[0] for r in results if r[1]]
    last = f'{len(results) - len(bad)}/{len(results)} geçti' + (' — başarısız: ' + ', '.join(bad) if bad else '')
    print('\n' + last)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        cell = lambda s: s.replace('|', '\\|').replace('\n', ' ')
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as f:
            f.write(f'### Lens uygulama testi: {last}\n\n| | Senaryo | Süre | Not |\n|---|---|---|---|\n' + ''.join(
                f"| {'FAIL' if er else 'WARN' if w else 'OK'} | {n} | {s:.0f} sn | {cell(' · '.join(([er] if er else []) + w + nt))} |\n" for n, er, s, nt, w in results))
    return 1 if bad else 0


if __name__ == '__main__':
    names = sys.argv[1:] or list(SCENARIOS)
    unknown = [n for n in names if n not in SCENARIOS]
    if unknown:
        sys.exit(f"bilinmeyen senaryo: {', '.join(unknown)}\nvar olanlar: {', '.join(SCENARIOS)}")
    e = Emu()
    e.http = start_server()
    e.prepare()
    sys.exit(run(e, names))
