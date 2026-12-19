package com.berk.istanbululasim;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Android implementation of src/engines/journeyEngine.js. All times use elapsed realtime.
final class JourneyTracker {
    private static final long MAX_FIX_AGE_MS = 45_000;
    private static final double MAX_ACCURACY_M = 100;
    private static final long STEP_FIX_AGE_MS = 30_000;
    private static final double CORRIDOR_M = 120;
    private static final double MATCH_TOLERANCE_M = 15;
    private static final double ARRIVAL_RADIUS_M = 40;
    private static final double ALERT_DISTANCE_M = 300;
    // Yürüyüş: sokak düz çizgiyi izlemez; varış durağa kuş uçuşu mesafeden anlaşılır.
    private static final double WALK_CORRIDOR_M = 800;
    private static final double WALK_ARRIVAL_M = 50;
    private static final double WALK_ARRIVAL_ACCURACY_M = 75;
    // Bir durağın bu kadar yakınındaysan "o duraktasın" sayılır (sıradaki durak bir sonraki olur).
    private static final double AT_STOP_M = 35;
    // İlk duraktan bu kadar ilerlemişsen araca binmişsin demektir ("Bindim"e basmasan da).
    private static final double AUTO_BOARD_M = 150;
    // Durağa uğramadan "bindi" denmesi için araç hızı gerekir: durağın ilerisinden geriye yürüyen binmiş değildir.
    private static final double AUTO_BOARD_KMH = 15;
    // Sokakta bundan çok yol varsa kuş uçuşu yakın olan durağa (duvar, ray arkası) varılmış sayılmaz.
    private static final double WALK_ARRIVAL_PATH_M = 150;

    private record Stop(double lat, double lon, JSONObject json) {
        Stop(JSONObject input) throws JSONException {
            this(number(input, "lat"), number(input, "lon"), new JSONObject());
            if (!validCoordinates(lat, lon)) throw new JSONException("Invalid stop coordinates");
            json.put("lat", lat).put("lon", lon)
                .put("id", input.opt("id") == null ? JSONObject.NULL : input.opt("id"))
                .put("name", input.opt("name") == null ? JSONObject.NULL : input.opt("name"));
        }
    }

    private static final class Leg {
        final String kind;
        final Stop[] stops;
        final int end;
        final double[] distances;
        final double[] lengths;
        final double[] durations;
        final String line;
        final int color;
        WalkGuide guide;

        Leg(JSONObject input) throws JSONException {
            line = input.optString("line", "");
            color = parseColor(input.optString("color", ""));
            kind = input.getString("kind");
            JSONArray points = input.getJSONArray("stops");
            if ((!kind.equals("transit") && !kind.equals("walk")) || points.length() < 2) {
                throw new JSONException("Expected a transit or walk leg with at least two ordered stops");
            }
            stops = new Stop[points.length()];
            end = stops.length - 1;
            distances = new double[stops.length];
            lengths = new double[end];
            for (int i = 0; i <= end; i++) {
                stops[i] = new Stop(points.getJSONObject(i));
                if (i == 0) continue;
                Stop from = stops[i - 1];
                Stop to = stops[i];
                double length = distance(from.lat, from.lon, to.lat, to.lon);
                if (length <= 0) throw new JSONException("Adjacent stops must have distinct coordinates");
                lengths[i - 1] = length;
                distances[i] = distances[i - 1] + length;
            }
            JSONArray times = input.isNull("segmentDurationsMs") ? null : input.getJSONArray("segmentDurationsMs");
            durations = times == null ? null : new double[end];
            if (times == null) return;
            if (times.length() != end) throw new JSONException("Expected one duration per segment");
            for (int i = 0; i < end; i++) {
                durations[i] = number(times.get(i));
                if (durations[i] <= 0) throw new JSONException("Segment durations must be positive");
            }
        }

        /** Bildirim çubuğundaki payı: süre biliniyorsa süre, yoksa yürüme/araç hızıyla mesafe. */
        double weight() {
            if (durations != null) return java.util.Arrays.stream(durations).sum();
            return distances[end] / (kind.equals("walk") ? 1.0 : 6.0) * 1000;
        }

        double distanceAt(double progress) {
            int index = (int) progress;
            return distances[index] + (index == end ? 0 : (progress - index) * lengths[index]);
        }

        double corridor() {
            return kind.equals("walk") ? WALK_CORRIDOR_M : CORRIDOR_M;
        }

