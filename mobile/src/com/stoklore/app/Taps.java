package com.stoklore.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.Icon;
import android.os.Build;
import java.io.File;
import java.time.LocalDate;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What you enter outside the app (widgets, the tile, the evening notification). The page owns portfolio.json and may
 *  save it any moment, so a tap never writes there: each one is its own file in files/taps/, {id, k, ...}, which the page
 *  applies (lib.js applyTaps) and then deletes. portfolio.json's "tapSeen" is the last id applied, so a tap counts once
 *  even if the app dies halfway. Until then read() lays the waiting taps over the file for widgets and the job.
 *  k: "spend" {d, amt, clear?}, "sip" / "unsip" {a, d, amt}. Undo is a tap too: the opposite one. */
final class Taps {
    private Taps() {}
    private static final String DIR = "taps";
    static final String PREFS = "taps";
    static final int ASK_ID = 10;
    /** Tells an open app to apply what's waiting (MainActivity sets it). */
    static volatile Runnable live;

    static String today() { return LocalDate.now(PortfolioJob.IST).toString(); }
    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    // ---- the files ----
    static JSONArray pending(Context c) {
        synchronized (PortfolioJob.LOCK) {
            JSONArray out = new JSONArray();
            String[] names = new File(c.getFilesDir(), DIR).list((d, n) -> n.endsWith(".json"));
            if (names == null) return out;
            Arrays.sort(names); // ids are 13-digit times: name order is tap order
            for (String n : names) { JSONObject t = PortfolioJob.read(c, DIR + "/" + n); if (t.has("id")) out.put(t); }
            return out;
        }
    }

    /** The page has saved every tap up to `id`. */
    static void done(Context c, long id) {
        synchronized (PortfolioJob.LOCK) {
            JSONArray a = pending(c);
            for (int i = 0; i < a.length(); i++) { long x = a.optJSONObject(i).optLong("id"); if (x <= id) new File(c.getFilesDir(), DIR + "/" + x + ".json").delete(); }
        }
    }

    static void erase(Context c) {
        synchronized (PortfolioJob.LOCK) {
            File[] fs = new File(c.getFilesDir(), DIR).listFiles();
            for (File f : fs == null ? new File[0] : fs) f.delete();
            prefs(c).edit().clear().commit();
        }
    }

    /** Saves a tap; `undoable` ones are remembered for Undo. Returns its id. */
    private static long add(Context c, JSONObject t, boolean undoable) throws Exception {
        long id;
        synchronized (PortfolioJob.LOCK) {
            SharedPreferences p = prefs(c);
            id = Math.max(System.currentTimeMillis(), Math.max(p.getLong("id", 0), PortfolioJob.read(c, PortfolioJob.PORTFOLIO).optLong("tapSeen")) + 1);
            t.put("id", id);
            new File(c.getFilesDir(), DIR).mkdirs();
            PortfolioJob.write(c, DIR + "/" + id + ".json", t.toString());
            SharedPreferences.Editor e = p.edit().putLong("id", id);
            if (undoable) {
                JSONArray u = undos(c);
                u.put(t);
                while (u.length() > 30) u.remove(0);
                e.putString("undo", u.toString());
            }
            e.commit();
        }
        changed(c);
        return id;
    }

    private static void changed(Context c) {
        try { HoldingsWidget.update(c); } catch (Throwable e) { android.util.Log.w("Stoklore", "widget not updated", e); }
        Runnable r = live;
        if (r != null) r.run();
    }

    // ---- what can be entered ----
    /** Adds `amt` to a day's spending (0 logs a no-spend day). */
    static long spend(Context c, String d, double amt) throws Exception {
        synchronized (PortfolioJob.LOCK) {
            boolean first = Double.isNaN(spentOn(read(c), d));
            return add(c, new JSONObject().put("k", "spend").put("d", d).put("amt", amt).put("first", first), true);
        }
    }

    /** The evening answer: the whole day's total, kept as the difference from what's logged so it can be undone. */
    static long spendTotal(Context c, String d, double total) throws Exception {
        synchronized (PortfolioJob.LOCK) {
            double now = spentOn(read(c), d);
            return spend(c, d, Double.isNaN(now) ? total : total - now);
        }
    }

    /** This month's contribution to a net worth item went in (once a month; nothing when it's already answered). */
    static void saved(Context c, String assetId) throws Exception {
        synchronized (PortfolioJob.LOCK) {
            String d = today();
            JSONObject a = asset(read(c), assetId), sip = a == null ? null : a.optJSONObject("sip");
            if (sip == null || monthly(a, d.substring(0, 7)) != null) return;
            add(c, new JSONObject().put("k", "sip").put("a", assetId).put("d", d).put("amt", sip.optDouble("amt")).put("name", a.optString("name")), true);
        }
    }

