// push-gonder — Web Push bildirimleri (bkz. push_sema.sql).
// Supabase panel editörüne olduğu gibi yapıştırılabilsin diye TEK dosya;
// şifreleme (RFC 8291, aes128gcm) ve VAPID imzası (RFC 8292, ES256) dış
// paket olmadan, yerleşik WebCrypto ile.
//
// Gövdeye göre üç iş ("Verify JWT" AÇIK kalmalı — çağıranı ağ geçidi doğrular):
//  {"istem_id": "..."}    istem_kalemleri trigger'ı (service_role) → ilgili abonelere
//  {"istem_id": "...", "toplu_id": "..."}
//                         toplu gönderim (toplu_sema.sql) → gönderim başına TEK bildirim:
//                         "FD · 4 vaka, 12 test (toplu)" (istem_id = gönderimin ilk istemi)
//  {"duyuru_id": "...", "olay": "kritik" | "cozuldu" | "yeni_test"}
//                         duyuru tetikleyicisi (duyuru_sema.sql, service_role):
//                         kritik → aboneliği olan TÜM aktif kullanıcılar (yazan hariç,
//                         grup tercihinden bağımsız): "Kritik duyuru" / "CD3 · çalışmıyor";
//                         cozuldu → o testi son 7 günde istemiş kişiler (çözen hariç):
//                         "CD3 duyurusu çözüldü"
//                         stok_geldi (katalog_stok_kromojen_sema.sql) → herkese "✓ X tekrar
//                         mevcut"; o testin BEKLEYEN kalemi olan isteyenlere "— bekleyen N kaleminiz var"
//                         yeni (duyuru_bildirim_sema.sql) → bilgi / uyarı duyurusu: yazan hariç
//                         herkese "Bilgi" / "Duyuru" — "Test · başlık"
//                         kritik_guncelleme → aktif kritik duyuruya güncelleme: herkese (yazan hariç)
//                         Duyuru tercihi (duyuru_bildirim_tercihi): "tumu" (kayıt yoksa) / "kritik" /
//                         "kapali" — kritik ve kritik güncellemesi HER ZAMAN gider; bilgi, uyarı,
//                         yeni test, stok geldi ve uyarı/bilgi çözülmesi yalnız "tumu" seçenlere.
//  {"talep_id": "...", "olay": "katalog_talep" | "katalog_talep_sonuc"}
//                         kataloğa ekleme talebi → katalog düzenleme yetkililerine;
//                         sonuç (eklendi / var / reddedildi) → talep edene
//  {"islem": "anahtar"}   kurulum (service_role) → VAPID anahtarı yoksa üretip Vault'a
//                         yazar (istem_vapid_private / istem_vapid_public); özel anahtar
//                         HİÇBİR yere dönmez/loglanmaz
//  {"islem": "test"}      uygulamadaki kullanıcı (kendi oturumu) → yalnız kendi cihazlarına deneme;
//                         sonuç cihaz başına döner (gönderildi / reddedildi / süresi dolmuş)
//  {"tamamlandi_istem": "...", "yapan": "..."}
//                         bildirim_kayit_sema.sql: istemin son açık kalemi tamamlandı → isteyen
//                         ve adına istenen uzman (tamamlayan hariç, ayarı açık olanlar)
//  {"yedek_hata": [id...]} yedek_bekci() → yöneticiler
//  {"stok_azaldi": test_id, "duyuru_id": "..."}
//                         stok_takip_sema.sql: stok eşiğin altına indi → yalnız immün ekibi
//
// Her cihaza gönderimin sonucu push_gonderim_kayitlari'na yazılır (30 gün; tablo
// yoksa sessizce atlanır).
//
// Alıcılar: bildirim_tercihleri'nde istemin gruplarından birini seçmiş, aktif ve
// istemi AÇAN KİŞİ OLMAYAN kullanıcılar. Metin alıcının kendi gruplarına göre:
// "17730/26 · 3 İHK (Acil)"; toplu gönderimde "FD · 4 vaka, 12 test (toplu)"
// (sayılar alıcının gruplarındaki vaka / kalem). 404/410 dönen abonelik silinir.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ILETISIM = "mailto:patolojiselcuktip@gmail.com"; // VAPID "sub" — push servisi sorun olursa bunu görür
const TTL_SN = 6 * 3600;                                // 6 saatte ulaşamazsa bildirim bayatlar, düşer
const ESZAMANLI = 10;

// ================================================================
// base64url
// ================================================================
export function b64uEncode(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64uDecode(s: string): Uint8Array {
  const t = s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const b = atob(t + "===".slice((t.length + 3) % 4));
  const u8 = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
  return u8;
}
const birlestir = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of p) { out.set(x, o); o += x.length; }
  return out;
};
const metin = (s: string) => new TextEncoder().encode(s);

// ================================================================
// VAPID (RFC 8292) — ES256 imzalı JWT
// ================================================================
export async function vapidAnahtarUret(): Promise<{ acik: string; ozelJwk: string }> {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const acik = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return { acik: b64uEncode(acik), ozelJwk: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, d: jwk.d, x: jwk.x, y: jwk.y }) };
}

