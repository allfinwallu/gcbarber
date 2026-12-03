package com.gcbarber.kasir;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Foreground Service permanen: menjaga proses tetap hidup + mendengarkan Supabase Realtime
 * (tabel qris_masuk) dan membacakan pembayaran QRIS meski layar mati.
 */
public class QrisForegroundService extends Service {
    private static final String TAG = "GcQris";
    private static final String CHANNEL_ID = "gcbarber_siaga";
    private static final int NOTIF_ID = 7731;

    // Dari web app di dalam APK
    private static final String SUPABASE_REF = "vezwrqepspisxeinyffi";
    private static final String SUPABASE_KEY = "sb_publishable_A52DUTcMdtX5wYJkBk3j1A_mCroxKK8";
    private static final String TOPIC = "realtime:public:qris_masuk";

    private final Handler main = new Handler(Looper.getMainLooper());
    private OkHttpClient http;
    private WebSocket ws;
    private int ref = 0;
    private int gagalBeruntun = 0;
    private boolean jalan = false;
    private PowerManager.WakeLock wl;
    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback netCb;

    public static void mulai(Context c) {
        try {
            ContextCompat.startForegroundService(c.getApplicationContext(),
                    new Intent(c.getApplicationContext(), QrisForegroundService.class));
        } catch (Exception e) {
            Log.w(TAG, "mulai FGS ditolak sistem: " + e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        jalan = true;
        buatChannel();
        tampilkanForeground();

        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gcbarber:siaga");
        wl.setReferenceCounted(false);
        wl.acquire();

        QrisAlerter.get(this); // siapkan TTS lebih awal

        http = new OkHttpClient.Builder()
                .pingInterval(25, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .build();

        cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        netCb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) {
                main.post(() -> { gagalBeruntun = 0; putusDanSambung(); });
            }
        };
        try {
            cm.registerNetworkCallback(new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), netCb);
        } catch (Exception e) {
            Log.w(TAG, "network callback gagal: " + e);
        }
        sambung();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        tampilkanForeground();
        if (ws == null) sambung();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Dibuang dari recents: service tetap jalan (stopWithTask=false); jadwalkan restart sebagai cadangan.
        tampilkanForeground();
        jadwalRestart();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        jalan = false;
        main.removeCallbacksAndMessages(null);
        try { if (ws != null) ws.cancel(); } catch (Exception ignored) {}
        ws = null;
        try { if (cm != null && netCb != null) cm.unregisterNetworkCallback(netCb); } catch (Exception ignored) {}
        if (wl != null && wl.isHeld()) wl.release();
        jadwalRestart();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    // ---------- notifikasi permanen ----------

    private void buatChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Siaga QRIS", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ch.enableVibration(false);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
    }

