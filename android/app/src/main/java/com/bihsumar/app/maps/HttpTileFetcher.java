package com.bihsumar.app.maps;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/** Plain HttpURLConnection fetcher: https only, image responses only, small size cap. */
public final class HttpTileFetcher implements OnlineTileService.Fetcher {
    private static final int MAX_TILE_BYTES = 2 * 1024 * 1024;
    private final String userAgent;

    public HttpTileFetcher(String userAgent) {
        this.userAgent = userAgent;
    }

    @Override
    public OnlineTileService.FetchResult fetch(String url) throws IOException {
        if (!url.regionMatches(true, 0, "https://", 0, 8)) throw new IOException("https required");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(6000);
            c.setReadTimeout(8000);
            // Tile servers ask for an identifying User-Agent, not a generic WebView string.
            c.setRequestProperty("User-Agent", userAgent);
            c.setRequestProperty("Accept", "image/*");
            int code = c.getResponseCode();
            if (code != 200) return new OnlineTileService.FetchResult(code, null);
            String type = c.getContentType();
            if (type == null || !type.toLowerCase(Locale.ROOT).startsWith("image/")) {
                return new OnlineTileService.FetchResult(415, null);
            }
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream(16 * 1024);
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (out.size() + n > MAX_TILE_BYTES) throw new IOException("Tile too large");
                    out.write(buf, 0, n);
                }
                return new OnlineTileService.FetchResult(200, out.toByteArray());
            }
        } finally {
            c.disconnect();
        }
    }
}
