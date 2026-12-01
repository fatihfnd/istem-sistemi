// yedek.ts — günlük yedeğin SAF dönüşümleri (ağ/IO yok): ham satırlardan
// okunabilir Excel sayfaları, özet, e-posta metni. index.ts kullanır; IO
// içermediği için yerelde sahte veriyle test edilebilir.
//
// ID → ad birleştirmesi: İş Kuyruğu'ndaki "Excel'e Aktar" ile AYNI kaynak —
// istem_kuyruk_v görünümü (isteyen_adi, uzman_adi, test_adi, cihaz_adi
// veritabanında join'leniyor). Tarayıcıdaki export kodu (app/app.js →
// KUYRUK_EXPORT_COLS) buraya import edilemiyor (farklı çalışma ortamı;
// Netlify sadece app/'i yayınlıyor), bu yüzden "İstem Kalemleri" sayfası
// o listenin sütunlarını/etiketlerini aynen izler. Etiketler değişirse
// iki yer birlikte güncellenmeli.

type Satir = Record<string, any>;

// Veritabanında "cihazda" — görünen ad "İşlemde" (uygulamadaki PILL ile aynı).
export const DURUM: Record<string, string> = { bekleyen: "Bekleyen", cihazda: "İşlemde", tamamlandi: "Tamamlandı", iptal: "İptal" };
// Durum geçmişindeki teslim olayları (teslim_sema.sql) — durum değil, işaret.
const LOG_OLAY: Record<string, string> = { ...DURUM, teslim_alindi: "Teslim alındı", teslim_geri_alindi: "Teslim geri alındı" };
// Veritabanında 'stat' — görünen ad "Çok Acil" (uygulamadaki PRIO ile aynı).
export const ONCELIK: Record<string, string> = { rutin: "Rutin", acil: "Acil", stat: "Çok Acil" };
// Düzeltme notları sunucuda "Öncelik Acil → STAT olarak düzeltildi" diye
// kayıtlı — okunabilir sayfalarda "Çok Acil" (ham sayfalar olduğu gibi).
export const oncelikNotMetni = (m: string | null | undefined) => String(m ?? "")
  .replace(/Öncelik (?:Rutin|Acil|STAT) → (?:Rutin|Acil|STAT) olarak düzeltildi/g, (x) => x.replace(/STAT/g, "Çok Acil"));

