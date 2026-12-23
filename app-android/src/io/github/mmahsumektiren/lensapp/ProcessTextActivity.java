package io.github.mmahsumektiren.lensapp;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Metin seçme menüsündeki "Lens": seçilen metni Lens'te açar. */
public class ProcessTextActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        CharSequence t = getIntent().getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        String text = t == null ? "" : t.toString().trim();
        if (!text.isEmpty()) MainActivity.open(this, text, null);
        finish();
    }
}
