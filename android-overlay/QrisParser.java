package com.gcbarber.kasir;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Port dari parser di web app (oA/iA). Mengembalikan nominal rupiah atau null. */
final class QrisParser {
    private static final Pattern TOLAK = Pattern.compile("(tarik|penarikan|withdraw|pencairan|cashback|promo)", Pattern.CASE_INSENSITIVE);
    private static final Pattern TERIMA = Pattern.compile("(qris|diterima|menerima|masuk|pembayaran|payment|received)", Pattern.CASE_INSENSITIVE);
    private static final Pattern RP = Pattern.compile("(?:Rp|IDR)\\.?\\s*([0-9][0-9.,]*)", Pattern.CASE_INSENSITIVE);

    private QrisParser() {}

    static Long nominal(String judul, String teks) {
        String r = ((judul == null ? "" : judul) + " " + (teks == null ? "" : teks)).replaceAll("\\s+", " ").trim();
        if (r.isEmpty() || TOLAK.matcher(r).find() || !TERIMA.matcher(r).find()) return null;
        Matcher m = RP.matcher(r);
        if (!m.find()) return null;
        String s = m.group(1).replaceAll("[.,]+$", "");
        int n = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
        if (n >= 0 && s.substring(n + 1).matches("^\\d{1,2}$")) s = s.substring(0, n);
        String digits = s.replaceAll("[.,]", "");
        if (digits.isEmpty()) return null;
        try {
            long v = Long.parseLong(digits);
            return (v > 0 && v < 100000000L) ? v : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
