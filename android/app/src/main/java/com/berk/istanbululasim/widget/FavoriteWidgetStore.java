package com.berk.istanbululasim.widget;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Log;

import org.json.JSONException;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Private, durable cache shared by the future snapshot writer and widget receiver in the app process. */
public final class FavoriteWidgetStore {
    private static final String TAG = "FavoriteWidgetStore";
    private static final Object LOCK = new Object();
    private final AtomicFile file;

    public FavoriteWidgetStore(Context context) {
        this(new File(context.getNoBackupFilesDir(), "favorite-widget.json"));
    }

    FavoriteWidgetStore(File file) {
        this.file = new AtomicFile(file);
    }

    /**
     * Replace the entire snapshot. The caller should run this disk operation off the main thread
     * and refresh widget instances after a successful write. Older snapshots are ignored.
     * Callers should submit snapshots in order when their capture timestamps are equal.
     */
    public boolean replace(String json) throws JSONException, IOException {
        long nowMs = System.currentTimeMillis();
        byte[] data = json.getBytes(StandardCharsets.UTF_8);
        FavoriteWidgetSnapshot incoming = parse(data);
        if (incoming.capturedAtMs > nowMs) {
            throw new JSONException("Snapshot capture time is in the future");
        }

        synchronized (LOCK) {
            FavoriteWidgetSnapshot current = read();
            if (current != null && current.capturedAtMs <= nowMs
                    && incoming.capturedAtMs < current.capturedAtMs) {
                return false;
            }
            FileOutputStream output = file.startWrite();
            try {
                output.write(data);
            } catch (IOException failure) {
                file.failWrite(output);
                throw failure;
            }
            file.finishWrite(output);
            if (!Arrays.equals(data, file.readFully())) {
                throw new IOException("Widget snapshot replacement did not persist");
            }
            return true;
        }
    }

    FavoriteWidgetSnapshot read() {
        synchronized (LOCK) {
            try {
                return parse(file.readFully());
            } catch (FileNotFoundException missing) {
                return null;
            } catch (IOException | JSONException invalidCache) {
                Log.w(TAG, "Unable to read widget snapshot", invalidCache);
                return null;
            }
        }
    }

    private static FavoriteWidgetSnapshot parse(byte[] data) throws JSONException {
        if (data.length > FavoriteWidgetSnapshot.MAX_BYTES) {
            throw new JSONException("Widget snapshot exceeds the size limit");
        }
        return FavoriteWidgetSnapshot.parse(new String(data, StandardCharsets.UTF_8));
    }
}
