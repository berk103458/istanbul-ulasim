package com.berk.istanbululasim.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.drawable.GradientDrawable;
import android.os.Process;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.berk.istanbululasim.R;
import com.berk.istanbululasim.widget.FavoriteWidgetSnapshot.State;

import org.json.JSONException;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;

import java.io.File;
import java.util.Locale;

@RunWith(AndroidJUnit4.class)
public class FavoriteWidgetTest {
    private static final long CAPTURED = 1_800_000_000_000L;
    private static final long EXPIRES = CAPTURED + 600_000L;
    private static final long ARRIVAL = CAPTURED + 420_000L;

    @Rule public TemporaryFolder temp = new TemporaryFolder();

    @Test
    public void remoteViewsUseThePersistedAppearancePalette() {
        Context context = turkishContext();
        SharedPreferences preferences = context.getSharedPreferences("favorite_widget_appearance", Context.MODE_PRIVATE);
        String original = preferences.getString("appearance", null);
        String[] palettes = {"a-light", "a-dark", "b-light", "b-dark"};
        int[] surfaces = {0xfffcfdfd, 0xff111b27, 0xfffaf5e8, 0xff1a2728};
        int[] headingColors = {0xff152132, 0xfff3f7ff, 0xff19343a, 0xfff9efd9};
        try {
            for (int i = 0; i < palettes.length; i++) {
                FavoriteWidgetProvider.setAppearance(context, palettes[i]);
                View view = FavoriteWidgetProvider.render(context, null, CAPTURED)
                        .apply(context, new FrameLayout(context));
                GradientDrawable surface = (GradientDrawable) view.getBackground();
                TextView heading = view.findViewById(R.id.favorite_widget_heading);
                assertEquals(palettes[i], surfaces[i], surface.getColor().getDefaultColor());
                assertEquals(palettes[i], headingColors[i], heading.getCurrentTextColor());
            }
        } finally {
            preferences.edit().putString("appearance", original).apply();
        }
    }

    @Test
    public void validFavoritesShowSavedEstimateAndSchedule() throws Exception {
        FavoriteWidgetSnapshot snapshot = sample(CAPTURED);
        assertEquals(State.ESTIMATE, snapshot.state(snapshot.stop, CAPTURED));
        assertEquals(State.SCHEDULE, snapshot.state(snapshot.line, CAPTURED));

        Context context = turkishContext();
        View view = FavoriteWidgetProvider.render(context, snapshot, CAPTURED)
                .apply(context, new FrameLayout(context));
        assertEquals("Durak · Kadıköy", text(view, R.id.favorite_widget_stop_title));
        assertEquals("Hat · 18K", text(view, R.id.favorite_widget_line_title));
        assertTrue(text(view, R.id.favorite_widget_stop_eta).startsWith("Kayıtlı tahmin · "));
        assertTrue(text(view, R.id.favorite_widget_line_eta).startsWith("Kayıtlı tarife · "));
        assertTrue(text(view, R.id.favorite_widget_timestamp).startsWith("Kayıt zamanı "));
    }

    @Test
    public void staleDataKeepsFavoriteAndHidesTheArrival() throws Exception {
        FavoriteWidgetSnapshot snapshot = sample(CAPTURED);
        assertEquals(State.ESTIMATE, snapshot.state(snapshot.stop, CAPTURED + 240_000L));
        assertEquals(State.STALE, snapshot.state(snapshot.stop, CAPTURED + 240_001L));
        assertEquals(State.SCHEDULE, snapshot.state(snapshot.line, CAPTURED + 240_001L));
        assertEquals(State.STALE, snapshot.state(snapshot.line, ARRIVAL));
        assertEquals(State.STALE, snapshot.state(snapshot.stop, EXPIRES));
        assertEquals(State.STALE, snapshot.state(snapshot.stop, CAPTURED - 1L));
        assertEquals(State.STALE, stateFor("stale", CAPTURED));
        long recapturedAt = CAPTURED + 240_001L;
        FavoriteWidgetSnapshot recaptured = FavoriteWidgetSnapshot.parse(payload(recapturedAt,
                EXPIRES, stop(eta("live", CAPTURED, ARRIVAL, EXPIRES))));
        assertEquals(State.STALE, recaptured.state(recaptured.stop, recapturedAt));

        Context context = turkishContext();
        View view = FavoriteWidgetProvider.render(context, snapshot, EXPIRES)
                .apply(context, new FrameLayout(context));
        assertEquals("Durak · Kadıköy", text(view, R.id.favorite_widget_stop_title));
        assertEquals("Varış bilgisi güncel değil", text(view, R.id.favorite_widget_stop_eta));
        assertEquals(View.VISIBLE, view.findViewById(R.id.favorite_widget_timestamp).getVisibility());
    }

