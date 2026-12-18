// daily-backup — pg_cron her gece 23:00 UTC (02:00 TR) tetikler (yedekler_sema.sql);
// yöneticiler Yönetim > Yedekler'den "Şimdi yedek al" ile de çalıştırabilir.
//
// 2026-12-18 (yedek_kayit_sema.sql + yedek_parca_sema.sql): tek çağrıda tüm
// yedeği üretmek önce bellek (4 Kasım'dan sonra hiç yedek yok), sonra CPU
// süresi sınırına takıldı. Artık:
//  - DÜZENLEYİCİ çağrı (cron / yönetici): kayıt açar, her CSV tablosu ve her
//    Excel sayfası için kendine ALT ÇAĞRI yapar (her birinin kendi CPU /
//    bellek bütçesi var; en fazla 3 eşzamanlı), Excel'i hazır parçalardan
//    birleştirir, e-postayı gönderir, saklamayı uygular, kaydı kapatır.
//  - ALT ÇAĞRI {is:"csv"|"sayfa"} (yalnız service_role): satırları
//    veritabanında biçimlenmiş dilimlerle (yedek_csv_parca / yedek_xlsx_parca)
//    okuyup gzip'leyerek Storage'a yazar.
// Çıkışlar: Storage "yedekler/gunluk/<TR tarihi>/" + Resend e-postası.
// Saklama: günlükler 30 gün, her ayın 1'i 12 ay — ancak yeni sistemle ÜST
// ÜSTE 7 gece (cron) yedeği başarılıysa. yedekler/kalici/ asla silinmez.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  base64, csvGz, CSV_TABLOLARI, type DosyaBilgi, epostaMetni, formatBayt, gzip, gzipGirdi, type Parca, saklanirMi,
  SAYFALAR, sayfaXml, trTarih, xlsxSabitGirdiler, zipYaz,
} from "./yedek.ts";

const ALICI = "patolojiselcuktip@gmail.com";
const GONDEREN = "İstem Yedek <onboarding@resend.dev>"; // Resend ücretsiz plan: doğrulanmış alan adı yok
const GUN = 90;
const ESZAMANLI = 3;
const EK_SINIRI = 25 * 1024 * 1024; // Resend toplam 40 MB; pay bırakılır
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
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
const rss = () => { try { return Math.round(Deno.memoryUsage().rss / 1048576); } catch { return 0; } };

// ================================================================ ALT ÇAĞRILAR
async function csvIs(db: Db, g: { tablo: string; klasor: string; tarih: string }) {
  const t = CSV_TABLOLARI.find((x) => x.tablo === g.tablo);
  if (!t) throw new Error(`bilinmeyen tablo ${g.tablo}`);
  const cagir = async (ofs: number, lim: number, baslik: boolean): Promise<Parca | null> => {
    const { data, error } = await db.rpc("yedek_csv_parca", { p_tablo: t.tablo, p_ofs: ofs, p_lim: lim, p_baslik: baslik });
    if (error) throw new Error(`${t.tablo} okunamadı: ${error.message}`);
    return data;
  };
  const c = await csvGz(cagir, t.dilim);
  if (!c) return { ok: true, yok: true, tablo: t.tablo };
  const ad = `tum_gecmis_${t.tablo}_${g.tarih}.csv.gz`;
  const { error } = await db.storage.from("yedekler").upload(`${g.klasor}/${ad}`, c.bayt, { contentType: "application/gzip", upsert: true });
  if (error) throw new Error(`${ad} Storage'a yazılamadı: ${error.message}`);
  return { ok: true, ad, bayt: c.bayt.length, satir: c.satir, rss: rss() };
}

