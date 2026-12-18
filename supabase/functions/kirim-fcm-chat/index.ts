// Edge Function: dipicu Database Webhook (INSERT di chat_messages, transactions, qris_masuk) -> kirim FCM
// prioritas tinggi ke HP. Chat: semua HP kecuali pengirim. Transaksi & QRIS: semua HP.
// Pesan FCM hanya "pembangun"; isinya diambil aplikasi sendiri.
// Secret yang dibutuhkan: FCM_SERVICE_ACCOUNT (isi lengkap file JSON service account Firebase).
import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5";

const sa = JSON.parse(Deno.env.get("FCM_SERVICE_ACCOUNT") ?? "{}");
let cache: { token: string; exp: number } | null = null;

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

async function accessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cache && cache.exp - 60 > now) return cache.token;
  const key = await importPKCS8(sa.private_key, "RS256");
  const jwt = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("token OAuth gagal: " + JSON.stringify(j));
  cache = { token: j.access_token, exp: now + (j.expires_in ?? 3600) };
  return cache.token;
}

Deno.serve(async (req) => {
  try {
    if (!sa.private_key || !sa.client_email || !sa.project_id) return json({ error: "FCM_SERVICE_ACCOUNT belum diisi" }, 500);
    const p = await req.json();
    const JENIS: Record<string, string> = { chat_messages: "chat", transactions: "tx", qris_masuk: "qris" };
    const jenis = JENIS[String(p?.table ?? "")];
    if (p?.type !== "INSERT" || !jenis) return json({ ok: true, lewati: true });
    const rec = p.record ?? {};
    const pengirim = String(rec.sender ?? "").trim().toLowerCase();
    // Catatan "QRIS GoPay" sudah dibangunkan lewat tabel qris_masuk
    if (jenis === "tx" && String(rec.service ?? "").trim().toLowerCase() === "qris gopay") {
      return json({ ok: true, lewati: true });
    }

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: rows, error } = await db.from("fcm_tokens").select("token, who");
    if (error) throw error;
    const tujuan = (rows ?? []).filter((r) => jenis !== "chat" || String(r.who).toLowerCase() !== pengirim);
    if (!tujuan.length) return json({ ok: true, terkirim: 0 });

    const at = await accessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
    let terkirim = 0;
    const mati: string[] = [];
    await Promise.all(tujuan.map(async (t) => {
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: t.token,
            data: { type: jenis, id: String(rec.id ?? "") },
            android: { priority: "HIGH", ttl: "3600s", collapse_key: jenis },
          },
        }),
      });
      if (res.ok) { terkirim++; return; }
      const teks = await res.text();
      if (res.status === 404 || teks.includes("UNREGISTERED")) mati.push(t.token);
      else console.log("FCM gagal", res.status, teks);
    }));
    if (mati.length) await db.from("fcm_tokens").delete().in("token", mati);
    return json({ ok: true, terkirim, dihapus: mati.length });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});
