package com.berk.istanbululasim;

import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationListenerCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

public class JourneyService extends Service implements LocationListenerCompat, SensorEventListener {
    static final String ACTION_CANCEL = "com.berk.istanbululasim.journey.CANCEL";
    static final String ACTION_BOARD = "com.berk.istanbululasim.journey.BOARD";
    static final String EXTRA_LEG = "journeyLeg";
    static final String EXTRA_SESSION = "journeySession";
    private static final String ACTION_TICK = "com.berk.istanbululasim.journey.TICK";
    private static final long TICK_MS = 5_000;
    // Yürürken kilit ekranı en çok saniyede bir yenilenir.
    private static final long SHOW_MS = 900;
    private static final long WALK_TICK_MS = 1_000;
    // Bu kadar süre adım ve hareket yoksa işlemci uyumaya bırakılır; yeni konum ölçümü yeniden uyandırır.
    private static final long AWAKE_MS = 180_000;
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
        final FixFilter filter = new FixFilter();
        JourneyText.Arrival arrival;
        JourneyText.View shown;
        int shownProgress = -1;
        long shownAt;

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
    private final StepDetector steps = new StepDetector();
    private PowerManager.WakeLock awake;
    private boolean sensing;
    private long awakeUntil;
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

    /** Yürüme bacağının sokak çizgisi (uygulama açıkken indirilir, ekran kapalıyken de kullanılır). */
    static JSONObject setWalk(int legIndex, WalkGuide guide) {
        if (current == null || current.service == null) return status("failed", "invalid-leg");
        try {
            current.tracker.setWalk(legIndex, guide);
            current.service.update(null);
            return latest;
        } catch (JSONException e) {
            return status("failed", "invalid-leg");
        }
    }

    static void setArrival(JourneyText.Arrival arrival) {
        if (current == null || current.service == null) return;
        current.arrival = arrival;
        current.service.update(null);
    }

    /** Bildirim yalnız yazısı ya da çubuğu değişince yenilenir. */
    private void showProgress(JSONObject state) {
        JourneyText.View view = JourneyText.of(state, session.tracker, session.arrival, SystemClock.elapsedRealtime(), this::getString);
        int progress = session.tracker.overall(state);
        if (view.equals(session.shown) && Math.abs(progress - session.shownProgress) < 5) return;
        // Arada kalan değişiklik bir sonraki tıkta yazılır.
        boolean samePlace = session.shown != null && session.shown.title().equals(view.title());
        if (samePlace && SystemClock.elapsedRealtime() - session.shownAt < SHOW_MS) return;
        session.shownAt = SystemClock.elapsedRealtime();
        session.shown = view;
        session.shownProgress = progress;
        getSystemService(NotificationManager.class).notify(JourneyNotifications.TRACKING_ID, notification(state, view, progress));
    }

