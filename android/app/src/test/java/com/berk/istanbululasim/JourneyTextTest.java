package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.util.HashMap;
import java.util.Map;
import javax.xml.parsers.DocumentBuilderFactory;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

public class JourneyTextTest {
    // 41° enlemde ~100 m.
    private static final double N = 0.0009;
    private static final double E = 0.00119;

    /** Gerçek Türkçe kaynak metinleri. */
    private static JourneyText.Strings strings() throws Exception {
        Map<Integer, String> texts = new HashMap<>();
        for (String file : new String[] { "strings.xml", "journey_live_strings.xml" }) {
            NodeList list = DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(new File("src/main/res/values/" + file)).getElementsByTagName("string");
            for (int i = 0; i < list.getLength(); i++) {
                Element el = (Element) list.item(i);
                String name = el.getAttribute("name");
                if (name.startsWith("journey_")) texts.put(R.string.class.getField(name).getInt(null), el.getTextContent());
            }
        }
        return (id, args) -> String.format(texts.get(id), args);
    }

    private static JSONObject stop(double n, double e, String name) throws JSONException {
        return new JSONObject().put("lat", 41 + n * N).put("lon", 29 + e * E).put("name", name);
    }

    private static JourneyTracker tracker() throws JSONException {
        JSONArray legs = new JSONArray()
            .put(new JSONObject().put("kind", "walk").put("stops", new JSONArray().put(stop(0, 0, "Başlangıç")).put(stop(2, 2, "Köşk"))))
            .put(new JSONObject().put("kind", "transit").put("line", "14CE").put("color", "#b45309").put("stops", new JSONArray()
                .put(stop(2, 2, "Köşk")).put(stop(2, 12, "B")).put(stop(2, 22, "C")).put(stop(2, 32, "D"))))
            .put(new JSONObject().put("kind", "walk").put("stops", new JSONArray().put(stop(2, 32, "D")).put(stop(4, 32, "Gizli Sokak 5"))));
        JourneyTracker tracker = new JourneyTracker(legs, 1);
        tracker.start(0);
        // Kuzeye 200 m, sonra sağa 200 m.
        tracker.setWalk(0, new WalkGuide(new JSONArray("[[41,29],[" + (41 + 2 * N) + ",29],[" + (41 + 2 * N) + "," + (29 + 2 * E) + "]]"),
            new JSONArray("[{\"m\":200,\"dir\":\"right\",\"name\":\"Cami Sokak\"}]")));
        return tracker;
    }

    private static JSONObject at(JourneyTracker t, double n, double e, long now) throws JSONException {
        return t.position(41 + n * N, 29 + e * E, now, 10, now);
    }

    @Test
    public void walkTellsTurnDistanceAndProgress() throws Exception {
        JourneyTracker t = tracker();
        JSONObject state = at(t, 1.2, 0, 1_000);
        JourneyText.View view = JourneyText.of(state, t, null, 1_000, strings());
        assertEquals("80 m sonra sağa dön", view.title());
        assertEquals("Köşk · 280 m, ~4 dk · 120 m yürüdün", view.text());
        assertEquals(90, view.angle());
        assertEquals(JourneyText.Icon.ARROW, view.icon());
        JSONObject walk = state.getJSONObject("progress").getJSONObject("walk");
        assertEquals(0, walk.getInt("bearing"), 1);
        int before = t.overall(state);
        view = JourneyText.of(state = at(t, 1.9, 0, 40_000), t, null, 40_000, strings());
        assertEquals("Şimdi sağa dön", view.title());
        assertTrue(t.overall(state) > before);
        view = JourneyText.of(at(t, 2, 1.45, 120_000), t, null, 120_000, strings());
        assertEquals("Durak hemen ileride", view.title());
        assertEquals(0, view.angle());
    }

    @Test
    public void leavingThePathIsReportedAndNewPathKeepsWalkedDistance() throws Exception {
        JourneyTracker t = tracker();
        at(t, 1, 0, 1_000);
        JSONObject off = at(t, 1, -1, 2_000);
        assertTrue(off.getJSONObject("progress").getJSONObject("walk").getBoolean("offPath"));
        assertEquals("Yoldan saptın", JourneyText.of(off, t, null, 2_000, strings()).title());
        t.setWalk(0, new WalkGuide(new JSONArray("[[" + (41 + N) + "," + (29 - E) + "],[" + (41 + 2 * N) + "," + (29 + 2 * E) + "]]"), new JSONArray()));
        JSONObject walk = t.snapshot(2_000).getJSONObject("progress").getJSONObject("walk");
        assertFalse(walk.getBoolean("offPath"));
        assertEquals(100, walk.getInt("doneM"), 2);
    }

