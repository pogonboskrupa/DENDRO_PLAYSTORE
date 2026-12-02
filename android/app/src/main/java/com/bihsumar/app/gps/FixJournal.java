package com.bihsumar.app.gps;

import androidx.annotation.Nullable;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Append-only per-track log of fixes. The service writes here first, so a fix is durable
 * before JS (which may be dead) ever sees it. Pure java.io: unit-testable on the JVM.
 *
 * Durability: flush() per fix survives process death (data is in the kernel page cache);
 * fsync every SYNC_EVERY fixes bounds loss on sudden power-off without fsync-per-second battery cost.
 */
public final class FixJournal implements AutoCloseable {
    private static final int SYNC_EVERY = 15;
    // Track ids come from JS; restrict them so a crafted id can never escape the journal dir.
    private static final Pattern SAFE_ID = Pattern.compile("[A-Za-z0-9-]{1,64}");

    private final File file;
    @Nullable private FileOutputStream out;
    @Nullable private Writer writer;
    private long lastSeq;
    private int unsynced = 0;

    private FixJournal(File file) {
        this.file = file;
        this.lastSeq = scanLastSeq(file);
    }

    public static boolean isSafeId(@Nullable String id) {
        return id != null && SAFE_ID.matcher(id).matches();
    }

    public static File fileFor(File dir, String trackId) {
        if (!isSafeId(trackId)) throw new IllegalArgumentException("Invalid track id");
        return new File(dir, trackId + ".log");
    }

    public static FixJournal open(File dir, String trackId) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create " + dir);
        return new FixJournal(fileFor(dir, trackId));
    }

    public long lastSeq() {
        return lastSeq;
    }

    public synchronized JournalFix append(long t, double lat, double lon, @Nullable Double acc, @Nullable Double ele)
        throws IOException {
        if (writer == null) {
            out = new FileOutputStream(file, true);
            writer = new OutputStreamWriter(out, StandardCharsets.UTF_8);
        }
        JournalFix fix = new JournalFix(lastSeq + 1, t, lat, lon, acc, ele);
        writer.write(fix.toLine());
        writer.write('\n');
        writer.flush();
        lastSeq = fix.seq;
        if (++unsynced >= SYNC_EVERY) sync();
        return fix;
    }

    public synchronized void sync() {
        if (out == null) return;
        try {
            out.getFD().sync();
            unsynced = 0;
        } catch (IOException ignored) {
            // Best effort: flush() already handed data to the kernel.
        }
    }

    @Override
    public synchronized void close() {
        sync();
        try {
            if (writer != null) writer.close();
        } catch (IOException ignored) {
        }
        writer = null;
        out = null;
    }

    /** Fixes with seq > afterSeq, oldest first, at most limit. Skips malformed lines. */
    public static List<JournalFix> read(File dir, String trackId, long afterSeq, int limit) throws IOException {
        File f = fileFor(dir, trackId);
        List<JournalFix> result = new ArrayList<>();
        if (!f.exists()) return result;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null && result.size() < limit) {
                JournalFix fix = JournalFix.parse(line);
                if (fix != null && fix.seq > afterSeq) result.add(fix);
            }
        }
        return result;
    }

    public static boolean delete(File dir, String trackId) {
        File f = fileFor(dir, trackId);
        return !f.exists() || f.delete();
    }

    private static long scanLastSeq(File f) {
        if (!f.exists()) return 0;
        long max = 0;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                JournalFix fix = JournalFix.parse(line);
                if (fix != null && fix.seq > max) max = fix.seq;
            }
        } catch (IOException ignored) {
        }
        return max;
    }
}
