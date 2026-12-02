package com.bihsumar.app.gps;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import com.bihsumar.app.MainActivity;
import com.bihsumar.app.R;

/**
 * Foreground service of type "location". While it runs the app counts as foreground for location
 * access, so tracking continues with the screen off WITHOUT ACCESS_BACKGROUND_LOCATION.
 * Uses the platform LocationManager (not Play Services) so it also works on devices without GMS.
 */
public class LocationService extends Service implements LocationListener {
    private static final String TAG = "LocationService";
    private static final String CHANNEL_ID = "track_recording";
    private static final int NOTIFICATION_ID = 1001;

    static final String EXTRA_INTERVAL_MS = "intervalMs";
    static final String EXTRA_DISTANCE_M = "distanceM";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";

    private boolean updatesRequested = false;

    static Intent startIntent(Context ctx, long intervalMs, float distanceM, String title, String text) {
        return new Intent(ctx, LocationService.class)
            .putExtra(EXTRA_INTERVAL_MS, intervalMs)
            .putExtra(EXTRA_DISTANCE_M, distanceM)
            .putExtra(EXTRA_TITLE, title)
            .putExtra(EXTRA_TEXT, text);
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent == null) {
            // Restarted by the system after process death: no JS side to receive fixes yet.
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!hasFineLocation()) {
            Log.w(TAG, "Location permission missing; refusing to start");
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notification = buildNotification(
            intent.getStringExtra(EXTRA_TITLE), intent.getStringExtra(EXTRA_TEXT));
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
        } catch (RuntimeException e) {
            // Android 12+: ForegroundServiceStartNotAllowedException; Android 14+: SecurityException.
            Log.e(TAG, "startForeground failed", e);
            stopSelf();
            return START_NOT_STICKY;
        }

        requestUpdates(
            intent.getLongExtra(EXTRA_INTERVAL_MS, 1000L),
            intent.getFloatExtra(EXTRA_DISTANCE_M, 0f));
        return START_NOT_STICKY;
    }

    private boolean hasFineLocation() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private void requestUpdates(long intervalMs, float distanceM) {
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            stopSelf();
            return;
        }
        if (updatesRequested) lm.removeUpdates(this);
        try {
            lm.requestLocationUpdates(
                LocationManager.GPS_PROVIDER, intervalMs, distanceM, this, Looper.getMainLooper());
            updatesRequested = true;
        } catch (SecurityException | IllegalArgumentException e) {
            Log.e(TAG, "requestLocationUpdates failed", e);
            stopSelf();
        }
    }

    private Notification buildNotification(@Nullable String title, @Nullable String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, getString(R.string.channel_tracking), NotificationManager.IMPORTANCE_LOW);
            nm.createNotificationChannel(channel);
        }
        PendingIntent open = PendingIntent.getActivity(
            this, 0,
            new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_track)
            .setContentTitle(title != null ? title : getString(R.string.app_name))
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    @Override
    public void onLocationChanged(@NonNull Location location) {
        FixBus.publish(location);
    }

    // Required on API < 30 where these are abstract.
    @Override public void onProviderEnabled(@NonNull String provider) {}
    @Override public void onProviderDisabled(@NonNull String provider) {}

    @Override
    public void onDestroy() {
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm != null && updatesRequested) lm.removeUpdates(this);
        updatesRequested = false;
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
