package com.bihsumar.app.gps;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.Nullable;

/**
 * Survives process death so a sticky-restarted service can resume the same track
 * and the next app launch knows which journal to drain.
 */
final class RecordingState {
    private static final String PREFS = "bg_location_state";

    final boolean active;
    @Nullable final String trackId;
    final long intervalMs;
    final float distanceM;
    final String title;
    final String text;

    RecordingState(boolean active, @Nullable String trackId, long intervalMs, float distanceM, String title, String text) {
        this.active = active;
        this.trackId = trackId;
        this.intervalMs = intervalMs;
        this.distanceM = distanceM;
        this.title = title;
        this.text = text;
    }

    static RecordingState load(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String id = p.getString("trackId", null);
        return new RecordingState(
            p.getBoolean("active", false) && FixJournal.isSafeId(id),
            FixJournal.isSafeId(id) ? id : null,
            p.getLong("intervalMs", 1000L),
            p.getFloat("distanceM", 0f),
            p.getString("title", ""),
            p.getString("text", ""));
    }

    void save(Context ctx) {
        // commit(), not apply(): the process may die right after start/stop.
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean("active", active)
            .putString("trackId", trackId)
            .putLong("intervalMs", intervalMs)
            .putFloat("distanceM", distanceM)
            .putString("title", title)
            .putString("text", text)
            .commit();
    }

    RecordingState withActive(boolean value) {
        return new RecordingState(value, trackId, intervalMs, distanceM, title, text);
    }

    static RecordingState cleared() {
        return new RecordingState(false, null, 1000L, 0f, "", "");
    }
}
