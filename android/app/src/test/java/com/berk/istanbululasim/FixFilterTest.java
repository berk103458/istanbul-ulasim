package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Random;
import org.junit.Test;

public class FixFilterTest {
    private static final double M = 1 / 111_195.0;

    private static double metres(double[] p) {
        return WalkGuide.metres(new double[] { 41, 29 }, p);
    }

    @Test
    public void rawGpsAndNetworkAreIgnoredWhileFusedWorks() {
        FixFilter f = new FixFilter();
        assertTrue(f.accepts("network", 0));
        assertTrue(f.accepts("gps", 1_000));
        assertFalse(f.accepts("network", 2_000));
        assertTrue(f.accepts("fused", 3_000));
        assertFalse(f.accepts("gps", 4_000));
        assertTrue(f.accepts("fused", 5_000));
        // Birleşik konum susarsa GPS devralır.
        assertTrue(f.accepts("gps", 16_000));
    }

    @Test
    public void standingStillStaysStill() {
        FixFilter f = new FixFilter();
        Random r = new Random(3);
        f.next(41, 29, 10, 0, 0);
        double walked = 0;
        double raw = 0;
        double[] lastRaw = { 41, 29 };
        double[] last = { 41, 29 };
        for (int s = 1; s < 120; s++) {
            double[] fix = { 41 + r.nextGaussian() * 15 * M, 29 + r.nextGaussian() * 15 * M };
            raw += WalkGuide.metres(lastRaw, fix);
            lastRaw = fix;
            double[] p = f.next(fix[0], fix[1], 20, s % 2 == 0 ? Double.NaN : 0.1, s * 1_000L);
            walked += WalkGuide.metres(last, p);
            last = p;
            assertTrue("drift " + metres(p), metres(p) < 20);
        }
        assertTrue("walked " + walked + " raw " + raw, walked < raw / 8);
    }

    @Test
    public void zeroSpeedDoesNotPinAWalkingPerson() {
        FixFilter f = new FixFilter();
        double[] p = null;
        for (int s = 0; s <= 40; s++) p = f.next(41 + s * 1.2 * M, 29, 20, 0, s * 1_000L);
        assertTrue("moved " + metres(p), metres(p) > 30);
    }

    @Test
    public void walkingIsFollowedClosely() {
        FixFilter f = new FixFilter();
        double[] p = null;
        for (int s = 0; s <= 100; s++) p = f.next(41 + s * 1.3 * M, 29, 8, 1.3, s * 1_000L);
        assertEquals(130, metres(p), 6);
    }

    @Test
    public void singleJumpIgnoredRealMoveAccepted() {
        FixFilter f = new FixFilter();
        f.next(41, 29, 10, 0, 0);
        assertEquals(0, metres(f.next(41 + 500 * M, 29, 10, 0, 1_000)), 0.1);
        assertEquals(0, metres(f.next(41, 29, 10, 0, 2_000)), 0.1);
        for (int s = 3; s < 5; s++) f.next(41 + 900 * M, 29, 10, 0, s * 1_000L);
        assertEquals(900, metres(f.next(41 + 900 * M, 29, 10, 0, 5_000)), 1);
    }

    @Test
    public void busSpeedDoesNotLagBehind() {
        FixFilter f = new FixFilter();
        double[] p = null;
        for (int s = 0; s <= 60; s++) p = f.next(41 + s * 15 * M, 29, 10, 15, s * 1_000L);
        assertEquals(900, metres(p), 15);
    }
}
