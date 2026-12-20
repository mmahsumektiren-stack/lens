import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)  # ekran görüntüleri (git'e girmez)
FIX = _os.path.join(ROOT, 'tests', 'fixtures')
import json, subprocess, sys, time, zipfile, random
from playwright.sync_api import sync_playwright

PORT = 8791
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)

random.seed(4)
WORDS = 'the harbor was quiet when she finally decided to give up waiting for the boat and walked along the narrow road toward the old lighthouse where her grandfather had kept his notebooks full of careful observations about weather tides and the strange behaviour of birds'.split()
def para(n=60):
    w = [random.choice(WORDS) for _ in range(n)]
    w[0] = w[0].capitalize()
    return ' '.join(w) + '.'

PNG = open(_os.path.join(ROOT, 'icon-192.png'), 'rb').read()
def xhtml(body, title='x'):
    return f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>{title}</title><style>p{{margin:0}}</style></head><body>{body}</body></html>'

def epub3(path, drm=False):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')  # sıkıştırmasız
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', zipfile.ZIP_DEFLATED)
        if drm:
            z.writestr('META-INF/encryption.xml', '<encryption><EncryptedData><CipherData><CipherReference URI="OEBPS/text/ch1.xhtml"/></CipherData></EncryptedData></encryption>')
        z.writestr('OEBPS/content.opf', '''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Quiet Harbor</dc:title><dc:creator>Ada Lowell</dc:creator><dc:identifier id="id">x</dc:identifier></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cov" href="images/cover.png" media-type="image/png" properties="cover-image"/><item id="pic" href="images/pic.png" media-type="image/png"/>
<item id="c0" href="text/cover.xhtml" media-type="application/xhtml+xml"/><item id="t" href="text/title.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="c3" href="text/ch%203.xhtml" media-type="application/xhtml+xml"/><item id="fn" href="text/notes.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="c0"/><itemref idref="t"/><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/><itemref idref="fn" linear="no"/></spine></package>''', zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/nav.xhtml', xhtml('<nav epub:type="toc"><ol><li><a href="text/title.xhtml">Title Page</a></li><li><a href="text/ch1.xhtml">Chapter One: The Road</a></li><li><a href="text/ch2.xhtml#c2">Chapter Two</a></li><li><a href="text/ch%203.xhtml">Chapter Three</a></li></ol></nav><nav epub:type="landmarks"><ol><li><a epub:type="bodymatter" href="text/ch1.xhtml">Start</a></li></ol></nav>'), zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/images/cover.png', PNG)
        z.writestr('OEBPS/images/pic.png', PNG)
        z.writestr('OEBPS/text/cover.xhtml', xhtml('<div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="../images/cover.png"/></svg></div>'), zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/text/title.xhtml', xhtml('<h1>The Quiet Harbor</h1><p>A novel by Ada Lowell</p>'), zipfile.ZIP_DEFLATED)
        ch1 = '<section><h1>Chapter One</h1>' + ''.join(f'<p>{para()}</p>' for _ in range(14)) + '<p>She would never give up on the <i>lighthouse</i>, not after everything.</p></section>'
        z.writestr('OEBPS/text/ch1.xhtml', xhtml(ch1), zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/text/ch2.xhtml', xhtml('<h2 id="c2">Chapter Two</h2>' + ''.join(f'<p>{para(40)}</p>' for _ in range(6))), zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/text/ch 3.xhtml', xhtml('<h2>Chapter Three</h2><p>' + para(30) + '</p><div class="fig"><img src="../images/pic.png" alt=""/></div><blockquote><p>The sea remembers what the land forgets.</p></blockquote><p class="poem">Roll on, roll on<br/>you deep and dark blue ocean<br/>roll</p>'), zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/text/notes.xhtml', xhtml('<p>Footnote that should be skipped entirely here.</p>'), zipfile.ZIP_DEFLATED)

def epub2(path):  # EPUB2: ncx, tek dosyada birden çok bölüm (#çapa)
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('mimetype', 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>')
        z.writestr('book.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Old Tales</dc:title></metadata><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="all.html" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="a"/></spine></package>')
        z.writestr('toc.ncx', '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>' + ''.join(f'<navPoint id="n{i}"><navLabel><text>Tale {i}</text></navLabel><content src="all.html#t{i}"/></navPoint>' for i in (1, 2, 3)) + '</navMap></ncx>')
        body = ''.join(f'<h2><a id="t{i}"></a>Tale {i}</h2>' + ''.join(f'<p>{para(30)}</p>' for _ in range(3)) for i in (1, 2, 3))
        z.writestr('all.html', '<html><body><p>Preface words for the reader of these tales.</p>' + body + '</body></html>')  # bozuk XHTML değil ama namespace'siz

E3, E2, ED = OUT + '/t-book3.epub', OUT + '/t-book2.epub', OUT + '/t-drm.epub'
epub3(E3); epub2(E2); epub3(ED, drm=True)

AI = {"type": "word", "term": "x", "ipa": "/x/", "pos": "fiil", "meaning_tr": "vazgeçmek", "explanation_tr": "Bırakmak.", "context_tr": "…", "examples": [], "synonyms": [], "key_phrases": []}
errs, calls = [], []
def gemini(route):
    txt = json.loads(route.request.post_data)['contents'][0]['parts'][0]['text']
    calls.append(txt[:30])
    out = {"phrases": [{"text": "give up", "base": "give up", "type": "phrasal_verb", "meaning_tr": "vazgeçmek", "level": "B1"}]} if 'ONLY these two kinds' in txt else {"tr": "Türkçesi"} if txt.startswith('Translate') else dict(AI, term=txt.split('TERM (what they want to learn): ')[1].split('\n')[0].strip('"'))
    route.fulfill(status=200, content_type='application/json', body=json.dumps({"candidates": [{"content": {"parts": [{"text": json.dumps(out)}]}}]}))

def state(pg):
    return pg.evaluate("({ch: bk.ch, page: bk.page, n: bk.n, title: rd.art.chapters[bk.ch].title, foot: document.querySelector('#bkPg').textContent, sl: document.querySelector('#bkPages').scrollLeft, W: bk.W})")

def swipe(pg, cdp, x0, x1, y=420):
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y}]})
    for k in range(1, 7):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * k / 6, 'y': y}]})
        pg.wait_for_timeout(16)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.wait_for_timeout(700)

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, is_mobile=True, has_touch=True)
    c.route('https://generativelanguage.googleapis.com/**', gemini)
    pg = c.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and print('console', m.text))
    pg.goto(f'http://localhost:{PORT}/')
    pg.evaluate("localStorage.setItem('lens.apiKey','\"K\"')")
    pg.reload()
    pg.wait_for_selector('#bookAddBtn')
    assert pg.is_visible('#bookAddBtn') and pg.is_visible('#libAddBtn')
    pg.screenshot(path=f'{OUT}/book-lib-empty.png')

    # DRM'li kitap reddedilir
    pg.set_input_files('#bookFile', ED)
    pg.wait_for_function("document.querySelector('#toast').textContent.includes('DRM')")
    pg.set_input_files('#bookFile', {'name': 'x.mobi', 'mimeType': 'application/octet-stream', 'buffer': b'abc'})
    pg.wait_for_function("document.querySelector('#toast').textContent.includes('EPUB')")

    # EPUB3
    pg.set_input_files('#bookFile', E3)
    pg.wait_for_selector('#view-reader.book:not([hidden]) #bkPages .w', timeout=15000)
    a = pg.evaluate("({t: rd.art.title, au: rd.art.author, chs: rd.art.chapters.map(c => c.title), img: !!rd.art.image, blocks: rd.art.blocks.length, words: rd.art.words})")
    print('book', a)
    assert a['t'] == 'The Quiet Harbor' and a['au'] == 'Ada Lowell' and a['img'], a
    assert a['chs'] == ['Title Page', 'Chapter One: The Road', 'Chapter Two', 'Chapter Three'], a['chs']
    assert 'Footnote' not in json.dumps(pg.evaluate("rd.art.blocks"))
    s = state(pg)
    print('open', s)
    assert s['ch'] == 1 and s['page'] == 0 and s['n'] >= 3, s  # bodymatter'dan başlar
    assert pg.inner_text('.bk-chname') == 'Chapter One: The Road'
    assert pg.is_visible('#rToc') and pg.is_hidden('.tabs')
    # sütunlar ekrana tam oturuyor: sayfa genişliği = ekran
    assert s['W'] == 393, s
    vis = pg.evaluate("[...document.querySelectorAll('#bkPages .w')].filter(w => { const r = w.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom < innerHeight; }).length")
    assert vis > 80, vis
    pg.wait_for_function("rd.art.phCh && rd.art.phCh[1]")
    assert pg.evaluate("document.querySelectorAll('#bkPages .w.ph').length") >= 2
    pg.screenshot(path=f'{OUT}/book-page1.png')

    # kelimeye dokun → panel; kartlara ekle
    w = pg.query_selector('#bkPages .w:text-is("lighthouse")')
    first_lh = pg.evaluate("(() => { const w = [...document.querySelectorAll('#bkPages .w')].find(x => x.textContent === 'lighthouse'); return bookPageOfEl(w); })()")
    pg.evaluate("bookGo(%d, false)" % first_lh)
    pg.wait_for_timeout(200)
    el = pg.evaluate_handle("[...document.querySelectorAll('#bkPages .w')].find(x => x.textContent === 'lighthouse')")
    el.as_element().click()
    pg.wait_for_function("document.querySelector('#shBody .meaning')")
    assert pg.inner_text('.sh-term') == 'lighthouse'
    pg.wait_for_timeout(400)
    # seçili kelime panelin altında kalmıyor
    ok = pg.evaluate("(() => { const r = document.querySelector('#bkPages .w.sel').getBoundingClientRect(); return r.bottom < document.querySelector('#sheet').getBoundingClientRect().top && r.top > 50; })()")
    assert ok, 'seçili kelime görünmüyor'
    pg.screenshot(path=f'{OUT}/book-sheet.png')
    pg.click('#shAdd')
    pg.wait_for_function("cards.some(c => c.term === 'lighthouse')")
    card = pg.evaluate("cards.find(c => c.term === 'lighthouse')")
    assert card['article']['id'] == pg.evaluate("rd.art.id") and card['article']['site'] == 'Ada Lowell' and 'lighthouse' in card['context'], card
    assert state(pg)['page'] == first_lh, state(pg)
    pg.click('#shClose')
    pg.wait_for_timeout(300)
    assert pg.evaluate("bk.lift") == 0

    # sayfa çevirme: kaydırma, kenara dokunma, klavye
    pg.evaluate("bookGo(0, false)")
    cdp = c.new_cdp_session(pg)
    swipe(pg, cdp, 330, 80)
    s = state(pg); assert s['page'] == 1 and abs(s['sl'] - 393) < 2, s
    swipe(pg, cdp, 80, 330)
    assert state(pg)['page'] == 0
    swipe(pg, cdp, 200, 170)  # kısa kaydırma: sayfa değişmez, yerine oturur
    s = state(pg); assert s['page'] == 0 and s['sl'] == 0, s
    pg.mouse.click(388, 300); pg.wait_for_timeout(600)   # sağ kenar (kelime yok)
    assert state(pg)['page'] == 1, state(pg)
    pg.mouse.click(5, 300); pg.wait_for_timeout(600)
    assert state(pg)['page'] == 0
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(600)
    assert state(pg)['page'] == 1
    # sayfadaki ilk kelime gerçekten görünür
    vis0 = pg.evaluate("(() => { const a = bookAnchor(); const w = document.querySelector(`#bkPages .w[data-b=\"${a.b}\"][data-i=\"${a.i}\"]`); const r = w.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()")
    assert vis0

    # yazı boyutu değişince aynı yerde kalır
    anc = pg.evaluate("bookAnchor()")
    pg.click('#rAa'); pg.click('#rPrefs [data-size="22"]')
    pg.wait_for_timeout(300)
    vis1 = pg.evaluate("(a => { const w = document.querySelector(`#bkPages .w[data-b=\"${a.b}\"][data-i=\"${a.i}\"]`); const r = w.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top > 0 && r.bottom < innerHeight; })(%s)" % json.dumps(anc))
    assert vis1, "boyut değişince yer kaydı"
    pg.click('[data-theme="sepia"]'); pg.click('[data-blh="1.8"]')
    pg.screenshot(path=f'{OUT}/book-prefs.png')
    pg.click('#rAa')
    pg.screenshot(path=f'{OUT}/book-sepia.png')

    # bölüm sonu → sonraki bölüm
    n = state(pg)['n']
    pg.evaluate("bookGo(bk.n - 1, false)")
    assert pg.is_visible('#bkNext') and 'baktığın 1 kelime' in pg.inner_text('#rSum') and 'give up' in pg.inner_text('#rPh'), pg.inner_text('.bk-end')
    pg.screenshot(path=f'{OUT}/book-end.png')
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(300)
    s = state(pg); assert s['ch'] == 2 and s['page'] == 0, s
    pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(300)
    s = state(pg); assert s['ch'] == 1 and s['page'] == n - 1, s
    pg.click('#bkNext'); pg.wait_for_timeout(300)
    assert state(pg)['ch'] == 2
    # içindekiler → 3. bölüm
    pg.click('#rToc')
    assert pg.is_visible('.bk-toc-l button.on')
    pg.screenshot(path=f'{OUT}/book-toc.png')
    pg.click('.bk-toc-l [data-ch="3"]')
    pg.wait_for_timeout(300)
    s = state(pg); assert s['ch'] == 3 and pg.is_hidden('#bkToc'), s
    assert pg.query_selector('#bkPages img.bk-img') and pg.query_selector('#bkPages blockquote')
    assert 'Roll on, roll on\nyou deep' in pg.evaluate("rd.art.blocks.find(b => b.text && b.text.startsWith('Roll')).text")
    pg.screenshot(path=f'{OUT}/book-ch3.png')
    # paragraf çevirisi
    pg.click('#bkPages .w:text-is("remembers")')
    pg.click('#shTr')
    pg.wait_for_selector('#bkPages .r-tr')
    pg.click('#shClose')
    pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(250)  # hemen çıkınca da konum kaydedilmeli

    # geri → kütüphane; yeniden açınca kaldığı yerden
    pg.click('#rBack')
    pg.wait_for_selector('#view-read:not([hidden]) .lib-item img.lib-cover')
    sub = pg.inner_text('.lib-item .sub')
    assert 'Ada Lowell' in sub and '4 bölüm' in sub, sub
    pg.screenshot(path=f'{OUT}/book-lib.png')
    pg.reload()
    pg.wait_for_selector('.lib-item')
    pg.click('.lib-item')
    pg.wait_for_selector('#bkPages .w')
    assert state(pg)['ch'] == 3 and state(pg)['page'] == 1, state(pg)
    # aynı kitap tekrar eklenmez
    pg.click('#rBack'); pg.wait_for_selector('#view-read:not([hidden])')
    pg.set_input_files('#bookFile', E3)
    pg.wait_for_function("document.querySelector('#toast').textContent.includes('zaten')")
    assert pg.evaluate("articles.filter(a => a.kind === 'book').length") == 1

    # EPUB2 (ncx, tek dosyada çapa ile bölümler)
    pg.click('#rBack'); pg.wait_for_selector('#view-read:not([hidden])')
    pg.set_input_files('#bookFile', E2)
    pg.wait_for_function("rd.art && rd.art.title === 'Old Tales' && document.querySelector('#bkPages .w')")
    chs = pg.evaluate("rd.art.chapters.map(c => c.title)")
    print('epub2', chs)
    assert chs == ['Old Tales', 'Tale 1', 'Tale 2', 'Tale 3'], chs
    assert pg.evaluate("rd.art.blocks[rd.art.chapters[2].b0].text") == 'Tale 2'

    # sesli okuma sayfayı takip eder (konuşma yerine anında bitir)
    pg.evaluate("""speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 5); speechSynthesis.cancel = () => {};""")
    pg.evaluate("bookChapter(1, 'start')")
    pg.click('#rListen')
    pg.wait_for_function("bk.ch === 2", timeout=8000)
    pg.evaluate("stopReadAloud()")
    b.close()

srv.terminate()
print('gemini calls', len(calls))
print('errs', errs)
