package com.bihsumar.app.maps;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** JS contract: src/map/onlineCache.ts. Tiles themselves flow through TileWebViewClient. */
@CapacitorPlugin(name = "OnlineTiles")
public class OnlineTilesPlugin extends Plugin {
    private static final long MB = 1024L * 1024;

    /** Replaces the set of cacheable sources and applies the size limit. Invalid entries are rejected. */
    @PluginMethod
    public void registerSources(PluginCall call) {
        JSArray arr = call.getArray("sources");
        if (arr == null) {
            call.reject("sources required", "INVALID_ARGUMENT");
            return;
        }
        Map<String, OnlineTileService.Source> next = new HashMap<>();
        try {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                String id = o.optString("id", null);
                String template = o.optString("urlTemplate", null);
                String subs = o.optString("subdomains", "abc");
                if (!TileUrl.isSafeId(id) || !TileUrl.isAllowedTemplate(template)) {
                    call.reject("Invalid source", "INVALID_ARGUMENT");
                    return;
                }
                next.put(id, new OnlineTileService.Source(template, TileUrl.isSafeSubdomains(subs) ? subs : "abc"));
            }
        } catch (JSONException e) {
            call.reject("Invalid sources", "INVALID_ARGUMENT", e);
            return;
        }
        OnlineTileService service = OnlineTiles.get(getContext());
        service.register(next);
        long limitMb = Math.max(50, Math.min(8192, call.getLong("limitMb", 500L)));
        service.cache().setMaxBytes(limitMb * MB);
        // Applying a lowered limit right away avoids a cache that stays over its limit until the next write.
        if (service.cache().sizeBytes() > service.cache().maxBytes()) service.cache().trim();
        call.resolve();
    }

    @PluginMethod
    public void stats(PluginCall call) {
        OnlineTileCache cache = OnlineTiles.get(getContext()).cache();
        JSObject o = new JSObject();
        o.put("sizeBytes", cache.sizeBytes());
        o.put("limitBytes", cache.maxBytes());
        call.resolve(o);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        OnlineTiles.get(getContext()).cache().clear();
        call.resolve();
    }
}
