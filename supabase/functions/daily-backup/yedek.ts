// yedek.ts — günlük yedeğin SAF yardımcıları (ağ / IO yok). Deno (Edge
// Function) ve Node (yerel ölçüm) ile çalışır.
//
// 2026-12-18: Edge Function'da hem bellek (~150 MB) hem istek başına CPU
// süresi (~2 sn) sınırı var. Bu yüzden:
//  - Satır biçimlendirme veritabanında (yedek_parca_sema.sql:
//    yedek_csv_parca / yedek_xlsx_parca); burada yalnız sıkıştırma ve zip.
//  - Sıkıştırma yerel CompressionStream ile; CRC JS'te hesaplanmaz — gzip
//    trailer'ından alınır (xlsx zip girdisi = gzip'in ham deflate gövdesi).
//  - Her tablo / her Excel sayfası ayrı alt çağrıda üretilir (index.ts);
//    hiçbir çağrı tüm veriyi bellekte tutmaz.

export interface Parca { n: number; s: string; b?: string | null }
export interface Girdi { ad: string; veri: Uint8Array; crc: number; ham: number }

const enc = new TextEncoder();

// Türkiye 2016'dan beri sabit UTC+3 (yaz saati yok).
const TR_MS = 3 * 3600000;
export const trTarih = (d: Date) => new Date(d.getTime() + TR_MS).toISOString().slice(0, 10);

// Metin parçalarını (64 KB tamponla) gzip akışına yazar; çıktı eşzamanlı toplanır.
export async function gzip(uretec: AsyncIterable<string>): Promise<{ bayt: Uint8Array; ham: number }> {
  const cs = new CompressionStream("gzip");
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
  let ham = 0, tampon: string[] = [], uz = 0;
  const bosalt = async () => {
    if (!uz) return;
    const b = enc.encode(tampon.join(""));
    tampon = []; uz = 0; ham += b.length;
    await w.write(b);
  };
  try {
    for await (const s of uretec) {
      tampon.push(s); uz += s.length;
      if (uz >= 65536) await bosalt();
    }
    await bosalt();
    await w.close();
  } catch (e) {
    try { await w.abort(e); } catch { /* kapalı */ }
    await okuma.catch(() => {});
    throw e;
  }
  await okuma;
  return { bayt: birlestir(parcalar, boyut), ham };
}

export function birlestir(parcalar: Uint8Array[], boyut?: number): Uint8Array {
  const out = new Uint8Array(boyut ?? parcalar.reduce((t, p) => t + p.length, 0));
  let o = 0;
  for (const p of parcalar) { out.set(p, o); o += p.length; }
  return out;
}

// gzip → zip girdisi: 10 baytlık başlık (FLG=0) atılır, son 8 bayt CRC32 + boyut.
export function gzipGirdi(ad: string, gz: Uint8Array): Girdi {
  if (gz[0] !== 0x1f || gz[1] !== 0x8b || gz[2] !== 8) throw new Error("geçersiz gzip");
  let bas = 10;
  const flg = gz[3];
  if (flg & 4) bas += 2 + (gz[10] | (gz[11] << 8));                       // FEXTRA
  if (flg & 8) { while (gz[bas] !== 0) bas++; bas++; }                    // FNAME
  if (flg & 16) { while (gz[bas] !== 0) bas++; bas++; }                   // FCOMMENT
  if (flg & 2) bas += 2;                                                  // FHCRC
  const dv = new DataView(gz.buffer, gz.byteOffset, gz.byteLength);
  return { ad, veri: gz.subarray(bas, gz.length - 8), crc: dv.getUint32(gz.length - 8, true), ham: dv.getUint32(gz.length - 4, true) };
}

