package com.stoklore.app;

import android.app.PendingIntent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** The pull-down (Quick Settings) tile: opens "Before you spend" over whatever app is in front. */
public class SpendTile extends TileService {
    @Override
    public void onStartListening() {
        Tile t = getQsTile();
        if (t == null) return;
        t.setState(Tile.STATE_INACTIVE);
        if (Build.VERSION.SDK_INT >= 29) t.setSubtitle("Before you spend");
        t.updateTile();
    }

    @Override
    public void onClick() { if (isLocked()) unlockAndRun(this::ask); else ask(); }

    @SuppressWarnings("deprecation")
    private void ask() {
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 161, SpendActivity.intent(this, true), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        else startActivityAndCollapse(SpendActivity.intent(this, true));
    }
}