    @Test
    public void etaRequiresAValidObservationAndRespectsTrustMode() throws Exception {
        assertEquals(State.NO_ETA, stateFor("missing", CAPTURED));
        assertEquals(State.NO_ETA, stateFor("rt_feed", CAPTURED));
        assertEquals(State.NO_ETA, stateFor("live", CAPTURED + 1));
        assertEquals(State.NO_ETA, stateFor("live", 0));
        assertEquals(State.OFF_ROUTE, stateFor("off_route", CAPTURED));

        String shortWindow = eta("live", CAPTURED, ARRIVAL, CAPTURED + 5_000L);
        FavoriteWidgetSnapshot snapshot = FavoriteWidgetSnapshot.parse(
                payload(CAPTURED, EXPIRES, stop(shortWindow)));
        assertEquals(State.STALE, snapshot.state(snapshot.stop, CAPTURED + 5_000L));
    }

    @Test
    public void emptyAndMissingSnapshotsClearAReusedRemoteView() throws Exception {
        Context context = turkishContext();
        FavoriteWidgetSnapshot empty = FavoriteWidgetSnapshot.parse(payload(CAPTURED, EXPIRES, ""));
        assertEquals(State.EMPTY, empty.state(empty.stop, EXPIRES));

        View view = FavoriteWidgetProvider.render(context, sample(CAPTURED), CAPTURED)
                .apply(context, new FrameLayout(context));
        FavoriteWidgetProvider.render(context, empty, EXPIRES).reapply(context, view);
        assertEquals(View.GONE, view.findViewById(R.id.favorite_widget_stop).getVisibility());
        assertEquals(View.GONE, view.findViewById(R.id.favorite_widget_line).getVisibility());
        assertEquals(View.VISIBLE, view.findViewById(R.id.favorite_widget_timestamp).getVisibility());
        assertEquals(View.VISIBLE, view.findViewById(R.id.favorite_widget_empty).getVisibility());
        assertEquals("Henüz favori durak veya hat yok.", text(view, R.id.favorite_widget_empty));

        FavoriteWidgetProvider.render(context, null, EXPIRES).reapply(context, view);
        assertEquals(View.GONE, view.findViewById(R.id.favorite_widget_timestamp).getVisibility());
        assertEquals("Favorilerinizi yüklemek için uygulamayı açın.", text(view, R.id.favorite_widget_empty));
    }

    @Test
    public void emptyReplacementPersistsAndRejectsOlderOrInvalidWrites() throws Exception {
        File file = new File(temp.getRoot(), "widget.json");
        FavoriteWidgetStore store = new FavoriteWidgetStore(file);
        long now = System.currentTimeMillis() - 1_000L;
        assertNull(store.read());
        assertTrue(store.replace(samplePayload(now)));
        assertEquals("Kadıköy", store.read().stop.title);
        assertTrue(store.replace(payload(now + 1, now + 60_000L, "")));
        assertFalse(store.replace(samplePayload(now)));
        assertThrows(JSONException.class, () -> store.replace("{\"version\":2}"));
        assertThrows(JSONException.class, () -> store.replace(samplePayload(now) + " true"));
        FavoriteWidgetSnapshot snapshot = new FavoriteWidgetStore(file).read();
        assertEquals(now + 1, snapshot.capturedAtMs);
        assertNull(snapshot.stop);
        assertNull(snapshot.line);
    }

