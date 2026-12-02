package com.bihsumar.app.maps;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Imports MBTiles/SQLiteDB via the system file picker (SAF: no storage permission) by streaming
 * the file into private storage, and installs the tile-serving WebViewClient.
 * JS contract: src/map/offlineMaps.ts.
 */
@CapacitorPlugin(name = "OfflineMaps")
public class OfflineMapsPlugin extends Plugin {
    private static final String TAG = "OfflineMaps";
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        bridge.executeOnMainThread(() -> bridge.setWebViewClient(new TileWebViewClient(bridge)));
    }

    @Override
    protected void handleOnDestroy() {
        io.shutdown();
    }

    @PluginMethod
    public void importMap(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*");
        startActivityForResult(call, intent, "onPicked");
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() != null ? result.getData().getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.reject("Cancelled", "CANCELLED");
            return;
        }
        io.execute(() -> copyAndOpen(call, uri));
    }

    private void copyAndOpen(PluginCall call, Uri uri) {
        ContentResolver cr = getContext().getContentResolver();
        String displayName = "map";
        long total = -1;
        try (Cursor c = cr.query(uri, new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                if (!c.isNull(0)) displayName = c.getString(0);
                if (!c.isNull(1)) total = c.getLong(1);
            }
        } catch (RuntimeException ignored) {
        }

        File dir = MapRegistry.dir(getContext());
        if (!dir.isDirectory() && !dir.mkdirs()) {
            call.reject("Cannot create map directory", "IO_ERROR");
            return;
        }
        if (total > 0 && dir.getUsableSpace() < total + 50L * 1024 * 1024) {
            call.reject("Not enough free space", "NO_SPACE");
            return;
        }

        String id = UUID.randomUUID().toString();
        File part = new File(dir, id + ".part");
        try (InputStream in = cr.openInputStream(uri); OutputStream out = new FileOutputStream(part)) {
            if (in == null) throw new IOException("Cannot open file");
            byte[] buf = new byte[1 << 16];
            long copied = 0;
            long lastReport = 0;
            int n;
            boolean headerChecked = false;
            while ((n = in.read(buf)) > 0) {
                if (!headerChecked) {
                    if (!TileMath.isSqliteHeader(buf)) throw new IllegalArgumentException("Not a SQLite file");
                    headerChecked = true;
                }
                out.write(buf, 0, n);
                copied += n;
                if (copied - lastReport > 4L * 1024 * 1024) {
                    lastReport = copied;
                    JSObject p = new JSObject();
                    p.put("copied", copied);
                    p.put("total", total);
                    notifyListeners("importProgress", p);
                }
            }
            if (!headerChecked) throw new IllegalArgumentException("Empty file");
        } catch (IllegalArgumentException e) {
            part.delete();
            call.reject(e.getMessage(), "INVALID_FILE");
            return;
        } catch (IOException | SecurityException e) {
            part.delete();
            Log.e(TAG, "Copy failed", e);
            call.reject("Copy failed", "IO_ERROR", e);
            return;
        }

        String ext = displayName.toLowerCase(java.util.Locale.ROOT).endsWith(".sqlitedb") ? ".sqlitedb" : ".mbtiles";
        JSObject info;
        try (MapDatabase db = MapDatabase.open(part)) {
            info = db.describe();
            ext = db.format == MapDatabase.Format.SQLITEDB ? ".sqlitedb" : ".mbtiles";
        } catch (IllegalArgumentException e) {
            part.delete();
            call.reject(e.getMessage(), "INVALID_FILE");
            return;
        }
        File target = new File(dir, id + ext);
        if (!part.renameTo(target)) {
            part.delete();
            call.reject("Rename failed", "IO_ERROR");
            return;
        }
        info.put("id", id);
        info.put("fileName", displayName);
        call.resolve(info);
    }

    @PluginMethod
    public void deleteMap(PluginCall call) {
        String id = call.getString("id");
        if (!TileMath.isValidId(id)) {
            call.reject("Invalid id", "INVALID_ARGUMENT");
            return;
        }
        MapRegistry.evict(id);
        File f = MapRegistry.fileFor(getContext(), id);
        if (f != null && !f.delete()) {
            call.reject("Delete failed", "IO_ERROR");
            return;
        }
        call.resolve();
    }

    /** Ids of map files on disk, so JS can reconcile its registry (e.g. after a restore). */
    @PluginMethod
    public void listFiles(PluginCall call) {
        JSArray ids = new JSArray();
        File[] files = MapRegistry.dir(getContext()).listFiles();
        if (files != null) {
            for (File f : files) {
                String name = f.getName();
                for (String ext : MapRegistry.EXTENSIONS) {
                    if (name.endsWith(ext)) ids.put(name.substring(0, name.length() - ext.length()));
                }
                // Leftovers from an import killed mid-copy.
                if (name.endsWith(".part")) f.delete();
            }
        }
        JSObject o = new JSObject();
        o.put("ids", ids);
        call.resolve(o);
    }
}
