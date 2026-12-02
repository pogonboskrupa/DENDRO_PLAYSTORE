package com.bihsumar.app.maps;

import android.content.Context;
import android.util.Log;
import androidx.annotation.Nullable;
import java.io.File;
import java.util.LinkedHashMap;
import java.util.Map;

/** Keeps a few map databases open (LRU) for tile serving; files live in filesDir/maps/<id>.<ext>. */
public final class MapRegistry {
    private static final String TAG = "MapRegistry";
    private static final int MAX_OPEN = 6;
    static final String[] EXTENSIONS = {".mbtiles", ".sqlitedb"};

    private static final LinkedHashMap<String, MapDatabase> open = new LinkedHashMap<String, MapDatabase>(8, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, MapDatabase> eldest) {
            if (size() > MAX_OPEN) {
                eldest.getValue().close();
                return true;
            }
            return false;
        }
    };

    private MapRegistry() {}

    static File dir(Context ctx) {
        return new File(ctx.getFilesDir(), "maps");
    }

    @Nullable
    static File fileFor(Context ctx, String id) {
        if (!TileMath.isValidId(id)) return null;
        for (String ext : EXTENSIONS) {
            File f = new File(dir(ctx), id + ext);
            if (f.isFile()) return f;
        }
        return null;
    }

    @Nullable
    static synchronized MapDatabase get(Context ctx, String id) {
        MapDatabase db = open.get(id);
        if (db != null) return db;
        File f = fileFor(ctx, id);
        if (f == null) return null;
        try {
            db = MapDatabase.open(f);
            open.put(id, db);
            return db;
        } catch (RuntimeException e) {
            Log.w(TAG, "Cannot open map " + id, e);
            return null;
        }
    }

    static synchronized void evict(String id) {
        MapDatabase db = open.remove(id);
        if (db != null) db.close();
    }
}
