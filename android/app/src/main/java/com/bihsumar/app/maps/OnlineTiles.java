package com.bihsumar.app.maps;

import android.content.Context;
import java.io.File;

/** Process-wide service holder shared by the WebViewClient and the plugin. */
public final class OnlineTiles {
    private static final long DEFAULT_LIMIT_BYTES = 500L * 1024 * 1024;
    private static OnlineTileService instance;

    private OnlineTiles() {}

    public static synchronized OnlineTileService get(Context ctx) {
        if (instance == null) {
            Context app = ctx.getApplicationContext();
            // Not in cacheDir: the OS may wipe that at any time, which defeats offline use.
            File dir = new File(app.getFilesDir(), "online-tiles");
            instance = new OnlineTileService(
                new OnlineTileCache(dir, DEFAULT_LIMIT_BYTES, System::currentTimeMillis),
                new HttpTileFetcher("BiHSumar/" + versionName(app) + " (offline field app)"),
                System::currentTimeMillis);
        }
        return instance;
    }

    private static String versionName(Context app) {
        try {
            String v = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
            return v != null ? v : "0";
        } catch (Exception e) {
            return "0";
        }
    }
}
