package io.github.mmahsumektiren.lensapp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Browser;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Lens'in tek ekranı. Arayüz uygulamanın içindeki HTML/JS'tir (Assets); telefona özgü işler Bridge'den geçer. */
public class MainActivity extends Activity {
    static final String ACTION_CLIP = "io.github.mmahsumektiren.lensapp.CLIP";
    static final String ACTION_OPEN = "io.github.mmahsumektiren.lensapp.OPEN";
    private static final int PICK_FILE = 7;

    private final List<PageFetcher> fetchers = new ArrayList<>();
    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> picking;
    // static: sistem ekranı baştan kurarsa bekleyen paylaşım kaybolmasın
    private static String launch;        // sayfanın alacağı paylaşım/kısayol (JSON)
    private static boolean clipWanted;   // kutucuktan gelindi: pano ancak pencere öne gelince okunabilir
    private boolean ready, keyboard;
    volatile boolean focused;
    Speaker speaker;

    /** Paylaşılan metni Lens'te açar. */
    static void open(Activity from, String text, String title) {
        if (text.length() > 200000) text = text.substring(0, 200000);
        from.startActivity(new Intent(from, MainActivity.class).setAction(ACTION_OPEN)
                .putExtra("text", text).putExtra("title", title).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        IntentFilter f = new IntentFilter(Updater.ACTION);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(installResult, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(installResult, f);
        speaker = new Speaker(getApplicationContext(), (id, ev) -> js("lensNative.tts(" + q(id) + "," + q(ev) + ")"));
        if (Config.DEV) WebView.setWebContentsDebuggingEnabled(true);

        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        // Lens'in kendi görünümü telefonunkinden farklı olabilir: son kullanılan zemin
        String bg = getPreferences(MODE_PRIVATE).getString("bg", night ? "#000000" : "#ededf1");
        boolean light = getPreferences(MODE_PRIVATE).getBoolean("light", !night);
        setBars(bg, light, light);
        setupInsets();
        setupWeb();

        boolean fromHistory = (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (saved == null && !fromHistory) take(getIntent()); // eski paylaşımı ikinci kez açma
        web.loadUrl(Assets.HOME);
        shortcuts();
    }

    private void setupWeb() {
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(true); // seçilen EPUB / yedek dosyası
        ws.setTextZoom(100);
        ws.setSupportZoom(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE); // http:// resimler Chrome'daki gibi yükselsin
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.addJavascriptInterface(new Bridge(this), "LensNative");
        web.setDownloadListener((url, ua, cd, mime, len) -> { if (url.startsWith("http")) external(Uri.parse(url)); });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return Assets.isApp(r.getUrl()) ? Assets.serve(MainActivity.this, r.getUrl()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (Assets.isApp(u)) return false;
                if (r.isForMainFrame()) external(u); // bu pencerede Lens'ten başka sayfa açılmaz
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { ready = false; }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // telefon belleği boşalttı: ekranı baştan kur (veri diskte)
                root.removeView(v);
                v.destroy();
                web = null;
                ready = false;
                if (!isFinishing()) recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsConfirm(WebView v, String url, String msg, JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setMessage(msg)
                        .setPositiveButton(R.string.yes, (d, w) -> r.confirm())
                        .setNegativeButton(android.R.string.cancel, (d, w) -> r.cancel())
                        .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }

            @Override
            public boolean onJsAlert(WebView v, String url, String msg, JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setMessage(msg)
                        .setPositiveButton(android.R.string.ok, (d, w) -> r.confirm())
                        .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                // tür süzgeci yok: bazı telefonlar .epub türünü tanımaz ve dosyayı soluk gösterir; Lens içeriği kendisi denetler
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(i, PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    return false;
                }
                return true;
            }
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != PICK_FILE || picking == null) return;
        Uri u = res == RESULT_OK && data != null ? data.getData() : null;
        picking.onReceiveValue(u == null ? null : new Uri[]{u});
        picking = null;
    }

    /* ---------- sistem çubukları ve klavye ---------- */
    private void setupInsets() {
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarContrastEnforced(false);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT < 30) {
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                return in.consumeSystemWindowInsets();
            }
            Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets k = in.getInsets(WindowInsets.Type.ime());
            boolean kb = in.isVisible(WindowInsets.Type.ime());
            // sayfa çubukların arkasına da çizilir; boşluğu CSS bırakır (--safe-t, --safe-b). Klavye ise sayfayı kısaltır
            v.setPadding(b.left, 0, b.right, kb ? k.bottom : 0);
            float d = getResources().getDisplayMetrics().density;
            String s = Math.round(b.top / d) + "," + (kb ? 0 : Math.round(b.bottom / d));
            if (!s.equals(safe)) { safe = s; if (ready) js("lensNative.insets(" + s + ")"); }
            if (kb != keyboard) { keyboard = kb; js("lensNative.keyboard(" + kb + ")"); }
            return WindowInsets.CONSUMED;
        });
    }

