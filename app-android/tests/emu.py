"""Emülatördeki Lens uygulamasını adb ve WebView'in DevTools soketi üzerinden süren yardımcı.
Bağımlılık: websocket-client (pip) + standart kütüphane."""
import json, os, re, shlex, struct, subprocess, time, urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, namedtuple

import websocket

PKG = os.environ.get('LENS_PKG', 'io.github.mmahsumektiren.lensapp.test')
CLS = 'io.github.mmahsumektiren.lensapp'
ORIGIN = 'https://appassets.androidplatform.net/'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
READY = "typeof DB !== 'undefined' && window.lensReady === true"

Box = namedtuple('Box', 'l t r b')
Node = namedtuple('Node', 'text desc id pkg cls box enabled')


class TestFail(AssertionError):
    """Beklenen durum oluşmadı."""


class JSError(Exception):
    """Sayfada çalıştırılan ifade hata verdi."""


class PageGone(Exception):
    """DevTools bağlantısı koptu ya da sayfa yenilendi: yeniden bağlanmak gerekir."""


def poll(fn, timeout, what, every=0.3):
    """fn doğru bir değer dönene kadar bekler; olmazsa what ile TestFail."""
    end = time.monotonic() + timeout
    while True:
        v = fn()
        if v:
            return v
        if time.monotonic() > end:
            raise TestFail(f'{timeout} sn içinde olmadı: {what() if callable(what) else what}')
        time.sleep(every)


