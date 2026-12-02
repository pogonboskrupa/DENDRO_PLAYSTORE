package com.bihsumar.app.maps;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class TileUrlTest {
    @Test
    public void parsesProxyPath() {
        TileUrl.Request r = TileUrl.parse("/_online_tiles/builtin-opentopomap/12/2245/1490");
        assertNotNull(r);
        assertEquals("builtin-opentopomap", r.mapId);
        assertEquals(12, r.z);
        assertEquals(2245, r.x);
        assertEquals(1490, r.y);
    }

    @Test
    public void rejectsBadPaths() {
        assertNull(TileUrl.parse(null));
        assertNull(TileUrl.parse("/_online_tiles/../x/1/0/0"));
        assertNull(TileUrl.parse("/_online_tiles/a/2/4/0"));
        assertNull(TileUrl.parse("/_online_tiles/a/25/0/0"));
        assertNull(TileUrl.parse("/_online_tiles/a/1/0/0.png"));
        assertNull(TileUrl.parse("/_online_tiles/a b/1/0/0"));
    }

    @Test
    public void templateValidation() {
        assertTrue(TileUrl.isAllowedTemplate("https://tile.opentopomap.org/{z}/{x}/{y}.png"));
        assertTrue(TileUrl.isAllowedTemplate("https://{s}.example.org/{z}/{x}/{-y}.jpg"));
        assertFalse(TileUrl.isAllowedTemplate("http://example.org/{z}/{x}/{y}.png"));
        assertFalse(TileUrl.isAllowedTemplate("https://example.org/{z}/{x}.png"));
        assertFalse(TileUrl.isAllowedTemplate("https://localhost/{z}/{x}/{y}"));
        assertFalse(TileUrl.isAllowedTemplate("https://10.0.0.5/{z}/{x}/{y}"));
        assertFalse(TileUrl.isAllowedTemplate("https://router/{z}/{x}/{y}"));
        assertFalse(TileUrl.isAllowedTemplate("https://printer.local/{z}/{x}/{y}"));
        assertFalse(TileUrl.isAllowedTemplate(null));
    }

    @Test
    public void expandsPlaceholders() {
        assertEquals("https://b.example.org/5/10/21.png", TileUrl.expand("https://{s}.example.org/{z}/{x}/{y}.png", "abc", 5, 10, 21));
        // (10+21)%3 = 1 → 'b'; TMS row of y=21 at z=5 is 31-21 = 10
        assertEquals("https://t.example.org/5/10/10", TileUrl.expand("https://t.example.org/{z}/{x}/{-y}", "abc", 5, 10, 21));
        assertEquals("https://0.example.org/1/0/0", TileUrl.expand("https://{s}.example.org/{z}/{x}/{y}", "0123", 1, 0, 0));
        // unsafe subdomain list falls back instead of throwing
        assertEquals("https://a.example.org/1/0/0", TileUrl.expand("https://{s}.example.org/{z}/{x}/{y}", "", 1, 0, 0));
    }
}
