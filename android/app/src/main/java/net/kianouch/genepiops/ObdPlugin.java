package net.kianouch.genepiops;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Adaptateur OBD ELM327 en Bluetooth, classique (SPP) ou BLE.
 * Lecture seule : seules les commandes de ALLOWED partent vers la voiture. Rien pour effacer les défauts (mode 04),
 * commander un organe ou écrire dans un calculateur, et pas de lecture du numéro de série du véhicule (0902).
 */
@SuppressLint("MissingPermission") // droits demandés par withPermission() avant chaque accès
@SuppressWarnings("deprecation") // anciennes méthodes GATT : les seules valables d'Android 8 à aujourd'hui
@CapacitorPlugin(
    name = "Obd",
    permissions = @Permission(alias = "bt", strings = { Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN })
)
public class ObdPlugin extends Plugin {

    private static final Pattern ALLOWED = Pattern.compile("AT(Z|E0|L0|S0|H0|AT1|SP0|DPN|I|RV)|01[0-9A-F]{2}|09(00|1[6-9A-B])");
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805F9B34FB");
    private static final int SCAN_MS = 6000;

    private interface Link {
        void write(byte[] b) throws Exception;
        /** Octet suivant, ou -1 si rien n'est arrivé avant l'échéance. */
        int read(long deadline) throws Exception;
        void close();
    }

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile Link link;
    private volatile int session = 0; // change à chaque déconnexion : une connexion en cours s'annule

