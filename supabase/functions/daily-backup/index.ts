// daily-backup — pg_cron her gece 23:00 UTC (02:00 TR) tetikler (yedekler_sema.sql);
// yöneticiler Yönetim > Yedekler'den "Şimdi yedek al" ile de çalıştırabilir.
//
// yedek_kayit_sema.sql (2026-12): 6 MB'lık tek xlsx'i bellekte kurmak Edge
// Function bellek sınırını aşıyordu (4 Kasım'dan sonra hiç yedek oluşmadı).
// Artık (bkz. yedek.ts):
//   - tüm geçmiş: tablo başına CSV.gz (sayfa sayfa, akışla sıkıştırılır)
//   - son 90 gün: okunabilir xlsx (akışla yazılır)
// Çıkışlar: Storage "yedekler/gunluk/<TR tarihi>/" + Resend e-postası (ekler).
// Her çalışma yedek_kayitlari'na yazılır (başladı → başarılı / kısmi / hata);
// yarıda kalırsa (bellek / zaman) kayıt "basladi"da kalır ve yedek_bekci()
// onu "hata" yapıp yöneticilere bildirir.
// Saklama: günlükler 30 gün, her ayın 1'i 12 ay (yalnız Storage'a yazma
// başarılıysa uygulanır).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { base64, type Dosya, epostaMetni, formatBayt, type Okuyucu, type Satir, saklanirMi, TabloYokHatasi, trTarih, yedekUret } from "./yedek.ts";

const ALICI = "patolojiselcuktip@gmail.com";
const GONDEREN = "İstem Yedek <onboarding@resend.dev>"; // Resend ücretsiz plan: doğrulanmış alan adı yok
const SAYFA = 1000;
const EK_SINIRI = 25 * 1024 * 1024; // Resend toplam 40 MB; pay bırakılır
const MIME: Record<string, string> = { "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "csv.gz": "application/gzip" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (veri: unknown, status = 200) => Response.json(veri, { status, headers: CORS });
const hataMetni = (e: unknown) => String((e as Error)?.message ?? e);
// deno-lint-ignore no-explicit-any
type Db = any;

function jwtRol(token: string): string | null {
  try {
    const p = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p + "=".repeat((4 - p.length % 4) % 4))).role ?? null;
  } catch { return null; }
}

// PostgREST'ten sayfa sayfa okuyucu. Tablo yoksa (şema henüz kurulmadı) TabloYokHatasi.
function okuyucu(db: Db): Okuyucu {
  return {
    async *sayfalar(tablo, secim, sec = {}) {
      for (let ofs = 0; ; ofs += SAYFA) {
        let q = db.from(tablo).select(secim);
        if (sec.gte) q = q.gte(sec.gte[0], sec.gte[1]);
        for (const [k, artan] of sec.sira ?? []) q = q.order(k, { ascending: artan });
        const { data, error } = await q.range(ofs, ofs + SAYFA - 1);
        if (error) {
          if (ofs === 0 && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message))) throw new TabloYokHatasi(tablo);
          throw new Error(`${tablo} okunamadı: ${error.message}`);
        }
        if (!data?.length) return;
        yield data as Satir[];
        if (data.length < SAYFA) return;
      }
    },
  };
}

