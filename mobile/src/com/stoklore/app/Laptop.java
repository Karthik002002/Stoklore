package com.stoklore.app;

import java.net.URI;

/** The address of the user's own Stoklore, as typed in Settings. No Android here: test/PortfolioCheck.java runs it. */
final class Laptop {
    private Laptop() {}

    /** "my-mac.tail1234.ts.net/algos" -> "https://my-mac.tail1234.ts.net". Null unless it is a plain https address. */
    static String clean(String typed) {
        String s = typed == null ? "" : typed.trim();
        if (s.isEmpty()) return null;
        if (!s.contains("://")) s = "https://" + s;
        try {
            URI u = new URI(s);
            String host = u.getHost();
            if (!"https".equalsIgnoreCase(u.getScheme()) || host == null || host.indexOf('.') < 1 || u.getUserInfo() != null) return null;
            return "https://" + host.toLowerCase(java.util.Locale.ROOT) + (u.getPort() > 0 && u.getPort() != 443 ? ":" + u.getPort() : "");
        } catch (java.net.URISyntaxException e) {
            return null;
        }
    }

    /** Is this link a page of that Stoklore? Anything else opens in the browser instead. */
    static boolean inside(String address, String url) { return address != null && address.equals(clean(url)) && url.startsWith("https://"); }
}
