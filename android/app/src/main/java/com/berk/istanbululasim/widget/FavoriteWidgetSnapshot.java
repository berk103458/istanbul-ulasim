package com.berk.istanbululasim.widget;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Version 1 is a complete replacement of the app's ordered favorites, including an empty list.
 * All times are Unix epoch milliseconds. The app supplies a normalized PR #5 ETA mode
 * (describeEtaTrust) and the original observation time. Re-saving favorites must preserve
 * the ETA's observation and expiry times. Unknown or malformed ETA data leaves the favorite visible.
 */
final class FavoriteWidgetSnapshot {
    static final int MAX_BYTES = 256 * 1024;
    private static final long GPS_MAX_AGE_MS = 240_000L;

    enum State { EMPTY, STALE, NO_ETA, ESTIMATE, SCHEDULE, OFF_ROUTE }

    final long capturedAtMs;
    private final long validUntilMs;
    final Favorite stop;
    final Favorite line;

    private FavoriteWidgetSnapshot(long capturedAtMs, long validUntilMs, Favorite stop, Favorite line) {
        this.capturedAtMs = capturedAtMs;
        this.validUntilMs = validUntilMs;
        this.stop = stop;
        this.line = line;
    }

    // Each favorite has kind (stop/line), provider, id, optional direction, title and optional eta.
    // An ETA has source, mode, observedAtMs, arrivalAtMs and validUntilMs.
    static FavoriteWidgetSnapshot parse(String json) throws JSONException {
        JSONTokener tokens = new JSONTokener(json);
        Object root = tokens.nextValue();
        if (!(root instanceof JSONObject) || tokens.nextClean() != '\0') {
            throw new JSONException("Expected a widget snapshot object");
        }
        JSONObject value = (JSONObject) root;
        if (integer(value, "version") != 1) {
            throw new JSONException("Unsupported widget snapshot version");
        }
        long capturedAt = positiveTime(value, "capturedAtMs");
        long validUntil = positiveTime(value, "validUntilMs");
        if (validUntil <= capturedAt) {
            throw new JSONException("Invalid snapshot time window");
        }

        JSONArray favorites = value.getJSONArray("favorites");
        Set<FavoriteKey> keys = new HashSet<>();
        Favorite stop = null;
        Favorite line = null;
        for (int i = 0; i < favorites.length(); i++) {
            JSONObject item = favorites.getJSONObject(i);
            String kind = requiredText(item, "kind");
            if (!kind.equals("stop") && !kind.equals("line")) {
                throw new JSONException("Unknown favorite kind");
            }
            String direction = item.isNull("direction") ? "" : requiredText(item, "direction");
            FavoriteKey key = new FavoriteKey(kind, requiredText(item, "provider"),
                    requiredText(item, "id"), direction);
            Favorite favorite = new Favorite(requiredText(item, "title"),
                    parseEta(item.optJSONObject("eta"), capturedAt),
                    Timetable.parse(item.optJSONObject("schedule")));
            if (!keys.add(key)) {
                throw new JSONException("Duplicate favorite identity");
            }
            if (kind.equals("stop") && stop == null) stop = favorite;
            if (kind.equals("line") && line == null) line = favorite;
        }
        return new FavoriteWidgetSnapshot(capturedAt, validUntil, stop, line);
    }

    State state(Favorite favorite, long nowMs) {
        if (favorite == null) return State.EMPTY;
        if (nowMs < capturedAtMs || nowMs >= validUntilMs) return State.STALE;
        Eta eta = favorite.eta;
        if (eta == null) return State.NO_ETA;
        if (eta.mode.equals("stale") || nowMs >= eta.validUntilMs || nowMs >= eta.arrivalAtMs) {
            return State.STALE;
        }
        if (eta.mode.equals("schedule")) return State.SCHEDULE;
        if (nowMs - eta.observedAtMs > GPS_MAX_AGE_MS) return State.STALE;
        return eta.mode.equals("off_route") ? State.OFF_ROUTE : State.ESTIMATE;
    }

