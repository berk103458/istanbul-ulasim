package com.berk.istanbululasim;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;

final class JourneyNotifications {
    static final String TRACKING_CHANNEL = "journey_tracking";
    static final String ALARM_CHANNEL = "journey_alight";
    static final int TRACKING_ID = 6101;
    static final int ALARM_ID = 6102;

    private JourneyNotifications() {}

    static void createChannels(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel tracking = new NotificationChannel(TRACKING_CHANNEL,
            context.getString(R.string.journey_tracking_channel), NotificationManager.IMPORTANCE_LOW);
        NotificationChannel alarm = new NotificationChannel(ALARM_CHANNEL,
            context.getString(R.string.journey_alarm_channel), NotificationManager.IMPORTANCE_HIGH);
        alarm.enableVibration(true);
        manager.createNotificationChannel(tracking);
        manager.createNotificationChannel(alarm);
    }

    static String blockedReason(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return "notifications-disabled";
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager.getNotificationChannel(ALARM_CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) {
                return "alarm-channel-disabled";
            }
        }
        return null;
    }

    static Notification tracking(Context context, int sessionId) {
        Intent cancel = new Intent(context, JourneyService.class).setAction(JourneyService.ACTION_CANCEL)
            .putExtra(JourneyService.EXTRA_SESSION, sessionId);
        PendingIntent cancelAction = PendingIntent.getService(context, sessionId, cancel, PendingIntent.FLAG_IMMUTABLE);
        return builder(context, TRACKING_CHANNEL)
            .setContentTitle(context.getString(R.string.journey_tracking_title))
            .setContentText(context.getString(R.string.journey_tracking_text))
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, context.getString(R.string.journey_cancel), cancelAction)
            .build();
    }

    static void postAlarm(Context context, JSONObject event) {
        JSONObject destination = event.optJSONObject("destination");
        String name = destination.isNull("name") ? "" : destination.optString("name").trim();
        String text = name.isEmpty() ? context.getString(R.string.journey_alarm_generic)
            : context.getString(R.string.journey_alarm_at, name);
        Notification alarm = builder(context, ALARM_CHANNEL)
            .setContentTitle(context.getString(R.string.journey_alarm_title))
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE)
            .setAutoCancel(true)
            .build();
        context.getSystemService(NotificationManager.class).notify(ALARM_ID, alarm);
    }

    static void clearAlarm(Context context) {
        context.getSystemService(NotificationManager.class).cancel(ALARM_ID);
    }

    private static NotificationCompat.Builder builder(Context context, String channel) {
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_journey_notification)
            .setContentIntent(content)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE);
    }
}