export interface Vapid { ozel: CryptoKey; acik: string }
export async function vapidYukle(ozelJwk: string, acik: string): Promise<Vapid> {
  const ozel = await crypto.subtle.importKey("jwk", JSON.parse(ozelJwk), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { ozel, acik };
}

export async function vapidJwt(vapid: Vapid, aud: string, simdiSn = Math.floor(Date.now() / 1000)): Promise<string> {
  const bas = b64uEncode(metin(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const govde = b64uEncode(metin(JSON.stringify({ aud, exp: simdiSn + 12 * 3600, sub: ILETISIM })));
  // WebCrypto ECDSA imzası zaten JWS'in istediği ham r||s (64 bayt) biçiminde.
  const imza = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, vapid.ozel, metin(`${bas}.${govde}`)));
  return `${bas}.${govde}.${b64uEncode(imza)}`;
}

// ================================================================
// Şifreleme (RFC 8291, aes128gcm — tek kayıt)
// test için: tuz ve gönderen anahtar çifti dışarıdan verilebilir (RFC Ek A)
// ================================================================
async function hkdf(tuz: Uint8Array, ikm: Uint8Array, bilgi: Uint8Array, uzunluk: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: tuz, info: bilgi }, k, uzunluk * 8));
}

export async function sifrele(
  icerik: Uint8Array, p256dh: string, auth: string,
  test?: { tuz: Uint8Array; gonderenOzel: CryptoKey; gonderenAcik: Uint8Array },
): Promise<Uint8Array> {
  const uaAcik = b64uDecode(p256dh);
  const authSir = b64uDecode(auth);
  const uaKey = await crypto.subtle.importKey("raw", uaAcik, { name: "ECDH", namedCurve: "P-256" }, false, []);

  let asOzel: CryptoKey, asAcik: Uint8Array;
  if (test) { asOzel = test.gonderenOzel; asAcik = test.gonderenAcik; }
  else {
    const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
    asOzel = kp.privateKey;
    asAcik = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  }
  const tuz = test ? test.tuz : crypto.getRandomValues(new Uint8Array(16));

  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asOzel, 256));
  const ikm = await hkdf(authSir, ecdh, birlestir(metin("WebPush: info\0"), uaAcik, asAcik), 32);
  const cek = await hkdf(tuz, ikm, metin("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(tuz, ikm, metin("Content-Encoding: nonce\0"), 12);

  const anahtar = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sifreli = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, anahtar, birlestir(icerik, new Uint8Array([2]))));

  // başlık: tuz(16) | kayıt boyu rs=4096 (4 bayt) | idlen=65 | gönderen açık anahtarı(65)
  const baslik = birlestir(tuz, new Uint8Array([0, 0, 0x10, 0, 65]), asAcik);
  return birlestir(baslik, sifreli);
}

// ================================================================
// Tek aboneliğe gönderim
// ================================================================
export interface Abonelik { id?: string; endpoint: string; keys: { p256dh: string; auth: string } }
export async function pushGonder(ab: Abonelik, yuk: unknown, vapid: Vapid, acil = false): Promise<number> {
  const aud = new URL(ab.endpoint).origin;
  const body = await sifrele(metin(JSON.stringify(yuk)), ab.keys.p256dh, ab.keys.auth);
  const res = await fetch(ab.endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${await vapidJwt(vapid, aud)}, k=${vapid.acik}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(TTL_SN),
      Urgency: acil ? "high" : "normal",
    },
    body,
  });
  await res.body?.cancel();
  return res.status;
}

// ================================================================
// Bildirim metni — alıcının kendi gruplarına göre
// "17730/26 · 3 İHK (Acil)" · "17730/26 · 2 İHK · 1 HK (Çok Acil)"
// (veritabanında öncelik 'stat' — görünen ad "Çok Acil")
// ================================================================
export function bildirimMetni(patNo: string, oncelik: string, sayac: Map<string, number>, gruplar: Map<string, { kisa: string; sira: number }>): string {
  const parca = [...sayac].sort((a, b) => (gruplar.get(a[0])?.sira ?? 999) - (gruplar.get(b[0])?.sira ?? 999))
    .map(([g, n]) => `${n} ${gruplar.get(g)?.kisa || g}`);
  const onc = oncelik === "stat" ? " (Çok Acil)" : oncelik === "acil" ? " (Acil)" : "";
  return `${patNo} · ${parca.join(" · ")}${onc}`;
}

// Toplu gönderim: "FD · 4 vaka, 12 test (toplu)" — acil / çok acil vaka varsa sonda.
export function topluBildirimMetni(kim: string, vaka: number, test: number, acil: number, stat: number): string {
  const ek = [stat ? `${stat} çok acil` : "", acil ? `${acil} acil` : ""].filter(Boolean).join(", ");
  return `${kim} · ${vaka} vaka, ${test} test (toplu)${ek ? ` · ${ek}` : ""}`;
}

// deno-lint-ignore no-explicit-any
type Db = any;

async function anahtarlariOku(db: Db): Promise<Vapid | null> {
  const { data, error } = await db.rpc("push_anahtarlari");
  if (error) throw new Error(`VAPID anahtarı okunamadı: ${error.message}`);
  if (!data?.private || !data?.public) return null;
  return await vapidYukle(data.private, data.public);
}

