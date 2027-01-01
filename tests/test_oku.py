import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
# Oku: kitap kapağı + kapağın rengi, okudukça dolan seviye kutusu, İngilizce olmayan yazı, + ekranında link ve kitap
import subprocess, sys, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen([sys.executable,'-m','http.server','8896','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]
SEED="""async()=>{const n=Date.now(); let k=0;
  const c=Object.assign(document.createElement('canvas'),{width:60,height:90}), x=c.getContext('2d'); x.fillStyle='#a08258'; x.fillRect(0,0,60,90); x.fillStyle='#221c18'; x.fillRect(15,15,30,35);
  const A=(id,title,site,pr,text,y={})=>DB.put({id,url:'https://s.com/'+id,title,site,image:'',blocks:[{t:'p',text}],words:200,minutes:1,createdAt:n-k,lastOpened:n-k++*1e3,progress:pr,scrollY:0,trans:{},...y},'articles');
  const en='The government said on Friday that it would not change the rules for people who work from home.';
  await A('k','Charles Dickens','Kitap',.11,en,{kind:'book',author:'Paul Shipton',image:c.toDataURL(),chapters:[{title:'1',b0:0,b1:1,w:200,w0:0}]});
  await A('v','Is this working?','The Verge',.54,en);
  const pt='confesse que você ainda faz isso mesmo depois de tantos anos';
  await A('p',pt,'x.com',0,pt,{tweet:{name:'ronni',handle:'r',text:pt}});
  await A('j','Kubernetes v1.33 Anthropic Claude Vercel Postgres shipped','x.com',0,'Kubernetes Anthropic Claude Vercel Postgres shipped to prod for you');
  await A('l','A long English headline that takes more than one line on the phone','BBC',0,en); await A('f','Finished','BBC',1,en); }"""
with sync_playwright() as p:
    b=p.chromium.launch()
    for ui in ('light','dark'):
        c=b.new_context(viewport={'width':386,'height':859},device_scale_factor=2,is_mobile=True,has_touch=True)
        c.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else r.abort())
        pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.goto('http://localhost:8896/'); pg.wait_for_timeout(500); pg.evaluate(f"localStorage.setItem('lens.uiTheme','\"{ui}\"')"); pg.evaluate(SEED); pg.reload(); pg.wait_for_selector('.hero.bk'); pg.wait_for_timeout(400)
        pg.screenshot(path=f'{OUT}/oku_{ui}.png')
        assert pg.inner_text('.hero-go')=='Devam et' and '%11' in pg.inner_text('.hero')
        rgb=[int(v) for v in pg.evaluate("getComputedStyle(document.querySelector('.hero')).backgroundColor.match(/\\d+/g)")]
        assert max(rgb)<=64 and rgb[0]>rgb[2], rgb
        box=lambda i: pg.locator(f'[data-open={i}] .lib-lv')
        assert '54%' in box('v').get_attribute('style') and box('l').get_attribute('style')=='--p:0%'
        assert box('p').inner_text()=='PT' and 'İngilizce değil' in pg.inner_text('[data-open=p]')
        assert box('j').inner_text() not in ('PT','ES','FR','DE','IT','TR') and 'değil' not in pg.inner_text('[data-open=j]')
        assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth")
        # + ekranı: link kutusu ve kitap; yazı yazılınca çekilirler
        pg.click('.tab-add'); assert pg.is_visible('#bookAddBtn'); pg.click('#libAddBtn'); assert pg.is_visible('#libUrl'); pg.screenshot(path=f'{OUT}/oku_ekle_{ui}.png')
        pg.fill('#addText','reluctant'); pg.wait_for_timeout(100); assert pg.is_hidden('#libAddBtn') and pg.is_hidden('#libUrl')
        c.close()
    b.close()
srv.terminate(); print('errs', errs)
