package com.stoklore.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;
import java.util.List;
import org.json.JSONObject;

/** A small box over the current app: "Before you spend" (the tile) or an amount to add (the spend widget's Other). */
public class SpendActivity extends Activity {
    private boolean ask;
    private JSONObject pf, st;
    private EditText amt;
    private TextView title, out;
    private Button left, right;

    static Intent intent(Context c, boolean ask) {
        return new Intent(c, SpendActivity.class).putExtra("ask", ask).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.spend);
        ask = getIntent().getBooleanExtra("ask", false);
        pf = Taps.read(this); st = PortfolioJob.read(this, PortfolioJob.STATE);
        amt = findViewById(R.id.s_amt); title = findViewById(R.id.s_title); out = findViewById(R.id.s_out); left = findViewById(R.id.s_left); right = findViewById(R.id.s_right);
        title.setText(ask ? "Before you spend" : "Add to today's spending");
        left.setText(ask ? "I skipped it" : "Cancel");
        right.setText(ask ? "I spent it" : "Add");
        left.setOnClickListener(v -> { if (ask) skipped(); finish(); });
        right.setOnClickListener(v -> spent());
        amt.setOnEditorActionListener((v, id, e) -> { // the keyboard's Done: adds an amount, but never decides "I spent it"
            if (id != EditorInfo.IME_ACTION_DONE) return false;
            if (ask) hideKeyboard(); else if (value() > 0) spent();
            return true;
        });
        amt.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            public void onTextChanged(CharSequence s, int a, int b, int c) {}
            public void afterTextChanged(Editable s) { paint(); }
        });
        paint();
        amt.requestFocus();
    }

    private double value() { return Portfolio.amount(amt.getText().toString()); }

    private void paint() {
        boolean ok = value() > 0;
        right.setEnabled(ok);
        right.setAlpha(ok ? 1f : .45f);
        if (ask) { left.setEnabled(ok); left.setAlpha(ok ? 1f : .45f); }
        if (!ask) { out.setText("Today: " + Taps.todayText(pf)); return; }
        List<JSONObject> gs = PortfolioJob.goalsAhead(pf, st, Taps.today());
        JSONObject w = pf.optJSONObject("work");
        double hour = w == null ? 0 : w.optDouble("pay", 0) * 12 / 52 / w.optDouble("hours", 45);
        if (gs.isEmpty() && !(hour > 0)) { out.setText("Add a goal with a date in Stoklore to see what this costs it."); return; }
        if (!ok) { out.setText("Type the price to see what it costs you."); return; }
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < gs.size() && i < 3; i++) b.append(i > 0 ? "\n" : "").append(line(gs.get(i)));
        if (hour > 0) b.append(b.length() > 0 ? "\n" : "").append(Portfolio.hoursText(value(), hour)).append(" of your work");
        out.setText(b);
    }

    private String line(JSONObject g) {
        double day = Portfolio.perDay(PortfolioJob.goalHave(pf, st, g), g.optDouble("amount"), g.optString("on"), Taps.today());
        return Portfolio.daysText(value(), day) + " of saving for " + (g.optBoolean("whole") ? "your net worth target" : g.optString("name"));
    }

    private void skipped() {
        List<JSONObject> gs = PortfolioJob.goalsAhead(pf, st, Taps.today());
        Toast.makeText(this, gs.isEmpty() ? "Skipped. That money is still yours." : "Skipped. You kept " + line(gs.get(0)).replace("Less than", "less than") + ".", Toast.LENGTH_LONG).show();
    }

    /** Saved: the box turns into what today stands at, with Undo. */
    private void spent() {
        if (!(value() > 0)) return;
        final long id;
        try { id = Taps.spend(this, Taps.today(), value()); }
        catch (Exception e) { android.util.Log.e("Stoklore", "spend not saved", e); out.setText("Couldn't save that. Try again."); return; }
        hideKeyboard();
        amt.setVisibility(View.GONE);
        title.setText("Added to today");
        out.setText("Today: " + Taps.todayText(Taps.read(this)));
        left.setEnabled(true); left.setAlpha(1f);
        left.setText("Undo");
        left.setOnClickListener(v -> {
            try { Taps.undo(this, id); Toast.makeText(this, "Removed", Toast.LENGTH_SHORT).show(); finish(); }
            catch (Exception e) { out.setText("Couldn't undo that. Try again."); }
        });
        right.setText("Done");
        right.setOnClickListener(v -> finish());
    }

    private void hideKeyboard() {
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(amt.getWindowToken(), 0);
    }
}