// Abonelik listesine gönderir; 404/410 olanları siler. Bir alıcıdaki hata
// diğerlerini durdurmaz. Her cihazın sonucu push_gonderim_kayitlari'na
// (bildirim_kayit_sema.sql) yazılır ve "detaylar"da döner.
type Sonuc = { abonelik_id?: string; cihaz: string; durum: "gonderildi" | "reddedildi" | "suresi_doldu" | "hata"; http_kod: number | null; hata: string | null };
async function topluGonder(db: Db, vapid: Vapid, isler: { ab: Abonelik & { kullanici_id?: string }; yuk: unknown; acil: boolean }[], olay = "diger") {
  let gonderilen = 0, silinen = 0;
  const hatalar: string[] = [];
  const detaylar: Sonuc[] = [];
  const kayitlar: Record<string, unknown>[] = [];
  for (let i = 0; i < isler.length; i += ESZAMANLI) {
    const dilim = isler.slice(i, i + ESZAMANLI);
    const sonuc = await Promise.allSettled(dilim.map((x) => pushGonder(x.ab, x.yuk, vapid, x.acil)));
    for (let j = 0; j < sonuc.length; j++) {
      const s = sonuc[j], ab = dilim[j].ab;
      let host = "";
      try { host = new URL(ab.endpoint).host; } catch { /* geçersiz uç */ }
      let d: Sonuc;
      if (s.status === "rejected") {
        const m = String((s.reason as Error)?.message ?? s.reason);
        hatalar.push(m);
        d = { abonelik_id: ab.id, cihaz: host, durum: "hata", http_kod: null, hata: m.slice(0, 300) };
      } else if (s.value === 404 || s.value === 410) {
        await db.from("push_abonelikleri").delete().eq("id", ab.id);
        silinen++;
        d = { abonelik_id: ab.id, cihaz: host, durum: "suresi_doldu", http_kod: s.value, hata: "Abonelik süresi dolmuş — silindi" };
      } else if (s.value >= 200 && s.value < 300) {
        gonderilen++;
        d = { abonelik_id: ab.id, cihaz: host, durum: "gonderildi", http_kod: s.value, hata: null };
      } else {
        hatalar.push(`HTTP ${s.value} (${host})`);
        d = { abonelik_id: ab.id, cihaz: host, durum: "reddedildi", http_kod: s.value, hata: "Push servisi reddetti" };
      }
      detaylar.push(d);
      kayitlar.push({ ...d, kullanici_id: ab.kullanici_id ?? null, olay });
    }
  }
  if (kayitlar.length) {
    const { error } = await db.from("push_gonderim_kayitlari").insert(kayitlar);
    if (error && !/does not exist|could not find the table/i.test(error.message)) console.error("[push-gonder] kayıt yazılamadı:", error.message);
  }
  return { gonderilen, silinen, hatalar, detaylar };
}