// Edge Function UTC'de çalışır — tarihler Türkiye saatiyle yazılır
// (uygulamadaki formatDateFull ile aynı biçim).
export function tarihSaat(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export interface YedekVerisi {
  istemler: Satir[];       // ham tablo
  kalemler: Satir[];       // ham istem_kalemleri
  log: Satir[];            // ham istem_log
  kuyruk: Satir[];         // istem_kuyruk_v (adlar join'li)
  kullanicilar: Satir[];   // id, ad_soyad
  gruplar: Satir[];        // test_gruplari: kod, ad
  // ham istem_notlari — null: tablo okunamadı (ek_ozellikler_sema.sql henüz
  // çalışmadı); o zaman notlar eski tekil not_metni'nden yazılır.
  notlar: Satir[] | null;
  // ham istem_duzeltmeleri (değiştirilemez düzeltme kaydı) — null: tablo
  // okunamadı (duzeltme_sema.sql henüz çalışmadı); yedek yine alınır.
  duzeltmeler?: Satir[] | null;
}

export interface Ozet {
  istem: number;
  kalem: number;
  log: number;
  not: number | null;
  durum: Record<string, number>;
  teslimBekleyen: number | null; // null: teslim kolonları yok (teslim_sema.sql çalışmadı)
}

const FATURA_DURUM: Record<string, string> = { bekliyor: "Bekliyor", girildi: "Girildi", girilemedi: "Girilemedi" };
const SUTUN_ISTEM = ["Patoloji No", "Kons. No", "İsteyen", "Uzman Adına", "Öncelik", "Not", "Tarih", "Kalem Sayısı", "Tekrar", "Fatura Durumu", "Fatura Girilemedi Sebebi", "Fatura Giren", "Fatura Zamanı"];
// Sütun adları KUYRUK_EXPORT_COLS (app.js) ile aynı etiketler ("Teslim Alan",
// "Teslim Zamanı" Durum'dan hemen sonra).
const SUTUN_KALEM = ["Patoloji No", "Kons. No", "Blok", "Test", "Klon", "Kromojen", "Adet", "Tip", "İsteyen", "Uzman Adına", "Tarih", "Öncelik", "Durum", "Teslim Alan", "Teslim Zamanı", "Tekrar", "Not", "Kalite Notu", "Cihaz", "Tekrar Kaynağı", "Son Güncelleme", "Düzeltildi"];
const SUTUN_DUZ = ["Zaman", "Patoloji No (güncel)", "Alan", "Eski", "Yeni", "Kalem", "Düzelten"];

// "Düzeltildi" sütunu — uygulamadaki duzeltmeOzeti ile aynı biçim:
// "Patoloji no: 17730/26 → 17703/26; Blok: A1 → A2" (eski = İLK girilen).
const DUZ_ALAN: Record<string, string> = { patoloji_no: "Patoloji no", kons_no: "Konsültasyon no", blok_no: "Blok", test: "Test", uzman: "Uzman adına", oncelik: "Öncelik", kromojen: "Kromojen" };
const duzDeger = (alan: string, v: unknown) => String((alan === "oncelik" ? ONCELIK[String(v)] ?? v
  : alan === "kromojen" ? ({ kirmizi: "Kırmızı", dab: "DAB" } as Record<string, string>)[String(v)] ?? v : v) || "—");
export function duzeltmeOzeti(r: Satir): string {
  const d = r.duzeltmeler as Record<string, { eski?: string }> | null | undefined;
  if (!d) return "";
  const guncel: Record<string, unknown> = { patoloji_no: r.patoloji_no, kons_no: r.kons_no, blok_no: r.blok_no, test: r.test_adi, uzman: r.uzman_adi, oncelik: r.oncelik, kromojen: r.kromojen };
  return Object.keys(DUZ_ALAN).filter((a) => d[a])
    .map((a) => `${DUZ_ALAN[a]}: ${duzDeger(a, d[a].eski)} → ${duzDeger(a, guncel[a])}`).join("; ");
}
const SUTUN_LOG = ["Zaman", "Patoloji No", "Blok", "Test", "Eski Durum", "Yeni Durum", "Değiştiren"];

const yeniOnce = (a: Satir, b: Satir) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));

