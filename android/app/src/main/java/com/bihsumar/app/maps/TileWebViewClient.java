package com.bihsumar.app.maps;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Serves https://localhost/_offline_tiles/<mapId>/<z>/<x>/<y> straight from SQLite.
 * Same origin as the app, so DEM tiles can be read back via canvas without CORS tainting,
 * and nothing passes through the JS bridge (no base64, no memory spikes).
 */
public class TileWebViewClient extends BridgeWebViewClient {
    private final Bridge bridge;

    public TileWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (path != null && "localhost".equals(url.getHost())) {
            if (path.startsWith(TileMath.PATH_PREFIX)) return serve(path);
            if (path.startsWith(TileUrl.PROXY_PREFIX)) return serveOnline(path);
        }
        return super.shouldInterceptRequest(view, request);
    }

    private WebResourceResponse serve(String path) {
        TileMath.TileRequest req = TileMath.parse(path);
        if (req == null) return empty(400, "Bad Request");
        MapDatabase db = MapRegistry.get(bridge.getContext(), req.mapId);
        if (db == null) return empty(404, "Not Found");
        byte[] data = db.tile(req.z, req.x, req.y);
        if (data == null) return empty(404, "Not Found");
        Map<String, String> headers = new HashMap<>();
        // Map ids are immutable (re-import = new id), so tiles never change.
        headers.put("Cache-Control", "public, max-age=31536000, immutable");
        return new WebResourceResponse(TileMath.sniffMime(data), null, 200, "OK", headers, new ByteArrayInputStream(data));
    }

    private WebResourceResponse serveOnline(String path) {
        TileUrl.Request req = TileUrl.parse(path);
        if (req == null) return empty(400, "Bad Request");
        byte[] data = OnlineTiles.get(bridge.getContext()).serve(req.mapId, req.z, req.x, req.y);
        if (data == null) return empty(404, "Not Found");
        Map<String, String> headers = new HashMap<>();
        // Short: freshness is decided by OnlineTileService, not by the WebView HTTP cache.
        headers.put("Cache-Control", "private, max-age=600");
        return new WebResourceResponse(TileMath.sniffMime(data), null, 200, "OK", headers, new ByteArrayInputStream(data));
    }

    private static WebResourceResponse empty(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }
}
