// yedek.ts — günlük yedeğin SAF çekirdeği (ağ / IO yok; okuma bir "Okuyucu"
// üzerinden). Deno (Edge Function) ve Node (yerel bellek ölçümü) ile çalışır.
//
// Bellek ilkesi (2026-12: 6 MB'lık tek xlsx'i bellekte kurmak 150 MB sınırını
// aşıyordu): HİÇBİR tablo bütünüyle bellekte tutulmaz.
//  - Tüm geçmiş: her tablo ayrı CSV, 1000'lik sayfalarla okunup gzip akışına
//    yazılır — bellekte yalnız sıkıştırılmış parçalar kalır.
//  - Son N gün (varsayılan 90): okunabilir xlsx. SheetJS yerine küçük bir
//    akışlı yazıcı: her sayfa XML'i satır satır üretilip "deflate-raw" ile
//    sıkıştırılır, zip elle kurulur. Bellekte yalnız küçük eşleme tabloları
//    (kişi, katalog, kalem → patoloji/blok/test) ve çıktı parçaları durur.
//  - yazdirma_kayitlari xlsx'te ham değil, kalem başına özet (sayı + son).
//
// ID → ad: kullanicilar, test_katalog, test_gruplari, cihazlar eşlemeleri.

// deno-lint-ignore no-explicit-any
export type Satir = Record<string, any>;

export interface OkumaSecenek {
  sira?: [string, boolean][];          // [sütun, artan mı]
  gte?: [string, string];              // sütun >= değer
}
export interface Okuyucu {
  // Sayfa sayfa satırlar. Tablo yoksa TabloYokHatasi fırlatır.
  sayfalar(tablo: string, secim: string, sec?: OkumaSecenek): AsyncIterable<Satir[]>;
}
export class TabloYokHatasi extends Error {
  tablo: string;
  constructor(tablo: string) { super(`${tablo} tablosu yok`); this.tablo = tablo; }
}

export interface Dosya { ad: string; tur: "xlsx" | "csv.gz"; bayt: Uint8Array; satir: number; hamBayt: number }
export interface Ozet {
  istem: number; kalem: number; log: number; not: number | null;
  durum: Record<string, number>; teslimBekleyen: number;
  gun: number; xlsxIstem: number; xlsxKalem: number; xlsxLog: number;
}

// Veritabanında "cihazda" — görünen ad "İşlemde" (uygulamadaki PILL ile aynı).
export const DURUM: Record<string, string> = { bekleyen: "Bekleyen", cihazda: "İşlemde", tamamlandi: "Tamamlandı", iptal: "İptal" };
const LOG_OLAY: Record<string, string> = { ...DURUM, teslim_alindi: "Teslim alındı", teslim_geri_alindi: "Teslim geri alındı" };
export const ONCELIK: Record<string, string> = { rutin: "Rutin", acil: "Acil", stat: "Çok Acil" };
const FATURA_DURUM: Record<string, string> = { bekliyor: "Bekliyor", girildi: "Girildi", girilemedi: "Girilemedi" };
export const oncelikNotMetni = (m: string | null | undefined) => String(m ?? "")
  .replace(/Öncelik (?:Rutin|Acil|STAT) → (?:Rutin|Acil|STAT) olarak düzeltildi/g, (x) => x.replace(/STAT/g, "Çok Acil"));

// Edge Function UTC'de çalışır — tarihler Türkiye saatiyle.
export function tarihSaat(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}
export const trTarih = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

const enc = new TextEncoder();

