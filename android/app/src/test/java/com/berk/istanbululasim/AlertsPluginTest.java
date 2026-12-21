package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import org.junit.Test;

public class AlertsPluginTest {
    private static final long AT = 1_797_940_800_123L;

    private static PluginCall call(String json) throws Exception {
        return new PluginCall(null, "Alerts", "1", "schedule", new JSObject(json));
    }

    private static Long at(String json) throws Exception {
        return AlertsPlugin.epochMs(call(json).getData().opt("at"));
    }

    @Test
    public void readsIntegerEpochMillisSentByJs() throws Exception {
        PluginCall call = call("{\"at\":" + AT + "}");
        assertTrue(call.getData().opt("at") instanceof Long);
        assertNull("Capacitor getDouble Long değeri okumaz", call.getDouble("at"));
        assertEquals(Long.valueOf(AT), AlertsPlugin.epochMs(call.getData().opt("at")));
    }

    @Test
    public void acceptsOtherNumberTypes() throws Exception {
        assertEquals(Long.valueOf(1000), at("{\"at\":1000}"));
        assertEquals(Long.valueOf(AT), at("{\"at\":" + AT + ".5}"));
    }

    @Test
    public void rejectsMissingOrNonNumeric() throws Exception {
        assertNull(at("{}"));
        assertNull(at("{\"at\":null}"));
        assertNull(at("{\"at\":\"yarın\"}"));
        assertNull(AlertsPlugin.epochMs(Double.NaN));
        assertNull(AlertsPlugin.epochMs(Double.POSITIVE_INFINITY));
    }
}
