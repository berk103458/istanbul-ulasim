package com.berk.istanbululasim;

import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

public class JourneyService extends Service implements LocationListener {
    static final String ACTION_CANCEL = "com.berk.istanbululasim.journey.CANCEL";
    static final String EXTRA_SESSION = "journeySession";
    private static final String ACTION_TICK = "com.berk.istanbululasim.journey.TICK";
    private static final long TICK_MS = 5_000;
    private static final String TAG = "JourneyService";

    // All service state, commands and observers are confined to the Android main thread.
    private static final Set<Consumer<JSONObject>> observers = new HashSet<>();
    private static Session current;
    private static JSObject latest = status("idle", null);
    private static int nextId;

    private static final class Session {
        final int id = ++nextId;
        final JourneyTracker tracker;
        Consumer<JSONObject> onStarted;
        JourneyService service;
        JSONObject lastAlarm;

        Session(JourneyTracker tracker, Consumer<JSONObject> onStarted) {
            this.tracker = tracker;
            this.onStarted = onStarted;
        }

        void resolveStart(JSONObject state) {
            Consumer<JSONObject> result = onStarted;
            onStarted = null;
            if (result != null) result.accept(state);
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = () -> update(null);
    private final BroadcastReceiver wakeReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            scheduledWake = -1;
            update(null);
        }
    };
    private LocationManager locations;
    private boolean listening;
    private boolean receiverRegistered;
    private PendingIntent wakeIntent;
    private long scheduledWake = -1;
    private Session session;

    static JSObject status(String state, String reason) {
        JSObject result = new JSObject().put("status", state).put("gpsStatus", JSONObject.NULL)
            .put("gpsAgeMs", JSONObject.NULL).put("progress", JSONObject.NULL).put("alarm", JSONObject.NULL)
            .put("lastAlarm", JSONObject.NULL);
        if (reason != null) result.put("reason", reason);
        return result;
    }

    static JSONObject snapshot() {
        return latest;
    }

    static boolean isBusy() {
        return current != null;
    }

    static void observe(Consumer<JSONObject> observer) {
        observers.add(observer);
    }

    static void removeObserver(Consumer<JSONObject> observer) {
        observers.remove(observer);
    }

    static boolean gpsEnabled(Context context) {
        LocationManager manager = context.getSystemService(LocationManager.class);
        return LocationManagerCompat.isLocationEnabled(manager) && manager.isProviderEnabled(LocationManager.GPS_PROVIDER);
    }

    static void start(Context context, JourneyTracker tracker, Consumer<JSONObject> onStarted) {
        if (isBusy()) {
            onStarted.accept(status("failed", "journey-already-active"));
            return;
        }
        Session requested = new Session(tracker, onStarted);
        current = requested;
        try {
            ContextCompat.startForegroundService(context,
                new Intent(context, JourneyService.class).putExtra(EXTRA_SESSION, requested.id));
        } catch (SecurityException | IllegalStateException e) {
            Log.w(TAG, "Could not start journey foreground service", e);
            current = null;
            requested.resolveStart(status("failed",
                e instanceof SecurityException ? "foreground-start-denied" : "foreground-required"));
        }
    }

    static JSONObject cancel(Context context) {
        if (current == null) return latest;
        if (current.service != null) return current.service.finish("cancelled", null);
        Session requested = current;
        current = null;
        context.stopService(new Intent(context, JourneyService.class));
        JSONObject state = status("cancelled", null);
        publish(state);
        requested.resolveStart(state);
        return state;
    }

    /** "Bindim": etkin oturumda takip seçilen bacağa geçer. */
    static JSONObject board(int legIndex) {
        if (current == null || current.service == null) return status("failed", "invalid-leg");
        return current.service.boardLeg(legIndex);
    }

    private JSONObject boardLeg(int legIndex) {
        if (session == null) return status("failed", "invalid-leg");
        try {
            long now = SystemClock.elapsedRealtime();
            JSONObject state = decorate(session.tracker.board(legIndex, now));
            JSONObject alarm = state.optJSONObject("alarm");
            if (alarm != null) {
                JourneyNotifications.postAlarm(this, alarm);
                session.lastAlarm = alarm;
            } else {
                JourneyNotifications.clearAlarm(this);
            }
            publish(state);
            handler.removeCallbacks(tick);
            long deadline = session.tracker.estimatedAlarmAt();
            scheduleWake(deadline, now);
            handler.postDelayed(tick, deadline < 0 ? TICK_MS : Math.min(TICK_MS, Math.max(100, deadline - now)));
            return state;
        } catch (JSONException e) {
            JSObject failed = status("failed", "invalid-leg");
            return failed;
        }
    }