    private static JSONArray undos(Context c) {
        try { return new JSONArray(prefs(c).getString("undo", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    /** The latest entry of kind `k` dated `when` (a day, or a month) that can still be undone, or null. */
    static JSONObject lastUndo(Context c, String k, String when) {
        JSONArray u = undos(c);
        for (int i = u.length() - 1; i >= 0; i--) { JSONObject t = u.optJSONObject(i); if (k.equals(t.optString("k")) && t.optString("d").startsWith(when)) return t; }
        return null;
    }

    static void undo(Context c, long id) throws Exception {
        synchronized (PortfolioJob.LOCK) {
            JSONArray u = undos(c);
            for (int i = 0; i < u.length(); i++) {
                JSONObject t = u.getJSONObject(i);
                if (t.optLong("id") != id) continue;
                u.remove(i);
                prefs(c).edit().putString("undo", u.toString()).commit(); // once only: a second tap finds nothing
                JSONObject back = new JSONObject().put("d", t.getString("d"));
                if ("sip".equals(t.optString("k"))) back.put("k", "unsip").put("a", t.getString("a")).put("amt", t.getDouble("amt"));
                else back.put("k", "spend").put("amt", -t.getDouble("amt")).put("clear", t.optBoolean("first"));
                add(c, back, false);
                return;
            }
        }
    }

    // ---- portfolio.json with the waiting taps on it ----
    static JSONObject read(Context c) {
        synchronized (PortfolioJob.LOCK) {
            JSONObject pf = PortfolioJob.read(c, PortfolioJob.PORTFOLIO);
            JSONArray ts = pending(c);
            boolean savings = false;
            for (int i = 0; i < ts.length(); i++) {
                JSONObject t = ts.optJSONObject(i);
                if (t.optLong("id") <= pf.optLong("tapSeen")) continue;
                try { apply(pf, t); savings |= !"spend".equals(t.optString("k")); } catch (JSONException e) { android.util.Log.w("Stoklore", "tap skipped", e); }
            }
            if (savings) try { // the "keep your streak" check-in reads this
                JSONObject en = pf.optJSONObject("engage"), old = en == null ? null : en.optJSONObject("streak");
                String month = today().substring(0, 7);
                int n = streak(pf);
                if (en != null) en.put("streak", n > 0 ? new JSONObject().put("n", n).put("through", answered(pf, month) ? month : Portfolio.prevMonth(month)).put("day", old == null ? 1 : old.optInt("day", 1)) : JSONObject.NULL);
            } catch (JSONException ignored) { /* the page's own stays */ }
            return pf;
        }
    }

    /** lib.js applyTaps, one tap. */
    private static void apply(JSONObject pf, JSONObject t) throws JSONException {
        String k = t.optString("k"), d = t.getString("d");
        double amt = t.getDouble("amt");
        if ("spend".equals(k)) {
            JSONArray sp = pf.optJSONArray("spends");
            if (sp == null) pf.put("spends", sp = new JSONArray());
            int at = -1;
            for (int i = 0; i < sp.length(); i++) if (d.equals(sp.getJSONObject(i).optString("d"))) at = i;
            double now = Math.max(0, Math.round(((at < 0 ? 0 : sp.getJSONObject(at).optDouble("amt", 0)) + amt) * 100) / 100.0);
            if (at >= 0) sp.remove(at);
            if (now > 0 || !t.optBoolean("clear")) sp.put(new JSONObject().put("d", d).put("amt", now));
            return;
        }
        JSONObject a = asset(pf, t.optString("a"));
        if (a == null) return;
        JSONArray adds = a.optJSONArray("adds");
        if (adds == null) a.put("adds", adds = new JSONArray());
        if ("sip".equals(k)) { if (monthly(a, d.substring(0, 7)) == null) adds.put(new JSONObject().put("d", d).put("amt", amt).put("sip", true)); }
        else if ("unsip".equals(k)) for (int i = adds.length() - 1; i >= 0; i--) {
            JSONObject x = adds.getJSONObject(i);
            if (x.optBoolean("sip") && d.equals(x.optString("d")) && x.optDouble("amt") == amt) { adds.remove(i); return; }
        }
    }

    private static JSONObject asset(JSONObject pf, String id) {
        JSONArray as = pf.optJSONArray("assets");
        for (int i = 0; as != null && i < as.length(); i++) if (id.equals(as.optJSONObject(i).optString("id"))) return as.optJSONObject(i);
        return null;
    }

    /** The month's answer on an item (amt 0 = skipped), or null. */
    static JSONObject monthly(JSONObject a, String month) {
        JSONArray adds = a.optJSONArray("adds");
        for (int i = 0; adds != null && i < adds.length(); i++) { JSONObject x = adds.optJSONObject(i); if (x.optBoolean("sip") && x.optString("d").startsWith(month)) return x; }
        return null;
    }

    /** Has a monthly amount set up by `month` (loans and cards don't). */
    static boolean saves(JSONObject a, String month) {
        JSONObject sip = a.optJSONObject("sip");
        return sip != null && !"loan".equals(a.optString("kind")) && !"card".equals(a.optString("kind")) && month.compareTo(sip.optString("from", month)) >= 0;
    }

    private static boolean put(JSONObject a, String month) { // money went in, monthly or one-time
        JSONArray adds = a.optJSONArray("adds");
        for (int i = 0; adds != null && i < adds.length(); i++) { JSONObject x = adds.optJSONObject(i); if (x.optDouble("amt", 0) > 0 && x.optString("d").startsWith(month)) return true; }
        return false;
    }

    /** Every monthly saving has its answer for `month`. */
    private static boolean answered(JSONObject pf, String month) {
        JSONArray as = pf.optJSONArray("assets");
        for (int i = 0; as != null && i < as.length(); i++) { JSONObject a = as.optJSONObject(i); if (saves(a, month) && monthly(a, month) == null && !put(a, month)) return false; }
        return true;
    }

    /** Months in a row, this one included once it's complete. */
    static int streak(JSONObject pf) {
        String month = today().substring(0, 7);
        JSONObject en = pf.optJSONObject("engage"), sk = en == null ? null : en.optJSONObject("streak");
        boolean in = false;
        JSONArray as = pf.optJSONArray("assets");
        for (int i = 0; as != null && i < as.length(); i++) in |= saves(as.optJSONObject(i), month) && put(as.optJSONObject(i), month);
        return Portfolio.streakNow(sk == null ? 0 : sk.optInt("n"), sk == null ? "" : sk.optString("through"), answered(pf, month), in, month);
    }

    static double spentOn(JSONObject pf, String d) {
        JSONArray sp = pf.optJSONArray("spends");
        for (int i = 0; sp != null && i < sp.length(); i++) if (d.equals(sp.optJSONObject(i).optString("d"))) return sp.optJSONObject(i).optDouble("amt", Double.NaN);
        return Double.NaN;
    }

    static boolean hidden(JSONObject pf) { return pf.optBoolean("hide") || pf.optBoolean("hideNw"); }
    static double limit(JSONObject pf) { return pf.optDouble("dayLimit", 0); }

    /** "₹340 of ₹800" / "₹340"; with amounts hidden, the share of the limit. */
    static String todayText(JSONObject pf) {
        double v = spentOn(pf, today()), lim = limit(pf);
        if (Double.isNaN(v)) v = 0;
        if (hidden(pf)) return lim > 0 ? Math.round(v / lim * 100) + "% of your limit" : Portfolio.MASK;
        return Portfolio.inr(v) + (lim > 0 ? " of " + Portfolio.inr(lim) : "");
    }

    /** A tap for TapReceiver: "what:arg". */
    static PendingIntent act(Context c, String what) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TapReceiver.class).setAction(what), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // ---- the evening question ----
    /** Asks for `day`'s total; `note` replaces the usual line (a typo to fix, an undo done). */
    static void ask(Context c, String day, String note) {
        JSONObject pf = read(c);
        double v = spentOn(pf, day);
        String text = note != null ? note : Double.isNaN(v) ? "Type the day's total. 0 for a no-spend day." : Widgets.mask(Portfolio.inr(v), hidden(pf)) + " logged so far. Type the day's total.";
        // the reply is written into the intent, so this one must be mutable (it names its receiver, so it goes nowhere else)
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, TapReceiver.class).setAction("reply:" + day),
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
        Notification.Action reply = new Notification.Action.Builder(Icon.createWithResource(c, R.drawable.ic_stat), "Type amount", pi)
            .addRemoteInput(new RemoteInput.Builder("amt").setLabel("Total for the day (₹)").build()).setAllowGeneratedReplies(false).build();
        show(c, "How much did you spend " + (day.equals(today()) ? "today?" : "on " + LocalDate.parse(day).format(java.time.format.DateTimeFormatter.ofPattern("d MMM")) + "?"), text, reply);
    }

    static void answered(Context c, String day, long id) {
        JSONObject pf = read(c);
        Notification.Action undo = new Notification.Action.Builder(Icon.createWithResource(c, R.drawable.ic_stat), "Undo", act(c, "undoask:" + id + ":" + day)).build();
        double v = spentOn(pf, day), lim = limit(pf);
        show(c, "Logged " + Widgets.mask(Portfolio.inr(Double.isNaN(v) ? 0 : v), hidden(pf)), lim > 0 ? (v > lim ? "Over your daily limit." : "Within your daily limit.") : "Saved to your spending.", undo);
    }

    private static void show(Context c, String title, String text, Notification.Action action) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel("spend", "Evening spending question", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("Asks what you spent today; type the answer in the notification");
        nm.createNotificationChannel(ch); // no effect when it exists
        Intent open = new Intent(c, MainActivity.class).putExtra("route", "goals").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        nm.notify(ASK_ID, new Notification.Builder(c, "spend").setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
            .setContentIntent(PendingIntent.getActivity(c, ASK_ID, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .addAction(action).setOnlyAlertOnce(true).setAutoCancel(true).build());
    }
}
