package com.berk.istanbululasim;

/**
 * Konum süzgeci (src/core/positionFilter.js ile aynı kurallar) ve kaynak seçimi: birleşik konum gelirken ham GPS
 * ve baz istasyonu karıştırılmaz; ev içinde üçü farklı yer gösterip yürümeyen kişiyi gezdiriyordu.
 */
final class FixFilter {
    private static final double MIN_SPEED_MS = 3;
    private static final double STILL_MS = 0.4;
    // Hız 0 kesin "duruyor" değildir: uzaklaşan ölçüm konumu serbest bırakır, bu süre boyunca yeniden tutulmaz.
    private static final double HOLD_RATIO = 0.7;
    private static final long MOVING_MS = 6_000;
    private static final double MAX_SPEED_MS = 45;
    private static final int CONFIRM_JUMP = 3;
    private static final long FORGET_MS = 30_000;
    private static final long SOURCE_LOST_MS = 10_000;

    private double lat = Double.NaN;
    private double lon;
    private double variance;
    private long at;
    private int jumps;
    private long movedAt = -MOVING_MS - 1;
    private int source = Integer.MAX_VALUE;
    private long sourceAt;

    /** Adım atılıyor: hız 0 bildirilse de konum yerinde tutulmaz. */
    void stepped(long time) {
        movedAt = time;
    }

    private static int rank(String provider) {
        return switch (provider == null ? "" : provider) {
            case "gps" -> 1;
            case "network" -> 2;
            default -> 0;
        };
    }

    /** Daha iyi kaynak son 10 saniyede konuştuysa bu ölçüm kullanılmaz. */
    boolean accepts(String provider, long time) {
        int rank = rank(provider);
        if (rank > source && time - sourceAt <= SOURCE_LOST_MS) return false;
        source = rank;
        sourceAt = time;
        return true;
    }

    /** Süzülmüş { enlem, boylam }. Hız bilinmiyorsa NaN verilir. */
    double[] next(double newLat, double newLon, double accuracy, double speedMs, long time) {
        double sigma = Math.max(3, Double.isFinite(accuracy) ? accuracy : 50);
        if (Double.isNaN(lat) || time - at > FORGET_MS) return reset(newLat, newLon, sigma, time);
        double dt = Math.max(0, time - at) / 1000.0;
        double moved = WalkGuide.metres(new double[] { lat, lon }, new double[] { newLat, newLon });
        if (moved > MAX_SPEED_MS * dt + 2 * sigma + 20) {
            return ++jumps >= CONFIRM_JUMP ? reset(newLat, newLon, sigma, time) : new double[] { lat, lon };
        }
        jumps = 0;
        at = time;
        // NaN karşılaştırması yanlıştır: hız bilinmiyorsa "duruyor" sayılmaz.
        if (speedMs < STILL_MS && time - movedAt > MOVING_MS) {
            if (moved < Math.max(5, sigma * HOLD_RATIO)) return new double[] { lat, lon };
            movedAt = time;
        }
        double speed = Math.max(MIN_SPEED_MS, Double.isFinite(speedMs) ? speedMs : 0);
        variance += dt * speed * speed;
        double gain = variance / (variance + sigma * sigma);
        lat += gain * (newLat - lat);
        lon += gain * (newLon - lon);
        variance *= 1 - gain;
        return new double[] { lat, lon };
    }

    private double[] reset(double newLat, double newLon, double sigma, long time) {
        lat = newLat;
        lon = newLon;
        variance = sigma * sigma;
        at = time;
        jumps = 0;
        return new double[] { lat, lon };
    }
}
