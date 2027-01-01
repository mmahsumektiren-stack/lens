import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))  # repo kökü
OUT = _os.path.join(ROOT, 'tests', 'out'); _os.makedirs(OUT, exist_ok=True)
# Vitrin tasarımı: seviye süzgeci, basılı tutunca seçip silme (kart + yazı), açık kartta geri tuşu, tekrar ilerlemesi ve geri alma, görünüm ayarı
import subprocess, sys, time
from playwright.sync_api import sync_playwright
srv=subprocess.Popen([sys.executable,'-m','http.server','8863','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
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
    b=p.chromium.launch(); c=b.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,color_scheme='light')
    c.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url else r.abort())
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8863/'); pg.wait_for_timeout(500); pg.evaluate(SEED,PX); pg.reload(); pg.wait_for_selector('.hero')
    rows=lambda: pg.eval_on_selector_all('#cardList .item','e=>e.map(x=>x.dataset.id).join("")')
    # Oku: yarım yazı büyük kartta, listede tekrarlanmaz; bekleyen tekrar düğmesi
    assert pg.get_attribute('.hero','data-open')=='A1' and pg.locator('#libList [data-open]').count()==1
    assert '3 min left' in pg.inner_text('.hero') and pg.inner_text('.tab-bar b')=='2'
    pg.click('#paneDiscBtn'); assert pg.is_hidden('#readTop'); pg.click('#paneLibBtn'); assert pg.is_visible('#readTop')
    # seviye süzgeci: close'un B2 satırı da sayılır, kutuda o seviye yazar
    pg.click('.tabs [data-view=list]'); assert rows()=='rdoc', rows()
    pg.click('[data-lv="4"]'); assert rows()=='dc', rows(); assert pg.inner_text('.item[data-id=c] .lvt')=='B2'
    pg.click('[data-lv=ph]'); assert rows()=='o', rows()
    pg.click('[data-lv="3"]'); pg.click('[data-lv="2"]'); pg.click('[data-lv=all]')
    assert pg.inner_text('.item[data-id=c] .lvt')=='A1' and pg.locator('.item[data-id=o] .m').inner_text()=='' and 'anlam' not in pg.inner_text('#cardList')
    # aşağı kaydırınca seviye düğmeleri üstte kalır ve basılabilir
    pg.evaluate("document.body.style.minHeight='3000px';document.querySelector('#view-list').style.minHeight='2500px';scrollTo(0,900)"); pg.wait_for_timeout(100)
    bx=pg.locator('[data-lv="4"]').bounding_box(); assert 0<=bx['y']<30, bx
    pg.click('[data-lv="4"]'); assert rows()=='dc' and pg.evaluate('scrollY')==0
    pg.click('[data-lv=all]'); pg.evaluate("document.body.style.minHeight='';document.querySelector('#view-list').style.minHeight=''")
    # arama düğmesi
    pg.click('#searchBtn'); pg.fill('#search','drou'); assert rows()=='d'; pg.click('#searchBtn'); assert rows()=='rdoc' and pg.is_hidden('#search')
    # karttan yazıya git, geri → aynı kart, geri → liste
    pg.click('.item[data-id=r] .head'); assert pg.is_visible('#cardView')
    pg.click('#cardView [data-open-art]'); pg.wait_for_selector('#view-reader:not([hidden])'); assert pg.is_hidden('#cardView')
    pg.go_back(); pg.wait_for_timeout(300); assert pg.is_visible('#cardView') and pg.evaluate('openCard')=='r'
    pg.go_back(); pg.wait_for_timeout(300); assert pg.is_hidden('#cardView') and pg.evaluate('currentView')=='list'
    # basılı tut: seç, açılmasın; ikinciyi dokunarak ekle; vazgeç; sonra sil
    hold(pg,'.item[data-id=o] .head'); assert pg.is_hidden('#cardView') and pg.is_hidden('.tabs') and '1 card' in pg.inner_text('#selBar')
    pg.click('.item[data-id=c] .head'); assert '2 cards' in pg.inner_text('#selBar') and pg.is_hidden('#cardView')
    pg.click('[data-sel=no]'); assert rows()=='rdoc' and pg.is_visible('.tabs') and pg.locator('.item.sel').count()==0
    hold(pg,'.item[data-id=o] .head'); pg.click('[data-sel=del]'); pg.wait_for_timeout(200)
    assert rows()=='rdc' and pg.evaluate("DB.all().then(a=>a.length)")==3
    pg.click('.item[data-id=d] .head'); assert pg.is_visible('#cardView'), 'seçimden sonra dokunuş yine açmalı'; pg.click('#cvBack'); pg.wait_for_timeout(200)
    # tekrar: fotoğraf, ilerleme, geri al
    pg.click('.tabs [data-view=review]'); pg.wait_for_timeout(300)
    assert pg.is_hidden('.tabs') and '1 / 2' in pg.inner_text('.rv-bar') and pg.locator('.rv-photo').count()==1
    before=pg.evaluate("JSON.stringify(cards.find(c=>c.id=='r').srs)")
    pg.click('#revealBtn'); pg.click('[data-grade="3"]'); pg.wait_for_timeout(200); assert '2 / 2' in pg.inner_text('.rv-bar') and pg.locator('.rv-photo').count()==0
    pg.click('#rvUndo'); pg.wait_for_timeout(200); assert '1 / 2' in pg.inner_text('.rv-bar') and pg.evaluate("JSON.stringify(cards.find(c=>c.id=='r').srs)")==before
    for _ in range(2): pg.click('#revealBtn'); pg.click('[data-grade="2"]'); pg.wait_for_timeout(200)
    assert pg.is_visible('.tabs') and 'All done' in pg.inner_text('#reviewArea')
    # yazıyı basılı tutup sil
    pg.click('.tabs [data-view=read]'); pg.wait_for_timeout(300); hold(pg,'#libList [data-open=A2]'); assert '1 item' in pg.inner_text('#selBar')
    pg.click('[data-sel=del]'); pg.wait_for_timeout(300); assert pg.locator('[data-open=A2]').count()==0 and pg.locator('.hero').count()==1
    # yazı ve kart silmeyi geri al
    pg.click('#toast button'); pg.wait_for_timeout(300); assert pg.locator('[data-open=A2]').count()==1 and pg.evaluate("DB.all('articles').then(a=>a.length)")==2
    pg.click('.tabs [data-view=list]'); n=pg.locator('.item').count(); pg.click('.item[data-id=c] .head'); pg.wait_for_timeout(450)
    assert pg.evaluate("document.querySelector('meta[name=theme-color]').content")!='#0f1113', 'üst çubuk kartın rengini almalı'
    pg.click('#cardView [data-act=del]'); pg.wait_for_timeout(400); assert pg.is_hidden('#cardView') and pg.locator('.item').count()==n-1
    pg.click('#toast button'); pg.wait_for_timeout(300); assert pg.locator('.item').count()==n
    # okuyucu: Aa paneli metne dokununca kapanır (kelime açılmaz); geri tuşu önce kelime panelini kapatır
    pg.click('.tabs [data-view=read]'); pg.click('.hero'); pg.wait_for_timeout(800); w='.rb .w >> nth=1'
    pg.click('#rAa'); pg.wait_for_timeout(350); assert pg.is_visible('#rPrefs'); pg.click(w); pg.wait_for_timeout(300); assert pg.is_hidden('#rPrefs') and pg.is_hidden('#sheet')
    pg.click(w); pg.wait_for_timeout(350); assert pg.is_visible('#sheet'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300); assert pg.is_hidden('#sheet') and pg.evaluate('currentView')=='reader'
    pg.click('#rBack'); pg.wait_for_timeout(300)
    # görünüm: varsayılan koyu, açık seçilince kalıcı
    ui=lambda: pg.evaluate("document.documentElement.dataset.ui"); assert ui()=='dark'
    pg.click('.tabs [data-view=settings]'); pg.click('[data-ui-theme=light]'); assert ui()=='light'; pg.reload(); assert ui()=='light'
    b.close()
srv.terminate(); print('errs',errs)