        /** Bulunulan ya da en son geçilen durağın sırası; durağa AT_STOP_M kadar yakınsa o durak. */
        int stopAt(double progress) {
            double d = distanceAt(progress);
            int k = 0;
            for (int i = 0; i <= end; i++) if (distances[i] <= d + AT_STOP_M) k = i;
            return k;
        }

        boolean nearStop(double progress, int k) {
            return Math.abs(distances[k] - distanceAt(progress)) <= AT_STOP_M;
        }

        double match(double lat, double lon, double confirmed) {
            double[] gaps = new double[end];
            double[] fractions = new double[end];
            double nearest = corridor();
            for (int i = 0; i < end; i++) {
                Stop from = stops[i];
                Stop to = stops[i + 1];
                double scale = Math.cos(Math.toRadians((from.lat + to.lat) / 2));
                double x = (to.lon - from.lon) * scale;
                double y = to.lat - from.lat;
                double t = (((lon - from.lon) * scale) * x + (lat - from.lat) * y) / (x * x + y * y);
                double fraction = Math.max(0, Math.min(1, t));
                fractions[i] = fraction;
                gaps[i] = distance(lat, lon, from.lat + fraction * (to.lat - from.lat),
                    from.lon + fraction * (to.lon - from.lon));
                nearest = Math.min(nearest, gaps[i]);
            }
            double limit = Math.min(corridor(), nearest + MATCH_TOLERANCE_M);
            double bestChange = Double.POSITIVE_INFINITY;
            double best = Double.NaN;
            double confirmedDistance = distanceAt(confirmed);
            for (int i = 0; i < end; i++) {
                if (gaps[i] > limit) continue;
                double change = Math.abs(distances[i] + fractions[i] * lengths[i] - confirmedDistance);
                if (change < bestChange) {
                    best = i + fractions[i];
                    bestChange = change;
                }
            }
            return best;
        }

        double estimate(double progress, long age) {
            double elapsed = age;
            for (int i = (int) progress; i < end; i++) {
                double remaining = (i + 1 - progress) * durations[i];
                if (elapsed < remaining) return Math.min(end, progress + elapsed / durations[i]);
                elapsed -= remaining;
                progress = i + 1;
            }
            return end;
        }
    }

    private final Leg[] legs;
    private final int alertStops;
    private long startedAt;
    private long lastTimestamp = -1;
    private long fixTimestamp = -1;
    private boolean onRoute;
    private double confirmed = Double.NaN;
    private int legIndex;
    private boolean alerted;
    private String status = "active";
    private String reason;
    private final java.util.TreeSet<Integer> boarded = new java.util.TreeSet<>();
    // "Bindim" sonrası henüz GPS eşleşmesi yok: ilerleme tarifeden tahmin edilir.
    private boolean fromBoard;
    private long boardedAt = -1;
    private double lastLat = Double.NaN;
    private double lastLon = Double.NaN;
    private double lastAccuracy = Double.NaN;
    private double lastSpeedKmh = Double.NaN;
    private long lastFixAt = -1;
    private double walkedBefore;
    private double walkStart = Double.NaN;

    JourneyTracker(JSONArray input, Object alertStops) throws JSONException {
        double count = number(alertStops);
        if (count != 1 && count != 2) throw new JSONException("alertStops must be 1 or 2");
        this.alertStops = (int) count;
        if (input == null || input.length() == 0) throw new JSONException("Expected at least one journey leg");
        legs = new Leg[input.length()];
        for (int i = 0; i < legs.length; i++) legs[i] = new Leg(input.getJSONObject(i));
    }

    void start(long now) {
        startedAt = now;
    }

    JSONObject position(double lat, double lon, long timestamp, double accuracy, long now) throws JSONException {
        return position(lat, lon, timestamp, accuracy, Double.NaN, now);
    }

