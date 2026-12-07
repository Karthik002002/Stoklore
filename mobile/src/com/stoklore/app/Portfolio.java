package com.stoklore.app;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/** Holdings maths, alert rules and notification text for the background job. No Android and no JSON
 *  here, so mobile/test/PortfolioCheck.java runs it on a desktop JDK. Totals match lib.js valuePortfolio. */
final class Portfolio {
    private Portfolio() {}

    /** An alert re-arms only after the number moves back past its line by this much (0.5%). */
    static final double MARGIN = 0.005;

    static final class Pos {
        final String sym;
        final double qty, avg; // avg is NaN when the buy price is unknown
        double price = Double.NaN, prev = Double.NaN;
        // market stats for the 52-week / volume alerts: the 52-week high and low and the 20-day average volume
        // before today (daily bars, fetched once a day), and today's volume so far - NaN when unknown
        double hi52 = Double.NaN, lo52 = Double.NaN, avgVol = Double.NaN, vol = Double.NaN;
        Pos(String sym, double qty, double avg) { this.sym = sym; this.qty = qty; this.avg = avg; }
        boolean priced() { return !Double.isNaN(price); }
        double value() { return qty * price; }
        boolean hasDay() { return priced() && !Double.isNaN(prev); }
        double day() { return hasDay() ? qty * (price - prev) : 0; }
        double dayPct() { return hasDay() && prev != 0 ? (price / prev - 1) * 100 : Double.NaN; }
    }

    static final class Totals {
        double value, day, prevValue, pnl, base;
        int priced, missing;
        double dayPct() { return prevValue != 0 ? day / prevValue * 100 : Double.NaN; }
        double pnlPct() { return base != 0 ? pnl / base * 100 : Double.NaN; }
    }

    static Totals totals(List<Pos> ps) {
        Totals t = new Totals();
        for (Pos p : ps) {
            if (!p.priced()) { t.missing++; continue; }
            t.priced++;
            t.value += p.value();
            if (p.hasDay()) { t.day += p.day(); t.prevValue += p.value() - p.day(); }
            if (!Double.isNaN(p.avg)) { t.pnl += p.value() - p.qty * p.avg; t.base += p.qty * p.avg; }
        }
        return t;
    }

    /** What a level / zone alert watches: holdings value (₹), holdings today (%), a stock's price (₹) or a
     *  stock's move today (%). */
    static final String[] METRICS = {"value", "pday", "price", "sday"};
    /** How it fires. above / below: whenever the number is past the line (also on the first check).
     *  up / down / cross: only on a crossing - seen on the other side first, then past the line.
     *  enter / exit: the number moves into / out of the zone value..value2 (seen outside / inside first). */
    /** The market kinds: a new 52-week high / low, volume at value × its 20-day average. On one stock (sym)
     *  or on every holding and watched stock (sym null); each stock reported once a day. */
    static final java.util.Set<String> MARKET = new java.util.HashSet<>(java.util.Arrays.asList("hi52", "lo52", "volx"));

    /** 52-week high / low and the 20-day average volume from daily bars (times in seconds, oldest first),
     *  using only bars before `today` (IST). {hi, lo, avgVol}; NaN when there are none. */
    static double[] stats(long[] t, double[] h, double[] l, double[] v, String today) {
        double hi = Double.NaN, lo = Double.NaN, sum = 0;
        int n = 0, end = t.length;
        if (end > 0 && java.time.Instant.ofEpochSecond(t[end - 1]).atZone(java.time.ZoneId.of("Asia/Kolkata")).toLocalDate().toString().equals(today)) end--;
        long cut = end > 0 ? t[end - 1] - 365L * 86400 : 0;
        for (int i = 0; i < end; i++) {
            if (t[i] <= cut) continue;
            hi = Double.isNaN(hi) ? h[i] : Math.max(hi, h[i]);
            lo = Double.isNaN(lo) ? l[i] : Math.min(lo, l[i]);
        }
        for (int i = Math.max(0, end - 20); i < end; i++) { sum += v[i]; n++; }
        return new double[]{hi, lo, n > 0 ? sum / n : Double.NaN};
    }

    static final String[] MODES = {"above", "below", "up", "down", "cross", "enter", "exit"};

