package net.kianouch.genepiops.wear;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Mise à jour intégrée de l'appli montre : cherche la dernière préversion « montre-v… » sur GitHub,
 * télécharge l'APK et l'installe avec PackageInstaller (confirmation sur la montre, ou sans rien demander
 * quand Android le permet, une fois que l'appli s'est déjà mise à jour elle-même).
 */
public final class Updater {
    static final String REPO = "Kianouch/Genepi-Ops";
    static final String ACTION_STATUS = "net.kianouch.genepiops.wear.INSTALL_STATUS";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    public interface Progress {
        void step(String text, boolean done, boolean failed);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences("genepi", Context.MODE_PRIVATE);
    }

    /** Version plus récente déjà repérée ({ version, url }), ou null. */
    public static JSONObject available(Context c) {
        try {
            String s = prefs(c).getString("update", null);
            if (s == null) return null;
            JSONObject u = new JSONObject(s);
            return newer(u.optString("version"), BuildConfig.MONTRE_VERSION) ? u : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** Interroge GitHub au plus toutes les 3 h (ou tout de suite si force). Rappelle onFound sur le fil principal. */
    public static void check(Context ctx, boolean force, Runnable onFound) {
        Context c = ctx.getApplicationContext();
        long last = prefs(c).getLong("updateChecked", 0);
        if (!force && System.currentTimeMillis() - last < 3 * 3600_000L) return;
        new Thread(() -> {
            try {
                String body = get("https://api.github.com/repos/" + REPO + "/releases?per_page=30");
                JSONArray list = new JSONArray(body);
                String best = null, url = null;
                for (int i = 0; i < list.length(); i++) {
                    JSONObject r = list.optJSONObject(i);
                    String tag = r.optString("tag_name");
                    if (!tag.startsWith("montre-v") || r.optBoolean("draft")) continue;
                    String v = tag.substring("montre-v".length());
                    JSONArray assets = r.optJSONArray("assets");
                    String apk = null;
                    for (int j = 0; assets != null && j < assets.length(); j++) {
                        String name = assets.optJSONObject(j).optString("name");
                        if (name.endsWith(".apk")) apk = assets.optJSONObject(j).optString("browser_download_url");
                    }
                    if (apk != null && (best == null || newer(v, best))) { best = v; url = apk; }
                }
                SharedPreferences.Editor e = prefs(c).edit().putLong("updateChecked", System.currentTimeMillis());
                if (best != null) e.putString("update", new JSONObject().put("version", best).put("url", url).toString());
                e.apply();
                if (best != null && newer(best, BuildConfig.MONTRE_VERSION) && onFound != null) MAIN.post(onFound);
            } catch (Exception ignored) {
                // Pas de réseau : on réessaiera au prochain lancement.
            }
        }).start();
    }

    /** a > b, en comparant « 0.10 » et « 0.9 » nombre par nombre. */
    static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? parse(x[i]) : 0, q = i < y.length ? parse(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    private static int parse(String s) {
        try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); } catch (Exception e) { return 0; }
    }

    /** Télécharge et installe. Les étapes arrivent sur le fil principal. */
    public static void install(Context ctx, String url, Progress cb) {
        Context c = ctx.getApplicationContext();
        new Thread(() -> {
            HttpURLConnection conn = null;
            PackageInstaller.Session session = null;
            try {
                PackageInstaller pi = c.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(c.getPackageName());
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                int id = pi.createSession(params);
                session = pi.openSession(id);
                conn = open(url);
                long total = conn.getContentLengthLong(), done = 0, lastPost = 0;
                try (InputStream in = conn.getInputStream(); OutputStream out = session.openWrite("genepi-ops-montre.apk", 0, total > 0 ? total : -1)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (total > 0 && now - lastPost > 300) {
                            lastPost = now;
                            final int pct = (int) (done * 100 / total);
                            MAIN.post(() -> cb.step("Téléchargement " + pct + " %", false, false));
                        }
                    }
                    session.fsync(out);
                }
                if (total > 0 && done != total) throw new Exception("téléchargement incomplet");
                MAIN.post(() -> cb.step("Installation…", false, false));
                Intent status = new Intent(ACTION_STATUS).setPackage(c.getPackageName()).setClass(c, InstallReceiver.class);
                PendingIntent pending = PendingIntent.getBroadcast(c, id, status, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
                session.commit(pending.getIntentSender());
                session.close();
                session = null;
            } catch (Exception e) {
                if (session != null) session.abandon();
                final String msg = e.getMessage() == null ? e.toString() : e.getMessage();
                MAIN.post(() -> cb.step("Raté : " + msg, true, true));
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    /** Résultat de l'installation : si Android demande une confirmation, on ouvre son écran. */
    public static class InstallReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            int st = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) {
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    c.startActivity(confirm);
                }
            } else if (st != PackageInstaller.STATUS_SUCCESS) {
                String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                prefs(c).edit().putString("updateError", msg == null ? "installation refusée (" + st + ")" : msg).apply();
            }
        }
    }

    private static HttpURLConnection open(String url) throws Exception {
        String current = url;
        // Suit les redirections à la main (GitHub renvoie vers un autre domaine).
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "genepi-ops-montre");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) throw new Exception("redirection sans destination");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            if (code != 200) throw new Exception("HTTP " + code);
            return c;
        }
        throw new Exception("trop de redirections");
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }
}
