package com.gcbarber.kasir;

import android.app.Notification;
import android.content.ComponentName;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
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

        JSONObject o = QrisStore.add(getApplicationContext(), pkg, judul, isi, now);
        if (o != null) QrisListenerPlugin.kirim(o);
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