    static final class Alert {
        final String id, kind, sym, metric, mode;
        final double value, value2, start;
        final boolean repeat;
        /** The original kinds (below, above, pbelow, pabove, trail, dayloss, stockdrop). */
        Alert(String id, String kind, String sym, double value, boolean repeat, double start) {
            this(id, kind, sym, value, Double.NaN, null, repeat, start);
        }
        /** kind is a metric (value / pday / price / sday) with a mode, or one of the original kinds. */
        Alert(String id, String kind, String sym, double value, double value2, String mode, boolean repeat, double start) {
            this.id = id; this.kind = kind; this.sym = sym; this.value = value; this.value2 = value2; this.repeat = repeat; this.start = start;
            switch (kind) { // the original level kinds are the "above" / "below" modes of a metric
                case "below": this.metric = "value"; this.mode = "below"; break;
                case "above": this.metric = "value"; this.mode = "above"; break;
                case "pbelow": this.metric = "price"; this.mode = "below"; break;
                case "pabove": this.metric = "price"; this.mode = "above"; break;
                default:
                    boolean m = java.util.Arrays.asList(METRICS).contains(kind);
                    this.metric = m ? kind : null;
                    this.mode = m && java.util.Arrays.asList(MODES).contains(mode) ? mode : m ? "above" : null;
            }
        }
        boolean zone() { return "enter".equals(mode) || "exit".equals(mode); }
        boolean pct() { return "pday".equals(metric) || "sday".equals(metric); }
        boolean stock() { return "price".equals(metric) || "sday".equals(metric); }
    }

    /** What the job remembers per alert between runs. */
    static final class State {
        boolean armed = true, done = false;
        boolean armed2 = true; // "cross": the downward half (armed is the upward half)
        boolean seen = false;  // crossing / zone modes: the first check only records the side
        String zone = "";      // enter / exit: "low", "in" or "high" (with the re-arm margin applied)
        double high = Double.NaN;
        double lastV = Double.NaN; // the number at the last check (shown in the app)
        String day = "";
        final Set<String> syms = new TreeSet<>(); // stockdrop: holdings already reported today
        long last;
    }

    /** Checks one alert against the latest prices. Returns the notification title when it fires now, else
     *  null. Fires once per crossing: after firing it stays quiet until the number is back past the line by
     *  MARGIN (or, for the day-based kinds, until the next trading day); a one-time alert is then done. */
    static String check(Alert a, State st, List<Pos> ps, String today, long now) {
        return check(a, st, ps, Collections.<Pos>emptyList(), today, now);
    }

    /** `watch`: watchlist stocks (priced, never in the totals) - a stock price alert may be on one. */
    static String check(Alert a, State st, List<Pos> ps, List<Pos> watch, String today, long now) {
        Totals t = totals(ps);
        boolean market = MARKET.contains(a.kind), daily = "dayloss".equals(a.kind) || "stockdrop".equals(a.kind) || market;
        if (!today.equals(st.day)) { st.day = today; if (daily && !st.done) { st.armed = true; st.syms.clear(); } }
        if (st.done) return null;
        if (a.metric != null) {
            String msg = level(a, st, ps, watch, t);
            if (msg == null) return null;
            st.last = now;
            if (!a.repeat) st.done = true;
            return msg;
        }
        if (market) {
            List<String> names = new ArrayList<>();
            List<Pos> all = new ArrayList<>(ps);
            for (Pos w : watch) if (find(all, w.sym) == null) all.add(w);
            for (Pos p : all) {
                if ((a.sym != null && !a.sym.equals(p.sym)) || !p.priced() || st.syms.contains(p.sym)) continue;
                String m = null;
                if ("hi52".equals(a.kind) && !Double.isNaN(p.hi52) && p.price > p.hi52) m = p.sym + " " + inr2(p.price) + " (high was " + inr2(p.hi52) + ")";
                if ("lo52".equals(a.kind) && !Double.isNaN(p.lo52) && p.price < p.lo52) m = p.sym + " " + inr2(p.price) + " (low was " + inr2(p.lo52) + ")";
                if ("volx".equals(a.kind) && p.avgVol > 0 && !Double.isNaN(p.vol) && p.vol >= a.value * p.avgVol)
                    m = p.sym + " " + trim(Math.floor(p.vol / p.avgVol * 10) / 10) + "×";
                if (m != null) { names.add(m); st.syms.add(p.sym); }
            }
            if (names.isEmpty()) return null;
            st.last = now;
            if (!a.repeat) st.done = true;
            return String.join(", ", names) + ("hi52".equals(a.kind) ? " — new 52-week high" : "lo52".equals(a.kind) ? " — new 52-week low"
                : " — volume vs its 20-day average (your " + trim(a.value) + "× line)");
        }
        if (t.priced == 0 || (t.missing > 0 && !"stockdrop".equals(a.kind))) return null; // see measure()
        double v = t.value;
        boolean hit, clear;
        String msg;
        switch (a.kind) {
            case "trail": {
                if (Double.isNaN(st.high)) st.high = Double.isNaN(a.start) ? v : Math.max(a.start, v);
                st.high = Math.max(st.high, v);
                double line = st.high - a.value;
                hit = v <= line; clear = v > line + st.high * MARGIN;
                msg = "Holdings " + inr(v) + " — gave back " + inr(st.high - v) + " from the high of " + inr(st.high);
                break;
            }
            case "dayloss":
                hit = t.day <= -a.value; clear = t.day > -a.value + v * MARGIN;
                msg = "Down " + inr(-t.day) + " today (" + pct(t.dayPct()) + ") — past your " + inr(a.value) + " limit";
                break;
            case "stockdrop": {
                List<String> names = new ArrayList<>();
                for (Pos p : ps) {
                    double d = p.dayPct();
                    if (!Double.isNaN(d) && d <= -a.value && !st.syms.contains(p.sym)) { names.add(p.sym + " " + pct(d)); st.syms.add(p.sym); }
                }
                if (names.isEmpty()) return null;
                st.last = now;
                if (!a.repeat) st.done = true;
                return String.join(", ", names) + " today — past your −" + trim(a.value) + "% line";
            }
            default:
                return null;
        }
        if (!st.armed) { if (clear) st.armed = true; return null; }
        if (!hit) return null;
        st.armed = false;
        st.last = now;
        if (!a.repeat) st.done = true;
        return msg;
    }