// Resend gövdesi akışla: ekler 48 KB'lık (3'ün katı) parçalarla base64'e
// çevrilerek yazılır — 10+ MB'lık JSON metni bellekte hiç oluşmaz.
function govdeAkisi(meta: Record<string, unknown>, ekler: Dosya[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const bas = JSON.stringify(meta).slice(0, -1) + ',"attachments":[';
  async function* parcalar() {
    yield bas;
    for (let i = 0; i < ekler.length; i++) {
      yield `${i ? "," : ""}{"filename":${JSON.stringify(ekler[i].ad)},"content":"`;
      const b = ekler[i].bayt;
      for (let o = 0; o < b.length; o += 49152) yield base64(b.subarray(o, o + 49152));
      yield `"}`;
    }
    yield "]}";
  }
  const it = parcalar();
  return new ReadableStream({
    async pull(c) { const s = await it.next(); if (s.done) c.close(); else c.enqueue(enc.encode(s.value)); },
  });
}

async function epostaGonder(db: Db, meta: Record<string, unknown>, ekler: Dosya[]): Promise<{ durum: string; yanit: string }> {
  const { data: anahtar, error: e1 } = await db.rpc("yedek_resend_anahtari");
  if (e1) throw new Error(`Resend anahtarı Vault'tan okunamadı: ${e1.message}`);
  if (!anahtar) throw new Error("Vault'ta istem_resend_key bulunamadı");
  const basliklar = { Authorization: `Bearer ${anahtar}`, "Content-Type": "application/json" };
  let res: Response;
  try {
    // deno-lint-ignore no-explicit-any
    res = await fetch("https://api.resend.com/emails", { method: "POST", headers: basliklar, body: govdeAkisi(meta, ekler), duplex: "half" } as any);
    if (res.status === 411 || res.status === 400) throw new Error(`akış reddedildi (${res.status}: ${(await res.text()).slice(0, 200)})`);
  } catch (e) {
    // Akışlı gövde kabul edilmezse tek parça gövdeyle bir kez daha.
    console.error("[daily-backup] akışlı e-posta gövdesi başarısız, tek parça deneniyor:", hataMetni(e));
    res = await fetch("https://api.resend.com/emails", { method: "POST", headers: basliklar, body: JSON.stringify({ ...meta, attachments: ekler.map((f) => ({ filename: f.ad, content: base64(f.bayt) })) }) });
  }
  const govde = await res.text();
  if (!res.ok) throw new Error(`Resend ${res.status}: ${govde.slice(0, 300)}`);
  return { durum: "ok", yanit: govde.slice(0, 300) };
}

// Saklama politikası — eski düz dosyalar (istem_otomatik_yedek_YYYY-MM-DD.xlsx)
// ve gunluk/YYYY-MM-DD/ klasörleri.
async function saklamaUygula(db: Db, bugun: string): Promise<string[]> {
  const st = db.storage.from("yedekler");
  const silinen: string[] = [];
  const listele = async (yol: string) => {
    const hepsi: Satir[] = [];
    for (;;) {
      const { data, error } = await st.list(yol, { limit: 100, offset: hepsi.length });
      if (error) throw new Error(`Storage listelenemedi (${yol || "/"}): ${error.message}`);
      hepsi.push(...(data ?? []));
      if (!data || data.length < 100) return hepsi;
    }
  };
  const kok = await listele("");
  const eski = kok.filter((f) => f.id && /^istem_otomatik_yedek_\d{4}-\d{2}-\d{2}\.xlsx$/.test(f.name))
    .filter((f) => !saklanirMi(f.name.match(/\d{4}-\d{2}-\d{2}/)![0], bugun)).map((f) => f.name);
  const klasorler = (await listele("gunluk")).filter((f) => !f.id && /^\d{4}-\d{2}-\d{2}$/.test(f.name) && !saklanirMi(f.name, bugun));
  const yollar = [...eski];
  for (const k of klasorler) (await listele(`gunluk/${k.name}`)).filter((f) => f.id).forEach((f) => yollar.push(`gunluk/${k.name}/${f.name}`));
  for (let i = 0; i < yollar.length; i += 100) {
    const { error } = await st.remove(yollar.slice(i, i + 100));
    if (error) throw new Error(`Eski yedekler silinemedi: ${error.message}`);
    silinen.push(...yollar.slice(i, i + 100));
  }
  return silinen;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const t0 = Date.now();
  const url = Deno.env.get("SUPABASE_URL")!;
  const servisKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(url, servisKey);
  const govdeIstek = await req.json().catch(() => ({}));
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");

  // Kim çağırıyor: cron (service_role) ya da yönetici (Yedekler > Şimdi yedek al)
  let tetik = "cron", tetikleyen: string | null = null;
  if (!(token === servisKey || jwtRol(token) === "service_role")) {
    const { data: u, error } = await db.auth.getUser(token);
    if (error || !u?.user) return json({ ok: false, hata: "oturum doğrulanamadı" }, 401);
    const { data: k } = await db.from("kullanicilar").select("id,is_admin,aktif").eq("auth_user_id", u.user.id).maybeSingle();
    if (!k?.is_admin || !k.aktif) return json({ ok: false, hata: "yalnız yönetici" }, 403);
    tetik = "elle"; tetikleyen = k.id;
  } else if (govdeIstek?.tetik === "elle") tetik = "elle";

  // Aynı anda iki yedek olmasın
  const { data: suren } = await db.from("yedek_kayitlari").select("id").eq("durum", "basladi")
    .gte("baslangic", new Date(Date.now() - 15 * 60000).toISOString()).limit(1);
  if (suren?.length) return json({ ok: false, hata: "Şu an süren bir yedek var — birkaç dakika sonra tekrar deneyin" }, 409);

  const { data: kayit, error: ek } = await db.from("yedek_kayitlari").insert({ tetik, tetikleyen_id: tetikleyen }).select("id").single();
  if (ek) console.error("[daily-backup] yedek_kayitlari yazılamadı (şema kurulu mu?):", ek.message);
  const kayitId = kayit?.id ?? null;
  const guncelle = async (v: Record<string, unknown>) => {
    if (!kayitId) return;
    const { error } = await db.from("yedek_kayitlari").update(v).eq("id", kayitId);
    if (error) console.error("[daily-backup] kayıt güncellenemedi:", error.message);
  };

  let tepe = 0;
  const olc = () => { try { tepe = Math.max(tepe, Deno.memoryUsage().rss); } catch { /* yok */ } };
  const olcZaman = setInterval(olc, 200);
  const simdi = new Date();
  const tarih = trTarih(simdi);
  const klasor = `gunluk/${tarih}`;

  try {
    const { dosyalar, ozet, notlar } = await yedekUret(okuyucu(db), { simdi, gun: 90 });
    olc();
    const toplam = dosyalar.reduce((t, f) => t + f.bayt.length, 0);
    const dosyaOzet = dosyalar.map((f) => ({ ad: f.ad, bayt: f.bayt.length, satir: f.satir }));

    // a) Storage
    let depolama = "ok";
    for (const f of dosyalar) {
      const { error } = await db.storage.from("yedekler").upload(`${klasor}/${f.ad}`, f.bayt, { contentType: MIME[f.tur], upsert: true });
      if (error) { depolama = `${f.ad}: ${error.message}`; console.error("[daily-backup] Storage'a yazılamadı:", f.ad, error.message); break; }
    }

    // b) E-posta — tüm dosyalar ek; toplam sınırı aşarsa yalnız xlsx (+ not)
    let ekler = dosyalar;
    if (toplam > EK_SINIRI) { ekler = dosyalar.filter((f) => f.tur === "xlsx"); notlar.push(`Ekler ${formatBayt(toplam)} — sınırı aştığı için yalnız Excel eklendi; CSV'ler Storage'da.`); }
    let eposta = "ok", epostaYanit = "";
    try {
      const r = await epostaGonder(db, {
        from: GONDEREN, to: [ALICI],
        subject: `İstem Günlük Yedek — ${tarih}${tetik === "elle" ? " (elle)" : ""}`,
        text: epostaMetni({ ozet, dosyalar, ekler: ekler.map((f) => f.ad), depolama, klasor, notlar }),
      }, ekler);
      epostaYanit = r.yanit;
    } catch (e) {
      eposta = hataMetni(e);
      console.error("[daily-backup] E-posta gönderilemedi:", e);
    }
    olc();

    // c) Saklama (yalnız bu çalışma Storage'a yazabildiyse)
    let silinen: string[] = [];
    if (depolama === "ok") {
      try { silinen = await saklamaUygula(db, tarih); } catch (e) { notlar.push(hataMetni(e)); console.error("[daily-backup] saklama:", e); }
    }

    const durum = depolama === "ok" && eposta === "ok" ? "basarili" : depolama === "ok" || eposta === "ok" ? "kismi" : "hata";
    clearInterval(olcZaman); olc();
    await guncelle({
      durum, bitis: new Date().toISOString(), sure_ms: Date.now() - t0, dosyalar: dosyaOzet, toplam_bayt: toplam,
      ek_bayt: ekler.reduce((t, f) => t + f.bayt.length, 0), depolama, eposta, eposta_yanit: epostaYanit || null,
      silinen: silinen.length ? silinen : null, bellek_mb: tepe ? Math.round(tepe / 1048576) : null,
      hata: durum === "basarili" ? (notlar.length ? notlar.join(" · ").slice(0, 1000) : null) : [depolama !== "ok" ? `Storage: ${depolama}` : "", eposta !== "ok" ? `E-posta: ${eposta}` : "", ...notlar].filter(Boolean).join(" · ").slice(0, 1000),
    });
    console.log(`[daily-backup] ${durum} ${tarih} ${dosyalar.length} dosya ${formatBayt(toplam)} ${Date.now() - t0} ms rss≈${Math.round(tepe / 1048576)} MB`);
    const status = durum === "basarili" ? 200 : durum === "kismi" ? 207 : 500;
    return json({ ok: durum === "basarili", durum, kayit: kayitId, klasor, dosyalar: dosyaOzet, toplam, depolama, eposta, eposta_yanit: epostaYanit, silinen: silinen.length, bellek_mb: Math.round(tepe / 1048576), ozet }, status);
  } catch (e) {
    clearInterval(olcZaman); olc();
    console.error("[daily-backup] Yedek üretilemedi:", e);
    await guncelle({ durum: "hata", bitis: new Date().toISOString(), sure_ms: Date.now() - t0, bellek_mb: tepe ? Math.round(tepe / 1048576) : null, hata: hataMetni(e).slice(0, 1000) });
    return json({ ok: false, kayit: kayitId, hata: hataMetni(e) }, 500);
  }
});
