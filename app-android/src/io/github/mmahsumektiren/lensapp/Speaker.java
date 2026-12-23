package io.github.mmahsumektiren.lensapp;

import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Sesli okuma: telefonun kendi konuşma motoru. Yalnız ana iş parçacığından kullanılır. */
final class Speaker {
    interface Events { void on(String id, String event); }

    private final Context ctx;
    private final Events events;
    private final Handler h = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private int state; // 0 yok, 1 açılıyor, 2 hazır
    private Runnable waiting;
    private String waitingId;

    Speaker(Context ctx, Events events) {
        this.ctx = ctx;
        this.events = events;
    }

    void speak(String id, String text, String lang, float rate) {
        waiting = null;
        if (state == 2) { say(id, text, lang, rate); return; }
        waitingId = id;
        waiting = () -> say(id, text, lang, rate);
        if (state == 1) return;
        state = 1;
        tts = new TextToSpeech(ctx, st -> h.post(() -> ready(st == TextToSpeech.SUCCESS)));
        h.postDelayed(() -> { if (state == 1) ready(false); }, 12000);
    }

    private void ready(boolean ok) {
        if (state != 1) return;
        Runnable w = waiting;
        waiting = null;
        if (ok) {
            state = 2;
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String u) {}
                @Override public void onDone(String u) { if (u.endsWith("#son")) emit(u, "end"); }
                @Override public void onError(String u) { emit(u, "error"); }
                @Override public void onError(String u, int code) { emit(u, "error"); }
            });
            if (w != null) w.run();
        } else {
            close();
            if (w != null) events.on(waitingId, "error");
        }
    }

    private void emit(String u, String ev) {
        String id = u.substring(0, u.indexOf('#'));
        h.post(() -> events.on(id, ev));
    }

    private void say(String id, String text, String lang, float rate) {
        int av = tts.setLanguage(Locale.forLanguageTag(lang == null || lang.isEmpty() ? "en-US" : lang));
        if (av == TextToSpeech.LANG_MISSING_DATA || av == TextToSpeech.LANG_NOT_SUPPORTED) { events.on(id, "error"); return; }
        tts.setSpeechRate(rate);
        List<String> parts = split(text, Math.min(3000, TextToSpeech.getMaxSpeechInputLength() - 1));
        for (int i = 0; i < parts.size(); i++) {
            String u = id + "#" + (i == parts.size() - 1 ? "son" : i);
            int r = tts.speak(parts.get(i), i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, new Bundle(), u);
            if (r != TextToSpeech.SUCCESS) { close(); events.on(id, "error"); return; } // motor düşmüş: sonraki istekte yeniden açılır
        }
    }

    private static List<String> split(String s, int max) {
        List<String> out = new ArrayList<>();
        while (s.length() > max) {
            int c = Math.max(s.lastIndexOf(". ", max - 1) + 1, s.lastIndexOf("? ", max - 1) + 1);
            if (c < max / 2) c = s.lastIndexOf(' ', max - 1);
            if (c <= 0) c = max;
            out.add(s.substring(0, c));
            s = s.substring(c);
        }
        out.add(s);
        return out;
    }

    void stop() {
        waiting = null;
        if (state == 2) tts.stop();
    }

    void close() {
        waiting = null;
        state = 0;
        if (tts != null) tts.shutdown();
        tts = null;
    }
}