// ---------------------------------------------------------------- sıkıştırma
const CRC_TABLO = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(crc: number, b: Uint8Array): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLO[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Sikistirilmis { parcalar: Uint8Array[]; boyut: number; ham: number; crc: number }

// Metin parçalarını (64 KB'lık tamponlarla) gzip / deflate-raw akışına yazar;
// çıktı okunurken eşzamanlı toplanır. Bellekte yalnız sıkıştırılmış parçalar.
async function sikistir(tur: "gzip" | "deflate-raw", uretec: AsyncIterable<string>): Promise<Sikistirilmis> {
  const cs = new CompressionStream(tur);
  const w = cs.writable.getWriter();
  const r = cs.readable.getReader();
  const parcalar: Uint8Array[] = [];
  let boyut = 0;
  const okuma = (async () => {
    for (;;) {
      const { value, done } = await r.read();
      if (done) return;
      parcalar.push(value); boyut += value.length;
    }
  })();
  let crc = 0, ham = 0, tampon: string[] = [], tamponUz = 0;
  const bosalt = async () => {
    if (!tamponUz) return;
    const b = enc.encode(tampon.join(""));
    tampon = []; tamponUz = 0;
    crc = crc32(crc, b); ham += b.length;
    await w.write(b);
  };
  try {
    for await (const s of uretec) {
      tampon.push(s); tamponUz += s.length;
      if (tamponUz >= 65536) await bosalt();
    }
    await bosalt();
    await w.close();
  } catch (e) {
    try { await w.abort(e); } catch { /* zaten kapalı */ }
    await okuma.catch(() => {});
    throw e;
  }
  await okuma;
  return { parcalar, boyut, ham, crc };
}

function birlestir(parcalar: Uint8Array[], boyut: number): Uint8Array {
  const out = new Uint8Array(boyut);
  let o = 0;
  for (const p of parcalar) { out.set(p, o); o += p.length; }
  return out;
}

// ---------------------------------------------------------------- CSV
const csvHucre = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csvSatir = (vals: unknown[]) => vals.map(csvHucre).join(",") + "\r\n";

// Bir tabloyu (tüm geçmiş) CSV.gz'ye akıtır. Başlık ilk satırın sütunları.
// sayac: her satır için (özet hesabı) çağrılır.
export async function tabloCsvGz(ok: Okuyucu, tablo: string, secim: string, sira: [string, boolean][],
  sayac?: (r: Satir) => void): Promise<{ bayt: Uint8Array; satir: number; ham: number }> {
  const it = ok.sayfalar(tablo, secim, { sira })[Symbol.asyncIterator]();
  const ilk = await it.next(); // tablo yoksa burada fırlar (akış açılmadan)
  let satir = 0;
  async function* uret() {
    yield "\ufeff"; // Excel'in UTF-8 tanıması için BOM
    let sayfa: Satir[] | undefined = ilk.done ? undefined : ilk.value;
    if (!sayfa || !sayfa.length) { yield "(boş tablo)\r\n"; return; }
    const kolonlar = Object.keys(sayfa[0]);
    yield csvSatir(kolonlar);
    while (sayfa && sayfa.length) {
      for (const r of sayfa) { satir++; sayac?.(r); yield csvSatir(kolonlar.map((k) => r[k])); }
      const s = await it.next();
      sayfa = s.done ? undefined : s.value;
    }
  }
  const z = await sikistir("gzip", uret());
  return { bayt: birlestir(z.parcalar, z.boyut), satir, ham: z.ham };
}

// ---------------------------------------------------------------- XLSX (akışlı)
const xmlKacis = (s: string) => s
  // deno-lint-ignore no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const kolonHarf = (i: number) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

function hucreXml(v: unknown, ref: string, stil: number): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${stil ? ` s="${stil}"` : ""}><v>${v}</v></c>`;
  const s = String(v).slice(0, 32000); // Excel hücre sınırı 32767
  return `<c r="${ref}" t="inlineStr"${stil ? ` s="${stil}"` : ""}><is><t xml:space="preserve">${xmlKacis(s)}</t></is></c>`;
}

export interface XlsxSayfa { ad: string; basliklar: string[]; genislik?: number[]; satirlar: () => AsyncIterable<unknown[]> }

async function* sayfaXml(s: XlsxSayfa, sayac: { n: number }): AsyncIterable<string> {
  yield `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
  yield `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
  yield `<cols>${s.basliklar.map((h, i) => `<col min="${i + 1}" max="${i + 1}" width="${s.genislik?.[i] ?? Math.max(10, h.length + 2)}" customWidth="1"/>`).join("")}</cols><sheetData>`;
  yield `<row r="1">${s.basliklar.map((h, i) => hucreXml(h, `${kolonHarf(i)}1`, 1)).join("")}</row>`;
  let r = 1;
  for await (const satir of s.satirlar()) {
    r++;
    let x = `<row r="${r}">`;
    for (let i = 0; i < satir.length; i++) x += hucreXml(satir[i], `${kolonHarf(i)}${r}`, 0);
    yield x + "</row>";
  }
  sayac.n = r - 1;
  yield `</sheetData></worksheet>`;
}

// Minimal zip (deflate, UTF-8 adlar). Her girdi önce sıkıştırılır, sonra
// gerçek CRC / boyutlarla yerel başlık yazılır.
class Zip {
  private parcalar: Uint8Array[] = [];
  private merkez: Uint8Array[] = [];
  private ofs = 0;
  private adet = 0;
  ham = 0;
  async ekle(ad: string, icerik: AsyncIterable<string>) {
    const z = await sikistir("deflate-raw", icerik);
    this.ham += z.ham;
    const adB = enc.encode(ad);
    const yerel = new DataView(new ArrayBuffer(30));
    yerel.setUint32(0, 0x04034b50, true); yerel.setUint16(4, 20, true); yerel.setUint16(6, 0x0800, true);
    yerel.setUint16(8, 8, true); yerel.setUint16(10, 0, true); yerel.setUint16(12, 0x5b81, true); // 2025-12-01 sabit tarih
    yerel.setUint32(14, z.crc, true); yerel.setUint32(18, z.boyut, true); yerel.setUint32(22, z.ham, true);
    yerel.setUint16(26, adB.length, true); yerel.setUint16(28, 0, true);
    const m = new DataView(new ArrayBuffer(46));
    m.setUint32(0, 0x02014b50, true); m.setUint16(4, 20, true); m.setUint16(6, 20, true); m.setUint16(8, 0x0800, true);
    m.setUint16(10, 8, true); m.setUint16(12, 0, true); m.setUint16(14, 0x5b81, true);
    m.setUint32(16, z.crc, true); m.setUint32(20, z.boyut, true); m.setUint32(24, z.ham, true);
    m.setUint16(28, adB.length, true); m.setUint32(42, this.ofs, true);
    this.parcalar.push(new Uint8Array(yerel.buffer), adB, ...z.parcalar);
    this.merkez.push(new Uint8Array(m.buffer), adB);
    this.ofs += 30 + adB.length + z.boyut;
    this.adet++;
  }
  bitir(): Uint8Array {
    const mBoyut = this.merkez.reduce((t, p) => t + p.length, 0);
    const son = new DataView(new ArrayBuffer(22));
    son.setUint32(0, 0x06054b50, true); son.setUint16(8, this.adet, true); son.setUint16(10, this.adet, true);
    son.setUint32(12, mBoyut, true); son.setUint32(16, this.ofs, true);
    const hepsi = [...this.parcalar, ...this.merkez, new Uint8Array(son.buffer)];
    const out = birlestir(hepsi, hepsi.reduce((t, p) => t + p.length, 0));
    this.parcalar = []; this.merkez = [];
    return out;
  }
}
async function* tek(s: string) { yield s; }

export async function xlsxYaz(sayfalar: XlsxSayfa[]): Promise<{ bayt: Uint8Array; satirlar: number[]; ham: number }> {
  const zip = new Zip();
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sayfalar.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`;
  await zip.ekle("[Content_Types].xml", tek(ct));
  await zip.ekle("_rels/.rels", tek(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`));
  await zip.ekle("xl/workbook.xml", tek(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sayfalar.map((s, i) => `<sheet name="${xmlKacis(s.ad.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`));
  await zip.ekle("xl/_rels/workbook.xml.rels", tek(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sayfalar.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sayfalar.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`));
  await zip.ekle("xl/styles.xml", tek(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`));
  const satirlar: number[] = [];
  for (let i = 0; i < sayfalar.length; i++) {
    const sayac = { n: 0 };
    await zip.ekle(`xl/worksheets/sheet${i + 1}.xml`, sayfaXml(sayfalar[i], sayac));
    satirlar.push(sayac.n);
  }
  const ham = zip.ham;
  return { bayt: zip.bitir(), satirlar, ham };
}

// ---------------------------------------------------------------- yedek
// Tüm geçmiş CSV'leri: [tablo, seçim, sıra, zorunlu mu]. kullanicilar'dan PIN
// ve kimlik bilgileri yedeğe girmez.
export const CSV_TABLOLARI: [string, string, [string, boolean][], boolean][] = [
  ["istemler", "*", [["created_at", true], ["id", true]], true],
  ["istem_kalemleri", "*", [["created_at", true], ["id", true]], true],
  ["istem_log", "*", [["created_at", true], ["id", true]], true],
  ["istem_notlari", "*", [["created_at", true], ["id", true]], false],
  ["istem_duzeltmeleri", "*", [["created_at", true], ["id", true]], false],
  ["fatura_gecmisi", "*", [["created_at", true], ["id", true]], false],
  ["yazdirma_kayitlari", "*", [["created_at", true], ["id", true]], false],
  ["test_katalog", "*", [["grup", true], ["id", true]], true],
  ["test_katalog_log", "*", [["created_at", true], ["id", true]], false],
  ["test_gruplari", "*", [["kod", true]], true],
  ["cihazlar", "*", [["id", true]], false],
  ["kullanicilar", "id,ad_soyad,kisaltma,rol,ekip,aktif,is_admin,created_at", [["id", true]], true],
  ["stok_hareketleri", "*", [["created_at", true], ["id", true]], false],
];

const DUZ_ALAN: Record<string, string> = { patoloji_no: "Patoloji no", kons_no: "Konsültasyon no", blok_no: "Blok", test: "Test", uzman: "Uzman adına", oncelik: "Öncelik", kromojen: "Kromojen" };
const duzDeger = (alan: string, v: unknown) => String((alan === "oncelik" ? ONCELIK[String(v)] ?? v
  : alan === "kromojen" ? ({ kirmizi: "Kırmızı", dab: "DAB" } as Record<string, string>)[String(v)] ?? v : v) || "—");

async function hepsi(ok: Okuyucu, tablo: string, secim: string, sec: OkumaSecenek, zorunlu: boolean, f: (r: Satir) => void, notlar: string[]): Promise<boolean> {
  try {
    for await (const sayfa of ok.sayfalar(tablo, secim, sec)) sayfa.forEach(f);
    return true;
  } catch (e) {
    if (!zorunlu && e instanceof TabloYokHatasi) { notlar.push(`${tablo} okunamadı (tablo yok) — atlandı`); return false; }
    throw e;
  }
}

export async function yedekUret(ok: Okuyucu, { simdi = new Date(), gun = 90 } = {}): Promise<{ dosyalar: Dosya[]; ozet: Ozet; notlar: string[] }> {
  const notlar: string[] = [];
  const tarih = trTarih(simdi);
  const sinir = new Date(simdi.getTime() - gun * 86400000).toISOString();
  const dosyalar: Dosya[] = [];
  const ozet: Ozet = { istem: 0, kalem: 0, log: 0, not: null, durum: {}, teslimBekleyen: 0, gun, xlsxIstem: 0, xlsxKalem: 0, xlsxLog: 0 };

  // 1) Tüm geçmiş — CSV.gz (tablo başına bir dosya)
  for (const [tablo, secim, sira, zorunlu] of CSV_TABLOLARI) {
    const sayac = tablo === "istem_kalemleri" ? (r: Satir) => {
        ozet.durum[r.durum] = (ozet.durum[r.durum] ?? 0) + 1;
        if (r.durum === "tamamlandi" && !r.teslim_at) ozet.teslimBekleyen++;
      } : undefined;
    try {
      const c = await tabloCsvGz(ok, tablo, secim, sira, sayac);
      dosyalar.push({ ad: `tum_gecmis_${tablo}_${tarih}.csv.gz`, tur: "csv.gz", bayt: c.bayt, satir: c.satir, hamBayt: c.ham });
      if (tablo === "istemler") ozet.istem = c.satir;
      if (tablo === "istem_kalemleri") ozet.kalem = c.satir;
      if (tablo === "istem_log") ozet.log = c.satir;
      if (tablo === "istem_notlari") ozet.not = c.satir;
    } catch (e) {
      if (!zorunlu && e instanceof TabloYokHatasi) { notlar.push(`${tablo}: tablo yok — atlandı`); continue; }
      throw e;
    }
  }

  // 2) Son `gun` gün — okunabilir xlsx. Önce küçük eşlemeler.
  const kisi = new Map<string, string>();
  await hepsi(ok, "kullanicilar", "id,ad_soyad", { sira: [["id", true]] }, true, (r) => kisi.set(r.id, r.ad_soyad), notlar);
  const ad = (id: string | null | undefined) => (id ? kisi.get(id) ?? "(silinmiş kullanıcı)" : "");
  const tip = new Map<string, string>();
  await hepsi(ok, "test_gruplari", "kod,ad", { sira: [["kod", true]] }, true, (r) => tip.set(r.kod, r.ad), notlar);
  const katalog = new Map<string, { ad: string; klon: string | null }>();
  await hepsi(ok, "test_katalog", "id,ad,klon", { sira: [["id", true]] }, true, (r) => katalog.set(r.id, { ad: r.ad, klon: r.klon }), notlar);
  const cihaz = new Map<string, string>();
  await hepsi(ok, "cihazlar", "id,ad", { sira: [["id", true]] }, false, (r) => cihaz.set(r.id, r.ad), notlar);

  const ISTEM_SEC = "id,patoloji_no,kons_no,istem_yapan_id,uzman_id,oncelik,not_metni,created_at,fatura_durumu,fatura_girildi,fatura_girilemedi_sebep,fatura_giren_id,fatura_zamani";
  const istem = new Map<string, Satir>();
  await hepsi(ok, "istemler", ISTEM_SEC, { sira: [["created_at", true], ["id", true]], gte: ["created_at", sinir] }, true, (r) => istem.set(r.id, r), notlar);
  const istemNot = new Map<string, string[]>();
  const notVar = await hepsi(ok, "istem_notlari", "istem_id,yazan_id,metin,created_at", { sira: [["created_at", false], ["id", true]], gte: ["created_at", sinir] }, false, (n) => {
    if (!istem.has(n.istem_id)) return;
    const l = istemNot.get(n.istem_id) ?? [];
    l.push(`${oncelikNotMetni(n.metin)} (${ad(n.yazan_id) || "—"}, ${tarihSaat(n.created_at)})`);
    istemNot.set(n.istem_id, l);
  }, notlar);
  const notMetni = (id: string, eski: string | null) => (notVar ? (istemNot.get(id) ?? []).join(" | ") : eski ?? "");

  // Düzeltmeler (küçük tablo): ilk eski değer, istem / kalem düzeyinde
  const duzIlk = new Map<string, Map<string, string>>(); // anahtar: kalem_id ya da "i:"+istem_id
  const duzListe: Satir[] = [];
  await hepsi(ok, "istem_duzeltmeleri", "istem_id,kalem_id,alan,eski_deger,yeni_deger,duzelten_id,created_at", { sira: [["created_at", true], ["id", true]] }, false, (d) => {
    const k = d.kalem_id ?? "i:" + d.istem_id;
    const m = duzIlk.get(k) ?? new Map();
    if (!m.has(d.alan)) m.set(d.alan, d.eski_deger);
    duzIlk.set(k, m);
    if (d.created_at >= sinir) duzListe.push(d);
  }, notlar);

  // Yazdırma özeti (kalem başına sayı + son)
  const yaz = new Map<string, { n: number; son: string }>();
  await hepsi(ok, "yazdirma_kayitlari", "kalem_id,created_at", { sira: [["created_at", true], ["id", true]], gte: ["created_at", sinir] }, false, (y) => {
    const o = yaz.get(y.kalem_id);
    if (o) { o.n++; if (y.created_at > o.son) o.son = y.created_at; } else yaz.set(y.kalem_id, { n: 1, son: y.created_at });
  }, notlar);

  // Kalem → kısa tanım (Durum geçmişi / tekrar kaynağı için) + istem sayaçları
  const KALEM_SEC = "id,istem_id,blok_no,test_id,ozel_test,grup,durum,created_at,updated_at,cihaz_id,tekrar_kaynagi_id,kalite_notu,teslim_alan_id,teslim_at,kromojen,adet";
  const kalemKisa = new Map<string, string>();      // id → "pat|blok|test"
  const istemSay = new Map<string, { n: number; tekrar: number }>();
  const testAdi = (r: Satir) => (r.test_id ? katalog.get(r.test_id)?.ad ?? "(silinmiş test)" : r.ozel_test ?? "");
  await hepsi(ok, "istem_kalemleri", "id,istem_id,blok_no,test_id,ozel_test,tekrar_kaynagi_id", { sira: [["created_at", true], ["id", true]], gte: ["created_at", sinir] }, true, (r) => {
    kalemKisa.set(r.id, `${istem.get(r.istem_id)?.patoloji_no ?? "?"}|${r.blok_no ?? ""}|${testAdi(r)}`);
    const s = istemSay.get(r.istem_id) ?? { n: 0, tekrar: 0 };
    s.n++; if (r.tekrar_kaynagi_id) s.tekrar++;
    istemSay.set(r.istem_id, s);
  }, notlar);

  const sayfalar: XlsxSayfa[] = [
    {
      ad: "İstemler",
      basliklar: ["Patoloji No", "Kons. No", "İsteyen", "Uzman Adına", "Öncelik", "Not", "Tarih", "Kalem Sayısı", "Tekrar", "Fatura Durumu", "Fatura Girilemedi Sebebi", "Fatura Giren", "Fatura Zamanı"],
      genislik: [14, 12, 22, 22, 10, 50, 17, 8, 7, 12, 22, 22, 17],
      satirlar: async function* () {
        const l = [...istem.values()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        for (const i of l) {
          const s = istemSay.get(i.id) ?? { n: 0, tekrar: 0 };
          yield [i.patoloji_no, i.kons_no ?? "", ad(i.istem_yapan_id), ad(i.uzman_id), ONCELIK[i.oncelik] ?? i.oncelik ?? "",
            notMetni(i.id, i.not_metni), tarihSaat(i.created_at), s.n, s.n > 0 && s.tekrar === s.n ? "Evet" : "",
            FATURA_DURUM[i.fatura_durumu] ?? (i.fatura_girildi ? "Girildi" : "Bekliyor"),
            i.fatura_durumu === "girilemedi" ? i.fatura_girilemedi_sebep ?? "Süresi geçti" : "", ad(i.fatura_giren_id), tarihSaat(i.fatura_zamani)];
        }
      },
    },
    {
      ad: "İstem Kalemleri",
      basliklar: ["Patoloji No", "Kons. No", "Blok", "Test", "Klon", "Kromojen", "Adet", "Tip", "İsteyen", "Uzman Adına", "Tarih", "Öncelik", "Durum",
        "Teslim Alan", "Teslim Zamanı", "Tekrar", "Not", "Kalite Notu", "Cihaz", "Tekrar Kaynağı", "Son Güncelleme", "Düzeltildi", "Yazdırma Sayısı", "Son Yazdırma"],
      genislik: [14, 12, 8, 24, 14, 9, 6, 12, 22, 22, 17, 10, 11, 22, 17, 7, 40, 24, 16, 34, 17, 40, 9, 17],
      satirlar: async function* () {
        for await (const sayfa of ok.sayfalar("istem_kalemleri", KALEM_SEC, { sira: [["created_at", false], ["id", true]], gte: ["created_at", sinir] })) {
          for (const r of sayfa) {
            const i = istem.get(r.istem_id) ?? {};
            const dz = [duzIlk.get("i:" + r.istem_id), duzIlk.get(r.id)];
            const guncel: Record<string, unknown> = { patoloji_no: i.patoloji_no, kons_no: i.kons_no, blok_no: r.blok_no, test: testAdi(r), uzman: ad(i.uzman_id), oncelik: i.oncelik, kromojen: r.kromojen };
            const duz = Object.keys(DUZ_ALAN).map((a) => { const e = dz[0]?.get(a) ?? dz[1]?.get(a); return e === undefined ? "" : `${DUZ_ALAN[a]}: ${duzDeger(a, e)} → ${duzDeger(a, guncel[a])}`; }).filter(Boolean).join("; ");
            const kk = r.tekrar_kaynagi_id ? (kalemKisa.get(r.tekrar_kaynagi_id)?.replace(/\|/g, " · ") ?? `(${gun} günden eski kalem)`) : "";
            const y = yaz.get(r.id);
            yield [i.patoloji_no ?? "", i.kons_no ?? "", r.blok_no ?? "", testAdi(r), r.test_id ? katalog.get(r.test_id)?.klon ?? "" : "",
              r.kromojen === "kirmizi" ? "Kırmızı" : r.kromojen === "dab" ? "DAB" : "", Number(r.adet ?? 1), tip.get(r.grup) ?? "Diğer",
              ad(i.istem_yapan_id), ad(i.uzman_id), tarihSaat(r.created_at), ONCELIK[i.oncelik] ?? i.oncelik ?? "", DURUM[r.durum] ?? r.durum ?? "",
              r.teslim_at ? ad(r.teslim_alan_id) : "", tarihSaat(r.teslim_at), r.tekrar_kaynagi_id ? "Evet" : "", i.id ? notMetni(i.id, i.not_metni) : "",
              r.kalite_notu ?? "", r.cihaz_id ? cihaz.get(r.cihaz_id) ?? "" : "", kk, tarihSaat(r.updated_at), duz, y ? y.n : 0, y ? tarihSaat(y.son) : ""];
          }
        }
      },
    },
    {
      ad: "Durum Geçmişi",
      basliklar: ["Zaman", "Patoloji No", "Blok", "Test", "Eski Durum", "Yeni Durum", "Değiştiren"],
      genislik: [17, 14, 8, 24, 16, 18, 22],
      satirlar: async function* () {
        for await (const sayfa of ok.sayfalar("istem_log", "istem_kalem_id,eski_durum,yeni_durum,degistiren_id,created_at", { sira: [["created_at", false], ["id", true]], gte: ["created_at", sinir] })) {
          for (const l of sayfa) {
            const [pat, blok, test] = (kalemKisa.get(l.istem_kalem_id) ?? `(${gun} günden eski kalem)||`).split("|");
            yield [tarihSaat(l.created_at), pat, blok, test, l.eski_durum ? LOG_OLAY[l.eski_durum] ?? l.eski_durum : "—", LOG_OLAY[l.yeni_durum] ?? l.yeni_durum ?? "", ad(l.degistiren_id)];
          }
        }
      },
    },
    {
      ad: "Düzeltmeler",
      basliklar: ["Zaman", "Patoloji No (güncel)", "Alan", "Eski", "Yeni", "Kalem", "Düzelten"],
      genislik: [17, 16, 16, 24, 24, 30, 22],
      satirlar: async function* () {
        for (const d of [...duzListe].reverse()) {
          const k = d.kalem_id ? kalemKisa.get(d.kalem_id)?.split("|") : null;
          yield [tarihSaat(d.created_at), istem.get(d.istem_id)?.patoloji_no ?? `(${gun} günden eski istem)`, DUZ_ALAN[d.alan] ?? d.alan,
            duzDeger(d.alan, d.eski_deger), duzDeger(d.alan, d.yeni_deger), d.kalem_id ? (k ? `${k[1] || "—"} · ${k[2]}` : "(silinmiş/eski kalem)") : "", ad(d.duzelten_id)];
        }
      },
    },
  ];
  const x = await xlsxYaz(sayfalar);
  [ozet.xlsxIstem, ozet.xlsxKalem, ozet.xlsxLog] = x.satirlar;
  dosyalar.unshift({ ad: `istem_yedek_son${gun}gun_${tarih}.xlsx`, tur: "xlsx", bayt: x.bayt, satir: x.satirlar.reduce((a, b) => a + b, 0), hamBayt: x.ham });
  return { dosyalar, ozet, notlar };
}

// ---------------------------------------------------------------- saklama
// Günlük yedekler 30 gün; her ayın 1'i 12 ay. tarih = "YYYY-MM-DD" (TR).
export function saklanirMi(tarih: string, bugun: string): boolean {
  const g = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const fark = (g(bugun) - g(tarih)) / 86400000;
  if (fark < 30) return true;
  if (tarih.slice(8, 10) === "01" && fark < 366) return true;
  return false;
}

export const formatBayt = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function epostaMetni(o: { ozet: Ozet; dosyalar: Dosya[]; ekler: string[]; depolama: string; klasor: string; notlar: string[] }): string {
  const d = o.ozet.durum;
  const ekBayt = o.dosyalar.filter((f) => o.ekler.includes(f.ad)).reduce((t, f) => t + f.bayt.length, 0);
  return [
    `İstem günlük yedeği — ${o.dosyalar.length} dosya, ek toplamı ${formatBayt(ekBayt)}`,
    "",
    `Toplam istem: ${o.ozet.istem}`,
    `Toplam kalem: ${o.ozet.kalem} (Bekleyen ${d.bekleyen ?? 0} · İşlemde ${d.cihazda ?? 0} · Tamamlandı ${d.tamamlandi ?? 0})`,
    `Teslim bekleyen (Tamamlandı, teslim alınmamış): ${o.ozet.teslimBekleyen}`,
    `Durum geçmişi kaydı: ${o.ozet.log}`,
    o.ozet.not === null ? "Notlar: istem_notlari okunamadı" : `Not: ${o.ozet.not}`,
    "",
    `Excel (okunabilir, son ${o.ozet.gun} gün): ${o.ozet.xlsxIstem} istem, ${o.ozet.xlsxKalem} kalem, ${o.ozet.xlsxLog} durum kaydı.`,
    "Tüm geçmiş: tablo başına CSV (gzip; 7-Zip ya da çift tıkla açılır, UTF-8).",
    "",
    "Dosyalar:",
    ...o.dosyalar.map((f) => `  ${f.ad} — ${formatBayt(f.bayt.length)} (${f.satir} satır)${o.ekler.includes(f.ad) ? "" : " [yalnız Storage'da]"}`),
    ...(o.notlar.length ? ["", "Notlar:", ...o.notlar.map((n) => "  " + n)] : []),
    "",
    o.depolama === "ok"
      ? `Aynı dosyalar Storage'da: yedekler/${o.klasor}/`
      : `UYARI: Storage'a yazılamadı (${o.depolama}) — bu e-postadaki ekler tek kopya.`,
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
