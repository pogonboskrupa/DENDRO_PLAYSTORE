package com.bihsumar.app.maps;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Before;
import org.junit.Test;

public class OnlineTileCacheTest {
    private File root;
    private final AtomicLong now = new AtomicLong(1_000_000);

    @Before
    public void setUp() throws Exception {
        root = Files.createTempDirectory("tiles").toFile();
    }

    private OnlineTileCache cache(long max) {
        return new OnlineTileCache(root, max, now::get);
    }

    @Test
    public void putThenGetReturnsDataAndDownloadTime() throws Exception {
        OnlineTileCache c = cache(1_000_000);
        c.put("m1", 5, 10, 21, new byte[] {1, 2, 3});
        OnlineTileCache.Entry e = c.get("m1", 5, 10, 21);
        assertNotNull(e);
        assertArrayEquals(new byte[] {1, 2, 3}, e.data);
        assertEquals(1_000_000 / 1000 * 1000, e.fetchedAt / 1000 * 1000);
        assertNull(c.get("m1", 5, 10, 22));
        assertNull(c.get("m2", 5, 10, 21));
    }

    @Test
    public void overwriteKeepsOneFileAndNoTempLeftovers() throws Exception {
        OnlineTileCache c = cache(1_000_000);
        c.put("m1", 1, 0, 0, new byte[] {1});
        c.put("m1", 1, 0, 0, new byte[] {2, 2});
        assertArrayEquals(new byte[] {2, 2}, c.get("m1", 1, 0, 0).data);
        File[] files = new File(root, "m1/1/0").listFiles();
        assertNotNull(files);
        assertEquals(1, files.length);
    }

    @Test
    public void evictsOldestDownloadsFirstWhenOverLimit() throws Exception {
        OnlineTileCache c = cache(1000);
        byte[] kb = new byte[400];
        now.set(10_000_000);
        c.put("m", 1, 0, 0, kb);
        now.set(20_000_000);
        c.put("m", 1, 0, 1, kb);
        now.set(30_000_000);
        c.put("m", 1, 1, 0, kb); // 1200 B > 1000 → trim to ≤ 900: drops the oldest
        assertNull(c.get("m", 1, 0, 0));
        assertNotNull(c.get("m", 1, 0, 1));
        assertNotNull(c.get("m", 1, 1, 0));
        assertTrue(c.sizeBytes() <= 900);
    }

    @Test
    public void loweringTheLimitTrimsOnDemand() throws Exception {
        OnlineTileCache c = cache(10_000);
        for (int i = 0; i < 5; i++) {
            now.set(10_000_000L + i * 10_000_000L);
            c.put("m", 3, i, 0, new byte[500]);
        }
        assertEquals(2500, c.sizeBytes());
        c.setMaxBytes(1000);
        c.trim();
        assertTrue(c.sizeBytes() <= 900);
        assertNull(c.get("m", 3, 0, 0)); // oldest gone
        assertNotNull(c.get("m", 3, 4, 0)); // newest kept
    }

    @Test
    public void sizeIsScannedFromDiskAfterRestart() throws Exception {
        cache(1_000_000).put("m", 2, 1, 1, new byte[700]);
        assertEquals(700, cache(1_000_000).sizeBytes());
    }

    @Test
    public void clearRemovesEverything() throws Exception {
        OnlineTileCache c = cache(1_000_000);
        c.put("m", 2, 1, 1, new byte[10]);
        c.clear();
        assertEquals(0, c.sizeBytes());
        assertNull(c.get("m", 2, 1, 1));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsPathTraversalMapId() throws Exception {
        cache(1000).put("../evil", 1, 0, 0, new byte[1]);
    }
}
