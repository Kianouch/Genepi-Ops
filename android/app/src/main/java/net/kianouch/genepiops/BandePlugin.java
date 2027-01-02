package net.kianouch.genepiops;

import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Pont entre l'appli et BandeService (notifs reçues même appli fermée). */
@CapacitorPlugin(name = "Bande")
public class BandePlugin extends Plugin {

    static final String EXTRA_TAB = "genepiTab";

    @Override
    public void load() {
        if (getActivity() != null) openFrom(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        openFrom(intent);
    }

    @Override
    protected void handleOnDestroy() {
        BandeService.tchatOpen = false;
        super.handleOnDestroy();
    }

    private void openFrom(Intent intent) {
        String tab = intent == null ? null : intent.getStringExtra(EXTRA_TAB);
        if (tab == null) return;
        intent.removeExtra(EXTRA_TAB);
        JSObject o = new JSObject();
        o.put("tab", tab);
        notifyListeners("open", o, true); // gardé jusqu'à ce que l'appli écoute
    }

    @PluginMethod
    public void start(PluginCall call) {
        String base = call.getString("base"), token = call.getString("token");
        if (base == null || token == null) { call.reject("base ou token manquant"); return; }
        SharedPreferences p = BandeService.prefs(getContext());
        boolean changed = !token.equals(p.getString("token", null)) || !base.equals(p.getString("base", null));
        SharedPreferences.Editor e = p.edit().putString("base", base).putString("token", token);
        if (changed) e.putLong("since", -1); // nouveau compte : on part de maintenant, pas de rafale
        e.commit();
        if (changed) BandeService.stop(getContext());
        BandeService.start(getContext());
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        BandeService.prefs(getContext()).edit().clear().commit();
        BandeService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setTchatOpen(PluginCall call) {
        BandeService.tchatOpen = Boolean.TRUE.equals(call.getBoolean("open", false));
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        NotificationManager nm = getContext().getSystemService(NotificationManager.class);
        JSObject o = new JSObject();
        o.put("ok", BandeService.healthy());
        o.put("error", BandeService.lastError);
        o.put("allowed", nm.areNotificationsEnabled());
        o.put("battery", pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        call.resolve(o);
    }

    /** Fenêtre Android « laisser l'appli tourner en arrière-plan » (appli privée, hors Play Store). */
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void askBattery(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName())));
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()));
        call.resolve();
    }
}