    JSONObject position(double lat, double lon, long timestamp, double accuracy, double speedKmh, long now)
        throws JSONException {
        if (!validCoordinates(lat, lon) || timestamp <= lastTimestamp || timestamp < startedAt ||
            timestamp > now || now - timestamp > MAX_FIX_AGE_MS || !Double.isFinite(accuracy) ||
            accuracy < 0 || accuracy > MAX_ACCURACY_M) return tick(now);
        lastTimestamp = timestamp;
        fixTimestamp = timestamp;
        lastLat = lat;
        lastLon = lon;
        lastAccuracy = accuracy;
        lastSpeedKmh = speedKmh;
        lastFixAt = timestamp;
        Leg leg = legs[legIndex];
        if (leg.kind.equals("walk")) {
            if (leg.guide != null) leg.guide.position(lat, lon, accuracy, timestamp);
            else if (Double.isNaN(walkStart)) walkStart = straight(leg);
        }
        // Yürürken (Bindim'e basmadan) sonraki hatta binmişsen takip o hatta geçer.
        if (leg.kind.equals("walk") && legIndex + 1 < legs.length && legs[legIndex + 1].kind.equals("transit")) {
            Leg next = legs[legIndex + 1];
            double onNext = next.match(lat, lon, 0);
            if (speedKmh >= AUTO_BOARD_KMH && !Double.isNaN(onNext) && next.distanceAt(onNext) >= AUTO_BOARD_M) {
                legIndex++;
                leg = next;
                confirmed = onNext;
                alerted = false;
                fromBoard = false;
                boarded.add(legIndex);
            }
        }
        double matched = leg.match(lat, lon, Double.isNaN(confirmed) ? 0 : confirmed);
        onRoute = !Double.isNaN(matched);
        if (!onRoute) {
            // Bindim işaretinden sonra GPS henüz hatta oturmadıysa tahmin sürer.
            if (fromBoard) {
                onRoute = true;
                fixTimestamp = boardedAt;
            }
            return tick(now);
        }
        fromBoard = false;
        confirmed = Double.isNaN(confirmed) ? matched : Math.max(confirmed, matched);
        if (leg.kind.equals("transit") && leg.distanceAt(confirmed) >= AUTO_BOARD_M) boarded.add(legIndex);
        Stop destination = leg.stops[leg.end];
        double toDestination = distance(lat, lon, destination.lat, destination.lon);
        if (leg.kind.equals("walk")) {
            // Yürüyüşte yol düz çizgi değildir: durağa yaklaştıysan vardın.
            if (toDestination > WALK_ARRIVAL_M || accuracy > WALK_ARRIVAL_ACCURACY_M ||
                (leg.guide != null && leg.guide.remaining() > WALK_ARRIVAL_PATH_M)) return tick(now);
        } else {
            double arrivalDistance = Math.min(ARRIVAL_RADIUS_M, leg.lengths[leg.end - 1] / 2);
            if (leg.distances[leg.end] - leg.distanceAt(matched) > arrivalDistance ||
                toDestination > ARRIVAL_RADIUS_M || accuracy > ARRIVAL_RADIUS_M) return tick(now);
        }

        confirmed = leg.end;
        Object alarm = tick(now).get("alarm");
        if (legIndex + 1 == legs.length) {
            status = "completed";
        } else {
            legIndex++;
            walkedBefore = 0;
            walkStart = Double.NaN;
            fixTimestamp = -1;
            fromBoard = false;
            confirmed = Double.NaN;
            alerted = false;
        }
        return snapshot(now).put("alarm", alarm);
    }

    /**
     * Kullanıcı bu toplu taşıma bacağına bindiğini işaretledi: takip o bacağın ilk durağından sürer.
     * GPS eşleşmesi gelene kadar ilerleme tarifedeki süreyle tahmin edilir.
     */
    JSONObject board(int index, long now) throws JSONException {
        if (!status.equals("active") || index < 0 || index >= legs.length || !legs[index].kind.equals("transit")) {
            throw new JSONException("invalid-leg");
        }
        legIndex = index;
        confirmed = 0;
        onRoute = true;
        fixTimestamp = now;
        alerted = false;
        fromBoard = true;
        boardedAt = now;
        boarded.add(index);
        return tick(now);
    }

    /** Yürüme bacağının sokak çizgisi; yeni çizgi geldiğinde yürünen mesafe kaybolmaz. */
    void setWalk(int index, WalkGuide guide) throws JSONException {
        if (index < 0 || index >= legs.length || !legs[index].kind.equals("walk")) throw new JSONException("invalid-leg");
        Leg leg = legs[index];
        if (index == legIndex) {
            if (leg.guide != null) walkedBefore += leg.guide.doneMetres();
            if (lastFixAt >= 0) guide.position(lastLat, lastLon, lastAccuracy, lastFixAt);
        }
        leg.guide = guide;
    }

    private double straight(Leg leg) {
        Stop to = leg.stops[leg.end];
        return distance(lastLat, lastLon, to.lat, to.lon);
    }