    @Test
    public void waitingShowsVehicleAndBoardAction() throws Exception {
        JourneyTracker t = tracker();
        at(t, 1, 0, 1_000);
        JourneyText.Arrival bus = new JourneyText.Arrival(1, "14CE", 241_000, 3, true, 1_000);
        assertTrue(JourneyText.of(t.snapshot(1_000), t, bus, 1_000, strings()).text().endsWith("14CE ~4 dk sonra"));
        JSONObject state = at(t, 2, 2, 120_000);
        assertEquals("transit", state.getJSONObject("progress").getString("legKind"));
        bus = new JourneyText.Arrival(1, "14CE", 361_000, 3, true, 120_000);
        JourneyText.View view = JourneyText.of(state, t, bus, 121_000, strings());
        assertEquals("14CE ~4 dk sonra", view.title());
        assertEquals("Bekle: Köşk · 3 durak uzakta", view.text());
        assertTrue(view.canBoard());
        // Canlı bilgi eskirse durak sayısı yazılmaz; saat geçince "bekleniyor".
        assertEquals("Bekle: Köşk", JourneyText.of(state, t, bus, 300_000, strings()).text());
        assertEquals("14CE bekleniyor", JourneyText.of(state, t, bus, 420_000, strings()).title());
    }

    @Test
    public void ridingCountsStopsAndLastWalkHidesAddress() throws Exception {
        JourneyTracker t = tracker();
        at(t, 1, 0, 1_000);
        at(t, 2, 2, 2_000);
        JourneyText.View view = JourneyText.of(t.board(1, 3_000), t, null, 3_000, strings());
        assertEquals("3 durak sonra in", view.title());
        assertFalse(view.canBoard());
        assertEquals("Sonraki durakta in", JourneyText.of(at(t, 2, 25, 60_000), t, null, 60_000, strings()).title());
        at(t, 2, 32, 90_000);
        JSONObject last = at(t, 2.2, 32, 91_000);
        view = JourneyText.of(last, t, null, 91_000, strings());
        assertEquals("Yürü: Varış noktası", view.title());
        assertFalse(view.text().contains("Gizli"));
        assertTrue(t.overall(last) > 750 && t.overall(last) < 1000);
    }

    @Test
    public void progressDoesNotLagAfterTheCorner() throws Exception {
        JourneyTracker t = tracker();
        at(t, 1.95, 0, 1_000);
        JSONObject walk = at(t, 2, 0.14, 2_000).getJSONObject("progress").getJSONObject("walk");
        assertEquals(214, walk.getInt("doneM"), 3);
        assertTrue(walk.isNull("turn"));
    }

    @Test
    public void oldFixSaysWaitingInsteadOfFrozenDistance() throws Exception {
        JourneyTracker t = tracker();
        at(t, 1, 0, 1_000);
        JourneyText.View view = JourneyText.of(t.tick(200_000), t, null, 200_000, strings());
        assertEquals("Konum bekleniyor", view.title());
        assertEquals("Yürü: Köşk", view.text());
    }

    @Test
    public void placeOnTheWayIsNotNamedOnLockScreen() throws Exception {
        JourneyTracker t = new JourneyTracker(new JSONArray()
            .put(new JSONObject().put("kind", "walk").put("stops", new JSONArray().put(stop(0, 0, "A")).put(stop(5, 0, "Gizli Sokak 5"))))
            .put(new JSONObject().put("kind", "walk").put("stops", new JSONArray().put(stop(5, 0, "Gizli Sokak 5")).put(stop(9, 0, "B")))), 1);
        t.start(0);
        JourneyText.View view = JourneyText.of(at(t, 1, 0, 1_000), t, null, 1_000, strings());
        assertFalse((view.title() + view.text()).contains("Gizli"));
    }

    /** Bulvarın iki yanı: 300 m git, 20 m karşıya geç, 300 m dön; GPS ~8 m oynuyor. */
    @Test
    public void noisyFixesDoNotJumpToTheOtherSideOfTheRoad() throws Exception {
        java.util.Random random = new java.util.Random(7);
        int bad = 0;
        for (int walk = 0; walk < 50; walk++) {
            WalkGuide guide = new WalkGuide(new JSONArray("[[41,29],[" + (41 + 3 * N) + ",29],[" + (41 + 3 * N) + "," + (29 + 0.2 * E) + "],[41,"
                + (29 + 0.2 * E) + "]]"), new JSONArray());
            for (int s = 0; s < 480; s++) {
                double m = s * 1.3;
                double n = m < 300 ? m : m < 320 ? 300 : 620 - m;
                double e = m < 300 ? 0 : m < 320 ? m - 300 : 20;
                guide.position(41 + (n + random.nextGaussian() * 8) / 100 * N, 29 + (e + random.nextGaussian() * 8) / 100 * E, 10, s * 1_000L);
                if (Math.abs(guide.doneMetres() - m) > 60) bad++;
            }
        }
        assertTrue("wrong fixes: " + bad, bad < 50 * 480 * 0.02);
    }

    @Test
    public void realJumpIsAcceptedAfterAFewFixes() throws Exception {
        JourneyTracker t = tracker();
        at(t, 0, 0, 1_000);
        for (int i = 0; i < 3; i++) at(t, 2, 0.5, 2_000 + i * 1_000);
        assertEquals(0, t.snapshot(4_000).getJSONObject("progress").getJSONObject("walk").getInt("doneM"), 1);
        assertEquals(250, at(t, 2, 0.5, 5_000).getJSONObject("progress").getJSONObject("walk").getInt("doneM"), 3);
    }

    @Test
    public void segmentsFillTheBar() throws Exception {
        int total = 0;
        int[][] parts = tracker().segments();
        for (int[] part : parts) {
            assertTrue(part[0] > 0);
            total += part[0];
        }
        assertEquals(1000, total);
        assertEquals(0xFFB45309, parts[1][1]);
    }
}
