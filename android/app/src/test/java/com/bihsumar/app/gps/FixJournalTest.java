package com.bihsumar.app.gps;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileWriter;
import java.nio.file.Files;
import java.util.List;
import org.junit.Before;
import org.junit.Test;

public class FixJournalTest {
    private File dir;

    @Before
    public void setUp() throws Exception {
        dir = Files.createTempDirectory("journal").toFile();
    }

    @Test
    public void appendsWithMonotonicSeqAndReadsAfter() throws Exception {
        try (FixJournal j = FixJournal.open(dir, "track-1")) {
            j.append(1000, 44.1, 17.1, 5.0, 300.0);
            j.append(2000, 44.2, 17.2, null, null);
            j.append(3000, 44.3, 17.3, 4.0, null);
        }
        List<JournalFix> all = FixJournal.read(dir, "track-1", 0, 100);
        assertEquals(3, all.size());
        assertEquals(1, all.get(0).seq);
        assertEquals(Double.valueOf(300.0), all.get(0).ele);
        assertNull(all.get(1).acc);

        List<JournalFix> after = FixJournal.read(dir, "track-1", 2, 100);
        assertEquals(1, after.size());
        assertEquals(3000, after.get(0).t);
        assertEquals(1, FixJournal.read(dir, "track-1", 0, 1).size());
    }

    @Test
    public void reopenContinuesSeqAfterProcessDeath() throws Exception {
        FixJournal first = FixJournal.open(dir, "t");
        first.append(1, 1, 1, null, null);
        first.append(2, 1, 1, null, null);
        // no close(): simulates the process being killed
        FixJournal second = FixJournal.open(dir, "t");
        assertEquals(2, second.lastSeq());
        assertEquals(3, second.append(3, 1, 1, null, null).seq);
        second.close();
        first.close();
    }

    @Test
    public void skipsTornLastLine() throws Exception {
        try (FixJournal j = FixJournal.open(dir, "t")) {
            j.append(1, 44, 17, null, null);
        }
        try (FileWriter w = new FileWriter(new File(dir, "t.log"), true)) {
            w.write("2,2000,44.");
        }
        assertEquals(1, FixJournal.read(dir, "t", 0, 10).size());
        FixJournal j = FixJournal.open(dir, "t");
        assertEquals(1, j.lastSeq());
        j.close();
    }

    @Test
    public void rejectsPathTraversalIds() {
        assertFalse(FixJournal.isSafeId("../../shared_prefs/x"));
        assertFalse(FixJournal.isSafeId(""));
        assertFalse(FixJournal.isSafeId(null));
        assertTrue(FixJournal.isSafeId("0b6f6c1e-3c1d-4f7e-9d5a-6c1f2b0c9a11"));
    }

    @Test(expected = IllegalArgumentException.class)
    public void openRejectsUnsafeId() throws Exception {
        FixJournal.open(dir, "a/b");
    }

    @Test
    public void deleteRemovesJournal() throws Exception {
        try (FixJournal j = FixJournal.open(dir, "t")) {
            j.append(1, 1, 1, null, null);
        }
        assertTrue(FixJournal.delete(dir, "t"));
        assertEquals(0, FixJournal.read(dir, "t", 0, 10).size());
    }
}
