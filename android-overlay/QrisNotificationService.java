package com.gcbarber.kasir;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/** Membaca notifikasi aplikasi GoPay Merchant, lalu meneruskannya ke aplikasi kasir. */
public class QrisNotificationService extends NotificationListenerService {
    // Aplikasi yang didengarkan. Tambah paket lain di sini bila perlu.
    private static final String[] PAKET = {"com.gojek.gopaymerchant"};
    // Notifikasi dengan isi PERSIS sama dalam jangka ini dianggap kiriman ulang (bukan pembayaran baru).
    private static final long JENDELA_MS = 20000;
    private static final Map<String, Long> TERAKHIR = new HashMap<>();
    private static final String CHANNEL_ID = "gcbarber_qris_bangun";
    private static final int NOTIF_ID = 7002;

    private static String teks(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        boolean cocok = false;
        for (String p : PAKET) if (p.equals(pkg)) cocok = true;
        if (!cocok) return;

        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        Bundle ex = n.extras;
        String judul = teks(ex.getCharSequence(Notification.EXTRA_TITLE));
        String isi = teks(ex.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (isi.isEmpty()) isi = teks(ex.getCharSequence(Notification.EXTRA_TEXT));
        if (judul.isEmpty() && isi.isEmpty()) return;

        long now = System.currentTimeMillis();
        String sidik = pkg + "|" + judul + "|" + isi;
        synchronized (TERAKHIR) {
            Long t = TERAKHIR.get(sidik);
            if (t != null && now - t < JENDELA_MS) return; // kiriman ulang -> abaikan
            TERAKHIR.put(sidik, now);
            Iterator<Map.Entry<String, Long>> it = TERAKHIR.entrySet().iterator();
            while (it.hasNext()) if (now - it.next().getValue() > JENDELA_MS) it.remove();
        }

        Context app = getApplicationContext();
        JSONObject o = QrisStore.add(app, pkg, judul, isi, now);

        // Suara & layar TIDAK boleh bergantung pada keberhasilan menyimpan antrean.
        Long nominal = QrisParser.nominal(judul, isi);
        if (nominal != null) {
            String idUnik = o != null ? o.optString("id") : String.valueOf(now);
            QrisAlerter.get(app).umumkan("qris-" + idUnik, nominal, false);
        }
        if (o != null) QrisListenerPlugin.kirim(o);
        if (QrisAlerter.qrisBoleh(app)) bangunkanLayar(judul, isi);
    }

    /** Menyalakan layar yang sedang mati/terkunci lalu menampilkan aplikasi kasir. */
    private void bangunkanLayar(String judul, String isi) {
        Context ctx = getApplicationContext();

        // 1) Nyalakan layar (tertahan 15 detik lalu dilepas otomatis)
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE,
                    "gcbarber:layar");
                wl.acquire(15000);
            }
        } catch (Exception ignored) {
        }

        Intent buka = new Intent(ctx, MainActivity.class);
        buka.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_SINGLE_TOP
            | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        // 2) Android 9 ke bawah, atau Android 10+ yang sudah diberi izin "Tampil di atas aplikasi lain":
        //    boleh langsung membuka aplikasi dari latar belakang (ini yang paling andal saat layar mati).
        boolean bolehLangsung = Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(ctx);
        if (bolehLangsung) {
            try {
                ctx.startActivity(buka);
            } catch (Exception ignored) {
            }
        }

        // 3) Cadangan (dan jalur utama bila izin overlay belum ada): notifikasi layar penuh (senyap, suara dari aplikasi sendiri)
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "Pembayaran QRIS masuk", NotificationManager.IMPORTANCE_HIGH);
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
            int flag = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flag |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, buka, flag);

            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(ctx.getApplicationInfo().icon)
                .setContentTitle(judul.isEmpty() ? "QRIS masuk" : judul)
                .setContentText(isi)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setTimeoutAfter(20000)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true);
            nm.notify(NOTIF_ID, b.build());
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onListenerConnected() {
        QrisForegroundService.mulai(getApplicationContext());
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        try {
            if (Build.VERSION.SDK_INT >= 24) {
                NotificationListenerService.requestRebind(new ComponentName(this, QrisNotificationService.class));
            }
        } catch (Exception ignored) {
        }
    }
}
