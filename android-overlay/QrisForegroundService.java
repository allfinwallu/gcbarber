package com.gcbarber.kasir;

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
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import okhttp3.Call;
import okhttp3.Callback;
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
    private static final String TOPIC_TX = "realtime:public:transactions";
    private static final String TOPIC_CHAT = "realtime:public:chat_messages";
    private static final String CHANNEL_CHAT = "gcbarber_chat2";
    private static final int NOTIF_CHAT = 7732;

    private final Handler main = new Handler(Looper.getMainLooper());
    private static final String PREF_CHAT = "gcbarber_chat";
    private static final String K_LAST_CHAT = "chat_last_id";
    private static final String K_LAST_TX = "tx_last_id";
    private static final String K_LAST_QRIS = "qris_last_id";
    private static final String CHANNEL_TX = "gcbarber_transaksi";
    private static final int NOTIF_TX_BASE = 8000;
    private static final long UMUR_MAKS_SUSUL_MS = 60 * 60_000L; // susulan lebih tua dari 1 jam tidak dibacakan
    private static final long CEK_STATUS_MS = 15_000L;   // pantau sambungan + susul pesan terlewat
    private static final long BATAS_SEPI_MS = 70_000L;   // tanpa frame apa pun selama ini = sambungan mati diam-diam

    private OkHttpClient http;
    private OkHttpClient httpRest;
    private WifiManager.WifiLock wifiLock;
    private volatile long frameTerakhir = SystemClock.elapsedRealtime();
    private int urutNotifTx = 0;
    private final java.util.Set<Long> txDilihat = new java.util.LinkedHashSet<>();
    private final java.util.Set<Long> qrisDilihat = new java.util.LinkedHashSet<>();

    /** Penyusul data yang terlewat untuk satu tabel (REST): dipanggil saat tersambung ulang, berkala, dan saat ada FCM. */
    private abstract class Susul {
        final String tabel, kunci, kolom;
        final int batas;
        final AtomicBoolean jalan = new AtomicBoolean(false);
        final AtomicBoolean ulang = new AtomicBoolean(false);

        Susul(String tabel, String kunci, String kolom, int batas) {
            this.tabel = tabel; this.kunci = kunci; this.kolom = kolom; this.batas = batas;
        }

        abstract void proses(List<JSONObject> daftar);

        void ambil() {
            if (!jalan.compareAndSet(false, true)) { ulang.set(true); return; } // sedang jalan: ulangi sesudahnya
            try {
                final SharedPreferences sp = getSharedPreferences(PREF_CHAT, MODE_PRIVATE);
                final long last = sp.getLong(kunci, 0L);
                String dasar = "https://" + SUPABASE_REF + ".supabase.co/rest/v1/" + tabel;
                String url = last <= 0
                        ? dasar + "?select=id&order=id.desc&limit=1"
                        : dasar + "?select=" + kolom + "&id=gt." + last + "&order=id.asc&limit=" + batas;
                Request req = new Request.Builder().url(url).header("apikey", SUPABASE_KEY).build();
                httpRest.newCall(req).enqueue(new Callback() {
                    @Override public void onFailure(Call call, IOException e) {
                        selesai();
                    }

                    @Override public void onResponse(Call call, Response res) throws IOException {
                        try (Response r = res) {
                            if (!r.isSuccessful() || r.body() == null) return;
                            JSONArray arr = new JSONArray(r.body().string());
                            if (last <= 0) {
                                // pemasangan pertama: jadikan data terbaru sebagai patokan, jangan bunyikan riwayat lama
                                if (arr.length() > 0) {
                                    sp.edit().putLong(kunci, arr.getJSONObject(0).optLong("id", 0L)).apply();
                                }
                                return;
                            }
                            List<JSONObject> l = new ArrayList<>();
                            for (int i = 0; i < arr.length(); i++) l.add(arr.getJSONObject(i));
                            if (!l.isEmpty()) proses(l);
                        } catch (Exception e) {
                            Log.w(TAG, "susul " + tabel + " gagal: " + e);
                        } finally {
                            selesai();
                        }
                    }
                });
            } catch (Exception e) {
                Log.w(TAG, "susul " + tabel + " gagal: " + e);
                selesai();
            }
        }

        private void selesai() {
            jalan.set(false);
            if (ulang.getAndSet(false)) ambil();
        }
    }

    private final Susul susulChat = new Susul("chat_messages", K_LAST_CHAT, "id,sender,body,created_at", 20) {
        @Override void proses(List<JSONObject> daftar) { prosesChat(daftar); }
    };
    private final Susul susulTx = new Susul("transactions", K_LAST_TX, "id,employee,service,amount,created_at", 30) {
        @Override void proses(List<JSONObject> daftar) { prosesTransaksi(daftar, true); }
    };
    private final Susul susulQris = new Susul("qris_masuk", K_LAST_QRIS, "id,amount,client_id,created_at", 20) {
        @Override void proses(List<JSONObject> daftar) { prosesQris(daftar, true); }
    };

    private void ambilSemuaTerlewat() {
        susulChat.ambil();
        susulTx.ambil();
        susulQris.ambil();
    }
    private final java.util.Set<Long> chatDilihat = new java.util.LinkedHashSet<>();
    private WebSocket ws;
    private int ref = 0;
    private int gagalBeruntun = 0;
    private boolean jalan = false;
    private PowerManager.WakeLock wl;
    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback netCb;
    private final List<JSONObject> bufTx = new ArrayList<>();
    private final Runnable umumkanTx = this::umumkanTransaksiBuffer;

    public static void mulai(Context c) {
        try {
            ContextCompat.startForegroundService(c.getApplicationContext(),
                    new Intent(c.getApplicationContext(), QrisForegroundService.class));
        } catch (Exception e) {
            Log.w(TAG, "mulai FGS ditolak sistem: " + e);
        }
    }

    /** Dipanggil GcFcmService saat ada kiriman FCM: bangunkan service + langsung susul chat terbaru. */
    public static void mulaiDariFcm(Context c) {
        try {
            ContextCompat.startForegroundService(c.getApplicationContext(),
                    new Intent(c.getApplicationContext(), QrisForegroundService.class).putExtra("dari_fcm", true));
        } catch (Exception e) {
            Log.w(TAG, "mulai FGS dari FCM ditolak sistem: " + e);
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
        // Klien terpisah untuk REST: ada batas waktu, supaya panggilan tidak menggantung selamanya
        httpRest = http.newBuilder()
                .pingInterval(0, TimeUnit.MILLISECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(20, TimeUnit.SECONDS)
                .build();
        tahanWifi();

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
        main.removeCallbacks(pantau);
        main.postDelayed(pantau, 5_000L);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        tampilkanForeground();
        if (ws == null) sambung();
        if (intent != null && intent.getBooleanExtra("dari_fcm", false)) ambilSemuaTerlewat();
        main.removeCallbacks(pantau);
        main.postDelayed(pantau, 5_000L);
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
        try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Exception ignored) {}
        jadwalRestart();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    /** Menjaga WiFi tetap aktif saat layar mati (tanpa ini WiFi masuk mode hemat dan pesan tertunda sampai HP dibangunkan). */
    @SuppressWarnings("deprecation")
    private void tahanWifi() {
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm == null) return;
            int mode = Build.VERSION.SDK_INT >= 29
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "gcbarber:wifi");
            wifiLock.setReferenceCounted(false);
            wifiLock.acquire();
        } catch (Exception e) {
            Log.w(TAG, "wifi lock gagal: " + e);
        }
    }

    /** Tiap 15 dtk: putus-sambung kalau sambungan sepi (mati diam-diam), lalu susul chat yang terlewat lewat REST. */
    private final Runnable pantau = new Runnable() {
        @Override public void run() {
            if (!jalan) return;
            try {
                if (ws != null && SystemClock.elapsedRealtime() - frameTerakhir > BATAS_SEPI_MS) {
                    Log.w(TAG, "Realtime sepi > 70 dtk, sambung ulang");
                    gagalBeruntun = 0;
                    putusDanSambung();
                } else if (ws == null) {
                    sambung();
                }
                ambilSemuaTerlewat();
            } catch (Exception e) {
                Log.w(TAG, "pantau gagal: " + e);
            }
            main.postDelayed(this, CEK_STATUS_MS);
        }
    };

    // ---------- notifikasi permanen ----------

    private void buatChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Siaga QRIS", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ch.enableVibration(false);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            nm.createNotificationChannel(ch);

            // Channel chat: penting (heads-up + getar; suara chat.mp3 diputar terpisah) supaya bisa membangunkan layar
            NotificationChannel chat = new NotificationChannel(CHANNEL_CHAT, "Chat grup", NotificationManager.IMPORTANCE_HIGH);
            chat.setDescription("Pesan baru di chat grup GC Barber");
            chat.setSound(null, null); // suaranya diputar sendiri (chat.mp3) oleh QrisAlerter
            chat.enableVibration(true);
            chat.setVibrationPattern(new long[]{0, 250, 120, 250});
            chat.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(chat);

            // Channel transaksi selesai: heads-up + getar (suaranya dibacakan sendiri oleh QrisAlerter)
            NotificationChannel tx = new NotificationChannel(CHANNEL_TX, "Transaksi selesai", NotificationManager.IMPORTANCE_HIGH);
            tx.setDescription("Kapster selesai mencatat transaksi");
            tx.setSound(null, null);
            tx.enableVibration(true);
            tx.setVibrationPattern(new long[]{0, 200, 100, 200});
            tx.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(tx);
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
                    gabung(w, TOPIC, "qris_masuk");
                    gabung(w, TOPIC_TX, "transactions");
                    gabung(w, TOPIC_CHAT, "chat_messages");
                    gagalBeruntun = 0;
                    frameTerakhir = SystemClock.elapsedRealtime();
                    main.removeCallbacks(heartbeat);
                    main.postDelayed(heartbeat, 25_000L);
                    Log.i(TAG, "Realtime tersambung");
                    ambilSemuaTerlewat(); // susul pesan yang masuk selama terputus
                } catch (Exception e) {
                    Log.e(TAG, "join gagal", e);
                }
            }

            @Override public void onMessage(WebSocket w, String text) {
                frameTerakhir = SystemClock.elapsedRealtime();
                try {
                    JSONObject o = new JSONObject(text);
                    String ev = o.optString("event");
                    JSONObject payload = o.optJSONObject("payload");
                    if ("postgres_changes".equals(ev) && payload != null) {
                        JSONObject data = payload.optJSONObject("data");
                        if (data != null && "INSERT".equals(data.optString("type"))) {
                            String tabel = data.optString("table");
                            if ("transactions".equals(tabel)) {
                                tanganiTransaksi(data.optJSONObject("record"));
                            } else if ("chat_messages".equals(tabel)) {
                                tanganiChat(data.optJSONObject("record"));
                            } else {
                                tangani(data.optJSONObject("record"));
                            }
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

    private void gabung(WebSocket w, String topic, String tabel) throws Exception {
        JSONObject pg = new JSONObject()
                .put("event", "INSERT").put("schema", "public").put("table", tabel);
        JSONObject cfg = new JSONObject()
                .put("broadcast", new JSONObject().put("ack", false).put("self", false))
                .put("presence", new JSONObject().put("key", ""))
                .put("postgres_changes", new org.json.JSONArray().put(pg))
                .put("private", false);
        kirim(w, topic, "phx_join", new JSONObject().put("config", cfg));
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
        List<JSONObject> l = new ArrayList<>();
        l.add(rec);
        prosesQris(l, false);
    }

    /** Menandai id sudah diproses (anti-dobel antara realtime & susulan). false = sudah pernah. */
    private static boolean tandai(java.util.Set<Long> set, long id) {
        synchronized (set) {
            if (!set.add(id)) return false;
            if (set.size() > 300) {
                java.util.Iterator<Long> it = set.iterator();
                it.next();
                it.remove();
            }
            return true;
        }
    }

    private synchronized void prosesQris(List<JSONObject> daftar, boolean susulan) {
        SharedPreferences sp = getSharedPreferences(PREF_CHAT, MODE_PRIVATE);
        long last = sp.getLong(K_LAST_QRIS, 0L);
        for (JSONObject rec : daftar) {
            long id = rec.optLong("id", 0L);
            if (id > 0) {
                if (!tandai(qrisDilihat, id)) continue;
                if (id > last) last = id;
            }
            double amt = rec.optDouble("amount", 0);
            if (amt <= 0) continue;
            if (susulan && umurMs(rec.optString("created_at", "")) > UMUR_MAKS_SUSUL_MS) continue;
            String cid = rec.optString("client_id", "");
            String kid = cid.isEmpty() ? "rt-" + rec.optString("id", String.valueOf(System.nanoTime())) : cid;
            QrisAlerter.get(this).umumkan(kid, (long) amt, !susulan);
        }
        sp.edit().putLong(K_LAST_QRIS, last).apply();
    }

    // ---------- chat grup ----------

    /** Pesan chat realtime: diproses lewat jalur yang sama dengan pesan susulan (anti-dobel). */
    private void tanganiChat(JSONObject rec) {
        if (rec == null) return;
        List<JSONObject> l = new ArrayList<>();
        l.add(rec);
        prosesChat(l);
    }

    /**
     * Chat dari orang lain: notifikasi heads-up + suara + getar + nyalakan layar (juga saat HP terkunci).
     * Beberapa pesan susulan digabung jadi satu notifikasi dan satu bunyi.
     */
    private synchronized void prosesChat(List<JSONObject> daftar) {
        SharedPreferences sp = getSharedPreferences(PREF_CHAT, MODE_PRIVATE);
        long last = sp.getLong(K_LAST_CHAT, 0L);
        String saya = sp.getString("me", "");
        List<JSONObject> untukSaya = new ArrayList<>();
        for (JSONObject r : daftar) {
            long id = r.optLong("id", 0L);
            if (id > 0) {
                if (!chatDilihat.add(id)) continue; // sudah diproses lewat jalur lain
                if (chatDilihat.size() > 200) {
                    java.util.Iterator<Long> it = chatDilihat.iterator();
                    it.next();
                    it.remove();
                }
                if (id > last) last = id;
            }
            String pengirim = r.optString("sender", "").trim();
            String isi = r.optString("body", "").trim();
            if (isi.isEmpty()) continue;
            if (!saya.isEmpty() && saya.equalsIgnoreCase(pengirim)) continue; // pesan sendiri
            untukSaya.add(r);
        }
        sp.edit().putLong(K_LAST_CHAT, last).apply();
        if (untukSaya.isEmpty()) return;
        if (MainActivity.tampil) return; // aplikasi sedang dibuka: chat di dalam aplikasi sudah berbunyi sendiri

        JSONObject akhir = untukSaya.get(untukSaya.size() - 1);
        String pengirim = akhir.optString("sender", "").trim();
        String isi = akhir.optString("body", "").trim();
        String judul;
        String detail;
        if (untukSaya.size() == 1) {
            judul = "💬 " + pengirim.toUpperCase(java.util.Locale.ROOT) + " — Chat GC Barber";
            detail = isi;
        } else {
            judul = "💬 " + untukSaya.size() + " pesan baru — Chat GC Barber";
            StringBuilder sb = new StringBuilder();
            int mulai = Math.max(0, untukSaya.size() - 5);
            for (int i = mulai; i < untukSaya.size(); i++) {
                JSONObject r = untukSaya.get(i);
                if (sb.length() > 0) sb.append('\n');
                sb.append(r.optString("sender", "").trim().toUpperCase(java.util.Locale.ROOT))
                  .append(": ").append(r.optString("body", "").trim());
            }
            detail = sb.toString();
        }

        try {
            Intent buka = new Intent(this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flag = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, 2, buka, flag);
            Notification n = new NotificationCompat.Builder(this, CHANNEL_CHAT)
                    .setSmallIcon(android.R.drawable.stat_notify_chat)
                    .setContentTitle(judul)
                    .setContentText(untukSaya.size() == 1 ? isi : pengirim.toUpperCase(java.util.Locale.ROOT) + ": " + isi)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(detail))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setDefaults(NotificationCompat.DEFAULT_VIBRATE)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .setFullScreenIntent(pi, true)
                    .build();
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTIF_CHAT, n);
        } catch (Exception e) {
            Log.w(TAG, "notifikasi chat gagal: " + e);
        }
        nyalakanLayar();
        QrisAlerter.get(this).bunyiChat("chat-" + akhir.optString("id", String.valueOf(System.nanoTime())));
    }

    /** Menyalakan layar sebentar (membangunkan HP dari tidur). */
    @SuppressWarnings("deprecation")
    private void nyalakanLayar() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            PowerManager.WakeLock w = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                    "gcbarber:chatlayar");
            w.acquire(5000L);
        } catch (Exception e) {
            Log.w(TAG, "nyalakan layar gagal: " + e);
        }
    }

    // ---------- transaksi kapster ----------

    /** Transaksi baru dari kapster (realtime). */
    private void tanganiTransaksi(JSONObject rec) {
        if (rec == null) return;
        List<JSONObject> l = new ArrayList<>();
        l.add(rec);
        prosesTransaksi(l, false);
    }

    /**
     * Transaksi baru (realtime atau susulan): ditampung ±1,5 dtk supaya beberapa kepala sekaligus dibacakan satu kali.
     * Susulan yang lebih tua dari 1 jam dilewati; yang lebih baru tetap dibacakan walau datang telat.
     */
    private synchronized void prosesTransaksi(List<JSONObject> daftar, boolean susulan) {
        SharedPreferences sp = getSharedPreferences(PREF_CHAT, MODE_PRIVATE);
        long last = sp.getLong(K_LAST_TX, 0L);
        boolean ada = false;
        for (JSONObject rec : daftar) {
            long id = rec.optLong("id", 0L);
            if (id > 0) {
                if (!tandai(txDilihat, id)) continue;
                if (id > last) last = id;
            }
            if (susulan && umurMs(rec.optString("created_at", "")) > UMUR_MAKS_SUSUL_MS) continue;
            // Catatan QRIS GoPay sudah diumumkan lewat jalur QRIS masuk.
            if ("QRIS GoPay".equalsIgnoreCase(rec.optString("service", "").trim())) continue;
            synchronized (bufTx) { bufTx.add(rec); }
            ada = true;
        }
        sp.edit().putLong(K_LAST_TX, last).apply();
        if (ada) {
            main.removeCallbacks(umumkanTx);
            main.postDelayed(umumkanTx, 1500L);
        }
    }

    /** Notifikasi tertulis "Nama selesai: layanan • Rp ..." (dibaca juga dengan suara oleh QrisAlerter). */
    private void notifTransaksi(String nama, List<JSONObject> l, long total) {
        if (MainActivity.tampil) return; // aplikasi terbuka: transaksinya sudah kelihatan di layar
        try {
            String isi = l.size() == 1
                    ? bersihkanLayanan(l.get(0).optString("service", "layanan"))
                    : l.size() + " layanan";
            if (total > 0) {
                isi += " \u2022 Rp " + String.format(java.util.Locale.US, "%,d", total).replace(',', '.');
            }
            Intent buka = new Intent(this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flag = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, 3, buka, flag);
            Notification n = new NotificationCompat.Builder(this, CHANNEL_TX)
                    .setSmallIcon(android.R.drawable.stat_notify_chat)
                    .setContentTitle("\u2702\uFE0F " + nama + " selesai")
                    .setContentText(isi)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(isi))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_EVENT)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setDefaults(NotificationCompat.DEFAULT_VIBRATE)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .build();
            int id = NOTIF_TX_BASE + (urutNotifTx++ % 50);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(id, n);
        } catch (Exception e) {
            Log.w(TAG, "notifikasi transaksi gagal: " + e);
        }
    }

    private void umumkanTransaksiBuffer() {
        List<JSONObject> salin;
        synchronized (bufTx) {
            salin = new ArrayList<>(bufTx);
            bufTx.clear();
        }
        Map<String, List<JSONObject>> perKapster = new LinkedHashMap<>();
        for (JSONObject r : salin) {
            String nama = r.optString("employee", "").trim().toLowerCase(java.util.Locale.ROOT);
            List<JSONObject> l = perKapster.get(nama);
            if (l == null) { l = new ArrayList<>(); perKapster.put(nama, l); }
            l.add(r);
        }
        for (Map.Entry<String, List<JSONObject>> e : perKapster.entrySet()) {
            List<JSONObject> l = e.getValue();
            String nama = e.getKey().isEmpty() ? "Kapster"
                    : e.getKey().substring(0, 1).toUpperCase(java.util.Locale.ROOT) + e.getKey().substring(1);
            long total = 0;
            for (JSONObject r : l) total += (long) r.optDouble("amount", 0);
            StringBuilder k = new StringBuilder(nama).append(" selesai, ");
            if (l.size() == 1) {
                k.append(bersihkanLayanan(l.get(0).optString("service", "layanan")));
            } else {
                k.append(QrisAlerter.terbilang(l.size())).append(" layanan");
            }
            if (total > 0) {
                k.append(l.size() == 1 ? ", " : ", total ").append(QrisAlerter.terbilang(total)).append(" rupiah");
            }
            String id = "tx-" + l.get(0).optString("id", String.valueOf(System.nanoTime())) + "-" + l.size();
            QrisAlerter.get(this).umumkanTransaksi(id, k.toString());
            notifTransaksi(nama, l, total);
        }
    }

    /** "Potong + Keramas (2x)" -> "Potong dan Keramas 2 kali" supaya enak dibacakan. */
    private static String bersihkanLayanan(String s) {
        String r = s == null ? "" : s;
        r = r.replaceAll("\\s*\\((\\d+)x\\)", " $1 kali");
        r = r.replace("+", " dan ").replace("&", " dan ");
        r = r.replaceAll("\\s+", " ").trim();
        return r.isEmpty() ? "layanan" : r;
    }

    /** Umur baris (ms) dari created_at (UTC). -1 kalau tidak terbaca. */
    private long umurMs(String iso) {
        try {
            if (iso == null || iso.length() < 19) return -1;
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date d = f.parse(iso.substring(0, 19));
            return d == null ? -1 : System.currentTimeMillis() - d.getTime();
        } catch (Exception e) {
            return -1;
        }
    }
}
