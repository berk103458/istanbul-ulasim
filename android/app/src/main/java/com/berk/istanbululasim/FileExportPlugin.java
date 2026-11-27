package com.berk.istanbululasim;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "FileExport")
public class FileExportPlugin extends Plugin {

    private static final String DEFAULT_FILENAME = "istanbul-ulasim-favoriler.json";
    private static final String DEFAULT_MIME = "application/json";

    @PluginMethod
    public void saveJson(PluginCall call) {
        String content = call.getString("content");
        if (content == null) {
            call.reject("Backup content is required.", "invalid-args");
            return;
        }

        String safeFilename = sanitizeFilename(call.getString("filename", DEFAULT_FILENAME));
        String cleanMime = normalizeMimeType(call.getString("mimeType", DEFAULT_MIME));

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(cleanMime);
        intent.putExtra(Intent.EXTRA_TITLE, safeFilename);

        try {
            startActivityForResult(call, intent, "handleCreateDocumentResult");
        } catch (ActivityNotFoundException | SecurityException ex) {
            call.reject("System file save dialog is unavailable.", "export-unavailable", ex);
        }
    }

    @ActivityCallback
    private void handleCreateDocumentResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }

        if (result == null || result.getResultCode() == Activity.RESULT_CANCELED) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("System file save did not complete.", "export-failed");
            return;
        }

        Intent data = result.getData();
        Uri uri = data != null ? data.getData() : null;
        if (uri == null) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        String content = call.getString("content");
        if (content == null) {
            call.reject("Backup content is missing.", "invalid-args");
            return;
        }

        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        try {
            ContentResolver resolver = getContext().getContentResolver();
            try (OutputStream out = openTruncatedOutputStream(resolver, uri)) {
                if (out == null) {
                    call.reject("Could not open destination file stream.", "write-failed");
                    return;
                }
                out.write(bytes);
                out.flush();
            }

            String displayName = queryDisplayName(resolver, uri);
            if (displayName == null || displayName.isEmpty()) {
                displayName = sanitizeFilename(call.getString("filename", DEFAULT_FILENAME));
            }

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("cancelled", false);
            ret.put("uri", uri.toString());
            ret.put("filename", displayName);
            ret.put("bytes", bytes.length);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("Could not write backup file: " + ex.getMessage(), "write-failed", ex);
        }
    }

    private static OutputStream openTruncatedOutputStream(ContentResolver resolver, Uri uri) throws IOException {
        try {
            OutputStream out = resolver.openOutputStream(uri, "wt");
            if (out != null) {
                return out;
            }
        } catch (IllegalArgumentException | UnsupportedOperationException ignored) {
            // Fall back to default write mode if a document provider rejects "wt".
        }
        return resolver.openOutputStream(uri);
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    return cursor.getString(index);
                }
            }
        } catch (Exception ignored) {
            // Display name lookup is best-effort after writing bytes.
        }
        return null;
    }

    private static String sanitizeFilename(String raw) {
        if (raw == null) {
            return DEFAULT_FILENAME;
        }
        String cleaned = raw.replaceAll("[\\\\/\\r\\n\\u0000]+", "_").trim();
        return cleaned.isEmpty() ? DEFAULT_FILENAME : cleaned;
    }

    private static String normalizeMimeType(String raw) {
        if (raw == null) {
            return DEFAULT_MIME;
        }
        int semicolon = raw.indexOf(';');
        String base = (semicolon >= 0 ? raw.substring(0, semicolon) : raw).trim();
        return base.isEmpty() ? DEFAULT_MIME : base;
    }
}
