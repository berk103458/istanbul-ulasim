package com.berk.istanbululasim;

import org.json.JSONObject;

/** Takip durumundan kilit ekranı bildiriminin metni. Ekranla aynı kurallar: src/engines/walkGuide.js. */
final class JourneyText {
    interface Strings {
        String get(int id, Object... args);
    }

    /** Beklenen aracın son bilinen varışı; zaman `elapsedRealtime` cinsinden. */
    record Arrival(int legIndex, String line, long at, int stops, boolean live, long setAt) {
        // Canlı bilgi bu süre yenilenmezse "N durak uzakta" yazılmaz.
        private static final long LIVE_MS = 120_000;

        boolean fresh(long now) {
            return live && now - setAt <= LIVE_MS;
        }
    }

    enum Icon { ARROW, WALK, VEHICLE }

    record View(String title, String text, String chip, Icon icon, int angle, boolean canBoard) {}

    private JourneyText() {}

    static View of(JSONObject state, JourneyTracker tracker, Arrival arrival, long now, Strings s) {
        JSONObject p = state.optJSONObject("progress");
        if (p == null) {
            return new View(s.get(R.string.journey_tracking_title), s.get(R.string.journey_tracking_text), null, Icon.WALK, 0, false);
        }
        int leg = p.optInt("legIndex");
        // Araca gitmeyen yürüyüş: varış ya da ara durak.
        boolean last = !tracker.isTransit(leg + 1);
        boolean walking = "walk".equals(p.optString("legKind"));
        JSONObject destination = p.optJSONObject("destination");
        String name = destination == null || destination.isNull("name") ? "" : destination.optString("name").trim();
        // Varışın ya da ara durağın adı ev adresi olabilir: kilit ekranında adı yazılmaz.
        String stop = (walking && last) || name.isEmpty() ? s.get(R.string.journey_destination) : name;
        if (walking && "stale".equals(state.optString("gpsStatus"))) {
            return new View(s.get(R.string.journey_waiting_gps), s.get(R.string.journey_walk_to, stop), null, Icon.WALK, 0, false);
        }
        if (walking) return walk(p, stop, last, arrival != null && arrival.legIndex == leg + 1 ? arrival : null, now, s);

        String line = tracker.line(leg);
        boolean boarded = tracker.isBoarded(leg);
        if ("off-route".equals(state.optString("gpsStatus")) && boarded) {
            return new View(s.get(R.string.journey_off_route), s.get(R.string.journey_off_route_text), null, Icon.VEHICLE, 0, false);
        }
        if (!boarded && p.optInt("stopIndex", 0) == 0) return boarding(tracker.boardingStop(leg), line,
            arrival != null && arrival.legIndex == leg ? arrival : null, now, s);
        if (p.isNull("remainingStops")) {
            return new View(s.get(R.string.journey_waiting_gps), s.get(R.string.journey_alarm_at, stop), null, Icon.VEHICLE, 0, false);
        }
        int left = p.optInt("remainingStops");
        String title = left <= 0 ? s.get(R.string.journey_alight_now)
            : left == 1 ? s.get(R.string.journey_alight_next) : s.get(R.string.journey_alight_in, left);
        StringBuilder text = new StringBuilder();
        if (!line.isEmpty()) text.append(line).append(" · ");
        text.append(s.get(R.string.journey_alarm_at, stop));
        JSONObject next = p.optJSONObject("nextStop");
        if (left > 1 && next != null && !next.isNull("name")) {
            text.append(" · ").append(s.get(R.string.journey_next_stop, next.optString("name")));
        }
        return new View(title, text.toString(), left <= 0 ? null : s.get(R.string.journey_stops_chip, left), Icon.VEHICLE, 0, false);
    }

    private static View boarding(String from, String line, Arrival arrival, long now, Strings s) {
        StringBuilder text = new StringBuilder(s.get(R.string.journey_wait_at, from));
        if (arrival != null && arrival.fresh(now) && arrival.stops > 0) {
            text.append(" · ").append(s.get(R.string.journey_stops_away, arrival.stops));
        }
        String chip = arrival == null || arrival.at < now ? null : s.get(R.string.journey_min, minutes(arrival.at - now));
        return new View(wait(line, arrival, now, s), text.toString(), chip, Icon.VEHICLE, 0, true);
    }

    private static View walk(JSONObject p, String stop, boolean last, Arrival arrival, long now, Strings s) {
        JSONObject w = p.optJSONObject("walk");
        if (w == null) {
            return new View(s.get(R.string.journey_walk_to, stop), s.get(R.string.journey_waiting_gps), null, Icon.WALK, 0, false);
        }
        long left = w.optLong("remainingM");
        JSONObject turn = w.optJSONObject("turn");
        String title;
        String chip = s.get(R.string.journey_metres, round(left));
        int angle = 0;
        Icon icon = Icon.ARROW;
        if (w.optBoolean("offPath")) {
            title = s.get(R.string.journey_off_path);
            icon = Icon.WALK;
        } else if (!w.optBoolean("exact", true)) {
            title = s.get(R.string.journey_walk_to, stop);
            icon = Icon.WALK;
        } else if (turn != null) {
            long m = turn.optLong("m");
            String dir = turn.optString("dir");
            if (m <= 250) angle = turnAngle(dir);
            title = m <= 20 ? s.get(R.string.journey_turn_now, s.get(turnText(dir)))
                : m <= 250 ? s.get(R.string.journey_turn_in, round(m), s.get(turnText(dir)))
                : s.get(R.string.journey_straight, round(m));
            chip = s.get(R.string.journey_metres, round(m));
        } else {
            title = left > 60 ? s.get(R.string.journey_straight, round(left))
                : s.get(last ? R.string.journey_destination_ahead : R.string.journey_stop_ahead);
        }
        StringBuilder text = new StringBuilder(
            s.get(R.string.journey_walk_left, stop, round(left), minutes(Math.round(left / 1.33 * 1000))));
        if (arrival != null && arrival.at >= now) text.append(" · ").append(wait(arrival.line, arrival, now, s));
        else if (w.optLong("doneM") >= 20) text.append(" · ").append(s.get(R.string.journey_walked, round(w.optLong("doneM"))));
        return new View(title, text.toString(), chip, icon, angle, false);
    }

    private static String wait(String line, Arrival arrival, long now, Strings s) {
        String name = line.isEmpty() ? s.get(R.string.journey_vehicle) : line;
        if (arrival == null || arrival.at < now - 30_000) return s.get(R.string.journey_waiting_line, name);
        return arrival.at - now < 45_000 ? s.get(R.string.journey_line_now, name)
            : s.get(R.string.journey_line_in, name, minutes(arrival.at - now));
    }

    static int minutes(long ms) {
        return Math.max(1, Math.round(ms / 60_000f));
    }

    static int round(long m) {
        return m < 50 ? Math.max(5, Math.round(m / 5f) * 5) : Math.round(m / 10f) * 10;
    }

    static int turnAngle(String dir) {
        if (dir.equals("uturn")) return 180;
        int side = dir.endsWith("left") ? -1 : 1;
        return side * (dir.startsWith("slight") ? 45 : dir.startsWith("sharp") ? 135 : 90);
    }

    private static int turnText(String dir) {
        return switch (dir) {
            case "left" -> R.string.journey_left;
            case "right" -> R.string.journey_right;
            case "slight-left" -> R.string.journey_slight_left;
            case "slight-right" -> R.string.journey_slight_right;
            case "sharp-left" -> R.string.journey_sharp_left;
            case "sharp-right" -> R.string.journey_sharp_right;
            default -> R.string.journey_uturn;
        };
    }
}
