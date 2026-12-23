package io.github.mmahsumektiren.lensapp;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** Lens ekranları (HTML/CSS/JS, yazı tipleri, Oxford listesi) uygulamanın içinden okunur; açılış internet istemez. */
final class Assets {
    static final String HOST = "appassets.androidplatform.net"; // Google'ın uygulama içi dosyalar için ayırdığı ad
    static final String HOME = "https://" + HOST + "/lens/index.html";
    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html");
        MIME.put("js", "text/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("png", "image/png");
        MIME.put("woff2", "font/woff2");
    }

    private Assets() {}

    static boolean isApp(Uri u) { return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost()); }

    static WebResourceResponse serve(Context c, Uri u) {
        String p = u.getPath() == null ? "" : u.getPath();
        if (p.startsWith("/lens/") && !p.contains("..")) {
            String f = p.substring(6);
            if (f.isEmpty()) f = "index.html";
            String mime = MIME.get(f.substring(f.lastIndexOf('.') + 1));
            try {
                InputStream is = c.getAssets().open("www/" + f);
                boolean text = mime != null && (mime.startsWith("text/") || mime.endsWith("json"));
                WebResourceResponse r = new WebResourceResponse(mime == null ? "application/octet-stream" : mime, text ? "utf-8" : null, is);
                r.setResponseHeaders(Collections.singletonMap("Cache-Control", "no-cache"));
                return r;
            } catch (Exception ignored) {}
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    static String text(Context c, String name) throws Exception {
        try (InputStream is = c.getAssets().open(name)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            return bo.toString("UTF-8");
        }
    }
}