    private static void publish(JSONObject state) {
        try {
            latest = JSObject.fromJSONObject(state).put("alarm", JSONObject.NULL);
        } catch (JSONException e) {
            throw new IllegalStateException("Invalid journey state", e);
        }
        for (Consumer<JSONObject> observer : new ArrayList<>(observers)) observer.accept(state);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    @SuppressLint("MissingPermission") // startForeground and requestLocationUpdates also enforce permission.
    public int onStartCommand(Intent intent, int flags, int startId) {
        int id = intent == null ? -1 : intent.getIntExtra(EXTRA_SESSION, -1);
        if (intent != null && ACTION_CANCEL.equals(intent.getAction())) {
            if (session != null && session.id == id) finish("cancelled", null);
            if (session == null && current == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (current == null || current.id != id) {
            if (session == null && current == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (session == current) return START_NOT_STICKY;
        session = current;
        session.service = this;
        try {
            JourneyNotifications.createChannels(this);
            ServiceCompat.startForeground(this, JourneyNotifications.TRACKING_ID,
                JourneyNotifications.tracking(this, id), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            if (!gpsEnabled(this)) {
                finish("failed", "location-disabled");
                return START_NOT_STICKY;
            }
            String blocked = JourneyNotifications.blockedReason(this);
            if (blocked != null) {
                finish("failed", blocked);
                return START_NOT_STICKY;
            }
            JourneyNotifications.clearAlarm(this);
            locations = getSystemService(LocationManager.class);
            ContextCompat.registerReceiver(this, wakeReceiver, new IntentFilter(ACTION_TICK), ContextCompat.RECEIVER_NOT_EXPORTED);
            receiverRegistered = true;
            wakeIntent = PendingIntent.getBroadcast(this, id, new Intent(ACTION_TICK).setPackage(getPackageName()),
                PendingIntent.FLAG_IMMUTABLE);
            session.tracker.start(SystemClock.elapsedRealtime());
            locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1_000, 0, this, Looper.getMainLooper());
            // Otobüs içinde GPS zayıflayabilir: ağ konumu da beslenir (doğruluk süzgeci yine geçerli).
            if (locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3_000, 0, this, Looper.getMainLooper());
            }
            listening = true;
            JSONObject initial = decorate(session.tracker.snapshot(SystemClock.elapsedRealtime()));
            publish(initial);
            session.resolveStart(initial);
            handler.postDelayed(tick, TICK_MS);
        } catch (SecurityException | IllegalStateException | IllegalArgumentException | JSONException e) {
            Log.w(TAG, "Could not initialize journey tracking", e);
            finish("failed", e instanceof SecurityException ? "foreground-start-denied" : "tracking-unavailable");
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onLocationChanged(Location location) {
        update(location);
    }

    @Override
    public void onProviderDisabled(String provider) {
        if (session != null && !gpsEnabled(this)) finish("failed", "location-disabled");
    }

    private void update(Location location) {
        if (session == null) return;
        handler.removeCallbacks(tick);
        try {
            String blocked = JourneyNotifications.blockedReason(this);
            if (blocked != null) {
                finish("failed", blocked);
                return;
            }
            long now = SystemClock.elapsedRealtime();
            JourneyTracker tracker = session.tracker;
            JSONObject state = location == null ? tracker.tick(now)
                : tracker.position(location.getLatitude(), location.getLongitude(),
                    location.getElapsedRealtimeNanos() / 1_000_000,
                    location.hasAccuracy() ? location.getAccuracy() : Double.NaN,
                    location.hasSpeed() ? location.getSpeed() * 3.6 : Double.NaN, now);
            JSONObject alarm = state.optJSONObject("alarm");
            if (alarm != null) {
                JourneyNotifications.postAlarm(this, alarm);
                session.lastAlarm = alarm;
            }
            if ("completed".equals(state.getString("status"))) {
                close(decorate(state));
                return;
            }
            publish(decorate(state));
            long deadline = tracker.estimatedAlarmAt();
            scheduleWake(deadline, now);
            long delay = deadline < 0 ? TICK_MS : Math.min(TICK_MS, Math.max(100, deadline - now));
            handler.postDelayed(tick, delay);
        } catch (SecurityException | IllegalStateException | JSONException e) {
            Log.w(TAG, "Could not update journey tracking", e);
            finish("failed", "tracking-unavailable");
        }
    }

    private void scheduleWake(long deadline, long now) {
        // The Handler evaluates while awake. The inexact wakeup can also evaluate after CPU sleep.
        if (deadline <= now) deadline = -1;
        if (deadline == scheduledWake) return;
        AlarmManager alarms = getSystemService(AlarmManager.class);
        if (deadline < 0) alarms.cancel(wakeIntent);
        else alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, wakeIntent);
        scheduledWake = deadline;
    }

    private JSONObject decorate(JSONObject state) throws JSONException {
        state.put("journeyId", session.id).put("lastAlarm", session.lastAlarm == null ? JSONObject.NULL : session.lastAlarm);
        return state;
    }

    private JSONObject finish(String finalStatus, String reason) {
        if (session == null) return latest;
        JSONObject state;
        try {
            state = decorate(session.tracker.finish(finalStatus, reason));
        } catch (JSONException e) {
            state = status(finalStatus, reason);
        }
        close(state);
        return state;
    }

    private void close(JSONObject state) {
        Session finished = session;
        session = null;
        if (current == finished) current = null;
        handler.removeCallbacks(tick);
        if (listening) {
            locations.removeUpdates(this);
            listening = false;
        }
        if (wakeIntent != null) {
            getSystemService(AlarmManager.class).cancel(wakeIntent);
            wakeIntent.cancel();
            wakeIntent = null;
            scheduledWake = -1;
        }
        if (receiverRegistered) {
            unregisterReceiver(wakeReceiver);
            receiverRegistered = false;
        }
        if (!"completed".equals(state.optString("status"))) JourneyNotifications.clearAlarm(this);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
        publish(state);
        finished.resolveStart(state);
    }

    @Override
    public void onDestroy() {
        if (session != null) finish("failed", "tracking-stopped");
        super.onDestroy();
    }
}
