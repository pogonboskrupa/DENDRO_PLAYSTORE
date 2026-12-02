package com.bihsumar.app.gps;

import android.location.Location;
import androidx.annotation.Nullable;

/**
 * Hands fixes from LocationService to the plugin without exporting a broadcast.
 * Phase 2 adds a native on-disk journal so fixes survive while no listener is attached
 * (WebView killed, activity destroyed) and are replayed on the next start.
 */
public final class FixBus {
    public interface Listener {
        void onFix(Location location);
    }

    @Nullable private static volatile Listener listener;

    private FixBus() {}

    public static void setListener(@Nullable Listener l) {
        listener = l;
    }

    static void publish(Location location) {
        Listener l = listener;
        if (l != null) l.onFix(location);
    }
}