    /** The number a level / zone alert watches, or NaN when it can't be read right now (no price yet, no
     *  previous close for a % move, the stock not held or watched). */
    static double measure(Alert a, List<Pos> ps, List<Pos> watch, Totals t) {
        switch (a.metric) {
            // a holding without a price would drop out of the total and look like a fall: wait for it
            case "value": return t.priced == 0 || t.missing > 0 ? Double.NaN : t.value;
            case "pday": return t.priced == 0 || t.missing > 0 ? Double.NaN : t.dayPct();
            default: {
                Pos p = find(ps, a.sym);
                if (p == null) p = find(watch, a.sym);
                if (p == null || !p.priced()) return Double.NaN;
                return "price".equals(a.metric) ? p.price : p.dayPct();
            }
        }
    }

    /** How far back past a line the number must go before the alert can fire again: 0.5% of the line for ₹,
     *  0.1 percentage points for a % move. Stops a number hovering on the line from firing every check. */
    static double band(Alert a, double line) { return a.pct() ? 0.1 : Math.abs(line) * MARGIN; }

    /** One step of a level / zone alert: updates st and returns the notification title, or null. */
    static String level(Alert a, State st, List<Pos> ps, List<Pos> watch, Totals t) {
        double v = measure(a, ps, watch, t);
        if (Double.isNaN(v)) return null;
        st.lastV = v;
        String subj = subject(a, v);
        double L = a.value;
        if (a.zone()) {
            double lo = Math.min(a.value, a.value2), hi = Math.max(a.value, a.value2);
            if (Double.isNaN(hi) || lo == hi) return null;
            String prev = st.zone, raw = v < lo ? "low" : v > hi ? "high" : "in", next = raw;
            // once inside, it takes a move past the margin to count as out (no flapping on the edge)
            if ("in".equals(prev) && "low".equals(raw) && v >= lo - band(a, lo)) next = "in";
            if ("in".equals(prev) && "high".equals(raw) && v <= hi + band(a, hi)) next = "in";
            st.zone = next;
            boolean first = !st.seen;
            st.seen = true;
            if (first || prev.equals(next)) return null;
            String z = "your " + fmt(a, lo) + "–" + fmt(a, hi) + " zone";
            if ("enter".equals(a.mode) && "in".equals(next))
                return subj + " — entered " + z + " from " + ("low".equals(prev) ? "below" : "above");
            if ("exit".equals(a.mode) && "in".equals(prev))
                return subj + " — broke " + ("high".equals(next) ? "above " : "below ") + z;
            return null; // a jump straight across the zone between checks is neither entering nor leaving it
        }
        double b = band(a, L);
        boolean crossing = !"above".equals(a.mode) && !"below".equals(a.mode);
        if (crossing && !st.seen) { // first check: only learn which side it is on
            st.seen = true;
            // armed = the side a crossing can come from: under the line for up, over it for down;
            // "cross" keeps the upward half in armed and the downward half in armed2
            st.armed = "down".equals(a.mode) ? v > L : v < L;
            st.armed2 = v > L;
            return null;
        }
        st.seen = true;
        switch (a.mode) {
            case "above": return up(st, v, L, b) ? subj + " — above your " + fmt(a, L) : null;
            case "below": return down(st, v, L, b, false) ? subj + " — below your " + fmt(a, L) : null;
            case "up": return up(st, v, L, b) ? subj + " — crossed above " + fmt(a, L) : null;
            case "down": return down(st, v, L, b, false) ? subj + " — crossed below " + fmt(a, L) : null;
            default: { // cross: either way; each direction re-arms on its own margin, so hovering on the line is quiet
                boolean u = up(st, v, L, b), d = down(st, v, L, b, true);
                return u ? subj + " — crossed above " + fmt(a, L) : d ? subj + " — crossed below " + fmt(a, L) : null;
            }
        }
    }

