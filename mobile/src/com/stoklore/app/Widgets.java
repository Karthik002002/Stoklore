package com.stoklore.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** The smaller widgets, all drawn from the last background pass (portfolio_state.json):
 *  Today (1x1), Goal, Quick spend and Savings (these two take taps: Taps), Movers, Watchlist, Indices, Sectors, Portfolios and Recent alerts (five rows each).
 *  "Hide amounts" (portfolio.json "hide") turns every rupee figure of your own into ₹ ••••; percentages stay,
 *  and market numbers (index levels, stock prices) are public so they stay too. A row tap opens what it shows. */
final class Widgets {
    private Widgets() {}
    private static final int UP = 0xff2ebd85, DOWN = 0xffef5350, MUTED = 0xff7d848d;
    static final String MASK = Portfolio.MASK;
    private static final int[][] ROWS = {
        {R.id.r1, R.id.r1s, R.id.r1p, R.id.r1c}, {R.id.r2, R.id.r2s, R.id.r2p, R.id.r2c}, {R.id.r3, R.id.r3s, R.id.r3p, R.id.r3c},
        {R.id.r4, R.id.r4s, R.id.r4p, R.id.r4c}, {R.id.r5, R.id.r5s, R.id.r5p, R.id.r5c}};

    /** One row: label, middle text, the coloured right text (a % or a time), its sign (NaN = grey), the route. */
    private static final class Row {
        final String label, mid, right, route; final double sign;
        Row(String label, String mid, String right, double sign, String route) { this.label = label; this.mid = mid; this.right = right; this.sign = sign; this.route = route; }
    }

