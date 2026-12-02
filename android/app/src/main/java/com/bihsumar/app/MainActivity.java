package com.bihsumar.app;

import android.os.Bundle;
import com.bihsumar.app.gps.BgLocationPlugin;
import com.bihsumar.app.maps.OfflineMapsPlugin;
import com.bihsumar.app.maps.OnlineTilesPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge is created in super.onCreate.
        registerPlugin(BgLocationPlugin.class);
        registerPlugin(OfflineMapsPlugin.class);
        registerPlugin(OnlineTilesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