    /** Fires when v reaches the line from below while armed; re-arms once v is back under it by the band. */
    private static boolean up(State st, double v, double line, double b) {
        if (v >= line) {
            if (!st.armed) return false;
            st.armed = false;
            return true;
        }
        if (v < line - b) st.armed = true;
        return false;
    }

    /** The mirror of up(); uses armed2 for the downward half of a "cross" alert. */
    private static boolean down(State st, double v, double line, double b, boolean second) {
        boolean armed = second ? st.armed2 : st.armed;
        boolean fire = false;
        if (v <= line) {
            if (armed) { armed = false; fire = true; }
        } else if (v > line + b) armed = true;
        if (second) st.armed2 = armed; else st.armed = armed;
        return fire;
    }

    static String subject(Alert a, double v) {
        switch (a.metric) {
            case "value": return "Holdings " + inr(v);
            case "pday": return "Holdings " + pct(v) + " today";
            case "price": return a.sym + " " + inr2(v);
            default: return a.sym + " " + pct(v) + " today";
        }
    }

    static String fmt(Alert a, double v) {
        if (a.pct()) return (v > 0 ? "+" : v < 0 ? "−" : "") + trim(Math.round(Math.abs(v) * 100) / 100.0) + "%";
        return "price".equals(a.metric) ? inr2(v) : inr(v);
    }

    /** "INFY −₹2,100 · HDFCBANK −₹1,300 · TCS +₹600": the biggest moves since the last check (falls first),
     *  or since yesterday's close when there was no last check. */
    static String moved(List<Pos> ps, Map<String, Double> last) {
        List<double[]> ch = new ArrayList<>();
        List<String> sy = new ArrayList<>();
        for (Pos p : ps) {
            if (!p.priced()) continue;
            Double before = last == null ? null : last.get(p.sym);
            double d = before != null ? p.value() - before : p.day();
            if (Math.abs(d) >= 1) { ch.add(new double[]{d, sy.size()}); sy.add(p.sym); }
        }
        Collections.sort(ch, (x, y) -> Double.compare(x[0], y[0]));
        List<String> out = new ArrayList<>();
        for (int i = 0; i < ch.size() && out.size() < 3; i++) out.add(sy.get((int) ch.get(i)[1]) + " " + signed(ch.get(i)[0]));
        if (out.isEmpty()) return "";
        return (last == null || last.isEmpty() ? "Today: " : "Since last check: ") + String.join(" · ", out);
    }

    /** "Best TCS +₹900 (+2.1%) · Worst INFY −₹420 (−1.2%)" by today's ₹ move. */
    static String bestWorst(List<Pos> ps) {
        Pos best = null, worst = null;
        for (Pos p : ps) {
            if (!p.hasDay()) continue;
            if (best == null || p.day() > best.day()) best = p;
            if (worst == null || p.day() < worst.day()) worst = p;
        }
        if (best == null) return "";
        String b = "Best " + best.sym + " " + signed(best.day()) + " (" + pct(best.dayPct()) + ")";
        return worst == best ? b : b + " · Worst " + worst.sym + " " + signed(worst.day()) + " (" + pct(worst.dayPct()) + ")";
    }

