package com.berk.istanbululasim;

/** İvme ölçerden yürüyüş adımı (src/core/steps.js ile aynı kurallar); ekran kapalıyken yolculuk servisi kullanır. */
final class StepDetector {
    private static final double THRESHOLD = 0.4;
    private static final double RELEASE = 0.05;
    private static final long MIN_GAP_MS = 280;
    private static final long MAX_GAP_MS = 1_100;
    private static final int RHYTHM = 4;
    private static final double GAP_TOLERANCE = 0.4;

    private double gravity = Double.NaN;
    private double smooth;
    private long lastSample;
    private long lastBeat = Long.MIN_VALUE / 2;
    private long lastGap;
    private boolean ready = true;
    private int streak;

    /** @return bu örnek bir adımı tamamladıysa true; `magnitude` yerçekimi dâhil toplam ivme */
    boolean sample(double magnitude, long timeMs) {
        if (!Double.isFinite(magnitude)) return false;
        double dt = Math.max(0, Math.min(0.2, (timeMs - lastSample) / 1000.0));
        lastSample = timeMs;
        if (Double.isNaN(gravity)) {
            gravity = magnitude;
            return false;
        }
        gravity += (1 - Math.exp(-dt / 1.2)) * (magnitude - gravity);
        smooth += (1 - Math.exp(-dt / 0.06)) * (magnitude - gravity - smooth);
        if (smooth < RELEASE) ready = true;
        long gap = timeMs - lastBeat;
        if (!ready || smooth < THRESHOLD || gap < MIN_GAP_MS) return false;
        ready = false;
        if (gap > MAX_GAP_MS) {
            streak = 1;
            lastGap = 0;
        } else {
            streak = lastGap == 0 || Math.abs(gap - lastGap) <= GAP_TOLERANCE * lastGap ? streak + 1 : 1;
            lastGap = gap;
        }
        lastBeat = timeMs;
        return streak >= RHYTHM;
    }
}