async function istemBildir(db: Db, istemId: string) {
  const { data: istem, error: e1 } = await db.from("istemler").select("id,patoloji_no,oncelik,istem_yapan_id").eq("id", istemId).maybeSingle();
  if (e1) throw new Error(`istem okunamadı: ${e1.message}`);
  if (!istem) return { gonderilen: 0, silinen: 0, hatalar: ["istem bulunamadı (silinmiş olabilir)"] };
  const { data: kalemler, error: e2 } = await db.from("istem_kalemleri").select("grup").eq("istem_id", istemId);
  if (e2) throw new Error(`kalemler okunamadı: ${e2.message}`);
  const sayac = new Map<string, number>();
  (kalemler ?? []).forEach((k: { grup: string }) => sayac.set(k.grup, (sayac.get(k.grup) ?? 0) + 1));
  if (!sayac.size) return { gonderilen: 0, silinen: 0, hatalar: [] };

  // Alıcı → seçtiği gruplar (istemi açan hariç)
  const { data: tercihler, error: e3 } = await db.from("bildirim_tercihleri").select("kullanici_id,grup_kod").in("grup_kod", [...sayac.keys()]);
  if (e3) throw new Error(`tercihler okunamadı: ${e3.message}`);
  const aliciGrup = new Map<string, Set<string>>();
  (tercihler ?? []).forEach((t: { kullanici_id: string; grup_kod: string }) => {
    if (t.kullanici_id === istem.istem_yapan_id) return;
    if (!aliciGrup.has(t.kullanici_id)) aliciGrup.set(t.kullanici_id, new Set());
    aliciGrup.get(t.kullanici_id)!.add(t.grup_kod);
  });
  if (!aliciGrup.size) return { gonderilen: 0, silinen: 0, hatalar: [] };

  const { data: aktifler } = await db.from("kullanicilar").select("id").in("id", [...aliciGrup.keys()]).eq("aktif", true);
  const aktif = new Set((aktifler ?? []).map((u: { id: string }) => u.id));
  const { data: abonelikler, error: e4 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", [...aktif]);
  if (e4) throw new Error(`abonelikler okunamadı: ${e4.message}`);
  if (!abonelikler?.length) return { gonderilen: 0, silinen: 0, hatalar: [] };

  const vapid = await anahtarlariOku(db);
  if (!vapid) throw new Error("VAPID anahtarı yok — kurulum adımı ({\"islem\":\"anahtar\"}) yapılmamış");
  const { data: tg } = await db.from("test_gruplari").select("kod,ad,kisa_ad,sira");
  const gruplar = new Map<string, { kisa: string; sira: number }>(
    (tg ?? []).map((g: { kod: string; ad: string; kisa_ad: string | null; sira: number }) => [g.kod, { kisa: g.kisa_ad || g.ad, sira: g.sira }]));

  const acil = istem.oncelik === "acil" || istem.oncelik === "stat";
  const isler = abonelikler.map((ab: Abonelik & { kullanici_id: string }) => {
    const benim = new Map([...sayac].filter(([g]) => aliciGrup.get(ab.kullanici_id)?.has(g)));
    return {
      ab, acil,
      yuk: { title: "Yeni istek", body: bildirimMetni(istem.patoloji_no, istem.oncelik, benim, gruplar), tag: `istem-${istem.id}`, url: "./", istem_id: istem.id },
    };
  });
  return await topluGonder(db, vapid, isler, "istem");
}

// Toplu gönderim (toplu_sema.sql) — gönderim başına TEK bildirim. Alıcı ve
// sayılar tek istemdeki gibi gruplara göre: alıcının seçtiği gruplarda kaç
// vaka / kaç kalem var.
async function topluBildir(db: Db, topluId: string) {
  const { data: istemler, error: e1 } = await db.from("istemler").select("id,patoloji_no,oncelik,istem_yapan_id").eq("toplu_id", topluId);
  if (e1) throw new Error(`toplu istemler okunamadı: ${e1.message}`);
  if (!istemler?.length) return { gonderilen: 0, silinen: 0, hatalar: ["toplu gönderim bulunamadı (silinmiş olabilir)"] };
  const yapan = istemler[0].istem_yapan_id as string;
  const onc = new Map<string, string>(istemler.map((i: { id: string; oncelik: string }) => [i.id, i.oncelik]));
  const { data: kalemler, error: e2 } = await db.from("istem_kalemleri").select("istem_id,grup").in("istem_id", [...onc.keys()]);
  if (e2) throw new Error(`kalemler okunamadı: ${e2.message}`);
  const tumGruplar = [...new Set((kalemler ?? []).map((k: { grup: string }) => k.grup))];
  if (!tumGruplar.length) return { gonderilen: 0, silinen: 0, hatalar: [] };

  const { data: tercihler, error: e3 } = await db.from("bildirim_tercihleri").select("kullanici_id,grup_kod").in("grup_kod", tumGruplar);
  if (e3) throw new Error(`tercihler okunamadı: ${e3.message}`);
  const aliciGrup = new Map<string, Set<string>>();
  (tercihler ?? []).forEach((t: { kullanici_id: string; grup_kod: string }) => {
    if (t.kullanici_id === yapan) return;
    if (!aliciGrup.has(t.kullanici_id)) aliciGrup.set(t.kullanici_id, new Set());
    aliciGrup.get(t.kullanici_id)!.add(t.grup_kod);
  });
  if (!aliciGrup.size) return { gonderilen: 0, silinen: 0, hatalar: [] };

  const { data: aktifler } = await db.from("kullanicilar").select("id").in("id", [...aliciGrup.keys()]).eq("aktif", true);
  const aktif = new Set((aktifler ?? []).map((u: { id: string }) => u.id));
  const { data: abonelikler, error: e4 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", [...aktif]);
  if (e4) throw new Error(`abonelikler okunamadı: ${e4.message}`);
  if (!abonelikler?.length) return { gonderilen: 0, silinen: 0, hatalar: [] };

  const vapid = await anahtarlariOku(db);
  if (!vapid) throw new Error("VAPID anahtarı yok — kurulum adımı ({\"islem\":\"anahtar\"}) yapılmamış");
  const { data: kisi } = await db.from("kullanicilar").select("ad_soyad,kisaltma").eq("id", yapan).maybeSingle();
  const kim = kisi?.kisaltma || kisi?.ad_soyad || "?";

  const isler = abonelikler.map((ab: Abonelik & { kullanici_id: string }) => {
    const g = aliciGrup.get(ab.kullanici_id) ?? new Set<string>();
    const benim = (kalemler ?? []).filter((k: { grup: string }) => g.has(k.grup));
    const vakalar = new Set(benim.map((k: { istem_id: string }) => k.istem_id));
    const oncs = [...vakalar].map((id) => onc.get(id as string));
    const acil = oncs.filter((o) => o === "acil").length, stat = oncs.filter((o) => o === "stat").length;
    return {
      ab, acil: acil + stat > 0,
      yuk: { title: "Yeni istek (toplu)", body: topluBildirimMetni(kim, vakalar.size, benim.length, acil, stat), tag: `toplu-${topluId}`, url: "./", toplu_id: topluId },
    };
  });
  return await topluGonder(db, vapid, isler, "toplu");
}

// Duyuru tercihi: "kritik" ya da "kapali" seçenler kritik olmayan duyuru
// bildirimi almaz. Tablo yoksa (SQL çalışmadıysa) süzülmez.
async function tercihSuz(db: Db, adaylar: string[], kritikMi: boolean): Promise<string[]> {
  if (kritikMi || !adaylar.length) return adaylar;
  const { data, error } = await db.from("duyuru_bildirim_tercihi").select("kullanici_id,secim").in("kullanici_id", adaylar).neq("secim", "tumu");
  if (error) return adaylar;
  const haric = new Set((data ?? []).map((t: { kullanici_id: string }) => t.kullanici_id));
  return adaylar.filter((id) => !haric.has(id));
}
const duyuruGovde = (testAd: string, baslik: string) => (testAd ? `${testAd} · ${baslik}` : baslik);

// Duyuru (duyuru_sema.sql). Gönderim anında durum yeniden okunur: bu arada
// çözülen / önemi düşürülen kritik duyuru için bildirim gitmez.
async function duyuruBildir(db: Db, duyuruId: string, olay: string, guncellemeId = "") {
  const bos = { gonderilen: 0, silinen: 0, hatalar: [] as string[] };
  const { data: d, error: e1 } = await db.from("duyurular")
    .select("id,baslik,onem,test_id,yazan_id,cozen_id,cozuldu_at,bitis_at").eq("id", duyuruId).maybeSingle();
  if (e1) throw new Error(`duyuru okunamadı: ${e1.message}`);
  if (!d) return { ...bos, hatalar: ["duyuru bulunamadı (silinmiş olabilir)"] };
  let testAd = "";
  if (d.test_id) {
    const { data: t } = await db.from("test_katalog").select("ad").eq("id", d.test_id).maybeSingle();
    testAd = t?.ad || "";
  }

  let adaylar: string[] = [];
  let yuk: Record<string, unknown>;
  let acil = false;
  if (olay === "kritik") {
    const aktifMi = !d.cozuldu_at && (!d.bitis_at || new Date(d.bitis_at).getTime() > Date.now());
    if (d.onem !== "kritik" || !aktifMi) return bos;
    const { data: herkes, error: e2 } = await db.from("kullanicilar").select("id").eq("aktif", true);
    if (e2) throw new Error(`kullanıcılar okunamadı: ${e2.message}`);
    adaylar = (herkes ?? []).map((u: { id: string }) => u.id).filter((id: string) => id !== d.yazan_id);
    yuk = { title: "Kritik duyuru", body: duyuruGovde(testAd, d.baslik), tag: `duyuru-${d.id}`, url: "./", duyuru_id: d.id };
    acil = true;
  } else if (olay === "kritik_guncelleme") {
    // Aktif kritik duyuruya güncelleme: herkese (güncellemeyi yazan hariç), yüksek öncelik.
    const aktifMi = !d.cozuldu_at && (!d.bitis_at || new Date(d.bitis_at).getTime() > Date.now());
    if (d.onem !== "kritik" || !aktifMi) return bos;
    let gMetin = "", gYazan = "";
    if (guncellemeId) {
      const { data: g } = await db.from("duyuru_guncellemeleri").select("metin,yazan_id").eq("id", guncellemeId).maybeSingle();
      gMetin = g?.metin || ""; gYazan = g?.yazan_id || "";
    }
    const { data: herkes, error: e2 } = await db.from("kullanicilar").select("id").eq("aktif", true);
    if (e2) throw new Error(`kullanıcılar okunamadı: ${e2.message}`);
    adaylar = (herkes ?? []).map((u: { id: string }) => u.id).filter((id: string) => id !== (gYazan || d.yazan_id));
    const govde = `${duyuruGovde(testAd, d.baslik)}${gMetin ? ` — ${gMetin}` : ""}`;
    yuk = { title: "Kritik duyuru · güncelleme", body: govde.length > 240 ? `${govde.slice(0, 239)}…` : govde, tag: `duyuru-${d.id}`, url: "./", duyuru_id: d.id };
    acil = true;
  } else if (olay === "yeni") {
    // Bilgi / uyarı duyurusu açıldı: yazan hariç herkese (tercihi "tumu" olanlara).
    const aktifMi = !d.cozuldu_at && (!d.bitis_at || new Date(d.bitis_at).getTime() > Date.now());
    if (!aktifMi || (d.onem !== "bilgi" && d.onem !== "uyari")) return bos;
    const { data: herkes, error: e2 } = await db.from("kullanicilar").select("id").eq("aktif", true);
    if (e2) throw new Error(`kullanıcılar okunamadı: ${e2.message}`);
    adaylar = (herkes ?? []).map((u: { id: string }) => u.id).filter((id: string) => id !== d.yazan_id);
    yuk = { title: d.onem === "uyari" ? "Duyuru" : "Bilgi", body: duyuruGovde(testAd, d.baslik), tag: `duyuru-${d.id}`, url: "./", duyuru_id: d.id };
  } else if (olay === "cozuldu") {
    if (!d.cozuldu_at || !d.test_id) return bos;
    // Son 7 günde bu testi içeren istem açmış kişiler
    const sinir = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const { data: istemler, error: e2 } = await db.from("istemler")
      .select("istem_yapan_id, istem_kalemleri!inner(test_id)")
      .eq("istem_kalemleri.test_id", d.test_id).gte("created_at", sinir);
    if (e2) throw new Error(`istemler okunamadı: ${e2.message}`);
    const kisiler = new Set<string>((istemler ?? []).map((i: { istem_yapan_id: string }) => i.istem_yapan_id).filter(Boolean));
    if (d.cozen_id) kisiler.delete(d.cozen_id);
    if (!kisiler.size) return bos;
    const { data: aktifler } = await db.from("kullanicilar").select("id").in("id", [...kisiler]).eq("aktif", true);
    adaylar = (aktifler ?? []).map((u: { id: string }) => u.id);
    yuk = { title: "Duyuru çözüldü", body: `${testAd || d.baslik} duyurusu çözüldü`, tag: `duyuru-${d.id}`, url: "./", duyuru_id: d.id };
  } else if (olay === "yeni_test") {
    // Kataloğa yeni test (yetki_katalog_sema.sql): aboneliği olan herkese,
    // ekleyen hariç, normal öncelikte. Toplu eklemede tek özet duyuru gelir.
    const aktifMi = !d.cozuldu_at && (!d.bitis_at || new Date(d.bitis_at).getTime() > Date.now());
    if (!aktifMi) return bos;
    const { data: herkes, error: e2 } = await db.from("kullanicilar").select("id").eq("aktif", true);
    if (e2) throw new Error(`kullanıcılar okunamadı: ${e2.message}`);
    adaylar = (herkes ?? []).map((u: { id: string }) => u.id).filter((id: string) => id !== d.yazan_id);
    yuk = { title: "Test kataloğu", body: d.baslik, tag: `duyuru-${d.id}`, url: "./", duyuru_id: d.id };
  } else if (olay === "stok_geldi") {
    // Stok geldi: herkese (geri getiren hariç) bilgi; o testin bekleyen kalemi
    // olan isteyenlere metin + bekleyen sayısı (tek bildirim, çift gelmez).
    const { data: herkes, error: e2 } = await db.from("kullanicilar").select("id").eq("aktif", true);
    if (e2) throw new Error(`kullanıcılar okunamadı: ${e2.message}`);
    adaylar = (herkes ?? []).map((u: { id: string }) => u.id).filter((id: string) => id !== d.yazan_id);
    yuk = { title: "Test tekrar mevcut", body: d.baslik, tag: `duyuru-${d.id}`, url: "./", duyuru_id: d.id };
    adaylar = await tercihSuz(db, adaylar, false);
    if (d.test_id) {
      const { data: bekleyen } = await db.from("istem_kalemleri").select("istem_id").eq("test_id", d.test_id).eq("durum", "bekleyen");
      const istemIdler = [...new Set((bekleyen ?? []).map((k: { istem_id: string }) => k.istem_id))];
      const sayi = new Map<string, number>();
      if (istemIdler.length) {
        const { data: ist } = await db.from("istemler").select("id,istem_yapan_id").in("id", istemIdler);
        const yapan = new Map<string, string>((ist ?? []).map((i: { id: string; istem_yapan_id: string }) => [i.id, i.istem_yapan_id] as [string, string]));
        (bekleyen ?? []).forEach((k: { istem_id: string }) => { const u = yapan.get(k.istem_id); if (u) sayi.set(u, (sayi.get(u) ?? 0) + 1); });
      }
      if (sayi.size) {
        const { data: abonelikler, error: e4 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", adaylar);
        if (e4) throw new Error(`abonelikler okunamadı: ${e4.message}`);
        if (!abonelikler?.length) return bos;
        const vapid = await anahtarlariOku(db);
        if (!vapid) throw new Error("VAPID anahtarı yok — kurulum adımı ({\"islem\":\"anahtar\"}) yapılmamış");
        return await topluGonder(db, vapid, abonelikler.map((ab: Abonelik & { kullanici_id: string }) => {
          const n = sayi.get(ab.kullanici_id);
          return { ab, acil: false, yuk: n ? { ...yuk, body: `${d.baslik} — bekleyen ${n} kaleminiz var` } : yuk };
        }), "duyuru");
      }
    }
  } else {
    return { ...bos, hatalar: [`bilinmeyen olay: ${olay}`] };
  }
  adaylar = await tercihSuz(db, adaylar, olay === "kritik" || olay === "kritik_guncelleme" || (olay === "cozuldu" && d.onem === "kritik"));
  if (!adaylar.length) return bos;

  const { data: abonelikler, error: e4 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", adaylar);
  if (e4) throw new Error(`abonelikler okunamadı: ${e4.message}`);
  if (!abonelikler?.length) return bos;
  const vapid = await anahtarlariOku(db);
  if (!vapid) throw new Error("VAPID anahtarı yok — kurulum adımı ({\"islem\":\"anahtar\"}) yapılmamış");
  return await topluGonder(db, vapid, abonelikler.map((ab: Abonelik) => ({ ab, acil, yuk })), "duyuru");
}

// Kataloğa ekleme talebi (katalog_stok_kromojen_sema.sql).
// katalog_talep: katalog düzenleme yetkililerine (talep eden hariç);
// katalog_talep_sonuc: talep edene (eklendi / var / reddedildi).
async function talepBildir(db: Db, talepId: string, olay: string) {
  const bos = { gonderilen: 0, silinen: 0, hatalar: [] as string[] };
  const { data: t, error: e1 } = await db.from("katalog_talepleri")
    .select("id,ad,notu,durum,cevap,talep_eden_id,sonuc_test_id").eq("id", talepId).maybeSingle();
  if (e1) throw new Error(`talep okunamadı: ${e1.message}`);
  if (!t) return { ...bos, hatalar: ["talep bulunamadı"] };
  let adaylar: string[] = [];
  let yuk: Record<string, unknown>;
  if (olay === "katalog_talep") {
    const { data: yetkili, error: e2 } = await db.rpc("katalog_duzenleyenler");
    if (e2) throw new Error(`yetkililer okunamadı: ${e2.message}`);
    adaylar = ((yetkili ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : (x as Record<string, string>).katalog_duzenleyenler))
      .filter((id) => id && id !== t.talep_eden_id);
    const { data: kim } = await db.from("kullanicilar").select("ad_soyad,kisaltma").eq("id", t.talep_eden_id).maybeSingle();
    const k = kim?.kisaltma || kim?.ad_soyad || "Bir kullanıcı";
    yuk = { title: "Kataloğa ekleme talebi", body: `${k}: “${t.ad}”${t.notu ? ` — ${t.notu}` : ""}`, tag: `talep-${t.id}`, url: "./", talep_id: t.id };
  } else if (olay === "katalog_talep_sonuc") {
    if (!t.talep_eden_id || t.durum === "bekliyor") return bos;
    adaylar = [t.talep_eden_id];
    let test = "";
    if (t.sonuc_test_id) {
      const { data: tk } = await db.from("test_katalog").select("ad").eq("id", t.sonuc_test_id).maybeSingle();
      test = tk?.ad || "";
    }
    const body = t.durum === "eklendi" ? `“${t.ad}” kataloğa eklendi${test && test !== t.ad ? ` (${test})` : ""}`
      : t.durum === "var" ? `“${t.ad}” katalogda var: ${test}${t.cevap ? ` — ${t.cevap}` : ""}`
      : `“${t.ad}” talebi kabul edilmedi${t.cevap ? ` — ${t.cevap}` : ""}`;
    yuk = { title: "Katalog talebiniz", body, tag: `talep-${t.id}`, url: "./", talep_id: t.id };
  } else {
    return { ...bos, hatalar: [`bilinmeyen olay: ${olay}`] };
  }
  if (!adaylar.length) return bos;
  const { data: abonelikler, error: e4 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", adaylar);
  if (e4) throw new Error(`abonelikler okunamadı: ${e4.message}`);
  if (!abonelikler?.length) return bos;
  const vapid = await anahtarlariOku(db);
  if (!vapid) throw new Error("VAPID anahtarı yok — kurulum adımı ({\"islem\":\"anahtar\"}) yapılmamış");
  return await topluGonder(db, vapid, abonelikler.map((ab: Abonelik) => ({ ab, acil: false, yuk })), "talep");
}

// İstem tamamlandı (bildirim_kayit_sema.sql): son açık kalem tamamlanınca
// isteyen + adına istenen uzman; tamamlayan hariç, ayarı açık ve aktif olanlar.
async function tamamlandiBildir(db: Db, istemId: string, yapan: string | null) {
  const bos = { gonderilen: 0, silinen: 0, hatalar: [] as string[], detaylar: [] as Sonuc[] };
  const { data: istem, error: e1 } = await db.from("istemler").select("id,patoloji_no,istem_yapan_id,uzman_id").eq("id", istemId).maybeSingle();
  if (e1) throw new Error(`istem okunamadı: ${e1.message}`);
  if (!istem) return bos;
  const { count } = await db.from("istem_kalemleri").select("id", { count: "exact", head: true }).eq("istem_id", istemId);
  const adaylar = [...new Set([istem.istem_yapan_id, istem.uzman_id].filter((x: string | null) => x && x !== yapan))] as string[];
  const aliciler: string[] = [];
  for (const id of adaylar) {
    const { data: acik } = await db.rpc("tamamlandi_bildirimi_acik", { p_kullanici: id });
    if (acik) aliciler.push(id);
  }
  if (!aliciler.length) return bos;
  const { data: aktifler } = await db.from("kullanicilar").select("id").in("id", aliciler).eq("aktif", true);
  const ids = (aktifler ?? []).map((u: { id: string }) => u.id);
  if (!ids.length) return bos;
  const { data: abonelikler, error: e4 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", ids);
  if (e4) throw new Error(`abonelikler okunamadı: ${e4.message}`);
  if (!abonelikler?.length) return bos;
  const vapid = await anahtarlariOku(db);
  if (!vapid) throw new Error("VAPID anahtarı yok");
  const n = count ?? 0;
  const yuk = { title: "İstem tamamlandı", body: `${istem.patoloji_no} · ${n > 1 ? `${n} testin tümü` : "test"} tamamlandı`, tag: `tamam-${istem.id}`, url: "./", istem_id: istem.id };
  return await topluGonder(db, vapid, abonelikler.map((ab: Abonelik) => ({ ab, acil: false, yuk })), "tamamlandi");
}

// Stok azalıyor (stok_takip_sema.sql): yalnız aktif immün ekibi üyeleri.
async function stokAzaldiBildir(db: Db, testId: string) {
  const bos = { gonderilen: 0, silinen: 0, hatalar: [] as string[], detaylar: [] as Sonuc[] };
  const { data: t, error: e1 } = await db.from("test_katalog").select("id,ad,stok_ml,test_basi_ml").eq("id", testId).maybeSingle();
  if (e1) throw new Error(`test okunamadı: ${e1.message}`);
  if (!t) return bos;
  const { data: ekip } = await db.from("kullanicilar").select("id").eq("ekip", "immun").eq("aktif", true);
  const ids = (ekip ?? []).map((u: { id: string }) => u.id);
  if (!ids.length) return bos;
  const { data: abonelikler, error: e2 } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", ids);
  if (e2) throw new Error(`abonelikler okunamadı: ${e2.message}`);
  if (!abonelikler?.length) return bos;
  const vapid = await anahtarlariOku(db);
  if (!vapid) throw new Error("VAPID anahtarı yok");
  const n = t.test_basi_ml ? Math.floor(Number(t.stok_ml) / Number(t.test_basi_ml)) : null;
  const yuk = { title: `${t.ad} stoku azalıyor`, body: `${n === null ? "" : `≈ ${n} test kaldı · `}${Number(t.stok_ml).toLocaleString("tr-TR")} mL — Stok sayfası`, tag: `stok-${t.id}`, url: "./" };
  return await topluGonder(db, vapid, abonelikler.map((ab: Abonelik) => ({ ab, acil: false, yuk })), "stok_azaldi");
}

// JWT'nin "role" iddiası — imzayı ağ geçidi ("Verify JWT") zaten doğruladı.
function jwtRol(token: string): string | null {
  try { return JSON.parse(new TextDecoder().decode(b64uDecode(token.split(".")[1]))).role ?? null; } catch { return null; }
}

// "Deneme bildirimi" uygulamadan (tarayıcıdan, başka origin) çağrılır — tarayıcı
// önce OPTIONS ön-kontrolü yapar; izin başlıkları olmadan çağrıyı engeller.
// (Trigger çağrısı sunucudan gelir, CORS'tan etkilenmez.)
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (veri: unknown, status = 200) => Response.json(veri, { status, headers: CORS });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const govde = await req.json().catch(() => ({}));
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const servisKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const servisMi = token === servisKey || jwtRol(token) === "service_role";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, servisKey);

  try {
    // ---- kurulum: anahtar üret (yalnız bir kez) ----
    if (govde.islem === "anahtar") {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      if (await anahtarlariOku(db)) return json({ ok: true, anahtar: "mevcut" });
      const { acik, ozelJwk } = await vapidAnahtarUret();
      const { data: yazildi, error } = await db.rpc("vapid_anahtar_kaydet", { p_public: acik, p_private: ozelJwk });
      if (error) throw new Error(`Vault'a yazılamadı: ${error.message}`);
      return json({ ok: true, anahtar: yazildi ? "olusturuldu" : "mevcut" });
    }

    // ---- deneme: oturumdaki kullanıcının kendi cihazları ----
    if (govde.islem === "test") {
      const { data: u, error: eu } = await db.auth.getUser(token);
      if (eu || !u?.user) return json({ ok: false, hata: "oturum doğrulanamadı" }, 401);
      const { data: k } = await db.from("kullanicilar").select("id").eq("auth_user_id", u.user.id).maybeSingle();
      if (!k) return json({ ok: false, hata: "kullanıcı bulunamadı" }, 404);
      const { data: abonelikler } = await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").eq("kullanici_id", k.id);
      if (!abonelikler?.length) return json({ ok: false, hata: "bu hesapta kayıtlı cihaz yok", detaylar: [] }, 404);
      const vapid = await anahtarlariOku(db);
      if (!vapid) return json({ ok: false, hata: "VAPID anahtarı yok (kurulum yapılmamış)" }, 503);
      const r = await topluGonder(db, vapid, abonelikler.map((ab: Abonelik) => ({
        ab, acil: false, yuk: { title: "Deneme bildirimi", body: "Bildirimler bu cihazda çalışıyor.", tag: "istem-deneme", url: "./" },
      })), "test");
      return json({ ok: r.gonderilen > 0, ...r });
    }

    // ---- stok azalıyor (stok_takip_sema.sql) — duyuru_id de taşır, ondan önce ----
    if (govde.stok_azaldi) {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      const r = await stokAzaldiBildir(db, String(govde.stok_azaldi));
      console.log(`[push-gonder] stok_azaldi ${govde.stok_azaldi} gonderilen=${r.gonderilen} silinen=${r.silinen} hata=${r.hatalar.length}`);
      if (r.hatalar.length) console.error("[push-gonder] stok_azaldi", govde.stok_azaldi, r.hatalar);
      return json({ ok: true, ...r });
    }

    // ---- trigger: duyuru (kritik açıldı / çözüldü) ----
    if (govde.duyuru_id) {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      const r = await duyuruBildir(db, String(govde.duyuru_id), String(govde.olay || ""), String(govde.guncelleme_id || ""));
      console.log(`[push-gonder] duyuru ${govde.duyuru_id} ${govde.olay} gonderilen=${r.gonderilen} silinen=${r.silinen} hata=${r.hatalar.length}`);
      if (r.hatalar.length) console.error("[push-gonder] duyuru", govde.duyuru_id, govde.olay, r.hatalar);
      return json({ ok: true, ...r });
    }

    // ---- trigger: kataloğa ekleme talebi / sonucu ----
    if (govde.talep_id) {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      const r = await talepBildir(db, String(govde.talep_id), String(govde.olay || ""));
      if (r.hatalar.length) console.error("[push-gonder] talep", govde.talep_id, govde.olay, r.hatalar);
      return json({ ok: true, ...r });
    }

    // ---- yedek_bekci() (yedek_kayit_sema.sql): günlük yedek başarısız → yöneticiler ----
    if (Array.isArray(govde.yedek_hata)) {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      const { data: kayitlar } = await db.from("yedek_kayitlari").select("id,tur,durum,baslangic,hata").in("id", govde.yedek_hata);
      const { data: yoneticiler } = await db.from("kullanicilar").select("id").eq("is_admin", true).eq("aktif", true);
      const ids = (yoneticiler ?? []).map((k: { id: string }) => k.id);
      const { data: abonelikler } = ids.length ? await db.from("push_abonelikleri").select("id,kullanici_id,endpoint,keys").in("kullanici_id", ids) : { data: [] };
      if (!abonelikler?.length || !kayitlar?.length) return json({ ok: true, gonderilen: 0, silinen: 0, hatalar: [] });
      const vapid = await anahtarlariOku(db);
      if (!vapid) throw new Error("VAPID anahtarı yok");
      const k = kayitlar.sort((a: { id: number }, b: { id: number }) => b.id - a.id)[0];
      const zaman = new Date(k.baslangic).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const body = `${k.durum === "kismi" ? "Yedek kısmen alındı" : "Yedek alınamadı"} (${zaman}): ${String(k.hata || "").slice(0, 120)} — Yönetim > Yedekler`;
      const r = await topluGonder(db, vapid, abonelikler.map((ab: Abonelik) => ({ ab, acil: true, yuk: { title: "Günlük yedek sorunu", body, tag: "istem-yedek", url: "./" } })), "yedek_hata");
      console.log(`[push-gonder] yedek_hata ${govde.yedek_hata} gonderilen=${r.gonderilen} silinen=${r.silinen}`);
      return json({ ok: true, ...r });
    }

    // ---- trigger: istem tamamlandı (bildirim_kayit_sema.sql) ----
    if (govde.tamamlandi_istem) {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      const r = await tamamlandiBildir(db, String(govde.tamamlandi_istem), govde.yapan ? String(govde.yapan) : null);
      if (r.hatalar.length) console.error("[push-gonder] tamamlandi", govde.tamamlandi_istem, r.hatalar);
      return json({ ok: true, ...r });
    }

    // ---- trigger: yeni istem ----
    if (govde.istem_id) {
      if (!servisMi) return json({ ok: false, hata: "yetkisiz" }, 403);
      const r = govde.toplu_id ? await topluBildir(db, String(govde.toplu_id)) : await istemBildir(db, String(govde.istem_id));
      await db.from("push_gonderimleri").update({
        gonderildi_at: new Date().toISOString(), gonderilen: r.gonderilen, silinen: r.silinen, hata: r.hatalar.join("; ").slice(0, 500) || null,
      }).eq("istem_id", govde.istem_id);
      if (r.hatalar.length) console.error("[push-gonder] istem", govde.istem_id, govde.toplu_id ? `toplu ${govde.toplu_id}` : "", r.hatalar);
      return json({ ok: true, ...r });
    }

    return json({ ok: false, hata: "Geçersiz istek: istem_id, duyuru_id, talep_id ya da islem (anahtar | test) gerekli" }, 400);
  } catch (e) {
    console.error("[push-gonder]", e);
    if (govde.istem_id) {
      await db.from("push_gonderimleri").update({ gonderildi_at: new Date().toISOString(), hata: String((e as Error)?.message ?? e).slice(0, 500) }).eq("istem_id", govde.istem_id);
    }
    return json({ ok: false, hata: String((e as Error)?.message ?? e) }, 500);
  }
});
