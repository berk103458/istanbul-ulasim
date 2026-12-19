package com.berk.istanbululasim;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.drawable.IconCompat;
import org.json.JSONObject;

final class JourneyNotifications {
    static final String TRACKING_CHANNEL = "journey_live";
    static final String ALARM_CHANNEL = "journey_alight";
    static final int TRACKING_ID = 6101;
    static final int ALARM_ID = 6102;
    private static final int ACCENT = 0xFF0A56E0;
    private static final int WALK_COLOR = 0xFF9AA0A6;

    private JourneyNotifications() {}

    static void createChannels(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel tracking = new NotificationChannel(TRACKING_CHANNEL,
            context.getString(R.string.journey_tracking_channel), NotificationManager.IMPORTANCE_DEFAULT);
        // Sessiz ama kilit ekranında görünür.
        tracking.setSound(null, null);
        tracking.enableVibration(false);
        tracking.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.deleteNotificationChannel("journey_tracking");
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

    /** Kilit ekranında duran canlı yolculuk: yön oku, sıradaki adım ve bacak renklerinde ilerleme çubuğu. */
    static Notification tracking(Context context, int sessionId, JourneyText.View view, int[][] segments, int progress, int legIndex) {
        Intent cancel = new Intent(context, JourneyService.class).setAction(JourneyService.ACTION_CANCEL)
            .putExtra(JourneyService.EXTRA_SESSION, sessionId);
        PendingIntent cancelAction = PendingIntent.getService(context, sessionId, cancel, PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = builder(context, TRACKING_CHANNEL)
            .setContentTitle(view.title())
            .setContentText(view.text())
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setSilent(true)
            .setColor(ACCENT)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setLargeIcon(badge(context, view))
            .setShowWhen(false)
            .setRequestPromotedOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setOnlyAlertOnce(true);
        if (view.chip() != null) builder.setShortCriticalText(view.chip());
        if (view.canBoard()) {
            Intent board = new Intent(context, JourneyService.class).setAction(JourneyService.ACTION_BOARD)
                .putExtra(JourneyService.EXTRA_SESSION, sessionId).putExtra(JourneyService.EXTRA_LEG, legIndex);
            builder.addAction(0, context.getString(R.string.journey_board), PendingIntent.getService(context, sessionId, board,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        builder.addAction(0, context.getString(R.string.journey_cancel), cancelAction);
        if (Build.VERSION.SDK_INT >= 36) {
            NotificationCompat.ProgressStyle style = new NotificationCompat.ProgressStyle().setStyledByProgress(true)
                .setProgress(progress).setProgressTrackerIcon(IconCompat.createWithBitmap(dot(context,
                    view.icon() == JourneyText.Icon.VEHICLE ? R.drawable.ic_nav_bus : R.drawable.ic_nav_walk, 0, 24)));
            for (int[] part : segments) {
                style.addProgressSegment(new NotificationCompat.ProgressStyle.Segment(part[0])
                    .setColor(part[1] == 0 ? WALK_COLOR : part[1]));
            }
            builder.setStyle(style);
        } else {
            builder.setProgress(1000, progress, false);
        }
        return builder.build();
    }

    private static Bitmap badge(Context context, JourneyText.View view) {
        return switch (view.icon()) {
            case ARROW -> dot(context, R.drawable.ic_nav_arrow, view.angle(), 48);
            case WALK -> dot(context, R.drawable.ic_nav_walk, 0, 48);
            case VEHICLE -> dot(context, R.drawable.ic_nav_bus, 0, 48);
        };
    }

    /** Mavi daire içinde beyaz simge; ok dönüş yönüne çevrilir. */
    private static Bitmap dot(Context context, int icon, int angle, int dp) {
        int size = Math.round(dp * context.getResources().getDisplayMetrics().density);
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(ACCENT);
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, paint);
        Drawable drawable = ContextCompat.getDrawable(context, icon);
        if (drawable == null) return bitmap;
        int inset = Math.round(size * 0.2f);
        drawable.setBounds(inset, inset, size - inset, size - inset);
        canvas.rotate(angle, size / 2f, size / 2f);
        drawable.draw(canvas);
        return bitmap;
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