    private Notification notification(JSONObject state, JourneyText.View view, int progress) {
        JSONObject detail = state.optJSONObject("progress");
        return JourneyNotifications.tracking(this, session.id, view, session.tracker.segments(), progress,
            detail == null ? 0 : detail.optInt("legIndex"));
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
            showProgress(state);
            handler.removeCallbacks(tick);
            long deadline = session.tracker.estimatedAlarmAt();
            scheduleWake(deadline, now);
            sense(now);
            handler.postDelayed(tick, tickDelay(deadline, now));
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
        if (intent != null && ACTION_BOARD.equals(intent.getAction())) {
            if (session != null && session.id == id) boardLeg(intent.getIntExtra(EXTRA_LEG, -1));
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
            session.tracker.start(SystemClock.elapsedRealtime());
            JSONObject opening = session.tracker.snapshot(SystemClock.elapsedRealtime());
            session.shown = JourneyText.of(opening, session.tracker, null, SystemClock.elapsedRealtime(), this::getString);
            ServiceCompat.startForeground(this, JourneyNotifications.TRACKING_ID,
                notification(opening, session.shown, 0), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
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
            locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1_000, 0, this, Looper.getMainLooper());
            // Otobüs içinde GPS zayıflayabilir: ağ konumu da beslenir (doğruluk süzgeci yine geçerli).
            if (locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 3_000, 0, this, Looper.getMainLooper());
            }
            // Birleşik konum (GPS + Wi-Fi + hareket): bina arasında GPS'ten önce ve daha sık gelir.
            if (Build.VERSION.SDK_INT >= 31 && locations.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                locations.requestLocationUpdates(LocationManager.FUSED_PROVIDER, 1_000, 0, this, Looper.getMainLooper());
            }
            listening = true;
            awakeUntil = SystemClock.elapsedRealtime() + AWAKE_MS;
            sense(SystemClock.elapsedRealtime());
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
        // Birleşik konum çalışırken ham GPS ve baz istasyonu karıştırılmaz (ev içinde yıldız gibi gezinme).
        if (session != null && session.filter.accepts(location.getProvider(), location.getElapsedRealtimeNanos() / 1_000_000)) update(location);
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
            JSONObject state;
            if (location == null) {
                state = tracker.tick(now);
            } else {
                long at = location.getElapsedRealtimeNanos() / 1_000_000;
                double accuracy = location.hasAccuracy() ? location.getAccuracy() : Double.NaN;
                double speed = location.hasSpeed() ? location.getSpeed() : Double.NaN;
                if (speed > 0.5) awakeUntil = now + AWAKE_MS;
                double[] fix = session.filter.next(location.getLatitude(), location.getLongitude(), accuracy, speed, at);
                state = tracker.position(fix[0], fix[1], at, accuracy, speed * 3.6, now);
            }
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
            showProgress(state);
            long deadline = tracker.estimatedAlarmAt();
            scheduleWake(deadline, now);
            sense(now);
            handler.postDelayed(tick, tickDelay(deadline, now));
        } catch (SecurityException | IllegalStateException | JSONException e) {
            Log.w(TAG, "Could not update journey tracking", e);
            finish("failed", "tracking-unavailable");
        }
    }

    /**
     * Yürüyüş bacağında ivme ölçer açılır ve işlemci uyanık tutulur: ekran kapalıyken de adım sayılır, bildirim
     * ilerler. Araçta, beklerken ve uzun süre durunca kapanır (pil).
     */
    private void sense(long now) {
        boolean want = session != null && session.tracker.isWalking() && now < awakeUntil;
        if (want == sensing) return;
        sensing = want;
        SensorManager sensors = getSystemService(SensorManager.class);
        if (!want) {
            sensors.unregisterListener(this);
            if (awake != null && awake.isHeld()) awake.release();
            return;
        }
        Sensor accelerometer = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accelerometer != null) sensors.registerListener(this, accelerometer, 20_000, handler);
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "IstanbulUlasim:yuruyus");
            awake.setReferenceCounted(false);
        }
        // Güvenlik sınırı: servis beklenmedik biçimde takılırsa kilit kendiliğinden bırakılır.
        awake.acquire(2 * 60 * 60_000L);
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (session == null) return;
        double magnitude = Math.sqrt(event.values[0] * event.values[0] + event.values[1] * event.values[1] + event.values[2] * event.values[2]);
        if (!steps.sample(magnitude, event.timestamp / 1_000_000)) return;
        long now = SystemClock.elapsedRealtime();
        awakeUntil = now + AWAKE_MS;
        session.filter.stepped(now);
        if (session.tracker.step(now) && now - session.shownAt >= SHOW_MS) update(null);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    private long tickDelay(long deadline, long now) {
        long usual = sensing ? WALK_TICK_MS : TICK_MS;
        return deadline < 0 ? usual : Math.min(usual, Math.max(100, deadline - now));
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
        sense(SystemClock.elapsedRealtime());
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