export function okunabilirSayfalar(v: YedekVerisi) {
  const kisi = new Map(v.kullanicilar.map((u) => [u.id, u.ad_soyad]));
  const tip = new Map(v.gruplar.map((g) => [g.kod, g.ad]));
  const kalem = new Map(v.kuyruk.map((k) => [k.kalem_id, k]));
  const ad = (id: string | null | undefined) => (id ? kisi.get(id) ?? "(silinmiş kullanıcı)" : "");
  const kalemTanim = (id: string) => {
    const k = kalem.get(id);
    return k ? `${k.patoloji_no} · ${k.blok_no || "—"} · ${k.test_adi} · ${tarihSaat(k.created_at)}` : "(silinmiş kalem)";
  };

  // Notlar istem düzeyinde; en yeniden eskiye "metin (Yazan, tarih)" — İş
  // Kuyruğu Excel'indeki "Not" sütunuyla aynı biçim.
  const istemNotlari = new Map<string, Satir[]>();
  (v.notlar ?? []).forEach((n) => {
    const l = istemNotlari.get(n.istem_id) ?? [];
    l.push(n);
    istemNotlari.set(n.istem_id, l);
  });
  const notMetni = (istemId: string, eski: string | null | undefined) => {
    if (!v.notlar) return eski ?? "";
    return [...(istemNotlari.get(istemId) ?? [])].sort(yeniOnce)
      .map((n) => `${oncelikNotMetni(n.metin)} (${ad(n.yazan_id) || "—"}, ${tarihSaat(n.created_at)})`).join(" | ");
  };

  const istemSayac = new Map<string, { n: number; tekrar: number }>();
  v.kuyruk.forEach((k) => {
    const s = istemSayac.get(k.istem_id) ?? { n: 0, tekrar: 0 };
    s.n++;
    if (k.tekrar_kaynagi_id) s.tekrar++;
    istemSayac.set(k.istem_id, s);
  });

  const istemler = [...v.istemler].sort(yeniOnce).map((i) => {
    const s = istemSayac.get(i.id) ?? { n: 0, tekrar: 0 };
    return {
      "Patoloji No": i.patoloji_no,
      "Kons. No": i.kons_no ?? "",
      "İsteyen": ad(i.istem_yapan_id),
      "Uzman Adına": ad(i.uzman_id),
      "Öncelik": ONCELIK[i.oncelik] ?? i.oncelik ?? "",
      "Not": notMetni(i.id, i.not_metni),
      "Tarih": tarihSaat(i.created_at),
      "Kalem Sayısı": s.n,
      "Tekrar": s.n > 0 && s.tekrar === s.n ? "Evet" : "",
      // fatura_girilemedi_sema.sql: bekliyor / girildi / girilemedi (eski şemada yalnız fatura_girildi)
      "Fatura Durumu": FATURA_DURUM[i.fatura_durumu] ?? (i.fatura_girildi ? "Girildi" : "Bekliyor"),
      "Fatura Girilemedi Sebebi": i.fatura_durumu === "girilemedi" ? (i.fatura_girilemedi_sebep ?? "Süresi geçti") : "",
      "Fatura Giren": ad(i.fatura_giren_id),
      "Fatura Zamanı": tarihSaat(i.fatura_zamani),
    };
  });

  const kalemler = [...v.kuyruk].sort(yeniOnce).map((r) => ({
    "Patoloji No": r.patoloji_no,
    "Kons. No": r.kons_no ?? "",
    "Blok": r.blok_no ?? "",
    "Test": r.test_adi ?? "",
    "Klon": r.klon ?? "",
    "Kromojen": r.kromojen === "kirmizi" ? "Kırmızı" : r.kromojen === "dab" ? "DAB" : "",
    "Adet": r.adet ?? 1,
    "Tip": tip.get(r.grup) ?? "Diğer",
    "İsteyen": r.isteyen_adi ?? "",
    "Uzman Adına": r.uzman_adi ?? "",
    "Tarih": tarihSaat(r.created_at),
    "Öncelik": ONCELIK[r.oncelik] ?? r.oncelik ?? "",
    "Durum": DURUM[r.durum] ?? r.durum ?? "",
    "Teslim Alan": r.teslim_at ? r.teslim_alan_adi ?? "(silinmiş kullanıcı)" : "",
    "Teslim Zamanı": tarihSaat(r.teslim_at),
    "Tekrar": r.tekrar_kaynagi_id ? "Evet" : "",
    "Not": notMetni(r.istem_id, r.not_metni),
    "Kalite Notu": r.kalite_notu ?? "",
    "Cihaz": r.cihaz_adi ?? "",
    "Tekrar Kaynağı": r.tekrar_kaynagi_id ? kalemTanim(r.tekrar_kaynagi_id) : "",
    "Son Güncelleme": tarihSaat(r.updated_at),
    "Düzeltildi": duzeltmeOzeti(r),
  }));

  const log = [...v.log].sort(yeniOnce).map((l) => {
    const k = kalem.get(l.istem_kalem_id);
    return {
      "Zaman": tarihSaat(l.created_at),
      "Patoloji No": k?.patoloji_no ?? "(silinmiş kalem)",
      "Blok": k?.blok_no ?? "",
      "Test": k?.test_adi ?? "",
      "Eski Durum": l.eski_durum ? LOG_OLAY[l.eski_durum] ?? l.eski_durum : "—",
      "Yeni Durum": LOG_OLAY[l.yeni_durum] ?? l.yeni_durum ?? "",
      "Değiştiren": ad(l.degistiren_id),
    };
  });

  // Düzeltme kaydının tamamı (en yeni önce); patoloji no GÜNCEL hali.
  const istemPat = new Map(v.istemler.map((i) => [i.id, i.patoloji_no]));
  const duzeltmeler = v.duzeltmeler
    ? [...v.duzeltmeler].sort(yeniOnce).map((d) => {
        const k = d.kalem_id ? kalem.get(d.kalem_id) : null;
        return {
          "Zaman": tarihSaat(d.created_at),
          "Patoloji No (güncel)": istemPat.get(d.istem_id) ?? "(silinmiş istem)",
          "Alan": DUZ_ALAN[d.alan] ?? d.alan,
          "Eski": duzDeger(d.alan, d.eski_deger),
          "Yeni": duzDeger(d.alan, d.yeni_deger),
          "Kalem": d.kalem_id ? (k ? `${k.blok_no || "—"} · ${k.test_adi}` : "(silinmiş kalem)") : "",
          "Düzelten": ad(d.duzelten_id),
        };
      })
    : null;

  return { istemler, kalemler, log, duzeltmeler };
}

