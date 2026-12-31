package io.github.mmahsumektiren.lensapp;

import android.app.StatusBarManager;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Context;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.OutputStream;

/** Lens ekranlarının (native.js) telefonla konuştuğu yer: window.LensNative. Yöntemler arka planda çağrılır. */
final class Bridge {
    private final MainActivity a;
    private Uri saveUri;
    private OutputStream saveOut;

    Bridge(MainActivity a) { this.a = a; }

    @JavascriptInterface public int versionCode() { return Config.CODE; }
    @JavascriptInterface public String versionName() { return Config.NAME; }

    /* ----- açılış / paylaşım ----- */
    @JavascriptInterface public String takeLaunch() { return a.takeLaunch(); }
    @JavascriptInterface public void ready() { a.runOnUiThread(a::pageReady); }
    @JavascriptInterface public void closeApp() { a.runOnUiThread(() -> a.moveTaskToBack(true)); }
    @JavascriptInterface public void setBars(String color, boolean top, boolean bottom) { a.runOnUiThread(() -> a.setBars(color, top, bottom)); }
    /** "üst,alt": saat ve gezinme çubuğunun yüksekliği, sayfa pikseliyle. */
    @JavascriptInterface public String insets() { return a.safeAreas(); }
    @JavascriptInterface public void haptic(String kind) { a.runOnUiThread(() -> a.haptic(kind)); }

    /* ----- sayfa ve Reddit getirme: sonuç lensNative.done(id, …) ile döner ----- */
    @JavascriptInterface public void fetchPage(String id, String url) { a.runOnUiThread(() -> a.fetchPage(id, url)); }
    @JavascriptInterface public void fetchReddit(String id, String url) { a.fetchReddit(id, url); }

    /* ----- ses ----- */
    @JavascriptInterface public void speak(String id, String text, String lang, float rate) {
        a.runOnUiThread(() -> a.speaker.speak(id, text, lang, rate));
    }
    @JavascriptInterface public void stopSpeak() { a.runOnUiThread(() -> a.speaker.stop()); }

    /* ----- pano ----- */
    @JavascriptInterface public boolean hasFocus() { return a.focused; }

    @JavascriptInterface public String clipText() { return clip(a); }

    static String clip(Context c) {
        try {
            ClipData d = ((ClipboardManager) c.getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip();
            CharSequence t = d == null || d.getItemCount() == 0 ? null : d.getItemAt(0).coerceToText(c);
            return t == null ? "" : t.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Panonun değişme zamanı. İçerik okunmaz, bu yüzden Android "panodan yapıştırdı" uyarısı göstermez. "" = metin yok. */
    @JavascriptInterface public String clipStamp() {
        try {
            ClipDescription d = ((ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClipDescription();
            return d == null || !d.hasMimeType("text/*") ? "" : String.valueOf(d.getTimestamp());
        } catch (Exception e) {
            return "";
        }
    }

    /* ----- dosya kaydetme (İndirilenler), parça parça ----- */
    @JavascriptInterface public synchronized boolean saveBegin(String name, String mime) {
        saveAbort();
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name.replaceAll("[/\\\\]", "_"));
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            v.put(MediaStore.Downloads.IS_PENDING, 1);
            saveUri = a.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            saveOut = a.getContentResolver().openOutputStream(saveUri);
            return saveOut != null;
        } catch (Exception e) {
            saveAbort();
            return false;
        }
    }

    @JavascriptInterface public synchronized boolean saveChunk(String b64) {
        try {
            saveOut.write(Base64.decode(b64, Base64.DEFAULT));
            return true;
        } catch (Exception e) {
            saveAbort();
            return false;
        }
    }

    @JavascriptInterface public synchronized boolean saveEnd() {
        try {
            saveOut.close();
            saveOut = null;
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.IS_PENDING, 0);
            boolean ok = a.getContentResolver().update(saveUri, v, null, null) > 0;
            saveUri = null;
            return ok;
        } catch (Exception e) {
            saveAbort();
            return false;
        }
    }

    private void saveAbort() {
        try { if (saveOut != null) saveOut.close(); } catch (Exception ignored) {}
        try { if (saveUri != null) a.getContentResolver().delete(saveUri, null, null); } catch (Exception ignored) {}
        saveOut = null;
        saveUri = null;
    }

    /* ----- hızlı ayar kutucuğu ve güncelleme ----- */
    @JavascriptInterface public boolean addTile() {
        if (Build.VERSION.SDK_INT < 33) return false;
        a.runOnUiThread(() -> a.getSystemService(StatusBarManager.class).requestAddTileService(
                new ComponentName(a, LensTileService.class), a.getString(R.string.menu_label),
                Icon.createWithResource(a, R.drawable.ic_tile), a.getMainExecutor(),
                r -> a.js("lensNative.tile(" + (r == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED
                        || r == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED) + ")")));
        return true;
    }

    @JavascriptInterface public void checkUpdate(String id) {
        new Thread(() -> {
            try {
                a.done(id, Updater.latest().put("current", Config.CODE).toString(), null);
            } catch (Exception e) {
                a.done(id, null, String.valueOf(e.getMessage()));
            }
        }).start();
    }

    @JavascriptInterface public void installUpdate(String id) {
        new Thread(() -> {
            try {
                Updater.install(a);
                a.done(id, "{}", null);
            } catch (Exception e) {
                a.done(id, null, String.valueOf(e.getMessage()));
            }
        }).start();
    }
}