    private static Eta parseEta(JSONObject eta, long capturedAtMs) {
        if (eta == null) return null;
        try {
            String mode = requiredText(eta, "mode");
            switch (mode) {
                case "live":
                case "delayed":
                case "terminal":
                case "schedule":
                case "off_route":
                case "stale":
                    break;
                default:
                    // "missing" and "rt_feed" do not have the verified observation this widget needs.
                    return null;
            }
            requiredText(eta, "source");
            long observedAt = positiveTime(eta, "observedAtMs");
            long arrivalAt = positiveTime(eta, "arrivalAtMs");
            long validUntil = positiveTime(eta, "validUntilMs");
            if (observedAt > capturedAtMs || arrivalAt <= observedAt || validUntil <= observedAt) {
                return null;
            }
            return new Eta(mode, observedAt, arrivalAt, validUntil);
        } catch (JSONException invalidEta) {
            return null;
        }
    }

    private static String requiredText(JSONObject value, String name) throws JSONException {
        Object field = value.get(name);
        if (!(field instanceof String) || ((String) field).trim().isEmpty()) {
            throw new JSONException("Expected non-empty text for " + name);
        }
        return ((String) field).trim();
    }

    private static long positiveTime(JSONObject value, String name) throws JSONException {
        long time = integer(value, name);
        if (time <= 0) throw new JSONException("Expected positive timestamp for " + name);
        return time;
    }

    private static long integer(JSONObject value, String name) throws JSONException {
        Object field = value.get(name);
        if (!(field instanceof Integer) && !(field instanceof Long)) {
            throw new JSONException("Expected integer for " + name);
        }
        return ((Number) field).longValue();
    }

    /** A scheduled departure of one line at the favorite stop. */
    record Departure(String line, long atMs) {}

    /**
     * Upcoming timetable departures for several days, sorted by time. It outlives the snapshot window:
     * the widget can advance by itself while the app stays closed. Malformed data is ignored.
     */
    static final class Timetable {
        private final long baseMs;
        private final String[] lines;
        private final int[] minutes;
        private final int[] lineIndexes;

        private Timetable(long baseMs, String[] lines, int[] minutes, int[] lineIndexes) {
            this.baseMs = baseMs;
            this.lines = lines;
            this.minutes = minutes;
            this.lineIndexes = lineIndexes;
        }

        static Timetable parse(JSONObject value) {
            if (value == null) return null;
            try {
                long baseMs = positiveTime(value, "baseMs");
                JSONArray names = value.getJSONArray("lines");
                JSONArray items = value.getJSONArray("items");
                String[] lines = new String[names.length()];
                for (int i = 0; i < lines.length; i++) lines[i] = names.getString(i);
                int[] minutes = new int[items.length()];
                int[] lineIndexes = new int[items.length()];
                for (int i = 0; i < minutes.length; i++) {
                    JSONArray item = items.getJSONArray(i);
                    minutes[i] = item.getInt(0);
                    lineIndexes[i] = item.getInt(1);
                    if (lineIndexes[i] < 0 || lineIndexes[i] >= lines.length
                            || (i > 0 && minutes[i] < minutes[i - 1])) return null;
                }
                return minutes.length == 0 ? null : new Timetable(baseMs, lines, minutes, lineIndexes);
            } catch (JSONException malformed) {
                return null;
            }
        }

        /** The next departures after nowMs, at most count. Each line appears once. */
        List<Departure> next(long nowMs, int count) {
            List<Departure> result = new ArrayList<>();
            Set<Integer> seen = new HashSet<>();
            for (int i = 0; i < minutes.length && result.size() < count; i++) {
                long atMs = baseMs + minutes[i] * 60_000L;
                if (atMs > nowMs && seen.add(lineIndexes[i])) {
                    result.add(new Departure(lines[lineIndexes[i]], atMs));
                }
            }
            return result;
        }
    }

    private record FavoriteKey(String kind, String provider, String id, String direction) {}

    static final class Favorite {
        final String title;
        private final Eta eta;
        final Timetable timetable;

        private Favorite(String title, Eta eta, Timetable timetable) {
            this.title = title;
            this.eta = eta;
            this.timetable = timetable;
        }

        long arrivalAtMs() {
            return eta.arrivalAtMs;
        }
    }

    private static final class Eta {
        final String mode;
        final long observedAtMs;
        final long arrivalAtMs;
        final long validUntilMs;

        Eta(String mode, long observedAtMs, long arrivalAtMs, long validUntilMs) {
            this.mode = mode;
            this.observedAtMs = observedAtMs;
            this.arrivalAtMs = arrivalAtMs;
            this.validUntilMs = validUntilMs;
        }
    }
}
