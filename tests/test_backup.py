import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)  # ekran görüntüleri (git'e girmez)
FIX = _os.path.join(ROOT, 'tests', 'fixtures')
# tam yedek: kart + yazı + kitap + ayar dışa aktar → boş tarayıcıda içe aktar → birebir aynı; birleştirme, eski sürüm, bozuk dosya
import json, re, subprocess, sys, time, zipfile
from playwright.sync_api import sync_playwright

PORT = 8851
URL = f'http://localhost:{PORT}/'
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
import atexit; atexit.register(srv.terminate)
time.sleep(1)

EPUB = OUT + '/t-backup.epub'
def xhtml(body): return f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>{body}</body></html>'
with zipfile.ZipFile(EPUB, 'w') as z:
    z.writestr('mimetype', 'application/epub+zip')
    z.writestr('META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>')
    z.writestr('b.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Quiet Harbor</dc:title><dc:creator>Ada Lowell</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="pic" href="pic.png" media-type="image/png" properties="cover-image"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
    z.writestr('nav.xhtml', xhtml('<nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li><li><a href="c2.xhtml">Two</a></li></ol></nav>'))
    z.writestr('pic.png', open(_os.path.join(ROOT, 'icon-192.png'), 'rb').read())
    p = '<p>' + 'The harbor was quiet when she walked along the narrow road toward the old lighthouse. ' * 6 + '</p>'
    z.writestr('c1.xhtml', xhtml('<h1>One</h1>' + p * 6))
    z.writestr('c2.xhtml', xhtml('<h1>Two</h1>' + p * 2 + '<img src="pic.png" alt=""/>'))

T = 1760000000000
AI = {"type": "word", "term": "harbor", "ipa": "/x/", "pos": "isim", "meaning_tr": "liman — “ığüş”", "explanation_tr": "", "context_tr": "", "examples": [], "synonyms": [], "key_phrases": []}
def card(id, term, **k):
    return {**dict(id=id, term=term, context=f'She saw the {term} there.', source='', createdAt=T, status='ready', ai=dict(AI, term=term), error=None, seen=1,
                   srs=dict(due=T, interval=0, ease=2.5, reps=0, lapses=0)), **k}
def srs(**k): return {**dict(due=T, interval=0, ease=2.5, reps=0, lapses=0), **k}
def art(id, **k):
    return {**dict(id=id, url=f'https://e.com/{id}', title='Yazı ' + id, site='e.com', blocks=[{'t': 'p', 'text': 'The harbor was quiet. ' * 20}], words=80, minutes=1, createdAt=T, progress=0, scrollY=0, trans={}), **k}
CARDS = [card('c1', 'harbor', srs=srs(due=T + 9e8, interval=9, reps=3), lastReviewed=T + 100, sightings=[{'s': 'A harbor.', 'w': 'harbor', 'aid': 'zz', 'url': '', 'title': 't', 'site': 's', 'at': T}]),
         card('c2', 'road', ai=None, status='pending')]
ART = art('a1', trans={'0': 'Liman sessizdi.'}, showTr={'0': True}, looked=[{'w': 'quiet'}], progress=.4, lastOpened=T + 5)
STORE = {'apiKey': 'GEMINI-K', 'model': 'gemini-2.5-flash', 'autoSpeak': True, 'closeAfterSave': False, 'readSize': 22, 'readTheme': 'sepia', 'bookLH': 1.8,
         'srcOff': ['bbc'], 'aiCache': {'x|y': {'meaning_tr': 'bir'}, 'ortak|': {'meaning_tr': 'yedek'}}}
TRANSIENT = {'modelBlocked': {'m': 1}, 'svcLog': {'jina': {'ok': 1, 'fails': []}}, 'lastShare': {'text': 'x'}, 'lastClip': 'gizli', 'failedImport': {'url': 'u'}, 'feedCache': {'at': 1, 'data': {'sources': [], 'items': []}}}

errs = []
def context(b):
    c = b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True, service_workers='block')
    c.route(lambda u: not u.startswith(URL), lambda r: r.abort())
    c.add_init_script("Object.defineProperty(navigator, 'onLine', { get: () => false })")  # bekleyen kart kendiliğinden Gemini'ye sorulup değişmesin
    pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL)
    pg.wait_for_selector('#libList .empty')
    return pg
def seed(pg, cards=(), arts=(), st={}):
    pg.evaluate("async ([c, a, s]) => { for (const x of c) await saveCard(x); for (const x of a) await saveArticle(x); for (const k in s) store.set(k, s[k]); }", [list(cards), list(arts), st])
def dump(pg):
    d = pg.evaluate("(async () => ({ cards: await DB.all(), articles: await DB.all('articles'), store: Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('lens.')).map(k => [k.slice(5), JSON.parse(localStorage[k])])) }))()")
    return {**d, 'cards': {x['id']: x for x in d['cards']}, 'articles': {x['id']: x for x in d['articles']}}
