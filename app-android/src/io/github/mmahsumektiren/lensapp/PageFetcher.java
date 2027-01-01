package io.github.mmahsumektiren.lensapp;

import android.app.Activity;
import android.net.http.SslError;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Sayfayı Lens'in arkasındaki ikinci bir tarayıcıda (Chrome motoru, kullanıcının bağlantısı) açar, bot doğrulaması varsa
 * bitmesini bekler ve yazıyı Readability ile çıkarır. Uzak sunucuları engelleyen sitelerde (Reuters vb.) işe yarar.
 */
final class PageFetcher {
    interface Done { void result(String json, String error); }
    interface Progress { void checking(); }

    private static final long FIRST_CHECK_MS = 1200, CHECK_EVERY_MS = 1500, GIVE_UP_MS = 30000;

    // bot doğrulaması sürüyor mu / sayfa yeterince yüklendi mi
    private static final String CHECK_JS = "(function(){var t=document.title||'';"
            + "var x=(document.body&&document.body.innerText)||'';"
            + "var ch=/just a moment|attention required|verify (that )?you are (a )?human|checking (your browser|if the site)|security check|bir dakika|doğrulanıyor/i.test(t+' '+x.slice(0,600));"
            + "return JSON.stringify({ch:ch,len:x.length,ready:document.readyState});})()";

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Activity act;
    private final ViewGroup host;
    private final Done cb;
    private final Progress progress;
    private WebView web;
    private long startedAt;
    private boolean done, extracting;

    PageFetcher(Activity act, ViewGroup host, Progress progress, Done cb) {
        this.act = act;
        this.host = host;
        this.progress = progress;
        this.cb = cb;
    }

    void start(String url) {
        web = new WebView(act);
        web.setFocusable(false);
        web.setImportantForAccessibility(android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        // en alta: Lens ekranı üstünü örter ama sayfa tam boyutta, normal yerleşir
        host.addView(web, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setBlockNetworkImage(true); // resimlere gerek yok, hız
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        // "wv" işareti bazı sitelerde gömülü tarayıcı engeline takılır: normal Chrome gibi görün
        ws.setUserAgentString(ws.getUserAgentString().replace("; wv", "").replaceAll("Version/\\d+\\.\\d+ ", ""));
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String s = r.getUrl().getScheme();
                return !"http".equals(s) && !"https".equals(s); // siteler kendi uygulamasını açmaya çalışmasın
            }

            @Override
            public void onPageFinished(WebView view, String u) { schedule(FIRST_CHECK_MS); }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                // internet yok / adres bulunamadı: tarayıcının hata sayfasını yazı sanma
                if (r.isForMainFrame()) finish(null, "couldn’t reach the page (" + e.getDescription() + ")");
            }

            @Override
            public void onReceivedSslError(WebView v, SslErrorHandler handler, SslError e) {
                handler.cancel();
                if (e.getUrl() != null && e.getUrl().equals(v.getUrl())) finish(null, "couldn’t make a secure connection");
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                finish(null, "the browser closed");
                return true;
            }
        });
        startedAt = System.currentTimeMillis();
        web.loadUrl(url);
        h.postDelayed(() -> finish(null, "the page didn’t open within 30 seconds"), GIVE_UP_MS);
    }

    private void schedule(long ms) {
        h.removeCallbacks(check);
        h.postDelayed(check, ms);
    }

    private final Runnable check = new Runnable() {
        @Override
        public void run() {
            if (done || extracting) return;
            web.evaluateJavascript(CHECK_JS, v -> {
                if (done || extracting) return;
                boolean wait = false;
                try {
                    JSONObject o = new JSONObject(unquote(v));
                    boolean challenge = o.optBoolean("ch");
                    if (challenge) progress.checking();
                    wait = challenge || o.optInt("len") < 400 || !"complete".equals(o.optString("ready"));
                } catch (Exception ignored) {}
                if (wait && System.currentTimeMillis() - startedAt < GIVE_UP_MS - 4000) schedule(CHECK_EVERY_MS);
                else extract();
            });
        }
    };

    private void extract() {
        extracting = true;
        String lib;
        try {
            lib = Assets.text(act, "www/readability.js") + "\n;\n" + Assets.text(act, "www/page-extract.js");
        } catch (Exception e) {
            finish(null, "couldn’t load Readability");
            return;
        }
        String js = "(function(){try{" + lib
                + "\nvar a=extractArticle(document.cloneNode(true),location.href);a.url=location.href;return JSON.stringify(a);"
                + "}catch(e){return JSON.stringify({error:String(e&&e.message||e)});}})()";
        web.evaluateJavascript(js, v -> {
            try {
                JSONObject a = new JSONObject(unquote(v));
                if (a.has("error")) { finish(null, "couldn’t extract the article: " + a.optString("error")); return; }
                JSONArray blocks = a.optJSONArray("blocks");
                if (blocks == null || blocks.length() == 0) { finish(null, "no article found on the page"); return; }
                finish(a.toString(), null);
            } catch (Exception e) {
                finish(null, "couldn’t read the result");
            }
        });
    }

    private void finish(String json, String error) {
        if (done) return;
        cancel();
        cb.result(json, error);
    }

    /** Sonuç vermeden durdurur (ekran kapanıyor). */
    void cancel() {
        if (done) return;
        done = true;
        h.removeCallbacksAndMessages(null);
        final WebView w = web;
        web = null;
        if (w == null) return;
        w.stopLoading();
        host.removeView(w);
        h.post(w::destroy); // geri çağrının içinden yok etme
    }

    /** evaluateJavascript sonucu JSON metni olarak tırnaklı gelir: çöz. */
    private static String unquote(String v) throws Exception {
        if (v == null || v.equals("null")) return "{}";
        return new JSONArray("[" + v + "]").getString(0);
    }
}
