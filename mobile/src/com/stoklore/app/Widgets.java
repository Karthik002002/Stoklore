package com.stoklore.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** The smaller widgets: Today (1x1: today's % and ₹), Movers (the 5 holdings that moved most today) and
 *  Watchlist (up to 5 watched stocks). All read the last background pass (portfolio_state.json: lastPx,
 *  lastPct); a row tap opens that stock, anywhere else opens Holdings. */
final class Widgets {
    private Widgets() {}
    private static final int UP = 0xff2ebd85, DOWN = 0xffef5350, MUTED = 0xff7d848d;
    private static final int[][] ROWS = {
        {R.id.r1, R.id.r1s, R.id.r1p, R.id.r1c}, {R.id.r2, R.id.r2s, R.id.r2p, R.id.r2c}, {R.id.r3, R.id.r3s, R.id.r3p, R.id.r3c},
        {R.id.r4, R.id.r4s, R.id.r4p, R.id.r4c}, {R.id.r5, R.id.r5s, R.id.r5p, R.id.r5c}};

    static boolean has(Context c, Class<?> cls) { return ids(c, cls).length > 0; }
    private static int[] ids(Context c, Class<?> cls) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, cls)); }

    private static PendingIntent open(Context c, String route, int code) {
        Intent i = new Intent(c, MainActivity.class).putExtra("route", route).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void updateAll(Context c, JSONObject pf, JSONObject st) {
        today(c, pf, st);
        list(c, MoversWidget.class, "HOLDINGS · TODAY'S MOVERS", movers(pf, st), "Prices arrive with the next update", pf, 20);
        list(c, WatchWidget.class, "WATCHLIST", watched(pf), "Star stocks in Stoklore to follow them here", pf, 40);
    }

    private static void today(Context c, JSONObject pf, JSONObject st) {
        int[] ids = ids(c, TodayWidget.class);
        if (ids.length == 0) return;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        if (!st.has("lastValue")) { v.setTextViewText(R.id.w_value, "—"); v.setTextViewText(R.id.w_day, "no update yet"); }
        else {
            double day = st.optDouble("lastDay", 0);
            v.setTextViewText(R.id.w_value, Portfolio.pct(st.optDouble("lastDayPct", 0)));
            v.setTextColor(R.id.w_value, day >= 0 ? UP : DOWN);
            v.setTextViewText(R.id.w_day, Portfolio.signed(day));
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "holdings", 8));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }

    /** Held stocks with a move today, biggest move (either way) first. */
    private static List<String> movers(JSONObject pf, JSONObject st) {
        JSONObject pct = st.optJSONObject("lastPct");
        List<String> out = new ArrayList<>();
        JSONArray hs = pf.optJSONArray("holdings");
        for (int i = 0; hs != null && pct != null && i < hs.length(); i++) {
            String s = hs.optJSONObject(i).optString("sym");
            if (pct.has(s) && !out.contains(s) && !"mf".equals(hs.optJSONObject(i).optString("kind"))) out.add(s);
        }
        final JSONObject p = pct;
        out.sort((a, b) -> Double.compare(Math.abs(p.optDouble(b, 0)), Math.abs(p.optDouble(a, 0))));
        return out;
    }

    private static List<String> watched(JSONObject pf) {
        List<String> out = new ArrayList<>();
        JSONArray ws = pf.optJSONArray("watch");
        for (int i = 0; ws != null && i < ws.length(); i++) out.add(ws.optJSONObject(i).optString("sym"));
        return out;
    }

    private static void list(Context c, Class<?> cls, String title, List<String> syms, String empty, JSONObject pf, int code) {
        int[] ids = ids(c, cls);
        if (ids.length == 0) return;
        JSONObject st = PortfolioJob.read(c, PortfolioJob.STATE), px = st.optJSONObject("lastPx"), pct = st.optJSONObject("lastPct");
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_list);
        v.setTextViewText(R.id.w_title, title);
        v.setViewVisibility(R.id.w_empty, syms.isEmpty() ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.w_empty, syms.isEmpty() ? empty : "");
        for (int i = 0; i < ROWS.length; i++) {
            int[] r = ROWS[i];
            if (i >= syms.size()) { v.setViewVisibility(r[0], View.GONE); continue; }
            String s = syms.get(i);
            double p = px == null ? Double.NaN : px.optDouble(s, Double.NaN), d = pct == null ? Double.NaN : pct.optDouble(s, Double.NaN);
            v.setViewVisibility(r[0], View.VISIBLE);
            v.setTextViewText(r[1], s);
            v.setTextViewText(r[2], Double.isNaN(p) ? "—" : Portfolio.inr2(p));
            v.setTextViewText(r[3], Double.isNaN(d) ? "—" : Portfolio.pct(d));
            v.setTextColor(r[3], Double.isNaN(d) || d == 0 ? MUTED : d > 0 ? UP : DOWN);
            v.setOnClickPendingIntent(r[0], open(c, "stock/" + s, code + i));
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "holdings", code + 9));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }
}