async function sayfaIs(db: Db, g: { kod: string; sinir: string; klasor: string }) {
  const t = SAYFALAR.find((x) => x.kod === g.kod);
  if (!t) throw new Error(`bilinmeyen sayfa ${g.kod}`);
  let satir = 0;
  async function* dilimler() {
    for (let ofs = 0; ; ofs += t!.dilim) {
      const { data, error } = await db.rpc("yedek_xlsx_parca", { p_sayfa: t!.kod, p_sinir: g.sinir, p_ofs: ofs, p_lim: t!.dilim });
      if (error) throw new Error(`${t!.ad} okunamadı: ${error.message}`);
      const p = data as Parca;
      satir += p.n;
      if (p.s) yield p.s;
      if (p.n < t!.dilim) return;
    }
  }
  const z = await gzip(sayfaXml(t, dilimler()));
  const { error } = await db.storage.from("yedekler").upload(`${g.klasor}/.parca/${t.kod}.gz`, z.bayt, { contentType: "application/gzip", upsert: true });
  if (error) throw new Error(`${t.ad} parçası yazılamadı: ${error.message}`);
  return { ok: true, kod: t.kod, satir, bayt: z.bayt.length, rss: rss() };
}

// ================================================================ DÜZENLEYİCİ
// Resend gövdesi akışla: ekler 48 KB'lık (3'ün katı) parçalarla base64'e
// çevrilir — 10+ MB'lık JSON metni bellekte hiç oluşmaz.
function govdeAkisi(meta: Record<string, unknown>, ekler: { ad: string; bayt: Uint8Array }[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  async function* parcalar() {
    yield JSON.stringify(meta).slice(0, -1) + ',"attachments":[';
    for (let i = 0; i < ekler.length; i++) {
      yield `${i ? "," : ""}{"filename":${JSON.stringify(ekler[i].ad)},"content":"`;
      const b = ekler[i].bayt;
      for (let o = 0; o < b.length; o += 49152) yield base64(b.subarray(o, o + 49152));
      yield `"}`;
    }
    yield "]}";
  }
  const it = parcalar();
  return new ReadableStream({ async pull(c) { const s = await it.next(); if (s.done) c.close(); else c.enqueue(enc.encode(s.value)); } });
}

async function epostaGonder(db: Db, meta: Record<string, unknown>, ekler: { ad: string; bayt: Uint8Array }[]): Promise<string> {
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
    console.error("[daily-backup] akışlı e-posta gövdesi başarısız, tek parça deneniyor:", hataMetni(e));
    res = await fetch("https://api.resend.com/emails", { method: "POST", headers: basliklar, body: JSON.stringify({ ...meta, attachments: ekler.map((f) => ({ filename: f.ad, content: base64(f.bayt) })) }) });
  }
  const govde = await res.text();
  if (!res.ok) throw new Error(`Resend ${res.status}: ${govde.slice(0, 300)}`);
  return govde.slice(0, 300);
}

// Kalıcı arşiv: eski sistemin son sağlam yedeği + ay başları (bir kez taşınır).
const KALICI = ["istem_otomatik_yedek_2026-11-04.xlsx", "istem_otomatik_yedek_2026-10-01.xlsx", "istem_otomatik_yedek_2026-11-01.xlsx"];
async function kaliciTasi(db: Db): Promise<string[]> {
  const st = db.storage.from("yedekler");
  const { data } = await st.list("", { limit: 1000 });
  const var_ = new Set((data ?? []).filter((f: { id: string }) => f.id).map((f: { name: string }) => f.name));
  const tasinan: string[] = [];
  for (const ad of KALICI) {
    if (!var_.has(ad)) continue;
    const { error } = await st.move(ad, `kalici/${ad}`);
    if (error) throw new Error(`${ad} kalici/'ye taşınamadı: ${error.message}`);
    tasinan.push(ad);
  }
  return tasinan;
}
// Silmeye izin: son 7 gece (cron) yedeği üst üste başarılı mı?
async function silmeyeIzin(db: Db): Promise<{ izin: boolean; ardisik: number }> {
  const { data, error } = await db.from("yedek_kayitlari").select("durum").eq("tur", "gunluk").eq("tetik", "cron")
    .neq("durum", "basladi").order("baslangic", { ascending: false }).limit(7);
  if (error) throw new Error(`yedek_kayitlari okunamadı: ${error.message}`);
  let ardisik = 0;
  for (const k of data ?? []) { if (k.durum !== "basarili") break; ardisik++; }
  return { izin: ardisik >= 7, ardisik };
}
// Saklama — kökteki eski düz dosyalar (istem_otomatik_yedek_YYYY-MM-DD.xlsx)
// ve gunluk/YYYY-MM-DD/ klasörleri. kalici/ hiç listelenmez (muaf).
async function saklamaUygula(db: Db, bugun: string): Promise<string[]> {
  const st = db.storage.from("yedekler");
  const listele = async (yol: string) => {
    const hepsi: { id: string | null; name: string }[] = [];
    for (;;) {
      const { data, error } = await st.list(yol, { limit: 100, offset: hepsi.length });
      if (error) throw new Error(`Storage listelenemedi (${yol || "/"}): ${error.message}`);
      hepsi.push(...(data ?? []));
      if (!data || data.length < 100) return hepsi;
    }
  };
  const eski = (await listele("")).filter((f) => f.id && /^istem_otomatik_yedek_\d{4}-\d{2}-\d{2}\.xlsx$/.test(f.name))
    .filter((f) => !saklanirMi(f.name.match(/\d{4}-\d{2}-\d{2}/)![0], bugun)).map((f) => f.name);
  const klasorler = (await listele("gunluk")).filter((f) => !f.id && /^\d{4}-\d{2}-\d{2}$/.test(f.name) && !saklanirMi(f.name, bugun));
  const yollar = [...eski];
  for (const k of klasorler) (await listele(`gunluk/${k.name}`)).filter((f) => f.id).forEach((f) => yollar.push(`gunluk/${k.name}/${f.name}`));
  for (let i = 0; i < yollar.length; i += 100) {
    const { error } = await st.remove(yollar.slice(i, i + 100));
    if (error) throw new Error(`Eski yedekler silinemedi: ${error.message}`);
  }
  return yollar;
}

