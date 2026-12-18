package net.kianouch.genepiops.wear;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.location.LocationRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Génépi Ops sur la montre : tournée, messages rapides, boussole vers les potes, le jour (télécabine, météo), SOS.
 * Tout est construit en code (pas de XML) pour rester simple ; un seul écran à la fois dans une ScrollView.
 */
public class MainActivity extends Activity implements SensorEventListener, LocationListener {
    static final int GREEN = Color.rgb(67, 160, 71), ORANGE = Color.rgb(251, 140, 0), RED = Color.rgb(229, 57, 53);
    static final int BLUE = Color.rgb(79, 195, 247), GENEPI = Color.rgb(192, 202, 51), CARD = Color.rgb(38, 50, 56);
    static final int GREY = Color.rgb(144, 164, 174);

    static final String[][] KINDS = { { "genepi", "🥃", "Génépi" }, { "fat", "🍺", "Fart" }, { "biere", "🍻", "Bière" } };
    static final String[] MESSAGES = {
        "🚡 Au télésiège", "🥃 Pause génépi", "⬇️ On se retrouve en bas", "⏳ Attendez-moi !",
        "🍽️ On mange ?", "☕ Pause au resto", "🏠 Je rentre à l'appart", "👍 OK", "🤕 Gamelle, mais ça va"
    };

    private Api api;
    private JSONObject data;
    private ScrollView scroll;
    private LinearLayout col;
    private String screen = "";
    private String focus = null; // pote mis en avant sur la boussole (SOS, alerte)
    private final Handler ui = new Handler(Looper.getMainLooper());

    // Boussole et position de la montre
    private SensorManager sensors;
    private LocationManager locs;
    private boolean listening = false;
    private long lastRefresh = 0;
    // Batterie : le GPS de l'écran Potes se coupe tout seul après 3 min (bouton pour le relancer).
    static final long GPS_MAX_MS = 3 * 60000;
    private long gpsStart = 0;
    private boolean gpsPaused = false;
    private final Runnable gpsTimeout = () -> {
        try { locs.removeUpdates(this); } catch (Exception ignored) { }
        gpsPaused = true;
        if (screen.equals("potes")) showPotes(focus);
    };
    private float azimuth = 0;
    private boolean hasAzimuth = false;
    private long lastArrowUpdate = 0;
    private Location myFix = null;
    private final List<Object[]> arrows = new ArrayList<>(); // { userId, ArrowView, TextView distance }
    private TextView posSource;

