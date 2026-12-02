package com.bihsumar.app.gps;

import androidx.annotation.Nullable;

/**
 * Live hand-off from LocationService to the plugin, in-process only (no exported broadcast).
 * Loss here is harmless: every fix is already in FixJournal, and JS fills gaps by seq.
 */
public final class FixBus {
    public interface Listener {
        void onFix(String trackId, JournalFix fix);
    }

    @Nullable private static volatile Listener listener;

    private FixBus() {}

    public static void setListener(@Nullable Listener l) {
        listener = l;
    }

    static void publish(String trackId, JournalFix fix) {
        Listener l = listener;
        if (l != null) l.onFix(trackId, fix);
    }
}
