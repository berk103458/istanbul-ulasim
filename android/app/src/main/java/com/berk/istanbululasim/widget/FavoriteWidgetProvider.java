package com.berk.istanbululasim.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;

import com.berk.istanbululasim.MainActivity;
import com.berk.istanbululasim.R;

import java.text.DateFormat;
import java.util.Date;

/** Renders only the last local snapshot whenever the host or the app requests an update. */
public final class FavoriteWidgetProvider extends AppWidgetProvider {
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

    private static void update(Context context, AppWidgetManager manager, int[] widgetIds) {
        if (widgetIds.length == 0) return;
        FavoriteWidgetSnapshot snapshot = new FavoriteWidgetStore(context).read();
        manager.updateAppWidget(widgetIds, render(context, snapshot, System.currentTimeMillis()));
    }

    static RemoteViews render(Context context, FavoriteWidgetSnapshot snapshot, long nowMs) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.favorite_widget);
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
        String status = switch (snapshot.state(favorite, nowMs)) {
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
