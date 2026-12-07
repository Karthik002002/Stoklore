package com.stoklore.app;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/** A tap on a widget or notification (Taps.act): the intent's action is "what:arg". Not exported: only our own. */
public class TapReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String[] a = String.valueOf(i.getAction()).split(":", 3);
        try {
            switch (a[0]) {
                case "spend": Taps.spend(c, Taps.today(), Double.parseDouble(a[1])); break;
                case "undo": Taps.undo(c, Long.parseLong(a[1])); break;
                case "undoask": Taps.undo(c, Long.parseLong(a[1])); Taps.ask(c, a[2], null); break;
                case "sip": // sip:<month>:<item>; a widget drawn last month only redraws
                    if (Taps.today().startsWith(a[1])) Taps.saved(c, a[2]); else HoldingsWidget.update(c);
                    break;
                case "reply": {
                    Bundle b = RemoteInput.getResultsFromIntent(i);
                    double v = Portfolio.amount(b == null ? null : String.valueOf(b.getCharSequence("amt")));
                    if (Double.isNaN(v)) Taps.ask(c, a[1], "That isn't an amount. Type just the number, like 450.");
                    else Taps.answered(c, a[1], Taps.spendTotal(c, a[1], v));
                    break;
                }
                default:
            }
        } catch (Exception e) {
            android.util.Log.e("Stoklore", "tap not saved", e);
            android.widget.Toast.makeText(c, "Stoklore couldn't save that", android.widget.Toast.LENGTH_SHORT).show();
            if ("reply".equals(a[0])) Taps.ask(c, a[1], "Couldn't save that. Try again."); // also ends the notification's spinner
        }
    }
}
