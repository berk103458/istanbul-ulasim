package com.berk.istanbululasim.widget;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import org.json.JSONException;

/** Foreground bridge for publishing a complete version 1 favorites snapshot. */
@CapacitorPlugin(name = "FavoriteWidget")
public final class FavoriteWidgetPlugin extends Plugin {
    @PluginMethod
    public void replaceSnapshot(PluginCall call) {
        JSObject snapshot = call.getObject("snapshot");
        if (snapshot == null) {
            call.reject("A favorites snapshot object is required.", "invalid-snapshot");
            return;
        }

        // Capacitor invokes plugin methods on its serial worker thread.
        boolean replaced;
        try {
            replaced = new FavoriteWidgetStore(getContext()).replace(snapshot.toString());
        } catch (JSONException invalidSnapshot) {
            call.reject(invalidSnapshot.getMessage(), "invalid-snapshot");
            return;
        } catch (IOException writeFailure) {
            call.reject("Could not save the favorites snapshot.", "write-failed", writeFailure);
            return;
        }
        if (replaced) {
            FavoriteWidgetProvider.refreshAll(getContext());
        }
        JSObject result = new JSObject();
        result.put("replaced", replaced);
        call.resolve(result);
    }
}
