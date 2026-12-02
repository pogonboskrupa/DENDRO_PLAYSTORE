package com.bihsumar.app.gps;

import androidx.annotation.Nullable;

/** One persisted GPS fix. Immutable; seq is monotonic per track journal. */
public final class JournalFix {
    public final long seq;
    public final long t;
    public final double lat;
    public final double lon;
    @Nullable public final Double acc;
    @Nullable public final Double ele;

    public JournalFix(long seq, long t, double lat, double lon, @Nullable Double acc, @Nullable Double ele) {
        this.seq = seq;
        this.t = t;
        this.lat = lat;
        this.lon = lon;
        this.acc = acc;
        this.ele = ele;
    }

    String toLine() {
        return seq + "," + t + "," + lat + "," + lon + "," + (acc != null ? acc : "") + "," + (ele != null ? ele : "");
    }

    /** Returns null for malformed lines (e.g. a half-written last line after a crash). */
    @Nullable
    static JournalFix parse(String line) {
        String[] f = line.split(",", -1);
        if (f.length != 6) return null;
        try {
            return new JournalFix(
                Long.parseLong(f[0]), Long.parseLong(f[1]),
                Double.parseDouble(f[2]), Double.parseDouble(f[3]),
                f[4].isEmpty() ? null : Double.valueOf(f[4]),
                f[5].isEmpty() ? null : Double.valueOf(f[5]));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
