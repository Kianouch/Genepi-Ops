package net.kianouch.genepiops;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Notifications de la bande, même appli fermée (glissée hors des applis récentes) et après un redémarrage.
 * Un service de premier plan, indépendant de l'écran, attend les notifs du serveur (GET /api/notifs : le serveur
 * garde la requête ouverte jusqu'à ce qu'il ait quelque chose à dire, 90 s au plus). Ni Firebase, ni GPS.
 */
public class BandeService extends Service {

    private static final String TAG = "BandeService";
    private static final int ID = 28400;
    private static final int WAIT_S = 90;
    private static final long MAX_AGE_MS = 12 * 3600_000L; // plus vieux : on ne réveille personne pour ça

    /** Tchat affiché à l'écran : pas de notif pour un message qu'on a sous les yeux. */
    static volatile boolean tchatOpen = false;
    /** Dernier contact réussi avec le serveur (elapsedRealtime), 0 = aucun. */
    static volatile long lastOk = 0;
    static volatile String lastError = null;

    private final Object gate = new Object();
    private volatile boolean running = false;
    private volatile HttpURLConnection current;
    private Thread worker;
    private PowerManager.WakeLock wake;
    private ConnectivityManager.NetworkCallback netCallback;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("bande", Context.MODE_PRIVATE);
    }

    static boolean configured(Context c) {
        return prefs(c).getString("token", null) != null;
    }

    static boolean healthy() {
        return lastOk > 0 && SystemClock.elapsedRealtime() - lastOk < (WAIT_S + 60) * 1000L;
    }

    /** Démarre (ou relance) le service. Android peut refuser depuis l'arrière-plan : on réessaiera à l'alarme. */
    static void start(Context c) {
        if (!configured(c)) return;
        scheduleWatchdog(c);
        try {
            c.startForegroundService(new Intent(c, BandeService.class));
        } catch (Exception e) {
            lastError = "démarrage : " + e.getMessage();
            Log.w(TAG, "démarrage refusé", e);
        }
    }

    private static PendingIntent watchdogIntent(Context c) {
        return PendingIntent.getBroadcast(c, 1, new Intent(c, BandeReceiver.class).setAction(BandeReceiver.WATCHDOG),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Filet de sécurité : toutes les 15 min environ, on vérifie que le service tourne et répond. */
    static void scheduleWatchdog(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 15 * 60_000L, watchdogIntent(c));
    }

    static void stop(Context c) {
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(watchdogIntent(c));
        c.stopService(new Intent(c, BandeService.class));
        lastOk = 0;
    }

    static void createChannels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel bg = new NotificationChannel("connexion", "Connexion à la bande (discret)", NotificationManager.IMPORTANCE_MIN);
        bg.setShowBadge(false);
        nm.createNotificationChannel(bg);
        NotificationChannel alertes = new NotificationChannel("alertes", "Alertes (SOS, immobile)", NotificationManager.IMPORTANCE_HIGH);
        alertes.enableVibration(true);
        nm.createNotificationChannel(alertes);
        NotificationChannel bande = new NotificationChannel("bande", "RDV et tournées", NotificationManager.IMPORTANCE_HIGH);
        bande.enableVibration(true);
        nm.createNotificationChannel(bande);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels(this);
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "genepiops:bande");
        wake.setReferenceCounted(false);
        // Le réseau change (wifi <-> 4G, sortie de tunnel) : l'ancienne connexion est morte, on en rouvre une.
        netCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                kick();
            }
        };
        try {
            getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(netCallback);
        } catch (Exception e) {
            netCallback = null;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(ID, ongoing(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(ID, ongoing());
            }
        } catch (Exception e) {
            lastError = "premier plan : " + e.getMessage();
            Log.w(TAG, "premier plan refusé", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!configured(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (worker == null || !worker.isAlive()) {
            running = true;
            worker = new Thread(this::loop, "bande-notifs");
            worker.start();
        } else if (!healthy()) {
            kick();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (netCallback != null) {
            try {
                getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback);
            } catch (Exception ignored) {
            }
        }
        kick();
        if (wake.isHeld()) wake.release();
        super.onDestroy();
    }

    /** Coupe la requête en cours et réveille la boucle. Hors du fil principal : fermer du TLS écrit sur le réseau. */
    private void kick() {
        new Thread(() -> {
            HttpURLConnection c = current;
            if (c != null) c.disconnect();
            synchronized (gate) {
                gate.notifyAll();
            }
        }).start();
    }

    private void loop() {
        long backoff = 2000;
        while (running) {
            try {
                poll();
                backoff = 2000;
                lastError = null;
            } catch (Unauthorized e) {
                // Code changé ou déconnecté : on attend la prochaine connexion dans l'appli.
                lastError = "session expirée";
                prefs(this).edit().remove("token").apply();
                lastOk = 0;
                running = false;
                stopSelf();
                return;
            } catch (Exception e) {
                if (!running) return;
                lastError = e.getClass().getSimpleName() + " " + e.getMessage();
                if (wake.isHeld()) wake.release();
                synchronized (gate) {
                    try {
                        gate.wait(backoff);
                    } catch (InterruptedException ignored) {
                    }
                }
                backoff = Math.min(backoff * 2, 60_000);
            }
        }
    }

    private static class Unauthorized extends Exception {}

    private void poll() throws Exception {
        SharedPreferences p = prefs(this);
        String token = p.getString("token", null);
        if (token == null) throw new Unauthorized();
        long since = p.getLong("since", -1);
        wake.acquire(20_000); // le temps d'ouvrir la requête ; ensuite le téléphone peut dormir, la réponse le réveille
        HttpURLConnection c = (HttpURLConnection) new URL(p.getString("base", "") + "/api/notifs?wait=" + WAIT_S + "&since=" + since).openConnection();
        current = c;
        try {
            c.setConnectTimeout(20_000);
            c.setReadTimeout((WAIT_S + 30) * 1000);
            c.setUseCaches(false);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("User-Agent", "GenepiOps-Notifs (Android " + Build.VERSION.RELEASE + ")");
            int code = c.getResponseCode(); // le serveur envoie les en-têtes tout de suite, le corps plus tard
            if (code == 401) throw new Unauthorized();
            if (code != 200) throw new Exception("HTTP " + code);
            lastOk = SystemClock.elapsedRealtime();
            if (wake.isHeld()) wake.release();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            wake.acquire(20_000);
            JSONObject j = new JSONObject(out.toString("UTF-8"));
            if (!running || !token.equals(p.getString("token", null))) return; // compte changé entre-temps
            JSONArray list = j.getJSONArray("notifs");
            long now = j.getLong("now");
            for (int i = 0; i < list.length(); i++) {
                JSONObject n = list.getJSONObject(i);
                if (now - n.getLong("ts") < MAX_AGE_MS) show(n);
            }
            p.edit().putLong("since", j.getLong("last")).apply();
            lastOk = SystemClock.elapsedRealtime();
        } finally {
            current = null;
        }
    }

    private PendingIntent open(String tab, int code) {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (tab != null) i.putExtra(BandePlugin.EXTRA_TAB, tab);
        return PendingIntent.getActivity(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification ongoing() {
        return new Notification.Builder(this, "connexion")
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle("Connecté à la bande")
                .setContentText("Pour recevoir les notifs même appli fermée. N'utilise pas le GPS.")
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(open(null, 0))
                .build();
    }

    private void show(JSONObject n) {
        String tab = n.isNull("tab") ? null : n.optString("tab", null);
        if ("tchat".equals(tab) && tchatOpen) return;
        int id = (int) (n.optLong("n") % 1_000_000_000L) + 1_000_000; // loin des identifiants des notifs locales
        String body = n.optString("body");
        Notification notif = new Notification.Builder(this, n.optBoolean("urgent") ? "alertes" : "bande")
                .setSmallIcon(R.drawable.ic_notif)
                .setColor(0xFF7CB342)
                .setContentTitle(n.optString("title"))
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setWhen(n.optLong("ts"))
                .setShowWhen(true)
                .setAutoCancel(true)
                .setContentIntent(open(tab, id))
                .build();
        getSystemService(NotificationManager.class).notify(id, notif);
    }
}
