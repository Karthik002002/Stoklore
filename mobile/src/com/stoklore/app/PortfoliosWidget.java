package com.stoklore.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Home-screen widget drawn by Widgets (refreshed after every background pass). */
public class PortfoliosWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { HoldingsWidget.update(c); }
}
