package com.gcbarber.kasir;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Suara koin + suara "QRIS masuk" + TTS Indonesia, berjalan di thread sendiri (aman saat layar mati). */
final class QrisAlerter {
    private static final String TAG = "GcQris";
    private static QrisAlerter inst;

    static synchronized QrisAlerter get(Context c) {
        if (inst == null) inst = new QrisAlerter(c.getApplicationContext());
        return inst;
    }

    /** HP kapster dimatikan dari suara/layar QRIS (diatur owner lewat tombol di Pengaturan QRIS). Default: ya. */
    static boolean qrisBoleh(Context c) {
        try {
            return c.getApplicationContext().getSharedPreferences("gcbarber_chat", Context.MODE_PRIVATE)
                    .getBoolean("qris_dengar", true);
        } catch (Exception e) {
            return true;
        }
    }

    private final Context ctx;
    private final ExecutorService ex = Executors.newSingleThreadExecutor();
    private final Map<String, Long> sudahId = new HashMap<>();
    private long amtTerakhir = -1, amtWaktu = 0;
    private final AudioManager am;
    private final PowerManager.WakeLock wl;
    private volatile TextToSpeech tts;
    private volatile boolean ttsSiap = false;
    private volatile CountDownLatch utteranceLatch;
    private final AtomicInteger tugas = new AtomicInteger();

    private QrisAlerter(Context c) {
        ctx = c;
        am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gcbarber:qris");
        wl.setReferenceCounted(false);
        initTts();
    }

