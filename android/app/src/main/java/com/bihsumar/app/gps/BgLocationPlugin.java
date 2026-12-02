package com.bihsumar.app.gps;

import android.Manifest;
import android.content.Intent;
import android.location.Location;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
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

    private void emit(Location l) {
        JSObject fix = new JSObject();
        fix.put("lat", l.getLatitude());
        fix.put("lon", l.getLongitude());
        fix.put("t", l.getTime());
        if (l.hasAccuracy()) fix.put("acc", (double) l.getAccuracy());
        if (l.hasAltitude()) fix.put("ele", l.getAltitude());
        notifyListeners("fix", fix);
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
        long interval = Math.max(500L, call.getLong("minIntervalMs", 1000L));
        float distance = Math.max(0f, call.getFloat("minDistanceM", 0f));
        Intent intent = LocationService.startIntent(
            getContext(), interval, distance,
            call.getString("notificationTitle", ""), call.getString("notificationText", ""));
        try {
            ContextCompat.startForegroundService(getContext(), intent);
            call.resolve();
        } catch (IllegalStateException | SecurityException e) {
            call.reject("Could not start location service", "START_FAILED", e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), LocationService.class));
        call.resolve();
    }
}
