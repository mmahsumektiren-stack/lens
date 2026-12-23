package io.github.mmahsumektiren.lensapp;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Uygulama güncellemesi: GitHub'daki yayından. Adres sabittir; Android, imzası farklı bir dosyayı zaten kurmaz. */
final class Updater {
    static final String ACTION = "io.github.mmahsumektiren.lensapp.INSTALL";

    /** Kurulum yanıtının gerçekten bizim başlattığımız kurulumdan geldiğini gösterir. */
    static final String TOKEN = java.util.UUID.randomUUID().toString();

    private Updater() {}

    private static HttpURLConnection open(String file) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(Config.RELEASE + file).openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        if (c.getResponseCode() != 200) { c.disconnect(); throw new Exception("HTTP " + c.getResponseCode()); }
        return c;
    }

    /** {"code":12,"name":"1.12"} */
    static JSONObject latest() throws Exception {
        HttpURLConnection c = open("version.json");
        try (InputStream is = c.getInputStream()) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0 && bo.size() < 65536) bo.write(buf, 0, n);
            return new JSONObject(bo.toString("UTF-8"));
        } finally {
            c.disconnect();
        }
    }

    static void install(Context ctx) throws Exception {
        HttpURLConnection c = open(Config.APK);
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        sp.setAppPackageName(ctx.getPackageName());
        int id = pi.createSession(sp);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            long size = c.getContentLengthLong(), got = 0;
            try (InputStream is = c.getInputStream(); OutputStream os = s.openWrite("lens.apk", 0, size)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = is.read(buf)) > 0) { os.write(buf, 0, n); got += n; }
                s.fsync(os);
            }
            if (size > 0 && got != size) throw new Exception("indirme yarım kaldı");
            Intent i = new Intent(ctx, MainActivity.class).setAction(ACTION).putExtra("token", TOKEN);
            s.commit(PendingIntent.getActivity(ctx, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE).getIntentSender());
        } catch (Exception e) {
            try { pi.abandonSession(id); } catch (Exception ignored) {}
            throw e;
        } finally {
            c.disconnect();
        }
    }
}
