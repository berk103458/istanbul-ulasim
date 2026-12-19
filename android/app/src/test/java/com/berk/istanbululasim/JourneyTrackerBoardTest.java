package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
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

    @Test
    public void walkingArrivesByDistanceAndShowsCurrentStop() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 2);
        tracker.start(0);
        // Düz çizgiden 30 m sapmış, durağa ~35 m: yürüyüş biter, otobüs bacağına geçilir.
        JSONObject arrived = tracker.position(41.0003, 29.0028, 1_000, 10, 2_000);
        assertEquals(1, arrived.getJSONObject("progress").getInt("legIndex"));
        // Durakta bekliyor: bulunduğu durak A, sıradaki B (A değil).
        JSONObject waiting = tracker.position(41.0001, 29.0031, 3_000, 10, 4_000).getJSONObject("progress");
        assertEquals("Durak A", waiting.getJSONObject("atStop").getString("name"));
        assertEquals("Durak B", waiting.getJSONObject("nextStop").getString("name"));
        assertTrue(tracker.snapshot(4_000).has("position"));
    }

    @Test
    public void walkingBackToTheStopAlongTheLineIsNotBoarding() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 1);
        tracker.start(0);
        JSONObject state = tracker.position(41.000, 29.006, 1_000, 10, 4, 1_500);
        assertEquals(0, state.getJSONObject("progress").getInt("legIndex"));
        assertEquals(0, state.getJSONArray("boardedLegs").length());
    }

    @Test
    public void nearStopCountsAsThatStop() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 1);
        tracker.start(0);
        tracker.board(1, 1_000);
        tracker.position(41.000, 29.006, 2_000, 10, 2_500);
        // B'ye ~8 m kala: B'desin, sıradaki C, 1 durak kaldı.
        JSONObject p = tracker.position(41.000, 29.0129, 5_000, 10, 5_500).getJSONObject("progress");
        assertEquals("Durak B", p.getJSONObject("atStop").getString("name"));
        assertEquals("Durak C", p.getJSONObject("nextStop").getString("name"));
        assertEquals(1, p.getInt("remainingStops"));
    }

    @Test
    public void gpsOnNextLineBoardsAutomatically() throws JSONException {
        JourneyTracker tracker = new JourneyTracker(legs(), 1);
        tracker.start(0);
        JSONObject state = tracker.position(41.000, 29.008, 1_000, 10, 30, 1_500);
        assertEquals(1, state.getJSONObject("progress").getInt("legIndex"));
        assertEquals(1, state.getJSONArray("boardedLegs").getInt(0));
        assertFalse(state.getJSONObject("progress").isNull("nextStop"));
    }
}
