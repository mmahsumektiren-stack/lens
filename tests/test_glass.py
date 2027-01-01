import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
# Liquid Glass: cam kipi, alt menü, saydamlığı azalt, dar ekranda taşma
import subprocess, sys, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen([sys.executable,'-m','http.server','8877','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]
PX='data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='
SEED="""async(px)=>{const n=Date.now();
  const mk=(id,t,type,due,ago,x={})=>DB.put({id,term:t,context:'We saw '+t+' here today.',source:'',status:'ready',createdAt:n-ago*1e3,srs:{due:n+due,ease:2.5,interval:0,reps:0,lapses:0},ai:{type,pos:'x',meaning_tr:'anlam-'+t,examples:[],synonyms:[]},...x});
  await mk('r','reluctant','word',-5e3,1,{article:{id:'A1',title:'T',site:'s.com'},source:'https://s.com/a1'}); await mk('d','drought','word',-4e3,2); await mk('o','carry out','phrasal_verb',9e8,3); await mk('c','close','word',9e8,4);
  const A=(id,pr,t)=>DB.put({id,url:'https://s.com/'+id,title:'Title '+id,site:'s.com',byline:'',published:'',image:px,blocks:[{t:'p',text:t}],words:900,minutes:5,createdAt:n,lastOpened:n,progress:pr,scrollY:0,trans:{}},'articles');
  await A('A1',.4,'Many were reluctant to go home.'); await A('A2',0,'He was reluctant to stay.'); }"""
def hold(pg, sel):
    b=pg.locator(sel).bounding_box(); pg.mouse.move(b['x']+60,b['y']+b['height']/2); pg.mouse.down(); pg.wait_for_timeout(600); pg.mouse.up(); pg.wait_for_timeout(150)
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':360,'height':852},is_mobile=True,has_touch=True,color_scheme='light')
    c.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else r.abort())
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8877/'); pg.wait_for_timeout(500); pg.evaluate(SEED,PX); pg.reload(); pg.wait_for_selector('.hero')
    rows=lambda: pg.eval_on_selector_all('#cardList .item','e=>e.map(x=>x.dataset.id).join("")')
    # küçük camlar arkasını kırar (Chromium), büyük panel yalnız bulanık
    mode=lambda: pg.get_attribute('html','data-glass'); bf=lambda s: pg.eval_on_selector(s,'e=>getComputedStyle(e).backdropFilter')
    assert mode()=='lens', mode(); pg.wait_for_timeout(300); pg.click('.tabs [data-view=list]'); pg.wait_for_timeout(300); assert 'url(' in bf('.top-acts'), bf('.top-acts'); pg.click('.tabs [data-view=read]')
    # alt menü: kenardan kenara düz zemin, artı ortada; Ekle açılınca başka sekme seçili kalmaz
    q=pg.locator('.tabs').bounding_box(); assert q['x']==0 and q['width']==360 and q['y']+q['height']==852 and bf('.tabs')=='none', q
    assert pg.eval_on_selector_all('.tabs button','e=>e.map(x=>x.dataset.view).join()')=='read,review,add,list,settings'
    pg.click('.tab-add'); assert pg.is_visible('#view-add') and pg.eval_on_selector_all('.tabs .active','e=>e.map(x=>x.dataset.view).join()')=='add'
    # uzun listede inince menü yerinde ve tam kalır
    pg.evaluate("async()=>{for(let i=0;i<20;i++)await DB.put({id:'z'+i,term:'word'+i,context:'',source:'',status:'ready',createdAt:1e12+i,srs:{due:9e15,ease:2.5,interval:0,reps:0,lapses:0},ai:{type:'word'}})}")
    pg.reload(); pg.wait_for_selector('.hero'); pg.click('.tabs [data-view=list]'); pg.wait_for_selector('[data-id=z5]')
    w=pg.locator('.tabs').bounding_box(); pg.evaluate('scrollTo(0,300)'); pg.wait_for_timeout(500); assert pg.locator('.tabs').bounding_box()==w; pg.screenshot(path=OUT+'/glass_min.png')
    # Saydamlığı azalt: dolu zemin, yenileyince de kalır
    pg.click('.tabs [data-view=settings]'); pg.locator('#solidGlass').evaluate('e=>e.click()'); assert mode()=='solid' and bf('.top-acts')=='none'
    pg.reload(); pg.wait_for_selector('.hero'); assert mode()=='solid'; pg.screenshot(path=OUT+'/glass_solid.png')
    # 320 px'de hiçbir ekran yana taşmaz
    pg.set_viewport_size({'width':320,'height':640})
    for v in ['read','list','settings','add']:
        pg.click('.tabs [data-view=%s]'%v); pg.wait_for_timeout(100); assert pg.evaluate('document.documentElement.scrollWidth')<=320, v
    pg.click('.tabs [data-view=review]'); pg.click('#revealBtn'); pg.wait_for_timeout(500); assert pg.evaluate('document.documentElement.scrollWidth')<=320; pg.screenshot(path=OUT+'/glass_320.png')
    b.close()
srv.terminate(); print('errs', errs)
