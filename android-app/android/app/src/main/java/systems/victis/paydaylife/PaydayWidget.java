package systems.victis.paydaylife;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;

/**
 * The home-screen widget: next payday and about how much, this week's hours and overtime, and
 * a Clock in or Clock out button. It shows what the page last handed over (PaydayStore), so it
 * works with the app closed and never goes online. Tapping it opens the app.
 */
public class PaydayWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = build(context);
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, PaydayWidget.class));
        if (ids == null || ids.length == 0) return;
        RemoteViews views = build(context);
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    /** "today", "tomorrow" or "in 5 days", counted from the phone's date. */
    static String inDays(String date) {
        try {
            Date d = new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(date);
            Calendar a = Calendar.getInstance();
            Calendar b = Calendar.getInstance();
            b.setTime(d);
            a.set(Calendar.HOUR_OF_DAY, 12);
            b.set(Calendar.HOUR_OF_DAY, 12);
            long days = Math.round((b.getTimeInMillis() - a.getTimeInMillis()) / 86400000.0);
            if (days == 0) return "today";
            if (days == 1) return "tomorrow";
            return "in " + days + " days";
        } catch (Exception e) {
            return "";
        }
    }

    static RemoteViews build(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_payday);
        JSONObject w = PaydayStore.widget(c);
        v.setOnClickPendingIntent(R.id.widget_root, PaydayStore.openApp(c, "home", 1));

        boolean setUp = w.optBoolean("setUp", false);
        String date = w.optString("paydayDate", "");
        if (!setUp) {
            v.setTextViewText(R.id.widget_payday, c.getString(R.string.widget_open_first));
            v.setViewVisibility(R.id.widget_amount, View.GONE);
            v.setViewVisibility(R.id.widget_week, View.GONE);
            v.setViewVisibility(R.id.widget_clock, View.GONE);
            v.setViewVisibility(R.id.widget_button, View.GONE);
            return v;
        }
        if (date.isEmpty() || date.compareTo(today()) < 0) {
            // The payday it knows has passed: the app works out the next one when it opens.
            v.setTextViewText(R.id.widget_payday, c.getString(R.string.widget_open_update));
            v.setViewVisibility(R.id.widget_amount, View.GONE);
        } else {
            v.setTextViewText(R.id.widget_payday, "Next payday " + w.optString("payday", date) + " · " + inDays(date));
            v.setTextViewText(R.id.widget_amount, w.optString("amount", ""));
            v.setViewVisibility(R.id.widget_amount, View.VISIBLE);
        }
        String week = w.optString("week", "");
        v.setTextViewText(R.id.widget_week, week);
        v.setViewVisibility(R.id.widget_week, week.isEmpty() ? View.GONE : View.VISIBLE);
        String clock = w.optString("clock", "");
        v.setTextViewText(R.id.widget_clock, clock);
        v.setViewVisibility(R.id.widget_clock, clock.isEmpty() ? View.GONE : View.VISIBLE);
        boolean in = w.optBoolean("clockedIn", false);
        v.setTextViewText(R.id.widget_button, c.getString(in ? R.string.widget_clock_out : R.string.widget_clock_in));
        v.setOnClickPendingIntent(R.id.widget_button, PaydayStore.openApp(c, in ? "clock-out" : "clock-in", in ? 3 : 2));
        v.setViewVisibility(R.id.widget_button, View.VISIBLE);
        return v;
    }
}