    /** Title and text of a summary notification. kind: open | hour | close | now. */
    static String[] summary(String kind, Totals t, double lastValue, List<Pos> ps) {
        String today = "Today " + signed(t.day) + " (" + pct(t.dayPct()) + ")";
        String pnl = t.base != 0 ? "P&L " + signed(t.pnl) + " (" + pct(t.pnlPct()) + ")" : "";
        String title;
        switch (kind) {
            case "open": title = "Holdings at the open · " + inr(t.value); break;
            case "close": title = "Market closed · holdings " + inr(t.value); break;
            case "hour":
                title = "Holdings " + inr(t.value) + (Double.isNaN(lastValue) ? "" : " · " + signed(t.value - lastValue) + " since last update");
                break;
            default: title = "Holdings now · " + inr(t.value);
        }
        StringBuilder body = new StringBuilder(today);
        if (!pnl.isEmpty()) body.append(" · ").append(pnl);
        String bw = bestWorst(ps);
        if (!bw.isEmpty()) body.append('\n').append(bw);
        if (t.missing > 0) body.append('\n').append(t.missing).append(t.missing == 1 ? " holding" : " holdings").append(" without a price right now");
        return new String[]{title, body.toString()};
    }

    /** Which summary is due at `min` minutes past midnight IST, or null. Open from 09:20, then on the hour
     *  +15 min (10:15 … 15:15; every other hour for "2h"), close from 15:35; each at most once a day. */
    static String due(String freq, int min, String today, String sentOpen, String sentClose, String sentHour) {
        if ("off".equals(freq)) return null;
        if (min >= 15 * 60 + 35) return today.equals(sentClose) ? null : "close";
        if (min < 9 * 60 + 20) return null;
        if (!today.equals(sentOpen)) return "open";
        if ("openclose".equals(freq)) return null;
        int h = min / 60;
        if (min % 60 < 15 || h < 10 || h > 15) return null;
        if ("2h".equals(freq) && h % 2 != 0) return null;
        return (today + "T" + h).equals(sentHour) ? null : "hour:" + h;
    }

    // ---- filings a holder cares about (lib.js filingKind keeps the same list) ----
    private static final String[][] FILING_KINDS = {
        {"financial results|\\bresults?\\b", "Results"}, {"board meeting", "Board meeting"}, {"dividend", "Dividend"}, {"record date", "Record date"},
        {"bonus", "Bonus"}, {"split|sub-?division", "Split"}, {"buy ?back", "Buyback"}, {"rights issue", "Rights issue"},
        {"annual general meeting|\\bagm\\b", "AGM"}, {"merger|amalgamation|acquisition|demerger", "Merger / acquisition"}, {"credit rating", "Credit rating"},
    };
    private static final java.util.regex.Pattern NOISE = java.util.regex.Pattern.compile(
        "newspaper|trading window|74\\s*\\(5\\)|loss of share|duplicate share|compliances?-certificate|investor (meet|presentation)|analyst", java.util.regex.Pattern.CASE_INSENSITIVE);

    static String filingKind(String text) {
        if (text == null || NOISE.matcher(text).find()) return null;
        for (String[] k : FILING_KINDS) if (java.util.regex.Pattern.compile(k[0], java.util.regex.Pattern.CASE_INSENSITIVE).matcher(text).find()) return k[1];
        return null;
    }

    static final class Filing {
        final String title, url, date; // date: ISO datetime from the page, or ""
        Filing(String title, String url, String date) { this.title = title; this.url = url; this.date = date; }
    }

    /** Screener's /announcements/recent/<id>/ snippet -> filings (https links only). */
    static List<Filing> parseFilings(String html) {
        List<Filing> out = new ArrayList<>();
        java.util.regex.Matcher li = java.util.regex.Pattern.compile("<li[^>]*>(.*?)</li>", java.util.regex.Pattern.DOTALL).matcher(html == null ? "" : html);
        while (li.find()) {
            String item = li.group(1);
            java.util.regex.Matcher a = java.util.regex.Pattern.compile("<a[^>]*href=\"(https://[^\"]+)\"[^>]*>(.*?)</a>", java.util.regex.Pattern.DOTALL).matcher(item);
            if (!a.find()) continue;
            java.util.regex.Matcher time = java.util.regex.Pattern.compile("datetime=\"([^\"]+)\"").matcher(item);
            String text = a.group(2).replaceAll("<[^>]+>", " ").replace("&amp;", "&").replace("&nbsp;", " ").replaceAll("\\s+", " ").trim();
            if (!text.isEmpty()) out.add(new Filing(text, a.group(1).replace("&amp;", "&"), time.find() ? time.group(1) : ""));
        }
        return out;
    }