    private synchronized void initTts() {
        ttsSiap = false;
        try {
            if (tts != null) tts.shutdown();
        } catch (Exception ignored) {}
        tts = new TextToSpeech(ctx, status -> {
            if (status == TextToSpeech.SUCCESS) {
                try {
                    int r = tts.setLanguage(new Locale("id", "ID"));
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                        Log.w(TAG, "Suara Indonesia belum terpasang, pakai suara bawaan");
                    }
                    tts.setSpeechRate(0.95f);
                    tts.setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String id) {}
                        @Override public void onDone(String id) { selesai(); }
                        @Override public void onError(String id) { selesai(); }
                    });
                    ttsSiap = true;
                } catch (Exception e) {
                    Log.e(TAG, "init TTS gagal", e);
                }
            } else {
                Log.e(TAG, "TTS init status=" + status);
            }
        });
    }

    private void selesai() {
        CountDownLatch l = utteranceLatch;
        if (l != null) l.countDown();
    }

    /**
     * @param clientId     id unik transaksi (mis. "qris-123-4") untuk anti-dobel
     * @param dariRealtime true bila berasal dari Supabase Realtime (tambahan anti-dobel berdasar nominal 45 dtk)
     */
    void umumkan(String clientId, long nominal, boolean dariRealtime) {
        if (!qrisBoleh(ctx)) return; // HP kapster: tidak membunyikan QRIS
        long now = System.currentTimeMillis();
        synchronized (sudahId) {
            Iterator<Map.Entry<String, Long>> it = sudahId.entrySet().iterator();
            while (it.hasNext()) if (now - it.next().getValue() > 30 * 60_000L) it.remove();
            if (sudahId.containsKey(clientId)) return;
            if (dariRealtime && nominal == amtTerakhir && now - amtWaktu < 45_000L) {
                sudahId.put(clientId, now);
                return;
            }
            sudahId.put(clientId, now);
            amtTerakhir = nominal;
            amtWaktu = now;
        }
        // Tahan CPU SEKARANG juga (bukan nanti di dalam thread), supaya HP tidak tidur lagi sebelum suara selesai.
        tahan(90_000L);
        try {
            ex.execute(() -> {
                Object fokus = mintaFokus();
                try {
                    putar("public/sounds/koin.mp3", 3000);
                    putar("public/sounds/qris-masuk.mp3", 8000);
                    bicara("Pembayaran QRIS masuk sebesar " + terbilang(nominal) + " rupiah");
                } catch (Throwable t) {
                    Log.e(TAG, "umumkan gagal", t);
                } finally {
                    lepasFokus(fokus);
                    lepas();
                }
            });
        } catch (RejectedExecutionException e) {
            lepas();
        }
    }

    /** Kapster selesai mencatat transaksi: suara khusus (transaksi-selesai.mp3) lalu kalimat (nama, layanan, nominal). */
    void umumkanTransaksi(String clientId, String kalimat) {
        long now = System.currentTimeMillis();
        synchronized (sudahId) {
            if (sudahId.containsKey(clientId)) return;
            sudahId.put(clientId, now);
        }
        tahan(90_000L);
        try {
            ex.execute(() -> {
                Object fokus = mintaFokus();
                try {
                    putar("public/sounds/transaksi-selesai.mp3", 9000);
                    bicara(kalimat);
                } catch (Throwable t) {
                    Log.e(TAG, "umumkanTransaksi gagal", t);
                } finally {
                    lepasFokus(fokus);
                    lepas();
                }
            });
        } catch (RejectedExecutionException e) {
            lepas();
        }
    }

    /** Pesan chat baru: putar suara chat khusus (public/sounds/chat.mp3), tanpa kalimat. */
    void bunyiChat(String clientId) {
        long now = System.currentTimeMillis();
        synchronized (sudahId) {
            if (sudahId.containsKey(clientId)) return;
            sudahId.put(clientId, now);
        }
        tahan(30_000L);
        try {
            ex.execute(() -> {
                Object fokus = mintaFokus();
                try {
                    putar("public/sounds/chat.mp3", 8000);
                } catch (Throwable t) {
                    Log.e(TAG, "bunyiChat gagal", t);
                } finally {
                    lepasFokus(fokus);
                    lepas();
                }
            });
        } catch (RejectedExecutionException e) {
            lepas();
        }
    }

    /** Dipakai plugin (ii.speak dari JS). Selesai setelah ucapan selesai. */
    void bicaraSaja(String teks, Runnable selesai) {
        tahan(45_000L);
        try {
            ex.execute(() -> {
                Object fokus = mintaFokus();
                try {
                    bicara(teks);
                } finally {
                    lepasFokus(fokus);
                    lepas();
                    if (selesai != null) selesai.run();
                }
            });
        } catch (RejectedExecutionException e) {
            lepas();
            if (selesai != null) selesai.run();
        }
    }

    /** Wake lock dengan hitungan tugas: baru dilepas kalau semua pengumuman yang antre sudah selesai. */
    private void tahan(long ms) {
        tugas.incrementAndGet();
        try { wl.acquire(ms); } catch (Exception ignored) {}
    }

    private void lepas() {
        if (tugas.decrementAndGet() <= 0) {
            tugas.set(0);
            try { if (wl.isHeld()) wl.release(); } catch (Exception ignored) {}
        }
    }

    // ---------- audio ----------

    private Object mintaFokus() {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                AudioFocusRequest r = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                        .build();
                am.requestAudioFocus(r);
                return r;
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
                return Boolean.TRUE;
            }
        } catch (Exception e) {
            return null;
        }
    }

    private void lepasFokus(Object f) {
        try {
            if (Build.VERSION.SDK_INT >= 26 && f instanceof AudioFocusRequest) {
                am.abandonAudioFocusRequest((AudioFocusRequest) f);
            } else if (f != null) {
                am.abandonAudioFocus(null);
            }
        } catch (Exception ignored) {}
    }

    private void putar(String asset, long timeoutMs) {
        MediaPlayer mp = new MediaPlayer();
        try {
            CountDownLatch l = new CountDownLatch(1);
            mp.setWakeMode(ctx, PowerManager.PARTIAL_WAKE_LOCK);
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            try (AssetFileDescriptor fd = ctx.getAssets().openFd(asset)) {
                mp.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength());
            } catch (Exception terkompresi) {
                File f = new File(ctx.getCacheDir(), asset.replace('/', '_'));
                if (!f.exists()) {
                    try (InputStream in = ctx.getAssets().open(asset); FileOutputStream out = new FileOutputStream(f)) {
                        byte[] b = new byte[8192];
                        int n;
                        while ((n = in.read(b)) > 0) out.write(b, 0, n);
                    }
                }
                mp.reset();
                mp.setDataSource(f.getAbsolutePath());
            }
            mp.setOnCompletionListener(m -> l.countDown());
            mp.setOnErrorListener((m, w, e) -> { l.countDown(); return true; });
            mp.prepare();
            mp.start();
            l.await(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            Log.w(TAG, "putar " + asset + " gagal: " + e);
        } finally {
            try { mp.release(); } catch (Exception ignored) {}
        }
    }

    private boolean tungguTts(long ms) throws InterruptedException {
        long batas = System.currentTimeMillis() + ms;
        while (!ttsSiap && System.currentTimeMillis() < batas) Thread.sleep(100);
        return ttsSiap;
    }

    /** Mesin TTS sering dimatikan sistem saat HP tidur: kalau gagal, sambungkan ulang lalu coba sekali lagi. */
    private void bicara(String teks) {
        try {
            for (int i = 0; i < 2; i++) {
                if (!tungguTts(4000)) {
                    initTts();
                    if (!tungguTts(5000)) continue;
                }
                CountDownLatch l = new CountDownLatch(1);
                utteranceLatch = l;
                Bundle p = new Bundle();
                p.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC);
                int r = tts.speak(teks, TextToSpeech.QUEUE_FLUSH, p, "gc-" + System.nanoTime());
                if (r != TextToSpeech.SUCCESS) {
                    initTts();
                    continue;
                }
                l.await(15, TimeUnit.SECONDS);
                return;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            Log.w(TAG, "bicara gagal: " + e);
        }
    }

    // ---------- terbilang Indonesia ----------

    private static final String[] S = {"", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"};

    static String terbilang(long n) {
        if (n == 0) return "nol";
        return t(n).trim();
    }

    private static String t(long n) {
        if (n < 12) return S[(int) n];
        if (n < 20) return S[(int) (n - 10)] + " belas";
        if (n < 100) return S[(int) (n / 10)] + " puluh" + (n % 10 > 0 ? " " + S[(int) (n % 10)] : "");
        if (n < 200) return "seratus" + (n % 100 > 0 ? " " + t(n % 100) : "");
        if (n < 1000) return S[(int) (n / 100)] + " ratus" + (n % 100 > 0 ? " " + t(n % 100) : "");
        if (n < 2000) return "seribu" + (n % 1000 > 0 ? " " + t(n % 1000) : "");
        if (n < 1_000_000L) return t(n / 1000) + " ribu" + (n % 1000 > 0 ? " " + t(n % 1000) : "");
        if (n < 1_000_000_000L) return t(n / 1_000_000L) + " juta" + (n % 1_000_000L > 0 ? " " + t(n % 1_000_000L) : "");
        return t(n / 1_000_000_000L) + " miliar" + (n % 1_000_000_000L > 0 ? " " + t(n % 1_000_000_000L) : "");
    }
}
