package com.bihsumar.app.maps;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class TileMathTest {
    private static final String ID = "0b6f6c1e-3c1d-4f7e-9d5a-6c1f2b0c9a11";

    @Test
    public void parsesValidTilePath() {
        TileMath.TileRequest r = TileMath.parse("/_offline_tiles/" + ID + "/12/2245/1490.png");
        assertNotNull(r);
        assertEquals(ID, r.mapId);
        assertEquals(12, r.z);
        assertEquals(2245, r.x);
        assertEquals(1490, r.y);
    }

    @Test
    public void rejectsMalformedAndOutOfRange() {
        assertNull(TileMath.parse(null));
        assertNull(TileMath.parse("/_offline_tiles/../../databases/x/1/1/1"));
        assertNull(TileMath.parse("/_offline_tiles/" + ID + "/2/4/0")); // x >= 2^z
        assertNull(TileMath.parse("/_offline_tiles/" + ID + "/25/0/0"));
        assertNull(TileMath.parse("/other/" + ID + "/1/0/0"));
        assertNull(TileMath.parse("/_offline_tiles/" + ID + "/1/0/0?x=1"));
    }

    @Test
    public void tmsRowFlipsY() {
        assertEquals(0, TileMath.tmsRow(0, 0));
        assertEquals(3, TileMath.tmsRow(2, 0));
        assertEquals(0, TileMath.tmsRow(2, 3));
    }

    @Test
    public void sqlitedbZoomInversionRoundTrips() {
        assertEquals(4, TileMath.sqlitedbZ(13, true));
        assertEquals(13, TileMath.sqlitedbZ(13, false));
        assertEquals(13, TileMath.zoomFromSqlitedbZ(TileMath.sqlitedbZ(13, true), true));
    }

    @Test
    public void sniffsImageTypes() {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0, 0, 0};
        byte[] jpg = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0, 0, 0, 0, 0, 0, 0, 0, 0};
        byte[] webp = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P'};
        assertEquals("image/png", TileMath.sniffMime(png));
        assertEquals("image/jpeg", TileMath.sniffMime(jpg));
        assertEquals("image/webp", TileMath.sniffMime(webp));
        assertEquals("application/octet-stream", TileMath.sniffMime(new byte[3]));
    }

    @Test
    public void sqliteHeader() {
        assertTrue(TileMath.isSqliteHeader("SQLite format 3\u0000rest".getBytes()));
        assertFalse(TileMath.isSqliteHeader("PK\u0003\u0004".getBytes()));
    }

    @Test
    public void bounds() {
        assertArrayEquals(new double[] {15.7, 42.5, 19.7, 45.3}, TileMath.parseBounds("15.7, 42.5,19.7,45.3"), 1e-9);
        assertNull(TileMath.parseBounds("1,2,3"));
        assertNull(TileMath.parseBounds("20,40,10,50"));
        assertNull(TileMath.parseBounds("a,b,c,d"));
    }
}
