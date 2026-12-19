package com.berk.istanbululasim;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Sokak çizgisi üzerinde yürüyüş: ne kadar yürüdün, ne kadar kaldı, sıradaki dönüş (src/engines/walkGuide.js). */
final class WalkGuide {
    private static final double OFF_PATH_M = 40;
    private static final double TOLERANCE_M = 15;
    // Eşit uzaklıktaki parçalarda son bulunulan yere yakın olan seçilir; köşede geride kalmasın diye küçüktür.
    private static final double JUMP_COST = 0.15;
    // Yürüyen kişi nadiren geri döner: karşı kaldırıma geçince eski tarafta ters yöne takılmasın.
    private static final double BACK_COST = 0.6;
    // Yan yana giden yolda (gidiş-dönüş) ilerleme karşı tarafa atlamasın: yürüyerek gidilemeyecek
    // sıçrama ancak arka arkaya bu kadar ölçümle kabul edilir.
    private static final double MAX_SPEED_MS = 3;
    private static final int CONFIRM_JUMP = 4;
    private static final double STEP_M = 0.7;
    private static final long STEPPING_MS = 2_500;
    private static final double LOOK_AHEAD_M = 15;
    // Dönüş noktasını bu kadar geçince sıradaki dönüşe bakılır.
    private static final double TURN_PASSED_M = 6;

    record Turn(double m, String dir, String name) {}

    private final double[][] path;
    private final double[] dist;
    private final List<Turn> turns = new ArrayList<>();
    private double done;
    private boolean off;
    private long lastAt = -1;
    private int jumps;
    private long stepAt = Long.MIN_VALUE / 2;

    WalkGuide(JSONArray points, JSONArray turnList) throws JSONException {
        if (points == null || points.length() < 2) throw new JSONException("Expected a walking path");
        path = new double[points.length()][];
        dist = new double[path.length];
        for (int i = 0; i < path.length; i++) {
            JSONArray p = points.getJSONArray(i);
            path[i] = new double[] { p.getDouble(0), p.getDouble(1) };
            if (!(Math.abs(path[i][0]) <= 90) || !(Math.abs(path[i][1]) <= 180)) throw new JSONException("Invalid path point");
            if (i > 0) dist[i] = dist[i - 1] + metres(path[i - 1], path[i]);
        }
        if (!(total() > 0)) throw new JSONException("Empty walking path");
        for (int i = 0; turnList != null && i < turnList.length(); i++) {
            JSONObject t = turnList.getJSONObject(i);
            turns.add(new Turn(t.getDouble("m"), t.getString("dir"), t.optString("name", "")));
        }
    }

    double total() {
        return dist[dist.length - 1];
    }

    /** Yoldayken kalan sokak mesafesi; yoldan sapıldıysa bilinmez (0). */
    double remaining() {
        return off ? 0 : total() - done;
    }

    double doneMetres() {
        return done;
    }

    /** İki GPS ölçümü arasında adım: yol boyunca ilerletir, sonraki ölçüm düzeltir. */
    boolean step(long at) {
        if (off || lastAt < 0) return false;
        stepAt = at;
        done = Math.min(total(), done + STEP_M);
        return true;
    }

    void position(double lat, double lon, double accuracy, long at) {
        double[] here = { lat, lon };
        double[] gaps = new double[path.length - 1];
        double[] along = new double[path.length - 1];
        double nearest = Double.POSITIVE_INFINITY;
        double scale = Math.cos(Math.toRadians(lat));
        for (int i = 0; i < gaps.length; i++) {
            double x = (path[i + 1][1] - path[i][1]) * scale;
            double y = path[i + 1][0] - path[i][0];
            double sq = x * x + y * y;
            double t = sq == 0 ? 0 : ((lon - path[i][1]) * scale * x + (lat - path[i][0]) * y) / sq;
            t = Math.max(0, Math.min(1, t));
            gaps[i] = metres(here, new double[] { path[i][0] + t * y, path[i][1] + t * (path[i + 1][1] - path[i][1]) });
            along[i] = dist[i] + t * (dist[i + 1] - dist[i]);
            nearest = Math.min(nearest, gaps[i]);
        }
        off = nearest > Math.max(OFF_PATH_M, accuracy + 20);
        if (off) return;
        double reach = lastAt < 0 ? Double.POSITIVE_INFINITY : MAX_SPEED_MS * Math.max(0, at - lastAt) / 1000 + accuracy + TOLERANCE_M;
        double near = closest(gaps, along, Math.max(nearest + TOLERANCE_M, accuracy + 20), reach);
        if (Double.isNaN(near)) {
            if (++jumps < CONFIRM_JUMP) return;
            near = closest(gaps, along, nearest + TOLERANCE_M, Double.POSITIVE_INFINITY);
        }
        jumps = 0;
        lastAt = at;
        // Adımlar ilerletirken GPS doğruluğu kadar ağırlık alır: mesafe ileri geri oynamaz.
        double gain = at - stepAt < STEPPING_MS ? Math.min(0.5, 4 / Math.max(1, accuracy)) : 1;
        done += gain * (near - done);
    }

    /** Ulaşılabilir parçalar içinde en yakın nokta; yoksa NaN. */
    private double closest(double[] gaps, double[] along, double maxGap, double reach) {
        double best = Double.NaN;
        double change = Double.POSITIVE_INFINITY;
        for (int i = 0; i < gaps.length; i++) {
            if (gaps[i] > maxGap || Math.abs(along[i] - done) > reach) continue;
            double c = gaps[i] + (along[i] < done ? BACK_COST : JUMP_COST) * Math.abs(along[i] - done);
            if (c < change) {
                change = c;
                best = along[i];
            }
        }
        return best;
    }

    JSONObject json(double lat, double lon, double walkedBefore) throws JSONException {
        double[] here = { lat, lon };
        double[] target = at(done + LOOK_AHEAD_M);
        JSONObject out = new JSONObject().put("doneM", Math.round(walkedBefore + done)).put("pathM", Math.round(done)).put("offPath", off)
            .put("remainingM", Math.round(total() - done + (off ? metres(here, at(done)) : 0)))
            .put("bearing", Math.round(bearing(here, target))).put("turn", JSONObject.NULL);
        if (off) return out;
        for (Turn turn : turns) {
            if (turn.m < done - TURN_PASSED_M) continue;
            return out.put("turn", new JSONObject().put("dir", turn.dir).put("name", turn.name)
                .put("m", Math.max(0, Math.round(turn.m - done))));
        }
        return out;
    }

    private double[] at(double metres) {
        double m = Math.max(0, Math.min(total(), metres));
        int i = 1;
        while (i < dist.length - 1 && dist[i] < m) i++;
        double length = dist[i] - dist[i - 1];
        double f = length > 0 ? (m - dist[i - 1]) / length : 0;
        return new double[] { path[i - 1][0] + f * (path[i][0] - path[i - 1][0]), path[i - 1][1] + f * (path[i][1] - path[i - 1][1]) };
    }

    static double metres(double[] a, double[] b) {
        double x = Math.toRadians(b[1] - a[1]) * Math.cos(Math.toRadians((a[0] + b[0]) / 2));
        return 6_371_000 * Math.hypot(x, Math.toRadians(b[0] - a[0]));
    }

    static double bearing(double[] a, double[] b) {
        double x = (b[1] - a[1]) * Math.cos(Math.toRadians((a[0] + b[0]) / 2));
        return (Math.toDegrees(Math.atan2(x, b[0] - a[0])) + 360) % 360;
    }
}