    // ---------- Cycle de vie ----------

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        api = new Api(this);
        data = api.cached();
        sensors = getSystemService(SensorManager.class);
        locs = getSystemService(LocationManager.class);
        scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.BLACK);
        scroll.setVerticalScrollBarEnabled(false);
        col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        // Écran rond : marges larges sur les côtés, et de quoi faire défiler le haut et le bas jusqu'au centre.
        int side = (int) (getResources().getDisplayMetrics().widthPixels * 0.12);
        col.setPadding(side, dp(28), side, dp(48));
        scroll.addView(col);
        setContentView(scroll);
        route(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        route(intent);
    }

    private void route(Intent intent) {
        if (!api.loggedIn()) { showLogin(); return; }
        String target = intent == null ? null : intent.getStringExtra("screen");
        if (intent != null && intent.getComponent() != null && intent.getComponent().getClassName().endsWith("TourneeRaccourci")) target = "tournee";
        if ("tournee".equals(target)) showTournee();
        else if ("messages".equals(target)) showMessages();
        else if ("potes".equals(target)) showPotes(null);
        else if ("jour".equals(target)) showJour();
        else showHome();
    }

    @Override
    protected void onResume() {
        super.onResume();
        ui.removeCallbacks(refreshLoop);
        // Pas de rechargement si le dernier date de moins de 20 s (aller-retour rapide dans l'appli).
        ui.postDelayed(refreshLoop, Math.max(0, 20000 - (System.currentTimeMillis() - lastRefresh)));
        Updater.check(this, false, () -> { if (screen.equals("home")) showHome(); });
        if (screen.equals("potes")) startListening();
    }

    @Override
    protected void onPause() {
        super.onPause();
        ui.removeCallbacks(refreshLoop);
        stopListening();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (!api.loggedIn() || screen.equals("home") || screen.equals("countdown")) super.onBackPressed();
        else showHome();
    }

    // Couronne / lunette tactile : fait défiler l'écran.
    @Override
    public boolean onGenericMotionEvent(MotionEvent ev) {
        if (ev.getAction() == MotionEvent.ACTION_SCROLL && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
            float delta = -ev.getAxisValue(MotionEvent.AXIS_SCROLL) * ViewConfiguration.get(this).getScaledVerticalScrollFactor();
            scroll.smoothScrollBy(0, Math.round(delta));
            return true;
        }
        return super.onGenericMotionEvent(ev);
    }

    private final Runnable refreshLoop = new Runnable() {
        @Override
        public void run() {
            // Batterie : mises à jour auto seulement sur les écrans qui affichent des données du serveur.
            boolean passive = screen.equals("home") || screen.equals("jour") || screen.equals("potes");
            if (passive) refresh(false);
            ui.postDelayed(this, screen.equals("home") ? 60000 : 30000);
        }
    };

    private void refresh(boolean loud) {
        if (!api.loggedIn()) return;
        lastRefresh = System.currentTimeMillis();
        api.montre((r, err) -> {
            if (r != null) {
                data = r;
                // On redessine seulement les écrans « passifs » (pas pendant une saisie ou un compte à rebours).
                if (screen.equals("home")) showHome();
                else if (screen.equals("jour")) showJour();
                else if (screen.equals("potes")) showPotes(focus);
            } else if (err != null) {
                if (!api.loggedIn()) showLogin();
                else if (loud) toast(err);
            }
        });
    }

    // ---------- Connexion ----------

    private void showLogin() {
        page("login", "🥃 Génépi Ops");
        col.addView(text("Qui es-tu ?", 15, GREY, false));
        TextView wait = text("Chargement…", 14, GREY, false);
        col.addView(wait);
        api.config((r, err) -> {
            col.removeView(wait);
            if (r == null) {
                col.addView(text(err == null ? "Serveur injoignable" : err, 14, RED, false));
                col.addView(button("Réessayer", CARD, v -> showLogin()));
                return;
            }
            JSONArray users = r.optJSONArray("users");
            for (int i = 0; users != null && i < users.length(); i++) {
                JSONObject u = users.optJSONObject(i);
                String label = (u.optString("emoji", "") + " " + u.optString("name")).trim();
                col.addView(button(label, CARD, v -> showCode(u.optString("id"), label)));
            }
        });
    }

    private void showCode(String user, String label) {
        page("code", label);
        col.addView(text("Ton code perso (le même que sur le téléphone)", 13, GREY, false));
        EditText code = new EditText(this);
        code.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        code.setSingleLine(true);
        code.setTextColor(Color.WHITE);
        code.setHint("code");
        code.setGravity(Gravity.CENTER);
        code.setImeOptions(EditorInfo.IME_ACTION_DONE);
        col.addView(code, lp());
        TextView status = text("", 13, RED, false);
        Runnable go = () -> {
            status.setTextColor(GREY);
            status.setText("Connexion…");
            api.login(user, code.getText().toString().trim(), (r, err) -> {
                if (r != null && api.loggedIn()) { vibrate(80); refresh(true); showHome(); }
                else { status.setTextColor(RED); status.setText(err == null ? "Raté" : err); }
            });
        };
        code.setOnEditorActionListener((v, id, ev) -> { go.run(); return true; });
        col.addView(button("Connexion", BLUE, v -> go.run()));
        col.addView(status);
        col.addView(text("3 codes faux = 15 min de blocage", 11, GREY, false));
        col.addView(button("‹ Retour", CARD, v -> showLogin()));
    }

    // ---------- Accueil ----------

    private void showHome() {
        page("home", "🥃 Génépi Ops");
        stopListening();
        focus = null;
        if (data == null) col.addView(text("Pas encore de nouvelles du serveur", 12, GREY, false));
        else {
            // Bandeaux d'urgence : SOS et alertes d'immobilité des autres.
            JSONArray sos = data.optJSONArray("sos");
            for (int i = 0; sos != null && i < sos.length(); i++) {
                JSONObject s = sos.optJSONObject(i);
                if (s.optString("user").equals(api.me())) continue;
                String u = s.optString("user");
                col.addView(button("🆘 SOS " + nameOf(u) + "\n" + ago(s.optLong("ts")) + " · touche pour le trouver", RED, v -> showPotes(u)));
            }
            JSONArray al = data.optJSONArray("alerts");
            for (int i = 0; al != null && i < al.length(); i++) {
                JSONObject a = al.optJSONObject(i);
                String u = a.optString("user");
                if (u.equals(api.me())) continue;
                col.addView(button("⚠️ " + nameOf(u) + " ne bouge plus\ntouche pour le trouver", ORANGE, v -> showPotes(u)));
            }
            JSONObject rdv = nextRdv();
            if (rdv != null) col.addView(text("📍 RDV " + rdv.optString("place") + " à " + rdv.optString("time"), 14, BLUE, true));
        }
        TextView t = button("🥃 Tournée !", GENEPI, v -> showTournee());
        t.setTextColor(Color.BLACK);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        col.addView(t);
        col.addView(button("💬 Messages", CARD, v -> showMessages()));
        col.addView(button("🧭 Potes", CARD, v -> showPotes(null)));
        col.addView(button("☀️ Le jour", CARD, v -> showJour()));
        col.addView(button("🆘 SOS", RED, v -> showSos()));
        JSONObject upd = Updater.available(this);
        if (upd != null) col.addView(button("⬆️ Montre " + upd.optString("version") + " dispo\ntouche pour installer", BLUE, v -> showUpdate()));
        JSONObject last = lastMsg();
        if (last != null) col.addView(text("💬 " + nameOf(last.optString("by")) + " : " + last.optString("text") + " · " + ago(last.optLong("ts")), 12, GREY, false));
        int pending = api.pending();
        if (pending > 0) col.addView(text("⏳ " + pending + " envoi" + (pending > 1 ? "s" : "") + " en attente de réseau", 12, ORANGE, false));
        TextView ver = text("Montre " + BuildConfig.MONTRE_VERSION + " alpha · " + nameOf(api.me()) + "\n(touche pour chercher une mise à jour)", 11, GREY, false);
        ver.setOnClickListener(v -> showUpdate());
        col.addView(ver);
        TextView out = button("Déconnexion (appui long)", Color.rgb(20, 20, 20), v -> toast("Appui long pour te déconnecter"));
        out.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        out.setOnLongClickListener(v -> { api.logout(); data = null; showLogin(); return true; });
        col.addView(out);
    }

    // ---------- Mise à jour ----------

    private void showUpdate() {
        page("update", "⬆️ Mise à jour");
        JSONObject u = Updater.available(this);
        TextView status = text("", 13, GREY, false);
        if (u == null) {
            col.addView(text("Montre " + BuildConfig.MONTRE_VERSION, 14, Color.WHITE, false));
            status.setText("Recherche…");
            col.addView(status);
            Updater.check(this, true, () -> { if (screen.equals("update")) showUpdate(); });
            ui.postDelayed(() -> { if (screen.equals("update") && Updater.available(this) == null) status.setText("Tu as la dernière version 👍"); }, 6000);
        } else {
            String url = u.optString("url");
            col.addView(text("Montre " + BuildConfig.MONTRE_VERSION + " → " + u.optString("version"), 15, Color.WHITE, true));
            col.addView(status);
            final boolean[] busy = { false };
            col.addView(button("Installer", BLUE, v -> {
                if (busy[0]) return;
                busy[0] = true;
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                Updater.install(this, url, (msg, done, failed) -> {
                    status.setTextColor(failed ? RED : GREY);
                    status.setText(msg);
                    if (done) { busy[0] = false; getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }
                });
            }));
            col.addView(text("La montre peut demander d'autoriser l'installation (une fois), puis de confirmer.", 11, GREY, false));
        }
        col.addView(button("‹ Retour", CARD, v -> showHome()));
    }

    // ---------- Tournée ----------

    private void showTournee() {
        page("tournee", "Tournée de quoi ?");
        for (String[] k : KINDS) {
            TextView b = button(k[1] + " " + k[2], k[0].equals("genepi") ? GENEPI : CARD, v -> showTourneeConfirm(k));
            if (k[0].equals("genepi")) { b.setTextColor(Color.BLACK); b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20); }
            col.addView(b);
        }
        col.addView(button("‹ Retour", CARD, v -> showHome()));
    }

    private void showTourneeConfirm(String[] kind) {
        page("tournee", kind[1] + " Tournée de " + kind[2]);
        List<String> who = present();
        StringBuilder names = new StringBuilder();
        for (String u : who) names.append(names.length() > 0 ? ", " : "").append(nameOf(u));
        col.addView(text("Pour " + who.size() + " : " + names, 14, Color.WHITE, false));
        col.addView(text("C'est toi qui raques 💸", 14, GENEPI, true));
        col.addView(text("Les téléphones lancent le compte à rebours et la photo.", 11, GREY, false));
        TextView go = button("🚀 Go !", GENEPI, v -> launchTournee(kind, who));
        go.setTextColor(Color.BLACK);
        go.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        col.addView(go);
        col.addView(button("‹ Retour", CARD, v -> showTournee()));
    }

    private void launchTournee(String[] kind, List<String> who) {
        try {
            long now = Api.serverNow();
            JSONObject shots = new JSONObject();
            JSONArray forList = new JSONArray();
            for (String u : who) { shots.put(u, 1); forList.put(u); }
            JSONObject d = new JSONObject()
                .put("id", Api.uid()).put("by", api.me()).put("kind", kind[0]).put("payer", api.me())
                .put("for", forList).put("cam", "user").put("shots", shots).put("price", 0)
                .put("at", now + 7000).put("ts", now).put("date", parisDate(now));
            final long at = now + 7000;
            api.op("tournee.start", d, (r, err) -> { if (err != null) toast(err + " : la tournée partira dès que ça capte"); });
            showCountdown(at, kind);
        } catch (Exception e) {
            toast(e.getMessage());
        }
    }

    private void showCountdown(long at, String[] kind) {
        page("countdown", null);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        TextView big = text("", 72, GENEPI, true);
        TextView cap = text(kind[1] + " Tournée de " + kind[2] + "\npayée par " + nameOf(api.me()), 14, Color.WHITE, false);
        col.addView(text(" ", 20, Color.BLACK, false));
        col.addView(big);
        col.addView(cap);
        final int[] shown = { -1 };
        Runnable tick = new Runnable() {
            @Override
            public void run() {
                if (!screen.equals("countdown")) return;
                long left = at - Api.serverNow();
                if (left <= 0) {
                    big.setTextSize(TypedValue.COMPLEX_UNIT_SP, 34);
                    big.setText("SANTÉ ! " + kind[1]);
                    vibrate(new long[] { 0, 400, 150, 400, 150, 600 });
                    ui.postDelayed(() -> {
                        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        if (screen.equals("countdown")) showHome();
                    }, 5000);
                    return;
                }
                int s = (int) Math.ceil(left / 1000.0);
                if (s != shown[0]) { shown[0] = s; big.setText(String.valueOf(s)); vibrate(s <= 3 ? 120 : 50); }
                ui.postDelayed(this, 100);
            }
        };
        ui.post(tick);
    }

    // ---------- Messages rapides ----------

    private void showMessages() {
        page("messages", "💬 À la bande");
        for (String m : MESSAGES) col.addView(button(m, CARD, v -> sendMsg(m)));
        JSONArray msgs = data == null ? null : data.optJSONArray("msgs");
        if (msgs != null && msgs.length() > 0) {
            col.addView(text("Derniers messages", 12, GREY, true));
            for (int i = msgs.length() - 1; i >= 0; i--) {
                JSONObject m = msgs.optJSONObject(i);
                col.addView(text(nameOf(m.optString("by")) + " : " + m.optString("text") + " · " + ago(m.optLong("ts")), 12, Color.WHITE, false));
            }
        }
        col.addView(button("‹ Retour", CARD, v -> showHome()));
    }

    private void sendMsg(String text) {
        try {
            long now = Api.serverNow();
            api.op("msg.add", new JSONObject().put("id", Api.uid()).put("by", api.me()).put("text", text).put("ts", now), (r, err) -> {
                if (err != null) toast(err + " : envoi dès que ça capte");
                else refresh(false);
            });
            vibrate(60);
            toast("Envoyé 👍");
            showHome();
        } catch (Exception e) {
            toast(e.getMessage());
        }
    }

    // ---------- Boussole vers les potes ----------

    private void showPotes(String focusUser) {
        boolean same = screen.equals("potes");
        int y = scroll.getScrollY();
        if (!same) { gpsPaused = false; gpsStart = 0; }
        focus = focusUser;
        page("potes", "🧭 Les potes");
        posSource = text("", 11, GREY, false);
        col.addView(posSource);
        if (gpsPaused) col.addView(button("📡 Relancer le GPS", CARD, v -> {
            gpsPaused = false;
            gpsStart = 0;
            stopListening();
            showPotes(focus);
        }));
        arrows.clear();
        List<String> order = new ArrayList<>();
        if (focus != null) order.add(focus);
        JSONArray users = data == null ? null : data.optJSONArray("users");
        for (int i = 0; users != null && i < users.length(); i++) {
            String id = users.optJSONObject(i).optString("id");
            if (!id.equals(api.me()) && !order.contains(id)) order.add(id);
        }
        if (order.isEmpty()) col.addView(text("Personne en vue", 14, GREY, false));
        for (String u : order) {
            JSONObject sosOf = sosOf(u), alertOf = alertOf(u);
            int color = sosOf != null ? RED : alertOf != null ? ORANGE : BLUE;
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(4), dp(6), dp(4), dp(6));
            ArrowView arrow = new ArrowView(this, color);
            row.addView(arrow, new LinearLayout.LayoutParams(dp(52), dp(52)));
            LinearLayout texts = new LinearLayout(this);
            texts.setOrientation(LinearLayout.VERTICAL);
            texts.setPadding(dp(10), 0, 0, 0);
            TextView name = new TextView(this);
            name.setText((sosOf != null ? "🆘 " : alertOf != null ? "⚠️ " : "") + emojiOf(u) + " " + nameOf(u));
            name.setTextColor(Color.WHITE);
            name.setTypeface(Typeface.DEFAULT_BOLD);
            name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            TextView dist = new TextView(this);
            dist.setTextColor(GREY);
            dist.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            texts.addView(name);
            texts.addView(dist);
            row.addView(texts);
            col.addView(row, lp());
            arrows.add(new Object[] { u, arrow, dist });
            if (sosOf != null) col.addView(button("✅ Vu, j'arrive", RED, v -> ack("sos.ack", sosOf.optString("id"))));
            else if (alertOf != null) col.addView(button("✅ Vu", ORANGE, v -> ack("alert.ack", alertOf.optString("id"))));
        }
        col.addView(button("‹ Retour", CARD, v -> showHome()));
        if (same) scroll.post(() -> scroll.scrollTo(0, y));
        startListening();
        updateArrows();
    }

    private void ack(String type, String id) {
        try {
            api.op(type, new JSONObject().put("id", id).put("by", api.me()), (r, err) -> refresh(false));
            vibrate(60);
            toast("Les potes savent que tu as vu");
        } catch (Exception e) {
            toast(e.getMessage());
        }
    }

    /** Ma position : GPS de la montre s'il est frais, sinon la dernière position envoyée par mon téléphone. */
    private double[] myPos() {
        if (myFix != null && System.currentTimeMillis() - myFix.getTime() < 3 * 60000) {
            if (posSource != null) posSource.setText("📍 GPS de la montre");
            return new double[] { myFix.getLatitude(), myFix.getLongitude(), myFix.hasAltitude() ? myFix.getAltitude() : Double.NaN };
        }
        JSONObject p = posOf(api.me());
        if (p != null) {
            if (posSource != null) posSource.setText("📍 Position du tél (" + ago(p.optLong("ts")) + "), GPS montre " + (gpsPaused ? "en pause" : "en recherche…"));
            return new double[] { p.optDouble("lat"), p.optDouble("lon"), p.optDouble("alt", Double.NaN) };
        }
        if (posSource != null) posSource.setText(gpsPaused ? "📍 GPS de la montre en pause" : "📍 GPS en recherche…");
        return null;
    }

    private void updateArrows() {
        double[] me = myPos();
        for (Object[] a : arrows) {
            String u = (String) a[0];
            ArrowView arrow = (ArrowView) a[1];
            TextView dist = (TextView) a[2];
            JSONObject p = posOf(u);
            if (p == null) { arrow.set(0, false); dist.setText("Position inconnue"); continue; }
            String age = ago(p.optLong("ts"));
            if (me == null) { arrow.set(0, false); dist.setText(age); continue; }
            float[] res = new float[2];
            Location.distanceBetween(me[0], me[1], p.optDouble("lat"), p.optDouble("lon"), res);
            float bearing = res[1];
            arrow.set(hasAzimuth ? bearing - azimuth : bearing, true);
            String line = formatDist(res[0]);
            double alt = p.optDouble("alt", Double.NaN);
            if (!Double.isNaN(alt) && !Double.isNaN(me[2]) && alt != 0) {
                long dz = Math.round(alt - me[2]);
                if (Math.abs(dz) >= 20) line += dz > 0 ? " · ↑ " + dz + " m" : " · ↓ " + (-dz) + " m";
            }
            dist.setText(line + "\n" + age + (hasAzimuth ? "" : " · nord en haut"));
        }
    }

    // ---------- Le jour ----------

    private void showJour() {
        int y = screen.equals("jour") ? scroll.getScrollY() : 0;
        page("jour", "☀️ Le jour");
        if (data == null) { col.addView(text("Pas encore de données", 13, GREY, false)); col.addView(button("‹ Retour", CARD, v -> showHome())); return; }
        JSONObject sched = data.optJSONObject("schedule");
        if (sched != null && sched.has("gondolaUp")) {
            String up = sched.optString("gondolaUp");
            long left = minutesUntil(up);
            int color = left > 60 ? GREEN : left >= 20 ? ORANGE : RED;
            col.addView(text("🚡 Dernière montée " + up.replace(":", " h "), 13, GREY, false));
            col.addView(text(left < 0 ? "Fermé, place au génépi 🥃" : left >= 60 ? "dans " + (left / 60) + " h " + String.format(Locale.FRANCE, "%02d", left % 60) : "dans " + left + " min", 24, left < 0 ? GREY : color, true));
            col.addView(text("Remontées " + sched.optString("open").replace(":", " h ") + " – " + sched.optString("close").replace(":", " h ")
                + " · dernière descente " + sched.optString("gondolaDown").replace(":", " h "), 11, GREY, false));
        } else col.addView(text("🚡 Hors saison", 14, GREY, false));
        JSONObject lifts = data.optJSONObject("lifts");
        if (lifts != null && lifts.optInt("total") > 0) col.addView(text("Remontées ouvertes : " + lifts.optInt("open") + "/" + lifts.optInt("total"), 13, Color.WHITE, false));
        JSONObject m = data.optJSONObject("meteo");
        if (m != null) {
            JSONObject haut = m.optJSONObject("haut"), bas = m.optJSONObject("bas"), day = m.optJSONObject("day");
            if (haut != null) col.addView(text("⛰️ En haut : " + deg(haut.optDouble("t")) + " " + haut.optString("sky") + "\nvent " + Math.round(haut.optDouble("wind", 0)) + " km/h", 14, Color.WHITE, false));
            if (bas != null) col.addView(text("🏘️ En bas : " + deg(bas.optDouble("t")) + " " + bas.optString("sky"), 14, Color.WHITE, false));
            if (day != null) {
                double fresh = day.optDouble("snowfallHaut", 0);
                col.addView(text("Aujourd'hui : " + deg(day.optDouble("tminHaut")) + " / " + deg(day.optDouble("tmaxHaut")) + " en haut"
                    + (fresh > 0 ? "\n❄️ " + Math.round(fresh) + " cm de fraîche" : ""), 13, GREY, false));
            }
            if (m.has("iso0") && !m.isNull("iso0")) col.addView(text("Iso 0 °C : " + Math.round(m.optDouble("iso0")) + " m", 12, GREY, false));
        }
        if (data.has("risk") && !data.isNull("risk")) col.addView(text("⚠️ Risque avalanche : " + data.optString("risk") + "/5", 14, ORANGE, true));
        JSONArray rdvs = data.optJSONArray("rdvs");
        for (int i = 0; rdvs != null && i < rdvs.length(); i++) {
            JSONObject r = rdvs.optJSONObject(i);
            col.addView(text("📍 RDV " + r.optString("place") + " à " + r.optString("time") + " (" + nameOf(r.optString("by")) + ")", 13, BLUE, false));
        }
        col.addView(text("Tournées du séjour : " + data.optInt("tournees"), 12, GENEPI, false));
        col.addView(button("‹ Retour", CARD, v -> showHome()));
        if (y > 0) scroll.post(() -> scroll.scrollTo(0, y));
    }

    // ---------- SOS ----------

    private void showSos() {
        page("sos", "🆘 SOS");
        col.addView(text("Prévient toute la bande avec ta position.", 13, Color.WHITE, false));
        TextView b = button("MAINTIENS\npour envoyer", RED, v -> toast("Maintiens le bouton appuyé"));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        b.setOnLongClickListener(v -> { sendSos(); return true; });
        col.addView(b);
        col.addView(text("Urgences : 112 · Pisteurs : demande au télésiège", 11, GREY, false));
        col.addView(button("‹ Retour", CARD, v -> showHome()));
    }

    private void sendSos() {
        try {
            lastKnown(); // batterie : pas de GPS allumé en avance, on prend la dernière position connue
            long ts = Api.serverNow();
            double[] p = myPos();
            JSONObject d = new JSONObject().put("id", "sos-" + ts).put("user", api.me()).put("ts", ts);
            d.put("lat", p == null ? JSONObject.NULL : p[0]).put("lon", p == null ? JSONObject.NULL : p[1]);
            api.op("sos.add", d, (r, err) -> { if (err != null) toast(err + " : le SOS part dès que ça capte. Appelle le 112 si besoin."); });
            vibrate(new long[] { 0, 300, 100, 300 });
            page("sos", "🆘 SOS envoyé");
            col.addView(text(p == null ? "Envoyé, mais sans position (GPS pas encore prêt)." : "Les potes voient ta position.", 14, Color.WHITE, false));
            col.addView(text("Urgences : 112", 18, RED, true));
            col.addView(button("‹ Accueil", CARD, v -> showHome()));
        } catch (Exception e) {
            toast(e.getMessage());
        }
    }

    // ---------- Capteurs ----------

    @SuppressLint("MissingPermission") // vérifiée juste au-dessus
    private void startListening() {
        if (listening) return;
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, 1);
        } else if (!gpsPaused) {
            try {
                lastKnown();
                String provider = locs.getAllProviders().contains("fused") ? "fused" : LocationManager.GPS_PROVIDER;
                if (Build.VERSION.SDK_INT >= 31) {
                    // Batterie : un point toutes les 10 s, précision « équilibrée » (Wi-Fi / réseau d'abord, GPS si besoin).
                    LocationRequest req = new LocationRequest.Builder(10000)
                        .setQuality(LocationRequest.QUALITY_BALANCED_POWER_ACCURACY)
                        .setMinUpdateIntervalMillis(10000)
                        .build();
                    locs.requestLocationUpdates(provider, req, getMainExecutor(), this);
                } else {
                    locs.requestLocationUpdates(provider, 10000, 0, this, Looper.getMainLooper());
                }
                if (gpsStart == 0) gpsStart = System.currentTimeMillis();
                ui.removeCallbacks(gpsTimeout);
                ui.postDelayed(gpsTimeout, Math.max(0, gpsStart + GPS_MAX_MS - System.currentTimeMillis()));
            } catch (Exception ignored) {
            }
        }
        // Boussole : ~5 mesures par seconde, ça reste fluide.
        Sensor rot = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rot != null) sensors.registerListener(this, rot, 200000);
        listening = true;
    }

    /** Dernière position connue par Android (gratuit en batterie), si plus récente que la nôtre. */
    @SuppressLint("MissingPermission")
    private void lastKnown() {
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) return;
        for (String prov : locs.getAllProviders()) {
            try {
                Location l = locs.getLastKnownLocation(prov);
                if (l != null && (myFix == null || l.getTime() > myFix.getTime())) myFix = l;
            } catch (Exception ignored) {
            }
        }
    }

    private void stopListening() {
        if (!listening) return;
        ui.removeCallbacks(gpsTimeout);
        try { locs.removeUpdates(this); } catch (Exception ignored) { }
        sensors.unregisterListener(this);
        listening = false;
        hasAzimuth = false;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED && screen.equals("potes")) {
            stopListening();
            startListening();
        }
    }

    @Override
    public void onLocationChanged(Location l) {
        myFix = l;
        if (screen.equals("potes")) updateArrows();
    }

    @Override
    public void onProviderEnabled(String p) { }

    @Override
    public void onProviderDisabled(String p) { }

    @Override
    public void onStatusChanged(String p, int s, Bundle b) { }

    private final float[] rotM = new float[9], orient = new float[3];

    @Override
    public void onSensorChanged(SensorEvent e) {
        SensorManager.getRotationMatrixFromVector(rotM, e.values);
        SensorManager.getOrientation(rotM, orient);
        float a = (float) Math.toDegrees(orient[0]);
        if (!hasAzimuth) azimuth = a;
        else {
            float diff = ((a - azimuth + 540) % 360) - 180; // lissage, en gérant le passage 359° -> 0°
            azimuth = (azimuth + diff * 0.25f + 360) % 360;
        }
        hasAzimuth = true;
        long now = System.currentTimeMillis();
        if (screen.equals("potes") && now - lastArrowUpdate > 100) { lastArrowUpdate = now; updateArrows(); }
    }

    @Override
    public void onAccuracyChanged(Sensor s, int a) { }

    // ---------- Données ----------

    private JSONObject userOf(String id) {
        JSONArray users = data == null ? null : data.optJSONArray("users");
        for (int i = 0; users != null && i < users.length(); i++) if (users.optJSONObject(i).optString("id").equals(id)) return users.optJSONObject(i);
        return null;
    }

    private String nameOf(String id) { JSONObject u = userOf(id); return u == null ? String.valueOf(id) : u.optString("name", id); }
    private String emojiOf(String id) { JSONObject u = userOf(id); return u == null ? "" : u.optString("emoji", ""); }

    private JSONObject posOf(String id) {
        JSONObject ps = data == null ? null : data.optJSONObject("positions");
        return ps == null ? null : ps.optJSONObject(id);
    }

    private JSONObject sosOf(String id) { return firstOf("sos", "user", id); }
    private JSONObject alertOf(String id) { return firstOf("alerts", "user", id); }

    private JSONObject firstOf(String list, String key, String id) {
        JSONArray a = data == null ? null : data.optJSONArray(list);
        for (int i = 0; a != null && i < a.length(); i++) if (a.optJSONObject(i).optString(key).equals(id)) return a.optJSONObject(i);
        return null;
    }

    private List<String> present() {
        List<String> out = new ArrayList<>();
        JSONArray p = data == null ? null : data.optJSONArray("present");
        for (int i = 0; p != null && i < p.length(); i++) out.add(p.optString(i));
        if (out.isEmpty()) {
            JSONArray users = data == null ? null : data.optJSONArray("users");
            for (int i = 0; users != null && i < users.length(); i++) out.add(users.optJSONObject(i).optString("id"));
        }
        if (out.isEmpty()) out.add(api.me());
        return out;
    }

    private JSONObject nextRdv() {
        JSONArray r = data == null ? null : data.optJSONArray("rdvs");
        JSONObject best = null;
        long now = Api.serverNow();
        for (int i = 0; r != null && i < r.length(); i++) {
            JSONObject x = r.optJSONObject(i);
            if (x.optLong("until") > now - 10 * 60000 && (best == null || x.optLong("until") < best.optLong("until"))) best = x;
        }
        return best;
    }

    private JSONObject lastMsg() {
        JSONArray m = data == null ? null : data.optJSONArray("msgs");
        if (m == null || m.length() == 0) return null;
        JSONObject last = m.optJSONObject(m.length() - 1);
        return Api.serverNow() - last.optLong("ts") < 3 * 3600000L ? last : null;
    }

    // ---------- Petits utilitaires ----------

    private static String parisDate(long ts) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.FRANCE);
        f.setTimeZone(TimeZone.getTimeZone("Europe/Paris"));
        return f.format(new Date(ts));
    }

    /** Minutes avant une heure « HH:MM » de Paris aujourd'hui (négatif si passée). */
    private static long minutesUntil(String hhmm) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("HH:mm", Locale.FRANCE);
            f.setTimeZone(TimeZone.getTimeZone("Europe/Paris"));
            String[] now = f.format(new Date(Api.serverNow())).split(":");
            String[] t = hhmm.split(":");
            return (Integer.parseInt(t[0]) * 60L + Integer.parseInt(t[1])) - (Integer.parseInt(now[0]) * 60L + Integer.parseInt(now[1]));
        } catch (Exception e) {
            return -1;
        }
    }

    private static String ago(long ts) {
        if (ts <= 0) return "";
        long min = (Api.serverNow() - ts) / 60000;
        if (min < 1) return "à l'instant";
        if (min < 60) return "il y a " + min + " min";
        return "il y a " + (min / 60) + " h " + String.format(Locale.FRANCE, "%02d", min % 60);
    }

    private static String formatDist(float m) {
        if (m < 1000) return Math.round(m) + " m";
        return String.format(Locale.FRANCE, "%.1f km", m / 1000f);
    }

    private static String deg(double t) { return Double.isNaN(t) ? "?" : Math.round(t) + "°"; }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private LinearLayout.LayoutParams lp() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(4);
        p.bottomMargin = dp(4);
        return p;
    }

    private void page(String name, String title) {
        if (!name.equals("countdown")) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (!name.equals("potes")) stopListening();
        boolean changed = !name.equals(screen);
        screen = name;
        col.removeAllViews();
        arrows.clear();
        posSource = null;
        if (title != null) col.addView(text(title, 17, Color.WHITE, true));
        if (changed) scroll.scrollTo(0, 0);
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setLayoutParams(lp());
        return t;
    }

    private TextView button(String s, int bg, View.OnClickListener onClick) {
        TextView t = text(s, 15, Color.WHITE, true);
        GradientDrawable d = new GradientDrawable();
        d.setColor(bg);
        d.setCornerRadius(dp(24));
        t.setBackground(d);
        t.setPadding(dp(12), dp(10), dp(12), dp(10));
        t.setMinHeight(dp(48));
        t.setOnClickListener(onClick);
        t.setClickable(true);
        return t;
    }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_SHORT).show(); }

    private void vibrate(long ms) { vibrate(new long[] { 0, ms }); }

    private void vibrate(long[] pattern) {
        try {
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null) v.vibrate(VibrationEffect.createWaveform(pattern, -1));
        } catch (Exception ignored) {
        }
    }
}