def kept(st): return {k: v for k, v in st.items() if k not in TRANSIENT}
def settings_tab(pg): pg.click('.tabs [data-view="settings"]')
def load(pg, data, reloads=True):
    """dosyayı seçer; (sonuç yazısı) döner"""
    pg.evaluate("window.__old = 1; document.querySelector('#toast').textContent = ''")
    raw = data if isinstance(data, bytes) else json.dumps(data).encode()
    pg.set_input_files('#importFile', {'name': 'y.json', 'mimeType': 'application/json', 'buffer': raw})
    if reloads: pg.wait_for_function("!window.__old && typeof currentView !== 'undefined' && currentView === 'settings' && !document.querySelector('#toast').hidden")
    else: pg.wait_for_function("document.querySelector('#toast').textContent && !document.querySelector('#importFile').disabled")
    return pg.inner_text('#toast')

with sync_playwright() as p:
    b = p.chromium.launch()
    A = context(b)
    A.set_input_files('#bookFile', EPUB)
    A.wait_for_selector('#bkPages .w')
    A.click('#rBack'); A.wait_for_selector('#view-read:not([hidden]) [data-open]')
    seed(A, CARDS, [ART], {**STORE, **TRANSIENT})
    settings_tab(A)
    assert 'your Gemini key' in A.inner_text('#view-settings')
    A.locator('#exportBtn').scroll_into_view_if_needed()
    A.screenshot(path=f'{OUT}/backup-settings.png')
    with A.expect_download() as dl: A.click('#exportBtn')
    assert re.fullmatch(r'lens-backup-\d{4}-\d\d-\d\d\.json', dl.value.suggested_filename), dl.value.suggested_filename
    assert '2 cards, 1 article, 1 book' in A.inner_text('#toast'), A.inner_text('#toast')
    F = OUT + '/t-yedek.json'; dl.value.save_as(F)
    raw = open(F, 'rb').read(); bak = json.loads(raw)
    src = dump(A)
    assert bak['app'] == 'lens-capture' and bak['version'] == 2 and bak['exportedAt']
    assert {x['id']: x for x in bak['cards']} == src['cards'] and {x['id']: x for x in bak['articles']} == src['articles']
    assert bak['store'] == kept(src['store']) and not set(bak['store']) & set(TRANSIENT) and STORE.items() <= bak['store'].items(), bak['store'].keys()
    book = next(x for x in bak['articles'] if x.get('kind') == 'book')
    assert book['image'].startswith('data:image/')

    # Android kancası: dosyayı uygulama kaydeder, indirme başlamaz
    got = A.evaluate("""async () => { let r; const p = new Promise(ok => r = ok); window.nativeSaveBlob = async (n, b) => r([n, await b.text()]);
      window.__dl = 0; HTMLAnchorElement.prototype.click = () => window.__dl++; document.querySelector('#exportBtn').click(); const x = await p; return [...x, window.__dl]; }""")
    nat = json.loads(got[1])
    assert got[0] == dl.value.suggested_filename and got[2] == 0 and {**nat, 'exportedAt': 0} == {**bak, 'exportedAt': 0}

    # boş tarayıcı: veri birebir, ayarlar uygulanmış, kitap okunuyor
    B = context(b); settings_tab(B)
    msg = load(B, raw)
    assert '2 cards, 1 article, 1 book imported' == msg, msg
    B.screenshot(path=f'{OUT}/backup-imported.png')
    d = dump(B)
    for t in ('cards', 'articles'):
        for i in src[t]: assert d[t].get(i) == src[t][i], (t, i, {k: (d[t].get(i, {}).get(k), v) for k, v in src[t][i].items() if d[t].get(i, {}).get(k) != v})
        assert set(d[t]) == set(src[t])
    assert kept(d['store']) == bak['store'], kept(d['store'])
    assert B.input_value('#apiKey') == 'GEMINI-K' and B.is_checked('#autoSpeak') and not B.is_checked('#closeAfterSave')
    assert B.evaluate("[cards.length, location.search]") == [2, '']
    B.click('.tabs [data-view="read"]')
    B.click(f'[data-open="{book["id"]}"]')
    B.wait_for_selector('#bkPages .w:text-is("lighthouse")')
    assert B.evaluate("getComputedStyle(document.querySelector('#view-reader')).getPropertyValue('--r-size').trim()") == '22px' and B.get_attribute('#view-reader', 'data-theme') == 'sepia'
    B.evaluate("bookChapter(1, 'start')")
    B.wait_for_selector('#bkPages img.bk-img')
    assert B.evaluate("(async () => { const i = document.querySelector('#bkPages img.bk-img'); await i.decode(); return i.naturalWidth; })()") == 192
    B.click('#rBack')
    settings_tab(B)
    again = load(B, raw)  # aynı yedek ikinci kez: çoğalma yok
    assert 'Nothing new' in again, again
    assert len(dump(B)['cards']) == 2 and len(dump(B)['articles']) == 2

    # birleştirme kuralları
    C = context(b)
    loc_c = [card('new', 'boat'),  # yalnız telefonda
             card('ahead', 'boat', srs=srs(interval=9, reps=3), lastReviewed=T + 50, sightings=[{'s': 'boat L', 'w': 'boat', 'aid': 'l', 'at': T + 1}]),
             card('behind', 'boat', srs=srs(interval=20, reps=5), lastReviewed=T + 50),
             card('noai', 'boat', ai=None, status='pending', srs=srs(reps=1), lastReviewed=T + 50)]
    loc_a = [art('mine'), art('localNew', lastOpened=T + 9, title='yerel'), art('localOld', lastOpened=T + 1, title='yerel'), art('tie', lastOpened=T + 1, progress=.2)]
    seed(C, loc_c, loc_a, {'apiKey': 'YEREL', 'readSize': 15, 'dictLast': 'cam', 'aiCache': {'yerel|': {'meaning_tr': 'y'}}})
    settings_tab(C)
    inc_c = [card('ahead', 'boat', srs=srs(interval=99, reps=9), lastReviewed=T + 10, seen=4, sightings=[{'s': 'boat B', 'w': 'boat', 'aid': 'b', 'at': T + 2}]),
             card('behind', 'boat', srs=srs(reps=0, lapses=1), lastReviewed=T + 90),  # sonradan "Bilmedim": reps az ama daha yeni
             card('noai', 'boat'),
             {'id': 'eksik', 'term': 'sail'},  # srs/durum yok → varsayılan
             {'id': 'x'}, None, 5, {'term': 'kimliksiz'}]
    inc_a = [art('localNew', lastOpened=T + 5, title='yedek'), art('localOld', lastOpened=T + 5, title='yedek'), art('tie', lastOpened=T + 1, progress=.6), {'id': 'bozuk'}, art('kitap', kind='book')]
    msg = load(C, {'app': 'lens-capture', 'version': 2, 'cards': inc_c, 'articles': inc_a,
                   'store': {'apiKey': '', 'readSize': 19, 'aiCache': {'yedek|': {'meaning_tr': 'b'}}, 'lastClip': 'eski', 'modelBlocked': {'m': 9e15}}})
    assert msg == '4 cards, 2 articles, 0 books imported · skipped 6 damaged entries', msg
    d = dump(C); cs, ar, st = d['cards'], d['articles'], d['store']
    assert set(cs) == {'new', 'ahead', 'behind', 'noai', 'eksik'} and cs['new'] == loc_c[0]
    assert cs['ahead']['srs'] == loc_c[1]['srs'] and cs['ahead']['seen'] == 4 and [x['aid'] for x in cs['ahead']['sightings']] == ['b', 'l'], cs['ahead']
    assert cs['behind']['srs']['lapses'] == 1 and cs['behind']['lastReviewed'] == T + 90
    assert cs['noai']['ai'] and cs['noai']['status'] == 'ready' and cs['noai']['srs']['reps'] == 1
    assert cs['eksik']['status'] == 'pending' and cs['eksik']['srs']['ease'] == 2.5 and cs['eksik']['srs']['due'] > T
    assert set(ar) == {'mine', 'localNew', 'localOld', 'tie'} and ar['mine'] == loc_a[0]
    assert ar['localNew']['title'] == 'yerel' and ar['localOld']['title'] == 'yedek' and ar['tie']['progress'] == .6
    assert st['apiKey'] == 'YEREL' and st['readSize'] == 19 and st['dictLast'] == 'cam' and set(st['aiCache']) == {'yerel|', 'yedek|'}
    assert st.get('lastClip') != 'eski' and 'modelBlocked' not in st

    # bozuk / yabancı dosya: hiçbir şey değişmez
    before = dump(C)
    for bad in (raw[:len(raw) // 2], b'', b'null', b'"x"', b'{}', b'{"cards":"x"}', b'[1,2]', json.dumps({'cards': [{'id': 1}], 'store': {'readSize': 30}}).encode()):
        assert load(C, bad, reloads=False) == 'Couldn’t read the file', bad[:30]
    assert dump(C) == before
    # yazarken hata (yer bitti): işlem bütünüyle geri alınır
    C.evaluate("(() => { const o = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (r) { if (r.id === 'son') throw new DOMException('dolu', 'QuotaExceededError'); return o.apply(this, arguments); }; })()")
    msg = load(C, {'cards': [card('ilk', 'oar')], 'articles': [art('son')], 'store': {'readSize': 30}}, reloads=False)
    C.wait_for_function("document.querySelector('#toast').textContent.includes('Not enough space')")
    assert dump(C) == before

    # sürüm 1 ve düz dizi
    for data in ({'app': 'lens-capture', 'version': 1, 'cards': CARDS}, CARDS):
        D = context(b); settings_tab(D)
        msg = load(D, data)
        assert msg == '2 cards, 0 articles, 0 books imported', msg
        assert dump(D)['cards'] == {x['id']: x for x in CARDS}
        D.context.close()
    b.close()

print('errs', errs)
assert not errs
