package com.bihsumar.app.maps;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Before;
import org.junit.Test;

public class OnlineTileServiceTest {
    private static final byte[] A = {1, 1, 1};
    private static final byte[] B = {2, 2, 2};
    private final AtomicLong now = new AtomicLong(100_000_000_000L);
    private final List<String> urls = new ArrayList<>();
    private OnlineTileService.FetchResult next = new OnlineTileService.FetchResult(200, A);
    private boolean networkDown = false;
    private OnlineTileService service;

    @Before
    public void setUp() throws Exception {
        File dir = Files.createTempDirectory("svc").toFile();
        OnlineTileCache cache = new OnlineTileCache(dir, 10_000_000, now::get);
        service = new OnlineTileService(cache, url -> {
            urls.add(url);
            if (networkDown) throw new IOException("offline");
            return next;
        }, now::get);
        Map<String, OnlineTileService.Source> m = new HashMap<>();
        m.put("topo", new OnlineTileService.Source("https://{s}.example.org/{z}/{x}/{y}.png", "abc"));
        service.register(m);
    }

    @Test
    public void unknownSourceIsNotServed() {
        assertNull(service.serve("nope", 1, 0, 0));
        assertEquals(0, urls.size());
    }

    @Test
    public void downloadsOnceThenServesFromCache() {
        assertArrayEquals(A, service.serve("topo", 5, 10, 21));
        assertArrayEquals(A, service.serve("topo", 5, 10, 21));
        assertEquals(1, urls.size());
        assertEquals("https://b.example.org/5/10/21.png", urls.get(0));
    }

    @Test
    public void staleTileIsRefreshedWhenOnline() {
        service.serve("topo", 5, 10, 21);
        now.addAndGet(OnlineTileService.TTL_MS + 10_000);
        next = new OnlineTileService.FetchResult(200, B);
        assertArrayEquals(B, service.serve("topo", 5, 10, 21));
        assertEquals(2, urls.size());
    }

    @Test
    public void staleTileIsStillServedWhenOffline() {
        service.serve("topo", 5, 10, 21);
        now.addAndGet(OnlineTileService.TTL_MS + 10_000);
        networkDown = true;
        assertArrayEquals(A, service.serve("topo", 5, 10, 21));
    }

    @Test
    public void missingTileOfflineIsNullAndNotCached() {
        networkDown = true;
        assertNull(service.serve("topo", 5, 1, 1));
        networkDown = false;
        assertArrayEquals(A, service.serve("topo", 5, 1, 1));
    }

    @Test
    public void notFoundIsNotCachedAndNotServedStale() {
        service.serve("topo", 5, 10, 21);
        now.addAndGet(OnlineTileService.TTL_MS + 10_000);
        next = new OnlineTileService.FetchResult(404, null);
        assertNull(service.serve("topo", 5, 10, 21));
    }

    @Test
    public void serverErrorFallsBackToStale() {
        service.serve("topo", 5, 10, 21);
        now.addAndGet(OnlineTileService.TTL_MS + 10_000);
        next = new OnlineTileService.FetchResult(503, null);
        assertArrayEquals(A, service.serve("topo", 5, 10, 21));
    }

    @Test
    public void repeatedNetworkFailuresPauseFetchingThenRecover() {
        networkDown = true;
        for (int i = 0; i < OnlineTileService.FAILURES_BEFORE_OFFLINE; i++) service.serve("topo", 6, i, 0);
        int attempts = urls.size();
        // inside the back-off window: no further network attempts
        service.serve("topo", 6, 50, 0);
        service.serve("topo", 6, 51, 0);
        assertEquals(attempts, urls.size());
        // after the back-off the network is tried again
        networkDown = false;
        now.addAndGet(OnlineTileService.OFFLINE_BACKOFF_MS + 1);
        assertArrayEquals(A, service.serve("topo", 6, 60, 0));
        assertEquals(attempts + 1, urls.size());
    }
}
