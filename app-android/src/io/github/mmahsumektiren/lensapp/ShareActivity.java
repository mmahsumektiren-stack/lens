package io.github.mmahsumektiren.lensapp;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Paylaş menüsündeki "Lens": metni/bağlantıyı Lens'e verir. Neyin nasıl açılacağına app.js (handleLaunchParams) karar verir. */
public class ShareActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent in = getIntent();
        CharSequence text = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String title = in.getStringExtra(Intent.EXTRA_SUBJECT);
        MainActivity.open(this, text == null ? "" : text.toString().trim(), title);
        finish();
    }
}
