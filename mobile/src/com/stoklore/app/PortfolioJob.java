package com.stoklore.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Every 15 minutes (Android's shortest repeat): during NSE hours, price the holdings, check the alerts and
 *  post the open / hourly / close summaries. The page owns portfolio.json (holdings, alerts, notify); this
 *  job owns portfolio_state.json (alert states, what was sent, last values, value history). */
public class PortfolioJob extends JobService {
    static final int JOB_ID = 4711;
    static final Object LOCK = new Object(); // page and job share these files in one process
    static final String PORTFOLIO = "portfolio.json", STATE = "portfolio_state.json";
    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    private static final String ET_SECTORS = "https://etmarketsapis.indiatimes.com/ET_Stats/sectorperformance?pagesize=100&pageno=1&marketcap=&exchange=NSE";

    @Override
    public boolean onStartJob(final JobParameters params) {
        Http.logDir = getFilesDir();
        Http.noGithub = Store.PLAY;
        new Thread(() -> {
            try { run(this, false); } catch (Throwable e) { android.util.Log.w("Stoklore", "job pass failed", e); } // next pass tries again
            try { jobFinished(params, false); } catch (Throwable ignored) { /* already stopped */ }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }

    /** Runs the job only while there are holdings and something to tell (notifications on, or an alert). */
    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        JSONObject pf = read(c, PORTFOLIO);
        boolean has = len(pf, "holdings") > 0 || len(pf, "watch") > 0;
        boolean want = len(pf, "assets") > 0 || len(obj(pf, "plan"), "goals") > 0 || len(pf, "spends") > 0 || len(pf, "wishes") > 0 || len(obj(pf, "engage"), "cal") > 0 || pf.optJSONObject("payday") != null || obj(pf, "evening").optBoolean("on")
            || (has && (!"off".equals(pf.optString("notify", "hourly")) || len(pf, "alerts") > 0 || pf.optBoolean("filings", true)))
            || (!Store.PLAY && pf.optBoolean("updates", true)); // the daily update check (GitHub build) runs for everyone who leaves it on
        if (!want) { js.cancel(JOB_ID); return; }
        if (js.getPendingJob(JOB_ID) != null) return;
        JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(c, PortfolioJob.class))
            .setPeriodic(15 * 60 * 1000L)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        try {
            js.schedule(b.setPersisted(true).build());
        } catch (RuntimeException notAllowed) { // some phones refuse a job that survives a reboot: run until the next one
            js.schedule(b.setPersisted(false).build());
        }
    }

    private static int len(JSONObject o, String k) { JSONArray a = o.optJSONArray(k); return a == null ? 0 : a.length(); }

    /** One pass. `now` = the "Send one now" button: price and post a summary whatever the time, touching
     *  no alert. Returns a short result for the page. Filings are checked every 2 hours, 07:00-23:00, any
     *  day (results land in the evening); prices, alerts and summaries only in NSE hours on trading days. */
    static String run(Context c, boolean now) throws Exception {
        ZonedDateTime t = ZonedDateTime.now(IST);
        String today = t.toLocalDate().toString();
        int min = t.getHour() * 60 + t.getMinute(), dow = t.getDayOfWeek().getValue();
        JSONObject pf = Taps.read(c);
        JSONArray hs = pf.optJSONArray("holdings");
        if (!Store.PLAY && !now && pf.optBoolean("updates", true) && min >= 8 * 60 && min <= 22 * 60) { // Play updates itself
            try { updates(c); } catch (Exception ignored) { /* tomorrow */ }
        }
        if (!now && pf.optBoolean("filings", true) && min >= 7 * 60 && min <= 23 * 60) {
            try { filings(c, pf); } catch (Exception ignored) { /* next pass */ }
        }
        if (!now && pf.optBoolean("filings", true) && min >= 18 * 60 && min <= 22 * 60) {
            try { reminders(c, pf, t.toLocalDate().plusDays(1).toString()); } catch (Exception ignored) { /* next pass */ }
        }
        if (!now && min >= 9 * 60 && min <= 21 * 60) { // any day: savings don't wait for trading days
            try { savings(c, pf, today); } catch (Exception ignored) { /* next pass */ }
            try { wishes(c, pf, today); } catch (Exception ignored) { /* next pass */ }
            try { dates(c, pf, today); } catch (Exception ignored) { /* next pass */ }
        }
        if (!now) {
            try { goalReminders(c, pf, today, min); } catch (Exception ignored) { /* next pass */ }
            try { evening(c, pf, today, min); } catch (Exception ignored) { /* next pass */ }
        }
        if (!now && min >= 10 * 60 && min <= 20 * 60 + 30) { // check-ins: daytime only, any day
            try { nudges(c, pf, t); } catch (Exception ignored) { /* next pass */ }
        }
        if (!now && dow <= 5 && min >= 9 * 60 + 15 && min <= 15 * 60 + 45
            && (Widgets.has(c, IndicesWidget.class) || Widgets.has(c, SectorsWidget.class))) {
            try { marketWidgets(c); } catch (Exception ignored) { /* next pass */ }
        }
        if (hs == null || hs.length() == 0) return "no holdings";
        if (!now && (dow >= 6 || min < 9 * 60 + 20 || min > 16 * 60 + 30)) return "market closed";

        // prices: ET's sector feed (one request, ~1,600 NSE stocks), Moneycontrol daily bars for the rest,
        // funds at NAV (mfapi, once a day per scheme - a NAV moves once a day)
        Map<String, double[]> et = new HashMap<>();
        String feedDay = etPrices(et);
        if (!now && !today.equals(feedDay)) return "no trading today"; // weekday holiday: the feed didn't move
        JSONObject mf = obj(read(c, STATE), "mf");
        List<Portfolio.Pos> ps = new ArrayList<>();
        java.util.Set<String> mfSyms = new java.util.HashSet<>();
        Map<String, List<Portfolio.Pos>> byPf = new HashMap<>(); // a portfolio alert can be on one portfolio
        for (int i = 0; i < hs.length(); i++) {
            JSONObject h = hs.getJSONObject(i);
            Portfolio.Pos p = new Portfolio.Pos(h.getString("sym"), h.getDouble("qty"), h.isNull("avg") ? Double.NaN : h.optDouble("avg", Double.NaN));
            if ("mf".equals(h.optString("kind"))) { mfNav(p, h.optString("code"), mf, today); mfSyms.add(p.sym); }
            else price(p, h.optString("et", ""), et, today);
            ps.add(p);
            String pfId = h.optString("pf", "main");
            if (!byPf.containsKey(pfId)) byPf.put(pfId, new ArrayList<>());
            byPf.get(pfId).add(p);
        }
        // watchlist stocks a price alert points at (priced for the alert only, never in the totals)
        List<Portfolio.Pos> wl = new ArrayList<>();
        JSONArray as = pf.optJSONArray("alerts"), ws = pf.optJSONArray("watch");
        for (int i = 0; ws != null && i < ws.length(); i++) {
            JSONObject w = ws.getJSONObject(i);
            boolean alerted = false;
            for (int j = 0; as != null && j < as.length(); j++) {
                JSONObject a = as.getJSONObject(j);
                alerted |= w.getString("sym").equals(a.optString("sym")) || (Portfolio.MARKET.contains(a.optString("kind")) && a.isNull("sym"));
            }
            if (!alerted && Widgets.has(c, WatchWidget.class)) alerted = true; // the watchlist widget shows them all
            if (!alerted || Portfolio.find(ps, w.getString("sym")) != null) continue;
            Portfolio.Pos p = new Portfolio.Pos(w.getString("sym"), 0, Double.NaN);
            if ("mf".equals(w.optString("kind"))) { mfNav(p, w.optString("code"), mf, today); mfSyms.add(p.sym); }
            else price(p, w.optString("et", ""), et, today);
            wl.add(p);
        }
        // a holding the feeds missed this time keeps its last known price, so the total doesn't dip by its
        // whole value (which would trip "holdings below" alerts); it just shows no move today
        JSONObject lastPx = obj(read(c, STATE), "lastPx");
        for (Portfolio.Pos p : ps) if (!p.priced() && lastPx.has(p.sym)) p.price = lastPx.optDouble(p.sym, Double.NaN);
        Portfolio.Totals tot = Portfolio.totals(ps);
        if (tot.priced == 0) return "no prices (offline?)";
        boolean market = false;
        for (int i = 0; as != null && i < as.length(); i++) market |= Portfolio.MARKET.contains(as.getJSONObject(i).optString("kind"));
        if (market && !now) marketStats(c, ps, wl, mfSyms, today);

        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            JSONObject sent = obj(st, "sent"), lastVals = obj(st, "lastVals"), astates = obj(st, "alerts");
            Map<String, Double> last = new HashMap<>();
            for (Iterator<String> k = lastVals.keys(); k.hasNext(); ) { String s = k.next(); last.put(s, lastVals.getDouble(s)); }
            double lastValue = st.optDouble("lastValue", Double.NaN);
            long nowMs = System.currentTimeMillis();

            if (now) {
                String[] s = Portfolio.summary("now", tot, lastValue, ps);
                post(c, "summary", 1, s[0], s[1]);
            } else {
                // alerts: during the session and a few minutes after the close
                if (min <= 15 * 60 + 40) {
                    JSONObject keep = new JSONObject();
                    for (int i = 0; as != null && i < as.length(); i++) {
                        JSONObject a = as.getJSONObject(i);
                        String id = a.getString("id");
                        Portfolio.Alert al = new Portfolio.Alert(id, a.getString("kind"), a.isNull("sym") ? null : a.optString("sym", null),
                            a.getDouble("value"), a.isNull("value2") ? Double.NaN : a.optDouble("value2", Double.NaN), a.optString("mode", null),
                            a.optBoolean("repeat"), a.isNull("start") ? Double.NaN : a.optDouble("start", Double.NaN));
                        Portfolio.State s = state(astates.optJSONObject(id));
                        String pfId = a.isNull("pf") ? "" : a.optString("pf", "");
                        List<Portfolio.Pos> scope = pfId.isEmpty() ? ps : byPf.containsKey(pfId) ? byPf.get(pfId) : new ArrayList<>();
                        String title = Portfolio.check(al, s, scope, wl, today, nowMs);
                        if (title != null && !pfId.isEmpty()) title = name(pf, pfId) + ": " + title;
                        if (title != null) {
                            post(c, "alerts", 100 + (id.hashCode() & 0xffff), title, Portfolio.moved(ps, last));
                            JSONArray lg = st.optJSONArray("log") == null ? new JSONArray() : st.getJSONArray("log");
                            lg.put(new JSONObject().put("t", nowMs).put("id", id).put("msg", title));
                            while (lg.length() > 50) lg.remove(0);
                            st.put("log", lg);
                        }
                        keep.put(id, json(s)); // states of deleted alerts drop out here
                    }
                    st.put("alerts", keep);
                }
                String due = Portfolio.due(pf.optString("notify", "hourly"), min, today,
                    sent.optString("open"), sent.optString("close"), sent.optString("hour"));
                if (due != null) {
                    String kind = due.startsWith("hour") ? "hour" : due;
                    String[] s = Portfolio.summary(kind, tot, lastValue, ps);
                    post(c, "summary", 1, s[0], s[1]);
                    if (due.startsWith("hour:")) sent.put("hour", today + "T" + due.substring(5)); else sent.put(due, today);
                    st.put("sent", sent);
                }
            }
            JSONObject vals = new JSONObject(), px = obj(st, "lastPx"), dpct = new JSONObject(); // dpct: today's % (widgets)
            for (Portfolio.Pos p : ps) if (p.priced()) { vals.put(p.sym, p.value()); px.put(p.sym, p.price); if (!Double.isNaN(p.dayPct())) dpct.put(p.sym, p.dayPct()); }
            for (Portfolio.Pos p : wl) if (p.priced()) { px.put(p.sym, p.price); if (!Double.isNaN(p.dayPct())) dpct.put(p.sym, p.dayPct()); }
            st.put("lastPct", dpct);
            JSONArray pfT = new JSONArray(), pfl = pf.optJSONArray("portfolios");
            for (int i = 0; pfl != null && i < pfl.length(); i++) {
                String id = pfl.getJSONObject(i).optString("id");
                if (!byPf.containsKey(id)) continue;
                Portfolio.Totals pt = Portfolio.totals(byPf.get(id));
                pfT.put(new JSONArray().put(pfl.getJSONObject(i).optString("name", id)).put(pt.value).put(nan0(pt.dayPct())));
            }
            st.put("pfTotals", pfT);
            JSONObject pfV = new JSONObject(); // live value by portfolio id: the deadline check-in's goal progress
            for (Map.Entry<String, List<Portfolio.Pos>> e : byPf.entrySet()) pfV.put(e.getKey(), Portfolio.totals(e.getValue()).value);
            st.put("pfVals", pfV);
            st.put("lastPx", px);
            st.put("lastVals", vals).put("lastValue", tot.value).put("lastAt", nowMs).put("mf", mf)
                .put("lastDay", tot.day).put("lastDayPct", nan0(tot.dayPct())).put("lastPnl", tot.pnl).put("lastPnlPct", nan0(tot.pnlPct()))
                .put("lastMissing", tot.missing);
            JSONArray snaps = st.optJSONArray("snaps") == null ? new JSONArray() : st.getJSONArray("snaps");
            snaps.put(new JSONArray().put(nowMs).put(Math.round(tot.value)));
            while (snaps.length() > 800) snaps.remove(0); // ~2 months of 15-minute points in market hours
            st.put("snaps", snaps);
            write(c, STATE, st.toString());
        }
        HoldingsWidget.update(c);
        return "ok";
    }

    private static double nan0(double v) { return Double.isNaN(v) ? 0 : v; }

    /** The price swing "Test my alerts" replays: from now down 15%, up to +15%, back to now, in 61 steps. */
    static double[] testPath() {
        double[] f = new double[61];
        for (int i = 0; i < f.length; i++) {
            double x = i / 60.0;
            f[i] = x < 0.25 ? 1 - 0.6 * x : x < 0.75 ? 0.85 + 0.6 * (x - 0.25) : 1.15 - 0.6 * (x - 0.75);
        }
        return f;
    }

    /** Every alert over testPath() applied to the last prices the job saw (every price moves together; the
     *  starting price doubles as yesterday's close, so "today %" swings -15% .. +15% too). Fresh alert states,
     *  so nothing real changes. The first message each alert gives is posted as a real notification. */
    static String testAlerts(Context c) throws Exception {
        JSONObject pf = read(c, PORTFOLIO), st = read(c, STATE), lastPx = obj(st, "lastPx");
        JSONArray hs = pf.optJSONArray("holdings"), as = pf.optJSONArray("alerts"), ws = pf.optJSONArray("watch");
        JSONObject out = new JSONObject();
        if (as == null || as.length() == 0) return out.put("error", "No alerts to test yet").toString();
        if (lastPx.length() == 0) return out.put("error", "No prices yet - open Holdings in market hours (or tap Send one now) first").toString();
        double[] f = testPath();
        JSONArray res = new JSONArray();
        int posted = 0;
        for (int i = 0; i < as.length(); i++) {
            JSONObject a = as.getJSONObject(i);
            Portfolio.Alert al = new Portfolio.Alert(a.getString("id"), a.getString("kind"), a.isNull("sym") ? null : a.optString("sym", null),
                a.getDouble("value"), a.isNull("value2") ? Double.NaN : a.optDouble("value2", Double.NaN), a.optString("mode", null),
                true, a.isNull("start") ? Double.NaN : a.optDouble("start", Double.NaN));
            String pfId = a.isNull("pf") ? "" : a.optString("pf", "");
            Portfolio.State s = new Portfolio.State();
            JSONArray fired = new JSONArray();
            for (int k = 0; k < f.length; k++) {
                List<Portfolio.Pos> ps = new ArrayList<>(), wl = new ArrayList<>();
                for (int j = 0; hs != null && j < hs.length(); j++) {
                    JSONObject h = hs.getJSONObject(j);
                    if (!pfId.isEmpty() && !pfId.equals(h.optString("pf", "main"))) continue;
                    ps.add(testPos(h, lastPx, f[k]));
                }
                for (int j = 0; ws != null && j < ws.length(); j++) wl.add(testPos(ws.getJSONObject(j), lastPx, f[k]));
                String m = Portfolio.check(al, s, ps, wl, "test", k);
                if (m != null) fired.put(new JSONObject().put("step", k).put("move", Math.round((f[k] - 1) * 1000) / 10.0).put("msg", m));
            }
            if (fired.length() > 0 && posted < 8) {
                post(c, "alerts", 900 + i, "Test · " + fired.getJSONObject(0).getString("msg"), "A dummy price swing, not a real move. Your alerts work.");
                posted++;
            }
            res.put(new JSONObject().put("id", al.id).put("fired", fired));
        }
        return out.put("alerts", res).put("notify", c.getSystemService(NotificationManager.class).areNotificationsEnabled()).toString();
    }

    private static Portfolio.Pos testPos(JSONObject h, JSONObject lastPx, double f) throws Exception {
        Portfolio.Pos p = new Portfolio.Pos(h.getString("sym"), h.optDouble("qty", 0), h.isNull("avg") ? Double.NaN : h.optDouble("avg", Double.NaN));
        double px = lastPx.optDouble(p.sym, Double.NaN);
        if (!Double.isNaN(px)) { p.price = px * f; p.prev = px; }
        return p;
    }

    /** A portfolio's name from portfolio.json, for an alert's title. */
    private static String name(JSONObject pf, String id) {
        JSONArray ps = pf.optJSONArray("portfolios");
        for (int i = 0; ps != null && i < ps.length(); i++) {
            JSONObject p = ps.optJSONObject(i);
            if (p != null && id.equals(p.optString("id"))) return p.optString("name", id);
        }
        return id;
    }

    private static void price(Portfolio.Pos p, String etId, Map<String, double[]> et, String today) {
        double[] q = et.get(etId);
        if (q != null) { p.price = q[0]; p.prev = q[1]; p.vol = q.length > 2 ? q[2] : Double.NaN; } else mcDaily(p, today);
    }

    /** A fund's last two NAVs from mfapi, fetched once per scheme per day and kept in the state's "mf". */
    private static void mfNav(Portfolio.Pos p, String code, JSONObject cache, String today) {
        try {
            JSONObject e = cache.optJSONObject(code);
            if (e == null || !today.equals(e.optString("day"))) {
                Http.Res r = Http.get("https://api.mfapi.in/mf/" + java.net.URLEncoder.encode(code, "UTF-8"));
                if (r.status != 200) { if (e == null) return; } else {
                    JSONArray d = new JSONObject(r.body).optJSONArray("data");
                    if (d == null || d.length() == 0) return;
                    e = new JSONObject().put("day", today).put("nav", d.getJSONObject(0).getDouble("nav"))
                        .put("prev", d.length() > 1 ? d.getJSONObject(1).getDouble("nav") : d.getJSONObject(0).getDouble("nav"));
                    cache.put(code, e);
                }
            }
            p.price = e.getDouble("nav");
            p.prev = e.optDouble("prev", Double.NaN);
        } catch (Exception ignored) { /* stays unpriced */ }
    }

    private static final String RELEASES = "https://api.github.com/repos/Karthik002002/Stoklore/releases?per_page=20";
    private static final String RELEASE_PAGE = "https://github.com/Karthik002002/Stoklore/releases/";

    /** Once a day: the newest published mobile-vX.Y release of this repo; a notification when it's a newer main
     *  version than the one installed (each version announced once). A tap opens the app's update card. */
    static void updates(Context c) throws Exception {
        long nowMs = System.currentTimeMillis();
        JSONObject st0 = read(c, STATE);
        if (nowMs - st0.optLong("updateAt", 0) < 20 * 3600 * 1000L) return;
        Http.Res r = Http.get(RELEASES);
        if (r.status != 200) return;
        JSONArray list = new JSONArray(r.body);
        String best = null, page = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject rel = list.getJSONObject(i);
            String tag = rel.optString("tag_name"), url = rel.optString("html_url");
            if (rel.optBoolean("draft") || rel.optBoolean("prerelease") || !tag.matches("mobile-v\\d+\\.\\d+(\\.\\d+)?") || !url.startsWith(RELEASE_PAGE)) continue;
            String v = tag.substring(8);
            if (best == null || Portfolio.newerVersion(v, best)) { best = v; page = url; }
        }
        String installed = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            st.put("updateAt", nowMs);
            boolean tell = best != null && Portfolio.newerVersion(best, installed) && !best.equals(st.optString("updateNotified"));
            if (tell) st.put("updateNotified", best);
            write(c, STATE, st.toString());
            if (tell) {
                Intent open = new Intent(c, MainActivity.class).putExtra("route", "update").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                post(c, "updates", 3, "Stoklore " + best + " is available", "You have " + installed + ". Tap to update.", open);
            }
        }
    }

    /** New filings worth knowing (results, board meetings, dividends, splits, ...) for the stocks you hold
     *  or watch, from Screener's per-company "recent announcements" snippet; every 2 hours at most. The first
     *  pass only remembers what's already there, so turning this on doesn't flood you with old filings. */
    static void filings(Context c, JSONObject pf) throws Exception {
        long nowMs = System.currentTimeMillis();
        JSONObject st0 = read(c, STATE);
        if (nowMs - st0.optLong("filingsAt", 0) < 2 * 3600 * 1000L) return;
        Map<String, String> targets = new java.util.LinkedHashMap<>(); // screener id -> symbol
        for (String list : new String[]{"holdings", "watch"}) {
            JSONArray a = pf.optJSONArray(list);
            for (int i = 0; a != null && i < a.length(); i++) {
                JSONObject h = a.getJSONObject(i);
                if (!h.isNull("scr") && !h.optString("scr").isEmpty() && !"mf".equals(h.optString("kind"))) targets.put(h.optString("scr"), h.getString("sym"));
            }
        }
        List<String> lines = new ArrayList<>();
        List<String> fresh = new ArrayList<>();
        for (Map.Entry<String, String> e : targets.entrySet()) {
            Http.Res r = Http.get("https://www.screener.in/announcements/recent/" + e.getKey() + "/");
            if (r.status != 200) continue;
            for (Portfolio.Filing f : Portfolio.parseFilings(r.body)) {
                fresh.add(f.url);
                String kind = Portfolio.filingKind(f.title);
                if (kind != null) lines.add(e.getValue() + " · " + kind + " — " + f.title + "\t" + f.url);
            }
        }
        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            JSONArray seen = st.optJSONArray("filingsSeen");
            boolean seed = seen == null;
            java.util.Set<String> known = new java.util.HashSet<>();
            for (int i = 0; seen != null && i < seen.length(); i++) known.add(seen.optString(i));
            List<String> news = new ArrayList<>();
            for (String l : lines) { String url = l.substring(l.lastIndexOf('\t') + 1); if (!known.contains(url)) news.add(l.substring(0, l.lastIndexOf('\t'))); }
            JSONArray keep = new JSONArray();
            for (String u : fresh) if (keep.length() < 400) keep.put(u);
            for (String u : known) if (keep.length() < 400 && !fresh.contains(u)) keep.put(u);
            st.put("filingsSeen", keep).put("filingsAt", nowMs);
            if (!seed && !news.isEmpty()) {
                JSONArray lg = st.optJSONArray("filingsLog") == null ? new JSONArray() : st.getJSONArray("filingsLog");
                for (String n : news) lg.put(new JSONObject().put("t", nowMs).put("msg", n));
                while (lg.length() > 40) lg.remove(0);
                st.put("filingsLog", lg);
            }
            write(c, STATE, st.toString());
            if (!seed && !news.isEmpty()) {
                String title = news.size() == 1 ? news.get(0).split(" — ")[0] : news.size() + " new filings for your stocks";
                StringBuilder body = new StringBuilder();
                for (int i = 0; i < news.size() && i < 6; i++) body.append(i > 0 ? "\n" : "").append(news.get(i));
                post(c, "filings", 2, title, body.toString());
            }
        }
    }

    /** Monthly contributions due today on net-worth items (portfolio.json assets[].sip): one notification
     *  listing them, each reminded once a month; a tap opens the app's confirm prompt. */
    static void savings(Context c, JSONObject pf, String today) throws Exception {
        JSONArray as = pf.optJSONArray("assets");
        if (as == null) return;
        String month = today.substring(0, 7);
        List<String> lines = new ArrayList<>();
        synchronized (LOCK) {
            JSONObject st = read(c, STATE), done = obj(st, "sipNotified");
            for (int i = 0; i < as.length(); i++) {
                JSONObject a = as.getJSONObject(i), sip = a.optJSONObject("sip");
                if (sip == null || "loan".equals(a.optString("kind")) || "card".equals(a.optString("kind"))) continue;
                boolean handled = false;
                JSONArray adds = a.optJSONArray("adds");
                for (int j = 0; adds != null && j < adds.length(); j++) {
                    JSONObject x = adds.getJSONObject(j);
                    handled |= x.optBoolean("sip") && x.optString("d").startsWith(month);
                }
                String key = a.optString("id") + "|" + month;
                if (!Portfolio.sipDue(today, sip.optInt("day", 1), sip.optString("from", month), handled) || done.has(key)) continue;
                lines.add(a.optString("name") + " " + Portfolio.inr(sip.optDouble("amt")));
                done.put(key, true);
            }
            if (lines.isEmpty()) return;
            st.put("sipNotified", done);
            write(c, STATE, st.toString());
        }
        post(c, "savings", 5, "Monthly savings due: " + String.join(", ", lines), "Tap to confirm what went in (or skip this month).",
            new Intent(c, MainActivity.class).putExtra("route", "networth").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** Net worth now: live holdings + the page's "engage.rest"; NaN when there's nothing or no price yet. */
    static double worth(JSONObject pf, JSONObject st) {
        boolean hs = len(pf, "holdings") > 0;
        JSONObject en = obj(pf, "engage");
        if (!hs && len(pf, "assets") == 0) return Double.NaN;
        double rest = en.isNull("rest") ? 0 : en.optDouble("rest", 0);
        return (hs ? st.optDouble("lastValue", Double.NaN) : 0) + rest;
    }

    /** What a goal (engage.goals) has now, as its card shows; NaN while its holdings aren't priced. */
    static double goalHave(JSONObject pf, JSONObject st, JSONObject g) {
        if (g.optBoolean("whole")) return Portfolio.towardGoals(worth(pf, st), obj(pf, "engage").optDouble("things", 0));
        double have = g.optDouble("fixed", 0);
        JSONArray gp = g.optJSONArray("pfs");
        if (len(pf, "holdings") == 0 || gp == null || gp.length() == 0) return have;
        JSONObject v = st.optJSONObject("pfVals");
        if (v == null) return Double.NaN; // just updated: the next pass in market hours prices them
        for (int j = 0; j < gp.length(); j++) have += v.optDouble(gp.optString(j), 0);
        return have;
    }

    /** Goals still ahead (dated after today, not reached), nearest first. */
    static List<JSONObject> goalsAhead(JSONObject pf, JSONObject st, String today) {
        JSONArray gs = obj(pf, "engage").optJSONArray("goals");
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; gs != null && i < gs.length(); i++) {
            JSONObject g = gs.optJSONObject(i);
            if (g == null || Double.isNaN(Portfolio.perDay(goalHave(pf, st, g), g.optDouble("amount", 0), g.optString("on"), today))) continue;
            out.add(g);
        }
        out.sort((a, b) -> a.optString("on").compareTo(b.optString("on")));
        return out;
    }

    /** The nearest of them, or null: the goal widget and daily reminder. */
    static JSONObject nextGoal(JSONObject pf, JSONObject st, String today) {
        List<JSONObject> gs = goalsAhead(pf, st, today);
        return gs.isEmpty() ? null : gs.get(0);
    }

    /** "How much did you spend today?" (opt-in), once a day at its time; the answer is typed in the notification. */
    static void evening(Context c, JSONObject pf, String today, int min) throws Exception {
        JSONObject ev = obj(pf, "evening");
        if (!ev.optBoolean("on") || !Portfolio.timeDue(ev.optString("at", "21:00"), min)) return;
        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            if (today.equals(st.optString("eveningSent"))) return;
            write(c, STATE, st.put("eveningSent", today).toString());
        }
        c.getSystemService(NotificationManager.class).cancel(Taps.ASK_ID); // yesterday's, so today's alerts again
        Taps.ask(c, today, null);
    }

    /** The money calendar (engage.cal, written by the page): a reminder within each date's notice, on the day, and once after a
     *  missed one. Each once; what's due together goes out together. */
    static void dates(Context c, JSONObject pf, String today) throws Exception {
        JSONArray cal = obj(pf, "engage").optJSONArray("cal");
        if (cal == null || cal.length() == 0) return;
        java.time.LocalDate now = java.time.LocalDate.parse(today);
        List<String> lines = new ArrayList<>();
        synchronized (LOCK) {
            JSONObject st = read(c, STATE), was = obj(st, "dateSent"), keep = new JSONObject();
            for (int i = 0; i < cal.length(); i++) {
                JSONObject x = cal.getJSONObject(i);
                long days = java.time.temporal.ChronoUnit.DAYS.between(now, java.time.LocalDate.parse(x.optString("d")));
                String stage = Portfolio.dateStage(days, x.optInt("before", 3), x.optBoolean("auto"));
                if (stage == null) continue;
                String k = x.optString("key") + "|" + x.optString("d") + "|" + stage;
                keep.put(k, true);
                if (!was.has(k)) lines.add(Portfolio.dateText(x.optString("name"), x.optString("kind"), x.optDouble("amt", 0), days, x.optBoolean("cancel")));
            }
            if (lines.isEmpty()) return;
            write(c, STATE, st.put("dateSent", keep).toString());
        }
        boolean hide = pf.optBoolean("hideNw");
        post(c, "dates", 13, Widgets.mask(lines.size() == 1 ? lines.get(0) : lines.size() + " money dates coming up", hide),
            Widgets.mask(lines.size() == 1 ? "Tap for your money calendar." : String.join("\n", lines), hide),
            new Intent(c, MainActivity.class).putExtra("route", "life/calendar").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** The wish freezer: "Still want it?", once for each wish, when its 7 days are up. The tap opens Goals, which asks. */
    static void wishes(Context c, JSONObject pf, String today) throws Exception {
        JSONArray ws = pf.optJSONArray("wishes");
        if (ws == null || ws.length() == 0) return;
        List<String> names = new ArrayList<>(); List<Double> amts = new ArrayList<>();
        synchronized (LOCK) {
            JSONObject st = read(c, STATE), was = obj(st, "wishAsked"), now = new JSONObject();
            for (int i = 0; i < ws.length(); i++) {
                JSONObject w = ws.getJSONObject(i);
                if (!w.isNull("done") || w.optString("until").compareTo(today) > 0) continue;
                String id = w.optString("id");
                now.put(id, true);
                if (!was.has(id)) { names.add(w.optString("name")); amts.add(w.optDouble("amt")); }
            }
            if (names.isEmpty()) return;
            write(c, STATE, st.put("wishAsked", now).toString());
        }
        post(c, "nudges", 12, Widgets.mask(Portfolio.wishTitle(names, amts), pf.optBoolean("hideNw")),
            (names.size() == 1 ? "" : String.join(", ", names) + ". ") + "The 7 days are up. Tap to buy or skip.",
            new Intent(c, MainActivity.class).putExtra("route", "goals").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** The two reminders you set up yourself: the daily one at its time, and payday's (09:00-21:00). Each once a day /
     *  month, outside the check-ins' limit. Amounts follow both hide switches. */
    static void goalReminders(Context c, JSONObject pf, String today, int min) throws Exception {
        JSONObject daily = obj(pf, "daily"), pay = pf.optJSONObject("payday");
        String dTitle = null, dText = null, pTitle = null, month = today.substring(0, 7);
        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            if (daily.optBoolean("on") && Portfolio.timeDue(daily.optString("at", "09:00"), min) && !today.equals(st.optString("dailySent"))) {
                JSONObject g = nextGoal(pf, st, today);
                if (g != null) {
                    double have = goalHave(pf, st, g), need = g.optDouble("amount");
                    long left = java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(today), java.time.LocalDate.parse(g.optString("on")));
                    dTitle = g.optString("name") + ": " + Portfolio.inr(Portfolio.perDay(have, need, g.optString("on"), today)) + " to save today";
                    dText = (int) Math.max(0, Math.floor(have / need * 100)) + "% there, " + left + " day" + (left == 1 ? "" : "s") + " left.";
                    st.put("dailySent", today);
                }
            }
            if (pay != null && min >= 9 * 60 && min <= 21 * 60 && Portfolio.paydayDue(pay.optInt("day", 1), today) && !month.equals(st.optString("paydaySent"))) {
                String goal = pay.isNull("goal") ? "your savings" : pay.optString("goal", "your savings");
                pTitle = "Salary day: move " + Portfolio.inr(pay.optDouble("amt")) + " to " + goal + " first";
                st.put("paydaySent", month);
            }
            if (dTitle == null && pTitle == null) return;
            write(c, STATE, st.toString());
        }
        boolean hide = pf.optBoolean("hideNw");
        Intent open = new Intent(c, MainActivity.class).putExtra("route", "goals").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (dTitle != null) post(c, "daily", 8, Widgets.mask(dTitle, hide), dText, open);
        if (pTitle == null) return;
        JSONArray jars = obj(pf, "split").optJSONArray("jars"); // the payday split, when there is one
        List<String> jk = new ArrayList<>(); List<Double> ja = new ArrayList<>();
        for (int i = 0; jars != null && i < jars.length(); i++) { jk.add(jars.getJSONObject(i).optString("k")); ja.add(jars.getJSONObject(i).optDouble("amt")); }
        post(c, "savings", 9, Widgets.mask(pTitle, hide), jk.isEmpty() ? "Before anything else gets spent. Tap for your goals." : Widgets.mask("Your split: " + Portfolio.splitText(jk, ja) + ".", hide),
            jk.isEmpty() ? open : new Intent(c, MainActivity.class).putExtra("route", "games/split").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** Check-ins that bring you back to the app, each with its own switch (portfolio.json "nudges"): goal
     *  milestones, goal deadlines, a savings streak at risk, the yearly SIP increase, last month's net worth, a Sunday recap (holdings, spending), the inflation check, balances to update, the March tax check, and a
     *  reminder after 2 weeks / a month away. One a day and three a week at most (Portfolio.nudgeRoom); the
     *  first one due, in that order, goes. Net worth = the job's live holdings value + the page's "engage.rest"
     *  (everything else, minus loans; "engage.things" of it doesn't count towards goals). Each tap opens the screen it's about. */
    static void nudges(Context c, JSONObject pf, ZonedDateTime t) throws Exception {
        JSONObject on = obj(pf, "nudges"), en = obj(pf, "engage"), plan = obj(pf, "plan");
        String today = t.toLocalDate().toString(), month = today.substring(0, 7), prev = Portfolio.prevMonth(month);
        int day = t.getDayOfMonth(), min = t.getHour() * 60 + t.getMinute();
        boolean hasHoldings = pf.optJSONArray("holdings") != null && pf.getJSONArray("holdings").length() > 0;
        String key = null, title = null, text = null, route = "nw";
        synchronized (LOCK) {
            JSONObject st = read(c, STATE), done = obj(st, "nudged"), hist = obj(st, "nwHist");
            JSONArray days = st.optJSONArray("nudgeDays") == null ? new JSONArray() : st.getJSONArray("nudgeDays");
            List<String> dl = new ArrayList<>();
            for (int i = 0; i < days.length(); i++) dl.add(days.optString(i));
            double rest = en.isNull("rest") ? Double.NaN : en.optDouble("rest", Double.NaN);
            double hold = hasHoldings ? st.optDouble("lastValue", Double.NaN) : 0;
            boolean hasAssets = pf.optJSONArray("assets") != null && pf.getJSONArray("assets").length() > 0;
            double nw = !hasHoldings && !hasAssets ? Double.NaN : hold + (Double.isNaN(rest) ? 0 : rest);
            boolean known = !Double.isNaN(nw);
            if (known) { // the job's own month-end history: the last net worth seen in each month, 24 months
                hist.put(month, Math.round(nw));
                java.util.List<String> ks = new ArrayList<>();
                for (java.util.Iterator<String> it = hist.keys(); it.hasNext(); ) ks.add(it.next());
                java.util.Collections.sort(ks);
                for (int i = 0; i < ks.size() - 24; i++) hist.remove(ks.get(i));
                st.put("nwHist", hist);
            }
            if (Portfolio.nudgeRoom(dl, today)) {
                // 1. goal milestones: the target, then financial independence (in today's money, on net worth)
                JSONObject tg = plan.optJSONObject("target"), fi = plan.optJSONObject("fi");
                double[] goals = { tg == null ? 0 : tg.optDouble("amount", 0), fi == null ? 0 : fi.optDouble("monthly", 0) * 12 * fi.optDouble("multiple", 25) };
                String[] gname = { "your target", "financial independence" };
                double things = en.optDouble("things", 0), toward = Portfolio.towardGoals(nw, things);
                for (int g = 0; g < 2 && key == null && on.optBoolean("goal", true) && known; g++) {
                    String gk = "goal" + g + ":" + Math.round(goals[g]);
                    int l = Portfolio.milestone(toward, goals[g], done.optInt(gk, 0));
                    if (l == 0) continue;
                    key = gk; done.put(gk, l);
                    title = l == 100 ? "You reached " + gname[g] + "!" : l + "% of the way to " + gname[g];
                    text = (things > 0 ? "Net worth, without things you own: " : "Net worth ") + Portfolio.inr(toward) + " of " + Portfolio.inr(goals[g]) + ". Tap for all your goals.";
                    route = "goals";
                }
                // ... and net worth levels past the highest badge (the page starts the list, so old ones aren't news)
                JSONArray lv = pf.optJSONArray("levels");
                if (key == null && on.optBoolean("goal", true) && known && lv != null) {
                    double had = 0;
                    for (int i = 0; i < lv.length(); i++) had = Math.max(had, lv.getJSONObject(i).optDouble("a", 0));
                    double l = Portfolio.level(toward, had);
                    String lk = "level:" + Math.round(l);
                    if (l > 0 && !done.has(lk)) {
                        key = lk; done.put(lk, today);
                        title = "You reached " + Portfolio.inr(l); text = "A new net worth badge. Tap to see it.";
                    }
                }
                // 2. goal deadlines: 90, 30 and 7 days out, then once after the date, while the goal isn't reached
                JSONArray dg = en.optJSONArray("goals");
                for (int i = 0; key == null && on.optBoolean("due", true) && dg != null && i < dg.length(); i++) {
                    JSONObject g = dg.getJSONObject(i);
                    String gon = g.optString("on");
                    int s = Portfolio.dueStage(gon, today);
                    String dk = "due:" + g.optString("name") + ":" + gon + ":" + s;
                    if (s == 0 || done.has(dk)) continue;
                    double have = goalHave(pf, st, g), need = g.optDouble("amount", 0);
                    if (Double.isNaN(have)) continue; // not priced yet: a later pass
                    int pct = (int) Math.floor(have / need * 100);
                    if (!(need > 0) || pct >= 100) continue;
                    key = dk; done.put(dk, today); route = "goals";
                    long left = java.time.temporal.ChronoUnit.DAYS.between(t.toLocalDate(), java.time.LocalDate.parse(gon));
                    title = g.optString("name") + ": " + (s < 0 ? "the date passed at " + pct + "%" : left == 0 ? "due today, " + pct + "% there"
                        : left + " day" + (left == 1 ? "" : "s") + " left, " + pct + "% there");
                    text = Portfolio.inr(have) + " of " + Portfolio.inr(need) + ". Keep going, or move the date - tap for your goals.";
                }
                // 3. a savings streak waiting on this month, in its last days
                JSONObject sk = en.optJSONObject("streak");
                if (key == null && on.optBoolean("streak", true) && sk != null && !done.has("streak:" + month)
                    && Portfolio.streakRisk(sk.optInt("n"), sk.optString("through"), sk.optInt("day", 1), today)) {
                    key = "streak:" + month; done.put(key, today); route = "networth";
                    title = "Keep your " + sk.optInt("n") + "-month savings streak";
                    text = "This month's savings aren't confirmed yet. Tap to confirm what went in, or skip the month without losing it.";
                }
                // 4. the yearly SIP increase, in April (worked out by the page: "engage.sip")
                JSONObject up = en.optJSONObject("sip");
                if (key == null && on.optBoolean("sipup", true) && up != null && Portfolio.sipWindow(today) && !done.has("sipup:" + t.getYear())) {
                    key = "sipup:" + t.getYear(); done.put(key, today); route = "goals";
                    int m = up.optInt("months");
                    title = "Raise your SIP 10%: " + up.optString("name") + " comes " + m + " month" + (m == 1 ? "" : "s") + " sooner";
                    text = Portfolio.inr(up.optDouble("amt")) + " → " + Portfolio.inr(up.optDouble("amt") * 1.1) + " a month, at the returns your plan expects.";
                }
                // 5. last month's net worth, early in the month
                if (key == null && on.optBoolean("month", true) && day <= 3 && hist.has(prev) && !done.has("month:" + prev)) {
                    key = "month:" + prev; done.put(key, today);
                    double a = hist.optDouble(prev), b = hist.optDouble(Portfolio.prevMonth(prev), Double.NaN);
                    String mon = java.time.YearMonth.parse(prev).getMonth().getDisplayName(java.time.format.TextStyle.FULL, java.util.Locale.ENGLISH);
                    title = mon + ": net worth " + Portfolio.inr(a);
                    text = Double.isNaN(b) ? "Your first month on record. Next month shows the change." : Portfolio.signed(a - b) + " on the month before. Tap for where it sits.";
                }
                // your year in money, late December
                if (key == null && on.optBoolean("year", true) && t.getMonthValue() == 12 && day >= 20 && !done.has("year:" + t.getYear())) {
                    key = "year:" + t.getYear(); done.put(key, today); route = "games/year";
                    title = "Your " + t.getYear() + " in money is ready";
                    text = "Your best month, longest streak and what you skipped.";
                }
                // 6. the March tax check, once a year
                if (key == null && on.optBoolean("tax", true) && hasHoldings && Portfolio.taxWindow(today) && !done.has("tax:" + t.getYear())) {
                    key = "tax:" + t.getYear(); done.put(key, today); route = "tax";
                    title = "The financial year ends 31 March";
                    text = "Check your gains and losses: book long-term gains under the yearly exemption, or losses to set off, before it closes.";
                }
                // 7. Sunday evening: the week on your holdings, and your spending (one message when both are due)
                boolean sunday = t.getDayOfWeek().getValue() == 7 && min >= 18 * 60;
                String spent = null, spentNow = null;
                JSONArray sp = pf.optJSONArray("spends");
                if (sunday && on.optBoolean("spend", true) && sp != null && !done.has("spend:" + today)) {
                    List<String> sd = new ArrayList<>(); List<Double> sa = new ArrayList<>();
                    for (int i = 0; i < sp.length(); i++) { sd.add(sp.getJSONObject(i).optString("d")); sa.add(sp.getJSONObject(i).optDouble("amt", 0)); }
                    double[] w = Portfolio.spendWeek(sd, sa, today);
                    if (!Double.isNaN(w[2])) {
                        spent = Math.abs(w[2]) < 1 ? "About the same as your usual week" : Portfolio.inr(Math.abs(w[2])) + (w[2] < 0 ? " less" : " more") + " than your usual week";
                        spentNow = Portfolio.inr(w[0]) + " spent over the " + (int) w[1] + " days you logged.";
                    }
                }
                JSONObject gw = obj(pf, "guess"); // "Guess your week": this Sunday answers it
                JSONArray gs = gw.optJSONArray("weeks");
                boolean guessed = false;
                for (int i = 0; sunday && gw.optBoolean("on") && on.optBoolean("spend", true) && sp != null && gs != null && i < gs.length() && !done.has("spend:" + today); i++) {
                    if (!t.toLocalDate().minusDays(6).toString().equals(gs.getJSONObject(i).optString("w"))) continue;
                    List<String> sd = new ArrayList<>(); List<Double> sa = new ArrayList<>();
                    for (int j = 0; j < sp.length(); j++) { sd.add(sp.getJSONObject(j).optString("d")); sa.add(sp.getJSONObject(j).optDouble("amt", 0)); }
                    double[] w = Portfolio.spendWeek(sd, sa, today);
                    if (w[1] < 1) continue;
                    double miss = w[0] - gs.getJSONObject(i).optDouble("amt");
                    spent = Portfolio.guessText(gs.getJSONObject(i).optDouble("amt"), w[0]); guessed = true;
                    spentNow = miss > 0 ? Portfolio.inr(miss) + " went unnoticed. Tap to see." : "You spent less than you thought. Tap to see.";
                }
                JSONArray snaps = st.optJSONArray("snaps");
                if (key == null && on.optBoolean("week", true) && hasHoldings && sunday && snaps != null && !done.has("week:" + today)) {
                    long[] ts = new long[snaps.length()]; double[] vs = new double[snaps.length()];
                    for (int i = 0; i < ts.length; i++) { ts[i] = snaps.getJSONArray(i).getLong(0); vs[i] = snaps.getJSONArray(i).getDouble(1); }
                    double[] w = Portfolio.weekChange(ts, vs, System.currentTimeMillis());
                    if (w != null && w[0] > 0) {
                        key = "week:" + today; done.put(key, today); route = "holdings";
                        double pct = (w[1] - w[0]) / w[0] * 100;
                        title = "Your week: holdings " + String.format(java.util.Locale.US, "%+.1f%%", pct);
                        text = Portfolio.signed(w[1] - w[0]) + " this week, " + Portfolio.inr(w[1]) + " now.";
                        if (spent != null) { text += " Spending: " + Widgets.mask(spent, pf.optBoolean("hideNw")) + "."; done.put("spend:" + today, today); }
                    }
                }
                if (key == null && spent != null) {
                    key = "spend:" + today; done.put(key, today); route = guessed ? "games/guess" : "goals";
                    title = "Spending: " + spent; text = spentNow;
                }
                // 8. what a goal will cost next year: once in days 8-14, a different goal each month
                double infl = plan.optDouble("inflation", 6);
                if (key == null && on.optBoolean("infl", true) && day >= 8 && day <= 14 && infl > 0 && dg != null && !done.has("infl:" + month)) {
                    List<JSONObject> far = new ArrayList<>();
                    for (int i = 0; i < dg.length(); i++) if (dg.getJSONObject(i).optString("on").compareTo(t.toLocalDate().plusYears(1).toString()) >= 0) far.add(dg.getJSONObject(i));
                    if (!far.isEmpty()) {
                        JSONObject g = far.get((t.getYear() * 12 + t.getMonthValue()) % far.size());
                        double a = g.optDouble("amount");
                        key = "infl:" + month; done.put(key, today); route = "goals";
                        title = g.optString("name") + ": " + Portfolio.lakh(a) + " becomes " + Portfolio.lakh(a * (1 + infl / 100));
                        text = "At " + Portfolio.trim(infl) + "% inflation, your " + Portfolio.lakh(a) + " goal needs " + Portfolio.lakh(a * (1 + infl / 100)) + " next year. Tap to see if your savings keep up.";
                    }
                }
                // 9. balances not updated for 4 months, mid-month
                JSONArray stale = en.optJSONArray("stale");
                if (key == null && on.optBoolean("stale", true) && day >= 15 && stale != null && stale.length() > 0 && !done.has("stale:" + month)) {
                    key = "stale:" + month; done.put(key, today);
                    List<String> names = new ArrayList<>();
                    for (int i = 0; i < stale.length(); i++) names.add(stale.optString(i));
                    title = "Time to update: " + String.join(", ", names);
                    text = "Not updated for 4 months - a minute keeps your net worth honest.";
                }
                // 10. away for 2 weeks, then a month (once each per absence)
                int away = Portfolio.awayStep(en.optString("opened", ""), today);
                if (key == null && on.optBoolean("away", true) && away > 0 && !done.has("away:" + en.optString("opened") + ":" + away)) {
                    key = "away:" + en.optString("opened") + ":" + away; done.put(key, today);
                    route = hasHoldings ? "holdings" : "nw";
                    title = away == 30 ? "A month since your last look" : "Two weeks since your last look";
                    text = known ? "Net worth is " + Portfolio.inr(nw) + " now. Tap to see what moved." : "Your markets, holdings and net worth are a tap away.";
                }
                if (key != null) {
                    days.put(today);
                    while (days.length() > 10) days.remove(0);
                    st.put("nudgeDays", days).put("nudged", done);
                }
            }
            write(c, STATE, st.toString());
        }
        if (key == null) return;
        boolean nwHidden = pf.optBoolean("hideNw") && !"holdings".equals(route); // net worth figures follow its own switch
        post(c, "nudges", 7, Widgets.mask(title, nwHidden), Widgets.mask(text, nwHidden),
            new Intent(c, MainActivity.class).putExtra("route", route).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** The evening before an event the app found in your stocks' filings (portfolio.json "events": a board
     *  meeting, record date, AGM...): one notification listing tomorrow's, each event reminded once. */
    static void reminders(Context c, JSONObject pf, String tomorrow) throws Exception {
        JSONArray ev = pf.optJSONArray("events");
        if (ev == null) return;
        List<String> lines = new ArrayList<>();
        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            JSONArray done = st.optJSONArray("reminded") == null ? new JSONArray() : st.getJSONArray("reminded");
            java.util.Set<String> seen = new java.util.HashSet<>();
            for (int i = 0; i < done.length(); i++) seen.add(done.optString(i));
            for (int i = 0; i < ev.length(); i++) {
                JSONObject e = ev.getJSONObject(i);
                String key = e.optString("sym") + "|" + e.optString("kind") + "|" + e.optString("d");
                if (!tomorrow.equals(e.optString("d")) || seen.contains(key)) continue;
                lines.add(e.optString("sym") + " · " + e.optString("kind"));
                done.put(key); seen.add(key);
            }
            if (lines.isEmpty()) return;
            while (done.length() > 200) done.remove(0);
            st.put("reminded", done);
            write(c, STATE, st.toString());
        }
        post(c, "filings", 4, "Tomorrow: " + String.join(", ", lines), "From your stocks' filings - tap for the details on Holdings.");
    }

    /** The Indices and Sectors widgets' numbers (only while one is on the home screen): the four index quotes
     *  and every sector's move today, best three and worst two. Kept in the state; the widgets redrawn. */
    static void marketWidgets(Context c) throws Exception {
        JSONArray idx = new JSONArray(), sec = new JSONArray();
        String[][] codes = {{"in;NSX", "NIFTY 50"}, {"in;SEN", "SENSEX"}, {"in;nbx", "BANK NIFTY"}, {"in;IDXN", "INDIA VIX"}};
        for (String[] k : codes) {
            Http.Res r = Http.get("https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/" + k[0]);
            JSONObject d = r.status == 200 ? new JSONObject(r.body).optJSONObject("data") : null;
            if (d != null) idx.put(new JSONArray().put(k[1]).put(d.optDouble("pricecurrent", Double.NaN)).put(d.optDouble("pricepercentchange", Double.NaN)).put("index/" + k[0]));
        }
        Http.Res r = Http.get(ET_SECTORS);
        JSONArray rows = r.status == 200 ? new JSONObject(r.body).optJSONArray("searchresult") : null;
        List<JSONArray> all = new ArrayList<>();
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject x = rows.getJSONObject(i);
            double p = x.optDouble("marketCapPercentChange", Double.NaN);
            if (!Double.isNaN(p) && Math.abs(p) < 25) all.add(new JSONArray().put(x.optString("sectorName")).put(Double.NaN).put(p).put("sectors")); // ET's REIT glitches excluded
        }
        all.sort((a, b) -> Double.compare(b.optDouble(2), a.optDouble(2)));
        for (int i = 0; i < all.size(); i++) if (i < 3 || i >= all.size() - 2) sec.put(all.get(i));
        synchronized (LOCK) {
            JSONObject st = read(c, STATE);
            if (idx.length() > 0) st.put("indices", idx);
            if (sec.length() > 0) st.put("sectors", sec);
            write(c, STATE, st.toString());
        }
        HoldingsWidget.update(c);
    }

    /** ET sector feed -> companyId -> {price, previous close}; returns the IST date of its newest update. */
    private static String etPrices(Map<String, double[]> out) throws Exception {
        Http.Res r = Http.get(ET_SECTORS);
        if (r.status != 200) return "";
        JSONArray rows = new JSONObject(r.body).optJSONArray("searchresult");
        long newest = 0;
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONArray cons = rows.getJSONObject(i).optJSONArray("sectorConstituents");
            for (int j = 0; cons != null && j < cons.length(); j++) {
                JSONObject m = cons.getJSONObject(j);
                double price = m.optDouble("current", Double.NaN), pct = m.optDouble("percentChange", Double.NaN), volK = m.optDouble("volumeInThousand", Double.NaN);
                if (Double.isNaN(price)) continue;
                out.put(m.optString("companyId"), new double[]{price, Double.isNaN(pct) ? Double.NaN : price / (1 + pct / 100), volK * 1000});
                newest = Math.max(newest, m.optLong("updatedDate"));
            }
        }
        return newest == 0 ? "" : Instant.ofEpochMilli(newest).atZone(IST).toLocalDate().toString();
    }

    /** 52-week high / low and 20-day average volume for every stock a market alert can see, from a year of
     *  Moneycontrol daily bars - fetched once a day per stock and kept in the state's "stats". */
    private static void marketStats(Context c, List<Portfolio.Pos> ps, List<Portfolio.Pos> wl, java.util.Set<String> mfSyms, String today) {
        JSONObject cache;
        synchronized (LOCK) { cache = obj(read(c, STATE), "stats"); }
        List<Portfolio.Pos> all = new ArrayList<>(ps);
        all.addAll(wl);
        boolean changed = false;
        for (Portfolio.Pos p : all) {
            if (mfSyms.contains(p.sym)) continue;
            JSONObject e = cache.optJSONObject(p.sym);
            if (e == null || !today.equals(e.optString("day"))) {
                try {
                    long to = System.currentTimeMillis() / 1000;
                    Http.Res r = Http.get("https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol="
                        + java.net.URLEncoder.encode(p.sym, "UTF-8") + "&resolution=1D&from=" + (to - 380 * 86400) + "&to=" + to + "&countback=260&currencyCode=INR");
                    if (r.status != 200) continue;
                    JSONObject j = new JSONObject(r.body);
                    JSONArray ts = j.optJSONArray("t"), hs = j.optJSONArray("h"), ls = j.optJSONArray("l"), vs = j.optJSONArray("v");
                    if (!"ok".equals(j.optString("s")) || ts == null || hs == null || ls == null || vs == null) continue;
                    int n = Math.min(Math.min(ts.length(), hs.length()), Math.min(ls.length(), vs.length()));
                    long[] t = new long[n]; double[] h = new double[n], l = new double[n], v = new double[n];
                    for (int i = 0; i < n; i++) { t[i] = ts.getLong(i); h[i] = hs.optDouble(i, Double.NaN); l[i] = ls.optDouble(i, Double.NaN); v[i] = vs.optDouble(i, 0); }
                    double[] st = Portfolio.stats(t, h, l, v, today);
                    e = new JSONObject().put("day", today).put("hi", st[0]).put("lo", st[1]).put("av", st[2]);
                    cache.put(p.sym, e);
                    changed = true;
                } catch (Exception ignored) { continue; }
            }
            p.hi52 = e.optDouble("hi", Double.NaN); p.lo52 = e.optDouble("lo", Double.NaN); p.avgVol = e.optDouble("av", Double.NaN);
        }
        if (!changed) return;
        synchronized (LOCK) {
            try { JSONObject st = read(c, STATE); st.put("stats", cache); write(c, STATE, st.toString()); } catch (Exception ignored) { /* refetched tomorrow */ }
        }
    }

    /** Moneycontrol daily bars for a symbol ET's feed doesn't carry (ETFs, some SME stocks). */
    private static void mcDaily(Portfolio.Pos p, String today) {
        try {
            long to = System.currentTimeMillis() / 1000;
            Http.Res r = Http.get("https://priceapi.moneycontrol.com/techCharts/indianMarket/stock/history?symbol="
                + java.net.URLEncoder.encode(p.sym, "UTF-8") + "&resolution=1D&from=" + (to - 15 * 86400) + "&to=" + to + "&countback=5&currencyCode=INR");
            if (r.status != 200) return;
            JSONObject j = new JSONObject(r.body);
            JSONArray ts = j.optJSONArray("t"), cs = j.optJSONArray("c"), vs = j.optJSONArray("v");
            if (!"ok".equals(j.optString("s")) || ts == null || cs == null || cs.length() == 0) return;
            int n = cs.length();
            p.price = cs.getDouble(n - 1);
            String lastDay = Instant.ofEpochSecond(ts.getLong(n - 1)).atZone(IST).toLocalDate().toString();
            // a bar from today: yesterday's close is the bar before; no bar today: no move today
            p.prev = today.equals(lastDay) ? (n > 1 ? cs.getDouble(n - 2) : Double.NaN) : p.price;
            p.vol = today.equals(lastDay) && vs != null && vs.length() == n ? vs.optDouble(n - 1, Double.NaN) : 0;
        } catch (Exception ignored) { /* stays unpriced */ }
    }

    static void post(Context c, String channel, int id, String title, String text) {
        post(c, channel, id, title, text, new Intent(c, MainActivity.class).putExtra("route", "holdings").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    static void post(Context c, String channel, int id, String title, String text, Intent open) {
        boolean hide = read(c, PORTFOLIO).optBoolean("hide"); // "Hide amounts": no rupee figures on the lock screen either
        title = Widgets.mask(title, hide); text = Widgets.mask(text, hide);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(channel) == null) {
            boolean alerts = "alerts".equals(channel), filings = "filings".equals(channel), updates = "updates".equals(channel), savings = "savings".equals(channel), daily = "daily".equals(channel), nudges = "nudges".equals(channel), dates = "dates".equals(channel);
            NotificationChannel ch = new NotificationChannel(channel, alerts ? "Holding alerts" : filings ? "Filings & results" : updates ? "App updates" : savings ? "Savings reminders" : daily ? "Daily goal reminder" : nudges ? "Goals & check-ins" : dates ? "Money calendar" : "Holdings updates",
                alerts ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription(alerts ? "Your price and portfolio alerts" : filings ? "Results, board meetings, dividends and other filings for stocks you hold or watch"
                : updates ? "A new version of Stoklore is out" : savings ? "Monthly contributions to PPF, NPS, EPF and other savings on their day, and your payday reminder"
                : daily ? "What to save today for your nearest goal, at the time you picked"
                : dates ? "Bills, renewals, EMIs, FD maturities and subscriptions, before they're due"
                : nudges ? "Goal milestones, monthly net worth, a weekly recap and other check-ins - at most one a day" : "Open, hourly and close summaries of your holdings");
            nm.createNotificationChannel(ch);
        }
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(c, channel)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build();
        nm.notify(id, n);
    }

    // ---- files (app-private): atomic writes, empty object when missing or unreadable ----
    static JSONObject read(Context c, String name) {
        synchronized (LOCK) {
            File f = new File(c.getFilesDir(), name);
            if (!f.exists()) return new JSONObject();
            try (InputStream in = new FileInputStream(f)) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                return new JSONObject(out.toString("UTF-8"));
            } catch (Exception e) {
                return new JSONObject();
            }
        }
    }

    static void write(Context c, String name, String text) throws Exception {
        synchronized (LOCK) {
            File tmp = new File(c.getFilesDir(), name + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(text.getBytes("UTF-8")); out.getFD().sync(); }
            File dest = new File(c.getFilesDir(), name);
            if (!tmp.renameTo(dest)) { // some file systems won't rename over an existing file: replace it
                if (!dest.delete() || !tmp.renameTo(dest)) throw new Exception("could not save " + name);
            }
        }
    }

    private static JSONObject obj(JSONObject o, String k) { JSONObject v = o.optJSONObject(k); return v == null ? new JSONObject() : v; }

    private static Portfolio.State state(JSONObject j) {
        Portfolio.State s = new Portfolio.State();
        if (j == null) return s;
        s.armed = j.optBoolean("armed", true);
        s.armed2 = j.optBoolean("armed2", true);
        s.seen = j.optBoolean("seen", false);
        s.zone = j.optString("zone", "");
        s.lastV = j.optDouble("lastV", Double.NaN);
        s.done = j.optBoolean("done", false);
        s.high = j.optDouble("high", Double.NaN);
        s.day = j.optString("day", "");
        s.last = j.optLong("last", 0);
        JSONArray sy = j.optJSONArray("syms");
        for (int i = 0; sy != null && i < sy.length(); i++) s.syms.add(sy.optString(i));
        return s;
    }

    private static JSONObject json(Portfolio.State s) throws Exception {
        JSONObject j = new JSONObject().put("armed", s.armed).put("armed2", s.armed2).put("seen", s.seen).put("zone", s.zone)
            .put("done", s.done).put("day", s.day).put("last", s.last).put("syms", new JSONArray(s.syms));
        if (!Double.isNaN(s.high)) j.put("high", s.high);
        if (!Double.isNaN(s.lastV)) j.put("lastV", s.lastV);
        return j;
    }
}
