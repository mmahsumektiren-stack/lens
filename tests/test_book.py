"""E-kitap (EPUB): dosya seç → bölümler → okuyucu, kelimeye dokun → karta ekle, sonraki bölüm, içindekiler, kütüphanede kitap, silme.
EPUB test sırasında Python zipfile ile üretilir (EPUB3 nav + kapak; bir bölüm <div> paragraflı, bir bölüm çok uzun → parçalara bölünür)."""
import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)  # ekran görüntüleri (git'e girmez)
FIX = _os.path.join(ROOT, 'tests', 'fixtures')
import io, json, subprocess, sys, time, zipfile
from playwright.sync_api import sync_playwright

def make_epub(path, ncx=False):
    from PIL import Image
    img = io.BytesIO(); Image.new('RGB', (300, 450), (40, 60, 110)).save(img, 'JPEG')
    para = "It was a bright cold day in April, and the clocks were striking thirteen. Winston hurried through the glass doors of Victory Mansions, though not quickly enough to prevent a swirl of gritty dust from entering along with him."
    x = lambda body: f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>{body}</body></html>'
    files = {
        'OEBPS/cover.xhtml': x('<div><img src="cover.jpg" alt="cover"/></div>'),
        'OEBPS/copy.xhtml': x('<p>Copyright 2026 Test Press. All rights reserved.</p>'),
        'OEBPS/ch1.xhtml': x('<h1>Chapter One</h1>' + ''.join(f'<p>{para} <em>Paragraph</em> {i}.</p>' for i in range(8)) + '<p>He gave up smoking and looked into the abyss.</p>'),
        'OEBPS/ch2.xhtml': x('<section><h2>Chapter Two</h2>' + ''.join(f'<div class="para">{para} Part {i}.</div>' for i in range(6)) + '</section>'),
        'OEBPS/ch3.xhtml': x('<h1>Chapter Three</h1>' + ''.join(f'<p>{para} Long {i}.</p>' for i in range(330))),
    }
    nav = x('<nav epub:type="toc"><ol><li><a href="ch1.xhtml">1. The Beginning</a></li><li><a href="ch2.xhtml#s">2. Divs</a></li><li><a href="ch3.xhtml">3. The Long One</a></li></ol></nav>')
    ncxs = '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>' + ''.join(
        f'<navPoint id="n{i}"><navLabel><text>{t}</text></navLabel><content src="{s}"/></navPoint>' for i, (t, s) in enumerate([('1. The Beginning', 'ch1.xhtml'), ('2. Divs', 'ch2.xhtml'), ('3. The Long One', 'ch3.xhtml')])) + '</navMap></ncx>'
    man = ''.join(f'<item id="{k}" href="{k}.xhtml" media-type="application/xhtml+xml"/>' for k in ['cover', 'copy', 'ch1', 'ch2', 'ch3'])
    man += '<item id="img" href="cover.jpg" media-type="image/jpeg"' + ('' if ncx else ' properties="cover-image"') + '/>'
    man += '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' if ncx else '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    opf = f'''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title>{'The Second Novel' if ncx else 'The Test Novel'}</dc:title><dc:creator>Jane Writer</dc:creator><dc:language>en</dc:language>{'<meta name="cover" content="img"/>' if ncx else ''}</metadata>
      <manifest>{man}</manifest><spine{' toc="ncx"' if ncx else ''}><itemref idref="cover"/><itemref idref="copy"/>{'' if ncx else '<itemref idref="nav"/>'}<itemref idref="ch1"/><itemref idref="ch2"/><itemref idref="ch3"/></spine></package>'''
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/content.opf', opf, zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/toc.ncx' if ncx else 'OEBPS/nav.xhtml', ncxs if ncx else nav, zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/cover.jpg', img.getvalue())
        for k, v in files.items(): z.writestr(k, v, zipfile.ZIP_DEFLATED)

EP, EP2 = _os.path.join(OUT, 'test.epub'), _os.path.join(OUT, 'test2.epub')
make_epub(EP); make_epub(EP2, ncx=True)
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8842', '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
AI = {"type": "word", "term": "abyss", "ipa": "", "pos": "isim", "meaning_tr": "uçurum", "explanation_tr": "", "context_tr": "", "examples": [], "synonyms": [], "key_phrases": []}
def gemini(route):
    txt = json.loads(route.request.post_data)['contents'][0]['parts'][0]['text']
    out = {"phrases": [{"text": "gave up", "base": "give up", "type": "phrasal_verb", "meaning_tr": "bırakmak", "level": "B1"}]} if 'ONLY these two kinds' in txt else AI
    route.fulfill(status=200, content_type='application/json', body=json.dumps({"candidates": [{"content": {"parts": [{"text": json.dumps(out)}]}}]}))

errs = []
def check(cond, msg):
    print(('ok  ' if cond else 'FAIL') + ' ' + msg)
    if not cond: errs.append(msg)
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, is_mobile=True, has_touch=True)
    c.route('https://generativelanguage.googleapis.com/**', gemini)
    pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.goto('http://localhost:8842/')
    pg.evaluate("localStorage.setItem('lens.apiKey', JSON.stringify('k'))")
    pg.reload(); pg.wait_for_selector('#libBookBtn')
    check(pg.is_visible('#libBookBtn'), 'Kitap düğmesi görünüyor')
    pg.set_input_files('#bookFile', EP)
    pg.wait_for_selector('.r-title', timeout=20000)
    check('Chapter One' in pg.inner_text('.r-title') or 'Beginning' in pg.inner_text('.r-title'), 'ilk gerçek bölümden açıldı: ' + pg.inner_text('.r-title'))
    meta = pg.inner_text('.r-book')
    check('The Test Novel' in meta and 'Bölüm 2/6' in meta, 'bölüm bilgisi: ' + meta)
    check(pg.is_visible('#rTocBtn'), 'içindekiler düğmesi görünüyor')
    pg.screenshot(path=OUT + '/book_reader.png')
    # kelimeye dokun → panel → karta ekle
    pg.click('.w:text-is("abyss")'); pg.wait_for_selector('#shAdd', timeout=10000)
    pg.screenshot(path=OUT + '/book_sheet.png')
    pg.click('#shAdd'); time.sleep(0.8)
    card = pg.evaluate("cards.find(c=>c.term==='abyss')")
    check(card and card['article']['title'] == '1. The Beginning' and card['article']['site'] == 'The Test Novel' and 'abyss' in card['context'], 'kart kitaptan eklendi: ' + json.dumps(card and card['article']))
    pg.click('#shClose') if pg.is_visible('#shClose') else None
    # sonraki bölüm
    pg.evaluate("window.scrollTo(0, document.body.scrollHeight)"); time.sleep(0.3)
    pg.screenshot(path=OUT + '/book_end.png')
    pg.click('[data-ch="1"]'); time.sleep(0.6)
    check(pg.inner_text('.r-title').startswith('2. Divs'), 'sonraki bölüm: ' + pg.inner_text('.r-title'))
    check(pg.locator('.rb-p').count() == 6, '<div> paragraflar: %d' % pg.locator('.rb-p').count())
    # içindekiler
    pg.click('#rTocBtn'); time.sleep(0.3)
    toc = pg.locator('#rToc li').all_inner_texts()
    check(toc[0].startswith('Copyright 2026') and any('Long One (2/3)' in t for t in toc) and len(toc) == 6, 'içindekiler: ' + ' | '.join(toc))
    pg.screenshot(path=OUT + '/book_toc.png')
    pg.click('#rToc li:has-text("Long One (2/")'); time.sleep(0.6)
    check('Long One (2/' in pg.inner_text('.r-title'), 'içindekilerden bölüme gidildi')
    n = pg.locator('.rb-p').count()
    check(80 < n < 200, 'uzun bölüm parçalandı: %d paragraf' % n)
    # geri → kütüphane, kitap orada, bölümler ayrı yazı olarak görünmüyor
    pg.click('#rBack'); pg.wait_for_selector('.lib-book', timeout=5000)
    items = pg.locator('#libList .lib-item').count()
    check(items == 1, 'kütüphanede yalnız kitap: %d öğe' % items)
    check('Kaldığın yer: 3. The Long One (2/' in pg.inner_text('.lib-book'), 'kaldığın yer: ' + pg.inner_text('.lib-book').replace('\n', ' | '))
    check(pg.locator('.lib-book img.lib-cover').count() == 1, 'kapak var')
    pg.screenshot(path=OUT + '/book_lib.png')
    pg.click('.lib-book'); pg.wait_for_selector('.r-title')
    check('Long One (2/' in pg.inner_text('.r-title'), 'kitap kaldığı bölümden açıldı')
    pg.click('#rBack'); pg.wait_for_selector('.lib-book')
    # aynı kitabı tekrar seçmek → kopya yok
    pg.set_input_files('#bookFile', EP); pg.wait_for_selector('.r-title'); pg.click('#rBack'); pg.wait_for_selector('.lib-book')
    check(pg.locator('.lib-book').count() == 1, 'aynı kitap iki kez eklenmedi')
    # EPUB2 (ncx) kitap
    pg.set_input_files('#bookFile', EP2); pg.wait_for_selector('.r-title', timeout=20000)
    check('Beginning' in pg.inner_text('.r-title'), 'ncx başlıkları: ' + pg.inner_text('.r-title'))
    pg.click('#rBack'); pg.wait_for_selector('.lib-book')
    # sil
    pg.click('.lib-book [data-del-book] >> nth=0'); time.sleep(0.6)
    left = pg.evaluate("(async()=>{await loadArticles(); return articles.length})()")
    check(pg.locator('.lib-book').count() == 1 and left > 0, 'kitap silindi (kalan bölüm %d)' % left)
    pg.click('.lib-book [data-del-book]'); time.sleep(0.6)
    left = pg.evaluate("(async()=>{await loadArticles(); return articles.length})()")
    check(left == 0, 'bölümleriyle silindi')
    b.close()
srv.terminate(); print('errs', errs)
