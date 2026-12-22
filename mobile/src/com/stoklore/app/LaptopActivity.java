package com.stoklore.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** The Algos page of the user's own Stoklore, running on their laptop and reached over their private network
 *  (docs/algos.md). A web view of its own, WITHOUT the Native bridge: that page must never reach the holdings,
 *  files and settings the app's own page can. It only shows that one address; other links open in the browser. */
public class LaptopActivity extends Activity {
    private static final String KEY = "laptop";
    private static final long RELOCK_AFTER_MS = 30_000; // as MainActivity

    private FrameLayout frame;
    private WebView web;
    private ProgressBar busy;
    private LinearLayout problem;
    private TextView title, text;
    private String address;
    private boolean failed;
    private long stoppedAt;

    static String address(Context c) { return Laptop.clean(c.getSharedPreferences("app", MODE_PRIVATE).getString(KEY, null)); }

    /** Signs out of it and forgets what it stored (Settings > Erase everything; the address goes with the "app" prefs). */
    static void forget(String address) {
        if (address == null) return;
        CookieManager.getInstance().removeAllCookies(null);
        CookieManager.getInstance().flush();
        android.webkit.WebStorage.getInstance().deleteOrigin(address);
    }

    private boolean lockOn() {
        return getSharedPreferences("app", MODE_PRIVATE).getBoolean("lock", false) && getSystemService(android.app.KeyguardManager.class).isDeviceSecure();
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        frame = new FrameLayout(this);
        frame.setBackgroundColor(0xff0a0c0f);
        web = new WebView(this);
        web.setBackgroundColor(0xff0a0c0f);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebChromeClient(new WebChromeClient()); // the page's own confirm() boxes
        web.setWebViewClient(new Client());
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        busy = new ProgressBar(this);
        frame.addView(busy, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        problemView();
        setContentView(frame);
        insets();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
            setRecentsScreenshotEnabled(!lockOn());
        }
        address = address(this);
        if (address == null || getIntent().getBooleanExtra("change", false)) ask(); else open();
    }

    private void open() {
        failed = false;
        problem.setVisibility(View.GONE);
        web.setVisibility(View.INVISIBLE);
        busy.setVisibility(View.VISIBLE);
        Http.note(Uri.parse(address).getHost(), -2, "app");
        web.loadUrl(address + "/m/now?at=" + System.currentTimeMillis()); // a new URL each time: never an old, cached page
    }

    private void ask() {
        final EditText in = new EditText(this);
        in.setSingleLine(true);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setHint("your-laptop.tail1234.ts.net");
        if (address != null) in.setText(address);
        FrameLayout pad = new FrameLayout(this);
        pad.setPadding(dp(20), dp(8), dp(20), 0);
        pad.addView(in);
        AlertDialog d = new AlertDialog.Builder(this)
            .setTitle("Your laptop's address")
            .setMessage("The https address that \"tailscale serve\" printed on the laptop.")
            .setView(pad)
            .setPositiveButton("Open", null) // set below, so a wrong address keeps the box open
            .setNegativeButton("Cancel", (x, w) -> cancelled())
            .setOnCancelListener(x -> cancelled())
            .create();
        d.setOnShowListener(x -> d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(b -> {
            String a = Laptop.clean(in.getText().toString());
            if (a == null) { in.setError("That isn't an https address"); return; }
            if (!a.equals(address)) forget(address); // its sign-in belongs to the old one
            address = a;
            getSharedPreferences("app", MODE_PRIVATE).edit().putString(KEY, a).apply();
            d.dismiss();
            open();
        }));
        d.show();
    }

    /** Changing it from Settings, or never set: nothing is open behind the box. */
    private void cancelled() { if (web.getUrl() == null) finish(); }

