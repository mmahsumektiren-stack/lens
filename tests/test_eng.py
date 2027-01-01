import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
# Arayüz tamamen İngilizce: her ekranda görünen yazılarda ve erişilebilirlik etiketlerinde Türkçe kalmamış olmalı.
# Kartların Türkçe anlamı durur (burada "ANLAM" ile işaretli); Türkçe arayüzle kaydedilmiş eski kayıtlar İngilizce görünür.
import re, subprocess, sys, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen([sys.executable,'-m','http.server','8871','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]
SEED="""async()=>{const n=Date.now(), D=864e5;
  const mk=(id,t,due,ago,ai,x={})=>DB.put({id,term:t,context:'We saw '+t+' here today.',source:'https://s.com/a',status:'ready',createdAt:n-ago*D,srs:{due:n+due,ease:2.5,interval:0,reps:0,lapses:0},ai:{type:'word',pos:'isim',meaning_tr:'ANLAM',examples:[{en:'Example with '+t+'.',tr:'ANLAM'}],synonyms:['same'],key_phrases:[{en:'here today',tr:'ANLAM'}],context_tr:'ANLAM',...ai},...x});
  await mk('a','reluctant',-5e3,0,{pos:'sıfat'}); await mk('b','drought',-4e3,1,{pos:'isim, fiil'},{article:{id:'T',title:'Paylaşılan yazı',site:'Paylaşılan metin'}}); await mk('c','carry out',9e8,40,{type:'phrasal_verb',pos:'öbek fiil'});
  await mk('d','harbor',9e8,400,{basic:true,explanation_tr:'İngilizce tanım: a safe place (Temel kart — AI kotası açılınca otomatik zenginleşir.)'});
  await DB.put({id:'e',term:'pending one',context:'A pending one.',status:'pending',error:'Anlam alınamadı: x',createdAt:n,srs:{due:n,ease:2.5,interval:0,reps:0,lapses:0},ai:null});
  const txt='Many people were reluctant to go home because the drought was long. They had to carry out the plan near the harbor. '.repeat(12);
  const A=(id,x)=>DB.put({id,url:'https://s.com/'+id,title:'Title '+id,site:'s.com',byline:'',published:'2026-10-29T10:00:00Z',image:'',blocks:[{t:'p',text:txt}],words:900,minutes:5,createdAt:n,lastOpened:n,progress:0,scrollY:0,trans:{},...x},'articles');
  await A('T',{url:'',title:'Paylaşılan yazı',site:'Paylaşılan metin',progress:.4});
  await A('R',{site:'reddit.com · r/x',blocks:[{t:'cap',text:'⬆ 812 puan · 💬 1 yorum · Chat'},{t:'p',text:'Bu gönderi bir bağlantı paylaşıyor: https://e.com'},{t:'p',text:txt},{t:'h',text:'En iyi yorumlar'},{t:'cap',text:'u/ann · 1 puan'},{t:'p',text:'Good point.'},{t:'cap',text:'Kaynak: Reddit RSS (puanlar yok)'}]});
  await A('B',{kind:'book',site:'Kitap',author:'',blocks:[{t:'p',text:txt},{t:'p',text:txt}],chapters:[{title:'Bölüm 1',b0:0,b1:1,w:300,w0:0},{title:'Bölüm 2',b0:1,b1:2,w:300,w0:300}],pos:{ch:0},progress:1}); }"""
# görünen yazı + aria-label + placeholder
TEXT="""()=>{const o=[document.body.innerText]; for(const e of document.querySelectorAll('[aria-label],[placeholder]')) if(e.offsetParent||e.getClientRects().length) o.push(e.getAttribute('aria-label')||'',e.placeholder||''); return o.join('\\n')}"""
TR=re.compile(r"[çğıöşüÇĞİÖŞÜ]|\b(Oku|Ekle|Tekrar|Kartlar|Ayarlar|Kaydet|Temizle|Sil|Kapat|Geri|Hepsi|Koyu|Yedek|Kitap|Yeni|Kelime|Deyim|Kolay|Zor|Devam|Anlam|Yaz|Boyut|Tema|Kaynak|Seviye|Tamam|Evet|Bitti|yeni|kart|dk|sa|ile|bir|bu|puan|yorum|kaynak|temel|ilk|isim|fiil|zarf)\b")
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':393,'height':852},device_scale_factor=2,is_mobile=True,has_touch=True,color_scheme='light')
    c.add_init_script("localStorage.setItem('lens.uiTheme','\"light\"')")
    c.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else r.abort())
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    n=[0]
    def see(name):
        pg.wait_for_timeout(450); n[0]+=1; pg.screenshot(path=f'{OUT}/eng-{n[0]:02}-{name}.png')
        t=pg.evaluate(TEXT); bad=[l for l in t.split('\n') if TR.search(l)]
        assert not bad, (name, bad[:8]); return t
    pg.goto('http://localhost:8871/'); pg.wait_for_selector('#libList .empty'); assert pg.evaluate('document.documentElement.lang')=='en'; see('bos-kutuphane')
    for v in ('review','list','add','settings'): pg.evaluate(f"show('{v}')"); see('bos-'+v)
    pg.evaluate("show('read')"); pg.click('#paneDiscBtn'); see('kesfet-hata')
    pg.evaluate(SEED); pg.reload(); pg.wait_for_selector('.hero')
    t=see('kutuphane'); assert 'Shared article' in t and 'Shared text' in t and '3 min left' in t and 'Continue' in t, t
    pg.click('.hero'); pg.wait_for_selector('#readerBody .w'); assert '29 October 2026' in see('okuyucu'); pg.click('#rAa'); see('yazi-ayari'); pg.click('#rAa')
    pg.click('.r-text .w:text-is("drought") >> nth=0'); pg.wait_for_selector('.sh-actions'); see('kelime-paneli'); pg.click('#shDictBtn'); see('sozluk'); pg.click('#shClose')
    pg.evaluate("document.querySelector('#rSum').scrollIntoView()"); assert '1 word you looked up in this article' in see('yazi-sonu')
    pg.evaluate("openArticle('R')"); pg.wait_for_selector('.rb-cap'); t=pg.inner_text('#readerBody')
    for w in ('812 points · 💬 1 comment','This post shares a link','Top comments','u/ann · 1 point','Source: Reddit RSS (no scores)'): assert w in t, (w,t[:300])
    see('reddit')
    pg.evaluate("openArticle('B')"); pg.wait_for_selector('#bkPages .w'); assert 'Chapter 1' in see('kitap'); pg.click('#rToc'); assert 'Chapter 2' in see('icindekiler'); pg.click('#rToc'); pg.click('#rAa'); see('kitap-ayari')
    pg.evaluate("show('list')"); t=see('kartlar'); assert 'Phrase' in t and '1 card waiting for AI' in t, t
    # kelime kutusundaki yazı kutuya sığmalı
    em=pg.evaluate("(()=>{const e=document.querySelector('#cardList .lvt em'),a=e.getBoundingClientRect(),b=e.parentNode.getBoundingClientRect();return [a.width,b.width]})()"); assert em[0]<=em[1]-4, em
    w=pg.evaluate("(()=>{const e=document.querySelector('#levelBar .chip:last-child'),r=document.createRange();r.selectNodeContents(e);const a=r.getBoundingClientRect(),b=e.getBoundingClientRect();return [a.width,b.width,b.right]})()"); assert w[0]<=w[1]-10 and w[2]<=380, w
    pg.click('[data-lv="1"]'); see('kartlar-bos-seviye'); pg.click('[data-lv="all"]')
    for i,w in (('a','adjective'),('b','noun, verb'),('c','phrasal verb'),('d','Definition: a safe place (Basic card.')):
        pg.evaluate(f"openCardView('{i}')"); see('kart-'+i); pg.click('.reveal-btn'); assert w in see('kart-acik-'+i), w; pg.click('#cvBack'); pg.wait_for_timeout(300)
    pg.evaluate("toggleSelect('a',{noun:'card',render:renderList})"); assert '1 card selected' in see('secim'); pg.evaluate("toggleSelect('b',sel.opt)"); assert '2 cards selected' in pg.inner_text('#selBar')
    pg.evaluate("endSelect()"); pg.evaluate("show('review')"); see('tekrar'); pg.click('#revealBtn'); t=see('tekrar-cevap'); assert all(w in t for w in ('Again','Hard','Good','Easy','10 min','1 day','3 days')), t
    for _ in range(2):
        pg.click('[data-grade="2"]'); pg.wait_for_timeout(300)
        if pg.locator('#revealBtn').count(): pg.click('#revealBtn')
    assert 'Next card in' in see('tekrar-bitti')
    pg.evaluate("show('add')"); pg.fill('#addText','She decided to carry out the plan.'); pg.evaluate("document.activeElement.blur()"); pg.wait_for_timeout(300); assert 'Whole text · 7 words' in see('ekle')
    pg.locator('#tokens .w').nth(1).click(); see('ekle-secili')
    pg.evaluate("show('settings')"); see('ayarlar'); pg.screenshot(path=f'{OUT}/eng-ayarlar-tam.png',full_page=True)
    b.close()
srv.kill(); print('errs',errs)
