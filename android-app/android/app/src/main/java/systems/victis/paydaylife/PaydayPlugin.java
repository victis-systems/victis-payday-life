package systems.victis.paydaylife;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The page's door to the home-screen widget and reminders. The page sends what the widget shows
 * and the list of reminders (each with a time, a title, a line of text and what tapping it does);
 * this keeps them on the phone and hands them to PaydayStore and PaydayWidget. Nothing goes online.
 */
@CapacitorPlugin(
    name = "VictisPayday",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") }
)
public class PaydayPlugin extends Plugin {

    // The action from the widget button or a reminder that opened the app, waiting for the page.
    private static String pendingAction = null;

    static synchronized void setPendingAction(String action) {
        pendingAction = action;
    }

    private static synchronized String takePendingAction() {
        String a = pendingAction;
        pendingAction = null;
        return a;
    }

    @PluginMethod
    public void update(PluginCall call) {
        try {
            JSObject w = call.getObject("widget", new JSObject());
            JSONArray in = call.getArray("reminders", new com.getcapacitor.JSArray());
            JSONArray clean = new JSONArray();
            for (int i = 0; i < in.length() && i < 60; i++) {
                JSONObject r = in.optJSONObject(i);
                if (r == null || r.optLong("at", 0) <= 0) continue;
                JSONObject c = new JSONObject();
                c.put("id", cut(r.optString("id", "r" + i), 80));
                c.put("at", r.optLong("at"));
                c.put("title", cut(r.optString("title", ""), 120));
                c.put("text", cut(r.optString("text", ""), 300));
                c.put("action", cut(r.optString("action", "home"), 20));
                clean.put(c);
            }
            PaydayStore.save(getContext(), w, clean);
            PaydayWidget.refreshAll(getContext());
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't update the widget and reminders", e);
        }
    }

    @PluginMethod
    public void takeAction(PluginCall call) {
        JSObject ret = new JSObject();
        String a = takePendingAction();
        if (a != null) ret.put("action", a);
        call.resolve(ret);
    }

    @PluginMethod
    public void allowNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            resolveNotifications(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "onNotificationsAnswer");
    }

    @PermissionCallback
    private void onNotificationsAnswer(PluginCall call) {
        resolveNotifications(call);
    }

    private void resolveNotifications(PluginCall call) {
        PaydayStore.ensureChannel(getContext());
        JSObject ret = new JSObject();
        ret.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
        } catch (Exception e) {
            // Some phones have no such screen; nothing else to open.
        }
        call.resolve();
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) : s;
    }
}
