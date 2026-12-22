package com.berk.istanbululasim;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.Set;

/**
 * Sistem bildirimleri (otobüs yaklaşıyor, hat duyurusu). Android WebView'da tarayıcının
 * Notification API'si yoktur; bildirim buradan gönderilir. `schedule` tahmini zamana kurulur:
 * uygulama arka plandayken ya da kapalıyken de gelir, yeni tahminle yeniden kurulur.
 */
@CapacitorPlugin(name = "Alerts", permissions = {
    @Permission(alias = "display", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class AlertsPlugin extends Plugin {
    static final String CHANNEL = "stop_alerts";
    static final String EXTRA_ID = "alertId";
    static final String EXTRA_TITLE = "alertTitle";
    static final String EXTRA_BODY = "alertBody";
    private static final int ID_BASE = 7100;

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL,
            context.getString(R.string.alerts_channel), NotificationManager.IMPORTANCE_HIGH);
        channel.enableVibration(true);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    static void post(Context context, int id, String title, String body) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        createChannel(context);
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_journey_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
            .setAutoCancel(true)
            .setContentIntent(content)
            .build();
        context.getSystemService(NotificationManager.class).notify(ID_BASE + id, n);
    }

    private static PendingIntent alarmIntent(Context context, int id, String title, String body, int flags) {
        Intent i = new Intent(context, AlertReceiver.class).putExtra(EXTRA_ID, id)
            .putExtra(EXTRA_TITLE, title).putExtra(EXTRA_BODY, body);
        return PendingIntent.getBroadcast(context, ID_BASE + id, i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private JSObject permissionResult() {
        boolean enabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        String display;
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(),
            Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            display = getPermissionState("display") == PermissionState.DENIED ? "denied" : "prompt";
        } else {
            display = enabled ? "granted" : "denied";
        }
        return new JSObject().put("display", display);
    }

    @PluginMethod
    public void check(PluginCall call) {
        call.resolve(permissionResult());
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(),
            Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("display", call, "requestResult");
        } else {
            call.resolve(permissionResult());
        }
    }

    @PermissionCallback
    private void requestResult(PluginCall call) {
        call.resolve(permissionResult());
    }

    @PluginMethod
    public void notify(PluginCall call) {
        Integer id = call.getInt("id", 0);
        post(getContext(), id == null ? 0 : id, call.getString("title", ""), call.getString("body", ""));
        call.resolve();
    }

    /**
     * JS sayısı JSON'dan Integer, Long ya da Double gelir. PluginCall.getDouble Long'u kabul etmez
     * (null döner), epoch milisaniye ise int'e sığmadığından hep Long'dur.
     */
    static Long epochMs(Object value) {
        if (!(value instanceof Number) || !Double.isFinite(((Number) value).doubleValue())) return null;
        return ((Number) value).longValue();
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        int id = call.getInt("id", 0);
        Long at = epochMs(call.getData().opt("at"));
        String title = call.getString("title", "");
        String body = call.getString("body", "");
        if (at == null) {
            call.reject("at required");
            return;
        }
        long when = at;
        Context context = getContext();
        if (when <= System.currentTimeMillis() + 1_000) {
            post(context, id, title, body);
            call.resolve(new JSObject().put("exact", true).put("posted", true));
            return;
        }
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent pi = alarmIntent(context, id, title, body, PendingIntent.FLAG_UPDATE_CURRENT);
        boolean exact = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
        try {
            if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
            else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
        } catch (SecurityException e) {
            exact = false;
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
        }
        call.resolve(new JSObject().put("exact", exact).put("posted", false));
    }

    /** Arıza/iptal için izlenecek hat kodları; boş liste izlemeyi kapatır. */
    @PluginMethod
    public void watchLines(PluginCall call) {
        JSArray input = call.getArray("lines", new JSArray());
        Set<String> lines = new HashSet<>();
        for (int i = 0; input != null && i < input.length(); i++) {
            String line = input.optString(i, "").trim();
            if (!line.isEmpty() && line.length() <= 12) lines.add(line);
        }
        DisruptionJob.watch(getContext(), lines);
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        int id = call.getInt("id", 0);
        Context context = getContext();
        PendingIntent pi = alarmIntent(context, id, "", "", PendingIntent.FLAG_NO_CREATE);
        if (pi != null) {
            context.getSystemService(AlarmManager.class).cancel(pi);
            pi.cancel();
        }
        call.resolve();
    }

    /** Zamanı gelen bildirimi gösterir. */
    public static class AlertReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            post(context, intent.getIntExtra(EXTRA_ID, 0), String.valueOf(intent.getStringExtra(EXTRA_TITLE)),
                String.valueOf(intent.getStringExtra(EXTRA_BODY)));
        }
    }
}