    // ---------- Droits ----------
    private boolean withPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("bt") == PermissionState.GRANTED) return true;
        requestPermissionForAlias("bt", call, "btPermission");
        return false;
    }

    @PermissionCallback
    private void btPermission(PluginCall call) {
        if (getPermissionState("bt") != PermissionState.GRANTED) { call.reject("Bluetooth non autorisé (réglages Android de l'appli)", "PERMISSION"); return; }
        if ("connect".equals(call.getMethodName())) connect(call); else list(call);
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    private static JSObject json(BluetoothDevice d, boolean paired) {
        JSObject o = new JSObject();
        o.put("name", d.getName());
        o.put("address", d.getAddress());
        o.put("ble", d.getType() == BluetoothDevice.DEVICE_TYPE_LE);
        o.put("paired", paired);
        return o;
    }

    // ---------- Recherche : appareils déjà associés, puis BLE à portée ----------
    @PluginMethod
    public void list(PluginCall call) {
        if (!withPermission(call)) return;
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { call.reject("Bluetooth coupé", "BT_OFF"); return; }
        final Map<String, JSObject> found = new LinkedHashMap<>();
        for (BluetoothDevice d : a.getBondedDevices()) if (d.getName() != null) found.put(d.getAddress(), json(d, true));
        final Runnable done = () -> {
            JSArray arr = new JSArray();
            synchronized (found) { for (JSObject o : found.values()) arr.put(o); }
            JSObject r = new JSObject();
            r.put("devices", arr);
            call.resolve(r);
        };
        final BluetoothLeScanner scanner = a.getBluetoothLeScanner();
        if (scanner == null) { done.run(); return; }
        final ScanCallback cb = new ScanCallback() {
            @Override
            public void onScanResult(int type, ScanResult res) {
                BluetoothDevice d = res.getDevice();
                if (d.getName() == null) return;
                synchronized (found) { if (!found.containsKey(d.getAddress())) found.put(d.getAddress(), json(d, false)); }
            }
        };
        try { scanner.startScan(cb); } catch (Exception e) { done.run(); return; }
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            try { scanner.stopScan(cb); } catch (Exception ignored) {}
            done.run();
        }, SCAN_MS);
    }

    // ---------- Connexion ----------
    @PluginMethod
    public void connect(PluginCall call) {
        if (!withPermission(call)) return;
        final String address = call.getString("address");
        final boolean ble = Boolean.TRUE.equals(call.getBoolean("ble", false));
        final BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { call.reject("Bluetooth coupé", "BT_OFF"); return; }
        if (!BluetoothAdapter.checkBluetoothAddress(address)) { call.reject("adresse Bluetooth invalide"); return; }
        closeLink();
        final int mine = session;
        io.execute(() -> {
            Link l = null;
            try {
                if (mine != session) throw new IOException("connexion annulée");
                BluetoothDevice d = a.getRemoteDevice(address);
                l = ble ? new BleLink(getContext(), d) : new SppLink(d);
                if (mine != session) throw new IOException("connexion annulée");
                link = l;
                call.resolve();
            } catch (Exception e) {
                if (l != null) l.close();
                call.reject(message(e));
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        closeLink();
        call.resolve();
    }

    private void closeLink() {
        session++;
        Link l = link;
        link = null;
        if (l != null) l.close();
    }

    // ---------- Une commande, une réponse (jusqu'au « > » de l'ELM327) ----------
    // wait : pause avant l'envoi. Elle est faite ici et pas en JS, dont les minuteries ralentissent en arrière-plan.
    @PluginMethod
    public void send(PluginCall call) {
        final String cmd = call.getString("cmd", "");
        final int timeout = call.getInt("timeout", 3000);
        final int wait = call.getInt("wait", 0);
        if (!ALLOWED.matcher(cmd).matches()) { call.reject("commande OBD refusée (lecture seule)", "READ_ONLY"); return; }
        io.execute(() -> {
            try {
                if (wait > 0) Thread.sleep(wait);
                Link l = link;
                if (l == null) throw new IOException("adaptateur déconnecté");
                while (l.read(0) >= 0) { /* restes d'une réponse arrivée trop tard */ }
                l.write((cmd + "\r").getBytes(StandardCharsets.US_ASCII));
                long deadline = System.currentTimeMillis() + timeout;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                int c;
                while ((c = l.read(deadline)) >= 0 && c != '>') if (c != 0) out.write(c);
                if (c < 0) throw new IOException("pas de réponse de l'adaptateur");
                JSObject r = new JSObject();
                r.put("data", out.toString("US-ASCII"));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(message(e));
            }
        });
    }

    // Écran allumé tant que le mode voiture est affiché.
    @PluginMethod
    public void keepAwake(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        closeLink();
        io.shutdownNow();
    }

    private static String message(Exception e) { return e.getMessage() != null ? e.getMessage() : e.toString(); }

    // ---------- Bluetooth classique ----------
    private static class SppLink implements Link {
        private final BluetoothSocket socket;
        private final InputStream in;

        SppLink(BluetoothDevice d) throws IOException {
            BluetoothSocket s = d.createRfcommSocketToServiceRecord(SPP);
            try {
                s.connect();
            } catch (IOException first) { // beaucoup de clones ELM327 n'acceptent que le mode non chiffré
                s.close();
                s = d.createInsecureRfcommSocketToServiceRecord(SPP);
                try { s.connect(); } catch (IOException e) { s.close(); throw e; }
            }
            socket = s;
            in = s.getInputStream();
        }

        @Override public void write(byte[] b) throws IOException { socket.getOutputStream().write(b); }

        @Override public int read(long deadline) throws Exception {
            while (in.available() <= 0) {
                if (System.currentTimeMillis() >= deadline) return -1;
                Thread.sleep(5);
            }
            return in.read();
        }

        @Override public void close() { try { socket.close(); } catch (IOException ignored) {} }
    }

    // ---------- Bluetooth basse consommation ----------
    // Les adaptateurs BLE n'ont pas de service standard (FFF0, FFE0, 18F0…) : on prend le premier service qui a
    // une caractéristique qui notifie et une où écrire.
    private static class BleLink extends BluetoothGattCallback implements Link {
        private final LinkedBlockingQueue<Byte> rx = new LinkedBlockingQueue<>();
        private final CountDownLatch ready = new CountDownLatch(1);
        private final BluetoothGatt gatt;
        private volatile BluetoothGattCharacteristic tx;
        private volatile String error;

        BleLink(Context ctx, BluetoothDevice d) throws Exception {
            gatt = d.connectGatt(ctx, false, this, BluetoothDevice.TRANSPORT_LE);
            if (gatt == null) throw new IOException("connexion BLE impossible");
            boolean ok;
            try { ok = ready.await(15, TimeUnit.SECONDS); } catch (InterruptedException e) { close(); throw e; }
            if (!ok || error != null) { close(); throw new IOException(error != null ? error : "l'adaptateur ne répond pas"); }
        }

        private void fail(String msg) { error = msg; ready.countDown(); }

        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
            if (state == BluetoothProfile.STATE_CONNECTED) g.discoverServices();
            else if (state == BluetoothProfile.STATE_DISCONNECTED) fail("adaptateur déconnecté");
        }

        @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
            for (BluetoothGattService s : g.getServices()) {
                if (s.getUuid().toString().startsWith("000018") && !s.getUuid().toString().startsWith("000018f0")) continue; // services standard
                BluetoothGattCharacteristic notify = null, write = null;
                for (BluetoothGattCharacteristic c : s.getCharacteristics()) {
                    int p = c.getProperties();
                    boolean n = (p & (BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE)) != 0;
                    boolean w = (p & (BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0;
                    if (n && notify == null) notify = c;
                    if (w && (write == null || write == notify)) write = c;
                }
                if (notify == null || write == null) continue;
                tx = write;
                g.setCharacteristicNotification(notify, true);
                BluetoothGattDescriptor d = notify.getDescriptor(CCCD);
                if (d == null) { ready.countDown(); return; }
                boolean indicate = (notify.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) == 0;
                d.setValue(indicate ? BluetoothGattDescriptor.ENABLE_INDICATION_VALUE : BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                if (!g.writeDescriptor(d)) fail("notifications BLE refusées");
                return;
            }
            fail("ce n'est pas un adaptateur OBD");
        }

        @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) ready.countDown(); else fail("notifications BLE refusées");
        }

        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            byte[] v = c.getValue();
            if (v != null) for (byte b : v) rx.add(b);
        }

        @Override public void write(byte[] b) throws IOException { // 7 octets au plus : tient dans un paquet
            if (error != null) throw new IOException(error);
            boolean noResp = (tx.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE) == 0;
            tx.setWriteType(noResp ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
            tx.setValue(b);
            if (!gatt.writeCharacteristic(tx)) throw new IOException("envoi BLE refusé");
        }

        @Override public int read(long deadline) throws Exception {
            Byte b = rx.poll(Math.max(0, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS);
            if (b == null && error != null) throw new IOException(error);
            return b == null ? -1 : b & 0xFF;
        }

        @Override public void close() { gatt.disconnect(); gatt.close(); }
    }
}
