package com.gcbarber.kasir;

import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean menungguIzinNotif = false;
    /** true selama aplikasi tampil di depan (dibaca service: saat tampil, chat tidak perlu notifikasi sistem). */
    static volatile boolean tampil = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(QrisListenerPlugin.class);
        super.onCreate(savedInstanceState);
        tampilDiLayarKunci();
        QrisForegroundService.mulai(this);
        mintaIzinNotifikasi();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 7001) {
            menungguIzinNotif = false;
            QrisForegroundService.mulai(this);
            // izin berikutnya diminta di onResume() (dipanggil otomatis setelah dialog tertutup)
        }
    }

    @Override
    public void onPause() {
        tampil = false;
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        tampil = true;
        QrisForegroundService.mulai(this);
        izinBerikutnya();
    }

    /**
     * Meminta izin satu per satu (tidak menumpuk beberapa layar pengaturan sekaligus):
     * 1) tampil di atas aplikasi lain, 2) abaikan penghemat baterai, 3) notifikasi layar penuh (Android 14+).
     * Tiap izin paling banyak ditanyakan 3 kali supaya tidak mengganggu kasir.
     */
    private void izinBerikutnya() {
        if (menungguIzinNotif) return;
        SharedPreferences sp = getSharedPreferences("gcbarber_izin", MODE_PRIVATE);

        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this) && sp.getInt("ovl_n", 0) < 3) {
            sp.edit().putInt("ovl_n", sp.getInt("ovl_n", 0) + 1).apply();
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName())));
                return;
            } catch (Exception ignored) {
            }
        }

        if (Build.VERSION.SDK_INT >= 23 && !abaikanBaterai() && sp.getInt("bat_n", 0) < 3) {
            sp.edit().putInt("bat_n", sp.getInt("bat_n", 0) + 1).apply();
            try {
                startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + getPackageName())));
                return;
            } catch (Exception e) {
                try {
                    startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                    return;
                } catch (Exception ignored) {
                }
            }
        }

        cekIzinFullScreen();
    }

    /** Tanpa ini Android (mode Doze) mengabaikan wake lock & memutus internet saat HP diam dengan layar mati. */
    private boolean abaikanBaterai() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            return pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
        } catch (Exception e) {
            return true;
        }
    }

    /** Aplikasi boleh tampil di atas layar kunci dan menyalakan layar saat dibuka dari notifikasi. */
    private void tampilDiLayarKunci() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }

    /** Android 13+: notifikasi (termasuk yang membangunkan layar) butuh izin dari pengguna. */
    private void mintaIzinNotifikasi() {
        if (Build.VERSION.SDK_INT < 33) return;
        String izin = "android.permission.POST_NOTIFICATIONS";
        if (ContextCompat.checkSelfPermission(this, izin) != PackageManager.PERMISSION_GRANTED) {
            menungguIzinNotif = true;
            ActivityCompat.requestPermissions(this, new String[]{izin}, 7001);
        }
    }

    /** Android 14+: izin "notifikasi layar penuh" bisa dimatikan. Sekali saja, buka halaman pengaturannya. */
    private void cekIzinFullScreen() {
        if (Build.VERSION.SDK_INT < 34) return;
        if (ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS")
                != PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences sp = getSharedPreferences("gcbarber_izin", MODE_PRIVATE);
        if (sp.getBoolean("fsi_ditanya", false)) return;
        boolean boleh = true;
        try {
            NotificationManager nm = getSystemService(NotificationManager.class);
            boleh = (Boolean) NotificationManager.class.getMethod("canUseFullScreenIntent").invoke(nm);
        } catch (Exception ignored) {
        }
        if (boleh) return;
        sp.edit().putBoolean("fsi_ditanya", true).apply();
        try {
            Intent i = new Intent("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT",
                Uri.parse("package:" + getPackageName()));
            startActivity(i);
        } catch (Exception ignored) {
        }
    }
}
