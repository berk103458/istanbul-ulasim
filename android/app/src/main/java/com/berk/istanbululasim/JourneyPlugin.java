package com.berk.istanbululasim;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "Journey", permissions = {
    @Permission(alias = "journeyLocation", strings = {
        Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
    }),
    @Permission(alias = "journeyNotifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class JourneyPlugin extends Plugin {
    private final Consumer<JSONObject> observer = state -> notifyListeners("journeyState", asResult(state));
    private PluginCall pendingStart;
    private JourneyTracker pendingTracker;
    private PluginCall permissionCall;

    @Override
    public void load() {
        getActivity().runOnUiThread(() -> JourneyService.observe(observer));
    }

    @Override
    protected void handleOnDestroy() {
        JourneyService.removeObserver(observer);
        pendingStart = null;
        pendingTracker = null;
        permissionCall = null;
    }

    @PluginMethod
    public void start(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pendingStart != null || permissionCall != null || JourneyService.isBusy()) {
                failure(call, "journey-already-active");
                return;
            }
            if (!isVisible()) {
                failure(call, "foreground-required");
                return;
            }
            try {
                Object alertStops = call.getData().has("alertStops") ? call.getData().opt("alertStops") : 1;
                pendingTracker = new JourneyTracker(call.getArray("legs"), alertStops);
            } catch (JSONException e) {
                failure(call, "invalid-journey");
                return;
            }
            pendingStart = call;
            if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
                permissionCall = call;
                requestPermissionForAlias("journeyLocation", call, "locationResult");
            } else {
                checkNotifications(call);
            }
        });
    }

    @PermissionCallback
    private void locationResult(PluginCall call) {
        permissionCall = null;
        if (call != pendingStart || call == null) return;
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            String reason = granted(Manifest.permission.ACCESS_COARSE_LOCATION)
                ? "precise-location-required" : "location-permission-denied";
            resolvePending(JourneyService.status("failed", reason));
            return;
        }
        checkNotifications(call);
    }

    private void checkNotifications(PluginCall call) {
        if (!JourneyService.gpsEnabled(getContext())) {
            resolvePending(JourneyService.status("failed", "location-disabled"));
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) {
            permissionCall = call;
            requestPermissionForAlias("journeyNotifications", call, "notificationsResult");
        } else {
            launch(call);
        }
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        permissionCall = null;
        if (call != pendingStart || call == null) return;
        if (!granted(Manifest.permission.POST_NOTIFICATIONS)) {
            resolvePending(JourneyService.status("failed", "notification-permission-denied"));
            return;
        }
        launch(call);
    }

    private void launch(PluginCall call) {
        if (!isVisible()) {
            resolvePending(JourneyService.status("failed", "foreground-required"));
            return;
        }
        JourneyNotifications.createChannels(getContext());
        String blocked = JourneyNotifications.blockedReason(getContext());
        if (blocked != null) {
            resolvePending(JourneyService.status("failed", blocked));
            return;
        }
        JourneyTracker tracker = pendingTracker;
        pendingTracker = null;
        pendingStart = null;
        JourneyService.start(getContext(), tracker, state -> call.resolve(asResult(state)));
    }

    @PluginMethod
    public void getState(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(asResult(JourneyService.snapshot())));
    }

    @PluginMethod
    public void board(PluginCall call) {
        Integer legIndex = call.getInt("legIndex");
        getActivity().runOnUiThread(() -> {
            if (legIndex == null) {
                failure(call, "invalid-leg");
                return;
            }
            call.resolve(asResult(JourneyService.board(legIndex)));
        });
    }

    @PluginMethod
    public void setWalk(PluginCall call) {
        Integer legIndex = call.getInt("legIndex");
        getActivity().runOnUiThread(() -> {
            try {
                if (legIndex == null) throw new JSONException("legIndex");
                WalkGuide guide = new WalkGuide(call.getArray("path"), call.getArray("turns"));
                call.resolve(asResult(JourneyService.setWalk(legIndex, guide)));
            } catch (JSONException e) {
                failure(call, "invalid-leg");
            }
        });
    }

    /** `inMs`: aracın durağa gelmesine kalan süre; yoksa bilgi silinir. */
    @PluginMethod
    public void setArrival(PluginCall call) {
        Integer legIndex = call.getInt("legIndex");
        Integer inMs = call.getInt("inMs");
        Integer stops = call.getInt("stops", 0);
        long now = SystemClock.elapsedRealtime();
        JourneyText.Arrival arrival = legIndex == null || inMs == null ? null : new JourneyText.Arrival(legIndex,
            call.getString("line", ""), now + inMs, stops == null ? 0 : stops, Boolean.TRUE.equals(call.getBoolean("live", false)), now);
        getActivity().runOnUiThread(() -> {
            JourneyService.setArrival(arrival);
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pendingStart != null) {
                JSONObject cancelled = JourneyService.status("cancelled", null);
                resolvePending(cancelled);
                call.resolve(asResult(cancelled));
            } else {
                call.resolve(asResult(JourneyService.cancel(getContext())));
            }
        });
    }

    private void resolvePending(JSONObject state) {
        PluginCall call = pendingStart;
        pendingStart = null;
        pendingTracker = null;
        call.resolve(asResult(state));
    }

    private boolean isVisible() {
        return getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)
            && !getActivity().isFinishing();
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private static void failure(PluginCall call, String reason) {
        call.resolve(asResult(JourneyService.status("failed", reason)));
    }

    private static JSObject asResult(JSONObject state) {
        try {
            return JSObject.fromJSONObject(state);
        } catch (JSONException e) {
            throw new IllegalStateException("Invalid journey state", e);
        }
    }
}