class Emu:
    def __init__(self, pkg=PKG):
        self.pkg = pkg
        self.ws = None
        self.port = None
        self.seq = 0
        self.exceptions = []   # yakalanmamış JS hataları
        self._seen = set()
        os.makedirs(OUT, exist_ok=True)

    # ---------- adb ----------
    def adb(self, *args, timeout=60, binary=False, check=True):
        p = subprocess.run(['adb', *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, timeout=timeout)
        if check and p.returncode:
            raise TestFail(f"adb {' '.join(args)[:200]} → {p.returncode}: {(p.stderr or p.stdout).decode('utf-8', 'replace')[:300]}")
        return p.stdout if binary else p.stdout.decode('utf-8', 'replace')

    def sh(self, *args, timeout=60, check=False):
        """Telefonda komut: argümanlar uzak kabuk için ayrı ayrı tırnaklanır."""
        return self.adb('shell', ' '.join(shlex.quote(str(a)) for a in args), timeout=timeout, check=check)

    def prepare(self):
        """Koşu başında bir kez: animasyonsuz, uyanık, kilitsiz, ekran klavyesi açık bir telefon."""
        self.adb('wait-for-device', timeout=180)
        poll(lambda: self.sh('getprop', 'sys.boot_completed').strip() == '1', 180, 'emülatör açılışı', 2)
        for k in ('window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'):
            self.sh('settings', 'put', 'global', k, '0')
        self.sh('settings', 'put', 'global', 'hide_error_dialogs', '1')  # başka uygulamanın ANR penceresi odağı çalmasın
        self.sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1')
        self.sh('settings', 'put', 'system', 'screen_off_timeout', '1800000')
        self.sh('settings', 'put', 'system', 'accelerometer_rotation', '0')
        self.sh('svc', 'power', 'stayon', 'true')
        self.sh('input', 'keyevent', 'KEYCODE_WAKEUP')
        self.sh('wm', 'dismiss-keyguard')
        # Chrome'un ilk açılış sihirbazı (varsa) dış bağlantı testini bozmasın
        self.adb('shell', "echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line", check=False)
        self.sh('am', 'set-debug-app', '--persistent', 'com.android.chrome')
        if not self.sh('pm', 'path', self.pkg).strip():
            raise SystemExit(f'{self.pkg} telefonda kurulu değil')

    # ---------- uygulama yaşam döngüsü ----------
    def pid(self):
        return (self.sh('pidof', self.pkg).split() or [None])[0]

    def stop(self):
        self.close()
        self.sh('am', 'force-stop', self.pkg)
        poll(lambda: not self.pid(), 15, 'uygulamanın durması')

    def clear(self):
        self.close()
        out = self.sh('pm', 'clear', self.pkg)
        if 'Success' not in out:
            raise TestFail('pm clear: ' + out.strip())
        self.sh('pm', 'grant', self.pkg, 'android.permission.POST_NOTIFICATIONS')

    def am_start(self, *args, timeout=60):
        out = self.sh('am', 'start', *args, timeout=timeout)
        if re.search(r'^(Error|Exception)|SecurityException|does not exist', out, re.M):
            raise TestFail('am start: ' + out.strip()[:400])
        return out

    def launch(self, *extra, ready=True, timeout=60):
        """Uygulamayı simgesinden açar gibi başlatır. Dönen: {'total': ms, 'state': 'COLD'|'WARM'|'HOT', 'ready': sn}"""
        t0 = time.monotonic()
        out = self.am_start('-W', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER',
                            '-f', '0x10200000', '-n', f'{self.pkg}/{CLS}.MainActivity', *extra)
        r = {'total': int((re.search(r'TotalTime: (\d+)', out) or [0, -1])[1]), 'state': (re.search(r'LaunchState: (\w+)', out) or [0, '?'])[1]}
        if ready:
            self.wait_ready(timeout)
        r['ready'] = round(time.monotonic() - t0, 1)
        return r

    def wait_ready(self, timeout=60):
        self.wait_for(READY, timeout, what='window.lensReady')

    def fresh(self):
        """Verisi silinmiş, yeni açılmış uygulama."""
        self.stop()
        self.clear()
        # Android eski görevi en çok 1 sn sonra "remove task" ile siler ve o sırada açılmış yeni süreci de öldürür:
        # hemen açılırsa `am start -W` hiç dönmez. Silme bitene kadar bekle.
        time.sleep(2)
        return self.launch()

    def share(self, text, subject=None):
        a = ['-a', 'android.intent.action.SEND', '-t', 'text/plain', '-n', f'{self.pkg}/{CLS}.ShareActivity', '--es', 'android.intent.extra.TEXT', text]
        self.am_start(*a, *(['--es', 'android.intent.extra.SUBJECT', subject] if subject else []))

    def process_text(self, text):
        self.am_start('-a', 'android.intent.action.PROCESS_TEXT', '-t', 'text/plain', '-n', f'{self.pkg}/{CLS}.ProcessTextActivity',
                      '--es', 'android.intent.extra.PROCESS_TEXT', text)

    def foreground(self):
        """Öndeki etkinlik: (paket, sınıf)"""
        out = self.sh('dumpsys', 'activity', 'activities')
        for key in ('topResumedActivity', 'mResumedActivity', 'ResumedActivity'):
            m = re.search(key + r'\s*[=:]\s*ActivityRecord\{\S+ u\d+ ([\w.]+)/([\w.$]+)', out)
            if m:
                return m[1], m[2]
        return '', ''

    def is_front(self):
        return self.foreground()[0] == self.pkg

    def wait_front(self, yes=True, timeout=20):
        poll(lambda: self.is_front() == yes, timeout, lambda: f"uygulama {'öne gelmeli' if yes else 'önden çekilmeli'} (önde: {'/'.join(self.foreground())})")

    # ---------- DevTools ----------
    def _targets(self):
        """Uygulamanın WebView sayfaları (her çağrıda güncel; süreç değiştiyse yeni sokete yönlenir)."""
        pid = self.pid()
        if not pid:
            raise PageGone('uygulama süreci yok')
        name = f'webview_devtools_remote_{pid}'
        if self.port is None or self.port[0] != pid:
            if self.port:
                self.adb('forward', '--remove', f'tcp:{self.port[1]}', check=False)
            self.port = (pid, int(self.adb('forward', 'tcp:0', 'localabstract:' + name).strip()))
        try:
            op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            return json.load(op.open(f'http://127.0.0.1:{self.port[1]}/json/list', timeout=10))
        except (OSError, ValueError) as e:
            raise PageGone(f'DevTools soketi yanıt vermedi: {e}')

    def _page(self):
        pages = []
        for t in self._targets():
            if t.get('type') == 'page' and t.get('url', '').startswith(ORIGIN):
                try: d = json.loads(t.get('description') or '{}')
                except ValueError: d = {}
                pages.append((bool(d.get('attached')) * 2 + bool(d.get('visible')), t, d))
        if not pages:
            raise PageGone('Lens sayfası DevTools listesinde yok')
        return max(pages, key=lambda p: p[0])[1:]

    def _ws_url(self, target):
        return f"ws://127.0.0.1:{self.port[1]}/devtools/page/{target['id']}"

    def connect(self):
        self.close()
        target, _ = self._page()
        try:
            self.ws = websocket.create_connection(self._ws_url(target), timeout=15, suppress_origin=True, http_no_proxy=['127.0.0.1'])
            self.cmd('Runtime.enable')  # bağlanmadan önceki yakalanmamış hatalar da bildirilir
        except (OSError, websocket.WebSocketException) as e:
            self.close()
            raise PageGone(f'DevTools bağlantısı: {e}')

    def close(self):
        if self.ws:
            try: self.ws.close(timeout=1)
            except Exception: pass
        self.ws = None

    def cmd(self, method, params=None, timeout=20):
        if not self.ws:
            self.connect()
        self.seq += 1
        me, end = self.seq, time.monotonic() + timeout
        try:
            self.ws.send(json.dumps({'id': me, 'method': method, 'params': params or {}}))
            while True:
                self.ws.settimeout(max(0.1, end - time.monotonic()))
                m = json.loads(self.ws.recv() or 'null') or {}
                if m.get('method') == 'Runtime.exceptionThrown':
                    self._exception(m['params'])
                if m.get('id') == me:
                    if 'error' in m:
                        raise PageGone(m['error'].get('message', '?'))
                    return m['result']
        except websocket.WebSocketTimeoutException:
            self.close()
            raise PageGone(f'{method} {timeout} sn yanıtsız kaldı')
        except (OSError, ValueError, websocket.WebSocketException) as e:
            self.close()
            raise PageGone(f'{method}: {e}')

    def _exception(self, p):
        d = p.get('exceptionDetails', {})
        txt = (d.get('exception') or {}).get('description') or d.get('text', '?')
        key = (p.get('timestamp'), txt)  # yeniden bağlanınca aynı hatalar tekrar bildirilir
        if key not in self._seen and 'ResizeObserver loop' not in txt:
            self._seen.add(key)
            self.exceptions.append(f"{txt[:300]} ({d.get('url', '')[-40:]}:{d.get('lineNumber', '?')})")

    def js(self, expr, timeout=20, gesture=False):
        """İfadeyi sayfada çalıştırır; Promise ise bekler, değeri JSON olarak döner. Bağlantı yoksa kurar (tekrar çalıştırmaz)."""
        if not self.ws:
            end = time.monotonic() + 20
            while True:
                try: self.connect(); break
                except PageGone:
                    if time.monotonic() > end: raise
                    time.sleep(0.4)
        r = self.cmd('Runtime.evaluate', {'expression': expr, 'awaitPromise': True, 'returnByValue': True, 'userGesture': gesture}, timeout)
        if 'exceptionDetails' in r:
            d = r['exceptionDetails']
            raise JSError(((d.get('exception') or {}).get('description') or d.get('text', '?'))[:400] + ' ← ' + expr[:160])
        return r['result'].get('value')

    def wait_for(self, expr, timeout=20, what=None, every=0.25):
        """İfade doğru olana kadar bekler; sayfa ya da süreç yeniden başlarsa yeniden bağlanır."""
        end, last = time.monotonic() + timeout, ''
        while True:
            try:
                v = self.js(expr, timeout=max(2, min(15, end - time.monotonic())))
                if v:
                    return v
                last = f'son değer: {v!r}'
            except (PageGone, JSError) as e:
                last = str(e)
            if time.monotonic() > end:
                raise TestFail(f'{timeout} sn içinde olmadı: {what or expr[:200]} ({last})')
            time.sleep(every)

    # ---------- dokunma ----------
    def geometry(self):
        """WebView'in ekrandaki yeri ve ölçeği: (solX, üstY, cihazpx/csspx)"""
        _, d = self._page()
        if d.get('width') and 'screenX' in d:
            x, y, w = d['screenX'], d['screenY'], d['width']
        else:
            box = next((n.box for n in self.ui() if n.cls == 'android.webkit.WebView' and n.pkg == self.pkg), None)
            if not box:
                raise TestFail('WebView ekranda bulunamadı')
            x, y, w = box.l, box.t, box.r - box.l
        return x, y, w / self.js('innerWidth')

    def to_device(self, box):
        x, y, k = self.geometry()
        return Box(x + box[0] * k, y + box[1] * k, x + box[2] * k, y + box[3] * k)

    def css_box(self, el):
        """Öğenin (JS ifadesi) CSS px kutusu; satıra bölünen kelimede ilk parça."""
        r = self.js(f"(() => {{ const e = {el}; if (!e) return null; const r = e.getClientRects()[0]; return r && r.width ? [r.left, r.top, r.right, r.bottom] : null; }})()")
        return Box(*r) if r else None

    def tap_xy(self, x, y):
        self.sh('input', 'tap', round(x), round(y), check=True)

    def tap_css(self, x, y):
        b = self.to_device((x, y, x, y))
        self.tap_xy(b.l, b.t)

    def tap(self, sel, timeout=10, scroll=True):
        """Seçiciye (ya da 'js:' ile başlayan ifadenin öğesine) gerçek parmak dokunuşu.
        Öğe görünür, yerine oturmuş ve üstü açık olana kadar bekler."""
        el = sel[3:] if sel.startswith('js:') else f'document.querySelector({json.dumps(sel)})'
        if scroll:
            self.wait_for(f"(() => {{ const e = {el}; if (!e) return false; const r = e.getBoundingClientRect(); "
                          "if (r.top < 60 || r.bottom > innerHeight - 90) e.scrollIntoView({ block: 'center', behavior: 'instant' }); return true; })()", timeout, f'{sel} sayfada')
        prev, end, why = None, time.monotonic() + timeout, 'görünmüyor'
        while time.monotonic() < end:
            r = self.js(f"(() => {{ const e = {el}; if (!e) return null; const r = e.getClientRects()[0]; if (!r || !r.width) return null; "
                        "const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, h = document.elementFromPoint(x, y); "
                        "return { x, y, ok: !!h && (e === h || e.contains(h) || h.contains(e)), hit: h ? h.tagName + '#' + h.id + '.' + h.className : 'ekran dışı' }; })()")
            if r and r['ok'] and prev and (prev['x'], prev['y']) == (r['x'], r['y']):
                return self.tap_css(r['x'], r['y'])
            if r and not r['ok']:
                why = 'üstünü örten var: ' + str(r['hit'])[:80]
            prev = r
            time.sleep(0.12)
        raise TestFail(f'{sel} dokunulamadı ({why})')

    def swipe_css(self, x0, y0, x1, y1, ms=250):
        a = self.to_device((x0, y0, x1, y1))
        self.sh('input', 'swipe', *(round(v) for v in a), ms, check=True)

    def key(self, name):
        self.sh('input', 'keyevent', name if name.isdigit() else 'KEYCODE_' + name, check=True)

    def back(self): self.key('BACK')

    def home(self):
        self.key('HOME')
        self.wait_front(False)

    def type_text(self, text):
        self.sh('input', 'text', text.replace(' ', '%s'), check=True)

    # ---------- ekran ----------
    def shot(self, name):
        time.sleep(0.7)  # DOM değişikliği ekrana çizilsin
        try: png = self.adb('exec-out', 'screencap', '-p', binary=True, check=False)
        except subprocess.TimeoutExpired: return None
        path = os.path.join(OUT, re.sub(r'[^\w.-]', '_', name) + '.png')
        with open(path, 'wb') as f: f.write(png)
        return path

    def pixels(self):
        """Ham ekran görüntüsü: (genişlik, yükseklik, RGBA bayt dizisi)"""
        raw = self.adb('exec-out', 'screencap', binary=True)
        w, h = struct.unpack('<II', raw[:8])
        return w, h, memoryview(raw)[len(raw) - w * h * 4:]

    @staticmethod
    def region_colors(px, box, step=3):
        """Bölgedeki baskın rengin parlaklığı ve ondan en uzak parlaklık farkı (0–255): (zemin, kontrast)"""
        w, h, d = px
        c = Counter()
        for y in range(max(0, int(box.t)), min(h, int(box.b)), step):
            for x in range(max(0, int(box.l)), min(w, int(box.r)), step):
                i = (y * w + x) * 4
                c[(d[i], d[i + 1], d[i + 2])] += 1
        if not c:
            raise TestFail(f'boş bölge: {box}')
        lum = lambda p: 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]
        bg = lum(c.most_common(1)[0][0])
        return bg, max(abs(lum(p) - bg) for p in c)

    def insets(self):
        """Sistem çubukları ve klavye: {'statusBars': Box, 'navigationBars': Box, 'ime': Box} — yalnız görünenler"""
        out, res = self.sh('dumpsys', 'window', 'displays') + self.sh('dumpsys', 'window', 'windows'), {}
        for m in re.finditer(r'InsetsSource\b[^\n]*?\bm?[tT]ype=(\w+)[^\n]*?\bm?[fF]rame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\][^\n]*?\bm?[vV]isible=(true|false)', out):
            kind = {'ITYPE_STATUS_BAR': 'statusBars', 'ITYPE_NAVIGATION_BAR': 'navigationBars', 'ITYPE_IME': 'ime'}.get(m[1], m[1])
            b = Box(*map(int, m.group(2, 3, 4, 5)))
            if kind in ('statusBars', 'navigationBars', 'ime') and m[6] == 'true' and b.b > b.t and b.r > b.l:
                res.setdefault(kind, b)
        return res

    def behind_bars(self, *sels):
        """Görünen öğelerden içeriği (dolgu hariç) durum/gezinme çubuğunun altında kalanlar."""
        ins = self.insets()
        if 'statusBars' not in ins:
            raise TestFail('durum çubuğu ölçüsü dumpsys çıktısında bulunamadı')
        top = ins['statusBars'].b
        nav = ins.get('navigationBars')
        els = self.js("""((sels) => sels.flatMap((s) => [...document.querySelectorAll(s)].map((e) => {
            const r = e.getBoundingClientRect(), c = getComputedStyle(e);
            if (!r.width || !r.height || c.visibility === 'hidden') return null;
            return [s + ' ' + e.textContent.trim().slice(0, 20), [r.left + parseFloat(c.paddingLeft), r.top + parseFloat(c.paddingTop), r.right - parseFloat(c.paddingRight), r.bottom - parseFloat(c.paddingBottom)]];
        }).filter(Boolean)))(%s)""" % json.dumps(sels))
        if not els:
            raise TestFail(f'ölçülecek öğe yok: {sels}')
        x, y, k = self.geometry()
        bad = []
        for name, (l, t, r, b) in els:
            if y + t * k < top - 1: bad.append(f'{name}: üst {y + t * k:.0f} < durum çubuğu {top}')
            if nav and nav.t > top and y + b * k > nav.t + 1: bad.append(f'{name}: alt {y + b * k:.0f} > gezinme çubuğu {nav.t}')
        return bad

    def ime_shown(self):
        return 'mInputShown=true' in self.sh('dumpsys', 'input_method')

    def hide_ime(self):
        if self.ime_shown():
            self.back()
            poll(lambda: not self.ime_shown(), 8, 'klavyenin kapanması')

    # ---------- yerel arayüz (uiautomator) ----------
    def ui_xml(self):
        f = '/data/local/tmp/lens-ui.xml'
        for _ in range(4):  # "could not get idle state" → yeniden dene
            self.sh('rm', '-f', f)
            self.sh('uiautomator', 'dump', f, timeout=40)
            x = self.sh('cat', f)
            if x.lstrip().startswith('<?xml'):
                return x
            time.sleep(0.7)
        return ''

    def ui(self):
        x = self.ui_xml()
        res = []
        for n in (ET.fromstring(x).iter('node') if x else []):
            b = re.findall(r'-?\d+', n.get('bounds', ''))
            if len(b) == 4:
                res.append(Node(n.get('text', ''), n.get('content-desc', ''), n.get('resource-id', ''), n.get('package', ''), n.get('class', ''),
                                Box(*map(int, b)), n.get('enabled') == 'true'))
        return res

    @staticmethod
    def find(nodes, text=None, desc=None, id=None):
        """Yazısı/açıklaması (büyük-küçük harf farksız, tam ya da listeden biri) ya da kimlik sonu eşleşen ilk düğüm."""
        def hit(v, want):
            return v.strip().lower() in [w.lower() for w in ([want] if isinstance(want, str) else want)]
        for n in nodes:
            if (text and hit(n.text, text)) or (desc and hit(n.desc, desc)) or (id and n.id.endswith('/' + id)):
                return n

    def tap_node(self, n):
        self.tap_xy((n.box.l + n.box.r) / 2, (n.box.t + n.box.b) / 2)

    def accept_dialog(self):
        """window.confirm penceresi: Tamam. (Pencere açıkken sayfa JS'i durur, o yüzden uiautomator.)"""
        n = poll(lambda: self.find(self.ui(), text=['OK', 'Tamam', 'Sil', 'Evet'], id='button1'), 15, 'onay penceresi')
        self.tap_node(n)

    def pick_document(self, name, timeout=75):
        """Sistem dosya seçicisinde (DocumentsUI) dosyayı bulup seçer: açık klasör → İndirilenler → arama."""
        docs = lambda: 'documentsui' in self.foreground()[0]
        poll(docs, 15, lambda: f"dosya seçicinin açılması (önde: {'/'.join(self.foreground())})")
        end, step, chosen = time.monotonic() + timeout, 0, None
        while time.monotonic() < end:
            if not docs():
                if chosen: break
                raise TestFail('dosya seçici kendiliğinden kapandı')
            nodes = self.ui()
            f = next((n for n in nodes if n.text == name and not n.cls.endswith('EditText')), None)
            if f:
                if not f.enabled:
                    raise TestFail(f'{name} seçicide soluk: uygulama bu dosya türünü kabul etmiyor')
                if chosen and time.monotonic() - chosen > 3:  # çoklu seçim kipi: dosya seçili, onay düğmesi bekliyor
                    ok = self.find(nodes, text=['Open', 'Select', 'Aç', 'Seç'], id='action_menu_select')
                    self.tap_node(ok or f)
                elif not chosen:
                    self.tap_node(f)
                    chosen = time.monotonic()
                time.sleep(0.7)
                continue
            if chosen:
                time.sleep(0.5)
                continue
            step += 1
            roots = self.find(nodes, desc=['Show roots', 'Kökleri göster'])
            dl = [n for n in nodes if n.text in ('Downloads', 'İndirilenler', 'Download')]
            if step in (1, 4) and roots:                 # menüyü aç
                self.tap_node(roots)
            elif step in (2, 5) and dl:                  # İndirilenler
                self.tap_node(dl[-1])
            elif step in (3, 6, 7):                      # geç yüklenen ya da aşağıda kalan liste
                w = max(n.box.r for n in nodes) if nodes else 1080
                h = max(n.box.b for n in nodes) if nodes else 2000
                self.sh('input', 'swipe', w // 2, int(h * .75), w // 2, int(h * .4), 300)
            elif step == 8:                              # arama
                s = self.find(nodes, desc=['Search', 'Ara'], id='option_menu_search')
                if s:
                    self.tap_node(s)
                    time.sleep(1)
                    self.type_text(name.rsplit('.', 1)[0])
                    self.key('ENTER')
            elif step > 10:
                step = 0
            time.sleep(1)
        else:
            raise TestFail(f"{name} dosya seçicide bulunamadı/seçilemedi (görünenler: {[n.text for n in self.ui() if n.text][:25]})")
        self.wait_front(True, 15)

    # ---------- dosya, ağ, tema ----------
    def scan_media(self):
        self.sh('content', 'call', '--uri', 'content://media', '--method', 'scan_volume', '--arg', 'external_primary', timeout=90)

    def push(self, local, name):
        self.adb('push', local, '/sdcard/Download/' + name)
        self.scan_media()

    def downloads(self, prefix):
        return sorted(f for f in self.sh('ls', '/sdcard/Download').split('\n') if f.strip().startswith(prefix))

    def rm_downloads(self, prefix):
        self.adb('shell', f'rm -f /sdcard/Download/{prefix}*', check=False)
        self.scan_media()

    def read_download(self, name):
        return self.adb('exec-out', 'cat ' + shlex.quote('/sdcard/Download/' + name), binary=True).decode('utf-8')

    def network(self, on, timeout=60):
        up = lambda: bool(re.search(r'Active default network: \d', self.sh('dumpsys', 'connectivity')))
        if up() == on:
            return
        self.sh('cmd', 'connectivity', 'airplane-mode', 'disable' if on else 'enable')
        for s in ('wifi', 'data'):
            self.sh('svc', s, 'enable' if on else 'disable')
        poll(lambda: up() == on, timeout, 'ağın ' + ('açılması' if on else 'kapanması'), 1)

    def ensure_net(self):
        """Emülatörün Wi-Fi'ı bazen internetsiz kalıyor (DNS çözülmüyor): düzelene kadar aç-kapat."""
        ok = lambda: '1 received' in self.sh('ping', '-c', '1', '-W', '2', 'github.com') or 'bytes of data' in self.sh('ping', '-c', '1', '-W', '2', 'github.com')
        for _ in range(4):
            try: return poll(ok, 12, 'emülatörde internet')
            except TestFail:
                self.sh('svc', 'wifi', 'disable'); time.sleep(2); self.sh('svc', 'wifi', 'enable')
        raise TestFail('emülatörde internet yok')

    def night(self, on):
        self.sh('cmd', 'uimode', 'night', 'yes' if on else 'no')

    def rotate(self, landscape):
        self.sh('settings', 'put', 'system', 'accelerometer_rotation', '0')
        self.sh('settings', 'put', 'system', 'user_rotation', '1' if landscape else '0')

    # ---------- günlük ----------
    def clear_log(self):
        self.adb('logcat', '-b', 'main,system,crash', '-c', check=False)
        self.exceptions.clear()

    def log(self):
        return self.adb('logcat', '-b', 'main,system,crash', '-d', '-v', 'threadtime', check=False)

    def crashes(self, log=None):
        """Bu senaryoda uygulamanın çökmesi / donması (ANR) / sayfa sürecinin çökmesi."""
        log = self.log() if log is None else log
        p, bad = re.escape(self.pkg), []
        lines = log.split('\n')
        for i, l in enumerate(lines):
            if re.search(r'AndroidRuntime: Process: ' + p + r'\b', l):
                bad.append('çökme: ' + ' | '.join(x.split('AndroidRuntime:')[-1].strip() for x in lines[i + 1:i + 5] if 'AndroidRuntime' in x)[:500])
            elif re.search(r'ANR in ' + p + r'\b', l):
                bad.append('ANR: ' + ' '.join(x.split(': ', 1)[-1].strip() for x in lines[i:i + 4])[:300])
            elif '>>> ' + self.pkg + ' <<<' in l:
                bad.append('yerel (native) çökme: ' + l[-200:])
            elif 'chromium' in l and re.search(r'Render(er)? process.*crash', l, re.I):
                bad.append('WebView sayfa süreci çöktü: ' + l[-200:])
        return list(dict.fromkeys(bad))
