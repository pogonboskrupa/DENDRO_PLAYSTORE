package com.bihsumar.app.maps;

import androidx.annotation.Nullable;
import java.net.URI;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Parsing and expansion of online XYZ tile URLs. Pure Java; JVM unit-tested. */
public final class TileUrl {
    public static final String PROXY_PREFIX = "/_online_tiles/";
    private static final Pattern PROXY =
        Pattern.compile("^/_online_tiles/([A-Za-z0-9_-]{1,64})/(\\d{1,2})/(\\d{1,8})/(\\d{1,8})$");
    private static final Pattern SAFE_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final Pattern SUBDOMAINS = Pattern.compile("[A-Za-z0-9]{1,8}");
    private static final Pattern IPV4 = Pattern.compile("^\\d+(\\.\\d+){3}$");

    private TileUrl() {}

    public static final class Request {
        public final String mapId;
        public final int z;
        public final int x;
        public final int y;

        Request(String mapId, int z, int x, int y) {
            this.mapId = mapId;
            this.z = z;
            this.x = x;
            this.y = y;
        }
    }

    public static boolean isSafeId(@Nullable String id) {
        return id != null && SAFE_ID.matcher(id).matches();
    }

    public static boolean isSafeSubdomains(@Nullable String s) {
        return s != null && SUBDOMAINS.matcher(s).matches();
    }

    /** Null for anything that is not a well-formed, in-range proxy tile path. */
    @Nullable
    public static Request parse(@Nullable String path) {
        if (path == null) return null;
        Matcher m = PROXY.matcher(path);
        if (!m.matches()) return null;
        int z = Integer.parseInt(m.group(2));
        if (z > TileMath.MAX_ZOOM) return null;
        long max = 1L << z;
        long x = Long.parseLong(m.group(3));
        long y = Long.parseLong(m.group(4));
        if (x >= max || y >= max) return null;
        return new Request(m.group(1), z, (int) x, (int) y);
    }

    /**
     * https only, with {z}, {x} and {y} or {-y}, and a public DNS host. Local and IP-literal hosts
     * are refused so the tile proxy can never be pointed at the phone's own network.
     */
    public static boolean isAllowedTemplate(@Nullable String template) {
        if (template == null || template.length() > 500) return false;
        if (!template.regionMatches(true, 0, "https://", 0, 8)) return false;
        if (!template.contains("{z}") || !template.contains("{x}") || !(template.contains("{y}") || template.contains("{-y}"))) return false;
        try {
            String probe = template.replace("{s}", "a").replace("{-y}", "0").replace("{z}", "0").replace("{x}", "0").replace("{y}", "0");
            String host = new URI(probe).getHost();
            if (host == null) return false;
            host = host.toLowerCase(Locale.ROOT);
            return !(host.equals("localhost") || host.endsWith(".localhost") || host.endsWith(".local")
                || host.endsWith(".internal") || host.indexOf(':') >= 0 || IPV4.matcher(host).matches() || !host.contains("."));
        } catch (java.net.URISyntaxException e) {
            return false;
        }
    }

    /** Subdomain is picked from the tile address so one tile always maps to the same URL. */
    public static String expand(String template, String subdomains, int z, int x, int y) {
        String subs = isSafeSubdomains(subdomains) ? subdomains : "abc";
        String s = String.valueOf(subs.charAt((x + y) % subs.length()));
        return template
            .replace("{s}", s)
            .replace("{z}", String.valueOf(z))
            .replace("{x}", String.valueOf(x))
            .replace("{-y}", String.valueOf(TileMath.tmsRow(z, y)))
            .replace("{y}", String.valueOf(y));
    }
}