    // ---- app updates (lib.js newerVersion keeps the same rule): main versions only ----
    private static int[] ver(String v) { // major.minor or major.minor.patch (patch 0 when missing); "-dev.N" ignored
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^v?(\\d+)\\.(\\d+)(?:\\.(\\d+))?").matcher(v == null ? "" : v);
        return m.find() ? new int[]{Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), m.group(3) == null ? 0 : Integer.parseInt(m.group(3))} : null;
    }

    /** Is main version `latest` newer than `installed` ("3.3.1" vs "3.3-dev.2" -> true; "3.3" vs "3.3-dev.2" -> false)? */
    static boolean newerVersion(String latest, String installed) {
        int[] a = ver(latest), b = ver(installed);
        if (a == null) return false;
        if (b == null) return true;
        for (int i = 0; i < 3; i++) if (a[i] != b[i]) return a[i] > b[i];
        return false;
    }

    static Pos find(List<Pos> ps, String sym) {
        for (Pos p : ps) if (p.sym.equals(sym)) return p;
        return null;
    }

    // ---- formatting: Indian grouping, ₹, a real minus sign ----
    static String inr(double v) { return money(v, 0); }
    static String inr2(double v) { return money(v, 2); }
    static String signed(double v) { return (v >= 0 ? "+" : "") + inr(v); }
    static String pct(double v) {
        if (Double.isNaN(v)) return "—";
        return (v >= 0 ? "+" : "−") + String.format(Locale.US, "%.1f", Math.abs(v)) + "%";
    }
    static String trim(double v) { return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v); }

    /** A monthly contribution is due on `today` (YYYY-MM-DD): its day has come this month (day 31 in a 30-day
     *  month = the 30th), the month is not before the one it was set up in, and this month isn't done or skipped
     *  yet. Mirrors lib.js dueContributions. */
    static boolean sipDue(String today, int day, String from, boolean handledThisMonth) {
        java.time.LocalDate d = java.time.LocalDate.parse(today);
        String month = today.substring(0, 7);
        return !handledThisMonth && month.compareTo(from) >= 0 && d.getDayOfMonth() >= Math.min(day, d.lengthOfMonth());
    }

    // ---- check-ins (PortfolioJob.nudges): the rules, kept here so the desktop check covers them ----

    /** The highest of 25 / 50 / 75 / 100% of `goal` that `nw` has reached, if above `done` (the last one sent), else 0. */
    static int milestone(double nw, double goal, int done) {
        if (!(goal > 0) || Double.isNaN(nw)) return 0;
        int best = 0;
        for (int l = 25; l <= 100; l += 25) if (nw >= goal * l / 100) best = l;
        return best > done ? best : 0;
    }

    /** Net worth that counts towards the target and financial independence: without `things` (phones, cars... - they're in
     *  net worth, but won't pay for a goal). As the Goals cards show. */
    static double towardGoals(double worth, double things) { return worth - Math.max(0, things); }

    /** Net worth levels, each a badge (lib.js LEVELS is the same list). */
    static final double[] LEVELS = { 1e5, 5e5, 1e6, 2.5e6, 5e6, 1e7, 2e7, 5e7, 1e8 };
    /** The highest level `nw` has reached above `had` (the highest badge); 0 = none. */
    static double level(double nw, double had) {
        double best = 0;
        for (double l : LEVELS) if (nw >= l && l > had) best = l;
        return best;
    }

    /** "20 hours", "1.5 hours", "45 minutes" of work for a price (lib.js hoursText). */
    static String hoursText(double price, double perHour) {
        double h = price / perHour;
        long m = Math.round(h * 60);
        if (m < 1) return "Less than a minute";
        if (m < 60) return m + " minute" + (m == 1 ? "" : "s");
        double x = h < 10 ? Math.round(h * 10) / 10.0 : Math.round(h);
        return (x == Math.floor(x) ? inr(x).replace("₹", "") : String.valueOf(x)) + " hour" + (x == 1 ? "" : "s");
    }

    /** Which reminder a calendar date is at, `days` away: "soon" (within its notice), "day", "late" (up to 3 days, and not
     *  something paid automatically), or null. */
    static String dateStage(long days, int before, boolean auto) { return days == 0 ? "day" : days > 0 ? (days <= before ? "soon" : null) : days >= -3 && !auto ? "late" : null; }

    /** One calendar date in words: "Car insurance: ₹12,000 due in 3 days". kind: fd, sub or a bill. */
    static String dateText(String name, String kind, double amt, long days, boolean cancel) {
        String when = days == 0 ? "today" : days == 1 ? "tomorrow" : days > 0 ? "in " + days + " days" : -days + " day" + (days == -1 ? "" : "s") + " ago";
        String a = amt > 0 ? inr(amt) + " " : "";
        if (kind.equals("fd")) return name + (days < 0 ? " matured " : " matures ") + when;
        if (kind.equals("sub")) return cancel ? "Cancel " + name + ": " + a + "renews " + when : name + ": " + a + "renews " + when;
        return name + ": " + a + (days < 0 ? "was due " : "due ") + when;
    }

    /** Sunday's answer to the weekly guess. */
    static String guessText(double guess, double spent) { return "You guessed " + inr(guess) + ", it was " + inr(spent); }

    /** The payday split in one line: "Bills ₹20,000, House ₹15,000". keys: bills, fun, savings or g:<goal>. */
    static String splitText(List<String> keys, List<Double> amts) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < keys.size(); i++) {
            String k = keys.get(i);
            out.add((k.startsWith("g:") ? k.substring(2) : k.substring(0, 1).toUpperCase(java.util.Locale.ENGLISH) + k.substring(1)) + " " + inr(amts.get(i)));
        }
        return String.join(", ", out);
    }

    /** The wish freezer's question, once a frozen wish's days are up; names and prices of the ones to ask about. */
    static String wishTitle(List<String> names, List<Double> amts) {
        return names.size() == 1 ? "Still want " + names.get(0) + "? " + inr(amts.get(0)) : "Still want these " + names.size() + " things?";
    }

    /** Room for a check-in today: none sent today, fewer than 3 in the last 7 days. days: dates sent (YYYY-MM-DD). */
    static boolean nudgeRoom(List<String> days, String today) {
        java.time.LocalDate t = java.time.LocalDate.parse(today);
        int week = 0;
        for (String d : days) {
            if (d.equals(today)) return false;
            if (!java.time.LocalDate.parse(d).isBefore(t.minusDays(6))) week++;
        }
        return week < 3;
    }

    /** Days since the app was opened, as a re-engagement step: 30 after a month, 14 after two weeks, else 0. */
    static int awayStep(String opened, String today) {
        if (opened == null || opened.isEmpty()) return 0;
        long d = java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(opened), java.time.LocalDate.parse(today));
        return d >= 30 ? 30 : d >= 14 ? 14 : 0;
    }

    /** A goal's soft deadline as a check-in stage: -1 once the date has passed, else 7 / 30 / 90 when that
     *  many days or fewer are left (the smallest that fits), 0 when it's further off. */
    static int dueStage(String on, String today) {
        long d = java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(today), java.time.LocalDate.parse(on));
        return d < 0 ? -1 : d <= 7 ? 7 : d <= 30 ? 30 : d <= 90 ? 90 : 0;
    }

    /** A savings streak is at risk: 2+ months, unbroken through last month and waiting on this one, in the month's
     *  last 5 days, once the first of its savings has fallen due (`day`, as in sipDue). */
    static boolean streakRisk(int n, String through, int day, String today) {
        java.time.LocalDate d = java.time.LocalDate.parse(today);
        int len = d.lengthOfMonth(), dom = d.getDayOfMonth();
        return n >= 2 && prevMonth(today.substring(0, 7)).equals(through) && dom > len - 5 && dom >= Math.min(day, len);
    }

    /** Streak months when only this month's answers may be newer than the page's count (`n`, unbroken `through` a month):
     *  `all` = every saving answered this month, `in` = money went in. Mirrors lib.js savingsStreak from there on. */
    static int streakNow(int n, String through, boolean all, boolean in, String month) {
        if (month.equals(through)) return all ? n : Math.max(0, n - 1); // an undo takes this month back out
        if (prevMonth(month).equals(through)) return all && in ? n + 1 : n;
        return all && in ? 1 : 0;
    }

    /** A typed amount ("450", "₹1,200.50", "rs 90") in rupees, or NaN. */
    static double amount(String s) {
        String t = s == null ? "" : s.trim().toLowerCase(Locale.US).replaceAll("^(₹|rs\\.?|inr)|[,\\s]", "").replaceAll("^\\s+", "");
        return t.matches("[0-9]{1,9}(\\.[0-9]{0,2})?") ? Double.parseDouble(t) : Double.NaN;
    }

    /** A price in days of saving ("5 days"), as in lib.js's Before you spend. */
    static String daysText(double price, double perDay) {
        double n = price / perDay;
        if (n < 0.95) return "Less than a day";
        long d = Math.round(n);
        return inr(d).substring(1) + (d == 1 ? " day" : " days");
    }

    // ---- goal pace, reminders and spending (lib.js goalPace / spendWeek mirror these) ----

    /** What a goal needs each day until its date (what's left over the days left); NaN when reached or not ahead. */
    static double perDay(double have, double need, String on, String today) {
        long d = java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(today), java.time.LocalDate.parse(on));
        return d > 0 && need > have ? Math.ceil((need - have) / d) : Double.NaN;
    }

    /** A reminder set for `at` (HH:MM) goes at minute-of-day `min`: from then, up to 3 hours late (Android runs jobs late). */
    static boolean timeDue(String at, int min) {
        int a = Integer.parseInt(at.substring(0, 2)) * 60 + Integer.parseInt(at.substring(3, 5));
        return min >= a && min < a + 180;
    }

    /** Payday, or up to 2 days after it if the phone was off (day 31 in a 30-day month = the 30th). */
    static boolean paydayDue(int day, String today) {
        java.time.LocalDate d = java.time.LocalDate.parse(today);
        int from = Math.min(day, d.lengthOfMonth());
        return d.getDayOfMonth() >= from && d.getDayOfMonth() <= from + 2;
    }

    /** ₹10 lakh / ₹1.05 crore, two decimals at most; plain rupees under a lakh. */
    static String lakh(double v) {
        if (v < 99999.5) return inr(v);
        double n = v >= 1e7 - 500 ? v / 1e7 : v / 1e5;
        return "₹" + new java.math.BigDecimal(n).setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString() + (v >= 1e7 - 500 ? " crore" : " lakh");
    }

    /** This week's logged spending (Monday to `today`) against the usual: { total, days logged, total - usual }, the
     *  last NaN until 3 days this week and 7 in the 8 weeks before are logged. */
    static double[] spendWeek(List<String> days, List<Double> amts, String today) {
        java.time.LocalDate t = java.time.LocalDate.parse(today), mon = t.minusDays(t.getDayOfWeek().getValue() - 1);
        double now = 0, before = 0; int n = 0, b = 0;
        for (int i = 0; i < days.size(); i++) {
            java.time.LocalDate d = java.time.LocalDate.parse(days.get(i));
            if (d.isAfter(t)) continue;
            if (!d.isBefore(mon)) { now += amts.get(i); n++; }
            else if (!d.isBefore(mon.minusDays(56))) { before += amts.get(i); b++; }
        }
        return new double[] { now, n, n >= 3 && b >= 7 ? now - before / b * n : Double.NaN };
    }

    /** 5-20 April: the new financial year, when pay usually rises. */
    static boolean sipWindow(String today) {
        java.time.LocalDate d = java.time.LocalDate.parse(today);
        return d.getMonthValue() == 4 && d.getDayOfMonth() >= 5 && d.getDayOfMonth() <= 20;
    }

    /** 10-25 March: time to book gains or losses before the financial year closes on 31 March. */
    static boolean taxWindow(String today) {
        java.time.LocalDate d = java.time.LocalDate.parse(today);
        return d.getMonthValue() == 3 && d.getDayOfMonth() >= 10 && d.getDayOfMonth() <= 25;
    }

    /** The month before YYYY-MM. */
    static String prevMonth(String month) { return java.time.YearMonth.parse(month).minusMonths(1).toString(); }

    /** Holdings value a week ago and now from the job's snapshots ({time ms, value} oldest first): the last
     *  snapshot at least 7 days before `now` and the newest one. null when the history is shorter than a week. */
    static double[] weekChange(long[] t, double[] v, long now) {
        int from = -1;
        for (int i = 0; i < t.length; i++) if (t[i] <= now - 7 * 86400_000L) from = i;
        return from < 0 || from == t.length - 1 ? null : new double[] { v[from], v[t.length - 1] };
    }

    /** "Hide amounts": rupee figures in a message become ₹ •••• (percentages and the rest stay). */
    static final String MASK = "₹ ••••";
    static String mask(String s, boolean hide) { return hide && s != null ? s.replaceAll("[−+-]?₹\\s?[0-9][0-9,]*(\\.[0-9]+)?( (lakh|crore))?", MASK) : s; }

    static String money(double v, int decimals) {
        double a = Math.abs(v);
        String s = String.format(Locale.US, "%." + decimals + "f", a);
        String whole = decimals > 0 ? s.substring(0, s.indexOf('.')) : s, frac = decimals > 0 ? s.substring(s.indexOf('.')) : "";
        if (whole.length() > 3) {
            String head = whole.substring(0, whole.length() - 3), tail = whole.substring(whole.length() - 3);
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < head.length(); i++) {
                if (i > 0 && (head.length() - i) % 2 == 0) b.append(',');
                b.append(head.charAt(i));
            }
            whole = b + "," + tail;
        }
        boolean neg = v < 0 && !s.matches("[0.]+");
        return (neg ? "−" : "") + "₹" + whole + frac;
    }
}
