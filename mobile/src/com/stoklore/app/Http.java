package com.stoklore.app;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.List;

/** The app's only way out to the network, used by the page (MainActivity.get) and the background job. */
final class Http {
    private Http() {}

    // the only hosts anything may fetch from
    static final List<String> HOSTS = Arrays.asList(
        "etmarketsapis.indiatimes.com", "etsearch.indiatimes.com", "priceapi.moneycontrol.com",
        "economictimes.indiatimes.com", // the Feed's headline RSS
        "www.screener.in", // the stock screen's fundamentals and filings; holdings' filing alerts
        "www.amfiindia.com", "staticassets.zerodha.com", // Portfolio X-ray: fund fees, what a fund holds
        "portal.amfiindia.com", "api.mfapi.in", // mutual fund NAVs (ISIN -> scheme, today's and yesterday's NAV)
        "api.github.com", // the app's own releases: is there a newer version?
        "api.dhan.co"); // broker sync: the user's own Dhan holdings, with their own access token (MainActivity.brokerHoldings)

    static final class Res {
        final int status; // HTTP status, or 0 when the request failed (body is then the error)
        final String body;
        Res(int status, String body) { this.status = status; this.body = body; }
    }

    // ---- network log (Settings > Privacy > Network activity): host, time, result and who asked - never a
    // path or query (those carry symbols); the newest MAX_LOG requests, in the app's private files ----
    static volatile java.io.File logDir; // set by MainActivity / PortfolioJob
    static final ThreadLocal<String> SRC = ThreadLocal.withInitial(() -> "background"); // "app" on the page's threads
    static final int MAX_LOG = 400;

    /** One logged request: millis, host, HTTP status (0 = failed, -1 = refused: host not allowed, -2 = a page
     *  load the web view made itself), source. Tab-separated, one per line. */
    static String logLine(long t, String host, int status, String src) {
        return t + "\t" + host.replaceAll("[\\t\\n]", "") + "\t" + status + "\t" + src;
    }

    /** The newest `max` lines. */
    static List<String> trim(List<String> lines, int max) {
        return lines.size() <= max ? lines : new java.util.ArrayList<>(lines.subList(lines.size() - max, lines.size()));
    }

    /** The log as JSON: [{t, host, status, src}], oldest first. Hosts are host names, so no escaping is needed
     *  beyond dropping quotes and backslashes. */
    static String logJson(List<String> lines) {
        StringBuilder b = new StringBuilder("[");
        for (String l : lines) {
            String[] f = l.split("\t");
            if (f.length != 4 || !f[0].matches("\\d{1,15}") || !f[2].matches("-?\\d{1,4}")) continue;
            if (b.length() > 1) b.append(',');
            b.append("{\"t\":").append(f[0]).append(",\"host\":\"").append(f[1].replaceAll("[\"\\\\]", ""))
                .append("\",\"status\":").append(f[2]).append(",\"src\":\"").append(f[3].replaceAll("[\"\\\\]", "")).append("\"}");
        }
        return b.append("]").toString();
    }

    static synchronized void note(String host, int status, String src) {
        java.io.File dir = logDir;
        if (dir == null || host == null) return;
        try {
            java.io.File f = new java.io.File(dir, "netlog.tsv");
            List<String> lines = f.exists() ? new java.util.ArrayList<>(java.nio.file.Files.readAllLines(f.toPath(), java.nio.charset.StandardCharsets.UTF_8)) : new java.util.ArrayList<>();
            lines.add(logLine(System.currentTimeMillis(), host, status, src));
            java.nio.file.Files.write(f.toPath(), trim(lines, MAX_LOG), java.nio.charset.StandardCharsets.UTF_8);
        } catch (Exception ignored) { /* the request matters more than its log line */ }
    }

    static String readLog() {
        java.io.File dir = logDir;
        try {
            java.io.File f = dir == null ? null : new java.io.File(dir, "netlog.tsv");
            return logJson(f != null && f.exists() ? java.nio.file.Files.readAllLines(f.toPath(), java.nio.charset.StandardCharsets.UTF_8) : new java.util.ArrayList<>());
        } catch (Exception e) { return "[]"; }
    }

    /** The Play build never contacts GitHub (it has no update check). */
    static volatile boolean noGithub = false;

    static Res get(String url) { return get(url, null); }

    /** `headers`: extra request headers as name, value pairs (the broker's access token). */
    static Res get(String url, String[] headers) {
        try {
            URL u = new URL(url);
            if (!"https".equals(u.getProtocol()) || !HOSTS.contains(u.getHost()) || (noGithub && u.getHost().endsWith("github.com"))) { note(u.getHost(), -1, SRC.get()); throw new Exception("host not allowed: " + u.getHost()); }
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setRequestProperty("Accept", "application/json, text/javascript, */*; q=0.01");
            // each feed is the one its own site's pages call, so send that site as the referrer
            String host = u.getHost();
            String site = host.endsWith("moneycontrol.com") ? "https://www.moneycontrol.com"
                : host.endsWith("screener.in") ? "https://www.screener.in"
                : host.endsWith("indiatimes.com") ? "https://economictimes.indiatimes.com" : null; // AMFI, mfapi: plain public files
            if (site != null) {
                c.setRequestProperty("Origin", site);
                c.setRequestProperty("Referer", site + "/");
            }
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36");
            for (int i = 0; headers != null && i + 1 < headers.length; i += 2) c.setRequestProperty(headers[i], headers[i + 1]);
            int status = c.getResponseCode();
            String body = "";
            if (status == 200) {
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                    body = out.toString("UTF-8");
                }
            }
            c.disconnect();
            note(host, status, SRC.get());
            return new Res(status, body);
        } catch (Exception e) {
            try { String h = new URL(url).getHost(); if (HOSTS.contains(h)) note(h, 0, SRC.get()); } catch (Exception ignored) { /* bad URL */ }
            return new Res(0, String.valueOf(e.getMessage()));
        }
    }
}