// Zip (deflate, UTF-8 adlar), hazır sıkıştırılmış girdilerden.
export function zipYaz(girdiler: Girdi[]): Uint8Array {
  const parcalar: Uint8Array[] = [];
  const merkez: Uint8Array[] = [];
  let ofs = 0;
  for (const g of girdiler) {
    const adB = enc.encode(g.ad);
    const y = new DataView(new ArrayBuffer(30));
    y.setUint32(0, 0x04034b50, true); y.setUint16(4, 20, true); y.setUint16(6, 0x0800, true); y.setUint16(8, 8, true);
    y.setUint16(10, 0, true); y.setUint16(12, 0x5b81, true);
    y.setUint32(14, g.crc, true); y.setUint32(18, g.veri.length, true); y.setUint32(22, g.ham, true);
    y.setUint16(26, adB.length, true);
    const m = new DataView(new ArrayBuffer(46));
    m.setUint32(0, 0x02014b50, true); m.setUint16(4, 20, true); m.setUint16(6, 20, true); m.setUint16(8, 0x0800, true);
    m.setUint16(10, 8, true); m.setUint16(14, 0x5b81, true);
    m.setUint32(16, g.crc, true); m.setUint32(20, g.veri.length, true); m.setUint32(24, g.ham, true);
    m.setUint16(28, adB.length, true); m.setUint32(42, ofs, true);
    parcalar.push(new Uint8Array(y.buffer), adB, g.veri);
    merkez.push(new Uint8Array(m.buffer), adB);
    ofs += 30 + adB.length + g.veri.length;
  }
  const mBoyut = merkez.reduce((t, p) => t + p.length, 0);
  const son = new DataView(new ArrayBuffer(22));
  son.setUint32(0, 0x06054b50, true); son.setUint16(8, girdiler.length, true); son.setUint16(10, girdiler.length, true);
  son.setUint32(12, mBoyut, true); son.setUint32(16, ofs, true);
  return birlestir([...parcalar, ...merkez, new Uint8Array(son.buffer)]);
}

// ---------------------------------------------------------------- Excel sayfaları
export interface SayfaTanim { kod: string; ad: string; basliklar: string[]; genislik: number[]; dilim: number }
export const SAYFALAR: SayfaTanim[] = [
  { kod: "istemler", ad: "İstemler", dilim: 5000,
    basliklar: ["Patoloji No", "Kons. No", "İsteyen", "Uzman Adına", "Öncelik", "Not", "Tarih", "Kalem Sayısı", "Tekrar", "Fatura Durumu", "Fatura Girilemedi Sebebi", "Fatura Giren", "Fatura Zamanı"],
    genislik: [14, 12, 22, 22, 10, 50, 17, 8, 7, 12, 22, 22, 17] },
  { kod: "kalemler", ad: "İstem Kalemleri", dilim: 2000,
    basliklar: ["Patoloji No", "Kons. No", "Blok", "Test", "Klon", "Kromojen", "Adet", "Tip", "İsteyen", "Uzman Adına", "Tarih", "Öncelik", "Durum",
      "Teslim Alan", "Teslim Zamanı", "Tekrar", "Not", "Kalite Notu", "Cihaz", "Tekrar Kaynağı", "Son Güncelleme", "Düzeltildi", "Yazdırma Sayısı", "Son Yazdırma"],
    genislik: [14, 12, 8, 24, 14, 9, 6, 12, 22, 22, 17, 10, 11, 22, 17, 7, 40, 24, 16, 34, 17, 40, 9, 17] },
  { kod: "log", ad: "Durum Geçmişi", dilim: 10000,
    basliklar: ["Zaman", "Patoloji No", "Blok", "Test", "Eski Durum", "Yeni Durum", "Değiştiren"],
    genislik: [17, 14, 8, 24, 16, 18, 22] },
  { kod: "duzeltmeler", ad: "Düzeltmeler", dilim: 5000,
    basliklar: ["Zaman", "Patoloji No (güncel)", "Alan", "Eski", "Yeni", "Kalem", "Düzelten"],
    genislik: [17, 16, 16, 24, 24, 30, 22] },
];

const xmlKacis = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const harf = (i: number) => String.fromCharCode(65 + i);

// Sayfa XML'i: başlık + veritabanından gelen <row> dilimleri.
export async function* sayfaXml(t: SayfaTanim, dilimler: AsyncIterable<string>): AsyncIterable<string> {
  yield `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
  yield `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
  yield `<cols>${t.genislik.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>`;
  yield `<row r="1">${t.basliklar.map((h, i) => `<c r="${harf(i)}1" t="inlineStr" s="1"><is><t>${xmlKacis(h)}</t></is></c>`).join("")}</row>`;
  for await (const d of dilimler) yield d;
  yield `</sheetData></worksheet>`;
}
async function* tek(s: string) { yield s; }