async function indir(db: Db, yol: string): Promise<Uint8Array> {
  const { data, error } = await db.storage.from("yedekler").download(yol);
  if (error || !data) throw new Error(`${yol} indirilemedi: ${error?.message ?? "boş"}`);
  return new Uint8Array(await data.arrayBuffer());
}

async function duzenle(db: Db, url: string, servisKey: string, tetik: string, tetikleyen: string | null) {
  const t0 = Date.now();
  // Aynı anda iki yedek olmasın
  const { data: suren } = await db.from("yedek_kayitlari").select("id").eq("durum", "basladi")
    .gte("baslangic", new Date(Date.now() - 15 * 60000).toISOString()).limit(1);
  if (suren?.length) return json({ ok: false, hata: "Şu an süren bir yedek var — birkaç dakika sonra tekrar deneyin" }, 409);
  const { data: kayit, error: ek } = await db.from("yedek_kayitlari").insert({ tetik, tetikleyen_id: tetikleyen }).select("id").single();
  if (ek) console.error("[daily-backup] yedek_kayitlari yazılamadı:", ek.message);
  const kayitId = kayit?.id ?? null;
  const guncelle = async (v: Record<string, unknown>) => {
    if (!kayitId) return;
    const { error } = await db.from("yedek_kayitlari").update(v).eq("id", kayitId);
    if (error) console.error("[daily-backup] kayıt güncellenemedi:", error.message);
  };
  let tepe = rss();
  const simdi = new Date();
  const tarih = trTarih(simdi);
  const klasor = `gunluk/${tarih}`;
  const sinir = new Date(simdi.getTime() - GUN * 86400000).toISOString();
  const notlar: string[] = [];

  try {
    // 1) Alt çağrılar (en fazla ESZAMANLI tane aynı anda)
    const isler: Record<string, unknown>[] = [
      ...SAYFALAR.map((s) => ({ is: "sayfa", kod: s.kod, sinir, klasor })),
      ...CSV_TABLOLARI.map((c) => ({ is: "csv", tablo: c.tablo, klasor, tarih })),
    ];
    // deno-lint-ignore no-explicit-any
    const sonuclar: any[] = new Array(isler.length);
    let sira = 0;
    const isci = async () => {
      for (;;) {
        const i = sira++;
        if (i >= isler.length) return;
        try {
          const r = await fetch(`${url}/functions/v1/daily-backup`, {
            method: "POST", headers: { Authorization: `Bearer ${servisKey}`, "Content-Type": "application/json" }, body: JSON.stringify(isler[i]),
          });
          const g = await r.json().catch(() => ({ ok: false, hata: `HTTP ${r.status}` }));
          sonuclar[i] = r.ok ? g : { ok: false, hata: g.hata || g.message || g.code || `HTTP ${r.status}` };
        } catch (e) { sonuclar[i] = { ok: false, hata: hataMetni(e) }; }
      }
    };
    await Promise.all(Array.from({ length: ESZAMANLI }, isci));
    const hatalar = sonuclar.map((s, i) => (s?.ok ? null : `${isler[i].kod ?? isler[i].tablo}: ${s?.hata ?? "yanıt yok"}`)).filter(Boolean) as string[];
    sonuclar.forEach((s) => { if (s?.yok) notlar.push(`${s.tablo}: tablo yok — atlandı`); if (s?.rss) tepe = Math.max(tepe, s.rss); });

    // 2) Excel'i hazır sayfa parçalarından birleştir
    const dosyalar: DosyaBilgi[] = [];
    const icerik = new Map<string, Uint8Array>();
    const xlsxAd = `istem_yedek_son${GUN}gun_${tarih}.xlsx`;
    let depolama = "ok";
    const sayfaHata = SAYFALAR.some((s) => !sonuclar.find((r) => r?.kod === s.kod && r.ok));
    if (!sayfaHata) {
      const girdiler = await xlsxSabitGirdiler(SAYFALAR);
      for (let i = 0; i < SAYFALAR.length; i++) girdiler.push(gzipGirdi(`xl/worksheets/sheet${i + 1}.xml`, await indir(db, `${klasor}/.parca/${SAYFALAR[i].kod}.gz`)));
      const xlsx = zipYaz(girdiler);
      const { error } = await db.storage.from("yedekler").upload(`${klasor}/${xlsxAd}`, xlsx, { contentType: XLSX_MIME, upsert: true });
      if (error) hatalar.push(`${xlsxAd}: ${error.message}`);
      icerik.set(xlsxAd, xlsx);
      dosyalar.push({ ad: xlsxAd, bayt: xlsx.length, satir: sonuclar.filter((r) => r?.kod).reduce((t, r) => t + (r.satir || 0), 0) });
      await db.storage.from("yedekler").remove(SAYFALAR.map((s) => `${klasor}/.parca/${s.kod}.gz`));
    }
    tepe = Math.max(tepe, rss());
    for (const s of sonuclar) if (s?.ok && s.ad) dosyalar.push({ ad: s.ad, bayt: s.bayt, satir: s.satir });
    if (hatalar.length) depolama = `eksik: ${hatalar.join(" · ")}`.slice(0, 600);
    const toplam = dosyalar.reduce((t, f) => t + f.bayt, 0);

    // 3) E-posta — tüm dosyalar ek; sınırı aşarsa yalnız Excel (+ not)
    let ekAdlar = dosyalar.map((f) => f.ad);
    if (toplam > EK_SINIRI) { ekAdlar = ekAdlar.filter((a) => a === xlsxAd); notlar.push(`Ekler ${formatBayt(toplam)} — sınırı aştığı için yalnız Excel eklendi; CSV'ler Storage'da.`); }
    const ekler: { ad: string; bayt: Uint8Array }[] = [];
    for (const ad of ekAdlar) ekler.push({ ad, bayt: icerik.get(ad) ?? await indir(db, `${klasor}/${ad}`) });
    tepe = Math.max(tepe, rss());
    const { data: ozet } = await db.rpc("yedek_ozet", { p_sinir: sinir });
    let eposta = "ok", epostaYanit = "";
    try {
      epostaYanit = await epostaGonder(db, {
        from: GONDEREN, to: [ALICI],
        subject: `İstem Günlük Yedek — ${tarih}${tetik === "elle" ? " (elle)" : ""}${depolama === "ok" ? "" : " — EKSİK"}`,
        text: epostaMetni({ ozet, gun: GUN, dosyalar, ekler: ekAdlar, depolama, klasor, notlar }),
      }, ekler);
    } catch (e) {
      eposta = hataMetni(e);
      console.error("[daily-backup] E-posta gönderilemedi:", e);
    }
    tepe = Math.max(tepe, rss());
    const ekBayt = ekler.reduce((t, f) => t + f.bayt.length, 0);
    ekler.length = 0; icerik.clear();

    // 4) Kalıcı arşiv + durum + saklama
    if (depolama === "ok") {
      try { const t = await kaliciTasi(db); if (t.length) notlar.push(`kalici/'ye taşındı: ${t.join(", ")}`); } catch (e) { notlar.push(hataMetni(e)); }
    }
    const durum = depolama === "ok" && eposta === "ok" ? "basarili" : depolama === "ok" || eposta === "ok" ? "kismi" : "hata";
    await guncelle({ durum }); // silme koşulu bu çalışmayı da saysın
    let silinen: string[] = [];
    if (depolama === "ok") {
      try {
        const { izin, ardisik } = await silmeyeIzin(db);
        if (izin) silinen = await saklamaUygula(db, tarih);
        else notlar.push(`Saklama bekliyor: üst üste ${ardisik}/7 başarılı gece — o zamana kadar hiçbir dosya silinmez`);
      } catch (e) { notlar.push(hataMetni(e)); }
    }
    await guncelle({
      durum, bitis: new Date().toISOString(), sure_ms: Date.now() - t0, dosyalar, toplam_bayt: toplam, ek_bayt: ekBayt,
      depolama, eposta, eposta_yanit: epostaYanit || null, silinen: silinen.length ? silinen : null, bellek_mb: tepe || null,
      hata: [depolama !== "ok" ? `Storage: ${depolama}` : "", eposta !== "ok" ? `E-posta: ${eposta}` : "", ...notlar].filter(Boolean).join(" · ").slice(0, 1000) || null,
    });
    console.log(`[daily-backup] ${durum} ${tarih} ${dosyalar.length} dosya ${formatBayt(toplam)} ${Date.now() - t0} ms rss≤${tepe} MB`);
    return json({ ok: durum === "basarili", durum, kayit: kayitId, klasor, dosyalar, toplam, ek_bayt: ekBayt, depolama, eposta, eposta_yanit: epostaYanit, silinen: silinen.length, bellek_mb: tepe, sure_ms: Date.now() - t0, notlar }, durum === "basarili" ? 200 : durum === "kismi" ? 207 : 500);
  } catch (e) {
    console.error("[daily-backup] Yedek üretilemedi:", e);
    await guncelle({ durum: "hata", bitis: new Date().toISOString(), sure_ms: Date.now() - t0, bellek_mb: tepe || null, hata: hataMetni(e).slice(0, 1000) });
    return json({ ok: false, kayit: kayitId, hata: hataMetni(e) }, 500);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = Deno.env.get("SUPABASE_URL")!;
  const servisKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(url, servisKey);
  const govde = await req.json().catch(() => ({}));
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const servisMi = token === servisKey || jwtRol(token) === "service_role";

  // Alt çağrılar — yalnız service_role (düzenleyici)
  if (govde?.is === "csv" || govde?.is === "sayfa") {
    if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
    try { return json(govde.is === "csv" ? await csvIs(db, govde) : await sayfaIs(db, govde)); }
    catch (e) { console.error("[daily-backup] alt çağrı", govde.is, govde.tablo ?? govde.kod, e); return json({ ok: false, hata: hataMetni(e) }, 500); }
  }

  // Düzenleyici: cron (service_role) ya da yönetici (Yedekler > Şimdi yedek al)
  if (servisMi) return await duzenle(db, url, servisKey, govde?.tetik === "elle" ? "elle" : "cron", null);
  const { data: u, error } = await db.auth.getUser(token);
  if (error || !u?.user) return json({ ok: false, hata: "oturum doğrulanamadı" }, 401);
  const { data: k } = await db.from("kullanicilar").select("id,is_admin,aktif").eq("auth_user_id", u.user.id).maybeSingle();
  if (!k?.is_admin || !k.aktif) return json({ ok: false, hata: "yalnız yönetici" }, 403);
  return await duzenle(db, url, servisKey, "elle", k.id);
});