    private JSONObject walkJson(Leg leg) throws JSONException {
        if (leg.guide != null) return leg.guide.json(lastLat, lastLon, walkedBefore).put("exact", true);
        // Sokak çizgisi yok (internet yok): kuş uçuşu yön ve sokak payı eklenmiş mesafe.
        double left = straight(leg);
        Stop to = leg.stops[leg.end];
        return new JSONObject().put("doneM", Double.isNaN(walkStart) ? 0 : Math.round(Math.max(0, walkStart - left)))
            .put("offPath", false).put("exact", false).put("remainingM", Math.round(left * 1.3)).put("turn", JSONObject.NULL)
            .put("bearing", Math.round(WalkGuide.bearing(new double[] { lastLat, lastLon }, new double[] { to.lat, to.lon })));
    }

    /** Yürüyüşte adım; son ölçüm eskiyse (GPS yok) ilerletilmez. */
    boolean step(long now) {
        Leg leg = legs[legIndex];
        return status.equals("active") && leg.kind.equals("walk") && leg.guide != null && lastFixAt >= 0 &&
            now - lastFixAt <= STEP_FIX_AGE_MS && leg.guide.step(now);
    }

    boolean isWalking() {
        return status.equals("active") && legs[legIndex].kind.equals("walk");
    }

    int legCount() {
        return legs.length;
    }

    boolean isTransit(int index) {
        return index < legs.length && legs[index].kind.equals("transit");
    }

    String line(int index) {
        return legs[index].line;
    }

    boolean isBoarded(int index) {
        return boarded.contains(index);
    }

    String boardingStop(int index) {
        JSONObject first = legs[index].stops[0].json;
        return first.isNull("name") ? "" : first.optString("name", "");
    }

    /** Kilit ekranı çubuğu: bacak başına { uzunluk, renk (yürüyüşte 0) }, toplam 1000. */
    int[][] segments() {
        double sum = 0;
        for (Leg leg : legs) sum += leg.weight();
        int[][] out = new int[legs.length][];
        int used = 0;
        for (int i = 0; i < legs.length; i++) {
            int length = i == legs.length - 1 ? 1000 - used : (int) Math.round(legs[i].weight() / sum * 1000);
            length = Math.max(1, Math.min(length, 1000 - used - (legs.length - 1 - i)));
            used += length;
            out[i] = new int[] { length, legs[i].kind.equals("walk") ? 0 : legs[i].color };
        }
        return out;
    }

    /** Tüm yolculuğun ilerlemesi, 0-1000. */
    int overall(JSONObject state) {
        if (status.equals("completed")) return 1000;
        int[][] parts = segments();
        double before = 0;
        for (int i = 0; i < legIndex; i++) before += parts[i][0];
        JSONObject detail = state.optJSONObject("progress");
        JSONObject walk = detail == null ? null : detail.optJSONObject("walk");
        double fraction = 0;
        if (walk != null) {
            double done = walk.optDouble("doneM", 0);
            double left = walk.optDouble("remainingM", 0);
            fraction = done + left > 0 ? done / (done + left) : 0;
        } else if (detail != null && detail.has("progressValue")) {
            Leg leg = legs[legIndex];
            fraction = leg.distanceAt(detail.optDouble("progressValue")) / leg.distances[leg.end];
        }
        return (int) Math.round(before + Math.max(0, Math.min(1, fraction)) * parts[legIndex][0]);
    }

    JSONObject tick(long now) throws JSONException {
        JSONObject state = snapshot(now);
        JSONObject progress = state.optJSONObject("progress");
        if (progress == null || alerted || !legs[legIndex].kind.equals("transit") ||
            progress.isNull("remainingStops")) return state;
        if (progress.getInt("remainingStops") > alertStops &&
            progress.getDouble("remainingMeters") > ALERT_DISTANCE_M) return state;
        alerted = true;
        return state.put("alarm", new JSONObject().put("type", "alight").put("legIndex", legIndex)
            .put("destination", progress.get("destination")).put("source", progress.get("source")));
    }

    JSONObject finish(String status, String reason) throws JSONException {
        this.status = status;
        this.reason = reason;
        return snapshot(0);
    }

