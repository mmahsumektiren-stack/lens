import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
# Kütüphanem: üstte kapaklı kutu (fotoğraf yoksa baş harf), altında tek liste; tweet'te asıl metin, bitenler sonda, basılı tutup silme
import subprocess, sys, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen([sys.executable,'-m','http.server','8878','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]
PX='data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='
SEED="""async(px)=>{const n=Date.now(); let k=0;
  const A=(id,title,site,pr,x={})=>DB.put({id,url:'https://s.com/'+id,title,site,image:'',blocks:[{t:'p',text:'Many were reluctant to go home.'}],words:900,minutes:5,createdAt:n-k,lastOpened:n-k++*1e3,progress:pr,scrollY:0,trans:{},...x},'articles');
  await A('a','First unread','The Guardian',0,{image:'https://yok.example/x.jpg'}); await A('b','Second','Stripe',0);
  await A('t','Ann: Your photos live in your account and we know how m','x.com · @ann',0,{tweet:{name:'Ann',handle:'ann',text:'Your photos live in your account and we know how much they matter. https://t.co/x',avatar:px}});
  for(const i of [1,2,3,4]) await A('f'+i,'Finished '+i,'BBC',1); }"""
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True)
    c.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else r.abort())
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8878/'); pg.wait_for_timeout(500); pg.evaluate(SEED,PX); pg.reload(); pg.wait_for_selector('.hero'); pg.wait_for_timeout(300)
    # yarım yazı yoksa büyük kartta sıradaki okunmamış yazı
    assert pg.get_attribute('.hero','data-open')=='a' and '5 min' in pg.inner_text('.hero')
    ids=lambda s: pg.eval_on_selector_all(s,'e=>e.map(x=>x.dataset.open).join()')
    assert ids('#libList .lib-item')=='b,t,f1,f2,f3,f4' and ids('.lib-item.done')=='f1,f2,f3,f4'
    # listede görsel yok; kapak fotoğrafı açılmazsa düz renk kalır
    assert pg.locator('#libList img').count()==0 and pg.locator('.hero img').count()==0 and pg.locator('.hero.ph').count()==0
    # tweet: kırpılmış başlık değil asıl metin, altında yazarın adı
    t=pg.inner_text('[data-open=t]'); assert 'how much they matter.' in t and 't.co' not in t and 'Ann' in t, t
    # kapak kutusu da basılı tutunca seçilir; silince sıradaki yazı kapağa geçer
    q=pg.locator('.hero').bounding_box(); pg.mouse.move(q['x']+40,q['y']+40); pg.mouse.down(); pg.wait_for_timeout(600); pg.mouse.up(); pg.wait_for_timeout(150)
    assert pg.locator('.hero.sel').count()==1; pg.screenshot(path=OUT+'/lib_sel.png'); pg.click('[data-sel=del]'); pg.wait_for_timeout(300)
    assert pg.get_attribute('.hero','data-open')=='b' and ids('#libList .lib-item')=='t,f1,f2,f3,f4'
    # kaydırıp hemen çıkınca kaldığın yer kaybolmaz
    pg.evaluate("async()=>{const a=articles.find(x=>x.id=='b'); a.blocks=Array.from({length:40},()=>({t:'p',text:'The harbor was quiet when she finally decided to walk home again.'})); await openArticle('b')}")
    pg.wait_for_timeout(300); pg.evaluate("scrollTo(0,700)"); pg.wait_for_timeout(60); pg.evaluate("show('read')"); pg.wait_for_timeout(900)
    assert pg.evaluate("DB.all('articles').then(l=>l.find(a=>a.id=='b').scrollY)")==700
    pg.evaluate("openArticle('b',true)"); pg.wait_for_timeout(300); assert pg.evaluate('scrollY')==700
    b.close()
srv.terminate(); print('errs', errs)
