package com.stoklore.app;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/** A replay of dummy live prices through the alert engine (Portfolio.check), the way the background job feeds
 *  it: 10 trading days of 15-minute checks (09:20 ... 15:20) for four holdings, with opening gaps, a sharp
 *  fall and rebound, a stock that hovers on its line, and checks where a feed misses a price.
 *
 *  Every alert's notifications are compared with an independent model of what should fire (expected()), written
 *  from the rules rather than from the engine's code. Prints a timeline; any mismatch fails the run.
 *  Run with mobile/test/check-java.sh (or `... AlertSim -v` for every notification). */
public class AlertSim {
    static final String[] SYMS = {"TCS", "INFY", "HDFCBANK", "NIFTYBEES"};
    static final double[] QTY = {10, 40, 30, 200}, START = {3400, 1500, 1700, 270};
    static final int DAYS = 10, TICKS = 25; // 09:20 + 15 min x 24 = 15:20

    /** price[stock][day][tick]; NaN = the feed missed it. prev[stock][day] = previous close. */
    static double[][][] price = new double[SYMS.length][DAYS][TICKS];
    static double[][] prev = new double[SYMS.length][DAYS];

    static void ingest(long seed) {
        Random r = new Random(seed);
        for (int s = 0; s < SYMS.length; s++) {
            double px = START[s];
            for (int d = 0; d < DAYS; d++) {
                prev[s][d] = px;
                px *= 1 + r.nextGaussian() * 0.012; // overnight gap
                for (int t = 0; t < TICKS; t++) {
                    px *= 1 + r.nextGaussian() * 0.003;
                    if (d == 4 && t >= 6 && t <= 12) px *= 0.985; // day 5: a sharp fall ...
                    if (d == 5 && t >= 3 && t <= 9) px *= 1.012;  // ... and a rebound next day
                    if (s == 1 && d == 7) px = 1500 + Math.sin(t) * 4;  // INFY hovers on its 1,500 line all day 8
                    price[s][d][t] = px;
                    if (r.nextInt(40) == 0) price[s][d][t] = Double.NaN; // a missed price
                }
                px = Double.isNaN(price[s][d][TICKS - 1]) ? px : price[s][d][TICKS - 1];
            }
        }
    }

    static List<Portfolio.Pos> positions(int d, int t) {
        List<Portfolio.Pos> ps = new ArrayList<>();
        for (int s = 0; s < SYMS.length; s++) {
            Portfolio.Pos p = new Portfolio.Pos(SYMS[s], QTY[s], START[s] * 0.9);
            p.price = price[s][d][t];
            p.prev = prev[s][d];
            ps.add(p);
        }
        return ps;
    }

    static double startValue() { double v = 0; for (int s = 0; s < SYMS.length; s++) v += QTY[s] * START[s]; return v; }

    /** The alerts under test: every metric x mode, with lines near where the dummy data goes. */
    static List<Portfolio.Alert> alerts() {
        double v0 = startValue();
        List<Portfolio.Alert> a = new ArrayList<>();
        String[] modes = Portfolio.MODES;
        for (String m : modes) {
            boolean zone = "enter".equals(m) || "exit".equals(m);
            a.add(new Portfolio.Alert("value-" + m, "value", null, zone ? v0 * 0.97 : v0 * 0.98, zone ? v0 * 1.01 : Double.NaN, m, true, Double.NaN));
            a.add(new Portfolio.Alert("pday-" + m, "pday", null, zone ? -1 : -1.5, zone ? 1 : Double.NaN, m, true, Double.NaN));
            a.add(new Portfolio.Alert("price-" + m, "price", "INFY", zone ? 1470 : 1500, zone ? 1520 : Double.NaN, m, true, Double.NaN));
            a.add(new Portfolio.Alert("sday-" + m, "sday", "TCS", zone ? -1 : -2, zone ? 1 : Double.NaN, m, true, Double.NaN));
        }
        a.add(new Portfolio.Alert("price-up-once", "price", "INFY", 1500, Double.NaN, "up", false, Double.NaN));
        a.add(new Portfolio.Alert("old-pbelow", "pbelow", "HDFCBANK", 1650, true, Double.NaN));
        return a;
    }

    // ---- the independent model -----------------------------------------------------------------------
    /** Indexes (into the series of readable values) that should fire. NaN checks are skipped like the job's. */
    static List<Integer> expected(Portfolio.Alert a, double[] v) {
        double L = a.value;
        double band = a.pct() ? 0.1 : Math.abs(L) * Portfolio.MARGIN;
        List<Integer> out = new ArrayList<>();
        if (a.zone()) {
            double lo = Math.min(a.value, a.value2), hi = Math.max(a.value, a.value2);
            double blo = a.pct() ? 0.1 : lo * Portfolio.MARGIN, bhi = a.pct() ? 0.1 : hi * Portfolio.MARGIN;
            // inside = within the zone, or within its margins while it was already inside
            String z = null;
            for (int i = 0; i < v.length; i++) {
                String raw = v[i] < lo ? "low" : v[i] > hi ? "high" : "in";
                boolean stay = "in".equals(z) && v[i] >= lo - blo && v[i] <= hi + bhi;
                String next = stay ? "in" : raw;
                if (z != null && !z.equals(next)) {
                    if ("enter".equals(a.mode) && "in".equals(next)) out.add(i);
                    if ("exit".equals(a.mode) && "in".equals(z)) out.add(i);
                }
                z = next;
            }
        } else {
            boolean level = "above".equals(a.mode) || "below".equals(a.mode);
            boolean wantUp = "above".equals(a.mode) || "up".equals(a.mode) || "cross".equals(a.mode);
            boolean wantDown = "below".equals(a.mode) || "down".equals(a.mode) || "cross".equals(a.mode);
            if (wantUp) out.addAll(side(v, L, band, level, true));
            if (wantDown) out.addAll(side(v, L, band, level, false));
            out.sort(null);
        }
        if (!a.repeat && out.size() > 1) out = out.subList(0, 1);
        return out;
    }