// Excel'in sabit parçaları (içerik türleri, ilişkiler, çalışma kitabı, stiller).
export async function xlsxSabitGirdiler(sayfalar: SayfaTanim[]): Promise<Girdi[]> {
  const x = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
  const parcalar: [string, string][] = [
    ["[Content_Types].xml", `${x}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sayfalar.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${x}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${x}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sayfalar.map((s, i) => `<sheet name="${xmlKacis(s.ad.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${x}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sayfalar.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sayfalar.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${x}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
  ];
  const out: Girdi[] = [];
  for (const [ad, metin] of parcalar) out.push(gzipGirdi(ad, (await gzip(tek(metin))).bayt));
  return out;
}

// ---------------------------------------------------------------- CSV tabloları
// Tüm geçmiş: tablo başına CSV.gz. dilim = veritabanından bir çağrıdaki satır.
export const CSV_TABLOLARI: { tablo: string; zorunlu: boolean; dilim: number }[] = [
  { tablo: "istemler", zorunlu: true, dilim: 20000 },
  { tablo: "istem_kalemleri", zorunlu: true, dilim: 20000 },
  { tablo: "istem_log", zorunlu: true, dilim: 20000 },
  { tablo: "istem_notlari", zorunlu: false, dilim: 20000 },
  { tablo: "istem_duzeltmeleri", zorunlu: false, dilim: 20000 },
  { tablo: "fatura_gecmisi", zorunlu: false, dilim: 20000 },
  { tablo: "yazdirma_kayitlari", zorunlu: false, dilim: 20000 },
  { tablo: "test_katalog", zorunlu: true, dilim: 20000 },
  { tablo: "test_katalog_log", zorunlu: false, dilim: 20000 },
  { tablo: "test_gruplari", zorunlu: true, dilim: 20000 },
  { tablo: "cihazlar", zorunlu: false, dilim: 20000 },
  { tablo: "kullanicilar", zorunlu: true, dilim: 20000 },
  { tablo: "stok_hareketleri", zorunlu: false, dilim: 20000 },
];

// Bir tabloyu veritabanı dilimleriyle CSV.gz'ye akıtır. Tablo yoksa null.
export async function csvGz(cagir: (ofs: number, lim: number, baslik: boolean) => Promise<Parca | null>, dilim: number)
  : Promise<{ bayt: Uint8Array; satir: number; ham: number } | null> {
  const ilk = await cagir(0, dilim, true);
  if (!ilk) return null;
  let satir = 0;
  async function* uret() {
    yield "\ufeff"; // Excel'in UTF-8 tanıması için BOM
    if (!ilk!.n) { yield "(boş tablo)\r\n"; return; }
    yield (ilk!.b ?? "") + "\r\n";
    let p: Parca | null = ilk;
    let ofs = 0;
    while (p && p.n) {
      satir += p.n;
      yield p.s + "\r\n";
      if (p.n < dilim) return;
      ofs += dilim;
      p = await cagir(ofs, dilim, false);
    }
  }
  const z = await gzip(uret());
  return { bayt: z.bayt, satir, ham: z.ham };
}

// ---------------------------------------------------------------- saklama / metin
// Günlük yedekler 30 gün; her ayın 1'i 12 ay. tarih = "YYYY-MM-DD" (TR).
export function saklanirMi(tarih: string, bugun: string): boolean {
  const g = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const fark = (g(bugun) - g(tarih)) / 86400000;
  if (fark < 30) return true;
  if (tarih.slice(8, 10) === "01" && fark < 366) return true;
  return false;
}

export const formatBayt = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export interface DosyaBilgi { ad: string; bayt: number; satir: number }
// deno-lint-ignore no-explicit-any
export function epostaMetni(o: { ozet: any; gun: number; dosyalar: DosyaBilgi[]; ekler: string[]; depolama: string; klasor: string; notlar: string[] }): string {
  const z = o.ozet || {}, d = z.durum || {};
  const ekBayt = o.dosyalar.filter((f) => o.ekler.includes(f.ad)).reduce((t, f) => t + f.bayt, 0);
  return [
    `İstem günlük yedeği — ${o.dosyalar.length} dosya, ek toplamı ${formatBayt(ekBayt)}`,
    "",
    `Toplam istem: ${z.istem ?? "?"}`,
    `Toplam kalem: ${z.kalem ?? "?"} (Bekleyen ${d.bekleyen ?? 0} · İşlemde ${d.cihazda ?? 0} · Tamamlandı ${d.tamamlandi ?? 0})`,
    `Teslim bekleyen (Tamamlandı, teslim alınmamış): ${z.teslim_bekleyen ?? "?"}`,
    `Durum geçmişi kaydı: ${z.log ?? "?"} · Not: ${z.not ?? "?"}`,
    "",
    `Excel (okunabilir, son ${o.gun} gün): ${z.x_istem ?? "?"} istem, ${z.x_kalem ?? "?"} kalem, ${z.x_log ?? "?"} durum kaydı, ${z.x_duzeltme ?? "?"} düzeltme.`,
    "Tüm geçmiş: tablo başına CSV (gzip; 7-Zip ya da çift tıkla açılır, UTF-8).",
    "",
    "Dosyalar:",
    ...o.dosyalar.map((f) => `  ${f.ad} — ${formatBayt(f.bayt)} (${f.satir} satır)${o.ekler.includes(f.ad) ? "" : " [yalnız Storage'da]"}`),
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
