package com.stoklore.app;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Desktop check of Portfolio.java (the background job's maths and alert rules). Run with mobile/test/check-java.sh. */
public class PortfolioCheck {
    static int n;
    static void ok(boolean c, String what) { n++; if (!c) throw new AssertionError(what); }
    static void eq(Object a, Object b, String what) { n++; if (a == null ? b != null : !a.equals(b)) throw new AssertionError(what + ": got <" + a + "> want <" + b + ">"); }

    static Portfolio.Pos pos(String s, double qty, double avg, double price, double prev) {
        Portfolio.Pos p = new Portfolio.Pos(s, qty, avg); p.price = price; p.prev = prev; return p;
    }

    /** Runs alert `a` over a path of prices for one stock ("S", qty 10, previous close 100) and returns the
     *  messages, "-" where it stayed quiet. */
    static List<String> path(Portfolio.Alert a, double... prices) { return path(a, new Portfolio.State(), prices); }
    static List<String> path(Portfolio.Alert a, Portfolio.State st, double... prices) {
        List<String> out = new java.util.ArrayList<>();
        Portfolio.Pos p = pos("S", 10, 90, 100, 100);
        for (double x : prices) {
            p.price = x;
            String m = Portfolio.check(a, st, Arrays.asList(p), "d1", 1);
            out.add(m == null ? "-" : m);
        }
        return out;
    }
    static Portfolio.Alert al(String metric, String mode, double v, double v2, boolean repeat) {
        return new Portfolio.Alert("t", metric, "price".equals(metric) || "sday".equals(metric) ? "S" : null, v, v2, mode, repeat, Double.NaN);
    }
    /** Indexes that fired, e.g. "2,7". */
    static String fired(List<String> r) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < r.size(); i++) if (!"-".equals(r.get(i))) b.append(b.length() > 0 ? "," : "").append(i);
        return b.toString();
    }

    static void modes() {
        // up: the first check only learns the side; re-arms only 0.5% under the line (99.5 for 100)
        List<String> r = path(al("price", "up", 100, Double.NaN, true), 100, 98, 101, 102, 99.6, 101, 99, 101);
        eq(fired(r), "2,7", "up: crossings at 2 and 7, the 99.6 dip is inside the margin");
        eq(r.get(2), "S ₹101.00 — crossed above ₹100.00", "up message");
        eq(fired(path(al("price", "up", 100, Double.NaN, true), 105, 106, 107)), "", "up: already above at the first check never fires");
        eq(fired(path(al("price", "above", 100, Double.NaN, true), 105, 106, 99, 101)), "0,3", "above: fires at once when already past, again after re-arm");
        eq(path(al("price", "above", 100, Double.NaN, true), 105).get(0), "S ₹105.00 — above your ₹100.00", "above message");
        // down mirrors up: re-arm above 100.5
        eq(fired(path(al("price", "down", 100, Double.NaN, true), 103, 99, 100.4, 99.9, 101, 98)), "1,5", "down: crossings at 1 and 5");
        eq(fired(path(al("price", "below", 100, Double.NaN, true), 95)), "0", "below: fires at once");
        // cross: both ways, each direction with its own margin
        r = path(al("price", "cross", 100, Double.NaN, true), 102, 99, 101, 98.9, 101);
        eq(fired(r), "1,2,3,4", "cross: every real crossing");
        ok(r.get(1).contains("crossed below") && r.get(2).contains("crossed above") && r.get(3).contains("crossed below"), "cross directions: " + r);
        eq(fired(path(al("price", "cross", 100, Double.NaN, true), 101, 99.8, 100.2, 99.8, 100.2, 99.9)), "1", "cross: hovering on the line fires once");
        // once: fires one time and is done
        Portfolio.State so = new Portfolio.State();
        eq(fired(path(al("price", "up", 100, Double.NaN, false), so, 98, 101, 98, 101)), "1", "once: only the first crossing");
        ok(so.done, "once: done");

        // enter / exit a zone 95-105 (margins 0.475 under, 0.525 over)
        r = path(al("price", "enter", 95, 105, true), 90, 96, 104, 106, 104.9);
        eq(fired(r), "1,4", "enter: from below, then from above");
        eq(r.get(1), "S ₹96.00 — entered your ₹95.00–₹105.00 zone from below", "enter message");
        ok(r.get(4).endsWith("from above"), "enter from above: " + r.get(4));
        eq(fired(path(al("price", "enter", 105, 95, true), 100, 90, 100)), "2", "enter: zone given high-low still works; inside at the first check doesn't fire");
        r = path(al("price", "exit", 95, 105, true), 100, 105.3, 106, 100, 94.6, 94);
        eq(fired(r), "2,5", "exit: 105.3 and 94.6 are inside the margins");
        eq(r.get(2), "S ₹106.00 — broke above your ₹95.00–₹105.00 zone", "exit up message");
        ok(r.get(5).contains("broke below"), "exit down: " + r.get(5));
        eq(fired(path(al("price", "enter", 95, 105, true), 90, 110, 90)), "", "a jump straight across the zone is neither");
        eq(fired(path(al("price", "exit", 95, 105, true), 90, 110, 90)), "", "exit needs to have been inside");
        eq(fired(path(al("price", "enter", 100, 100, true), 90, 100)), "", "an empty zone never fires");

        // % moves today: S's previous close is 100; margin 0.1 points
        r = path(al("sday", "below", -3, Double.NaN, true), 99, 96.8, 97.05, 96.9, 97.2, 96.5);
        eq(fired(r), "1,5", "stock today below −3%: re-arms only above −2.9%");
        eq(r.get(1), "S −3.2% today — below your −3%", "stock % message");
        eq(fired(path(al("pday", "up", 2, Double.NaN, true), 100, 101, 102.5)), "2", "holdings today crosses +2%");
        eq(path(al("pday", "up", 2, Double.NaN, true), 100, 102.5).get(1), "Holdings +2.5% today — crossed above +2%", "holdings % message");
        // holdings value: qty 10 -> value = 10 x price
        eq(fired(path(al("value", "down", 1000, Double.NaN, true), 105, 99)), "1", "holdings value crosses down");

        // no price: nothing happens and nothing is learnt
        Portfolio.State sn = new Portfolio.State();
        Portfolio.Pos un = new Portfolio.Pos("S", 10, 90);
        ok(Portfolio.check(al("price", "up", 100, Double.NaN, true), sn, Arrays.asList(un), "d1", 1) == null && !sn.seen, "unpriced: untouched");
        // a stock alert on something neither held nor watched never fires
        ok(Portfolio.check(new Portfolio.Alert("t", "price", "GONE", 1, Double.NaN, "above", true, Double.NaN), new Portfolio.State(),
            Arrays.asList(pos("S", 1, 1, 5, 5)), "d1", 1) == null, "unknown stock: quiet");
        // an old alert's saved state (fired, waiting to re-arm) carries on unchanged
        Portfolio.State old = new Portfolio.State();
        old.armed = false;
        eq(fired(path(new Portfolio.Alert("o", "pabove", "S", 100, true, Double.NaN), old, 101, 99, 101)), "2", "old pabove state: re-arms, then fires");
        // the original kinds read as metric + mode
        Portfolio.Alert ob = new Portfolio.Alert("o", "below", null, 5, true, Double.NaN);
        ok("value".equals(ob.metric) && "below".equals(ob.mode), "below -> value/below");
        ok(new Portfolio.Alert("o", "trail", null, 5, true, Double.NaN).metric == null, "trail stays its own kind");
        ok("above".equals(new Portfolio.Alert("o", "price", "S", 5, Double.NaN, "nonsense", true, Double.NaN).mode), "unknown mode -> above");
    }

    public static void main(String[] args) {
        // the laptop's address: https only, and only its own pages stay inside the app
        String lap = "https://my-mac.tail12.ts.net";
        for (String s : new String[]{"my-mac.tail12.ts.net", " https://My-Mac.tail12.ts.net/ ", "https://my-mac.tail12.ts.net:443/algos?x=1"}) eq(Laptop.clean(s), lap, s);
        eq(Laptop.clean("mac.ts.net:8443"), "https://mac.ts.net:8443", "port kept");
        for (String s : new String[]{null, "", "  ", "http://my-mac.ts.net", "localhost", "javascript:alert(1)", "file:///data", "https://a@b.ts.net", "two words.net"}) eq(Laptop.clean(s), null, "refused: " + s);
        ok(Laptop.inside(lap, lap + "/algos") && Laptop.inside(lap, lap + "/settings?tab=broker"), "own pages");
        for (String s : new String[]{"https://evil.net/my-mac.tail12.ts.net", lap + ".evil.net/", "https://my-mac.tail12.ts.net@evil.net/", lap + ":8443/", "my-mac.tail12.ts.net", "intent://x"}) ok(!Laptop.inside(lap, s), "outside: " + s);
        // money formatting: Indian grouping, real minus
        eq(Portfolio.inr(120340), "₹1,20,340", "inr lakh");
        eq(Portfolio.inr(12345678.4), "₹1,23,45,678", "inr crore");
        eq(Portfolio.inr(999), "₹999", "inr small");
        eq(Portfolio.signed(-2100), "−₹2,100", "signed minus");
        eq(Portfolio.signed(600), "+₹600", "signed plus");
        eq(Portfolio.inr2(3295.4), "₹3,295.40", "inr2");
        eq(Portfolio.pct(-1.234), "−1.2%", "pct");
        eq(Portfolio.inr(-0.2), "₹0", "no minus zero");

        // totals match lib.js valuePortfolio: unpriced out, P&L only where a buy price exists
        List<Portfolio.Pos> ps = Arrays.asList(pos("A", 10, 100, 120, 110), pos("B", 5, Double.NaN, 40, 50), new Portfolio.Pos("C", 1, 50));
        Portfolio.Totals t = Portfolio.totals(ps);
        eq(t.value, 1400.0, "value"); eq(t.pnl, 200.0, "pnl"); eq(t.day, 50.0, "day"); eq(t.priced, 2, "priced"); eq(t.missing, 1, "missing");
        eq(Math.round(t.pnlPct() * 1e6) / 1e6, 20.0, "pnl pct");

        // "below": fires once, stays quiet while under, re-arms only 0.5% back above, fires again
        Portfolio.Alert below = new Portfolio.Alert("a", "below", null, 108000, true, Double.NaN);
        Portfolio.State st = new Portfolio.State();
        List<Portfolio.Pos> one = Arrays.asList(pos("X", 1, 100000, 120000, 120000));
        ok(Portfolio.check(below, st, one, "d1", 1) == null, "above the line: quiet");
        one.get(0).price = 107900;
        eq(Portfolio.check(below, st, one, "d1", 2), "Holdings ₹1,07,900 — below your ₹1,08,000", "fires on the cross");
        ok(Portfolio.check(below, st, one, "d1", 3) == null, "no repeat while below");
        one.get(0).price = 108200; // back above, but inside the margin
        ok(Portfolio.check(below, st, one, "d1", 4) == null && !st.armed, "inside margin: not re-armed");
        one.get(0).price = 108600;
        ok(Portfolio.check(below, st, one, "d1", 5) == null && st.armed, "past margin: re-armed");
        one.get(0).price = 107000;
        ok(Portfolio.check(below, st, one, "d1", 6) != null, "fires again after re-arm");

        // one-time alert is done after firing
        Portfolio.Alert once = new Portfolio.Alert("b", "above", null, 150000, false, Double.NaN);
        Portfolio.State so = new Portfolio.State();
        one.get(0).price = 151000;
        ok(Portfolio.check(once, so, one, "d1", 1) != null && so.done, "once fires and is done");
        one.get(0).price = 100000; Portfolio.check(once, so, one, "d1", 2); one.get(0).price = 160000;
        ok(Portfolio.check(once, so, one, "d1", 3) == null, "done stays done");

        // trailing: high follows the value up; fires when it gives back the amount from the high
        Portfolio.Alert trail = new Portfolio.Alert("c", "trail", null, 10000, true, 120000);
        Portfolio.State sl = new Portfolio.State();
        one.get(0).price = 125000; ok(Portfolio.check(trail, sl, one, "d1", 1) == null && sl.high == 125000, "high rises");
        one.get(0).price = 116000; ok(Portfolio.check(trail, sl, one, "d1", 2) == null, "gave back 9k: quiet");
        one.get(0).price = 114900;
        eq(Portfolio.check(trail, sl, one, "d1", 3), "Holdings ₹1,14,900 — gave back ₹10,100 from the high of ₹1,25,000", "trail fires");

        // day loss re-arms on a new day
        Portfolio.Alert dl = new Portfolio.Alert("d", "dayloss", null, 5000, true, Double.NaN);
        Portfolio.State sd = new Portfolio.State();
        List<Portfolio.Pos> dayp = Arrays.asList(pos("X", 100, 900, 940, 1000));
        ok(Portfolio.check(dl, sd, dayp, "d1", 1) != null, "day loss fires");
        ok(Portfolio.check(dl, sd, dayp, "d1", 2) == null, "not again the same day");
        ok(Portfolio.check(dl, sd, dayp, "d2", 3) != null, "again on a new day");

        // stock price + any-holding-drop (each stock reported once a day)
        Portfolio.Alert pb = new Portfolio.Alert("e", "pbelow", "TCS", 3300, true, Double.NaN);
        List<Portfolio.Pos> two = Arrays.asList(pos("TCS", 1, 3000, 3295.4, 3400), pos("INFY", 2, 1500, 1400, 1500));
        eq(Portfolio.check(pb, new Portfolio.State(), two, "d1", 1), "TCS ₹3,295.40 — below your ₹3,300.00", "price alert");
        Portfolio.Alert drop = new Portfolio.Alert("f", "stockdrop", null, 5, true, Double.NaN);
        Portfolio.State sdr = new Portfolio.State();
        eq(Portfolio.check(drop, sdr, two, "d1", 1), "INFY −6.7% today — past your −5% line", "stockdrop");
        ok(Portfolio.check(drop, sdr, two, "d1", 2) == null, "same stock not twice a day");

        // what moved since the last check, falls first; best / worst
        Map<String, Double> last = new HashMap<>();
        last.put("TCS", 3400.0); last.put("INFY", 2900.0);
        eq(Portfolio.moved(two, last), "Since last check: TCS −₹105 · INFY −₹100", "moved: biggest fall first");
        Map<String, Double> last2 = new HashMap<>(); last2.put("TCS", 3000.0); last2.put("INFY", 3000.0);
        eq(Portfolio.moved(two, last2), "Since last check: INFY −₹200 · TCS +₹295", "moved falls first");
        eq(Portfolio.bestWorst(two), "Best TCS −₹105 (−3.1%) · Worst INFY −₹200 (−6.7%)", "best worst");

        // summary schedule (minutes past midnight IST)
        eq(Portfolio.due("hourly", 9 * 60 + 10, "d1", "", "", ""), null, "before 09:20");
        eq(Portfolio.due("hourly", 9 * 60 + 25, "d1", "", "", ""), "open", "open");
        eq(Portfolio.due("hourly", 10 * 60 + 5, "d1", "d1", "", ""), null, "10:05 nothing");
        eq(Portfolio.due("hourly", 10 * 60 + 20, "d1", "d1", "", ""), "hour:10", "10:20 hourly");
        eq(Portfolio.due("hourly", 10 * 60 + 35, "d1", "d1", "", "d1T10"), null, "hour sent");
        eq(Portfolio.due("2h", 11 * 60 + 20, "d1", "d1", "", ""), null, "2h skips odd hour");
        eq(Portfolio.due("2h", 12 * 60 + 20, "d1", "d1", "", ""), "hour:12", "2h even hour");
        eq(Portfolio.due("openclose", 12 * 60 + 20, "d1", "d1", "", ""), null, "openclose no hourly");
        eq(Portfolio.due("hourly", 15 * 60 + 40, "d1", "d1", "", ""), "close", "close");
        eq(Portfolio.due("hourly", 15 * 60 + 50, "d1", "d1", "d1", ""), null, "close sent");
        eq(Portfolio.due("off", 15 * 60 + 40, "d1", "", "", ""), null, "off");

        String[] s = Portfolio.summary("close", Portfolio.totals(two), Double.NaN, two);
        eq(s[0], "Market closed · holdings ₹6,095", "summary title");
        ok(s[1].startsWith("Today −₹305 (−4.8%) · P&L +₹95 (+1.6%)"), "summary body: " + s[1]);

        // a price alert on a watchlist stock fires with no holdings at all; totals ignore the watchlist
        List<Portfolio.Pos> none = new java.util.ArrayList<>(), watch = Arrays.asList(pos("INFY", 0, Double.NaN, 1390, 1400));
        eq(Portfolio.check(new Portfolio.Alert("w", "pbelow", "INFY", 1400, true, Double.NaN), new Portfolio.State(), none, watch, "d1", 1),
            "INFY ₹1,390.00 — below your ₹1,400.00", "watchlist price alert");
        ok(Portfolio.check(new Portfolio.Alert("w2", "below", null, 5, true, Double.NaN), new Portfolio.State(), none, watch, "d1", 1) == null, "no holdings: no portfolio alert");

        modes();

        // filings: which ones are worth a notification, and the snippet's parts
        eq(Portfolio.filingKind("Board Meeting Intimation for Financial Results for Q3"), "Results", "results");
        eq(Portfolio.filingKind("Corporate Action-Board approves Dividend"), "Dividend", "dividend");
        eq(Portfolio.filingKind("Announcement under Regulation 30 (LODR)-Newspaper Publication of results"), null, "newspaper noise");
        eq(Portfolio.filingKind("Change in Director"), null, "not interesting");
        List<Portfolio.Filing> fl = Portfolio.parseFilings("<ul><li class=\"x\"><a href=\"https://www.bseindia.com/a.pdf?x=1&amp;y=2\" target=\"_blank\"> Board Meeting Intimation <div class=\"ink\"><time datetime=\"2026-11-19T17:39:33+05:30\">19 Nov</time> - for results</div></a></li>"
            + "<li><a href=\"http://insecure/x.pdf\">Dropped</a></li><li><span>no link</span></li></ul>");
        eq(fl.size(), 1, "filings parsed"); eq(fl.get(0).url, "https://www.bseindia.com/a.pdf?x=1&y=2", "filing url");
        eq(fl.get(0).date, "2026-11-19T17:39:33+05:30", "filing date"); ok(fl.get(0).title.startsWith("Board Meeting Intimation 19 Nov"), "filing title: " + fl.get(0).title);

        // app updates: main versions only
        ok(Portfolio.newerVersion("3.4", "3.3-dev.2"), "3.4 is newer than 3.3-dev.2");
        ok(!Portfolio.newerVersion("3.3", "3.3-dev.2"), "a dev build isn't told to update to its own main version");
        ok(Portfolio.newerVersion("3.10", "3.9") && !Portfolio.newerVersion("3.3", "3.4") && !Portfolio.newerVersion("x", "3.3"), "numeric compare");
        ok(Portfolio.newerVersion("3.3.1", "3.3-dev.4") && !Portfolio.newerVersion("3.3.1", "3.3.1") && Portfolio.newerVersion("3.4", "3.3.9")
            && !Portfolio.newerVersion("3.3.2", "3.3.10"), "patch releases");

        // 52-week high / low and volume spikes: each stock onceSt a day, on one stock or on all (holdings + watchlist)
        {
            Portfolio.Pos a = new Portfolio.Pos("AAA", 10, 100), b = new Portfolio.Pos("BBB", 5, 50), w = new Portfolio.Pos("WWW", 0, Double.NaN);
            a.price = 120; a.hi52 = 118; a.lo52 = 80; a.avgVol = 1000; a.vol = 3500;
            b.price = 40; b.hi52 = 70; b.lo52 = 41; b.avgVol = 0; b.vol = 9e9;
            w.price = 10; w.hi52 = 9.5; w.lo52 = 5;
            java.util.List<Portfolio.Pos> hs = Arrays.asList(a, b), ws = Arrays.asList(w);
            Portfolio.State s1 = new Portfolio.State();
            Portfolio.Alert hi = new Portfolio.Alert("h", "hi52", null, 1, true, Double.NaN);
            eq(Portfolio.check(hi, s1, hs, ws, "d1", 1), "AAA ₹120.00 (high was ₹118.00), WWW ₹10.00 (high was ₹9.50) — new 52-week high", "52w high: holdings and watchlist");
            ok(Portfolio.check(hi, s1, hs, ws, "d1", 2) == null, "52w high: onceSt a day per stock");
            ok(Portfolio.check(hi, s1, hs, ws, "d2", 3) != null, "52w high: again the next day");
            eq(Portfolio.check(new Portfolio.Alert("l", "lo52", null, 1, true, Double.NaN), new Portfolio.State(), hs, ws, "d1", 1), "BBB ₹40.00 (low was ₹41.00) — new 52-week low", "52w low");
            ok(Portfolio.check(new Portfolio.Alert("l2", "lo52", "AAA", 1, true, Double.NaN), new Portfolio.State(), hs, ws, "d1", 1) == null, "52w low on one stock: not that one");
            eq(Portfolio.check(new Portfolio.Alert("v", "volx", null, 3, true, Double.NaN), new Portfolio.State(), hs, ws, "d1", 1), "AAA 3.5× — volume vs its 20-day average (your 3× line)", "volume spike; no average = no alert");
            ok(Portfolio.check(new Portfolio.Alert("v4", "volx", null, 4, true, Double.NaN), new Portfolio.State(), hs, ws, "d1", 1) == null, "under the line: quiet");
            Portfolio.State onceSt = new Portfolio.State();
            Portfolio.Alert oneA = new Portfolio.Alert("o", "hi52", "AAA", 1, false, Double.NaN);
            ok(Portfolio.check(oneA, onceSt, hs, ws, "d1", 1) != null && Portfolio.check(oneA, onceSt, hs, ws, "d2", 2) == null, "once: done after firing");
            // stats from daily bars: today's bar left out, a year back, last 20 for volume
            long day = 86400, t0 = java.time.LocalDate.parse("2026-11-30").atStartOfDay(java.time.ZoneId.of("Asia/Kolkata")).toEpochSecond() + 10 * 3600;
            int n = 400; long[] tt = new long[n]; double[] h = new double[n], l = new double[n], v = new double[n];
            for (int i = 0; i < n; i++) { tt[i] = t0 - (n - 1 - i) * day; h[i] = 100 + i; l[i] = 50 + i; v[i] = i < n - 21 ? 1 : 10; }
            h[0] = 9999; l[0] = 1; // older than a year: ignored
            h[n - 1] = 5000; v[n - 1] = 1e6; // today: ignored
            double[] st3 = Portfolio.stats(tt, h, l, v, "2026-11-30");
            ok(st3[0] == 100 + n - 2 && st3[1] == 50 + (n - 1 - 365) && st3[2] == 10, "stats: " + Arrays.toString(st3));
        }

        // network log: host, time, status, source only; newest kept; JSON for the privacy screen
        eq(Http.logLine(5, "a.com\tx", 200, "app"), "5\ta.comx\t200\tapp", "log line: no tabs smuggled in");
        java.util.List<String> lg = new java.util.ArrayList<>();
        for (int i = 0; i < 10; i++) lg.add(Http.logLine(i, "h" + i, 200, "background"));
        eq(String.join(",", Http.trim(lg, 3)), Http.logLine(7, "h7", 200, "background") + "," + Http.logLine(8, "h8", 200, "background") + "," + Http.logLine(9, "h9", 200, "background"), "keeps the newest");
        eq(Http.logJson(java.util.Arrays.asList(Http.logLine(1, "x.in", -1, "app"), "garbage", "1\ty\tabc\tapp")), "[{\"t\":1,\"host\":\"x.in\",\"status\":-1,\"src\":\"app\"}]", "log JSON, bad lines dropped");
        ok(!Http.HOSTS.contains("dhan.co") && Http.HOSTS.contains("api.dhan.co"), "allowlist: only hosts the app fetches");

        // monthly contributions due (same rule as lib.js dueContributions)
        ok(!Portfolio.sipDue("2026-12-04", 5, "2026-01", false) && Portfolio.sipDue("2026-12-05", 5, "2026-01", false), "sip: due from its day");
        ok(!Portfolio.sipDue("2026-12-20", 5, "2026-01", true), "sip: done / skipped this month");
        ok(!Portfolio.sipDue("2025-12-20", 5, "2026-01", false), "sip: not before it was set up");
        ok(Portfolio.sipDue("2026-02-28", 31, "2026-01", false) && !Portfolio.sipDue("2026-02-27", 31, "2026-01", false), "sip: day 31 in February is the 28th");

        // check-ins: milestones, the daily / weekly cap, time away, the March window, the weekly recap
        eq(Portfolio.milestone(260, 1000, 0), 25, "milestone: first quarter");
        eq(Portfolio.milestone(600, 1000, 25), 50, "milestone: the highest reached");
        eq(Portfolio.milestone(600, 1000, 50), 0, "milestone: sent already");
        eq(Portfolio.milestone(1000, 1000, 75), 100, "milestone: reached");
        eq(Portfolio.milestone(Double.NaN, 1000, 0) + Portfolio.milestone(500, 0, 0), 0, "milestone: unknown net worth / no goal");
        ok(!Portfolio.nudgeRoom(java.util.Arrays.asList("2026-12-06"), "2026-12-06"), "nudge: one a day");
        ok(!Portfolio.nudgeRoom(java.util.Arrays.asList("2026-12-01", "2026-12-03", "2026-12-05"), "2026-12-06"), "nudge: three a week");
        ok(Portfolio.nudgeRoom(java.util.Arrays.asList("2026-11-29", "2026-12-03", "2026-12-05"), "2026-12-06"), "nudge: a week rolls");
        eq(Portfolio.awayStep("2026-11-23", "2026-12-06"), 0, "away: 13 days");
        eq(Portfolio.awayStep("2026-11-22", "2026-12-06"), 14, "away: 2 weeks");
        eq(Portfolio.awayStep("2026-11-06", "2026-12-06"), 30, "away: a month");
        eq(Portfolio.dueStage("2027-06-01", "2026-12-07"), 0, "due: 176 days out");
        eq(Portfolio.dueStage("2027-03-07", "2026-12-07"), 90, "due: 90 days");
        eq(Portfolio.dueStage("2027-01-06", "2026-12-07"), 30, "due: 30 days");
        eq(Portfolio.dueStage("2026-12-14", "2026-12-07"), 7, "due: 7 days");
        eq(Portfolio.dueStage("2026-12-07", "2026-12-07"), 7, "due: today");
        eq(Portfolio.dueStage("2026-12-06", "2026-12-07"), -1, "due: passed");
        eq(Portfolio.perDay(60000, 100000, "2027-03-17", "2026-12-07"), 400.0, "pace: 40,000 over 100 days");
        eq(Double.isNaN(Portfolio.perDay(100000, 100000, "2027-03-17", "2026-12-07")), true, "pace: reached");
        eq(Double.isNaN(Portfolio.perDay(Double.NaN, 100000, "2027-03-17", "2026-12-07")), true, "pace: not priced yet");
        eq(Double.isNaN(Portfolio.perDay(0, 100000, "2026-12-07", "2026-12-07")), true, "pace: no days left");
        eq(Portfolio.timeDue("09:00", 539), false, "daily: before"); eq(Portfolio.timeDue("09:00", 545), true, "daily: just after");
        eq(Portfolio.timeDue("09:00", 720), false, "daily: too late");
        eq(Portfolio.paydayDue(31, "2027-02-28"), true, "payday: 31 in February"); eq(Portfolio.paydayDue(1, "2026-12-03"), true, "payday: 2 days late");
        eq(Portfolio.paydayDue(1, "2026-12-04"), false, "payday: gone"); eq(Portfolio.paydayDue(7, "2026-12-06"), false, "payday: not yet");
        eq(Portfolio.lakh(1000000), "₹10 lakh", "lakh"); eq(Portfolio.lakh(1050000), "₹10.5 lakh", "lakh: decimals"); eq(Portfolio.lakh(12500000), "₹1.25 crore", "crore");
        eq(Portfolio.lakh(95000), "₹95,000", "under a lakh"); eq(Portfolio.mask("your ₹10.5 lakh goal", true), "your ₹ •••• goal", "mask: lakh");
        eq(Portfolio.sipWindow("2027-04-05"), true, "SIP: April"); eq(Portfolio.sipWindow("2027-05-05"), false, "SIP: May");
        {
            List<String> sdays = new java.util.ArrayList<>(); List<Double> sa = new java.util.ArrayList<>();
            for (int i = 1; i <= 14; i++) { sdays.add(java.time.LocalDate.parse("2026-12-07").minusDays(i).toString()); sa.add(500.0); }
            for (int i = 0; i < 3; i++) { sdays.add(java.time.LocalDate.parse("2026-12-07").plusDays(i).toString()); sa.add(100.0); }
            double[] w = Portfolio.spendWeek(sdays, sa, "2026-12-13");
            eq(w[0], 300.0, "spend: this week"); eq(w[2], -1200.0, "spend: against the same 3 days usually");
            eq(Double.isNaN(Portfolio.spendWeek(sdays, sa, "2026-12-08")[2]), true, "spend: 2 days is too few");
        }
        eq(Portfolio.streakRisk(5, "2026-11", 5, "2026-12-27"), true, "streak: last 5 days, waiting");
        eq(Portfolio.streakRisk(5, "2026-11", 5, "2026-12-26"), false, "streak: too early");
        eq(Portfolio.streakRisk(5, "2026-12", 5, "2026-12-29"), false, "streak: this month done or skipped");
        eq(Portfolio.streakRisk(5, "2026-10", 5, "2026-12-29"), false, "streak: already broken");
        eq(Portfolio.streakRisk(1, "2026-11", 5, "2026-12-29"), false, "streak: one month isn't one");
        eq(Portfolio.streakRisk(3, "2026-12", 31, "2027-01-30"), false, "streak: day 31 not due yet");
        eq(Portfolio.streakRisk(3, "2027-01", 31, "2027-02-28"), true, "streak: day 31 in February");
        eq(Portfolio.awayStep(null, "2026-12-06"), 0, "away: never opened");
        ok(Portfolio.taxWindow("2027-03-10") && Portfolio.taxWindow("2027-03-25") && !Portfolio.taxWindow("2027-03-26") && !Portfolio.taxWindow("2027-02-15"), "tax window");
        eq(Portfolio.prevMonth("2027-01"), "2026-12", "prev month over a year");
        long D = 86400_000L, now0 = 100 * D;
        ok(Portfolio.weekChange(new long[] { now0 - 3 * D, now0 }, new double[] { 1, 2 }, now0) == null, "week: under a week of history");
        double[] wk = Portfolio.weekChange(new long[] { now0 - 9 * D, now0 - 8 * D, now0 - 2 * D, now0 }, new double[] { 90, 100, 105, 110 }, now0);
        ok(wk != null && wk[0] == 100 && wk[1] == 110, "week: last snapshot a week back vs newest");

        // things you own: in net worth, out of the target and FI
        ok(Portfolio.towardGoals(500000, 40000) == 460000 && Portfolio.towardGoals(500000, 0) == 500000 && Double.isNaN(Portfolio.towardGoals(Double.NaN, 40000)), "things don't count towards goals");
        ok(Portfolio.milestone(500000, 1000000, 25) == 50 && Portfolio.milestone(Portfolio.towardGoals(500000, 40000), 1000000, 25) == 0, "a phone doesn't reach a milestone");

        eq(Portfolio.wishTitle(java.util.Arrays.asList("Watch"), java.util.Arrays.asList(30000.0)), "Still want Watch? ₹30,000", "wish: one");
        eq(Portfolio.wishTitle(java.util.Arrays.asList("A", "B"), java.util.Arrays.asList(1.0, 2.0)), "Still want these 2 things?", "wish: several");

        eq(Portfolio.hoursText(6000, 300), "20 hours", "price in hours"); eq(Portfolio.hoursText(450, 300), "1.5 hours", "hours and a half");
        eq(Portfolio.hoursText(300, 300), "1 hour", "one hour"); eq(Portfolio.hoursText(150, 300), "30 minutes", "minutes"); eq(Portfolio.hoursText(600000, 300), "2,000 hours", "many hours");
        ok(Portfolio.level(1200000, 500000) == 1e6 && Portfolio.level(1200000, 1e6) == 0 && Portfolio.level(Double.NaN, 0) == 0, "net worth levels");
        ok("soon".equals(Portfolio.dateStage(3, 3, false)) && Portfolio.dateStage(4, 3, false) == null && "day".equals(Portfolio.dateStage(0, 3, true)) && "late".equals(Portfolio.dateStage(-3, 3, false)) && Portfolio.dateStage(-1, 3, true) == null && Portfolio.dateStage(-4, 3, false) == null, "calendar: which reminder");
        eq(Portfolio.dateText("Car insurance", "insurance", 12000, 3, false), "Car insurance: ₹12,000 due in 3 days", "calendar: a bill"); eq(Portfolio.dateText("SBI FD", "fd", 5, 1, false), "SBI FD matures tomorrow", "calendar: an FD");
        eq(Portfolio.dateText("Gym", "sub", 900, 2, true), "Cancel Gym: ₹900 renews in 2 days", "calendar: a subscription to cancel"); eq(Portfolio.dateText("Card", "card", 0, -1, false), "Card: was due 1 day ago", "calendar: missed");
        try { // the family file: locked, and nothing readable inside (checked with two PDF readers when written)
            byte[] pdf = LockedPdf.make(java.util.Arrays.asList(new String[] { "h1", "Family file" }, new String[] { "p", "Nominee (Asha) ₹5" }), "correct horse", null);
            String raw = new String(pdf, java.nio.charset.StandardCharsets.ISO_8859_1);
            ok(raw.startsWith("%PDF-1.7") && raw.endsWith("%%EOF\n") && raw.contains("/R 6") && raw.contains("/AESV3") && !raw.contains("Nominee") && !raw.contains("Asha"), "locked PDF: encrypted");
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("/U <([0-9a-f]{96})>").matcher(raw);
            byte[] u = m.find() ? new java.math.BigInteger("01" + m.group(1), 16).toByteArray() : new byte[49]; // a leading 1 keeps the zeros
            byte[] salt = java.util.Arrays.copyOfRange(u, 33, 41), want = java.util.Arrays.copyOfRange(u, 1, 33);
            ok(java.util.Arrays.equals(want, LockedPdf.hash("correct horse".getBytes(), salt, new byte[0])) && !java.util.Arrays.equals(want, LockedPdf.hash("wrong".getBytes(), salt, new byte[0])), "locked PDF: only the password opens it");
            ok(LockedPdf.wrap("x", 11, false).size() == 1 && LockedPdf.wrap(new String(new char[400]).replace("\0", "W"), 11, false).size() > 5, "locked PDF: long words are cut");
        } catch (Exception e) { ok(false, "locked PDF: " + e); }
        eq(Portfolio.guessText(4000, 6200), "You guessed ₹4,000, it was ₹6,200", "guess your week");
        eq(Portfolio.splitText(java.util.Arrays.asList("bills", "g:House"), java.util.Arrays.asList(20000.0, 15000.0)), "Bills ₹20,000, House ₹15,000", "payday split");

        // widgets and the tile: streak with this month's taps, typed amounts, a price in days
        ok(Portfolio.streakNow(6, "2026-11", true, true, "2026-12") == 7 && Portfolio.streakNow(6, "2026-11", false, true, "2026-12") == 6 && Portfolio.streakNow(6, "2026-11", true, false, "2026-12") == 6, "streak: grows once all are in");
        ok(Portfolio.streakNow(7, "2026-12", true, true, "2026-12") == 7 && Portfolio.streakNow(7, "2026-12", false, true, "2026-12") == 6, "streak: counted once, an undo takes it back");
        ok(Portfolio.streakNow(6, "2026-10", false, false, "2026-12") == 0 && Portfolio.streakNow(0, "", true, true, "2026-12") == 1 && Portfolio.streakNow(3, "2026-12", true, true, "2027-01") == 4, "streak: broken, new, over a year");
        ok(Portfolio.amount("450") == 450 && Portfolio.amount(" ₹1,200.50 ") == 1200.5 && Portfolio.amount("Rs. 90") == 90 && Portfolio.amount("0") == 0, "amount");
        ok(Double.isNaN(Portfolio.amount("")) && Double.isNaN(Portfolio.amount(null)) && Double.isNaN(Portfolio.amount("lots")) && Double.isNaN(Portfolio.amount("-5")) && Double.isNaN(Portfolio.amount("1e9")), "amount: not one");
        eq(Portfolio.daysText(2000, 400), "5 days", "days"); eq(Portfolio.daysText(400, 400), "1 day", "a day"); eq(Portfolio.daysText(100, 400), "Less than a day", "under a day"); eq(Portfolio.daysText(500000, 400), "1,250 days", "grouped");

        // hide amounts: rupees masked in notifications and widgets, percentages kept
        eq(Portfolio.mask("Holdings ₹1,07,900 — below your ₹1,08,000", true), "Holdings ₹ •••• — below your ₹ ••••", "mask: levels");
        eq(Portfolio.mask("Down −₹5,000.50 today (−1.2%)", true), "Down ₹ •••• today (−1.2%)", "mask: signed, % kept");
        eq(Portfolio.mask("Holdings ₹1,07,900", false), "Holdings ₹1,07,900", "mask off");
        eq(Portfolio.mask(Portfolio.signed(-1234), true), Portfolio.MASK, "mask: signed() output");

        // backup encryption: round trip, wrong passphrase, tampering, a fresh IV each time
        try {
            byte[] salt = Seal.salt(), key = Seal.key("correct horse", salt);
            String text = "{\"app\":\"stoklore\",\"kind\":\"backup\",\"note\":\"₹ ünïcode\"}";
            String a = Seal.seal(text, key, salt), b = Seal.seal(text, key, salt);
            ok(Seal.sealed(a) && !a.contains("stoklore\",\"kind\":\"backup\""), "sealed file hides the backup");
            eq(Seal.open(a, "correct horse"), text, "opens with the passphrase");
            ok(Seal.open(a, "wrong horse") == null, "wrong passphrase: null");
            ok(!a.equals(b), "fresh IV per backup");
            String tampered = a.replaceFirst("\"data\":\"(.)", "\"data\":\"" + (a.contains("\"data\":\"A") ? "B" : "A"));
            ok(Seal.open(tampered, "correct horse") == null, "tampered file: null");
            ok(Seal.open("{}", "x") == null && Seal.open("not json", "x") == null, "garbage: null");
        } catch (Exception e) { throw new RuntimeException(e); }

        System.out.println("PortfolioCheck: " + n + " checks passed");
    }
}