    JSONObject snapshot(long now) throws JSONException {
        JSONObject state = new JSONObject().put("status", status).put("gpsStatus", JSONObject.NULL)
            .put("gpsAgeMs", JSONObject.NULL).put("progress", JSONObject.NULL).put("alarm", JSONObject.NULL);
        if (reason != null) state.put("reason", reason);
        state.put("boardedLegs", new org.json.JSONArray(boarded));
        if (!status.equals("active")) return state;
        Leg leg = legs[legIndex];
        String source = "unavailable";
        double progress = Double.NaN;
        state.put("gpsStatus", "waiting");
        if (fixTimestamp >= 0) {
            long age = now - fixTimestamp;
            state.put("gpsAgeMs", age);
            if (age > MAX_FIX_AGE_MS) {
                state.put("gpsStatus", "stale");
                if (onRoute && leg.durations != null) {
                    progress = leg.estimate(confirmed, age);
                    source = "estimated";
                }
            } else if (fromBoard) {
                state.put("gpsStatus", "waiting");
                progress = leg.durations != null ? leg.estimate(confirmed, age) : confirmed;
                source = "estimated";
            } else {
                state.put("gpsStatus", onRoute ? "fresh" : "off-route");
                if (onRoute) {
                    progress = confirmed;
                    source = "gps";
                }
            }
        }
        JSONObject detail = new JSONObject().put("legIndex", legIndex).put("legKind", leg.kind)
            .put("destination", leg.stops[leg.end].json).put("source", source)
            .put("confirmedStopIndex", Double.isNaN(confirmed) ? JSONObject.NULL : (int) confirmed)
            .put("nextStop", JSONObject.NULL).put("remainingStops", JSONObject.NULL).put("remainingMeters", JSONObject.NULL);
        if (!Double.isNaN(progress)) {
            int k = leg.stopAt(progress);
            boolean at = leg.nearStop(progress, k);
            detail.put("atStop", at ? new JSONObject(leg.stops[k].json.toString()).put("index", k) : JSONObject.NULL);
            if (k < leg.end) detail.put("nextStop", leg.stops[k + 1].json);
            detail.put("remainingStops", leg.end - k)
                .put("remainingMeters", Math.max(0, leg.distances[leg.end] - leg.distanceAt(progress)))
                .put("progressValue", progress)
                .put("stopIndex", k);
        }
        if (lastFixAt >= 0) {
            JSONObject pos = new JSONObject().put("lat", lastLat).put("lon", lastLon).put("ageMs", Math.max(0, now - lastFixAt));
            if (Double.isFinite(lastAccuracy)) pos.put("accuracy", lastAccuracy);
            if (Double.isFinite(lastSpeedKmh)) pos.put("speedKmh", lastSpeedKmh);
            state.put("position", pos);
            if (leg.kind.equals("walk")) detail.put("walk", walkJson(leg));
        }
        return state.put("progress", detail);
    }

    // The first time an estimate can meet either of the two alarm thresholds.
    long estimatedAlarmAt() {
        Leg leg = legs[legIndex];
        if (alerted || !onRoute || fixTimestamp < 0 || leg.durations == null || !leg.kind.equals("transit")) return -1;
        double targetDistance = Math.min(leg.distances[Math.max(0, leg.end - alertStops)],
            leg.distances[leg.end] - ALERT_DISTANCE_M);
        double duration = 0;
        for (int i = (int) confirmed; i < leg.end; i++) {
            double targetFraction = Math.min(1, (targetDistance - leg.distances[i]) / leg.lengths[i]);
            double startFraction = Math.max(0, confirmed - i);
            duration += Math.max(0, targetFraction - startFraction) * leg.durations[i];
            if (targetFraction < 1) break;
        }
        double deadline = fixTimestamp + Math.max(MAX_FIX_AGE_MS + 1, Math.ceil(duration) + 1);
        return Double.isFinite(deadline) && deadline < Long.MAX_VALUE ? (long) deadline : -1;
    }

    private static int parseColor(String hex) {
        return hex.matches("#[0-9a-fA-F]{6}") ? 0xFF000000 | Integer.parseInt(hex.substring(1), 16) : 0xFF0A56E0;
    }

    private static boolean validCoordinates(double lat, double lon) {
        return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    }

    private static double number(JSONObject json, String key) throws JSONException {
        return number(json.get(key));
    }

    private static double number(Object value) throws JSONException {
        if (value instanceof Number n && Double.isFinite(n.doubleValue())) return n.doubleValue();
        throw new JSONException("Expected a finite number");
    }

    private static double distance(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.sin(Math.toRadians(lat2 - lat1) / 2);
        double dLon = Math.sin(Math.toRadians(lon2 - lon1) / 2);
        double h = dLat * dLat + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * dLon * dLon;
        return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
    }
}
