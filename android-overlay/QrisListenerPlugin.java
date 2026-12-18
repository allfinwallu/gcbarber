package com.gcbarber.kasir;

import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "QrisListener")
public class QrisListenerPlugin extends Plugin {
    private static QrisListenerPlugin instance;

    private TextToSpeech tts;
    private boolean ttsSiap = false;
    private final List<String[]> antri = new ArrayList<>(); // {teks, id} menunggu TTS siap
    private final Map<String, PluginCall> menunggu = new ConcurrentHashMap<>();

    @Override
    public void load() {
        instance = this;
        QrisForegroundService.mulai(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        if (tts != null) {
            tts.shutdown();
            tts = null;
        }
    }

    /** Dipanggil service saat ada notifikasi baru. Kalau aplikasi sedang terbuka, langsung kirim ke JS. */
    static void kirim(JSONObject o) {
        QrisListenerPlugin p = instance;
        if (p == null) return;
        try {
            p.notifyListeners("qris", JSObject.fromJSONObject(o));
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        String flat = Settings.Secure.getString(getContext().getContentResolver(), "enabled_notification_listeners");
        JSObject r = new JSObject();
        r.put("enabled", flat != null && flat.contains(getContext().getPackageName()));
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Simpan nama pengguna perangkat ini ('owner' / nama kapster) supaya service tidak membunyikan chat buatan sendiri. */
    @PluginMethod
    public void setChatUser(PluginCall call) {
        String n = call.getString("name", "");
        getContext().getSharedPreferences("gcbarber_chat", Context.MODE_PRIVATE).edit()
                .putString("me", n == null ? "" : n.trim().toLowerCase(Locale.ROOT)).apply();
        GcFcm.daftarkan(getContext()); // kirim token FCM perangkat ini + nama pengguna ke Supabase
        call.resolve();
    }

    /** Owner mengatur: HP ini membunyikan QRIS masuk (true, default) atau tidak (false, HP kapster). */
    @PluginMethod
    public void setQrisDengar(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        getContext().getSharedPreferences("gcbarber_chat", Context.MODE_PRIVATE).edit().putBoolean("qris_dengar", on).apply();
        call.resolve();
    }

    @PluginMethod
    public void getQrisDengar(PluginCall call) {
        JSObject r = new JSObject();
        r.put("on", QrisAlerter.qrisBoleh(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSObject r = new JSObject();
        r.put("items", QrisStore.read(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void ack(PluginCall call) {
        Set<String> ids = new HashSet<>();
        JSArray arr = call.getArray("ids");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    ids.add(arr.getString(i));
                } catch (Exception ignored) {
                }
            }
        }
        QrisStore.remove(getContext(), ids);
        call.resolve();
    }

    /** Suara bawaan Android (cadangan kalau Web Speech API tidak jalan di WebView). Selesai = call di-resolve. */
    @PluginMethod
    public void speak(PluginCall call) {
        String teks = call.getString("text");
        if (teks == null || teks.isEmpty()) {
            call.resolve();
            return;
        }
        String id = UUID.randomUUID().toString();
        menunggu.put(id, call);
        synchronized (antri) {
            if (ttsSiap) {
                ucapkan(teks, id);
                return;
            }
            antri.add(new String[]{teks, id});
            if (tts != null) return; // sedang disiapkan
            tts = new TextToSpeech(getContext().getApplicationContext(), status -> {
                List<String[]> salin;
                synchronized (antri) {
                    if (status == TextToSpeech.SUCCESS) {
                        tts.setLanguage(new Locale("id", "ID"));
                        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override public void onStart(String utteranceId) {}
                            @Override public void onDone(String utteranceId) { selesai(utteranceId); }
                            @Override public void onError(String utteranceId) { selesai(utteranceId); }
                        });
                        ttsSiap = true;
                    }
                    salin = new ArrayList<>(antri);
                    antri.clear();
                }
                for (String[] a : salin) {
                    if (ttsSiap) ucapkan(a[0], a[1]);
                    else selesai(a[1]);
                }
            });
        }
    }

    private void ucapkan(String teks, String id) {
        if (tts.speak(teks, TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS) selesai(id);
    }

    private void selesai(String id) {
        PluginCall c = menunggu.remove(id);
        if (c != null) c.resolve();
    }
}
