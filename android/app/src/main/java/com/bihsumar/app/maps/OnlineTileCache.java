package com.bihsumar.app.maps;

import androidx.annotation.Nullable;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.LongSupplier;

/**
 * Disk cache for online tiles: root/<mapId>/<z>/<x>/<y>. File mtime = time of download, so
 * freshness needs no index and survives process death. Oldest-downloaded files are evicted first
 * when the size limit is exceeded.
 */
public final class OnlineTileCache {
    public static final class Entry {
        public final byte[] data;
        public final long fetchedAt;

        Entry(byte[] data, long fetchedAt) {
            this.data = data;
            this.fetchedAt = fetchedAt;
        }
    }

    private static final double TRIM_TARGET = 0.9;

    private final File root;
    private final LongSupplier clock;
    private volatile long maxBytes;
    private long approxSize = -1; // guarded by this; -1 = not scanned yet

    public OnlineTileCache(File root, long maxBytes, LongSupplier clock) {
        this.root = root;
        this.maxBytes = maxBytes;
        this.clock = clock;
    }

    public void setMaxBytes(long bytes) {
        this.maxBytes = Math.max(0, bytes);
    }

    public long maxBytes() {
        return maxBytes;
    }

    private File fileFor(String mapId, int z, int x, int y) {
        if (!TileUrl.isSafeId(mapId)) throw new IllegalArgumentException("Invalid map id");
        return new File(new File(new File(new File(root, mapId), String.valueOf(z)), String.valueOf(x)), String.valueOf(y));
    }

    @Nullable
    public Entry get(String mapId, int z, int x, int y) {
        File f = fileFor(mapId, z, x, y);
        if (!f.isFile()) return null;
        long fetchedAt = f.lastModified();
        try (InputStream in = new FileInputStream(f)) {
            return new Entry(readAll(in), fetchedAt);
        } catch (IOException e) {
            return null;
        }
    }

    public void put(String mapId, int z, int x, int y, byte[] data) throws IOException {
        File f = fileFor(mapId, z, x, y);
        File dir = f.getParentFile();
        if (dir == null || (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory())) throw new IOException("Cannot create " + dir);
        // Write-then-rename: a crash never leaves a truncated tile that would later be served.
        File tmp = new File(dir, f.getName() + ".tmp");
        try (OutputStream out = new FileOutputStream(tmp)) {
            out.write(data);
        }
        if (f.exists() && !f.delete()) {
            tmp.delete();
            throw new IOException("Cannot replace " + f);
        }
        if (!tmp.renameTo(f)) {
            tmp.delete();
            throw new IOException("Cannot rename " + tmp);
        }
        f.setLastModified(clock.getAsLong());
        boolean over;
        synchronized (this) {
            // First write after start: scan once (includes the file just written), then count incrementally.
            if (approxSize < 0) approxSize = scan().total;
            else approxSize += data.length;
            over = approxSize > maxBytes;
        }
        if (over) trim();
    }

    public synchronized long sizeBytes() {
        if (approxSize < 0) approxSize = scan().total;
        return approxSize;
    }

    /** Deletes oldest tiles until usage is under 90 % of the limit. */
    public synchronized void trim() {
        Scan s = scan();
        long total = s.total;
        long target = (long) (maxBytes * TRIM_TARGET);
        if (total > maxBytes) {
            Collections.sort(s.files, (a, b) -> Long.compare(a.mtime, b.mtime));
            for (FileInfo fi : s.files) {
                if (total <= target) break;
                if (fi.file.delete()) total -= fi.length;
            }
        }
        approxSize = total;
    }

    public synchronized void clear() {
        deleteRecursive(root);
        approxSize = 0;
    }

    private static final class FileInfo {
        final File file;
        final long mtime;
        final long length;

        FileInfo(File file) {
            this.file = file;
            this.mtime = file.lastModified();
            this.length = file.length();
        }
    }

    private static final class Scan {
        final List<FileInfo> files = new ArrayList<>();
        long total = 0;
    }

    private Scan scan() {
        Scan s = new Scan();
        walk(root, s);
        return s;
    }

    private static void walk(File dir, Scan s) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File c : children) {
            if (c.isDirectory()) {
                walk(c, s);
            } else {
                FileInfo fi = new FileInfo(c);
                s.files.add(fi);
                s.total += fi.length;
            }
        }
    }

    private static void deleteRecursive(File f) {
        File[] children = f.listFiles();
        if (children != null) for (File c : children) deleteRecursive(c);
        f.delete();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(16 * 1024);
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }
}