    @Test
    public void snapshotSurvivesProcessRestart() throws Exception {
        // Run this method with widgetRestart=write, force-stop the target, then run with =read.
        String phase = InstrumentationRegistry.getArguments().getString("widgetRestart");
        assumeTrue(phase != null);
        File path = new File(appContext().getNoBackupFilesDir(), "favorite-widget-restart-test.json");
        FavoriteWidgetStore store = new FavoriteWidgetStore(path);
        int pid = Process.myPid();
        if ("write".equals(phase)) {
            long now = System.currentTimeMillis();
            long expires = now + 600_000L;
            assertTrue(store.replace(payload(now, expires,
                    stop(eta("live", now, now + 420_000L, expires))
                            + ",{\"kind\":\"line\",\"provider\":\"iett\",\"id\":\"18K\",\"title\":\""
                            + pid + "\"}")));
        } else {
            assertEquals("read", phase);
            FavoriteWidgetSnapshot snapshot = store.read();
            assertTrue("Expected a persisted snapshot from the writer", snapshot != null);
            int writerPid = Integer.parseInt(snapshot.line.title);
            assertNotEquals(writerPid, pid);
            assertEquals("Kadıköy", snapshot.stop.title);
            assertEquals(snapshot.capturedAtMs + 420_000L, snapshot.stop.arrivalAtMs());
            assertEquals(State.ESTIMATE, snapshot.state(snapshot.stop, snapshot.capturedAtMs));
            assertEquals(State.NO_ETA, snapshot.state(snapshot.line, snapshot.capturedAtMs));
            assertTrue(path.delete());
        }
    }

    private static State stateFor(String mode, long observed) throws JSONException {
        FavoriteWidgetSnapshot snapshot = FavoriteWidgetSnapshot.parse(payload(CAPTURED, EXPIRES,
                stop(eta(mode, observed, ARRIVAL, EXPIRES))));
        return snapshot.state(snapshot.stop, CAPTURED);
    }

    private static FavoriteWidgetSnapshot sample(long captured) throws JSONException {
        return FavoriteWidgetSnapshot.parse(samplePayload(captured));
    }

    private static String samplePayload(long captured) {
        long expiry = captured + 600_000L;
        long arrival = captured + 420_000L;
        return payload(captured, expiry, stop(eta("live", captured, arrival, expiry))
                + ",{\"kind\":\"line\",\"provider\":\"iett\",\"id\":\"18K\",\"direction\":\"outbound\","
                + "\"title\":\"18K\",\"eta\":" + eta("schedule", captured, arrival, expiry) + "}");
    }

    private static String payload(long captured, long expiry, String favorites) {
        return "{\"version\":1,\"capturedAtMs\":" + captured + ",\"validUntilMs\":" + expiry
                + ",\"favorites\":[" + favorites + "]}";
    }

    private static String stop(String eta) {
        return "{\"kind\":\"stop\",\"provider\":\"iett\",\"id\":\"42\",\"title\":\"Kadıköy\",\"eta\":" + eta + "}";
    }

    private static String eta(String mode, long observed, long arrival, long expiry) {
        return "{\"mode\":\"" + mode + "\",\"source\":\"iett\",\"observedAtMs\":" + observed
                + ",\"arrivalAtMs\":" + arrival + ",\"validUntilMs\":" + expiry + "}";
    }

    private static Context appContext() {
        return InstrumentationRegistry.getInstrumentation().getTargetContext();
    }

    private static Context turkishContext() {
        Configuration config = new Configuration(appContext().getResources().getConfiguration());
        config.setLocale(Locale.forLanguageTag("tr-TR"));
        return appContext().createConfigurationContext(config);
    }

    private static String text(View view, int id) {
        return ((TextView) view.findViewById(id)).getText().toString();
    }
}