// ham_istem_log: veritabanı satırı BİREBİR (geri yükleme için ilk kolonlar
// değişmez) + sonda okuma kolaylığı için kalemin bağlamı (istem_kalemleri
// join'i — istem_kuyruk_v üzerinden; test_adi = katalog adı, yoksa ozel_test).
// Geri yüklerken bu üç kolon atılır.
export function hamLogBaglamli(v: YedekVerisi): Satir[] {
  const kalem = new Map(v.kuyruk.map((k) => [k.kalem_id, k]));
  return [...v.log].map((l) => {
    const k = kalem.get(l.istem_kalem_id);
    return { ...l, patoloji_no: k?.patoloji_no ?? "", blok_no: k?.blok_no ?? "", test_adi: k?.test_adi ?? "" };
  });
}

export function ozetCikar(v: YedekVerisi): Ozet {
  const durum: Record<string, number> = {};
  v.kalemler.forEach((k) => { durum[k.durum] = (durum[k.durum] ?? 0) + 1; });
  const teslimVar = v.kuyruk.some((k) => "teslim_bekliyor" in k);
  const teslimBekleyen = teslimVar ? v.kuyruk.filter((k) => k.teslim_bekliyor).length : null;
  return { istem: v.istemler.length, kalem: v.kalemler.length, log: v.log.length, not: v.notlar ? v.notlar.length : null, durum, teslimBekleyen };
}

// Sütun genişlikleri içeriğe göre (üst sınırlı) — dosya açılınca okunur olsun.
function sayfa(XLSX: any, rows: Satir[], header: string[]) {
  const ws = XLSX.utils.json_to_sheet(rows, { header });
  ws["!cols"] = header.map((h) => ({
    wch: Math.min(60, Math.max(h.length, ...rows.map((r) => String(r[h] ?? "").length)) + 2),
  }));
  return ws;
}

// Okunabilir sayfalar önde; "ham_*" sayfaları veritabanındaki satırların
// birebir kopyası (ID'ler dahil) — geri yükleme gerekirse ilişkiler bunlarla
// kurulur, o yüzden yedekten çıkarılmadı.
export function calismaKitabi(XLSX: any, v: YedekVerisi) {
  const s = okunabilirSayfalar(v);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sayfa(XLSX, s.istemler, SUTUN_ISTEM), "İstemler");
  XLSX.utils.book_append_sheet(wb, sayfa(XLSX, s.kalemler, SUTUN_KALEM), "İstem Kalemleri");
  XLSX.utils.book_append_sheet(wb, sayfa(XLSX, s.log, SUTUN_LOG), "Durum Geçmişi");
  if (s.duzeltmeler) XLSX.utils.book_append_sheet(wb, sayfa(XLSX, s.duzeltmeler, SUTUN_DUZ), "Düzeltmeler");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v.istemler), "ham_istemler");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v.kalemler), "ham_istem_kalemleri");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hamLogBaglamli(v)), "ham_istem_log");
  if (v.notlar) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v.notlar), "ham_istem_notlari");
  if (v.duzeltmeler) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v.duzeltmeler), "ham_istem_duzeltmeleri");
  return wb;
}

export function epostaMetni(ozet: Ozet, dosya: string, depolama: string): string {
  const d = ozet.durum;
  return [
    `İstem günlük yedeği ekte: ${dosya}`,
    "",
    `Toplam istem: ${ozet.istem}`,
    `Toplam kalem: ${ozet.kalem} (Bekleyen ${d.bekleyen ?? 0} · İşlemde ${d.cihazda ?? 0} · Tamamlandı ${d.tamamlandi ?? 0})`,
    ...(ozet.teslimBekleyen === null ? [] : [`Teslim bekleyen (Tamamlandı, teslim alınmamış): ${ozet.teslimBekleyen}`]),
    `Durum geçmişi kaydı: ${ozet.log}`,
    ozet.not === null ? "Notlar: istem_notlari okunamadı (ek_ozellikler_sema.sql çalıştırıldı mı?) — eski tekil notlar yazıldı." : `Not: ${ozet.not}`,
    "",
    depolama === "ok"
      ? "Aynı dosya Storage'daki \"yedekler\" klasörüne de yazıldı."
      : `UYARI: Storage'a yazılamadı (${depolama}) — bu e-postadaki ek tek kopya.`,
  ].join("\n");
}

// Resend eki base64 ister. Büyük dizide String.fromCharCode(...hepsi) yığını
// taşırır — parça parça.
export function base64(buf: ArrayBuffer | Uint8Array): string {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
