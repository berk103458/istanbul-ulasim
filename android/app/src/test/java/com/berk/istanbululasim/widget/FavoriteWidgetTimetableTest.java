package com.berk.istanbululasim.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.stream.Collectors;

public class FavoriteWidgetTimetableTest {
    private static final long BASE = 1_800_000_000_000L;
    private static final long MINUTE = 60_000L;

    private static FavoriteWidgetSnapshot snapshot(String schedule) throws Exception {
        return FavoriteWidgetSnapshot.parse("{\"version\":1,\"capturedAtMs\":" + BASE + ",\"validUntilMs\":"
                + (BASE + 1440 * MINUTE) + ",\"favorites\":[{\"kind\":\"stop\",\"provider\":\"iett\",\"id\":\"42\","
                + "\"title\":\"Kadıköy\",\"schedule\":" + schedule + "}]}");
    }

    private static String next(FavoriteWidgetSnapshot snapshot, long nowMs) {
        return snapshot.stop.timetable.next(nowMs, 3).stream()
                .map((d) -> d.line() + "@" + (d.atMs() - BASE) / MINUTE).collect(Collectors.joining(","));
    }

    @Test
    public void advancesPastDeparturesAndListsEachLineOnce() throws Exception {
        FavoriteWidgetSnapshot snapshot = snapshot("{\"baseMs\":" + BASE
                + ",\"lines\":[\"14\",\"9S\"],\"items\":[[10,0],[12,0],[15,1],[4000,0]]}");
        assertEquals("14@10,9S@15", next(snapshot, BASE));
        assertEquals("14@12,9S@15", next(snapshot, BASE + 10 * MINUTE));
        // Beyond the 24 hour snapshot window the timetable still answers.
        assertEquals("14@4000", next(snapshot, BASE + 3000 * MINUTE));
        assertTrue(snapshot.stop.timetable.next(BASE + 4000 * MINUTE, 3).isEmpty());
    }

    @Test
    public void malformedTimetableKeepsTheFavorite() throws Exception {
        for (String bad : new String[] {
            "{}", "{\"baseMs\":" + BASE + ",\"lines\":[\"14\"],\"items\":[]}",
            "{\"baseMs\":" + BASE + ",\"lines\":[\"14\"],\"items\":[[5,1]]}",
            "{\"baseMs\":" + BASE + ",\"lines\":[\"14\"],\"items\":[[9,0],[5,0]]}",
        }) {
            FavoriteWidgetSnapshot snapshot = snapshot(bad);
            assertNotNull(snapshot.stop);
            assertNull(bad, snapshot.stop.timetable);
        }
    }
}
