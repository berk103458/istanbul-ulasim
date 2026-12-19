package com.berk.istanbululasim;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Pattern;
import org.json.JSONException;

/**
 * Favori hatlarda arıza ve iptal: duyurular yarım saatte bir, internet varken kontrol edilir (uygulama kapalıyken de).
 * Hangi hatların izlendiği cihazdan çıkmaz; kurumların herkese açık tüm duyuru listesi alınıp burada süzülür.
 */
public class DisruptionJob extends JobService {
    private static final String TAG = "DisruptionJob";
    private static final String PREFS = "line_alerts";
    private static final String CHANNEL = "line_alerts";
    private static final int JOB_ID = 7300;
    private static final int NOTIFICATION_BASE = 7400;
    private static final long PERIOD_MS = 30 * 60_000;
    private static final int MAX_SEEN = 300;
    private static final int MAX_PER_RUN = 3;
    private static final String METRO_URL = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetServiceStatuses";
    private static final String IETT_URL = "https://api.ibb.gov.tr/iett/UlasimDinamikVeri/Duyurular.asmx";
    private static final String IETT_BODY = "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
        + "<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\"><soap:Body>"
        + "<GetDuyurular_json xmlns=\"http://tempuri.org/\"></GetDuyurular_json></soap:Body></soap:Envelope>";
    // Raylı hat kodu: M1A, T5, F1, TF2, MARMARAY. Gerisi İETT hattıdır.
    private static final Pattern RAIL = Pattern.compile("(M|T|F|TF)\\d+[A-Z]?|MARMARAY|MR");

    private volatile Thread worker;

    static void watch(Context context, Set<String> lines) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Set<String> known = new HashSet<>(prefs.getStringSet("known", new HashSet<>()));
        known.retainAll(lines);
        prefs.edit().putStringSet("lines", new HashSet<>(lines)).putStringSet("known", known).apply();
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (lines.isEmpty()) {
            scheduler.cancel(JOB_ID);
            return;
        }
        for (JobInfo job : scheduler.getAllPendingJobs()) if (job.getId() == JOB_ID) return;
        scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, DisruptionJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(PERIOD_MS).setPersisted(true).build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        int hour = Calendar.getInstance(TimeZone.getTimeZone("Europe/Istanbul")).get(Calendar.HOUR_OF_DAY);
        // Gece bildirim atılmaz, kurumların servisi de boşuna yoklanmaz.
        if (hour >= 1 && hour < 6 || !NotificationManagerCompat.from(this).areNotificationsEnabled()) return false;
        worker = new Thread(() -> {
            try {
                check();
            } catch (RuntimeException e) {
                Log.w(TAG, "Could not check line announcements", e);
            }
            jobFinished(params, false);
        }, TAG);
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (worker != null) worker.interrupt();
        return false;
    }

    private void check() {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        Set<String> lines = new HashSet<>(prefs.getStringSet("lines", new HashSet<>()));
        Set<String> rail = new HashSet<>();
        for (String line : lines) if (RAIL.matcher(line).matches()) rail.add(line);
        Set<String> bus = new HashSet<>(lines);
        bus.removeAll(rail);
        Set<String> known = new HashSet<>(prefs.getStringSet("known", new HashSet<>()));
        Set<String> seen = new LinkedHashSet<>(List.of(prefs.getString("seen", "").split("\n")));
        List<DisruptionFeed.Item> found = new ArrayList<>();
        try {
            if (!rail.isEmpty()) {
                found.addAll(DisruptionFeed.fresh(DisruptionFeed.metro(request(METRO_URL, null)), rail, known, seen));
                known.addAll(rail);
            }
        } catch (IOException | JSONException e) {
            Log.w(TAG, "Metro status unavailable", e);
        }
        try {
            if (!bus.isEmpty()) {
                found.addAll(DisruptionFeed.fresh(DisruptionFeed.iett(request(IETT_URL, IETT_BODY)), bus, known, seen));
                known.addAll(bus);
            }
        } catch (IOException | JSONException e) {
            Log.w(TAG, "IETT announcements unavailable", e);
        }
        List<String> recent = new ArrayList<>(seen);
        if (recent.size() > MAX_SEEN) recent = recent.subList(recent.size() - MAX_SEEN, recent.size());
        prefs.edit().putStringSet("known", known).putString("seen", String.join("\n", recent)).apply();
        for (DisruptionFeed.Item item : found.subList(0, Math.min(MAX_PER_RUN, found.size()))) post(item);
    }

    private static String request(String address, String body) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(25_000);
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "text/xml; charset=utf-8");
                connection.setRequestProperty("SOAPAction", "\"http://tempuri.org/GetDuyurular_json\"");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
            ByteArrayOutputStream text = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            try (InputStream in = connection.getInputStream()) {
                for (int n; (n = in.read(buffer)) > 0; ) text.write(buffer, 0, n);
            }
            return new String(text.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            connection.disconnect();
        }
    }

    private void post(DisruptionFeed.Item item) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.line_alerts_channel),
                NotificationManager.IMPORTANCE_DEFAULT));
        }
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_journey_notification)
            .setContentTitle(getString(R.string.line_alert_title, item.line()))
            .setContentText(item.message())
            .setStyle(new NotificationCompat.BigTextStyle().bigText(item.message()))
            .setAutoCancel(true)
            .setContentIntent(open)
            .build();
        // Hat başına tek bildirim: yeni duyuru öncekinin yerine geçer.
        manager.notify(NOTIFICATION_BASE + Math.floorMod(item.line().hashCode(), 1000), notification);
    }
}
