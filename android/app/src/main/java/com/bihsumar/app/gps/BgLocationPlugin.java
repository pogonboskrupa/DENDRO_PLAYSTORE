package com.bihsumar.app.gps;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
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
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** JS contract: src/core/platform/location.ts (BgLocationPlugin). */
@CapacitorPlugin(
    name = "BgLocation",
    permissions = {
        @Permission(alias = "location", strings = {
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_FINE_LOCATION
        }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class BgLocationPlugin extends Plugin {
    private static final String LOCATION = "location";
    private static final String NOTIFICATIONS = "notifications";

    @Override
    public void load() {
        FixBus.setListener(this::emit);
    }

    @Override
    protected void handleOnDestroy() {
        FixBus.setListener(null);
    }

    private static final String TAG = "BgLocation";
    private static final int MAX_READ = 5000;

    private static JSObject toJs(JournalFix f) {
        JSObject o = new JSObject();
        o.put("seq", f.seq);
        o.put("t", f.t);
        o.put("lat", f.lat);
        o.put("lon", f.lon);
        if (f.acc != null) o.put("acc", f.acc.doubleValue());
        if (f.ele != null) o.put("ele", f.ele.doubleValue());
        return o;
    }

    private void emit(String trackId, JournalFix fix) {
        JSObject o = toJs(fix);
        o.put("trackId", trackId);
        notifyListeners("fix", o);
    }

    private JSObject status() {
        JSObject s = new JSObject();
        s.put(LOCATION, getPermissionState(LOCATION).toString());
        // POST_NOTIFICATIONS is a runtime permission only from API 33.
        s.put(NOTIFICATIONS, Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ? getPermissionState(NOTIFICATIONS).toString()
            : PermissionState.GRANTED.toString());
        return s;
    }

    @Override
    @PluginMethod
    public void checkPermissions(PluginCall call) {
        call.resolve(status());
    }

    @Override
    @PluginMethod
    public void requestPermissions(PluginCall call) {
        List<String> aliases = new ArrayList<>();
        if (getPermissionState(LOCATION) != PermissionState.GRANTED) aliases.add(LOCATION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState(NOTIFICATIONS) != PermissionState.GRANTED) {
            aliases.add(NOTIFICATIONS);
        }
        if (aliases.isEmpty()) {
            call.resolve(status());
            return;
        }
        requestPermissionForAliases(aliases.toArray(new String[0]), call, "permissionsCallback");
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState(LOCATION) != PermissionState.GRANTED) {
            call.reject("Location permission not granted", "PERMISSION_DENIED");
            return;
        }
        String trackId = call.getString("trackId");
        if (!FixJournal.isSafeId(trackId)) {
            call.reject("Invalid trackId", "INVALID_ARGUMENT");
            return;
        }
        RecordingState state = new RecordingState(
            true, trackId,
            Math.max(500L, call.getLong("minIntervalMs", 1000L)),
            Math.max(0f, call.getFloat("minDistanceM", 0f)),
            call.getString("notificationTitle", ""),
            call.getString("notificationText", ""));
        state.save(getContext());
        try {
            ContextCompat.startForegroundService(getContext(), LocationService.startIntent(getContext()));
            call.resolve();
        } catch (IllegalStateException | SecurityException e) {
            state.withActive(false).save(getContext());
            call.reject("Could not start location service", "START_FAILED", e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        // Persist inactive BEFORE stopping, or a sticky restart could resume the recording.
        RecordingState.load(getContext()).withActive(false).save(getContext());
        getContext().stopService(new Intent(getContext(), LocationService.class));
        call.resolve();
    }

    /** active=false with a trackId means: a session ended (or was interrupted) and its journal may hold unsynced fixes. */
    @PluginMethod
    public void getStatus(PluginCall call) {
        RecordingState state = RecordingState.load(getContext());
        JSObject o = new JSObject();
        o.put("active", state.active && LocationService.isRunning());
        o.put("interrupted", state.active && !LocationService.isRunning());
        o.put("trackId", state.trackId);
        call.resolve(o);
    }

    @PluginMethod
    public void readJournal(PluginCall call) {
        String trackId = call.getString("trackId");
        if (!FixJournal.isSafeId(trackId)) {
            call.reject("Invalid trackId", "INVALID_ARGUMENT");
            return;
        }
        long after = call.getLong("afterSeq", 0L);
        int limit = Math.min(MAX_READ, Math.max(1, call.getInt("limit", MAX_READ)));
        // Disk I/O off the bridge thread's critical path is fine here: Capacitor runs plugin calls on a background handler.
        try {
            JSArray arr = new JSArray();
            for (JournalFix f : FixJournal.read(LocationService.journalDir(getContext()), trackId, after, limit)) arr.put(toJs(f));
            JSObject o = new JSObject();
            o.put("fixes", arr);
            call.resolve(o);
        } catch (IOException e) {
            Log.e(TAG, "readJournal failed", e);
            call.reject("Journal read failed", "IO_ERROR", e);
        }
    }

    /** Called by JS once every journal fix is safely in IndexedDB. Refuses to clear an active recording. */
    @PluginMethod
    public void clearJournal(PluginCall call) {
        String trackId = call.getString("trackId");
        if (!FixJournal.isSafeId(trackId)) {
            call.reject("Invalid trackId", "INVALID_ARGUMENT");
            return;
        }
        RecordingState state = RecordingState.load(getContext());
        if (state.active && trackId.equals(state.trackId)) {
            call.reject("Recording still active", "ACTIVE");
            return;
        }
        FixJournal.delete(LocationService.journalDir(getContext()), trackId);
        if (trackId.equals(state.trackId)) RecordingState.cleared().save(getContext());
        call.resolve();
    }
}
