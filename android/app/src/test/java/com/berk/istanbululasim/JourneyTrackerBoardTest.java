package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class JourneyTrackerBoardTest {
    private static JSONObject stop(double lat, double lon, String name) throws JSONException {
        return new JSONObject().put("lat", lat).put("lon", lon).put("name", name);
    }

    private static JSONArray legs() throws JSONException {
        JSONObject walk = new JSONObject().put("kind", "walk").put("stops", new JSONArray()
            .put(stop(41.000, 29.000, "Ev")).put(stop(41.000, 29.003, "Durak A")));
        JSONObject bus1 = new JSONObject().put("kind", "transit").put("stops", new JSONArray()
            .put(stop(41.000, 29.003, "Durak A")).put(stop(41.000, 29.013, "Durak B")).put(stop(41.000, 29.023, "Durak C")))
            .put("segmentDurationsMs", new JSONArray().put(120_000).put(120_000));
        JSONObject bus2 = new JSONObject().put("kind", "transit").put("stops", new JSONArray()
            .put(stop(41.000, 29.023, "Durak C")).put(stop(41.010, 29.023, "Durak D")))
            .put("segmentDurationsMs", new JSONArray().put(180_000));
        return new JSONArray().put(walk).put(bus1).put(bus2);
    }

    @Test
    public void boardingJumpsToLegAndEstimatesFromFirstStop() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 1);
        tracker.start(0);
        JSONObject state = tracker.board(1, 10_000);
        JSONObject progress = state.getJSONObject("progress");
        assertEquals(1, progress.getInt("legIndex"));
        assertEquals("estimated", progress.getString("source"));
        assertEquals(2, progress.getInt("remainingStops"));
        assertEquals(1, state.getJSONArray("boardedLegs").getInt(0));
        // GPS olmadan da iniş alarmı tarifeden zamanlanır.
        assertTrue(tracker.estimatedAlarmAt() > 10_000);

        // 2,5 dk sonra (GPS yok) tarifeden ilk aralık geçilmiş olmalı.
        JSONObject laterState = tracker.tick(10_000 + 150_000);
        JSONObject later = laterState.getJSONObject("progress");
        assertEquals("estimated", later.getString("source"));
        assertEquals(1, later.getInt("remainingStops"));
        // 1 durak kala alarm (alertStops = 1).
        assertEquals("alight", laterState.getJSONObject("alarm").getString("type"));
    }

    @Test
    public void boardingSecondBusMarksBoth() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 1);
        tracker.start(0);
        tracker.board(1, 1_000);
        JSONObject state = tracker.board(2, 5_000);
        assertEquals(2, state.getJSONObject("progress").getInt("legIndex"));
        assertEquals(2, state.getJSONArray("boardedLegs").length());
    }

    @Test(expected = JSONException.class)
    public void walkingLegCannotBeBoarded() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 1);
        tracker.start(0);
        tracker.board(0, 1_000);
    }
}