    private volatile String safe = "0,0";
    String safeAreas() { return safe; }

    /** Dokunma titreşimi: telefonun kendi ayarı kapalıysa çalışmaz. */
    void haptic(String kind) {
        if (web == null) return;
        web.performHapticFeedback("hold".equals(kind) ? HapticFeedbackConstants.LONG_PRESS : HapticFeedbackConstants.CLOCK_TICK);
    }

    /** color: sayfanın zemini; top/bottom: saatin ve gezinme çubuğunun arkası açık renk mi (simgeler koyu olsun). */
    void setBars(String color, boolean top, boolean bottom) {
        int c;
        try { c = Color.parseColor(color); } catch (Exception e) { return; }
        root.setBackgroundColor(c);
        if (web != null) web.setBackgroundColor(c);
        getWindow().getDecorView().setBackgroundColor(c);
        if (Build.VERSION.SDK_INT >= 30) {
            int st = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS, nv = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController ctl = getWindow().getInsetsController();
            if (ctl != null) ctl.setSystemBarsAppearance((top ? st : 0) | (bottom ? nv : 0), st | nv);
        } else {
            getWindow().getDecorView().setSystemUiVisibility((top ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : 0) | (bottom ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
        }
        if (ready) getPreferences(MODE_PRIVATE).edit().putString("bg", color).putBoolean("light", bottom).apply();
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        getTheme().rebase(); // koyu/açık tema değişince sayfanın prefers-color-scheme'i de değişsin
        super.onConfigurationChanged(c);
    }

    /* ---------- paylaşım, kısayol, kutucuk ---------- */
    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        take(i);
        deliver();
    }

    private void take(Intent i) {
        if (i == null) return;
        if (ACTION_CLIP.equals(i.getAction())) { clipWanted = true; readClip(); return; }
        if (!i.hasExtra("text") && !i.hasExtra("view")) return;
        try {
            JSONObject o = new JSONObject();
            for (String k : new String[]{"text", "title", "view"}) if (i.getStringExtra(k) != null) o.put(k, i.getStringExtra(k));
            if (i.getBooleanExtra("paste", false)) o.put("paste", "1");
            put(o);
        } catch (Exception ignored) {}
    }

    private void readClip() {
        if (!clipWanted || !focused) return;
        clipWanted = false;
        try {
            String t = Bridge.clip(this).trim();
            put(t.isEmpty() ? new JSONObject().put("view", "add") : new JSONObject().put("text", t));
        } catch (Exception ignored) {}
        deliver();
    }

    private void put(JSONObject o) { synchronized (MainActivity.class) { launch = o.toString(); } }

    String takeLaunch() {
        synchronized (MainActivity.class) {
            String l = launch;
            launch = null;
            return l == null ? "" : l;
        }
    }

    private void deliver() { if (ready) js("lensNative.launch()"); }

    void pageReady() {
        ready = true;
        js("lensNative.insets(" + safe + ")");
        js("lensNative.keyboard(" + keyboard + ")");
        deliver();
    }

    @Override
    public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        focused = f;
        if (!f) return;
        readClip();
        if (ready) js("lensNative.focus()");
    }

