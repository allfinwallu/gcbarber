package com.gcbarber.kasir;

import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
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
            QrisForegroundService.mulai(this);
            mintaOverlay();
        }
    }

    /** SYSTEM_ALERT_WINDOW: buka halaman "Tampil di atas aplikasi lain" bila belum diizinkan. */
    private void mintaOverlay() {
        if (Build.VERSION.SDK_INT >= 23 && !android.provider.Settings.canDrawOverlays(this)) {
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName())));
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        QrisForegroundService.mulai(this);
        cekIzinFullScreen();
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
        if (Build.VERSION.SDK_INT < 33) { mintaOverlay(); return; }
        String izin = "android.permission.POST_NOTIFICATIONS";
        if (ContextCompat.checkSelfPermission(this, izin) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{izin}, 7001);
        } else {
            mintaOverlay();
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
