package com.berk.istanbululasim;

import android.os.Bundle;
import com.berk.istanbululasim.widget.FavoriteWidgetPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileExportPlugin.class);
        registerPlugin(JourneyPlugin.class);
        registerPlugin(AlertsPlugin.class);
        registerPlugin(FavoriteWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