    private void shortcuts() {
        ShortcutManager sm = getSystemService(ShortcutManager.class);
        if (sm == null) return;
        Intent base = new Intent(this, MainActivity.class).setAction(ACTION_OPEN);
        try {
            sm.setDynamicShortcuts(Arrays.asList(
                    new ShortcutInfo.Builder(this, "review").setShortLabel(getString(R.string.sc_review)).setRank(0)
                            .setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher))
                            .setIntent(new Intent(base).putExtra("view", "review")).build(),
                    new ShortcutInfo.Builder(this, "paste").setShortLabel(getString(R.string.sc_paste)).setRank(1)
                            .setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher))
                            .setIntent(new Intent(base).putExtra("view", "add").putExtra("paste", true)).build()));
        } catch (Exception ignored) {}
    }

    /* ---------- geri tuşu ---------- */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null || !ready) { moveTaskToBack(true); return; }
        web.evaluateJavascript("lensNative.back()", v -> { if (!"true".equals(v)) moveTaskToBack(true); });
    }

    /* ---------- dış bağlantılar ---------- */
    private void external(Uri u) {
        String s = u.getScheme();
        if (!"http".equals(s) && !"https".equals(s) && !"mailto".equals(s)) return;
        Intent i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE).putExtra(Browser.EXTRA_APPLICATION_ID, getPackageName());
        Bundle b = new Bundle();
        b.putBinder("android.support.customtabs.extra.SESSION", null); // Chrome: Lens'in üstünde açılan sekme
        i.putExtras(b);
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        }
    }

    /* ---------- sayfa / Reddit getirme ---------- */
    void fetchPage(String id, String url) {
        if (isDestroyed()) return;
        if (!url.startsWith("http://") && !url.startsWith("https://")) { done(id, null, "invalid address"); return; }
        PageFetcher[] me = new PageFetcher[1];
        me[0] = new PageFetcher(this, root, () -> js("lensNative.checking(" + q(id) + ")"), (json, err) -> {
            fetchers.remove(me[0]);
            done(id, json, err);
        });
        fetchers.add(me[0]);
        me[0].start(url);
    }

    void fetchReddit(String id, String url) {
        new Thread(() -> {
            try {
                done(id, RedditFetch.fetch(url), null);
            } catch (Exception e) {
                done(id, null, String.valueOf(e.getMessage()));
            }
        }).start();
    }

    /** native.js'teki bekleyen isteği sonuçlandırır. */
    void done(String id, String json, String err) {
        js("lensNative.done(" + q(id) + "," + (json == null ? "null" : q(json)) + "," + (err == null ? "null" : q(err)) + ")");
    }

    private static String q(String s) {
        return JSONObject.quote(s).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    void js(String code) {
        runOnUiThread(() -> { if (web != null && !isDestroyed()) web.evaluateJavascript("window.lensNative&&" + code, null); });
    }

    /* ---------- güncelleme ---------- */
    @SuppressWarnings("deprecation")
    private void installStatus(Intent i) {
        if (isDestroyed()) return;
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask == null) return;
            if (resumed) startActivity(ask); else installAsk = ask; // arka plandayken ekran açılamaz: dönünce sor
        } else if (st != PackageInstaller.STATUS_SUCCESS && st != PackageInstaller.STATUS_FAILURE_ABORTED) {
            Toast.makeText(this, getString(R.string.update_failed), Toast.LENGTH_LONG).show();
        }
    }

    private boolean resumed;
    private Intent installAsk;
    private final BroadcastReceiver installResult = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) { installStatus(i); }
    };

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (installAsk != null) { Intent a = installAsk; installAsk = null; startActivity(a); }
    }

    @Override
    protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        unregisterReceiver(installResult);
        for (PageFetcher f : new ArrayList<>(fetchers)) f.cancel();
        speaker.close();
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
