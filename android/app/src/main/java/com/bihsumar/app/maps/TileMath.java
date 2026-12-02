package com.bihsumar.app.maps;

import androidx.annotation.Nullable;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Pure tile-addressing helpers; JVM unit-tested. */
public final class TileMath {
    public static final String PATH_PREFIX = "/_offline_tiles/";
    private static final Pattern ID = Pattern.compile("[a-f0-9-]{36}");
    private static final Pattern TILE_PATH =
        Pattern.compile("^/_offline_tiles/([a-f0-9-]{36})/(\\d{1,2})/(\\d{1,8})/(\\d{1,8})(?:\\.\\w+)?$");
    public static final int MAX_ZOOM = 24;

    private TileMath() {}

    public static boolean isValidId(@Nullable String id) {
        return id != null && ID.matcher(id).matches();
    }

    /** Parsed XYZ request (y counted from the top, as Leaflet/Google/OSM do). */
    public static final class TileRequest {
        public final String mapId;
        public final int z;
        public final int x;
        public final int y;

        TileRequest(String mapId, int z, int x, int y) {
            this.mapId = mapId;
            this.z = z;
            this.x = x;
            this.y = y;
        }
    }

    /** Returns null for anything that is not a well-formed, in-range tile path. */
    @Nullable
    public static TileRequest parse(@Nullable String path) {
        if (path == null) return null;
        Matcher m = TILE_PATH.matcher(path);
        if (!m.matches()) return null;
        int z = Integer.parseInt(m.group(2));
        if (z > MAX_ZOOM) return null;
        long max = 1L << z;
        long x = Long.parseLong(m.group(3));
        long y = Long.parseLong(m.group(4));
        if (x >= max || y >= max) return null;
        return new TileRequest(m.group(1), z, (int) x, (int) y);
    }

    /** MBTiles stores rows in TMS order (origin bottom-left). */
    public static int tmsRow(int z, int y) {
        return (1 << z) - 1 - y;
    }

    /** SQLiteDB "BigPlanet" numbering (RMaps, Locus, OsmAnd default) stores z as 17 - zoom. */
    public static int sqlitedbZ(int zoom, boolean invertedZoom) {
        return invertedZoom ? 17 - zoom : zoom;
    }

    public static int zoomFromSqlitedbZ(int z, boolean invertedZoom) {
        return invertedZoom ? 17 - z : z;
    }

    public static String sniffMime(@Nullable byte[] b) {
        if (b != null && b.length >= 12) {
            if ((b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
            if ((b[0] & 0xff) == 0xFF && (b[1] & 0xff) == 0xD8) return "image/jpeg";
            if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
                return "image/webp";
            }
        }
        return "application/octet-stream";
    }

    /** SQLite files start with this 16-byte magic; checked before opening user files. */
    public static boolean isSqliteHeader(@Nullable byte[] head) {
        byte[] magic = "SQLite format 3\u0000".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        if (head == null || head.length < magic.length) return false;
        for (int i = 0; i < magic.length; i++) if (head[i] != magic[i]) return false;
        return true;
    }

    /** Parses MBTiles "w,s,e,n"; null if malformed or out of range. */
    @Nullable
    public static double[] parseBounds(@Nullable String s) {
        if (s == null) return null;
        String[] p = s.split(",");
        if (p.length != 4) return null;
        try {
            double w = Double.parseDouble(p[0].trim());
            double so = Double.parseDouble(p[1].trim());
            double e = Double.parseDouble(p[2].trim());
            double n = Double.parseDouble(p[3].trim());
            if (w < -180 || e > 180 || so < -90 || n > 90 || w >= e || so >= n) return null;
            return new double[] {w, so, e, n};
        } catch (NumberFormatException ex) {
            return null;
        }
    }
}
