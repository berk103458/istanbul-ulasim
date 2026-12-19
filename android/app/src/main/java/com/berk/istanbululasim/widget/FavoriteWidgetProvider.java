package com.berk.istanbululasim.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.view.View;
import android.widget.RemoteViews;

import com.berk.istanbululasim.MainActivity;
import com.berk.istanbululasim.R;

import java.text.DateFormat;
import java.util.Date;
import java.util.List;

/**
 * Renders only the last local snapshot: it never starts a network request. When the snapshot carries a
 * timetable, the widget redraws itself after each departure passes (inexact, does not wake the device).
 */
public final class FavoriteWidgetProvider extends AppWidgetProvider {
    private static final String APPEARANCE = "appearance";
    private static final String ACTION_ADVANCE = "com.berk.istanbululasim.widget.ADVANCE";
    private static final int DEPARTURES = 3;
    private static final long MIN_ADVANCE_MS = 60_000L;
    private static final int[] PRIMARY_TEXT = {
        R.id.favorite_widget_heading, R.id.favorite_widget_empty,
        R.id.favorite_widget_stop_title, R.id.favorite_widget_line_title
    };
    private static final int[] SECONDARY_TEXT = {
        R.id.favorite_widget_timestamp, R.id.favorite_widget_stop_eta, R.id.favorite_widget_line_eta
    };

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("favorite_widget_appearance", Context.MODE_PRIVATE);
    }

    static void setAppearance(Context context, String appearance) {
        SharedPreferences prefs = preferences(context);
        if (appearance.equals(prefs.getString(APPEARANCE, null))) return;
        prefs.edit().putString(APPEARANCE, appearance).apply();
        refreshAll(context);
    }

    private enum Palette {
        A_LIGHT(R.drawable.favorite_widget_a_light, 0xff152132, 0xff526476),
        A_DARK(R.drawable.favorite_widget_a_dark, 0xfff3f7ff, 0xffaebed1),
        B_LIGHT(R.drawable.favorite_widget_b_light, 0xff19343a, 0xff50635f),
        B_DARK(R.drawable.favorite_widget_b_dark, 0xfff9efd9, 0xffcccebd);

        final int background;
        final int text;
        final int secondary;

        Palette(int background, int text, int secondary) {
            this.background = background;
            this.text = text;
            this.secondary = secondary;
        }
    }

    private static void applyAppearance(Context context, RemoteViews views) {
        boolean night = (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        Palette palette = switch (preferences(context).getString(APPEARANCE, night ? "a-dark" : "a-light")) {
            case "a-dark" -> Palette.A_DARK;
            case "b-light" -> Palette.B_LIGHT;
            case "b-dark" -> Palette.B_DARK;
            default -> Palette.A_LIGHT;
        };
        views.setInt(android.R.id.background, "setBackgroundResource", palette.background);
        for (int id : PRIMARY_TEXT) views.setTextColor(id, palette.text);
        for (int id : SECONDARY_TEXT) views.setTextColor(id, palette.secondary);
    }

    /** Refresh the launcher after a successful snapshot replacement. */
    public static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName provider = new ComponentName(context, FavoriteWidgetProvider.class);
        update(context, manager, manager.getAppWidgetIds(provider));
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        update(context, manager, widgetIds);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_ADVANCE.equals(intent.getAction())) {
            refreshAll(context);
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(advanceIntent(context));
    }

    private static void update(Context context, AppWidgetManager manager, int[] widgetIds) {
        if (widgetIds.length == 0) return;
        FavoriteWidgetSnapshot snapshot = new FavoriteWidgetStore(context).read();
        long nowMs = System.currentTimeMillis();
        manager.updateAppWidget(widgetIds, render(context, snapshot, nowMs));
        scheduleAdvance(context, snapshot, nowMs);
    }

    private static PendingIntent advanceIntent(Context context) {
        Intent intent = new Intent(context, FavoriteWidgetProvider.class).setAction(ACTION_ADVANCE);
        return PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void scheduleAdvance(Context context, FavoriteWidgetSnapshot snapshot, long nowMs) {
        if (snapshot == null || snapshot.stop == null || snapshot.stop.timetable == null) return;
        List<FavoriteWidgetSnapshot.Departure> next = snapshot.stop.timetable.next(nowMs, 1);
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (next.isEmpty() || alarms == null) return;
        // RTC without WAKEUP: delivered the next time the device is awake, so it costs no battery.
        alarms.set(AlarmManager.RTC, Math.max(next.get(0).atMs() + 1000L, nowMs + MIN_ADVANCE_MS),
                advanceIntent(context));
    }

    static RemoteViews render(Context context, FavoriteWidgetSnapshot snapshot, long nowMs) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.favorite_widget);
        applyAppearance(context, views);
        Intent launch = Intent.makeMainActivity(new ComponentName(context, MainActivity.class));
        views.setOnClickPendingIntent(android.R.id.background,
                PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE));
        boolean hasStop = snapshot != null && snapshot.stop != null;
        boolean hasLine = snapshot != null && snapshot.line != null;
        views.setViewVisibility(R.id.favorite_widget_stop, hasStop ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.favorite_widget_line, hasLine ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.favorite_widget_timestamp, snapshot != null ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.favorite_widget_empty, hasStop || hasLine ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.favorite_widget_empty, context.getString(snapshot == null
                ? R.string.favorite_widget_no_snapshot : R.string.favorite_widget_empty));
        if (snapshot == null) return views;

        DateFormat format = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT,
                context.getResources().getConfiguration().getLocales().get(0));
        views.setTextViewText(R.id.favorite_widget_timestamp, context.getString(
                R.string.favorite_widget_timestamp, format.format(new Date(snapshot.capturedAtMs))));
        renderFavorite(context, views, snapshot, snapshot.stop, nowMs, format,
                R.id.favorite_widget_stop_title, R.id.favorite_widget_stop_eta,
                R.string.favorite_widget_stop_title);
        renderFavorite(context, views, snapshot, snapshot.line, nowMs, format,
                R.id.favorite_widget_line_title, R.id.favorite_widget_line_eta,
                R.string.favorite_widget_line_title);
        return views;
    }

    private static void renderFavorite(Context context, RemoteViews views, FavoriteWidgetSnapshot snapshot,
            FavoriteWidgetSnapshot.Favorite favorite, long nowMs, DateFormat format,
            int titleId, int etaId, int titleFormatId) {
        if (favorite == null) return;
        views.setTextViewText(titleId, context.getString(titleFormatId, favorite.title));
        FavoriteWidgetSnapshot.State state = snapshot.state(favorite, nowMs);
        // A live estimate wins while it is fresh; otherwise the timetable gives the next departures.
        if (state != FavoriteWidgetSnapshot.State.ESTIMATE && favorite.timetable != null) {
            List<FavoriteWidgetSnapshot.Departure> next = favorite.timetable.next(nowMs, DEPARTURES);
            if (!next.isEmpty()) {
                DateFormat clock = DateFormat.getTimeInstance(DateFormat.SHORT,
                        context.getResources().getConfiguration().getLocales().get(0));
                StringBuilder text = new StringBuilder();
                for (FavoriteWidgetSnapshot.Departure departure : next) {
                    if (text.length() > 0) text.append("  ·  ");
                    text.append(departure.line()).append(' ').append(clock.format(new Date(departure.atMs())));
                }
                views.setTextViewText(etaId, context.getString(R.string.favorite_widget_next, text));
                return;
            }
        }
        String status = switch (state) {
            case ESTIMATE -> context.getString(R.string.favorite_widget_estimate,
                    format.format(new Date(favorite.arrivalAtMs())));
            case SCHEDULE -> context.getString(R.string.favorite_widget_schedule,
                    format.format(new Date(favorite.arrivalAtMs())));
            case STALE -> context.getString(R.string.favorite_widget_stale);
            case OFF_ROUTE -> context.getString(R.string.favorite_widget_off_route);
            case NO_ETA, EMPTY -> context.getString(R.string.favorite_widget_no_eta);
        };
        views.setTextViewText(etaId, status);
    }
}
