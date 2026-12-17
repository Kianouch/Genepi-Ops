package net.kianouch.genepiops.wear;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Appels au serveur Génépi Ops (le même que les téléphones), avec une petite file d'attente hors ligne pour les ops. */
public final class Api {
    public static final String DEFAULT_SERVER = "https://genepi.kianouch.com";

    public interface Callback {
        void done(JSONObject result, String error);
    }

    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private final SharedPreferences prefs;
    /** Décalage horloge serveur - horloge montre (ms), pour que le compte à rebours tombe en même temps que les téléphones. */
    public static volatile long clockOffset = 0;

    public Api(Context ctx) {
        prefs = ctx.getApplicationContext().getSharedPreferences("genepi", Context.MODE_PRIVATE);
    }

    public String server() { return prefs.getString("server", DEFAULT_SERVER); }
    public String token() { return prefs.getString("token", null); }
    public String me() { return prefs.getString("me", null); }
    public boolean loggedIn() { return token() != null && me() != null; }

    public void logout() { prefs.edit().remove("token").remove("me").remove("queue").remove("cache").apply(); }

    public static long serverNow() { return System.currentTimeMillis() + clockOffset; }

    /** Dernière réponse de /api/montre gardée en cache (affichage immédiat au lancement et sur la tuile). */
    public JSONObject cached() {
        try {
            String s = prefs.getString("cache", null);
            return s == null ? null : new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    public static String uid() {
        return Long.toString(System.currentTimeMillis(), 36) + Long.toString((long) (Math.random() * 2176782336L), 36);
    }

    // ---------- Requêtes ----------

    public void config(Callback cb) { call("GET", "/api/config", null, false, cb); }

    public void login(String user, String code, Callback cb) {
        try {
            JSONObject body = new JSONObject().put("user", user).put("code", code);
            call("POST", "/api/login", body, false, (r, err) -> {
                if (r != null && r.has("token")) {
                    prefs.edit().putString("token", r.optString("token")).putString("me", r.optString("user")).apply();
                }
                cb.done(r, err);
            });
        } catch (Exception e) {
            cb.done(null, e.getMessage());
        }
    }

    /** Résumé du jour pour la montre. Vide aussi la file d'ops en attente au passage. */
    public void montre(Callback cb) {
        flush(null);
        long t0 = System.currentTimeMillis();
        call("GET", "/api/montre", null, true, (r, err) -> {
            if (r != null) {
                long t1 = System.currentTimeMillis();
                long st = r.optLong("serverTime", 0);
                if (st > 0) clockOffset = st - (t0 + t1) / 2;
                prefs.edit().putString("cache", r.toString()).apply();
            }
            cb.done(r, err);
        });
    }

    /** Envoie une op (même format que les téléphones). Gardée en file si pas de réseau. */
    public void op(String type, JSONObject data, Callback cb) {
        try {
            JSONObject op = new JSONObject().put("opId", "w" + uid()).put("type", type).put("data", data);
            JSONArray q = queue();
            q.put(op);
            prefs.edit().putString("queue", q.toString()).apply();
            flush(cb);
        } catch (Exception e) {
            if (cb != null) cb.done(null, e.getMessage());
        }
    }

    public int pending() { return queue().length(); }

    private JSONArray queue() {
        try {
            return new JSONArray(prefs.getString("queue", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private void flush(Callback cb) {
        JSONArray q = queue();
        if (q.length() == 0) {
            if (cb != null) MAIN.post(() -> cb.done(new JSONObject(), null));
            return;
        }
        try {
            JSONObject body = new JSONObject().put("ops", q);
            final java.util.HashSet<String> sent = new java.util.HashSet<>();
            for (int i = 0; i < q.length(); i++) sent.add(q.optJSONObject(i).optString("opId"));
            call("POST", "/api/ops", body, true, (r, err) -> {
                if (r != null) {
                    // On retire seulement ce qui vient de partir (d'autres ops ont pu arriver entre-temps).
                    JSONArray cur = queue(), rest = new JSONArray();
                    for (int i = 0; i < cur.length(); i++) {
                        JSONObject o = cur.optJSONObject(i);
                        if (o != null && !sent.contains(o.optString("opId"))) rest.put(o);
                    }
                    prefs.edit().putString("queue", rest.toString()).apply();
                }
                if (cb != null) cb.done(r, err);
            });
        } catch (Exception e) {
            if (cb != null) cb.done(null, e.getMessage());
        }
    }

    private void call(String method, String path, JSONObject body, boolean auth, Callback cb) {
        final String base = server();
        final String tok = token();
        IO.execute(() -> {
            JSONObject result = null;
            String error = null;
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(base + path).openConnection();
                c.setRequestMethod(method);
                c.setConnectTimeout(10000);
                c.setReadTimeout(15000);
                c.setRequestProperty("X-App-Version", "montre-" + BuildConfig.MONTRE_VERSION + "-wear");
                c.setRequestProperty("Accept", "application/json");
                if (auth && tok != null) c.setRequestProperty("Authorization", "Bearer " + tok);
                if (body != null) {
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "application/json");
                    try (OutputStream os = c.getOutputStream()) {
                        os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                    }
                }
                int code = c.getResponseCode();
                InputStream is = code < 400 ? c.getInputStream() : c.getErrorStream();
                String text = is == null ? "" : read(is);
                JSONObject j = text.isEmpty() ? new JSONObject() : new JSONObject(text);
                if (code == 401 && auth) {
                    prefs.edit().remove("token").apply();
                    error = "Session expirée, reconnecte-toi";
                } else if (code >= 400) {
                    error = j.optString("error", "Erreur " + code);
                } else {
                    result = j;
                }
            } catch (Exception e) {
                error = "Pas de réseau";
            } finally {
                if (c != null) c.disconnect();
            }
            final JSONObject r = result;
            final String err = error;
            MAIN.post(() -> cb.done(r, err));
        });
    }

    private static String read(InputStream is) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) > 0) out.write(buf, 0, n);
        is.close();
        return out.toString("UTF-8");
    }
}
