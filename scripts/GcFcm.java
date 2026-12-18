package com.gcbarber.kasir;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/** Mendaftarkan token FCM perangkat ini (beserta nama pengguna) ke Supabase lewat RPC save_fcm_token. */
final class GcFcm {
    private static final String TAG = "GcFcm";
    private static final String SUPABASE_REF = "vezwrqepspisxeinyffi";
    private static final String SUPABASE_KEY = "sb_publishable_A52DUTcMdtX5wYJkBk3j1A_mCroxKK8";
    private static final String PREF = "gcbarber_chat";
    private static final OkHttpClient HTTP = new OkHttpClient.Builder()
            .callTimeout(20, TimeUnit.SECONDS).build();

    private GcFcm() {}

    /** Ambil token FCM sekarang lalu daftarkan. Aman dipanggil berulang (tidak mengirim ulang kalau tidak berubah). */
    static void daftarkan(Context c) {
        final Context app = c.getApplicationContext();
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (!t.isSuccessful() || t.getResult() == null) {
                    Log.w(TAG, "ambil token FCM gagal: " + t.getException());
                    return;
                }
                kirim(app, t.getResult());
            });
        } catch (Throwable e) {
            // google-services.json belum terpasang / Firebase belum aktif: aplikasi tetap jalan tanpa FCM
            Log.w(TAG, "FCM tidak aktif: " + e);
        }
    }

    static void kirim(Context app, String token) {
        if (token == null || token.isEmpty()) return;
        final SharedPreferences sp = app.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        final String who = sp.getString("me", "");
        if (who.isEmpty()) return; // nama pengguna belum diketahui; didaftarkan lagi saat setChatUser dipanggil
        final String kunci = token + "|" + who;
        if (kunci.equals(sp.getString("fcm_terdaftar", ""))) return;
        try {
            JSONObject j = new JSONObject()
                    .put("p_token", token)
                    .put("p_who", who)
                    .put("p_ua", Build.MANUFACTURER + " " + Build.MODEL);
            Request req = new Request.Builder()
                    .url("https://" + SUPABASE_REF + ".supabase.co/rest/v1/rpc/save_fcm_token")
                    .header("apikey", SUPABASE_KEY)
                    .post(RequestBody.create(j.toString(), MediaType.parse("application/json; charset=utf-8")))
                    .build();
            HTTP.newCall(req).enqueue(new Callback() {
                @Override public void onFailure(Call call, IOException e) {
                    Log.w(TAG, "daftar token gagal: " + e);
                }

                @Override public void onResponse(Call call, Response res) {
                    try (Response r = res) {
                        if (r.isSuccessful()) {
                            sp.edit().putString("fcm_terdaftar", kunci).apply();
                            Log.i(TAG, "Token FCM terdaftar untuk " + who);
                        } else {
                            Log.w(TAG, "daftar token ditolak: HTTP " + r.code());
                        }
                    }
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "daftar token gagal: " + e);
        }
    }
}
