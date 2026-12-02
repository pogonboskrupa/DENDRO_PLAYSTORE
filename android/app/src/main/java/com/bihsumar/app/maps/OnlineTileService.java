package com.bihsumar.app.maps;

import androidx.annotation.Nullable;
import java.io.IOException;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.function.LongSupplier;

/**
 * Serves online tiles cache-first. Fresh cached tile → no network. Stale or missing → fetch;
 * if the network fails, a stale tile is better than a blank one, which is what makes the cache
 * useful offline. After repeated network failures further fetches are skipped for a short time,
 * so a phone without signal doesn't stall on timeouts for every tile.
 */
public final class OnlineTileService {
    public static final class FetchResult {
        public final int status;
        @Nullable public final byte[] data;

        public FetchResult(int status, @Nullable byte[] data) {
            this.status = status;
            this.data = data;
        }
    }

    public interface Fetcher {
        /** Returns the HTTP result; throws IOException only when the network itself failed. */
        FetchResult fetch(String url) throws IOException;
    }

    public static final class Source {
        public final String template;
        public final String subdomains;

        public Source(String template, String subdomains) {
            this.template = template;
            this.subdomains = subdomains;
        }
    }

    /** Providers ask clients to keep tiles at least a week. */
    public static final long TTL_MS = 7L * 24 * 60 * 60 * 1000;
    static final int FAILURES_BEFORE_OFFLINE = 3;
    static final long OFFLINE_BACKOFF_MS = 15_000;
    /** Tile providers ask for few parallel downloads. */
    private static final int MAX_PARALLEL_FETCHES = 4;

    private final OnlineTileCache cache;
    private final Fetcher fetcher;
    private final LongSupplier clock;
    private final Semaphore gate = new Semaphore(MAX_PARALLEL_FETCHES);
    private volatile Map<String, Source> sources = new HashMap<>();
    private int consecutiveFailures = 0; // guarded by this
    private long offlineUntil = 0; // guarded by this

    public OnlineTileService(OnlineTileCache cache, Fetcher fetcher, LongSupplier clock) {
        this.cache = cache;
        this.fetcher = fetcher;
        this.clock = clock;
    }

    public OnlineTileCache cache() {
        return cache;
    }

    /** Replaces the whole registry; only sources already validated by the caller. */
    public void register(Map<String, Source> next) {
        sources = new HashMap<>(next);
    }

    public int registered() {
        return sources.size();
    }

    @Nullable
    public byte[] serve(String mapId, int z, int x, int y) {
        Source source = sources.get(mapId);
        if (source == null) return null;
        OnlineTileCache.Entry cached = cache.get(mapId, z, x, y);
        long now = clock.getAsLong();
        if (cached != null && now - cached.fetchedAt < TTL_MS) return cached.data;
        byte[] fallback = cached != null ? cached.data : null;
        if (isOffline(now)) return fallback;

        FetchResult r;
        try {
            gate.acquire();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return fallback;
        }
        try {
            r = fetcher.fetch(TileUrl.expand(source.template, source.subdomains, z, x, y));
        } catch (IOException e) {
            recordFailure();
            return fallback;
        } finally {
            gate.release();
        }
        recordSuccess();

        if (r.status == 200 && r.data != null && r.data.length > 0) {
            try {
                cache.put(mapId, z, x, y, r.data);
            } catch (IOException ignored) {
                // Disk full or unwritable: still show the tile we have.
            }
            return r.data;
        }
        // 404/410: outside the source's coverage; a stale copy would be wrong to keep showing.
        if (r.status == 404 || r.status == 410) return null;
        return fallback;
    }

    private synchronized boolean isOffline(long now) {
        return now < offlineUntil;
    }

    private synchronized void recordFailure() {
        if (++consecutiveFailures >= FAILURES_BEFORE_OFFLINE) {
            offlineUntil = clock.getAsLong() + OFFLINE_BACKOFF_MS;
            consecutiveFailures = 0;
        }
    }

    private synchronized void recordSuccess() {
        consecutiveFailures = 0;
        offlineUntil = 0;
    }
}