    private void tampilkanForeground() {
        Intent buka = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flag = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, 0, buka, flag);
        Notification n = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Siap menerima QRIS")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setVisibility(NotificationCompat.VISIBILITY_SECRET)
                .setContentIntent(pi)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIF_ID, n);
            }
        } catch (Exception e) {
            Log.e(TAG, "startForeground gagal", e);
        }
    }

    private void jadwalRestart() {
        try {
            Intent i = new Intent(getApplicationContext(), QrisForegroundService.class).setPackage(getPackageName());
            int flag = PendingIntent.FLAG_ONE_SHOT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = Build.VERSION.SDK_INT >= 26
                    ? PendingIntent.getForegroundService(getApplicationContext(), 1, i, flag)
                    : PendingIntent.getService(getApplicationContext(), 1, i, flag);
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 2000, pi);
        } catch (Exception e) {
            Log.w(TAG, "jadwalRestart gagal: " + e);
        }
    }

    // ---------- Supabase Realtime (protokol Phoenix) ----------

    private synchronized void putusDanSambung() {
        try { if (ws != null) ws.cancel(); } catch (Exception ignored) {}
        ws = null;
        main.removeCallbacks(sambungRunnable);
        sambung();
    }

    private final Runnable sambungRunnable = this::sambung;
    private final Runnable heartbeat = new Runnable() {
        @Override public void run() {
            WebSocket w = ws;
            if (jalan && w != null) {
                kirim(w, "phoenix", "heartbeat", new JSONObject());
                main.postDelayed(this, 25_000L);
            }
        }
    };

    private void kirim(WebSocket w, String topic, String event, JSONObject payload) {
        try {
            JSONObject m = new JSONObject();
            m.put("topic", topic);
            m.put("event", event);
            m.put("payload", payload);
            m.put("ref", String.valueOf(++ref));
            w.send(m.toString());
        } catch (Exception e) {
            Log.w(TAG, "kirim gagal: " + e);
        }
    }

    private synchronized void sambung() {
        if (!jalan || ws != null) return;
        String url = "wss://" + SUPABASE_REF + ".supabase.co/realtime/v1/websocket?apikey=" + SUPABASE_KEY + "&vsn=1.0.0";
        ws = http.newWebSocket(new Request.Builder().url(url).build(), new WebSocketListener() {
            @Override public void onOpen(WebSocket w, Response r) {
                try {
                    JSONObject pg = new JSONObject()
                            .put("event", "INSERT").put("schema", "public").put("table", "qris_masuk");
                    JSONObject cfg = new JSONObject()
                            .put("broadcast", new JSONObject().put("ack", false).put("self", false))
                            .put("presence", new JSONObject().put("key", ""))
                            .put("postgres_changes", new org.json.JSONArray().put(pg))
                            .put("private", false);
                    kirim(w, TOPIC, "phx_join", new JSONObject().put("config", cfg));
                    gagalBeruntun = 0;
                    main.removeCallbacks(heartbeat);
                    main.postDelayed(heartbeat, 25_000L);
                    Log.i(TAG, "Realtime tersambung");
                } catch (Exception e) {
                    Log.e(TAG, "join gagal", e);
                }
            }

            @Override public void onMessage(WebSocket w, String text) {
                try {
                    JSONObject o = new JSONObject(text);
                    String ev = o.optString("event");
                    JSONObject payload = o.optJSONObject("payload");
                    if ("postgres_changes".equals(ev) && payload != null) {
                        JSONObject data = payload.optJSONObject("data");
                        if (data != null && "INSERT".equals(data.optString("type"))) {
                            tangani(data.optJSONObject("record"));
                        }
                    } else if ("phx_reply".equals(ev) && payload != null
                            && "error".equals(payload.optString("status"))) {
                        Log.e(TAG, "Realtime error: " + text);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "pesan tak terbaca: " + e);
                }
            }

            @Override public void onClosing(WebSocket w, int code, String reason) { w.close(1000, null); }

            @Override public void onClosed(WebSocket w, int code, String reason) { terputus(w); }

            @Override public void onFailure(WebSocket w, Throwable t, Response r) {
                Log.w(TAG, "Realtime putus: " + t);
                terputus(w);
            }
        });
    }

    private synchronized void terputus(WebSocket w) {
        if (w != ws) return;
        ws = null;
        main.removeCallbacks(heartbeat);
        if (!jalan) return;
        long tunda = Math.min(30_000L, 1000L << Math.min(gagalBeruntun, 5));
        gagalBeruntun++;
        main.postDelayed(sambungRunnable, tunda);
    }

    private void tangani(JSONObject rec) {
        if (rec == null) return;
        double amt = rec.optDouble("amount", 0);
        if (amt <= 0) return;
        if (terlaluLama(rec.optString("created_at", ""))) return;
        String cid = rec.optString("client_id", "");
        String id = cid.isEmpty() ? "rt-" + rec.optString("id", String.valueOf(System.nanoTime())) : cid;
        QrisAlerter.get(this).umumkan(id, (long) amt, true);
    }

    private boolean terlaluLama(String iso) {
        try {
            if (iso.length() < 19) return false;
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date d = f.parse(iso.substring(0, 19));
            return d != null && System.currentTimeMillis() - d.getTime() > 3 * 60_000L;
        } catch (Exception e) {
            return false;
        }
    }
}
