package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.function.DoubleUnaryOperator;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

public class StepDetectorTest {
    private static int count(DoubleUnaryOperator motion, int seconds) {
        StepDetector detector = new StepDetector();
        int steps = 0;
        for (int t = 0; t < seconds * 1000; t += 20) if (detector.sample(9.81 + motion.applyAsDouble(t / 1000.0), t)) steps++;
        return steps;
    }

    @Test
    public void countsWalkingNotStandingOrVibration() {
        int walk = count(t -> 0.8 * Math.sin(2 * Math.PI * 1.7 * t), 20);
        assertTrue("steps " + walk, walk >= 28 && walk <= 35);
        assertEquals(0, count(t -> 0.15 * Math.sin(40 * t), 20));
        assertEquals(0, count(t -> t > 5 && t < 5.2 ? 8 : 0, 10));
        assertEquals(0, count(t -> 1.5 * Math.sin(2 * Math.PI * 14 * t), 10));
    }

    private static JourneyTracker tracker() throws JSONException {
        JSONArray stops = new JSONArray().put(new JSONObject().put("lat", 41).put("lon", 29).put("name", "A"))
            .put(new JSONObject().put("lat", 41.01).put("lon", 29).put("name", "B"));
        JourneyTracker tracker = new JourneyTracker(new JSONArray().put(new JSONObject().put("kind", "walk").put("stops", stops)), 1);
        tracker.start(0);
        tracker.setWalk(0, new WalkGuide(new JSONArray("[[41,29],[41.01,29]]"), new JSONArray()));
        return tracker;
    }

    private static int done(JourneyTracker tracker, long now) throws JSONException {
        return tracker.snapshot(now).getJSONObject("progress").getJSONObject("walk").getInt("doneM");
    }

    @Test
    public void stepsAdvanceBetweenFixesAndGpsCorrects() throws JSONException {
        JourneyTracker t = tracker();
        assertFalse(t.step(500));
        t.position(41, 29, 1_000, 5, 1_000);
        for (int i = 1; i <= 10; i++) assertTrue(t.step(1_000 + i * 550));
        assertEquals(7, done(t, 6_500), 1);
        // GPS yerinde saydığını söylerse ilerleme geri çekilir, kaçıp gitmez.
        for (int i = 1; i <= 60; i++) {
            t.step(6_500 + i * 1_000 - 450);
            t.step(6_500 + i * 1_000 - 100);
            t.position(41, 29, 6_500 + i * 1_000, 8, 6_500 + i * 1_000);
        }
        assertTrue("lead " + done(t, 66_500), done(t, 66_500) < 8);
    }

    @Test
    public void stepsStopWhenGpsIsLong() throws JSONException {
        JourneyTracker t = tracker();
        t.position(41, 29, 1_000, 5, 1_000);
        assertFalse(t.step(32_000));
    }
}
