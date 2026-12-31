import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
# Kütüphanem: fotoğrafsız yazıda baş harfli kapak, tweet'te asıl metin ve yazar resmi, bitenler ayrı rafta, rafta basılı tutup silme
import subprocess, sys, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen([sys.executable,'-m','http.server','8878','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]
PX='data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='
SEED="""async(px)=>{const n=Date.now(); let k=0;
  const A=(id,title,site,pr,x={})=>DB.put({id,url:'https://s.com/'+id,title,site,image:'',blocks:[{t:'p',text:'Many were reluctant to go home.'}],words:900,minutes:5,createdAt:n-k,lastOpened:n-k++*1e3,progress:pr,scrollY:0,trans:{},...x},'articles');
  await A('a','First unread','Stripe',0); await A('b','Broken photo','The Guardian',0,{image:'https://yok.example/x.jpg'});
  await A('t','Ann: Your photos live in your account and we know how m','x.com · @ann',0,{tweet:{name:'Ann',handle:'ann',text:'Your photos live in your account and we know how much they matter. https://t.co/x',avatar:px}});
  for(const i of [1,2,3,4]) await A('f'+i,'Finished '+i,'BBC',1); }"""
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True)
    c.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else r.abort())
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8878/'); pg.wait_for_timeout(500); pg.evaluate(SEED,PX); pg.reload(); pg.wait_for_selector('.hero'); pg.wait_for_timeout(300)
    # yarım yazı yoksa büyük kartta sıradaki okunmamış yazı
    assert pg.get_attribute('.hero','data-open')=='a' and '5 dk' in pg.inner_text('.hero')
    ids=lambda s: pg.eval_on_selector_all(s,'e=>e.map(x=>x.dataset.open).join()')
    assert ids('#libList .lib-item')=='b,t' and ids('.lib-tile')=='f1,f2,f3,f4'
    # fotoğraf açılmazsa altındaki harf görünür
    assert pg.locator('[data-open=b] img').count()==0 and pg.inner_text('[data-open=b] .lib-gen')=='G'
    # tweet: kırpılmış başlık değil asıl metin, altında yazarın adı ve resmi
    t=pg.inner_text('[data-open=t]'); assert 'how much they matter.' in t and 't.co' not in t and 'Ann' in t and pg.locator('[data-open=t] img').count()==1, t
    pg.click('[data-done]'); pg.wait_for_selector('.lib-item[data-open=f1]'); assert ids('#libList .lib-item')=='b,t,f1,f2,f3,f4'; pg.click('[data-done]'); pg.wait_for_selector('.lib-tile')
    # rafta basılı tutunca seçilir ve silinir
    pg.locator('.lib-tile').first.scroll_into_view_if_needed(); q=pg.locator('.lib-tile').first.bounding_box()
    pg.mouse.move(q['x']+40,q['y']+40); pg.mouse.down(); pg.wait_for_timeout(600); pg.mouse.up(); pg.wait_for_timeout(150)
    assert pg.locator('.lib-tile.sel').count()==1; pg.screenshot(path=OUT+'/lib_sel.png'); pg.click('[data-sel=del]'); pg.wait_for_timeout(300); assert ids('.lib-tile')=='f2,f3,f4'
    b.close()
srv.terminate(); print('errs', errs)
