package com.stoklore.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.app.KeyguardManager;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.view.View;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.List;
import org.json.JSONObject;

/** One WebView showing assets/index.html. The page asks Java for HTTP (a native request carries each site's
 *  Origin/Referer and sidesteps CORS), to open links in the Dhan / TradingView apps, to keep the holdings
 *  file the background job (PortfolioJob) reads, and for files, notifications and system settings. */
public class MainActivity extends Activity {
    private static final int REQ_FILE = 1, REQ_EXPORT = 2, REQ_NOTIFY = 3, REQ_UNLOCK = 4, REQ_PICK = 5, REQ_FOLDER = 6;
    private static final int MAX_FILE = 25 * 1024 * 1024;
    private String pickId;           // the page's pending Native.pickFile call
    private Uri sharedUri;           // a file opened with / shared to Stoklore, handed over once the page is up
    private boolean pageReady;
    private static final long RELOCK_AFTER_MS = 30_000; // back within 30s of leaving: no prompt
    private static final String NOTIFY_PERM = "android.permission.POST_NOTIFICATIONS"; // API 33+
    private static final List<String> READABLE = Arrays.asList(PortfolioJob.PORTFOLIO, PortfolioJob.STATE);

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] exportBytes;
    // app lock (Settings): the page stays hidden until fingerprint / face / screen lock says yes
    private boolean locked, authenticating;
    private long stoppedAt;
    private Runnable unlockOk, unlockFail;

    /** Any crash is written to files/crash.txt; the next launch shows it (window.onCrash) and runs in safe mode -
     *  no background job - so the same fault can't crash the app in a loop. */
    private static final String CRASH = "crash.txt";
    private boolean safeMode;

    private void recordCrashes() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try {
                java.io.StringWriter w = new java.io.StringWriter();
                e.printStackTrace(new java.io.PrintWriter(w));
                String info = "Stoklore " + version() + " · Android " + Build.VERSION.RELEASE + " (" + Build.VERSION.SDK_INT + ") · " + Build.MANUFACTURER + " " + Build.MODEL
                    + " · thread " + t.getName() + "\n" + w;
                try (java.io.FileOutputStream out = new java.io.FileOutputStream(new java.io.File(getFilesDir(), CRASH))) { out.write(info.getBytes("UTF-8")); }
            } catch (Throwable ignored) { /* nothing more to do */ }
            if (prev != null) prev.uncaughtException(t, e);
        });
    }

    /** The last crash's report (and clears it), or "". */
    @JavascriptInterface
    public String lastCrash() {
        java.io.File f = new java.io.File(getFilesDir(), CRASH);
        if (!f.exists()) return "";
        try (InputStream in = new java.io.FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "crash report unreadable: " + e;
        } finally {
            f.delete();
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        recordCrashes();
        safeMode = new java.io.File(getFilesDir(), CRASH).exists();
        web = new WebView(this);
        web.setBackgroundColor(0xff0a0c0f);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        web.addJavascriptInterface(this, "Native");
        // <input type=file> (holdings CSV, backup JSON) opens Android's file picker
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(i, "Choose a file"), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        Http.logDir = getFilesDir();
        Http.noGithub = Store.PLAY;
        web.setWebViewClient(new WebViewClient() {
            /** Loads the web view makes by itself (Google Fonts): logged like every other request, never changed. */
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, android.webkit.WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u != null && ("https".equals(u.getScheme()) || "http".equals(u.getScheme()))) Http.note(u.getHost(), -2, "app");
                return null;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (sharedUri != null) { Uri u = sharedUri; sharedUri = null; readInto("window.onSharedFile", null, u); }
                if (updateTap) { updateTap = false; web.evaluateJavascript("window.onUpdateTap && window.onUpdateTap()", null); }
            }
        });
        Taps.live = () -> runOnUiThread(applyTaps);
        sharedUri = incomingFile(getIntent());
        updateTap = isUpdateTap(getIntent());
        frame = new android.widget.FrameLayout(this);
        frame.setBackgroundColor(0xff101316);
        frame.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        edgeToEdge();
        backCallback();
        if (lockOn()) { locked = true; web.setVisibility(View.INVISIBLE); hideFromRecents(true); }
        web.loadUrl("file:///android_asset/index.html" + routeOf(getIntent()));
        if (!safeMode) { // keeps the background job in step after an update; never allowed to stop the app opening
            try { PortfolioJob.schedule(this); } catch (Throwable e) { android.util.Log.w("Stoklore", "job not scheduled", e); }
        }
    }

    private final Runnable applyTaps = () -> { if (web != null) web.evaluateJavascript("window.onTaps && window.onTaps()", null); };
    
    @Override
    protected void onDestroy() { Taps.live = null; super.onDestroy(); }

    /** What was entered on widgets, the tile or the evening notification and isn't in portfolio.json yet (Taps). */
    @JavascriptInterface
    public String taps() { return Taps.pending(this).toString(); }

    /** portfolio.json now has every tap up to this id. */
    @JavascriptInterface
    public void tapsDone(String id) { try { Taps.done(this, Long.parseLong(id)); } catch (NumberFormatException ignored) { /* not an id */ } }

    /** Android 13+: asks to add the pull-down tile. false = it has to be added by hand. */
    @JavascriptInterface
    public boolean addTile() {
        if (Build.VERSION.SDK_INT < 33) return false;
        runOnUiThread(() -> getSystemService(android.app.StatusBarManager.class).requestAddTileService(new android.content.ComponentName(this, SpendTile.class), "Stoklore",
            android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_stat), getMainExecutor(), r -> {}));
        return true;
    }

    // ---- app lock ----
    private SharedPreferences prefs() { return getSharedPreferences("app", MODE_PRIVATE); }
    private boolean lockOn() { return prefs().getBoolean("lock", false) && keyguard().isDeviceSecure(); }
    private KeyguardManager keyguard() { return getSystemService(KeyguardManager.class); }

    private void hideFromRecents(boolean hide) {
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!hide); // no holdings in the app switcher's preview
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (authenticating || !lockOn()) return;
        if (locked || (stoppedAt > 0 && SystemClock.elapsedRealtime() - stoppedAt > RELOCK_AFTER_MS)) {
            locked = true;
            web.setVisibility(View.INVISIBLE);
            authenticate(() -> { locked = false; stoppedAt = 0; web.setVisibility(View.VISIBLE); }, () -> moveTaskToBack(true));
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!authenticating) stoppedAt = SystemClock.elapsedRealtime();
    }

    /** Fingerprint / face with the screen lock as the fallback (Android 10+), the screen lock alone before. */
    private void authenticate(Runnable ok, Runnable fail) {
        if (!keyguard().isDeviceSecure()) { ok.run(); return; } // no screen lock set: nothing to check against
        authenticating = true;
        Runnable done = () -> authenticating = false;
        if (Build.VERSION.SDK_INT >= 29) {
            BiometricPrompt.Builder b = new BiometricPrompt.Builder(this).setTitle("Unlock Stoklore").setSubtitle("Your holdings are on this phone");
            if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            else b.setDeviceCredentialAllowed(true);
            b.build().authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { done.run(); ok.run(); }
                @Override public void onAuthenticationError(int code, CharSequence msg) { done.run(); fail.run(); }
            });
        } else {
            unlockOk = () -> { done.run(); ok.run(); };
            unlockFail = () -> { done.run(); fail.run(); };
            startActivityForResult(keyguard().createConfirmDeviceCredentialIntent("Unlock Stoklore", "Your holdings are on this phone"), REQ_UNLOCK);
        }
    }

    /** "on", "off", or "unavailable" when the phone has no screen lock to unlock with. */
    @JavascriptInterface
    public String lockState() {
        return !keyguard().isDeviceSecure() ? "unavailable" : prefs().getBoolean("lock", false) ? "on" : "off";
    }

    /** Turns the app lock on or off - either way only after unlocking; answers window.onLockState(). */
    @JavascriptInterface
    public void setLock(final boolean on) {
        runOnUiThread(() -> authenticate(() -> {
            prefs().edit().putBoolean("lock", on).apply();
            hideFromRecents(on);
            web.evaluateJavascript("window.onLockState && window.onLockState()", null);
        }, () -> web.evaluateJavascript("window.onLockState && window.onLockState()", null)));
    }

    /** A notification tap opens the app on Holdings. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (isUpdateTap(intent) && pageReady) web.evaluateJavascript("window.onUpdateTap && window.onUpdateTap()", null);
        Uri shared = incomingFile(intent);
        if (shared != null) { if (pageReady) readInto("window.onSharedFile", null, shared); else sharedUri = shared; }
        String r = routeOf(intent);
        if (!r.isEmpty()) web.evaluateJavascript("location.hash=" + JSONObject.quote(r), null);
    }

    /** A file opened with Stoklore (VIEW) or shared to it (SEND): CSV, PDF statements, backups. */
    private static Uri incomingFile(Intent i) {
        if (i == null) return null;
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null && "content".equals(i.getData().getScheme())) return i.getData();
        if (Intent.ACTION_SEND.equals(i.getAction())) { Object u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u instanceof Uri) return (Uri) u; }
        return null;
    }

    /** Reads a picked / shared file natively (the WebView's own file input isn't reliable on every phone) and
     *  hands it to the page as base64: fn(id, name, base64, error) or, for a shared file, fn(name, base64, error). */
    private void readInto(final String fn, final String id, final Uri uri) {
        new Thread(() -> {
            String name = "file", b64 = null, err = null;
            try {
                try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
                } catch (Exception ignored) { /* keep "file" */ }
                try (InputStream in = getContentResolver().openInputStream(uri)) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[65536];
                    for (int n; (n = in.read(buf)) > 0; ) {
                        out.write(buf, 0, n);
                        if (out.size() > MAX_FILE) throw new Exception("That file is larger than 25 MB");
                    }
                    b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                }
            } catch (Exception e) {
                err = "Couldn't read the file: " + e.getMessage();
            }
            final String js = fn + " && " + fn + "(" + (id != null ? JSONObject.quote(id) + "," : "") + JSONObject.quote(name) + ","
                + (b64 == null ? "null" : JSONObject.quote(b64)) + "," + (err == null ? "null" : JSONObject.quote(err)) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }

    /** The page's file picker: Android's own picker, the file read natively; answers window.onPicked. */
    @JavascriptInterface
    public void pickFile(final String id) {
        runOnUiThread(() -> {
            pickId = id;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try {
                startActivityForResult(Intent.createChooser(i, "Choose a file"), REQ_PICK);
            } catch (ActivityNotFoundException e) {
                web.evaluateJavascript("window.onPicked && window.onPicked(" + JSONObject.quote(id) + ",null,null,\"No file picker on this phone\")", null);
            }
        });
    }

    private boolean updateTap; // opened from the update notification: show the update card once the page is up

    /** The update card's Download: the release APK fetched by Android's download manager (Chrome's custom tabs can
     *  sit at "Download pending"). When it's done, tapping its notification opens Android's installer; the app itself
     *  never installs anything. Only this repo's release downloads. Returns "" or an error. */
    @JavascriptInterface
    public String downloadUpdate(String url, String name) {
        if (Store.PLAY) return "updates come from Google Play"; // a Play build never installs anything itself
        if (url == null || !url.startsWith("https://github.com/Karthik002002/Stoklore/releases/download/") || !url.endsWith(".apk")) return "not this app's release download";
        String file = name != null && name.matches("[A-Za-z0-9._-]+\\.apk") ? name : "stoklore-update.apk";
        try {
            android.app.DownloadManager.Request r = new android.app.DownloadManager.Request(Uri.parse(url))
                .setTitle("Stoklore update")
                .setDescription(file)
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            // the public Downloads folder needs no permission from Android 10; before that, the app's own folder
            if (Build.VERSION.SDK_INT >= 29) r.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, file);
            else r.setDestinationInExternalFilesDir(this, android.os.Environment.DIRECTORY_DOWNLOADS, file);
            getSystemService(android.app.DownloadManager.class).enqueue(r);
            return "";
        } catch (Exception e) {
            return String.valueOf(e.getMessage());
        }
    }

    private static boolean isUpdateTap(Intent i) { return i != null && "update".equals(i.getStringExtra("route")); }

    private static String routeOf(Intent i) {
        String r = i == null ? null : i.getStringExtra("route");
        if ("holdings".equals(r) || "markets".equals(r) || "sectors".equals(r)) return "#/" + r;
        if ("networth".equals(r)) return "#/reports/networth/due"; // the savings reminder: opens the confirm prompt
        if ("nw".equals(r)) return "#/holdings/nw"; // check-ins: Wealth → Net worth / Goals, Reports → Tax
        if ("goals".equals(r)) return "#/holdings/goals";
        if ("life/calendar".equals(r) || "games/year".equals(r) || "games/guess".equals(r) || "games/split".equals(r)) return "#/" + r;
        if ("tax".equals(r)) return "#/reports/tax";
        if (r != null && r.matches("fund/[0-9]{1,8}")) return "#/" + r;
        if (r != null && r.matches("index/in;[A-Za-z]{2,6}")) return "#/" + r.replace(";", "%3B"); // a widget row
        return r != null && r.matches("stock/[A-Z0-9&.\\-]{1,20}") ? "#/" + r.replace("&", "%26") : "";
    }

    /** GETs `url` on a background thread, then calls window.onNative(id, status, body). */
    @JavascriptInterface
    public void get(final String id, final String url) {
        new Thread(() -> {
            Http.SRC.set("app");
            Http.Res r = Http.get(url);
            final String js = "window.onNative(" + JSONObject.quote(id) + "," + r.status + "," + JSONObject.quote(r.body) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }

    /** The Algos tab: one call to the user's own Stoklore (LaptopActivity.address), answered on window.onNative.
     *  Only /api/algos and /api/trade/ paths (Trade mode, trade.js), only that address, with the sign-in cookie LaptopActivity's page got. Status 401 =
     *  not signed in there yet; -1 = no address set. */
    @JavascriptInterface
    public void laptopApi(final String id, final String method, final String path, final String body) {
        final String base = LaptopActivity.address(this);
        new Thread(() -> {
            int status = 0;
            String out = "";
            if (base == null) status = -1;
            else if (!(path.startsWith("/api/algos") || path.startsWith("/api/trade/")) || path.contains("..") || !("GET".equals(method) || "POST".equals(method))) out = "not allowed";
            else try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(base + path).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(20000);
                c.setRequestMethod(method);
                c.setRequestProperty("Accept", "application/json");
                String cookie = android.webkit.CookieManager.getInstance().getCookie(base);
                if (cookie != null) c.setRequestProperty("Cookie", cookie);
                if ("POST".equals(method)) {
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "application/json");
                    try (java.io.OutputStream o = c.getOutputStream()) { o.write((body == null || body.isEmpty() ? "{}" : body).getBytes("UTF-8")); }
                }
                status = c.getResponseCode();
                try (InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream()) {
                    ByteArrayOutputStream b = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    for (int n; in != null && (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
                    out = b.toString("UTF-8");
                }
                c.disconnect();
                Http.note(android.net.Uri.parse(base).getHost(), status, "app");
            } catch (Exception e) {
                out = String.valueOf(e.getMessage());
            }
            final String js = "window.onNative(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(out) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }

    // ---- broker sync: the user's own Dhan access token, kept in app-private storage. It never goes back to the
    // page, into a backup or anywhere but api.dhan.co. ----
    private static final String BROKER_PREFS = "broker";

    /** Saves (or with an empty token, forgets) the Dhan access token and client id. */
    @JavascriptInterface
    public void setBroker(String token, String clientId) {
        android.content.SharedPreferences.Editor e = getSharedPreferences(BROKER_PREFS, MODE_PRIVATE).edit();
        if (token == null || token.trim().isEmpty()) e.clear().apply();
        else e.putString("dhan", token.trim()).putString("client", clientId == null ? "" : clientId.trim()).putLong("at", System.currentTimeMillis()).apply();
    }

    /** "dhan" when a token is saved, else "". */
    @JavascriptInterface
    public String brokerState() { return getSharedPreferences(BROKER_PREFS, MODE_PRIVATE).getString("dhan", null) != null ? "dhan" : ""; }

    /** GETs the user's Dhan holdings with the saved token; answers window.onNative(id, status, body) like get(). */
    @JavascriptInterface
    public void brokerHoldings(final String id) {
        android.content.SharedPreferences p = getSharedPreferences(BROKER_PREFS, MODE_PRIVATE);
        final String token = p.getString("dhan", null), client = p.getString("client", "");
        new Thread(() -> {
            Http.SRC.set("app");
            Http.Res r = token == null ? new Http.Res(0, "no token") : Http.get("https://api.dhan.co/v2/holdings",
                client.isEmpty() ? new String[]{"access-token", token, "Content-Type", "application/json"}
                    : new String[]{"access-token", token, "client-id", client, "Content-Type", "application/json"});
            final String js = "window.onNative(" + JSONObject.quote(id) + "," + r.status + "," + JSONObject.quote(r.body) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }

    /** The host of the user's own Stoklore, or "" before one is set (Settings > Algos on your laptop). */
    @JavascriptInterface
    public String laptop() { String a = LaptopActivity.address(this); return a == null ? "" : Uri.parse(a).getHost(); }

    /** Opens its Algos page on a screen of its own; `change` asks for the address first. */
    @JavascriptInterface
    public void openLaptop(final boolean change) {
        runOnUiThread(() -> startActivity(new Intent(this, LaptopActivity.class).putExtra("change", change)));
    }

    /** Opens `url` in the app `pkg` when it's installed and handles the link, else (or with no pkg) in the browser. */
    @JavascriptInterface
    public void open(final String pkg, final String url) {
        runOnUiThread(() -> {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                if (pkg == null || pkg.isEmpty()) throw new ActivityNotFoundException("browser only");
                startActivity(new Intent(i).setPackage(pkg));
            } catch (ActivityNotFoundException notInstalled) {
                try {
                    startActivity(i);
                } catch (ActivityNotFoundException ignored) {
                    // no browser at all: nothing to open it with
                }
            }
        });
    }

    /** Dhan has no per-stock app link (its own site's "open app" goes to dhan://Login), so: copy
     *  the symbol for Dhan's search and open the app; without the app, the stock's web page. */
    @JavascriptInterface
    public void openDhan(final String symbol, final String webUrl) {
        runOnUiThread(() -> {
            if (symbol != null && !symbol.isEmpty()) {
                ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("symbol", symbol));
            }
            Intent app = getPackageManager().getLaunchIntentForPackage("com.dhan.live");
            if (app == null) app = new Intent(Intent.ACTION_VIEW, Uri.parse("dhan://Login"));
            try {
                startActivity(app.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                if (symbol != null && !symbol.isEmpty())
                    Toast.makeText(this, symbol + " copied - paste it in Dhan's search", Toast.LENGTH_LONG).show();
            } catch (ActivityNotFoundException noApp) {
                open("", webUrl);
            }
        });
    }

    // ---- edge to edge (required from Android 15 / target API 35; done the same way on every version) ----
    private android.widget.FrameLayout frame;

    /** The app draws behind the status and navigation bars; the frame holding the WebView is padded by them,
     *  by a display cutout and by the on-screen keyboard (which no longer resizes the window by itself), and
     *  its colour (setBars) is what shows behind the bars. */
    @SuppressWarnings("deprecation")
    private void edgeToEdge() {
        android.view.Window w = getWindow();
        w.setStatusBarColor(android.graphics.Color.TRANSPARENT);
        w.setNavigationBarColor(android.graphics.Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) { w.setNavigationBarContrastEnforced(false); w.setStatusBarContrastEnforced(false); }
        if (Build.VERSION.SDK_INT >= 28) w.getAttributes().layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        else w.getDecorView().setSystemUiVisibility(w.getDecorView().getSystemUiVisibility()
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                android.graphics.Insets k = insets.getInsets(android.view.WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; b = Math.max(i.bottom, k.bottom);
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop(); r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return insets;
        });
        frame.requestApplyInsets();
    }

    /** The colour behind the status / navigation bars follows the page's theme (#rrggbb); dark icons on a light
     *  bar. (Since Android 15 the bars are always transparent, so the colour is the frame's.) */
    @JavascriptInterface
    @SuppressWarnings("deprecation")
    public void setBars(final String bar, final boolean light) {
        runOnUiThread(() -> {
            try {
                int c = android.graphics.Color.parseColor(bar);
                frame.setBackgroundColor(c);
                web.setBackgroundColor(c);
                if (Build.VERSION.SDK_INT >= 30) {
                    android.view.WindowInsetsController wc = getWindow().getInsetsController();
                    int both = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    if (wc != null) wc.setSystemBarsAppearance(light ? both : 0, both);
                } else {
                    int f = getWindow().getDecorView().getSystemUiVisibility();
                    int both = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
                    getWindow().getDecorView().setSystemUiVisibility(light ? f | both : f & ~both);
                }
            } catch (IllegalArgumentException ignored) {
                // not a colour: keep the bars as they are
            }
        });
    }

    /** Settings' text size: scales every CSS font size, 85-130%. */
    @JavascriptInterface
    public void setTextZoom(final int percent) {
        runOnUiThread(() -> web.getSettings().setTextZoom(Math.max(85, Math.min(130, percent))));
    }

    /** versionName from the manifest, for Settings' About. */
    @JavascriptInterface
    public String version() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return ""; }
    }

    // ---- holdings: the page's portfolio.json, which the background job reads ----

    /** portfolio.json or portfolio_state.json as text ("{}" when there is none). */
    @JavascriptInterface
    public String readFile(String name) {
        return READABLE.contains(name) ? PortfolioJob.read(this, name).toString() : "{}";
    }

    /** Saves portfolio.json (the only file the page may write), then starts / stops the job and refreshes the
     *  widget. Returns "" when saved, else the reason. The job and the widget can't undo a save: their errors
     *  only go to the log (some phones refuse background jobs; the holdings are still saved). */
    @JavascriptInterface
    public String savePortfolio(String json) {
        try {
            new JSONObject(json); // refuse anything that isn't JSON
            PortfolioJob.write(this, PortfolioJob.PORTFOLIO, json);
        } catch (Exception e) {
            android.util.Log.e("Stoklore", "save failed", e);
            return e.getClass().getSimpleName() + ": " + e.getMessage();
        }
        try { PortfolioJob.schedule(this); } catch (Throwable e) { android.util.Log.w("Stoklore", "job not scheduled", e); }
        try { HoldingsWidget.update(this); } catch (Throwable e) { android.util.Log.w("Stoklore", "widget not updated", e); }
        return "";
    }

    /** "Send one now": prices the holdings and posts a summary notification; answers window.onCheckNow(result). */
    @JavascriptInterface
    public void checkNow() {
        new Thread(() -> {
            String r;
            try { r = PortfolioJob.run(this, true); } catch (Exception e) { r = String.valueOf(e.getMessage()); }
            final String js = "window.onCheckNow && window.onCheckNow(" + JSONObject.quote(r) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }

    /** Runs the alert pass now (the same as the 15-minute job) when the page has just loaded prices, so a
     *  crossing you can see on screen notifies at once instead of whenever Android next runs the job. At most
     *  once a minute; answers window.onAlertsChecked(result). */
    @JavascriptInterface
    public void checkAlerts() {
        long now = System.currentTimeMillis();
        if (now - lastAlertPass < 60_000) return;
        lastAlertPass = now;
        new Thread(() -> {
            String r;
            try { r = PortfolioJob.run(this, false); } catch (Exception e) { r = String.valueOf(e.getMessage()); }
            final String js = "window.onAlertsChecked && window.onAlertsChecked(" + JSONObject.quote(r) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }
    private long lastAlertPass;

    /** "Test my alerts": runs every alert over a dummy price swing (no real state touched) and posts what fires
     *  as real notifications; answers window.onTestAlerts(json). */
    @JavascriptInterface
    public void testAlerts() {
        new Thread(() -> {
            String r;
            try { r = PortfolioJob.testAlerts(this); } catch (Exception e) { r = "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}"; }
            final String js = "window.onTestAlerts && window.onTestAlerts(" + JSONObject.quote(r) + ")";
            runOnUiThread(() -> web.evaluateJavascript(js, null));
        }).start();
    }

    /** "ok" when the phone lets Stoklore run in the background without battery limits, else "limited". */
    @JavascriptInterface
    public String batteryState() {
        android.os.PowerManager pm = getSystemService(android.os.PowerManager.class);
        return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()) ? "ok" : "limited";
    }

    /** "on" when notifications can be shown, else "off". */
    @JavascriptInterface
    public String notifyState() {
        boolean perm = Build.VERSION.SDK_INT < 33 || checkSelfPermission(NOTIFY_PERM) == PackageManager.PERMISSION_GRANTED;
        return perm && getSystemService(android.app.NotificationManager.class).areNotificationsEnabled() ? "on" : "off";
    }

    /** Asks for the notification permission (Android 13+), or opens the app's notification settings when it
     *  was refused before. The page hears back through window.onNotifyState(). */
    @JavascriptInterface
    public void requestNotify() {
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(NOTIFY_PERM) != PackageManager.PERMISSION_GRANTED
                && !getSharedPreferences("ask", MODE_PRIVATE).getBoolean("notifyAsked", false)) {
                getSharedPreferences("ask", MODE_PRIVATE).edit().putBoolean("notifyAsked", true).apply();
                requestPermissions(new String[]{NOTIFY_PERM}, REQ_NOTIFY);
                return;
            }
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        });
    }

    /** The phone's battery-optimisation list, where Stoklore can be set to "unrestricted" so the job runs on time. */
    @JavascriptInterface
    public void openBattery() {
        runOnUiThread(() -> {
            try { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
            catch (ActivityNotFoundException e) { startActivity(new Intent(Settings.ACTION_SETTINGS)); }
        });
    }

    // ---- auto-backup to a folder the user picks (Storage Access Framework). The folder is ordinary shared
    // storage, so it outlives an uninstall; a reinstalled app has lost its access and asks for the folder once.
    private static final String BACKUP = "stoklore-backup.json", BACKUP_PREFS = "backup";
    private static final int BACKUP_DAYS = 7; // dated copies kept besides the latest

    /** Opens the folder picker (Documents by default). Answers window.onBackupFolder(name, backupTextOrNull):
     *  the folder becomes the auto-backup folder, and any backup already in it is handed to the page. */
    @JavascriptInterface
    public void pickBackupFolder() {
        runOnUiThread(() -> {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            try {
                i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,
                    android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents"));
            } catch (Exception ignored) { /* the picker opens wherever it likes */ }
            try { startActivityForResult(i, REQ_FOLDER); }
            catch (ActivityNotFoundException e) { web.evaluateJavascript("window.onBackupFolder && window.onBackupFolder('', null)", null); }
        });
    }

    /** The auto-backup folder's name ("Documents/Stoklore"), or "" when none is set or access was lost. */
    @JavascriptInterface
    public String backupFolder() {
        Uri tree = backupTree();
        return tree == null ? "" : folderName(tree);
    }

    /** Stops auto-backup (the files stay where they are). */
    @JavascriptInterface
    public void forgetBackupFolder() {
        Uri tree = backupTree();
        if (tree != null) {
            try { getContentResolver().releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); }
            catch (Exception ignored) { /* already gone */ }
        }
        getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).edit().remove("tree").apply();
    }

    /** Writes the backup into the folder: stoklore-backup.json (replaced) plus today's dated copy, keeping the
     *  newest BACKUP_DAYS dated copies. Returns "" when written, else why not. */
    @JavascriptInterface
    public String writeBackup(String text, String day) {
        Uri tree = backupTree();
        if (tree == null) return "no folder";
        try {
            new JSONObject(text); // only ever a JSON backup
            writeDoc(tree, BACKUP, text);
            if (day != null && day.matches("\\d{4}-\\d{2}-\\d{2}")) {
                writeDoc(tree, "stoklore-backup-" + day + ".json", text);
                List<String[]> dated = new java.util.ArrayList<>();
                for (String[] c : children(tree)) if (c[1].matches("stoklore-backup-\\d{4}-\\d{2}-\\d{2}\\.json")) dated.add(c);
                dated.sort((x, y) -> y[1].compareTo(x[1]));
                for (int k = BACKUP_DAYS; k < dated.size(); k++)
                    android.provider.DocumentsContract.deleteDocument(getContentResolver(), android.provider.DocumentsContract.buildDocumentUriUsingTree(tree, dated.get(k)[0]));
            }
            getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).edit().putLong("at", System.currentTimeMillis()).apply();
            return "";
        } catch (Exception e) {
            android.util.Log.w("Stoklore", "auto-backup failed", e);
            return e.getClass().getSimpleName() + ": " + e.getMessage();
        }
    }

    /** Backup encryption: pass "" turns it off. The key is derived here once (PBKDF2, slow on purpose) and kept
     *  in app-private storage with its salt, so later backups seal quickly; uninstalling removes it. */
    @JavascriptInterface
    public String setBackupPass(String pass) {
        android.content.SharedPreferences.Editor e = getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).edit();
        if (pass == null || pass.isEmpty()) { e.remove("key").remove("salt").apply(); return ""; }
        try {
            byte[] salt = Seal.salt();
            java.util.Base64.Encoder b = java.util.Base64.getEncoder();
            e.putString("key", b.encodeToString(Seal.key(pass, salt))).putString("salt", b.encodeToString(salt)).apply();
            return "";
        } catch (Exception x) { return x.getClass().getSimpleName(); }
    }

    @JavascriptInterface
    public boolean backupSealed() { return getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).getString("key", null) != null; }

    /** The backup as it should leave the app: sealed when a passphrase is set, else as is. */
    @JavascriptInterface
    public String sealBackup(String text) {
        android.content.SharedPreferences p = getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE);
        String k = p.getString("key", null), salt = p.getString("salt", null);
        if (k == null || salt == null) return text;
        try { return Seal.seal(text, java.util.Base64.getDecoder().decode(k), java.util.Base64.getDecoder().decode(salt)); }
        catch (Exception x) { return ""; } // never fall back to writing it in the clear
    }

    /** A sealed backup opened with `pass`: the backup, or "" when the passphrase is wrong. */
    @JavascriptInterface
    public String openBackup(String sealed, String pass) {
        String t = Seal.open(sealed, pass == null ? "" : pass);
        return t == null ? "" : t;
    }

    /** "play" for the Google Play build (updates through Play only), "github" for the APK from GitHub. */
    @JavascriptInterface
    public String store() { return Store.PLAY ? "play" : "github"; }

    /** Every request the app made lately (Settings > Privacy > Network activity): [{t, host, status, src}]. */
    @JavascriptInterface
    public String netLog() { return Http.readLog(); }

    /** Erase everything this app keeps on the phone: holdings, history, the job's state, the network log, the
     *  backup passphrase and folder link, the broker token and app settings. The backup folder's files are not
     *  touched (they live outside the app). The page clears its own storage and reloads. */
    @JavascriptInterface
    public String eraseAll() {
        try {
            synchronized (PortfolioJob.LOCK) {
                for (String n : new String[]{PortfolioJob.PORTFOLIO, PortfolioJob.STATE, "netlog.tsv"}) new java.io.File(getFilesDir(), n).delete();
                Taps.erase(this);
            }
            final String laptop = LaptopActivity.address(this);
            runOnUiThread(() -> LaptopActivity.forget(laptop));
            for (String p : new String[]{"app", "ask", BACKUP_PREFS, BROKER_PREFS}) getSharedPreferences(p, MODE_PRIVATE).edit().clear().commit();
            getSystemService(android.app.job.JobScheduler.class).cancelAll();
            HoldingsWidget.update(this);
            return "";
        } catch (Exception e) { return e.getClass().getSimpleName(); }
    }

    /** When the last auto-backup was written (ms), or 0. */
    @JavascriptInterface
    public long backupAt() { return getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).getLong("at", 0); }

    private Uri backupTree() {
        String s = getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).getString("tree", null);
        if (s == null) return null;
        Uri u = Uri.parse(s);
        for (android.content.UriPermission p : getContentResolver().getPersistedUriPermissions())
            if (p.getUri().equals(u) && p.isWritePermission()) return u;
        return null; // access was revoked (or this is a reinstall)
    }

    private static String folderName(Uri tree) {
        String id = android.provider.DocumentsContract.getTreeDocumentId(tree); // "primary:Documents/Stoklore"
        int c = id.indexOf(':');
        String path = c >= 0 ? id.substring(c + 1) : id;
        return path.isEmpty() ? "phone storage" : path;
    }

    /** [documentId, name] of every file directly in the folder. */
    private List<String[]> children(Uri tree) {
        List<String[]> out = new java.util.ArrayList<>();
        Uri kids = android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(tree, android.provider.DocumentsContract.getTreeDocumentId(tree));
        try (Cursor c = getContentResolver().query(kids, new String[]{android.provider.DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                android.provider.DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            while (c != null && c.moveToNext()) out.add(new String[]{c.getString(0), c.getString(1)});
        }
        return out;
    }

    private void writeDoc(Uri tree, String name, String text) throws Exception {
        Uri doc = null;
        for (String[] c : children(tree)) if (c[1].equals(name)) doc = android.provider.DocumentsContract.buildDocumentUriUsingTree(tree, c[0]);
        if (doc == null) {
            Uri parent = android.provider.DocumentsContract.buildDocumentUriUsingTree(tree, android.provider.DocumentsContract.getTreeDocumentId(tree));
            doc = android.provider.DocumentsContract.createDocument(getContentResolver(), parent, "application/json", name);
            if (doc == null) throw new Exception("could not create " + name);
        }
        try (OutputStream out = getContentResolver().openOutputStream(doc, "wt")) { out.write(text.getBytes("UTF-8")); }
    }

    /** The newest backup in the folder: stoklore-backup.json, else the newest dated copy; null if none. */
    private String readBackup(Uri tree) {
        try {
            String best = null, bestName = null;
            for (String[] c : children(tree)) {
                if (c[1].equals(BACKUP)) { best = c[0]; break; }
                if (c[1].matches("stoklore-backup-\\d{4}-\\d{2}-\\d{2}\\.json") && (bestName == null || c[1].compareTo(bestName) > 0)) { best = c[0]; bestName = c[1]; }
            }
            if (best == null) return null;
            try (InputStream in = getContentResolver().openInputStream(android.provider.DocumentsContract.buildDocumentUriUsingTree(tree, best))) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0 && out.size() < 5_000_000; ) out.write(buf, 0, n);
                return out.toString("UTF-8");
            }
        } catch (Exception e) {
            android.util.Log.w("Stoklore", "backup read failed", e);
            return null;
        }
    }

    /** Saves `text` to a file the user picks (backup export); answers window.onExported(ok). */
    @JavascriptInterface
    public void exportFile(final String fileName, final String text) { export(fileName, text.getBytes(java.nio.charset.StandardCharsets.UTF_8)); }

    /** The family file: `lines` ([[style, text], ...]) as a PDF locked with `pass`, saved where the user picks; "" or the error. */
    @JavascriptInterface
    public String exportPdf(String fileName, String lines, String pass) {
        try {
            if (pass == null || pass.length() < 8) return "the password is too short";
            org.json.JSONArray a = new org.json.JSONArray(lines);
            java.util.List<String[]> out = new java.util.ArrayList<>();
            for (int i = 0; i < a.length(); i++) out.add(new String[] { a.getJSONArray(i).getString(0), a.getJSONArray(i).getString(1) });
            export(fileName, LockedPdf.make(out, pass, MainActivity::drawText));
            return "";
        } catch (Exception e) {
            android.util.Log.e("Stoklore", "pdf failed", e);
            return String.valueOf(e.getMessage());
        }
    }

    /** Text in a script the PDF's own fonts don't have, drawn with the phone's. */
    private static LockedPdf.Image drawText(String text, float size, boolean bold, float width) {
        final int k = 3; // pixels a point
        android.text.TextPaint p = new android.text.TextPaint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        p.setTextSize(size * k); p.setFakeBoldText(bold); p.setColor(android.graphics.Color.BLACK);
        android.text.StaticLayout l = android.text.StaticLayout.Builder.obtain(text, 0, text.length(), p, (int) (width * k)).build();
        android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap((int) (width * k), Math.max(1, l.getHeight()), android.graphics.Bitmap.Config.ARGB_8888);
        b.eraseColor(android.graphics.Color.WHITE);
        l.draw(new android.graphics.Canvas(b));
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, o);
        return new LockedPdf.Image(o.toByteArray(), b.getWidth(), b.getHeight(), b.getWidth() / (float) k, b.getHeight() / (float) k);
    }

    private void export(final String fileName, final byte[] bytes) {
        runOnUiThread(() -> {
            exportBytes = bytes;
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(fileName.endsWith(".pdf") ? "application/pdf" : fileName.endsWith(".csv") ? "text/csv" : "application/json").putExtra(Intent.EXTRA_TITLE, fileName);
            try { startActivityForResult(i, REQ_EXPORT); } catch (ActivityNotFoundException e) { exported(false); }
        });
    }

    private void exported(boolean ok) {
        exportBytes = null;
        web.evaluateJavascript("window.onExported && window.onExported(" + ok + ")", null);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_UNLOCK) {
            Runnable r = res == RESULT_OK ? unlockOk : unlockFail;
            unlockOk = unlockFail = null;
            if (r != null) r.run();
            return;
        }
        Uri uri = res == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null && res == RESULT_OK && data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0) uri = data.getClipData().getItemAt(0).getUri();
        if (req == REQ_PICK) {
            String id = pickId;
            pickId = null;
            if (id == null) return;
            if (uri == null) web.evaluateJavascript("window.onPicked && window.onPicked(" + JSONObject.quote(id) + ",null,null,null)", null); // cancelled
            else readInto("window.onPicked", id, uri);
            return;
        }
        if (req == REQ_FOLDER) {
            if (uri == null) { web.evaluateJavascript("window.onBackupFolder && window.onBackupFolder('', null)", null); return; }
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                getSharedPreferences(BACKUP_PREFS, MODE_PRIVATE).edit().putString("tree", uri.toString()).apply();
            } catch (Exception e) {
                android.util.Log.w("Stoklore", "folder access refused", e);
                web.evaluateJavascript("window.onBackupFolder && window.onBackupFolder('', null)", null);
                return;
            }
            final Uri tree = uri;
            new Thread(() -> {
                String found = readBackup(tree);
                final String js = "window.onBackupFolder && window.onBackupFolder(" + JSONObject.quote(folderName(tree)) + "," + (found == null ? "null" : JSONObject.quote(found)) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
            return;
        }
        if (req == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(uri == null ? null : new Uri[]{uri});
            fileCallback = null;
        } else if (req == REQ_EXPORT) {
            if (uri == null || exportBytes == null) { exported(false); return; }
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                out.write(exportBytes);
                exported(true);
            } catch (Exception e) {
                exported(false);
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req == REQ_NOTIFY) web.evaluateJavascript("window.onNotifyState && window.onNotifyState()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // back from the system's notification / battery settings: let the page re-read the state
        if (web != null) web.evaluateJavascript("window.onNotifyState && window.onNotifyState()", null);
        applyTaps.run();
    }

    /** Back closes a card, then goes back a screen; the page answers "true" when it handled it. Otherwise the
     *  app goes to the background (what the system does for a launcher activity on Android 12+). */
    private void back() {
        web.evaluateJavascript("window.onBack && window.onBack()", v -> {
            if ("true".equals(v)) return;
            if (Build.VERSION.SDK_INT >= 31) moveTaskToBack(true); else finish();
        });
    }

    /** Android 13+ (and every version once the app targets API 36): back arrives through this callback -
     *  onBackPressed is no longer called. */
    private void backCallback() {
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    /** Android 8 - 12. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { back(); }
}