    /** One direction: a "touch" is the first reading at/past the line after one that wasn't; it counts when,
     *  since the last counted touch, the number was clearly on the other side (past the margin) - or, before
     *  any touch, simply on the other side at the first reading (crossing modes) / at all (level modes). */
    static List<Integer> side(double[] v, double L, double band, boolean level, boolean up) {
        List<Integer> fires = new ArrayList<>();
        int last = -1;
        for (int i = 0; i < v.length; i++) {
            boolean past = up ? v[i] >= L : v[i] <= L;
            boolean wasPast = i > 0 && (up ? v[i - 1] >= L : v[i - 1] <= L);
            if (!past || wasPast) continue;
            boolean ok = false;
            if (last < 0 && (level || (i > 0 && (up ? v[0] < L : v[0] > L)))) ok = true;
            for (int j = Math.max(last + 1, 0); j < i && !ok; j++) if (up ? v[j] < L - band : v[j] > L + band) ok = true;
            if (last < 0 && level && i == 0) ok = true;
            if (ok) { fires.add(i); last = i; }
        }
        return fires;
    }

    // ---- the replay --------------------------------------------------------------------------------
    public static void main(String[] args) {
        boolean verbose = args.length > 0 && "-v".equals(args[0]);
        int checks = 0, notifications = 0, mismatches = 0;
        for (long seed : new long[]{7, 42, 2026, 31337, 99991}) {
            ingest(seed);
            for (Portfolio.Alert a : alerts()) {
                Portfolio.State st = new Portfolio.State();
                List<Double> seen = new ArrayList<>();
                List<Integer> got = new ArrayList<>();
                List<String> lines = new ArrayList<>();
                for (int d = 0; d < DAYS; d++) {
                    for (int t = 0; t < TICKS; t++) {
                        List<Portfolio.Pos> ps = positions(d, t);
                        Portfolio.Totals tot = Portfolio.totals(ps);
                        double v = a.metric == null ? Double.NaN : Portfolio.measure(a, ps, new ArrayList<>(), tot);
                        String msg = Portfolio.check(a, st, ps, "d" + d, d * 1000L + t);
                        checks++;
                        if (!Double.isNaN(v)) seen.add(v);
                        else if (msg != null) { mismatches++; System.out.println("FIRED WITHOUT A READING " + a.id + " " + msg); }
                        if (msg != null) {
                            notifications++;
                            got.add(seen.size() - 1);
                            lines.add(String.format(Locale.US, "  day %d %s  %s", d + 1, clock(t), msg));
                        }
                    }
                }
                if (a.metric == null) continue; // old non-level kinds (trail etc.) are covered by PortfolioCheck
                double[] series = seen.stream().mapToDouble(Double::doubleValue).toArray();
                List<Integer> want = expected(a, series);
                boolean same = want.equals(got);
                if (!same) {
                    mismatches++;
                    System.out.println("MISMATCH seed " + seed + " " + a.id + ": engine " + got + " model " + want);
                }
                if (seed == 7 && (verbose || !same || !lines.isEmpty())) {
                    System.out.println(a.id + " (" + describe(a) + "): " + lines.size() + " notification(s)");
                    for (int i = 0; i < lines.size() && (verbose || i < 3); i++) System.out.println(lines.get(i));
                    if (!verbose && lines.size() > 3) System.out.println("  ... " + (lines.size() - 3) + " more");
                }
            }
        }
        System.out.println("AlertSim: " + checks + " checks over 5 dummy price runs, " + notifications + " notifications, " + mismatches + " mismatches");
        if (mismatches > 0) System.exit(1);
    }

    static String clock(int t) { int m = 9 * 60 + 20 + t * 15; return String.format(Locale.US, "%02d:%02d", m / 60, m % 60); }

    static String describe(Portfolio.Alert a) {
        String what = a.stock() ? a.sym + ("sday".equals(a.metric) ? " today %" : " price") : "pday".equals(a.metric) ? "holdings today %" : "holdings value";
        String lv = a.zone() ? Portfolio.fmt(a, a.value) + "–" + Portfolio.fmt(a, a.value2) : Portfolio.fmt(a, a.value);
        return what + " " + a.mode + " " + lv + (a.repeat ? "" : ", once");
    }
}
