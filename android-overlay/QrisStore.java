package com.gcbarber.kasir;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Set;
import java.util.UUID;

/** Antrean notifikasi yang belum diambil aplikasi (tersimpan di HP, aman walau aplikasi tertutup). */
final class QrisStore {
    private static final String PREF = "qris_store";
    private static final String KEY = "pending";
    private static final int MAKS = 200;
    private static final Object LOCK = new Object();

    private QrisStore() {}

    static JSONArray read(Context c) {
        try {
            return new JSONArray(c.getSharedPreferences(PREF, Context.MODE_PRIVATE).getString(KEY, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static void write(Context c, JSONArray a) {
        c.getSharedPreferences(PREF, Context.MODE_PRIVATE).edit().putString(KEY, a.toString()).apply();
    }

    static JSONObject add(Context c, String pkg, String title, String text, long time) {
        synchronized (LOCK) {
            try {
                JSONObject o = new JSONObject();
                o.put("id", UUID.randomUUID().toString());
                o.put("pkg", pkg);
                o.put("title", title);
                o.put("text", text);
                o.put("time", time);
                o.put("spoken", QrisParser.nominal(title, text) != null); // sudah dibunyikan native
                JSONArray lama = read(c);
                JSONArray baru = new JSONArray();
                for (int i = Math.max(0, lama.length() - (MAKS - 1)); i < lama.length(); i++) baru.put(lama.get(i));
                baru.put(o);
                write(c, baru);
                return o;
            } catch (Exception e) {
                return null;
            }
        }
    }

    static void remove(Context c, Set<String> ids) {
        synchronized (LOCK) {
            try {
                JSONArray lama = read(c);
                JSONArray baru = new JSONArray();
                for (int i = 0; i < lama.length(); i++) {
                    JSONObject o = lama.getJSONObject(i);
                    if (!ids.contains(o.optString("id"))) baru.put(o);
                }
                write(c, baru);
            } catch (Exception ignored) {
            }
        }
    }
}
