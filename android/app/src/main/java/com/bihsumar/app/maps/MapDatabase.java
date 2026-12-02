package com.bihsumar.app.maps;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import androidx.annotation.Nullable;
import com.getcapacitor.JSObject;
import java.io.File;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Read-only view of one MBTiles or SQLiteDB (RMaps/Locus/OsmAnd) file. */
final class MapDatabase implements AutoCloseable {
    enum Format { MBTILES, SQLITEDB }

    final File file;
    final Format format;
    private final SQLiteDatabase db;
    private final boolean invertedZoom;
    private final boolean invertedY;

    private MapDatabase(File file, SQLiteDatabase db, Format format, boolean invertedZoom, boolean invertedY) {
        this.file = file;
        this.db = db;
        this.format = format;
        this.invertedZoom = invertedZoom;
        this.invertedY = invertedY;
    }

    /** Throws IllegalArgumentException if the file is not a supported tile database. */
    static MapDatabase open(File file) {
        SQLiteDatabase db = SQLiteDatabase.openDatabase(
            file.getPath(), null, SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS);
        try {
            Set<String> cols = columns(db, "tiles");
            if (cols.containsAll(Set.of("zoom_level", "tile_column", "tile_row", "tile_data"))) {
                return new MapDatabase(file, db, Format.MBTILES, false, false);
            }
            if (cols.containsAll(Set.of("x", "y", "z", "image"))) {
                Map<String, String> info = sqlitedbInfo(db);
                boolean simple = "simple".equalsIgnoreCase(info.get("tilenumbering"));
                boolean invY = "1".equals(info.get("inverted_y"));
                return new MapDatabase(file, db, Format.SQLITEDB, !simple, invY);
            }
            throw new IllegalArgumentException("Not an MBTiles or SQLiteDB file");
        } catch (RuntimeException e) {
            db.close();
            throw e instanceof IllegalArgumentException ? e : new IllegalArgumentException("Unreadable map file", e);
        }
    }

    private static Set<String> columns(SQLiteDatabase db, String table) {
        Set<String> out = new HashSet<>();
        try (Cursor c = db.rawQuery("PRAGMA table_info(" + table + ")", null)) {
            int idx = c.getColumnIndex("name");
            while (c.moveToNext()) out.add(c.getString(idx).toLowerCase(Locale.ROOT));
        } catch (SQLiteException ignored) {
        }
        return out;
    }

    private static Map<String, String> sqlitedbInfo(SQLiteDatabase db) {
        Map<String, String> out = new HashMap<>();
        try (Cursor c = db.rawQuery("SELECT * FROM info LIMIT 1", null)) {
            if (c.moveToFirst()) {
                for (int i = 0; i < c.getColumnCount(); i++) {
                    out.put(c.getColumnName(i).toLowerCase(Locale.ROOT), c.isNull(i) ? null : c.getString(i));
                }
            }
        } catch (SQLiteException ignored) {
            // info table is optional
        }
        return out;
    }

    @Nullable
    byte[] tile(int z, int x, int y) {
        String sql;
        String[] args;
        if (format == Format.MBTILES) {
            sql = "SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=?";
            args = new String[] {String.valueOf(z), String.valueOf(x), String.valueOf(TileMath.tmsRow(z, y))};
        } else {
            int row = invertedY ? TileMath.tmsRow(z, y) : y;
            sql = "SELECT image FROM tiles WHERE x=? AND y=? AND z=? LIMIT 1";
            args = new String[] {String.valueOf(x), String.valueOf(row), String.valueOf(TileMath.sqlitedbZ(z, invertedZoom))};
        }
        try (Cursor c = db.rawQuery(sql, args)) {
            return c.moveToFirst() ? c.getBlob(0) : null;
        } catch (SQLiteException e) {
            return null;
        }
    }

    /** Metadata for the JS registry. Values are untrusted text: JS must escape before rendering. */
    JSObject describe() {
        JSObject o = new JSObject();
        o.put("format", format == Format.MBTILES ? "mbtiles" : "sqlitedb");
        o.put("sizeBytes", file.length());
        int min = 0;
        int max = 18;
        if (format == Format.MBTILES) {
            Map<String, String> meta = new HashMap<>();
            try (Cursor c = db.rawQuery("SELECT name, value FROM metadata", null)) {
                while (c.moveToNext()) meta.put(c.getString(0).toLowerCase(Locale.ROOT), c.getString(1));
            } catch (SQLiteException ignored) {
            }
            int[] range = zoomRange("SELECT MIN(zoom_level), MAX(zoom_level) FROM tiles");
            min = parseInt(meta.get("minzoom"), range[0]);
            max = parseInt(meta.get("maxzoom"), range[1]);
            putIfPresent(o, "name", meta.get("name"));
            putIfPresent(o, "attribution", meta.get("attribution"));
            putIfPresent(o, "tileFormat", meta.get("format"));
            putIfPresent(o, "encoding", meta.get("encoding"));
            putIfPresent(o, "description", meta.get("description"));
            double[] b = TileMath.parseBounds(meta.get("bounds"));
            if (b != null) o.put("bounds", new com.getcapacitor.JSArray(java.util.Arrays.asList(b[0], b[1], b[2], b[3])));
        } else {
            int[] range = zoomRange("SELECT MIN(z), MAX(z) FROM tiles");
            int a = TileMath.zoomFromSqlitedbZ(range[0], invertedZoom);
            int b = TileMath.zoomFromSqlitedbZ(range[1], invertedZoom);
            min = Math.min(a, b);
            max = Math.max(a, b);
        }
        o.put("minZoom", Math.max(0, Math.min(min, TileMath.MAX_ZOOM)));
        o.put("maxZoom", Math.max(0, Math.min(max, TileMath.MAX_ZOOM)));
        return o;
    }

    private int[] zoomRange(String sql) {
        try (Cursor c = db.rawQuery(sql, null)) {
            if (c.moveToFirst() && !c.isNull(0)) return new int[] {c.getInt(0), c.getInt(1)};
        } catch (SQLiteException ignored) {
        }
        throw new IllegalArgumentException("Map contains no tiles");
    }

    private static int parseInt(@Nullable String s, int fallback) {
        try {
            return s != null ? (int) Math.round(Double.parseDouble(s.trim())) : fallback;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static void putIfPresent(JSObject o, String key, @Nullable String value) {
        if (value != null && !value.isEmpty()) o.put(key, value.length() > 2000 ? value.substring(0, 2000) : value);
    }

    @Override
    public void close() {
        db.close();
    }
}