    static boolean has(Context c, Class<?> cls) { return ids(c, cls).length > 0; }
    private static int[] ids(Context c, Class<?> cls) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, cls)); }

    private static PendingIntent open(Context c, String route, int code) {
        Intent i = new Intent(c, MainActivity.class).putExtra("route", route).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Rupee amounts in a message (an alert, a summary) masked when amounts are hidden. */
    static String mask(String s, boolean hide) { return Portfolio.mask(s, hide); }

    static void updateAll(Context c, JSONObject pf, JSONObject st) {
        boolean hide = pf.optBoolean("hide");
        today(c, st, hide);
        goal(c, pf, st, hide || pf.optBoolean("hideNw"));
        spend(c, pf);
        savings(c, pf);
        JSONObject px = st.optJSONObject("lastPx"), pct = st.optJSONObject("lastPct");
        list(c, MoversWidget.class, "HOLDINGS · TODAY'S MOVERS", stocks(movers(pf, pct), px, pct), "Prices arrive with the next update", 20);
        list(c, WatchWidget.class, "WATCHLIST", watched(pf, px, pct), "Star stocks in Stoklore to follow them here", 40);
        list(c, IndicesWidget.class, "INDICES", market(st.optJSONArray("indices"), true), "Index levels arrive in market hours", 60);
        list(c, SectorsWidget.class, "SECTORS · TODAY", market(st.optJSONArray("sectors"), false), "Sector moves arrive in market hours", 80);
        list(c, PortfoliosWidget.class, "PORTFOLIOS", portfolios(st.optJSONArray("pfTotals"), hide), "Add holdings in Stoklore", 100);
        list(c, AlertsWidget.class, "RECENT ALERTS", alerts(st.optJSONArray("log"), hide), "No alerts fired yet", 120);
    }

    private static void today(Context c, JSONObject st, boolean hide) {
        int[] ids = ids(c, TodayWidget.class);
        if (ids.length == 0) return;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        if (!st.has("lastValue")) { v.setTextViewText(R.id.w_value, "—"); v.setTextViewText(R.id.w_day, "no update yet"); }
        else {
            double day = st.optDouble("lastDay", 0);
            v.setTextViewText(R.id.w_value, Portfolio.pct(st.optDouble("lastDayPct", 0)));
            v.setTextColor(R.id.w_value, day >= 0 ? UP : DOWN);
            v.setTextViewText(R.id.w_day, hide ? "today" : Portfolio.signed(day));
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "holdings", 8));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }

    /** The nearest goal still ahead: "House 62%", its bar, "₹400 to save today". */
    private static void goal(Context c, JSONObject pf, JSONObject st, boolean hide) {
        int[] ids = ids(c, GoalWidget.class);
        if (ids.length == 0) return;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_goal);
        String today = java.time.LocalDate.now(PortfolioJob.IST).toString();
        JSONObject g = PortfolioJob.nextGoal(pf, st, today);
        v.setViewVisibility(R.id.w_bar, g == null ? View.GONE : View.VISIBLE);
        if (g == null) { v.setTextViewText(R.id.w_value, "No goal ahead"); v.setTextViewText(R.id.w_day, "Add one with a date in Wealth → Goals"); }
        else {
            double have = PortfolioJob.goalHave(pf, st, g), need = g.optDouble("amount");
            int pct = (int) Math.max(0, Math.floor(have / need * 100));
            v.setTextViewText(R.id.w_value, g.optString("name") + " " + pct + "%");
            v.setProgressBar(R.id.w_bar, 100, pct, false);
            v.setTextViewText(R.id.w_day, mask(Portfolio.inr(Portfolio.perDay(have, need, g.optString("on"), today)), hide) + " to save today");
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "goals", 140));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }

    /** Quick spend: today's total against the daily limit; each button is a tap saved by Taps. */
    private static void spend(Context c, JSONObject pf) {
        int[] ids = ids(c, SpendWidget.class);
        if (ids.length == 0) return;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_spend);
        double now = Taps.spentOn(pf, Taps.today()), lim = Taps.limit(pf);
        boolean over = lim > 0 && now > lim;
        v.setTextViewText(R.id.w_value, "Today " + Taps.todayText(pf));
        v.setTextColor(R.id.w_value, over ? DOWN : 0xffd5d9de);
        v.setViewVisibility(R.id.w_bar, lim > 0 && !over ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.w_over, over ? View.VISIBLE : View.GONE);
        v.setProgressBar(R.id.w_bar, 100, lim > 0 && now > 0 ? (int) Math.min(100, now / lim * 100) : 0, false);
        v.setProgressBar(R.id.w_over, 100, 100, false);
        v.setOnClickPendingIntent(R.id.b1, Taps.act(c, "spend:50"));
        v.setOnClickPendingIntent(R.id.b2, Taps.act(c, "spend:100"));
        v.setOnClickPendingIntent(R.id.b3, Taps.act(c, "spend:500"));
        v.setOnClickPendingIntent(R.id.b4, PendingIntent.getActivity(c, 160, SpendActivity.intent(c, false), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        undo(c, v, Taps.lastUndo(c, "spend", Taps.today()), View.INVISIBLE);
        v.setOnClickPendingIntent(R.id.w_root, open(c, "goals", 141));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }

    private static void undo(Context c, RemoteViews v, JSONObject last, int none) {
        v.setViewVisibility(R.id.b5, last == null ? none : View.VISIBLE);
        if (last != null) v.setOnClickPendingIntent(R.id.b5, Taps.act(c, "undo:" + last.optLong("id")));
    }

    /** Savings checklist: this month's contributions by their day. Five rows; with more, unanswered ones come first. */
    private static void savings(Context c, JSONObject pf) {
        int[] ids = ids(c, SavingsWidget.class);
        if (ids.length == 0) return;
        String today = Taps.today(), month = today.substring(0, 7);
        List<JSONObject> as = new ArrayList<>();
        JSONArray all = pf.optJSONArray("assets");
        for (int i = 0; all != null && i < all.length(); i++) if (Taps.saves(all.optJSONObject(i), month)) as.add(all.optJSONObject(i));
        as.sort((a, b) -> Integer.compare(a.optJSONObject("sip").optInt("day"), b.optJSONObject("sip").optInt("day")));
        int done = 0;
        for (JSONObject a : as) if (Taps.monthly(a, month) != null) done++;
        if (as.size() > 5) as.sort((a, b) -> Boolean.compare(Taps.monthly(a, month) != null, Taps.monthly(b, month) != null));
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_savings);
        v.setTextViewText(R.id.w_title, as.isEmpty() ? "THIS MONTH'S SAVINGS" : "THIS MONTH'S SAVINGS · " + done + " OF " + as.size());
        v.setViewVisibility(R.id.w_empty, as.isEmpty() ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.w_empty, "Set a monthly contribution on a net worth item to tick it off here.");
        v.removeAllViews(R.id.w_rows);
        for (int i = 0; i < as.size() && i < 5; i++) {
            JSONObject a = as.get(i), got = Taps.monthly(a, month);
            boolean skipped = got != null && !(got.optDouble("amt", 0) > 0);
            RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_savings_row);
            r.setTextViewText(R.id.r1s, a.optString("name"));
            r.setTextViewText(R.id.r1p, skipped ? "skipped" : mask(Portfolio.inr(got != null ? got.optDouble("amt") : a.optJSONObject("sip").optDouble("amt")), Taps.hidden(pf)));
            r.setTextViewText(R.id.r1c, got == null ? "☐" : skipped ? "–" : "✓");
            r.setContentDescription(R.id.r1c, got == null ? "Mark " + a.optString("name") + " as saved" : skipped ? "Skipped" : "Saved");
            if (got != null) for (int x : new int[]{R.id.r1s, R.id.r1p}) r.setTextColor(x, MUTED);
            r.setTextColor(R.id.r1c, got == null ? 0xffd5d9de : skipped ? MUTED : UP);
            if (got == null) r.setOnClickPendingIntent(R.id.r1c, Taps.act(c, "sip:" + month + ":" + a.optString("id")));
            v.addView(R.id.w_rows, r);
        }
        int n = Taps.streak(pf);
        v.setTextViewText(R.id.w_day, as.isEmpty() ? "" : (n > 0 ? "Streak: " + n + (n == 1 ? " month" : " months") : "No streak yet") + (as.size() > 5 ? " · " + (as.size() - 5) + " more in the app" : ""));
        JSONObject last = Taps.lastUndo(c, "sip", month);
        undo(c, v, last, View.GONE);
        if (last != null) v.setTextViewText(R.id.b5, "Undo " + last.optString("name"));
        v.setOnClickPendingIntent(R.id.w_root, open(c, "nw", 142));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }

    /** Held stocks with a move today, biggest move (either way) first. */
    private static List<String> movers(JSONObject pf, JSONObject pct) {
        List<String> out = new ArrayList<>();
        JSONArray hs = pf.optJSONArray("holdings");
        for (int i = 0; hs != null && pct != null && i < hs.length(); i++) {
            String s = hs.optJSONObject(i).optString("sym");
            if (pct.has(s) && !out.contains(s) && !"mf".equals(hs.optJSONObject(i).optString("kind"))) out.add(s);
        }
        out.sort((a, b) -> Double.compare(Math.abs(pct.optDouble(b, 0)), Math.abs(pct.optDouble(a, 0))));
        return out;
    }

    private static List<Row> watched(JSONObject pf, JSONObject px, JSONObject pct) {
        List<Row> out = new ArrayList<>();
        JSONArray ws = pf.optJSONArray("watch");
        for (int i = 0; ws != null && i < ws.length(); i++) {
            JSONObject w = ws.optJSONObject(i);
            Row r = stocks(java.util.Collections.singletonList(w.optString("sym")), px, pct).get(0);
            out.add("mf".equals(w.optString("kind")) ? new Row(w.optString("name"), r.mid, r.right, r.sign, "fund/" + w.optString("code")) : r);
        }
        return out;
    }

    private static List<Row> stocks(List<String> syms, JSONObject px, JSONObject pct) {
        List<Row> out = new ArrayList<>();
        for (String s : syms) {
            double p = px == null ? Double.NaN : px.optDouble(s, Double.NaN), d = pct == null ? Double.NaN : pct.optDouble(s, Double.NaN);
            out.add(new Row(s, Double.isNaN(p) ? "—" : Portfolio.inr2(p), Double.isNaN(d) ? "—" : Portfolio.pct(d), d, "stock/" + s));
        }
        return out;
    }

    /** [[name, level, pct, route]] from the job (indices: level shown; sectors: only the move). */
    private static List<Row> market(JSONArray a, boolean level) {
        List<Row> out = new ArrayList<>();
        for (int i = 0; a != null && i < a.length(); i++) {
            JSONArray r = a.optJSONArray(i);
            if (r == null) continue;
            double v = r.optDouble(1, Double.NaN), d = r.optDouble(2, Double.NaN);
            out.add(new Row(r.optString(0), level && !Double.isNaN(v) ? Portfolio.money(v, 2).replace("₹", "") : "", Double.isNaN(d) ? "—" : Portfolio.pct(d), d, r.optString(3, "markets")));
        }
        return out;
    }

    /** [[name, value, dayPct]] per portfolio. */
    private static List<Row> portfolios(JSONArray a, boolean hide) {
        List<Row> out = new ArrayList<>();
        for (int i = 0; a != null && i < a.length(); i++) {
            JSONArray r = a.optJSONArray(i);
            if (r == null) continue;
            double v = r.optDouble(1, Double.NaN), d = r.optDouble(2, Double.NaN);
            out.add(new Row(r.optString(0), hide ? MASK : Double.isNaN(v) ? "—" : Portfolio.inr(v), Double.isNaN(d) ? "—" : Portfolio.pct(d), d, "holdings"));
        }
        return out;
    }

    /** The job's alert log, newest first. */
    private static List<Row> alerts(JSONArray log, boolean hide) {
        List<Row> out = new ArrayList<>();
        DateTimeFormatter tf = DateTimeFormatter.ofPattern("HH:mm"), df = DateTimeFormatter.ofPattern("d MMM");
        String today = java.time.LocalDate.now(PortfolioJob.IST).toString();
        for (int i = log == null ? -1 : log.length() - 1; i >= 0 && out.size() < 5; i--) {
            JSONObject e = log.optJSONObject(i);
            if (e == null) continue;
            java.time.ZonedDateTime t = Instant.ofEpochMilli(e.optLong("t")).atZone(PortfolioJob.IST);
            out.add(new Row(mask(e.optString("msg"), hide), "", (t.toLocalDate().toString().equals(today) ? tf : df).format(t), Double.NaN, "holdings"));
        }
        return out;
    }

    private static void list(Context c, Class<?> cls, String title, List<Row> rows, String empty, int code) {
        int[] ids = ids(c, cls);
        if (ids.length == 0) return;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_list);
        v.setTextViewText(R.id.w_title, title);
        v.setViewVisibility(R.id.w_empty, rows.isEmpty() ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.w_empty, rows.isEmpty() ? empty : "");
        for (int i = 0; i < ROWS.length; i++) {
            int[] r = ROWS[i];
            if (i >= rows.size()) { v.setViewVisibility(r[0], View.GONE); continue; }
            Row x = rows.get(i);
            v.setViewVisibility(r[0], View.VISIBLE);
            v.setTextViewText(r[1], x.label);
            v.setTextViewText(r[2], x.mid);
            v.setTextViewText(r[3], x.right);
            v.setTextColor(r[3], Double.isNaN(x.sign) || x.sign == 0 ? MUTED : x.sign > 0 ? UP : DOWN);
            v.setOnClickPendingIntent(r[0], open(c, x.route, code + i));
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "holdings", code + 9));
        AppWidgetManager.getInstance(c).updateAppWidget(ids, v);
    }
}