    private void problemView() {
        problem = new LinearLayout(this);
        problem.setOrientation(LinearLayout.VERTICAL);
        problem.setPadding(dp(28), 0, dp(28), 0);
        title = new TextView(this);
        title.setTextSize(20);
        title.setTextColor(0xfff2f4f7);
        text = new TextView(this);
        text.setTextSize(15);
        text.setTextColor(0xffa3abb8);
        text.setLineSpacing(0, 1.25f);
        text.setPadding(0, dp(10), 0, dp(20));
        Button again = new Button(this), change = new Button(this);
        again.setText("Try again");
        again.setAllCaps(false);
        again.setOnClickListener(v -> open());
        Button tailscale = new Button(this);
        tailscale.setText("Open Tailscale");
        tailscale.setAllCaps(false);
        tailscale.setOnClickListener(v -> {
            Intent i = getPackageManager().getLaunchIntentForPackage("com.tailscale.ipn");
            if (i != null) startActivity(i);
            else try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.tailscale.ipn"))); } catch (ActivityNotFoundException ignored) { /* no store */ }
        });
        change.setText("Change address");
        change.setAllCaps(false);
        change.setOnClickListener(v -> ask());
        for (View v : new View[]{title, text, again, tailscale, change}) problem.addView(v, new LinearLayout.LayoutParams(-1, -2));
        problem.setVisibility(View.GONE);
        frame.addView(problem, new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER));
    }

    // while the problem screen is up, try again by itself every 15 s: the laptop waking up fixes most of them
    private final Runnable retry = () -> { if (failed && !isFinishing()) open(); };

    private void fail(String what, String how) {
        failed = true;
        frame.removeCallbacks(retry);
        frame.postDelayed(retry, 15_000);
        title.setText(what);
        text.setText(how);
        busy.setVisibility(View.GONE);
        web.setVisibility(View.INVISIBLE);
        problem.setVisibility(View.VISIBLE);
    }

    private static final String UNREACHABLE = "Check that:\n•  Tailscale is on, on this phone\n•  the laptop is on, plugged in, with its lid open\n•  the laptop has internet\n\n"
        + "An algo that was running keeps running if only this phone is offline.";

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            String url = String.valueOf(r.getUrl());
            if (Laptop.inside(address, url)) return false;
            if (url.startsWith("https://") || url.startsWith("http://")) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException ignored) { /* no browser */ }
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) fail("Can't reach your laptop", UNREACHABLE);
        }

        @Override
        public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse res) {
            if (!r.isForMainFrame()) return;
            // Tailscale answers 502 for a laptop that is on with nothing listening behind it
            if (res.getStatusCode() >= 502) fail("Stoklore isn't running", "The laptop is on, but Stoklore isn't started on it. On the laptop, run:\n\n./scripts/run.sh --phone");
            else fail("Something went wrong", "The laptop answered with error " + res.getStatusCode() + ". Check the address, and that Stoklore on the laptop is up to date.");
        }

        @Override
        public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
            h.cancel(); // never carry on to a page that can't prove who it is
            fail("This connection isn't safe", "The address didn't prove it is your laptop, so nothing was opened. Check the address, and the date and time on this phone.");
        }

        @Override
        public void onPageCommitVisible(WebView v, String url) {
            if (failed) return; // the web view's own error page
            busy.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
        }
    }

    private void back() { if (!failed && web.canGoBack()) web.goBack(); else finish(); }

    /** Android 8 - 12. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { back(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); if (failed) frame.postDelayed(retry, 15_000); }

    @Override
    protected void onPause() {
        web.onPause(); // stops the page asking the laptop for news while nobody looks
        frame.removeCallbacks(retry);
        CookieManager.getInstance().flush(); // the sign-in survives the app being closed
        super.onPause();
    }

    @Override
    protected void onStop() { super.onStop(); stoppedAt = SystemClock.elapsedRealtime(); }

    /** With the app lock on, coming back later goes through MainActivity, which asks for it. */
    @Override
    protected void onRestart() {
        super.onRestart();
        if (lockOn() && SystemClock.elapsedRealtime() - stoppedAt > RELOCK_AFTER_MS) finish();
    }

    @Override
    protected void onDestroy() { frame.removeView(web); web.destroy(); super.onDestroy(); }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    /** Android 15+ draws under the bars and the keyboard whether asked or not: keep the page clear of both. */
    private void insets() {
        if (Build.VERSION.SDK_INT < 30) return; // the system still does it there
        getWindow().setDecorFitsSystemWindows(false);
        frame.setOnApplyWindowInsetsListener((v, in) -> {
            android.graphics.Insets i = in.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return in;
        });
    }
}
