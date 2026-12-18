// app.js — ekran mantığı. Veriye HER ZAMAN Api.* üzerinden erişir,
// Supabase'i doğrudan görmez (bkz. api.js).

// yonetim_sema.sql henüz çalıştırılmadıysa (test_gruplari tablosu yoksa)
// bu sabit liste devrede kalır; initApp() dinamik listeyi çekebilirse
// GROUPS/TIP'i onunla değiştirir (bkz. initApp).
const DEFAULT_GROUPS = [
  ["ihc", "IHC"], ["hk", "Histokimya"], ["mol", "Moleküler"],
  ["kesit", "Yeni Kesit"], ["hucre", "Hücre Bloğu"], ["yayma", "Yeniden Yayma"], ["diger", "Diğer"],
];
let GROUPS = DEFAULT_GROUPS;
let TIP = Object.fromEntries(GROUPS);
const ROL_LABEL = { uzman: "Uzman Patolog", asistan: "Asistan", teknisyen: "Teknisyen" };
// Veritabanındaki değer "cihazda" kalır — görünen ad "İşlemde".
const PILL = { bekleyen: ["st-bekleyen", "Bekleyen"], cihazda: ["st-cihazda", "İşlemde"], tamamlandi: ["st-tamamlandi", "Tamamlandı"] };
// Öncelik: veritabanında 'stat' kalır; görünen ad "Çok Acil". Satır içi
// rozetlerde yer dar — kısa ad "Ç.ACİL", tam ad üzerine gelince (title) ya
// da dokununca (data-ipucu → bildirim).
const PRIO = { rutin: ["p-rutin", "Rutin"], acil: ["p-acil", "Acil"], stat: ["p-stat", "Çok Acil"] };
const PRIO_KISA = { rutin: "Rutin", acil: "Acil", stat: "Ç.ACİL" };
const prioCip = (o) => (PRIO[o]
  ? `<span class="prio ${PRIO[o][0]}"${o === "stat" ? ` title="${PRIO[o][1]}" data-ipucu="${PRIO[o][1]}"` : ""}>${PRIO_KISA[o]}</span>`
  : "");
// Kesit / arşiv satırı ve çıktılar: büyük harf kısa ad / tam ad.
const PRIO_BUYUK = { acil: "ACİL", stat: "Ç.ACİL" };
const prioBuyukCip = (o) => `<span class="prio ${PRIO[o][0]}" title="${PRIO[o][1]}" data-ipucu="${PRIO[o][1]}">${PRIO_BUYUK[o]}</span>`;
const PRIO_CIKTI = { acil: "(ACİL)", stat: "(ÇOK ACİL)" };
// Eski / sunucuda üretilen düzeltme notları "Öncelik Acil → STAT olarak
// düzeltildi" — görünürken "Çok Acil" (kayıtlı metin değişmez).
const oncelikNotMetni = (m) => String(m == null ? "" : m)
  .replace(/Öncelik (?:Rutin|Acil|STAT) → (?:Rutin|Acil|STAT) olarak düzeltildi/g, (x) => x.replace(/STAT/g, "Çok Acil"));
const KUYRUK_EXPORT_COLS = [
  { label: "Patoloji No", value: (r) => r.patoloji_no },
  { label: "Kons. No", value: (r) => r.kons_no || "" },
  { label: "Blok", value: (r) => r.blok_no },
  { label: "Test", value: (r) => r.test_adi },
  { label: "Klon", value: (r) => r.klon || "" },
  { label: "Kromojen", value: (r) => (r.kromojen === "kirmizi" ? "Kırmızı" : r.kromojen === "dab" ? "DAB" : "") },
  { label: "Adet", value: (r) => (r.adet != null ? adetSayi(r) : "") },
  { label: "Kontrol", value: (r) => r.kontrol || "" },
  { label: "Tip", value: (r) => TIP[r.grup] || "Diğer" },
  { label: "İsteyen", value: (r) => r.isteyen_adi || "" },
  { label: "Uzman Adına", value: (r) => r.uzman_adi || "" },
  { label: "Tarih", value: (r) => formatDateFull(r.created_at) },
  { label: "Öncelik", value: (r) => PRIO[r.oncelik][1] },
  { label: "Durum", value: (r) => PILL[r.durum][1] },
  { label: "Teslim Alan", value: (r) => r.teslim_alan_adi || "" },
  { label: "Teslim Zamanı", value: (r) => (r.teslim_at ? formatDateFull(r.teslim_at) : "") },
  { label: "Tekrar", value: (r) => (r.tekrar_kaynagi_id ? "Evet" : "") },
  { label: "Not", value: (r) => notlarOf(r).map((n) => n.yazan ? `${n.metin} (${n.yazan}, ${formatDateFull(n.zaman)})` : n.metin).join(" | ") },
  { label: "Kalite Notu", value: (r) => r.kalite_notu || "" },
  { label: "Kesildi", value: (r) => (r.kesildi_at ? `${formatDateFull(r.kesildi_at)}${r.kesen_adi ? ` · ${r.kesen_adi}` : ""}` : "") },
  { label: "Blok Çıkarıldı", value: (r) => (r.blok_cikarildi_at ? `${formatDateFull(r.blok_cikarildi_at)}${r.cikaran_adi ? ` · ${r.cikaran_adi}` : ""}` : "") },
  { label: "Düzeltildi", value: (r) => duzeltmeOzeti(r) },
];
// Ekipler (kullanicilar.ekip / test_gruplari.ekip — ekip_sema.sql'deki kısıtla aynı liste).
const EKIPLER = [["immun", "İmmün"], ["histomol", "Histokimya-Moleküler"], ["sito", "Sitoloji"], ["kesit", "Kesit"], ["arsiv", "Arşiv"], ["sekreter", "Sekreter"]];
const EKIP_AD = Object.fromEntries(EKIPLER);
const EMPTY_MSG = {
  kuyruk: { t: "Bir istek seç", d: "Detayını ve durum geçmişini görmek için soldan bir satıra dokun, ya da yeni istek ver." },
  setler: { t: "Bir set seç", d: "Testlerini görmek ve doğrudan istek vermek için bir karta dokun." },
  sablonlar: { t: "Bir şablon seç", d: "Düzenlemek için bir şablona dokun, ya da yeni şablon oluştur." },
  cihazlar: { t: "Bir cihaz seç", d: "Düzenlemek için bir cihaza dokun, ya da yeni cihaz ekle." },
  hizmetler: { t: "Faturalama", d: "Her satır bir istemi temsil eder. \"Girildi\" ile faturalandığını işaretle." },
  kullanicilar: { t: "Bir kullanıcı seç", d: "Düzenlemek için bir kullanıcıya dokun, ya da yeni kullanıcı ekle." },
  "test-gruplari": { t: "Bir grup seç", d: "Düzenlemek için bir gruba dokun, ya da yeni grup ekle." },
  "test-katalogu": { t: "Bir test seç", d: "Klon, kontrol, açıklama ve geçmişini görmek için bir teste dokun." },
  yetkiler: { t: "Yetkiler", d: "Kutuyu işaretleyince anında kaydedilir. Yönetici her zaman tam yetkilidir." },
  yedekler: { t: "Otomatik yedekler", d: "Her gece 02:00'de alınan veritabanı yedeklerini buradan indirebilirsiniz." },
  istatistikler: { t: "İstatistikler", d: "Canlı veritabanından hesaplanır — tarih aralığını ve dönemi üstten seç." },
  duyurular: { t: "Duyurular", d: "Teste ya da cihaza bağlı duyurular İstek Ver formunda, İş Kuyruğu'nda ve detayda da görünür." },
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// ---------------- Piksel ikonlar (tip rozetleri + Tekrar) ----------------
// "#" = dolu piksel; 12×12 ızgara, 1 birim = 1 CSS px (retina'da tam 2× —
// bulanıklaşmaz). fill=currentColor: rozetin rengini (tip × tema × mod) alır.
const PIXEL_ICONS = {
  ihc:   ["##........##", "###......###", ".###....###.", "..###..###..", "...######...", "....####....", ".....##.....", ".....##.....", ".....##.....", ".....##.....", "....####....", "............"],
  hk:    ["............", ".....##.....", ".....##.....", "....####....", "....####....", "...######...", "..########..", "..##.#####..", "..#.######..", "..########..", "...######...", "....####...."],
  mol:   [".##.####.##.", "..##....##..", "...##..##...", ".....##.....", "...##..##...", "..##....##..", ".##.####.##.", "..##....##..", "...##..##...", ".....##.....", "...##..##...", "..##....##.."],
  fish:  ["............", "............", "............", "...#####...#", ".########.##", "##.#########", "############", ".########.##", "...#####...#", "............", "............", "............"],
  kesit: ["............", ".........###", "........####", ".......####.", "......####..", ".....###....", "....#.......", "...##.......", "..##........", ".##.........", "##..........", "............"],
  hucre: ["............", ".##########.", ".#........#.", ".#.##..#..#.", ".#.##.....#.", ".#.....##.#.", ".#..#..##.#.", ".#........#.", ".#.##..#..#.", ".#.##.....#.", ".##########.", "............"],
  yayma: ["............", "............", "............", "############", "#...##...###", "#..####..###", "#...##...###", "############", "............", "............", "............", "............"],
  diger: ["............", "............", "............", "............", "............", ".##..##..##.", ".##..##..##.", "............", "............", "............", "............", "............"],
  tekrar: ["...####...", ".##....#.#", ".#.....###", "#.....####", "#.........", ".........#", "####.....#", "###.....#.", "#.#....##.", "...####..."],
};
function pixelSvg(rows) {
  const h = rows.length, w = rows[0].length;
  let rects = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      if (row[x] !== "#") continue;
      let x2 = x;
      while (x2 < w && row[x2] === "#") x2++;
      rects += `<rect x="${x}" y="${y}" width="${x2 - x}" height="1"/>`;
      x = x2;
    }
  });
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
const PIXEL_SVG = Object.fromEntries(Object.entries(PIXEL_ICONS).map(([k, v]) => [k, pixelSvg(v)]));
// Test grupları dinamik (Test Grupları sayfasından yenisi eklenebilir) —
// tanınmayan kod Diğer'in ikonu + rengiyle gösterilir.
const TIP_KODLARI = new Set(["ihc", "hk", "mol", "fish", "kesit", "hucre", "yayma", "diger"]);
function tipKey(grup) {
  const k = String(grup || "").toLowerCase();
  return TIP_KODLARI.has(k) ? k : "diger";
}
function tipTag(grup) {
  const k = tipKey(grup);
  return `<span class="tag" data-g="${k}">${PIXEL_SVG[k]}${esc(TIP[grup] || "Diğer")}</span>`;
}
const TEKRAR_BADGE = `<span class="badge-tekrar" title="Boya tekrarı">${PIXEL_SVG.tekrar}Tekrar</span>`;

const GERI_IKON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5"/></svg>`;
// Barkod okut (barkod.js) — İstek Ver formu, İş Kuyruğu ve Hizmetler arama kutusu.
const TARA_IKON = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>`;
const SEARCH_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/></svg>`;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function timeAgo(iso) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "az önce";
  if (min < 60) return min + " dk önce";
  const sa = Math.floor(min / 60);
  if (sa < 24) return sa + " sa önce";
  return Math.floor(sa / 24) + " gün önce";
}
function formatDT(iso) {
  return new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function formatDateFull(iso) {
  return new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
// Unvanlar ("Öğr. Gör. Dr.", "Prof.Dr.", "Arş. Gör.") atlanır, ilk ve son adın
// baş harfleri alınır: "Öğr. Gör. Dr. Fatih Demir" → "FD", "M. Urgancı" → "MU".
const UNVANLAR = new Set(["prof", "doç", "doc", "dr", "öğr", "ogr", "gör", "gor", "arş", "ars", "yrd", "uzm", "op"]);
function initials(name) {
  const parts = String(name || "").split(/\s+/).filter((tok) => {
    const parcalar = tok.split(".").filter(Boolean);
    return parcalar.length && !parcalar.every((x) => UNVANLAR.has(x.toLocaleLowerCase("tr")));
  });
  const pick = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return pick.map((p) => p[0].toLocaleUpperCase("tr")).join("") || "?";
}

// ---------------- Avatarlar ----------------
// Bucket private → imzalı URL'ler (24 saat) girişte toplu alınır, 6 saatte
// bir ve kendi fotoğrafını değiştirince tazelenir. Fotoğraf yoksa baş harf.
const AVATAR_URL_SURE_SN = 24 * 3600;
let AVATAR_BY_ID = {}, AVATAR_BY_NAME = {};
let avatarTimer = null;
async function refreshAvatarlar() {
  try {
    const a = await Api.getAvatarlar(AVATAR_URL_SURE_SN);
    AVATAR_BY_ID = a.byId; AVATAR_BY_NAME = a.byName;
  } catch (e) { /* profil_sema.sql yoksa ya da geçici hata — baş harflerle devam */ }
}
function avatarHTML({ id, ad }, cls = "av") {
  const url = (id && AVATAR_BY_ID[id]) || (ad && AVATAR_BY_NAME[ad]);
  return url
    ? `<span class="${cls} has-img"><img src="${esc(url)}" alt=""></span>`
    : `<span class="${cls}">${esc(initials(ad || "?"))}</span>`;
}
function renderMe() {
  if (!session) return;
  $("#meAv").outerHTML = avatarHTML({ id: session.id, ad: session.ad_soyad }, "av").replace('class="av', 'id="meAv" class="av');
}
function groupByGrup(list) {
  const out = {};
  list.forEach((item) => { (out[item.grup] ??= []).push(item); });
  return out;
}
// Yeni İstek formundaki "Hazır Setler" hızlı-doldurma pasifleştirilmiş
// setleri teklif etmesin diye SETS_INST hep aktif olanlardan hesaplanır.
function activeSetsInst(list) {
  return groupByGrup(list.filter((s) => s.aktif));
}

// istem_test_kullanim_v satırlarını (zaten son_kullanim'e göre azalan sırada)
// CAT'teki ad/klon ile zenginleştirip gruba göre ayırır. Pasifleştirilmiş/
// silinmiş testler (artık CAT'te yok) sessizce atlanır.
function buildRecentTests(usageRows) {
  const byGrup = {};
  usageRows.forEach((u) => {
    const t = (CAT[u.grup] || []).find((c) => c.id === u.test_id);
    if (!t) return;
    (byGrup[u.grup] ??= []).push({ id: t.id, ad: t.ad, klon: t.klon, grup: u.grup });
  });
  return byGrup;
}

function buildRecentSetlerMap(usageRows) {
  const map = new Map();
  usageRows.forEach((u) => map.set(u.istek_seti_id, { son_kullanim: u.son_kullanim, kullanim_sayisi: u.kullanim_sayisi }));
  return map;
}

let toastTimer = null;
function toast(msg, isErr) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (isErr ? " err" : "");
  clearTimeout(toastTimer);
  // Uzun (hata nedeni içeren) mesajlar okunabilsin diye daha uzun kalır.
  toastTimer = setTimeout(() => t.classList.remove("show"), Math.max(2600, Math.min(12000, String(msg).length * 60)));
}

// ---------------- Excel'e Aktar (manuel, tarayıcı tarafı — SheetJS) ----------------
// columns: [{label, value(row)}]. Dosya adı otomatik tarih damgalı.
function exportToExcel(rows, columns, filenamePrefix) {
  if (!rows.length) { toast("Aktarılacak kayıt yok", true); return; }
  const data = rows.map((r) => Object.fromEntries(columns.map((c) => [c.label, c.value(r)])));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Veri");
  const tarih = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${filenamePrefix}_${tarih}.xlsx`);
}

// "Excel'e Aktar ▾" butonu + Görünenler/Tümü mini menüsü — hem İş Kuyruğu
// hem Hizmetler sayfasında aynı davranışı verir. onPick("gorunen"|"tum")
// export'u tetikler.
function bindExportMenu(boxSel, onPick) {
  const box = $(boxSel);
  if (!box) return;
  box.querySelector(".exportbtn").addEventListener("click", (e) => {
    e.stopPropagation();
    box.querySelector(".thfilter").classList.toggle("open");
  });
  box.querySelectorAll("[data-exp]").forEach((opt) => {
    opt.addEventListener("click", (e) => {
      e.stopPropagation();
      box.querySelector(".thfilter").classList.remove("open");
      onPick(opt.dataset.exp);
    });
  });
}
const exportMenuHTML = (gorunenEtiket = "Görünenler") => `
  <div class="exportbox">
    <button class="btn-ghost btn-sm exportbtn">Excel'e Aktar ▾</button>
    <div class="thfilter" style="right:auto;left:0">
      <button class="thopt" data-exp="gorunen">${gorunenEtiket}</button>
      <button class="thopt" data-exp="tum">Tümü</button>
    </div>
  </div>`;
const EXPORT_MENU_HTML = exportMenuHTML();
document.addEventListener("click", () => $$(".exportbox .thfilter.open").forEach((p) => p.classList.remove("open")));
// Çoklu seçim: checkbox üstünde sürükleyerek seçim (masaüstü, opsiyonel) —
// sürüklemeyi nerede bitirirse bitirsin devreyi kapatır.
document.addEventListener("mouseup", () => { dragStartId = null; dragActive = false; });

// Yönetim ekranlarındaki "Sil" aksiyonlarının ortak yolu — basit bir
// onay diyaloğu + silme + başarı/hata geri bildirimi. Kayıt başka bir
// tabloda kullanılıyorsa (api.js'teki deleteRow FK ihlalini yakalayıp
// e.isReferenced/e.hasAuthAccount işaretler) anlamlı mesaj gösterilir.
async function confirmAndDelete(label, deleteFn, onSuccess) {
  if (!confirm(`"${label}" kalıcı olarak silinsin mi? Bu geri alınamaz.`)) return;
  try {
    await deleteFn();
    await onSuccess();
  } catch (e) {
    toast(e && (e.isReferenced || e.hasAuthAccount || e.isForbidden) ? e.message : "Silinemedi", true);
  }
}


// ---- state ----
let session = null;
let CAT = {}, UZMANLAR = [], CIHAZLAR = [];
let ISTEK_SETLERI = [], SETS_INST = {};   // kurumsal, herkese açık
let SABLONLAR = [], SETS_SABLON = {};     // kendi şablonların + başkalarının herkese açık olanları
let RECENT_TESTS = {};                    // {grup: [{id,ad,klon,grup}]} — kullanıcının en son kullandığı testler
let RECENT_SETLER = new Map();            // istek_seti_id -> {son_kullanim, kullanim_sayisi}
const RECENT_CAP = 20;                    // Tek Tek Seç varsayılan görünümünde grup başına üst sınır
const RECENT_SET_CAP = 10;                // Hazır Setler varsayılan görünümünde üst sınır
let rows = [];
let selId = null, searchQ = "";
let aramaTam = false;         // arama barkoddan geldi: patoloji no TAM eşleşme (elle yazılan "içerir")
let bulkSelected = new Set(); // kalem_id'ler — çoklu seçim (İş Kuyruğu)
let bulkAnchor = null;        // Shift+tık ile ardışık aralık genişletmede sabit kalan "temel" satır
let dragStartId = null;       // checkbox sürükleyerek seçim (masaüstü, opsiyonel) — mousedown olan satır
let dragActive = false;       // fare gerçekten başka bir satıra taşındı mı (basit tıkla karışmasın diye)
let dragValue = false;        // sürüklenirken uygulanacak checked durumu
let uzunBasTimer = null;      // dokunmatik uzun basma
let uzunBasildi = false;      // uzun basma oldu — ardından gelen tık yok sayılır
let pageUnsub = null;
let grp = "ihc", prio = "rutin";
let selectedTests = new Map(); // test_id -> {ad,klon,grup}
let customItems = []; // {ad, sel, grup}
let uiWired = false;
let currentPage = "kuyruk";
let setFilterGrup = "all", setFilterUzmanlik = "all";
// Metin alanları: küçük harfe çevrilmiş alt-dizi arama. Set alanları
// (tip/oncelik/durum): çoklu seçim — "durum" aynı zamanda üstteki
// Tümü/Bekleyen/Cihazda/Tamamlandı sekmeleriyle PAYLAŞILAN tek gerçek kaynak
// (bkz. isTabActive/setDurumTab) — sekmeler tek değere kısayol, sütun
// başlığındaki checkbox listesi aynı Set'i çoklu işaretleyebilir.
function freshColFilters() {
  return {
    pat: "", blok: "", test: "", isteyen: "", uzman: "",
    // Hücredeki metne tıklanarak konan TAM eşleşme filtreleri ("CD3" → CD30 gelmez).
    testTam: "", isteyenTam: "", uzmanTam: "",
    tip: new Set(), oncelik: new Set(), durum: new Set(),
    tekrar: new Set(), // "tekrar" | "normal" — İstek sütununun filtre panelinde
  };
}
let colFilters = freshColFilters();
// Kapsam (üst çip satırı): "benim" | "ekibim" | "tumu" | "g:<grup kodu>".
// Kesit ekranı: kesit ekibinin grup çipi ya da kesit ekibi üyesinin "Ekibim"i.
let kapsam = "tumu";
let kesitSekme = "kesilecek"; // kesit ekranı: "kesilecek" | "kesildi" | "hepsi"
let arsivSekme = "hepsi";     // arşiv ekranı: "hepsi" | "cikarilacak" | "cikarildi"
let GRUP_BILGI = {};          // grup kodu -> {kod, ad, ekip, kesit_gerektirir, kisa_ad, sira, aktif}
let secimModu = false;        // dokunmatik: uzun basınca açılan seçim modu
let yaziyorKanal = null;      // "Yazıyor…" Presence kanalı (Api.yaziyorKanali)
let yazanlar = [];            // şu an istem yazan BAŞKA kullanıcılar
let yaziyorSon = null, yaziyorTimer = null, yaziyorBosTimer = null, yaziyorSonGonderim = 0;
let duzeltmeAcik = false;     // detay panelinde düzeltme formu açık (yenileme bekler)
let AYARLAR = {};             // sistem_ayarlari (teslim_sema.sql): teslim_gecikme_saat, teslim_takip_baslangic
let teslimSekmesi = false;    // "Teslim bekleyen" sekmesi (Benim İsteklerim; durum filtresi = Tamamlandı)
const KESILDI_GUN = 7;        // "Kesildi" sekmesi: son kaç günün kesimleri
let sortCol = null, sortDir = "asc";
let caseView = null; // aktifken bir patoloji_no string'i (vaka görünümü)
let kaliteDrafts = new Map(); // kalem_id -> kaydedilmemiş kalite notu taslağı
let detailStale = false;      // detayda yazı yazılırken gelen realtime yenilemesi ertelendi mi
let notDrafts = new Map();    // istem_id -> kaydedilmemiş yeni not taslağı (detay paneli)
// Liste yükü (kons_eski_sema.sql): Bekleyen / Cihazda tarih sınırı olmadan
// HEPSİ; Tamamlandı yalnız seçilen pencere — tamamlanma zamanına göre son
// 7 / 30 / 90 gün ya da Tümü (kullanıcı başına hatırlanır). Pencerede
// TAMAMLANAN_LIMIT'ten fazlası varsa en yeniler gelir, tablonun sonunda
// "Daha eskileri yükle". Teslim bekleyenler ve son KESILDI_GUN günde
// kesilenler pencere dışında da gelir. Vaka görünümü her zaman tüm
// geçmiştir (pencere dışı kalemler ayrıca çekilir, __vaka işaretli).
const TAMAMLANAN_SECENEK = [[7, "7 gün"], [30, "30 gün"], [90, "90 gün"], [0, "Tümü"]];
const TAMAMLANAN_LIMIT = 200;
let tamamlananGun = 7;
let tamamlananLimit = TAMAMLANAN_LIMIT; // 0 = sınırsız
let dahaEskiVar = false;      // pencerede yüklenmeyen tamamlanan var
let gizliEskiSayisi = 0;      // pencere dışında kalan (yüklenmeyen) Tamamlandı sayısı
const tamamlananGunKey = () => "istem_tamamlanan_gun:" + (session ? session.id : "");
function tamamlananGunOku() {
  try {
    const v = localStorage.getItem(tamamlananGunKey());
    if (v !== null && TAMAMLANAN_SECENEK.some(([g]) => String(g) === v)) return Number(v);
  } catch (e) { /* varsayılan */ }
  return 7;
}
// Eski açık işler: AYARLAR.eski_acik_gun günden (varsayılan 14) önce istenmiş
// Bekleyen / Cihazda kalemler tablonun başında, varsayılan KAPALI şeritte —
// listenin üstünü itmezler; sıralama ayarından bağımsız (en eski önce).
let eskiSeritAcik = false;

// ---------------- Canlı güncelleme + senkron (performans_sema.sql) ----------------
// TEK canlı kanal (Api.canliKanal): yayın kanalı ya da tablo dinleme (yedek).
// Olayda liste baştan çekilmez: değişen kalem / istem kimlikleri 500 ms
// biriktirilip yalnız onlar çekilir (Api.kalemleriGetir). Tam senkron:
// açılış, tarih seçimi, ↻ Yenile, sekme görünür olunca (en sık 30 sn'de
// bir), yeniden bağlanınca ve görünürken 5 dakikada bir.
let canli = null;                  // { kapat(), mod() }
let canliMod = null;               // "yayin" | "tablo" | null
let canliDurum = "BEKLENIYOR";     // SUBSCRIBED | CHANNEL_ERROR | TIMED_OUT | CLOSED | BEKLENIYOR
let canliSonOlay = 0;
let sonTamSenkron = 0;
const TAM_SENKRON_ARALIK = 5 * 60 * 1000;
const bekKalem = new Set(), bekIstem = new Set(), bekYeni = new Set(), bekSilKalem = new Set(), bekSilIstem = new Set();
let bekTam = false;                // değişeni bilinmeyen olay → tam senkron
let gizliyken = false;             // sekme gizliyken değişiklik geldi → görünür olunca tam senkron
let canliZaman = null;
let islemKimlikleri = null;        // kendi işlemlerimizin etkilediği kalem / istem
const detayOnbellek = new Map();   // kalem_id -> { notlar, kalite_notu, cihaz_adi } (detay paneli)
let aramaSonucQ = "";              // arama kutusu: sunucuda (tüm tarihlerde) aranan son metin
let aramaZaman = null;
let queueSeq = 0;             // üst üste binen yüklemelerde yalnız en sonuncusu yazsın
// Yeni istem bildirimi: şimdiye kadar görülen kalem id'leri (null = ilk
// yükleme henüz olmadı) ve henüz bakılmamış yeni kalemler ("Yeni" etiketi).
let bilinenKalemler = null;
let yeniKalemler = new Set();

// ---------------- Yetkiler (arayüz) ----------------
// Asıl uygulama RLS'te (yetki_sema.sql) — buradakiler sadece kullanıcının
// yapamayacağı şeyleri ona hiç göstermemek için. Admin teknisyen
// kısıtlarından muaftır (RLS'teki is_teknisyen() ile aynı kural).
const isAdmin = () => Boolean(session && session.is_admin);
const isTeknisyen = () => Boolean(session && session.rol === "teknisyen" && !session.is_admin);
// Yetkiler (yetki_katalog_sema.sql): yetkilerim() oturumda bir kez okunur,
// matris / kişi istisnası değişince yayın kanalından tazelenir. YETKI null
// ise (SQL henüz çalışmadı) eski rol kuralları geçerlidir. Yönetici her
// zaman tam yetkilidir.
let YETKI = null;        // Set<kod> | null
let ANA_GRUPLAR = null;  // "Ekibim" görünümündeki gruplar (ekip_gruplari) | null
let YETKI_PROFIL = null;
function yetki(kod) {
  if (!session) return false;
  if (isAdmin()) return true;
  if (YETKI) return YETKI.has(kod);
  const tek = session.rol === "teknisyen";
  switch (kod) {
    case "s_arsiv": return session.ekip === "arsiv";
    case "s_katalog": case "s_istatistik": case "katalog_duzenle": return false;
    case "istem_ver": case "uzman_adina": case "teslim_al": return !tek;
    case "durum_degistir": case "duyuru_yonet": return tek;
    default: return true;
  }
}
// Formdan kataloğa test ekleme: yetki sistemi kuruluysa katalog_duzenle;
// değilse bugünkü kural (istem girebilen herkes).
const canKatalogEkle = () => (YETKI ? yetki("katalog_duzenle") : isAdmin() || !isTeknisyen());
function yetkileriUygula(v) {
  const eski = YETKI ? [...YETKI].sort().join() + "|" + (ANA_GRUPLAR || []).join() : null;
  if (v && Array.isArray(v.yetkiler)) {
    YETKI = new Set(v.yetkiler);
    ANA_GRUPLAR = Array.isArray(v.ana_gruplar) ? v.ana_gruplar : null;
    YETKI_PROFIL = v.profil || null;
  } else { YETKI = null; ANA_GRUPLAR = null; YETKI_PROFIL = null; }
  const yeni = YETKI ? [...YETKI].sort().join() + "|" + (ANA_GRUPLAR || []).join() : null;
  return eski !== yeni;
}
// Yetki değişti (yayın kanalı) → yeniden oku; fark varsa menü + ekran yenilenir.
let yetkiZaman = null;
function yetkiCanli() {
  clearTimeout(yetkiZaman);
  yetkiZaman = setTimeout(async () => {
    if (!session || typeof Api.yetkilerim !== "function") return;
    let v;
    try { v = await Api.yetkilerim(); } catch (e) { return; }
    const degisti = yetkileriUygula(v);
    if (currentPage === "yetkiler") { yetkiSayfasiTazele(); }
    if (!degisti) return;
    applyRoleUI();
    if (!pageAllowed(currentPage)) { navigate(ilkSayfa()); return; }
    if (currentPage === "kuyruk") { renderKapsamlar(); renderTable(); }
    else if (currentPage === "test-katalogu") renderTestKatalogPage();
    else if (currentPage === "duyurular") renderDuyurularPage();
  }, 600);
}
// Teknisyen sıfırdan istem giremez — tek yolu detay panelindeki "Tekrar İste".
const canCreateIstem = () => yetki("istem_ver");
// Durum değiştirme (İşleme Al / Tamamla / Geri Al): YALNIZ yönetici ve
// teknisyen — uzman/asistan (admin değilse) hiç görmez; kendi Bekleyen
// kalemini "İptal Et" (silme kuralı) ile geri çeker. RLS: ekip_sema.sql
// (istem_kalemleri_geri_alma_kontrol).
const canAdvance = () => yetki("durum_degistir");
// Teslim alınmış kalemin durumu geri alınamaz — önce teslim geri alınır
// (teslim_sema.sql tetikleyicisi de reddeder).
const canRevert = (r) => canAdvance() && !(r && r.teslim_at);
// Kesildi işaretleme: yönetici + teknisyen (her ekip) — blok_kesildi().
const canKesildi = () => canAdvance();
// Admin her kalemi (Tamamlandı dahil); diğerleri kendi istemindeki,
// Tamamlandı olmayan kalemleri.
const canDeleteKalem = (r) => isAdmin() || (yetki("sil") && r.istem_yapan_id === session.id && r.durum !== "tamamlandi");
// Teslim al (teslim_sema.sql — RLS/tetikleyici aynı kural): Tamamlandı,
// takip başlangıcından sonra tamamlanmış, henüz alınmamış kalem; yönetici
// ya da (teknisyen değilse) istemi giren / adına istenen uzman. Geri alma:
// işaretleyen kişi ya da yönetici.
const canTeslimAl = (r) => Boolean(session && r && r.durum === "tamamlandi" && r.teslim_takipte && !r.teslim_at
  && (isAdmin() || (yetki("teslim_al") && (r.istem_yapan_id === session.id || r.uzman_id === session.id))));
const canTeslimGeriAl = (r) => Boolean(session && r && r.teslim_at && (isAdmin() || r.teslim_alan_id === session.id));
// İstek Setleri: teknisyen dışında herkes ekler/düzenler/siler (RLS de öyle).
const canManageSets = () => !isTeknisyen();
const canEditSablon = (s) => isAdmin() || (!isTeknisyen() && s.sahip_id === session.id);
// Yönetim sayfaları yalnız yöneticide (matriste kilitli); diğerleri yetkiye göre.
const ADMIN_PAGES = new Set(["kullanicilar", "test-gruplari", "yedekler", "sistem", "yetkiler"]);
function pageAllowed(page) {
  if (ADMIN_PAGES.has(page)) return isAdmin();
  if (page === "kuyruk") return yetki("s_kuyruk");
  if (page === "hizmetler") return yetki("s_hizmetler");
  if (page === "test-katalogu") return yetki("s_katalog");
  if (page === "istatistikler") return yetki("s_istatistik");
  if (page === "stok") return STOK !== null; // stok_takip_sema.sql yoksa gizli
  if (page === "sablonlar") return !isTeknisyen();
  if (page === "duyurular") return duyuruVar && yetki("s_duyurular"); // duyuru_sema.sql çalıştıysa
  return true;
}
const ilkSayfa = () => ["kuyruk", "hizmetler", "test-katalogu", "setler"].find(pageAllowed) || "setler";
// Nav/sidebar görünürlüğü — her girişte (initApp) yeniden uygulanır.
function applyRoleUI() {
  $("#newBtn").classList.toggle("hidden", !canCreateIstem());
  $$("#nav [data-admin]").forEach((el) => el.classList.toggle("hidden", !isAdmin()));
  document.body.classList.toggle("yzd-yok", !yetki("yazdir"));
  document.body.classList.toggle("dyy-yok", !yetki("duyuru_yayinla"));
  $$("#nav a[data-page]").forEach((a) => {
    if (!a.hasAttribute("data-admin")) a.classList.toggle("hidden", !pageAllowed(a.dataset.page));
  });
}

// "Teslim bekleyen" sekmesi yalnız Benim İsteklerim'de (vaka görünümü dışında):
// durum filtresi Tamamlandı + teslim_bekliyor. Kapsam değişince Tamamlandı'ya döner.
const teslimSekmesiVar = () => kapsam === "benim" && caseView === null && teslimAktif();
const teslimSekmesiAcik = () => teslimSekmesi && teslimSekmesiVar();
function isTabActive(f) {
  if (teslimSekmesiAcik()) return f === "teslim";
  if (f === "teslim") return false;
  return f === "all" ? colFilters.durum.size === 0 : colFilters.durum.size === 1 && colFilters.durum.has(f);
}
function setDurumTab(f) {
  teslimSekmesi = f === "teslim";
  colFilters.durum = f === "all" ? new Set() : new Set([teslimSekmesi ? "tamamlandi" : f]);
}
// Durum sekmeleri artık gezinme (filtre çipi değil) — tek durum seçimi
// "aktif filtre" sayılmaz; başlıktan birden fazla durum işaretlenirse sayılır.
function hasActiveFilters() {
  return aktifFiltreler().length > 0;
}
function clearAllFilters() {
  const durum = colFilters.durum;
  colFilters = freshColFilters();
  colFilters.durum = durum.size > 1 ? new Set() : durum;
  searchQ = ""; aramaTam = false;
  const qs = $("#qSearch"); if (qs) qs.value = "";
  $$("#tabs button").forEach((x) => x.classList.toggle("on", isTabActive(x.dataset.f)));
  clearBulkSelection();
  renderTable();
}

// Çoklu seçim, sekme/filtre değişince ya da bir toplu aksiyon bitince
// temizlenir — sıralama değişikliğinde ve realtime yeniden yüklemede KORUNUR.
function clearBulkSelection() {
  bulkSelected = new Set();
  bulkAnchor = null;
  syncBulkUI();
}

// Düz tık ve Ctrl/Cmd+tık (ve checkbox'a doğrudan tık) buradan geçer —
// anchor'ı bu satıra taşır ki bir sonraki Shift+tık buradan başlasın.
function toggleBulkSelect(kalemId) {
  if (bulkSelected.has(kalemId)) bulkSelected.delete(kalemId);
  else bulkSelected.add(kalemId);
  bulkAnchor = kalemId;
  syncBulkUI();
}

// Shift+tık — anchor'dan hedefe, GÖRÜNEN sıraya göre aralık seçer. Anchor
// kasıtlı olarak DEĞİŞMEZ: ardışık Shift+tık'larla aynı temelden aralık
// büyütülüp küçültülebilsin (Windows Gezgini deseni).
function selectRange(fromId, toId) {
  const ids = secilebilirSatirlar().map((r) => r.kalem_id);
  const i1 = ids.indexOf(fromId), i2 = ids.indexOf(toId);
  if (i1 === -1 || i2 === -1) { toggleBulkSelect(toId); return; }
  const [lo, hi] = i1 < i2 ? [i1, i2] : [i2, i1];
  bulkSelected = new Set(ids.slice(lo, hi + 1));
  syncBulkUI();
}

// Başlıktaki "tümünü seç/kaldır" — GÖRÜNEN (filtre/arama/vaka görünümü
// uygulanmış) satırların hepsi zaten seçiliyse seçimlerini kaldırır, aksi
// halde hepsini seçime ekler. Görünmeyen ama seçili satırlara dokunmaz.
function toggleAllVisibleSelection() {
  const ids = secilebilirSatirlar().map((r) => r.kalem_id);
  const allOn = ids.length > 0 && ids.every((id) => bulkSelected.has(id));
  ids.forEach((id) => (allOn ? bulkSelected.delete(id) : bulkSelected.add(id)));
  syncBulkUI();
}

// Vaka grubunun başındaki kısayol — o patoloji no'nun GÖRÜNEN tüm
// satırları (tablo içinde dağınık olsalar bile) aynı mantıkla seçilir/kaldırılır.
function toggleCaseSelection(patNo) {
  const ids = secilebilirSatirlar().filter((r) => patNorm(r.patoloji_no) === patNorm(patNo)).map((r) => r.kalem_id);
  const allOn = ids.length > 0 && ids.every((id) => bulkSelected.has(id));
  ids.forEach((id) => (allOn ? bulkSelected.delete(id) : bulkSelected.add(id)));
  syncBulkUI();
}

// Tam yeniden çizimden sonra (renderTable) ya da tek başına bir seçim
// değişikliğinden sonra çağrılır — satırları/checkbox'ları TEK TEK güncelleyip
// tüm tabloyu yeniden kurmadan akıcı kalır. Artık rows'ta olmayan (silinmiş/
// realtime'da kaybolmuş) kalem_id'ler burada sessizce düşürülür.
function syncBulkUI() {
  const liveIds = new Set(rows.map((r) => r.kalem_id));
  bulkSelected = new Set([...bulkSelected].filter((id) => liveIds.has(id)));
  $$("#rows tr[data-kalem]").forEach((tr) => {
    const on = bulkSelected.has(tr.dataset.kalem);
    tr.classList.toggle("bulk-checked", on);
    const cb = tr.querySelector("[data-bulk-check]");
    if (cb) cb.checked = on;
  });

  const visible = $("#rows") ? secilebilirSatirlar() : [];
  const all = $("[data-bulk-all]");
  if (all) {
    const n = visible.filter((r) => bulkSelected.has(r.kalem_id)).length;
    all.checked = visible.length > 0 && n === visible.length;
    all.indeterminate = n > 0 && n < visible.length;
  }
  if (kesitEkraniMi() || arsivEkraniMi()) {
    const bloklar = new Map(gorunenBloklar().map((b) => [b.key, b]));
    $$("#rows tr[data-blok]").forEach((tr) => {
      const b = bloklar.get(tr.dataset.blok); if (!b) return;
      const ids = blokKalemleri(b).map((r) => r.kalem_id);
      const on = ids.length > 0 && ids.every((id) => bulkSelected.has(id));
      tr.classList.toggle("bulk-checked", on);
      const cb = tr.querySelector("[data-blok-check]");
      if (cb) { cb.checked = on; cb.indeterminate = !on && ids.some((id) => bulkSelected.has(id)); }
    });
  }
  const eh = $("#rows [data-eski-hepsi]");
  if (eh) {
    const ids = tabloSatirlari().eski.map((r) => r.kalem_id);
    const n = ids.filter((id) => bulkSelected.has(id)).length;
    eh.checked = ids.length > 0 && n === ids.length;
    eh.indeterminate = n > 0 && n < ids.length;
  }
  $$("#rows [data-case-sel]").forEach((btn) => {
    const ids = visible.filter((r) => patNorm(r.patoloji_no) === patNorm(btn.dataset.caseSel));
    btn.classList.toggle("on", ids.length > 0 && ids.every((r) => bulkSelected.has(r.kalem_id)));
  });
  renderBulkBar();
}

const SORT_RANK = {
  oncelik: { rutin: 0, acil: 1, stat: 2 },
  durum: { bekleyen: 0, cihazda: 1, tamamlandi: 2 },
};
const SORT_FIELD = { blok: "blok_no", pat: "patoloji_no", test: "test_adi", tip: "grup", isteyen: "isteyen_adi", uzman: "uzman_adi", oncelik: "oncelik", durum: "durum", tarih: "created_at" };
// İsteyen / Uzman: ekranda görünen değere (kısaltma, yoksa ad) göre.
const SORT_VAL = { isteyen: (r) => r.isteyen_kisaltma || r.isteyen_adi, uzman: (r) => r.uzman_kisaltma || r.uzman_adi };
function compareForSort(a, b, col) {
  if (col === "oncelik" || col === "durum") {
    const rank = SORT_RANK[col];
    return (rank[a[col]] ?? 99) - (rank[b[col]] ?? 99);
  }
  const get = SORT_VAL[col] || ((r) => r[SORT_FIELD[col]]);
  return String(get(a) ?? "").localeCompare(String(get(b) ?? ""), "tr", { numeric: true });
}

// ---------------- Auth ----------------
// Giriş formunu gösterir — boot() (doğrulanmış oturum yoksa) ve
// handleLogout() tarafından çağrılır. #bootLoadCard'ı (varsayılan "Yükleniyor…"
// durumu) gizleyip gerçek formu açar, sonra kullanıcı listesini doldurur.
async function showAuth() {
  $("#appRoot").classList.add("hidden");
  $("#authOverlay").classList.remove("hidden");
  $("#bootLoadCard").classList.add("hidden");
  $("#authCard").classList.remove("hidden");
  $("#authErr").textContent = "";
  $("#authPin").value = "";
  const sel = $("#authUser");
  sel.innerHTML = "<option>Yükleniyor…</option>";
  try {
    const users = await Api.listActiveUsers();
    sel.innerHTML = users.map((u) => `<option value="${u.id}">${esc(u.ad_soyad)}</option>`).join("");
  } catch (e) {
    sel.innerHTML = '<option value="">(kullanıcı listesi yüklenemedi)</option>';
  }
}

async function handleAuthSubmit() {
  const id = $("#authUser").value;
  const pin = $("#authPin").value;
  if (!id) { $("#authErr").textContent = "Kullanıcı seçin"; return; }
  $("#authSubmit").disabled = true;
  try {
    const user = await Api.login(id, pin);
    if (!user) { $("#authErr").textContent = "PIN hatalı"; return; }
    $("#authOverlay").classList.add("hidden");
    await initApp(user);
  } catch (e) {
    $("#authErr").textContent = "Giriş yapılamadı (bağlantı sorunu olabilir)";
  } finally {
    $("#authSubmit").disabled = false;
  }
}

async function handleLogout() {
  const sepetN = sepetOku().length;
  if (sepetN && !(await onayPenceresi({
    baslik: `Sepette gönderilmemiş ${sepetN} vaka var`,
    aciklama: "Yine de çıkış yapılsın mı? Sepet bu tarayıcıda saklı kalır; aynı kullanıcıyla tekrar girince yerinde olur.",
    liste: sepetOku().map((v) => v.patoloji_no),
    onayMetni: "Çıkış yap",
  }))) return;
  togglePrefs(false);
  if (window.Tema) Tema.cikis();
  // Ortak bilgisayarda sonraki kişiye öncekinin bildirimleri gelmesin — bu
  // cihazın push aboneliği silinir (en fazla 3 sn beklenir, çıkışı engellemez).
  await Promise.race([bildirimleriKapat({ sessiz: true }).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  pushDurum = { yuklendi: false, abone: false, tercihler: new Set(), mesgul: false };
  yaziyorKapat();
  duyuruKapat();
  await Api.signOut();
  canliKapat();
  if (pageUnsub) { pageUnsub(); pageUnsub = null; }
  rows = []; selId = null; searchQ = ""; aramaTam = false; aramaSonucQ = "";
  sonTamSenkron = 0; islemKimlikleri = null; detayOnbellek.clear(); bekTam = false; gizliyken = false;
  [bekKalem, bekIstem, bekYeni, bekSilKalem, bekSilIstem].forEach((x) => x.clear());
  colFilters = freshColFilters();
  kapsam = "tumu"; kesitSekme = "kesilecek"; arsivSekme = "hepsi"; secimModu = false;
  sortCol = null; sortDir = "asc"; caseView = null;
  kaliteDrafts = new Map(); notDrafts = new Map(); detailStale = false;
  tamamlananLimit = TAMAMLANAN_LIMIT; dahaEskiVar = false; gizliEskiSayisi = 0; eskiSeritAcik = false;
  bilinenKalemler = null; yeniKalemler = new Set(); renderYeniBildirim();
  currentPage = "kuyruk";
  $("#appRoot").classList.add("hidden");
  showAuth();
}

// ---------------- App init ----------------
async function initApp(user) {
  session = user;
  YETKI = null; ANA_GRUPLAR = null; YETKI_PROFIL = null;
  tamamlananGun = tamamlananGunOku();
  profilSonOkuma = Date.now();
  yaziyorBaslat();
  if (window.Tema) Tema.kullaniciYukle(user.id); // kişisel tema/mod/yoğunluk
  $("#authOverlay").classList.add("hidden");
  $("#appRoot").classList.remove("hidden");
  renderMe();
  $("#meName").textContent = user.ad_soyad;
  $("#meRole").textContent = (ROL_LABEL[user.rol] || user.rol) + (user.is_admin ? " · Yönetici" : "");
  applyRoleUI();
  sepetDuzenlenen = null; sepetAcik = false;
  renderSepet(); // "Yeni İstek" rozeti (sepet bu tarayıcıda, kullanıcı başına)
  if (sepetOku().length) yaziyorYayinla(true); // "FD · 4 vaka hazırlıyor…"

  // allSettled: setler_sema.sql henüz çalıştırılmadıysa (istek_setleri/cihazlar
  // tabloları yoksa) o sorgular başarısız olur ama temel katalog/uzman listesi
  // yine de yüklenir — tek bir eksik tablo tüm girişi kilitlemesin.
  const avatarP = refreshAvatarlar(); // paralel — gelince sol alttaki baş harf fotoğrafa döner
  const results = await Promise.allSettled([
    katalogYukle(), Api.getIstekSetleri(), Api.getSablonlar(user.id), Api.getUzmanlar(), Api.getCihazlar(), Api.getAllTestGruplari(),
    Api.getSonKullanilanTestler(user.id), Api.getSonKullanilanSetler(user.id), Api.getAyarlar(),
    Api.konsYokla(),
    typeof Api.yetkilerim === "function" ? Api.yetkilerim() : null,
    typeof Api.katalogV3 === "function" ? Api.katalogV3() : false,
  ]);
  const [catR, setlerR, sablonR, uzmanlarR, cihazlarR, gruplarR, sonTestR, sonSetR, ayarR, , yetkiR, kv3R] = results;
  KV3 = kv3R.status === "fulfilled" && kv3R.value === true;
  TALEPLER = []; talepIlk = true;
  if (KV3) talepSayisiTazele();
  if (isAdmin()) setTimeout(() => yedekKayitYukle(), 1500); // yedek_kayit_sema.sql: başarısız yedek şeridi
  yetkileriUygula(yetkiR.status === "fulfilled" ? yetkiR.value : null);
  applyRoleUI();
  AYARLAR = ayarR.status === "fulfilled" ? ayarR.value : {};
  if (catR.status !== "fulfilled") toast("Test kataloğu yüklenemedi", true);
  if (setlerR.status === "fulfilled") { ISTEK_SETLERI = setlerR.value; SETS_INST = activeSetsInst(ISTEK_SETLERI); }
  else toast("İstek Setleri yüklenemedi — setler_sema.sql çalıştırıldı mı?", true);
  if (sablonR.status === "fulfilled") { SABLONLAR = sablonR.value; SETS_SABLON = groupByGrup(SABLONLAR); }
  if (uzmanlarR.status === "fulfilled") UZMANLAR = uzmanlarR.value;
  if (cihazlarR.status === "fulfilled") CIHAZLAR = cihazlarR.value;
  if (gruplarR.status === "fulfilled" && gruplarR.value.length) {
    gruplariUygula(gruplarR.value);
  } else if (gruplarR.status === "rejected") {
    toast("Test grupları yüklenemedi — yonetim_sema.sql çalıştırıldı mı? (varsayılan gruplar kullanılıyor)", true);
  }
  // son_kullanilanlar_sema.sql henüz çalıştırılmadıysa bu iki view/tablo yok
  // olur — sessizce eski (tam liste) davranışa düşülür, hata gösterilmez.
  if (sonTestR.status === "fulfilled") RECENT_TESTS = buildRecentTests(sonTestR.value);
  if (sonSetR.status === "fulfilled") RECENT_SETLER = buildRecentSetlerMap(sonSetR.value);
  await avatarP;
  renderMe();
  if (!avatarTimer) avatarTimer = setInterval(async () => { await refreshAvatarlar(); renderMe(); }, 6 * 3600 * 1000);

  wireStaticUI();
  islemKaydiKur();
  canliBaslat(); // TEK canlı kanal: kuyruk, Hizmetler, duyurular, setler, cihazlar, ayarlar, kullanıcılar
  duyuruArayuzuBagla();
  duyuruBaslat(); // şerit, Duyurular menüsü, bağlamsal işaretler (tablo yoksa hiçbiri)
  const ptEski = $("#pushTesvik"); if (ptEski) ptEski.remove();
  setTimeout(pushTesvikKontrol, 1500); // aboneliği yoksa günde bir kez "Bildirimleri açın" şeridi
  setTimeout(pushKapandiKontrol, 2500); // bildirim_kayit_sema.sql: süresi dolan abonelik
  $("#stokSerit")?.remove(); STOK = undefined; STOK_DURUM = new Map(); stokAboneSayisi = null;
  stokYukle(); // stok_takip_sema.sql: durum noktaları + immün ekibi şeridi

  // Varsayılan kapsam rol/ekibe göre (bkz. varsayilanKapsam); sekreter
  // girişte Hizmetler'de açılır.
  kapsam = varsayilanKapsam();
  kesitSekme = "kesilecek";
  navigate(session.ekip === "sekreter" ? "hizmetler" : "kuyruk");
}

// Katalog: oturumda bir kez (tamamı — pasif ve birleştirilmişler dahil),
// değişince yayın kanalından. CAT = seçicilerdeki aktif testler (gruba göre).
let KATALOG = [];
let KATALOG_YENI = false; // açıklama / eş ad / birleştirme sütunları var mı
// katalog_stok_kromojen_sema.sql kurulu mu (katalog_talepleri tablosu var mı):
// evet → serbest metin yok, "Kataloğa eklenmesini iste", kırmızı kromojen, stok.
let KV3 = false;
let TALEP_SAYI = 0; // bekleyen ekleme talebi (yalnız katalog düzenleyenler)
async function katalogYukle() {
  let liste = null;
  try { if (typeof Api.getKatalog === "function") liste = await Api.getKatalog(); } catch (e) { liste = null; }
  if (Array.isArray(liste) && liste.length) {
    KATALOG = liste;
    KATALOG_YENI = liste.yeniAlanlar !== false;
    const out = {};
    liste.forEach((t) => { if (t.aktif !== false && !t.birlesti_id) (out[t.grup] ??= []).push(t); });
    CAT = out;
    STOK_YOK = new Map(liste.filter((t) => t.stok === "yok").map((t) => [t.id, t]));
  } else {
    CAT = await Api.getTestKatalog();
    KATALOG = Object.values(CAT).flat().map((t) => ({ kontrol: "", aciklama: "", es_adlar: [], aktif: true, birlesti_id: null, ...t }));
    KATALOG_YENI = false;
  }
  return CAT;
}
let katalogZaman = null;
function katalogCanli() {
  clearTimeout(katalogZaman);
  katalogZaman = setTimeout(async () => {
    if (!session) return;
    const oncekiStok = [...STOK_YOK.keys()].sort().join();
    try { await katalogYukle(); } catch (e) { return; }
    await stokYukle();
    if (currentPage === "stok") stokListeCiz();
    if (currentPage === "test-katalogu") katalogListeCiz();
    // Stok değiştiyse kuyruktaki "Stokta yok" uyarıları ve açık formun çipleri yenilensin.
    if ([...STOK_YOK.keys()].sort().join() !== oncekiStok) {
      if (currentPage === "kuyruk" && typeof renderTable === "function") renderTable();
      if ($("#antis")) renderAntis($("#antiSearch")?.value || "");
    }
  }, 1200);
}

// Kataloğa ekleme talepleri: yetkiliye menü rozeti (bekleyen sayısı); talep
// edene sonuçlandığında ekranda bildirim (push ayrıca gider).
let TALEPLER = [];
let talepZaman = null, talepIlk = true;
function talepSayisiTazele() {
  clearTimeout(talepZaman);
  talepZaman = setTimeout(async () => {
    if (!session || !KV3) return;
    let l;
    try { l = await Api.katalogTalepleri(); } catch (e) { return; }
    const eski = new Map(TALEPLER.map((t) => [t.id, t.durum]));
    if (!talepIlk) {
      l.filter((t) => t.talep_eden_id === session.id && t.durum !== "bekliyor" && eski.get(t.id) === "bekliyor")
        .forEach((t) => toast(t.durum === "eklendi" ? `Talebiniz: “${t.ad}” kataloğa eklendi`
          : t.durum === "var" ? `Talebiniz: “${t.ad}” katalogda var${t.cevap ? ` — ${t.cevap}` : ""}`
          : `Talebiniz: “${t.ad}” kabul edilmedi${t.cevap ? ` — ${t.cevap}` : ""}`));
    }
    talepIlk = false;
    TALEPLER = l;
    TALEP_SAYI = yetki("katalog_duzenle") ? l.filter((t) => t.durum === "bekliyor").length : 0;
    const rozet = $("#ktNavSay");
    if (rozet) {
      rozet.hidden = !TALEP_SAYI;
      rozet.textContent = TALEP_SAYI > 99 ? "99+" : String(TALEP_SAYI);
      rozet.title = TALEP_SAYI ? `${TALEP_SAYI} kataloğa ekleme talebi bekliyor` : "";
    }
    if (currentPage === "test-katalogu" && typeof katalogTalepRozeti === "function") katalogTalepRozeti();
  }, 400);
}

// Gruplar: GROUPS (seçiciler, kapsam çipleri) yalnız AKTİF; TIP ve
// GRUP_BILGI hepsi (pasif gruptaki eski kalemlerin adı/ekibi de çözülsün).
function gruplariUygula(list) {
  const aktif = list.filter((g) => g.aktif !== false);
  if (aktif.length) GROUPS = aktif.map((g) => [g.kod, g.ad]);
  TIP = Object.fromEntries(list.map((g) => [g.kod, g.ad]));
  GRUP_BILGI = Object.fromEntries(list.map((g) => [g.kod, g]));
}

// ---------------- Profil tazeleme ----------------
// Profil her SAYFA YÜKLEMESİNDE zaten veritabanından okunur (boot →
// getCurrentAuthSession). Uygulama günlerce açık kalırsa diye ayrıca: uygulama
// içinde sayfa değiştirirken ve uygulamaya geri dönülünce (en sık dakikada bir).
// Ekip, rol, yönetici yetkisi ya da kısaltma değiştiyse menü, çipler ve
// varsayılan kapsam hemen yenilenir.
let profilSonOkuma = 0;
async function profilTazele() {
  // Değişiklikler canlı kanalla gelir (kullanicilar / sistem_ayarlari);
  // bu yalnız yedek: en sık 10 dakikada bir.
  if (!session || Date.now() - profilSonOkuma < 600000) return;
  profilSonOkuma = Date.now();
  ayarlariTazele(); // yönetici teslim eşiğini değiştirdiyse
  let yeni;
  try { yeni = await Api.getCurrentAuthSession(); } catch (e) { return; }
  if (!yeni || !session || yeni.id !== session.id) return;
  const degisen = ["ad_soyad", "kisaltma", "ekip", "rol", "is_admin", "avatar_url"].filter((k) => (yeni[k] ?? null) !== (session[k] ?? null));
  if (!degisen.length) return;
  const yetkiDegisti = degisen.some((k) => k === "ekip" || k === "rol" || k === "is_admin");
  Object.assign(session, yeni);
  renderMe();
  $("#meName").textContent = session.ad_soyad;
  $("#meRole").textContent = (ROL_LABEL[session.rol] || session.rol) + (session.is_admin ? " · Yönetici" : "");
  if (yetkiDegisti && typeof Api.yetkilerim === "function") {
    try { yetkileriUygula(await Api.yetkilerim()); } catch (e) { /* eski yetkilerle sürer */ }
  }
  applyRoleUI();
  if (!pageAllowed(currentPage)) { navigate(ilkSayfa()); return; }
  if (yetkiDegisti) kapsam = varsayilanKapsam();
  if (currentPage === "kuyruk") renderTable();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") profilTazele(); });

// Sistem ayarları (teslim gecikme eşiği / takip başlangıcı) — değiştiyse tablo yeniden çizilir.
async function ayarlariTazele() {
  const yeni = await Api.getAyarlar();
  if (!session || JSON.stringify(yeni) === JSON.stringify(AYARLAR)) return;
  AYARLAR = yeni;
  if (currentPage === "kuyruk") renderTable();
}
// Gecikme zamanla oluşur (veri değişmeden): dakikada bir, gecikmiş kümesi
// değiştiyse tablo yeniden çizilir ("24+ sa" rozeti ve sayaç).
let gecImza = "";
const gecikmisImzasi = () => rows.filter(teslimGecikti).map((r) => r.kalem_id).join(",");
setInterval(() => {
  if (!session || currentPage !== "kuyruk" || gecikmisImzasi() === gecImza) return;
  renderTable();
}, 60000);


async function refreshSablonlar() {
  SABLONLAR = await Api.getSablonlar(session.id);
  SETS_SABLON = groupByGrup(SABLONLAR);
}

async function refreshGruplar() {
  const list = await Api.getAllTestGruplari();
  if (list.length) gruplariUygula(list);
}

// ---------------- Router ----------------
function navigate(page) {
  profilTazele(); // arka planda — ekip/rol değiştiyse çıkış-giriş gerekmesin
  if (!pageAllowed(page)) page = ilkSayfa();
  currentPage = page;
  $$("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.page === page));
  if (pageUnsub) { pageUnsub(); pageUnsub = null; }
  showEmpty();

  if (page === "kuyruk") {
    renderQueuePage();
  } else if (page === "setler") {
    renderSetlerPage(); // canlı değişiklik: setlerCanli
  } else if (page === "sablonlar") {
    renderSablonlarPage();
  } else if (page === "cihazlar") {
    renderCihazlarPage(); // canlı değişiklik: cihazlarCanli
  } else if (page === "hizmetler") {
    renderHizmetlerPage(); // canlı değişiklik: hizmetlerDegisti
  } else if (page === "kullanicilar") {
    renderKullanicilarPage();
  } else if (page === "test-gruplari") {
    renderTestGruplariPage();
  } else if (page === "test-katalogu") {
    renderTestKatalogPage();
  } else if (page === "stok") {
    renderStokPage();
  } else if (page === "yedekler") {
    renderYedeklerPage();
  } else if (page === "istatistikler") {
    renderIstatistiklerPage();
  } else if (page === "duyurular") {
    renderDuyurularPage();
  } else if (page === "sistem") {
    renderSistemPage();
  } else if (page === "yetkiler") {
    renderYetkilerPage();
  }
}

// ================================================================
// YÖNETİM > SİSTEM — canlı güncelleme kipi ve senkron durumu
// ================================================================
function canliEtiket() {
  if (canliDurum === "SUBSCRIBED" && canliMod === "yayin") return ["Yayın kanalı", "iyi"];
  if (canliDurum === "SUBSCRIBED" && canliMod === "tablo") return ["Tablo dinleme (yedek)", "uyari"];
  return ["Bağlantı yok", "kotu"];
}
function canliNotu() {
  if (canliDurum !== "SUBSCRIBED") return "Kanal bağlanıyor ya da bağlantı koptu; yeniden bağlanınca liste kendiliğinden senkronlanır.";
  // realtime_yayin_kaldir_sema.sql sonrası tablolar yayında değil: yedek kipte
  // tablo olayı gelmez; liste periyodik tam senkronla tazelenir.
  return canliMod === "tablo" ? `Yayın kanalı kurulamadı ya da 10 sn içinde bağlanamadı; tablolar dinleniyor. Tablolar artık realtime yayınında olmadığından bu kipte anlık olay GELMEZ — İş Kuyruğu görünürken ${TAM_SENKRON_ARALIK / 60000} dakikada bir ve sekmeye dönünce kendiliğinden tam senkronlanır (diğer sayfalar açılınca yüklenir). Kalıcıysa performans_sema.sql / ağ bağlantısını kontrol edin.`
    : "Değişiklikler tek özel kanaldan (istem-canli) geliyor.";
}
const zamanMetni = (ms) => (ms ? new Date(ms).toLocaleTimeString("tr-TR") : "—");
function renderSistemPage() {
  const [etiket, tur] = canliEtiket();
  $("#mainView").innerHTML = `
    <div class="page-head"><h1>Sistem</h1><div class="sub">Canlı güncelleme ve senkron durumu</div><div class="spacer"></div></div>
    <div class="sistem-kart">
      <div class="sistem-satir"><span class="ss-ad">Canlı güncelleme:</span><b class="ss-deger ss-${tur}" id="sisCanli">${esc(etiket)}</b></div>
      <div class="sistem-not" id="sisCanliNot">${esc(canliNotu())}</div>
      <div class="sistem-satir"><span class="ss-ad">Kanal durumu:</span><span id="sisDurum">${esc(canliDurum)}</span></div>
      <div class="sistem-satir"><span class="ss-ad">Son canlı olay:</span><span id="sisOlay">${zamanMetni(canliSonOlay)}</span></div>
      <div class="sistem-satir"><span class="ss-ad">Son tam senkron:</span><span id="sisSenkron">${zamanMetni(sonTamSenkron)}</span></div>
      <div class="sistem-satir"><span class="ss-ad">Veritabanı:</span><span id="sisOzellik">…</span></div>
      <div class="btnrow"><button type="button" class="btn-ghost btn-sm" id="sisSenkronBtn">↻ Şimdi senkronla</button></div>
    </div>`;
  $("#sisSenkronBtn").onclick = async () => { await tamSenkron(); renderSistemPage(); };
  if (typeof Api.performansOzellikleri === "function") {
    Promise.resolve(Api.performansOzellikleri()).then((o) => {
      const el = $("#sisOzellik");
      if (!el || !o || Array.isArray(o)) return;
      el.textContent = o.getir ? `performans_sema.sql kurulu (sürüm ${o.surum || 1}) · yayın tetikleyicileri ${o.canli_yayin ? "var" : "yok"}` : "performans_sema.sql kurulu değil — eski sorgular kullanılıyor";
    }).catch(() => {});
  }
}
function sistemSayfasiTazele() {
  if (currentPage !== "sistem" || !$("#sisCanli")) return;
  const [etiket, tur] = canliEtiket();
  const el = $("#sisCanli");
  el.textContent = etiket;
  el.className = "ss-deger ss-" + tur;
  $("#sisCanliNot").textContent = canliNotu();
  $("#sisDurum").textContent = canliDurum;
  $("#sisOlay").textContent = zamanMetni(canliSonOlay);
  $("#sisSenkron").textContent = zamanMetni(sonTamSenkron);
}

// ================================================================
// İŞ KUYRUĞU
// ================================================================
function renderQueuePage() {
  $("#mainView").innerHTML = `
    <div class="main-head mh-zil">
      <div>
        <h1>İş Kuyruğu</h1>
        <div class="sub" id="qSub"><b id="totalN">0</b> istek</div>
      </div>
      <div class="mh-aks">
        <button type="button" class="yenile-btn" id="yenileBtn" title="Yenile — listeyi sunucudan baştan yükle"><span class="ik" aria-hidden="true">↻</span><span class="yenile-y">Yenile</span></button>
        <button type="button" class="zil" id="zilBtn"></button>
      </div>
    </div>
    <div class="eski-hatirlatma hidden" id="eskiHatirlatma" role="status"></div>
    <div class="eski-hatirlatma ts-hatirlatma hidden" id="teslimHatirlatma" role="status"></div>
    <div class="ts-serit hidden" id="teslimSerit"></div>
    <div class="ekip-uyari hidden" id="ekipUyari" role="status">Ekibiniz atanmamış — yöneticiye bildirin</div>
    <div class="yaziyor-serit hidden" id="yaziyorSerit" role="status" aria-live="polite"></div>
    <div class="kapsamlar" id="kapsamlar" role="tablist" aria-label="Kapsam"></div>
    <div class="barrow" id="barrow">
      <div class="tabs" id="tabs"></div>
      <div class="tabs ts-alt-sekme hidden" id="teslimAlt" role="group" aria-label="Teslim bekleyenler"></div>
      <button type="button" class="acil-cip hidden" id="acilCip" aria-pressed="false"></button>
      <div class="tam-kutu" id="tamKutu" title="Tamamlanan işler tamamlanma zamanına göre yüklenir; Bekleyen ve İşlemde her zaman hepsi. İstatistikler, Excel'e Aktar ve yedekler her zaman tüm kayıtları kapsar.">
        <label for="tamGun">Tamamlanan:</label>
        <select id="tamGun">${TAMAMLANAN_SECENEK.map(([g, l]) => `<option value="${g}"${g === tamamlananGun ? " selected" : ""}>${l}</option>`).join("")}</select>
        <span class="eski-sayac" id="eskiSayac"></span>
      </div>
      <div class="grow"></div>
      <div id="qYazdir">${yazdirMenuHTML(true)}</div>
      <div id="qExport">${exportMenuHTML("Filtreye uyanlar (eskiler dahil)")}</div>
      <div class="zoomctl" id="zoomCtl">
        <button type="button" data-zoom="-1" aria-label="Tabloyu sıkılaştır">A−</button>
        <span class="lvl"></span>
        <button type="button" data-zoom="1" aria-label="Tabloyu genişlet">A+</button>
      </div>
      <div class="msearch tarali">
        ${SEARCH_ICON}
        <input id="qSearch" placeholder="Blok, patoloji no…" value="${esc(searchQ)}">
        <button type="button" class="ara-tara" id="qTara" title="Barkodu okut — o vakayı süz" aria-label="Barkodu okutarak ara">${TARA_IKON}</button>
      </div>
      <span class="arama-not hidden" id="aramaNot" title="Arama tarih filtresinden bağımsız, tüm kayıtlarda yapıldı">Tüm tarihlerde arandı</span>
    </div>
    <div class="filtre-cipleri hidden" id="filtreCipleri"></div>
    <div class="case-banner hidden" id="caseBanner"></div>
    <div class="bulkbar hidden" id="bulkBar">
      <span id="bulkCount"></span>
      <div class="grow"></div>
      <button class="act act-kesildi hidden" id="bulkKesildiBtn">Kesildi</button>
      <button class="act act-kesildi hidden" id="bulkCikarildiBtn">Çıkarıldı</button>
      <button class="act act-cihaza" id="bulkCihazaBtn">İşleme Al</button>
      <button class="act act-tamamla" id="bulkTamamlaBtn">Tamamla</button>
      <button class="act act-teslim hidden" id="bulkTeslimBtn" title="Seçili Tamamlandı kalemleri teslim al (uygun olmayanlar atlanır)">Teslim al</button>
      <button class="btn-ghost btn-sm" id="bulkYazdirBtn" title="Seçili kalemlerin çalışma listesini yazdır">${YAZDIR_IKON} Yazdır</button>
      <button class="btn-ghost btn-sm" id="bulkTekrarBtn">↻ Tekrar İste</button>
      <button class="btn-ghost btn-sm" id="bulkGeriBtn">↺ Geri Al</button>
      <button class="btn-ghost btn-sm" id="bulkSilBtn">Sil</button>
      <button class="ub-x" id="bulkClearBtn" title="Seçimi temizle">×</button>
    </div>
    <div class="tablewrap">
      <table>
        <thead id="qhead"></thead>
        <tbody id="rows"></tbody>
      </table>
      <div class="eski-ipucu hidden" id="eskiIpucu"></div>
      <div class="daha-eski hidden" id="dahaEski"><button type="button" class="btn-ghost btn-sm" id="dahaEskiBtn">Daha eskileri yükle</button></div>
    </div>`;

  if (caseView !== null) { $("#barrow").classList.add("dimmed"); $("#kapsamlar").classList.add("dimmed"); }

  $("#kapsamlar").addEventListener("change", (e) => {
    if (e.target.matches("[data-acil-ustte]")) {
      try { localStorage.setItem(acilUstteKey(), e.target.checked ? "1" : "0"); } catch (err) { /* hatırlanmaz */ }
    } else if (e.target.matches("[data-ilsk-toggle]")) {
      try { localStorage.setItem(ILSK_KEY, e.target.checked ? "1" : "0"); } catch (err) { /* hatırlanmaz */ }
    } else if (e.target.matches("[data-ilsk-dahil]")) {
      try { localStorage.setItem(ILSK_DAHIL_KEY, e.target.checked ? "1" : "0"); } catch (err) { /* hatırlanmaz */ }
    } else return;
    clearBulkSelection();
    renderTable();
  });
  $("#kapsamlar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-kapsam]"); if (!b) return;
    kapsam = b.dataset.kapsam;
    if (kapsam !== "benim") teslimSekmesi = false; // Tamamlandı sekmesinde kalır
    clearBulkSelection();
    renderTable();
  });
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.ks) kesitSekme = b.dataset.ks;
    else if (b.dataset.as) arsivSekme = b.dataset.as;
    else setDurumTab(b.dataset.f);
    clearBulkSelection();
    renderTable();
  });
  $("#filtreCipleri").addEventListener("click", (e) => {
    const b = e.target.closest("[data-fc]"); if (!b) return;
    filtreKaldir(b.dataset.fc);
  });
  $("#acilCip").addEventListener("click", () => {
    colFilters.oncelik = acilFiltreAcik() ? new Set() : new Set(["acil", "stat"]);
    clearBulkSelection();
    renderTable();
  });
  bindYazdirMenu("#qYazdir", yazdirSecim);
  $("#bulkCikarildiBtn").addEventListener("click", () => {
    const ids = gorunenBloklar().flatMap((b) => (b.kalemler || []).filter((r) => !r.blok_cikarildi_at).map((r) => r.kalem_id)).filter((id) => bulkSelected.has(id));
    blokCikarildiYap(ids);
  });
  $("#bulkKesildiBtn").addEventListener("click", () => {
    const ids = gorunenBloklar().flatMap((b) => b.kesilecek.map((r) => r.kalem_id)).filter((id) => bulkSelected.has(id));
    blokKesildiYap(ids);
  });
  $("#qSearch").addEventListener("input", (e) => { searchQ = e.target.value; aramaTam = false; renderTable(); sunucudaAraZamanla(); });
  // Barkod: o vaka (patoloji no TAM eşleşme) süzülür; kapsam ve sekme korunur.
  $("#qTara").addEventListener("click", () => barkodlaAra("#qSearch", (v) => {
    searchQ = v; aramaTam = true;
    clearBulkSelection();
    renderTable();
    sunucudaAraZamanla();
  }));
  $("#yenileBtn").addEventListener("click", async () => {
    const b = $("#yenileBtn");
    b.classList.add("donuyor");
    b.disabled = true;
    try { await tamSenkron(); } finally { b.classList.remove("donuyor"); b.disabled = false; }
  });
  $("#teslimSerit").addEventListener("click", (e) => { if (e.target.closest("[data-ts-ac]")) teslimPanelAc(); });
  $("#teslimHatirlatma").addEventListener("click", (e) => {
    if (e.target.closest("[data-th-goster]")) teslimPanelAc();
    if (e.target.closest("[data-th-goster], [data-th-kapat]")) $("#teslimHatirlatma").classList.add("hidden");
  });
  $("#teslimAlt").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ta]"); if (!b) return;
    teslimAlt = b.dataset.ta;
    clearBulkSelection();
    renderTable();
    if (teslimAlt === "eski" && !teslimEskiYuklu) teslimEskiYukle().then((ok) => { if (ok) renderTable(); });
  });
  $("#eskiHatirlatma").addEventListener("click", (e) => {
    if (e.target.closest("[data-eh-goster]")) {
      eskiSeritAcik = true;
      if (colFilters.durum.size === 1 && colFilters.durum.has("tamamlandi")) setDurumTab("all");
      $$("#tabs button").forEach((x) => x.classList.toggle("on", isTabActive(x.dataset.f)));
      renderTable();
      $(".tablewrap")?.scrollTo({ top: 0 });
    }
    if (e.target.closest("[data-eh-goster], [data-eh-kapat]")) $("#eskiHatirlatma").classList.add("hidden");
  });
  $("#zoomCtl").addEventListener("click", (e) => {
    const b = e.target.closest("[data-zoom]");
    if (!b || !window.Tema) return;
    const list = Tema.YOGUNLUKLAR;
    const i = list.indexOf(Tema.get().yogunluk) + Number(b.dataset.zoom);
    if (i >= 0 && i < list.length) Tema.set({ yogunluk: list[i] });
  });
  renderZoomCtl();
  $("#tamGun").addEventListener("change", (e) => tamamlananGunSec(Number(e.target.value)));
  $("#eskiIpucu").addEventListener("click", (e) => { if (e.target.closest("[data-eski-goster]")) tamamlananGunSec(0, { hepsi: true }); });
  $("#dahaEskiBtn").addEventListener("click", dahaEskiYukle);
  bindExportMenu("#qExport", kuyruguDisaAktar);
  $("#bulkCihazaBtn").addEventListener("click", () => bulkAdvance("cihazda", "bekleyen"));
  $("#bulkTamamlaBtn").addEventListener("click", () => bulkAdvance("tamamlandi", "cihazda"));
  $("#bulkTeslimBtn").addEventListener("click", bulkTeslim);
  $("#bulkYazdirBtn").addEventListener("click", () => yazdirSecim("secili"));
  $("#bulkTekrarBtn").addEventListener("click", bulkTekrar);
  $("#zilBtn").addEventListener("click", () => sesAyarla(!sesAcik()));
  renderZil();
  $("#bulkGeriBtn").addEventListener("click", bulkRevert);
  $("#bulkSilBtn").addEventListener("click", bulkDelete);
  $("#bulkClearBtn").addEventListener("click", clearBulkSelection);
  $("#rows").addEventListener("click", (e) => {
    // Uzun basmanın (dokunmatik seçim) ardından gelen tık — yok sayılır.
    if (uzunBasildi) { uzunBasildi = false; e.preventDefault(); return; }
    // Eski açık işler şeridi: aç / kapat, tümünü seç.
    if (e.target.closest("[data-eski-ac]")) { eskiSeritAcik = !eskiSeritAcik; renderTable(); return; }
    if (e.target.closest("[data-eski-hepsi]")) { e.stopPropagation(); eskiSeritSec(); return; }
    if (e.target.closest("tr.eski-serit, tr.eski-serit-son")) return;
    // Not ikonu (son not) / blok rozeti (tüm bloklar): balon — satır, vaka
    // ya da blok açılmaz; aynı öğeye tekrar dokununca kapanır.
    const balonEl = e.target.closest(BALON_SEC);
    if (balonEl) {
      e.stopPropagation();
      const b = $("#notBalon");
      if (b && !b.hidden && b.dataset.sabit && b.dataset.kalem === balonKimlik(balonEl)) notBalonKapat();
      else balonAc(balonEl, true);
      return;
    }
    // ---- Kesit ekranı (blok satırları) ----
    const btr = e.target.closest("tr[data-blok]");
    if (btr) {
      const b = gorunenBloklar().find((x) => x.key === btr.dataset.blok);
      if (!b) return;
      e.stopPropagation();
      if (e.target.closest("[data-kesildi]")) { blokKesildiYap(b.kesilecek.map((r) => r.kalem_id)); return; }
      if (e.target.closest("[data-kesit-geri]")) { blokKesildiGeriAl(b); return; }
      if (e.target.closest("[data-cikarildi]")) { blokCikarildiYap(b.kalemler.filter((r) => !r.blok_cikarildi_at).map((r) => r.kalem_id)); return; }
      if (e.target.closest("[data-cikar-geri]")) { blokCikarildiGeriAl(b); return; }
      if (e.target.closest("[data-ipucu]")) { toast(e.target.closest("[data-ipucu]").title); return; }
      if (e.target.closest("[data-blok-check]") || (secimModu && bulkSelected.size)) { blokSecimToggle(b); return; }
      if (e.target.closest(".c-pat")) { openCaseView(b.pat); return; }
      showBlokDetay(b);
      return;
    }
    // Yazıcı ikonu, öncelik rozeti — dokunmatikte de okunabilsin.
    const ipucu = e.target.closest("[data-ipucu]");
    if (ipucu) { e.stopPropagation(); toast(ipucu.title); return; }
    // Çapraz uyarı rozeti — dokunmatikte de okunabilsin.
    const capraz = e.target.closest("[data-capraz]");
    if (capraz) { e.stopPropagation(); toast(capraz.title); return; }
    // Hücre metnine tık → o sütunun TAM eşleşme filtresi.
    const tf = e.target.closest("[data-tf]");
    if (tf) {
      e.stopPropagation();
      if (caseView !== null) { caseView = null; $("#barrow")?.classList.remove("dimmed"); $("#kapsamlar")?.classList.remove("dimmed"); }
      colFilters[tf.dataset.tf] = tf.dataset.v;
      clearBulkSelection();
      renderTable();
      return;
    }
    const caseSel = e.target.closest("[data-case-sel]");
    if (caseSel) {
      e.stopPropagation();
      toggleCaseSelection(caseSel.dataset.caseSel);
      return;
    }
    const patCell = e.target.closest(".c-pat");
    if (patCell) {
      e.stopPropagation();
      const tr = patCell.closest("tr[data-kalem]");
      const r = rows.find((x) => x.kalem_id === tr.dataset.kalem);
      if (r) openCaseView(r.patoloji_no);
      return;
    }
    const btn = e.target.closest("[data-aks]");
    if (btn) {
      e.stopPropagation();
      const r = rows.find((x) => x.kalem_id === btn.dataset.id);
      if (!r) return;
      if (btn.dataset.aks === "geri") revertDurum(r);
      else if (btn.dataset.aks === "iptal") kalemIptal(r);
      else if (btn.dataset.aks === "teslim") teslimAl(r);
      else if (btn.dataset.aks === "teslim-geri") teslimGeriAl(r);
      else advance(r.kalem_id, btn.dataset.aks);
      return;
    }
    const checkEl = e.target.closest("[data-bulk-check]");
    if (checkEl) {
      e.stopPropagation();
      toggleBulkSelect(checkEl.dataset.bulkCheck);
      return;
    }
    const tr = e.target.closest("tr[data-kalem]");
    if (!tr) return;
    const r = rows.find((x) => x.kalem_id === tr.dataset.kalem);
    if (!r) return;
    // İlişkili satır ("dahil et" kapalıyken): yalnız bilgi — detay açılır, çoklu seçime girmez.
    if (tr.classList.contains("iliskili") && !tr.classList.contains("dahil")) { showDetail(r); return; }
    // Dokunmatik seçim modu: dokunmak seçimi değiştirir, detay açmaz.
    if (secimModu && bulkSelected.size) { toggleBulkSelect(r.kalem_id); return; }
    // Shift/Ctrl+tık: sadece çoklu seçimi yönetir, detay panelini AÇMAZ
    // (mevcut seçili detay ne ise öyle kalır).
    if (e.shiftKey && bulkAnchor) { e.preventDefault(); selectRange(bulkAnchor, r.kalem_id); return; }
    if (e.ctrlKey || e.metaKey) { toggleBulkSelect(r.kalem_id); return; }
    // Düz tık: hem detay panelini açar (mevcut davranış) hem çoklu seçimi
    // bu tek satıra indirger (öncekini temizler).
    bulkSelected = new Set([r.kalem_id]);
    bulkAnchor = r.kalem_id;
    syncBulkUI();
    showDetail(r);
  });
  // Sürükleyerek seçim (masaüstü, opsiyonel — bkz. plan #7): basit bir tıkla
  // ASLA çakışmaz, çünkü sadece fare GERÇEKTEN başka bir checkbox'a
  // taşındığında (dragActive) devreye girer — aksi halde native "click"
  // olayı yukarıdaki handler'dan normal şekilde (tek seferlik toggle) geçer.
  // Dokunmatik: satıra ~0,5 sn basılı tutmak seçim modunu açar (o satırı seçer).
  let dokunmaBas = null;
  $("#rows").addEventListener("touchstart", (e) => {
    uzunBasildi = false;
    clearTimeout(uzunBasTimer);
    const tr = e.target.closest("tr[data-kalem], tr[data-blok]");
    if (!tr || (tr.classList.contains("iliskili") && !tr.classList.contains("dahil")) || e.touches.length > 1) return;
    dokunmaBas = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    uzunBasTimer = setTimeout(() => {
      uzunBasildi = true;
      secimModu = true;
      if (tr.dataset.blok) {
        const b = gorunenBloklar().find((x) => x.key === tr.dataset.blok);
        if (b) blokSecimToggle(b);
      } else {
        toggleBulkSelect(tr.dataset.kalem);
      }
      if (navigator.vibrate) navigator.vibrate(25);
    }, 500);
  }, { passive: true });
  $("#rows").addEventListener("touchmove", (e) => {
    if (!dokunmaBas) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - dokunmaBas.x, t.clientY - dokunmaBas.y) > 10) clearTimeout(uzunBasTimer);
  }, { passive: true });
  ["touchend", "touchcancel"].forEach((ev) => $("#rows").addEventListener(ev, () => clearTimeout(uzunBasTimer), { passive: true }));
  $("#rows").addEventListener("contextmenu", (e) => { if (uzunBasildi) e.preventDefault(); });
  $("#rows").addEventListener("mousedown", (e) => {
    const cb = e.target.closest("[data-bulk-check]");
    if (!cb) return;
    dragStartId = cb.dataset.bulkCheck;
    dragActive = false;
    dragValue = !bulkSelected.has(dragStartId);
  });
  // Not ikonu: fareyle üzerine gelince balon; ikondan / balondan çıkınca kapanır
  // (dokunarak açılan "sabit" balon dışarı dokununca kapanır).
  $("#rows").addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const ni = e.target.closest(BALON_SEC);
    if (ni) { const b = $("#notBalon"); if (!(b && !b.hidden && b.dataset.sabit)) balonAc(ni, false); }
  });
  $("#rows").addEventListener("pointerout", (e) => {
    if (e.pointerType !== "mouse") return;
    const ni = e.target.closest(BALON_SEC);
    const b = $("#notBalon");
    if (ni && b && !b.hidden && !b.dataset.sabit && !ni.contains(e.relatedTarget) && !b.contains(e.relatedTarget)) notBalonKapatGecikmeli();
  });
  $("#rows").addEventListener("mouseover", (e) => {
    if (!dragStartId) return;
    const cb = e.target.closest("[data-bulk-check]");
    if (!cb) return;
    const id = cb.dataset.bulkCheck;
    if (!dragActive) {
      if (id === dragStartId) return; // fare henüz aynı checkbox üstünde, sürükleme başlamadı
      dragActive = true;
      if (dragValue) bulkSelected.add(dragStartId); else bulkSelected.delete(dragStartId);
      bulkAnchor = dragStartId;
    }
    if (dragValue) bulkSelected.add(id); else bulkSelected.delete(id);
    bulkAnchor = id;
    syncBulkUI();
  });
  $("#qhead").addEventListener("click", (e) => {
    const caret = e.target.closest("[data-thopen]");
    if (caret) {
      e.stopPropagation();
      const panel = $(`[data-thpanel="${caret.dataset.thopen}"]`);
      const isOpen = panel.classList.contains("open");
      $$(".thfilter.open").forEach((p) => p.classList.remove("open"));
      if (!isOpen) {
        panel.classList.add("open");
        panel.querySelector("[data-thsearch]")?.focus();
      }
      return;
    }
    const label = e.target.closest("[data-sortcol]");
    if (label) {
      const key = label.dataset.sortcol;
      if (sortCol === key) sortDir = sortDir === "asc" ? "desc" : "asc";
      else { sortCol = key; sortDir = "asc"; }
      renderTable();
    }
  });
  // Checkbox'lar (Tip/Öncelik/Durum çoklu seçim) — "change" ile, popover
  // KAPANMAZ, art arda birden fazla değer işaretlenebilsin.
  $("#qhead").addEventListener("change", (e) => {
    if (e.target.closest("[data-bulk-all]")) { toggleAllVisibleSelection(); return; }
    const chk = e.target.closest("[data-thcheck]");
    if (!chk) return;
    const key = chk.dataset.thcheck, val = chk.value;
    if (key === "durum") {
      teslimSekmesi = false;
      if (chk.checked) colFilters.durum.add(val); else colFilters.durum.delete(val);
      $$("#tabs button").forEach((b) => b.classList.toggle("on", isTabActive(b.dataset.f)));
    } else {
      if (chk.checked) colFilters[key].add(val); else colFilters[key].delete(val);
    }
    clearBulkSelection();
    renderTable();
  });
  // Metin sütun filtreleri — canlı arama.
  $("#qhead").addEventListener("input", (e) => {
    const inp = e.target.closest("[data-thsearch]");
    if (!inp) return;
    colFilters[inp.dataset.thsearch] = inp.value.toLowerCase();
    clearBulkSelection();
    renderTable();
  });

  // Bellekteki liste tazeyse yeniden çekilmez (canlı olaylarla güncel).
  if (rows.length && sonTamSenkron && Date.now() - sonTamSenkron < TAM_SENKRON_ARALIK && !gizliyken && !bekTam) {
    renderTable();
    eskiHatirlatmaKontrol();
    teslimHatirlatmaKontrol();
  } else tamSenkron();
}

function openCaseView(patNo) {
  caseView = patNo;
  $("#barrow")?.classList.add("dimmed");
  $("#kapsamlar")?.classList.add("dimmed");
  renderTable();
  vakaGecmisiniYukle(patNo);
}
// Vaka görünümü tüm geçmiştir: kuyrukta yüklü olmayan (pencere dışı
// Tamamlandı) kalemler de çekilip rows'a eklenir — normal görünümde
// eskiGizli() onları yine gizler.
async function vakaGecmisiniYukle(patNo) {
  if (!tamamlananGun && !dahaEskiVar) return; // hepsi zaten yüklü
  try {
    const vaka = await Api.vakaKalemleri(patNo);
    if (caseView !== patNo) return;
    rows = mergeRows(rows, vaka);
    renderTable();
  } catch (e) { /* yüklü olanlarla devam */ }
}
// Vaka için ayrıca çekilen kalemler __vaka işaretlenir (pencere dışı).
function mergeRows(base, extra) {
  const ids = new Set(base.map((r) => r.kalem_id));
  return base.concat(extra.filter((r) => !ids.has(r.kalem_id)).map((r) => ({ ...r, __vaka: true })));
}
// Pencere dışı (yalnız vaka görünümü için çekilmiş) kalemler normal
// görünümde gizli. Pencere YALNIZ İş Kuyruğu ekranı içindir: İstatistikler
// (sunucuda, istatistik()), Excel'e Aktar (kuyruguDisaAktar — sunucudan tam
// liste), Hizmetler ve otomatik yedekler onu hiç kullanmaz.
function eskiGizli(r) {
  return caseView === null && (Boolean(r.__vaka) || (Boolean(r.__arama) && !aramaSonucQ)
    || (Boolean(r.__tsEski) && !(teslimSekmesiAcik() && teslimAlt === "eski")));
}
// Eski açık iş: AYARLAR.eski_acik_gun günden önce istenmiş Bekleyen / Cihazda.
const eskiAcikGun = () => { const n = Number(AYARLAR.eski_acik_gun); return Number.isInteger(n) && n >= 1 ? n : 14; };
function eskiAcikMi(r, sinirMs) {
  return (r.durum === "bekleyen" || r.durum === "cihazda") && new Date(r.created_at).getTime() < sinirMs;
}
// Şerit yalnız İş Kuyruğu tablosunda (vaka görünümü, Kesit / Arşiv ve
// Tamamlandı / Teslim sekmeleri hariç). Dönen: { ana, eski } — eski en eski önce.
function eskiAcikAyir(list) {
  if (caseView !== null || kesitEkraniMi() || arsivEkraniMi() || teslimSekmesiAcik()
    || (colFilters.durum.size === 1 && colFilters.durum.has("tamamlandi"))) return { ana: list, eski: [] };
  const sinir = Date.now() - eskiAcikGun() * 86400000;
  const ana = [], eski = [];
  list.forEach((r) => (eskiAcikMi(r, sinir) ? eski : ana).push(r));
  eski.sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || String(a.kalem_id).localeCompare(String(b.kalem_id)));
  return { ana, eski };
}

// Excel'e Aktar — 30 gün gizlemesinden ETKİLENMEZ: kayıtlar tıklandığı anda
// sunucudan eskiler dahil tam olarak çekilir. "Tümü" hepsini; "Filtreye
// uyanlar" sütun filtreleri + arama + sıralamayı (vaka görünümünde o vakayı)
// bu tam liste üzerinde uygular.
async function kuyruguDisaAktar(which) {
  toast("Excel hazırlanıyor…");
  let tum;
  try {
    tum = await Api.listQueue({ tam: true });
  } catch (e) {
    toast("Kayıtlar alınamadı — Excel oluşturulmadı", true);
    return;
  }
  let list = which === "tum" ? tum : filtreleVeSirala(tum, { eskiDahil: true });
  // Grup / Ekibim görünümünde ilişkili kalemler de, "ilişkili" işaretiyle.
  if (which !== "tum") list = iliskiliEkle(list, tum).map(({ r, ilsk }) => (ilsk ? { ...r, __iliskili: true } : r));
  const cols = list.some((r) => r.__iliskili) ? [{ label: "İlişkili", value: (r) => (r.__iliskili ? "ilişkili" : "") }, ...KUYRUK_EXPORT_COLS] : KUYRUK_EXPORT_COLS;
  exportToExcel(list, cols, `istem_kuyruk_${which === "tum" ? "tumu" : "filtreli"}`);
}
// hepsi: sınır olmadan (arama ipucundan) — tamamlananLimit 0 = sınırsız.
async function tamamlananGunSec(gun, { hepsi = false } = {}) {
  if (!TAMAMLANAN_SECENEK.some(([g]) => g === gun)) return;
  tamamlananGun = gun;
  tamamlananLimit = hepsi ? 0 : TAMAMLANAN_LIMIT;
  try { localStorage.setItem(tamamlananGunKey(), String(gun)); } catch (e) { /* bu oturumda geçerli */ }
  const sec = $("#tamGun"); if (sec) sec.value = String(gun);
  clearBulkSelection();
  await loadQueue();
}
async function dahaEskiYukle() {
  if (!tamamlananLimit) return;
  tamamlananLimit += TAMAMLANAN_LIMIT;
  const b = $("#dahaEskiBtn");
  if (b) { b.disabled = true; b.textContent = "Yükleniyor…"; }
  await loadQueue();
}
function closeCaseView() {
  caseView = null;
  $("#barrow")?.classList.remove("dimmed");
  $("#kapsamlar")?.classList.remove("dimmed");
  renderTable();
}
function renderCaseBanner() {
  const el = $("#caseBanner");
  if (!el) return;
  if (caseView === null) { el.classList.add("hidden"); el.innerHTML = ""; return; }
  const count = rows.filter((r) => r.patoloji_no === caseView).length;
  el.classList.remove("hidden");
  el.innerHTML = `<span>Vaka: <b>${esc(caseView)}</b> — tüm geçmiş (${count} kayıt, kronolojik)</span>
    <button class="btn-ghost btn-sm" id="closeCaseView">× Kuyruğa dön</button>`;
  $("#closeCaseView").onclick = closeCaseView;
}

// Paylaşılan th-builder'lar (İş Kuyruğu + Hizmetler) — global state'e doğrudan
// erişmeden, tüm değerleri parametre olarak alır.
// sortState: {active, dir} ya da null (sıralanamayan sütun, ör. Özet).
function thHead(key, label, sortState, filterOn, innerPanelHTML) {
  const arrow = sortState ? (sortState.active ? (sortState.dir === "asc" ? " ▲" : " ▼") : "") : "";
  const labelHTML = sortState
    ? `<span class="thlabel" data-sortcol="${key}">${esc(label)}${arrow}</span>`
    : `<span class="thlabel-static">${esc(label)}</span>`;
  return `<th class="thcol${filterOn ? " filtered" : ""}">
    ${labelHTML}
    <button class="thcaret ${filterOn ? "on" : ""}" data-thopen="${key}">▾</button>
    <div class="thfilter" data-thpanel="${key}">${innerPanelHTML}</div>
  </th>`;
}
function thTextFilter(key, label, value, sortState) {
  return thHead(key, label, sortState, Boolean(value), `
    <input type="text" class="thsearch" data-thsearch="${key}" placeholder="${esc(label)} ara…" value="${esc(value || "")}">`);
}
function thMultiFilter(key, label, options, activeSet, sortState) {
  return thHead(key, label, sortState, activeSet.size > 0, options.map((o) => `
    <label class="thcheck"><input type="checkbox" data-thcheck="${key}" value="${esc(o.value)}" ${activeSet.has(o.value) ? "checked" : ""}> ${esc(o.label)}</label>`).join(""));
}
// Filtresiz, sadece sıralanabilir sütun (ör. Tarih) — caret/popover yok,
// mevcut [data-sortcol] delegasyonu (renderQueuePage/renderHizmetlerPage'de
// zaten bağlı) bunu da kapsar.
function thSortOnly(key, label, sortState) {
  const arrow = sortState.active ? (sortState.dir === "asc" ? " ▲" : " ▼") : "";
  return `<th><span class="thlabel" data-sortcol="${key}">${esc(label)}${arrow}</span></th>`;
}

function renderQHead() {
  const head = $("#qhead");
  if (!head) return;
  const bulkAllTh = `<th class="bulkcell"><input type="checkbox" data-bulk-all aria-label="Görünen tümünü seç/kaldır" title="Görünen tümünü seç/kaldır"></th>`;
  if (arsivEkraniMi()) {
    head.innerHTML = `<tr>${bulkAllTh}<th>Patoloji No</th><th>Blok</th><th class="sayi">İHK<span class="genis"> için</span></th><th class="sayi">YK/HK<span class="genis"> için</span></th><th>Acil</th><th class="c-tarih">İstem tarihi</th><th></th></tr>`;
    return;
  }
  if (kesitEkraniMi()) {
    head.innerHTML = `<tr>${bulkAllTh}<th>Patoloji No</th><th>Blok</th><th>${kesitSekme === "kesildi" ? "Kesilenler" : "Kesilecekler"}</th><th>Öncelik</th><th>İstendi</th><th>Not</th><th></th></tr>`;
    return;
  }
  if (caseView !== null) {
    head.innerHTML = `<tr>${bulkAllTh}<th>Durum</th><th>Patoloji No</th><th>Blok</th><th>İstek</th><th>Tip</th><th>İsteyen</th><th>Uzman Adına</th><th>Tarih</th><th>Öncelik</th><th>Not</th></tr>`;
    return;
  }

  // Bu fonksiyon her renderTable()'da (tuş vuruşu, realtime güncelleme, sekme
  // tıklaması...) TÜM thead'i yeniden kuruyor — açık panel ve odaklı bir metin
  // filtresi varsa, kullanıcı yazarken odağının/imlecinin kaybolmaması için
  // kaydedip innerHTML'den SONRA geri yükle.
  const openKey = head.querySelector(".thfilter.open")?.dataset.thpanel;
  const active = document.activeElement;
  const focusKey = active?.matches("[data-thsearch]") ? active.dataset.thsearch : null;
  const selStart = focusKey ? active.selectionStart : null;
  const selEnd = focusKey ? active.selectionEnd : null;

  const sortOf = (key) => ({ active: sortCol === key, dir: sortDir });
  head.innerHTML = `<tr>
    ${bulkAllTh}
    ${thMultiFilter("durum", "Durum", ["bekleyen", "cihazda", "tamamlandi"].map((k) => ({ value: k, label: PILL[k][1] })), colFilters.durum, sortOf("durum"))}
    ${thTextFilter("pat", "Patoloji No", colFilters.pat, sortOf("pat"))}
    ${thTextFilter("blok", "Blok", colFilters.blok, sortOf("blok"))}
    ${thHead("test", "İstek", sortOf("test"), Boolean(colFilters.test) || colFilters.tekrar.size > 0, `
      <input type="text" class="thsearch" data-thsearch="test" placeholder="İstek ara…" value="${esc(colFilters.test || "")}">
      <div class="thsep"></div><div class="thsub">Tekrar</div>
      ${[["tekrar", "Sadece tekrarlar"], ["normal", "Tekrar olmayanlar"]].map(([v, l]) => `
        <label class="thcheck"><input type="checkbox" data-thcheck="tekrar" value="${v}" ${colFilters.tekrar.has(v) ? "checked" : ""}> ${l}</label>`).join("")}`)}
    ${thMultiFilter("tip", "Tip", GROUPS.map(([k, l]) => ({ value: k, label: l })), colFilters.tip, sortOf("tip"))}
    ${thTextFilter("isteyen", "İsteyen", colFilters.isteyen, sortOf("isteyen"))}
    ${thTextFilter("uzman", "Uzman Adına", colFilters.uzman, sortOf("uzman"))}
    ${thSortOnly("tarih", "Tarih", sortOf("tarih"))}
    ${thMultiFilter("oncelik", "Öncelik", ["rutin", "acil", "stat"].map((k) => ({ value: k, label: PRIO[k][1] })), colFilters.oncelik, sortOf("oncelik"))}
    <th class="c-not">Not</th>
  </tr>`;
  // Dar ekranda (≤ 900 px) Öncelik ve Not sütunları gizlenir — bilgi solda (şerit, rozet, 💬).
  head.querySelector('[data-thpanel="oncelik"]')?.closest("th")?.classList.add("c-onc");

  if (openKey) head.querySelector(`[data-thpanel="${openKey}"]`)?.classList.add("open");
  if (focusKey) {
    const input = head.querySelector(`[data-thsearch="${focusKey}"]`);
    if (input) { input.focus(); input.setSelectionRange(selStart, selEnd); }
  }
}

function passesFilter(r, eskiDahil = false) {
  if (!eskiDahil && eskiGizli(r)) return false;
  if (!kapsamaUyar(r)) return false;
  if (colFilters.testTam && r.test_adi !== colFilters.testTam) return false;
  if (colFilters.isteyenTam && r.isteyen_adi !== colFilters.isteyenTam) return false;
  if (colFilters.uzmanTam && r.uzman_adi !== colFilters.uzmanTam) return false;
  if (colFilters.durum.size && !colFilters.durum.has(r.durum)) return false;
  if (teslimSekmesiAcik() && (!teslimBekliyor(r) || teslimKayitYok(r) !== (teslimAlt === "eski"))) return false;
  if (colFilters.tip.size && !colFilters.tip.has(r.grup)) return false;
  if (colFilters.oncelik.size && !colFilters.oncelik.has(r.oncelik)) return false;
  if (colFilters.tekrar.size && !colFilters.tekrar.has(r.tekrar_kaynagi_id ? "tekrar" : "normal")) return false;
  if (colFilters.pat && !patEslesir(r, colFilters.pat)) return false;
  if (colFilters.blok && !r.blok_no.toLowerCase().includes(colFilters.blok)) return false;
  if (colFilters.test && !r.test_adi.toLowerCase().includes(colFilters.test)) return false;
  if (colFilters.isteyen && !`${r.isteyen_adi || ""} ${r.isteyen_kisaltma || ""}`.toLowerCase().includes(colFilters.isteyen)) return false;
  if (colFilters.uzman && !`${r.uzman_adi || ""} ${r.uzman_kisaltma || ""}`.toLowerCase().includes(colFilters.uzman)) return false;
  if (searchQ) {
    const q = searchQ.toLowerCase();
    if (aramaTam ? !patTamEslesir(r, searchQ) : !r.blok_no.toLowerCase().includes(q) && !patEslesir(r, q)) return false;
  }
  return true;
}

// Filtre+arama+sıralama (vaka görünümünde o vakanın tüm geçmişi, kronolojik).
// eskiDahil: 30 gün gizlemesini uygulama (Excel'e Aktar).
function filtreleVeSirala(list, { eskiDahil = false } = {}) {
  if (caseView !== null) {
    return list.filter((r) => r.patoloji_no === caseView)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  }
  let out = list.filter((r) => passesFilter(r, eskiDahil));
  if (sortCol) {
    const dir = sortDir === "asc" ? 1 : -1;
    out = [...out].sort((a, b) => compareForSort(a, b, sortCol) * dir);
  }
  return out;
}
// Ekranda o an görünen satırlar (renderTable, seçim kısayolları). Kesit
// ekranında: görünen blokların (seçilebilir) kalemleri.
// Eski açık işler şeridi kapalıyken onun satırları görünür sayılmaz (tümünü
// seç vb. onları kapsamaz); açıkken ekrandaki gibi başta.
function getVisibleRows() {
  if (kesitEkraniMi() || arsivEkraniMi()) return gorunenBloklar().flatMap((b) => blokKalemleri(b));
  const { ana, eski } = tabloSatirlari();
  return eskiSeritAcik ? [...eski, ...ana] : ana;
}
function tabloSatirlari() {
  const l = filtreleVeSirala(rows);
  return eskiAcikAyir(acilUstteAktif() ? acilOneAl(l) : l);
}

// ---------------- Acilleri üstte tut + hızlı acil filtresi ----------------
// Açıkken Çok Acil, sonra Acil kalemler seçili sıralamadan bağımsız olarak
// başta; kendi içlerinde (ve kalanlar) mevcut sıralamayla. Vaka görünümünde
// (kronolojik geçmiş) uygulanmaz. Tercih kullanıcı başına (localStorage);
// varsayılan: teknisyende açık, diğerlerinde kapalı.
const acilUstteKey = () => "istem_acil_ustte:" + (session ? session.id : "");
function acilUstteTercih() {
  try { const v = localStorage.getItem(acilUstteKey()); if (v !== null) return v === "1"; } catch (e) { /* varsayılan */ }
  return Boolean(session && session.rol === "teknisyen");
}
const acilUstteAktif = () => caseView === null && acilUstteTercih();
function acilOneAl(l) {
  const stat = [], acil = [], diger = [];
  l.forEach((r) => (r.oncelik === "stat" ? stat : r.oncelik === "acil" ? acil : diger).push(r));
  return stat.length || acil.length ? [...stat, ...acil, ...diger] : l;
}
// "3 acil · 1 çok acil" — öncelik filtresi dışındaki tüm filtrelerle (sekme,
// kapsam, arama…) görünen kalemler. Çipe tıklamak yalnız acil + çok acili süzer.
const acilFiltreAcik = () => colFilters.oncelik.size === 2 && colFilters.oncelik.has("acil") && colFilters.oncelik.has("stat");
function acilSayilari() {
  const kayit = colFilters.oncelik;
  colFilters.oncelik = new Set();
  try {
    const l = rows.filter((r) => passesFilter(r));
    return { acil: l.filter((r) => r.oncelik === "acil").length, stat: l.filter((r) => r.oncelik === "stat").length };
  } finally { colFilters.oncelik = kayit; }
}
function renderAcilCip() {
  const el = $("#acilCip");
  if (!el) return;
  const acik = acilFiltreAcik();
  if (kesitEkraniMi() || arsivEkraniMi() || caseView !== null) { el.classList.add("hidden"); return; }
  const { acil, stat } = acilSayilari();
  el.classList.toggle("hidden", !acil && !stat && !acik);
  el.classList.toggle("on", acik);
  el.setAttribute("aria-pressed", String(acik));
  const parca = [acil || !stat ? `${acil} acil` : "", stat ? `${stat} çok acil` : ""].filter(Boolean);
  el.innerHTML = `<span class="ac-nokta" aria-hidden="true"></span>${parca.join(" · ")}`;
  el.title = acik ? "Acil filtresini kaldır — tüm kalemleri göster" : "Yalnız Acil ve Çok Acil kalemleri göster";
}

function renderTable() {
  teslimArayuzuGuncelle(); // menü rozeti her yerde; şerit yalnız kuyrukta
  const tb = $("#rows");
  if (!tb) return; // kuyruk sayfasında değiliz
  renderKapsamlar();
  renderQHead();
  renderCaseBanner();
  renderFiltreCipleri();
  tb.innerHTML = "";
  if (arsivEkraniMi()) { renderArsivSatirlari(tb); updateCounts(); syncBulkUI(); yaziyorGoster(); return; }
  if (kesitEkraniMi()) { renderKesitSatirlari(tb); updateCounts(); syncBulkUI(); yaziyorGoster(); return; }
  const acik = acikBlokHaritasi();

  const { ana: list, eski: eskiAcik } = tabloSatirlari();
  if (eskiAcik.length) eskiSeritCiz(tb, eskiAcik, acik);
  // Vaka (patoloji no) gruplaması sadece aynı vakanın satırlarını yan yana
  // tutan sıralamalarda anlamlı: varsayılan sıra, Patoloji No sırası ve vaka
  // görünümü. Başka bir sütuna göre sıralanınca vakalar dağılır — orada kalın
  // ayraç çizilmez, "vakayı seç" kısayolu da vakanın ilk görünen satırında kalır.
  const grouped = caseView !== null || sortCol === null || sortCol === "pat";
  const seenPat = new Set();
  let oncekiAna = null;
  // Toplu gönderim etiketi: varsayılan sırada (gönderim bir arada) her toplu
  // gönderimin ilk satırının üstünde ince ayraç.
  const topluEtiketli = caseView === null && sortCol === null;
  let oncekiToplu = null;
  const topluGosterilen = new Set(); // "acilleri üstte" gönderimi bölerse ayraç bir kez
  // Patoloji no yanındaki öncelik rozeti: vakanın (görünen) kalemlerinin hepsi
  // aynı öncelikteyse yalnız vaka grubunun ilk satırında, farklıysa her satırda.
  const vakaOncelik = new Map();
  list.forEach((r) => { if (!vakaOncelik.has(r.patoloji_no)) vakaOncelik.set(r.patoloji_no, new Set()); vakaOncelik.get(r.patoloji_no).add(r.oncelik); });

  iliskiliEkle(list).forEach(({ r, ilsk }) => {
    const tr = document.createElement("tr");
    tr.dataset.kalem = r.kalem_id;
    if (ilsk) {
      // İlişkili: girintili, "ilişkili" etiketli. "İlişkilileri dahil et" açıksa
      // seçilebilir ve kendi aksiyonları vardır; kapalıysa yalnız bilgi.
      tr.classList.add("iliskili");
      if (r.oncelik === "stat" || r.oncelik === "acil") tr.classList.add(`onc-${r.oncelik}`);
      if (r.kalem_id === selId) tr.classList.add("sel");
      const dahil = iliskiliDahil();
      if (dahil) tr.classList.add("dahil", `row-${r.durum}`);
      tr.innerHTML = iliskiliSatirHTML(r, dahil);
      tb.appendChild(tr);
      return;
    }
    if (topluEtiketli && r.toplu_id && r.toplu_id !== oncekiToplu && !topluGosterilen.has(r.toplu_id)) {
      topluGosterilen.add(r.toplu_id);
      const ay = document.createElement("tr");
      ay.className = "toplu-ayrac";
      const sutun = tb.closest("table")?.querySelector("thead tr")?.children.length || 11;
      ay.innerHTML = `<td colspan="${sutun}"><span class="toplu-etiket" title="${esc(topluIpucu(r))}">${esc(topluEtiketi(r))}</span></td>`;
      tb.appendChild(ay);
    }
    oncekiToplu = r.toplu_id || null;
    const groupStart = !oncekiAna || oncekiAna.patoloji_no !== r.patoloji_no;
    const ilkSatir = !oncekiAna;
    oncekiAna = r;
    const showCaseSel = grouped ? groupStart : !seenPat.has(r.patoloji_no);
    seenPat.add(r.patoloji_no);
    anaSatirDoldur(tr, r, { acik, showCaseSel, patRozet: vakaOncelik.get(r.patoloji_no).size > 1 || showCaseSel ? oncelikRozeti(r.oncelik) : "" });
    if (grouped && groupStart && !ilkSatir) tr.classList.add("case-start");
    tb.appendChild(tr);
  });
  updateCounts();
  syncBulkUI();
  yaziyorGoster();
}

// Ana tablo satırı (İş Kuyruğu ve eski açık işler şeridi aynı düzende).
function anaSatirDoldur(tr, r, { acik, showCaseSel, patRozet }) {
  tr.classList.add(`row-${r.durum}`);
  if (r.oncelik === "stat" || r.oncelik === "acil") tr.classList.add(`onc-${r.oncelik}`); // sol kenar şeridi
  if (r.kalem_id === selId) tr.classList.add("sel");
  if (yeniKalemler.has(r.kalem_id)) tr.classList.add("row-yeni");
  const caseSel = showCaseSel
      ? `<button class="case-sel" data-case-sel="${esc(r.patoloji_no)}" title="Bu vakanın tümünü seç/kaldır" aria-label="Bu vakanın tümünü seç/kaldır"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7.5 12.5l3 3 6-6.5"/></svg></button>`
      : "";
  const tekrarTag = r.tekrar_kaynagi_id ? TEKRAR_BADGE : "";
  tr.innerHTML = `<td class="bulkcell"><input type="checkbox" data-bulk-check="${r.kalem_id}" aria-label="Seç"></td>
      <td class="c-durum">${durumAksiyon(r)}</td>
      <td class="c-pat"><span class="pat-bas">${caseSel}${patBasHTML(r.patoloji_no)}${duzRozet(r, "patoloji_no")}</span>${patEkHTML(patRozet, notIkonHTML(r), yazdirIkonu([r], "calisma"))}${patAltHTML(r.patoloji_no, r.kons_no)}${duzEski(r, "patoloji_no")}${ciktiEskiHTML(ciktiEskimi(r, "calisma"))}</td>
      <td class="c-blok">${blokKisaHTML(r.blok_no)}${duzRozet(r, "blok_no")}${caprazRozet(r, acik)}${duzEski(r, "blok_no")}</td>
      <td class="c-test"><span class="tf" data-tf="testTam" data-v="${esc(r.test_adi)}" title="Bu isteğe göre filtrele">${esc(r.test_adi)}</span>${adetRozet(r)}${kromRozet(r)}${stokRozet(r)}${duyuruSatirIsaretiHTML(r)}${duzRozet(r, "test")}${tekrarTag}${yeniKalemler.has(r.kalem_id) ? `<span class="badge-yeni">Yeni</span>` : ""}${kesitRozeti(r)}${klonKontrolHTML(r)}${duzEski(r, "test")}</td>
      <td class="c-tip">${tipTag(r.grup)}</td>
      ${kisiTd(r.isteyen_adi, r.isteyen_kisaltma, "isteyenTam")}
      ${kisiTd(r.uzman_adi, r.uzman_kisaltma, "uzmanTam", duzRozet(r, "uzman") + duzEski(r, "uzman"))}
      <td class="c-zaman">${tarihHucre(r.created_at)}</td>
      <td class="c-onc">${prioCip(r.oncelik)}${duzRozet(r, "oncelik")}${duzEski(r, "oncelik")}</td>
      <td class="c-not">${notHucre(r)}</td>`;
}

// Eski açık işler şeridi: başlık satırı ("Eski açık işler (N) ▸", varsayılan
// kapalı) + açıkken satırlar (en eski önce) + kapanış çizgisi. Başlıktaki
// kutu şeridin tüm satırlarını seçer (kapalıysa şeridi de açar) — toplu
// İşleme al / Tamamla / Teslim al / Sil yetkiye göre bulk çubuğundan.
function eskiSeritCiz(tb, eski, acik) {
  const sutun = tb.closest("table")?.querySelector("thead tr")?.children.length || 11;
  const bas = document.createElement("tr");
  bas.className = "eski-serit" + (eskiSeritAcik ? " acik" : "");
  const bekleyen = eski.filter((r) => r.durum === "bekleyen").length;
  bas.innerHTML = `<td class="bulkcell"><input type="checkbox" data-eski-hepsi aria-label="Eski açık işlerin tümünü seç/kaldır" title="Eski açık işlerin tümünü seç/kaldır"></td>
    <td colspan="${sutun - 1}"><button type="button" class="eski-serit-btn" data-eski-ac aria-expanded="${eskiSeritAcik}">Eski açık işler <span class="es-rozet" aria-label="${eski.length} iş">${eski.length}</span> <span class="es-ok" aria-hidden="true">${eskiSeritAcik ? "▾" : "▸"}</span></button><span class="eski-serit-ipucu">${eskiAcikGun()} günden önce istenmiş · ${bekleyen} bekleyen · ${eski.length - bekleyen} işlemde</span></td>`;
  tb.appendChild(bas);
  if (!eskiSeritAcik) return;
  const gorulen = new Set();
  eski.forEach((r) => {
    const tr = document.createElement("tr");
    tr.dataset.kalem = r.kalem_id;
    tr.classList.add("eski-acik");
    const showCaseSel = !gorulen.has(r.patoloji_no);
    gorulen.add(r.patoloji_no);
    anaSatirDoldur(tr, r, { acik, showCaseSel, patRozet: oncelikRozeti(r.oncelik) });
    tb.appendChild(tr);
  });
  const son = document.createElement("tr");
  son.className = "eski-serit-son";
  son.innerHTML = `<td colspan="${sutun}"></td>`;
  tb.appendChild(son);
}
// Teknisyene günde bir kez (bu tarayıcıda, kullanıcı başına): eski açık iş varsa hatırlatma.
const eskiHatirlatmaKey = () => "istem_eski_hatirlatma:" + (session ? session.id : "");
function eskiHatirlatmaKontrol() {
  const el = $("#eskiHatirlatma");
  if (!el || !session || session.rol !== "teknisyen" || currentPage !== "kuyruk") return;
  const bugun = new Date().toLocaleDateString("sv-SE");
  try { if (localStorage.getItem(eskiHatirlatmaKey()) === bugun) return; } catch (e) { /* yine de göster */ }
  const sinir = Date.now() - eskiAcikGun() * 86400000;
  const n = rows.filter((r) => !eskiGizli(r) && kapsamaUyar(r) && eskiAcikMi(r, sinir)).length;
  if (!n) return;
  try { localStorage.setItem(eskiHatirlatmaKey(), bugun); } catch (e) { /* bu oturumda bir kez */ }
  el.innerHTML = `<span>⏳ ${eskiAcikGun()} günden önce istenmiş <b>${n}</b> açık iş var.</span><button type="button" class="linkbtn" data-eh-goster>Göster</button><button type="button" class="eh-x" data-eh-kapat aria-label="Kapat">×</button>`;
  el.classList.remove("hidden");
}
function eskiSeritSec() {
  const ids = tabloSatirlari().eski.map((r) => r.kalem_id);
  const hepsi = ids.length > 0 && ids.every((id) => bulkSelected.has(id));
  ids.forEach((id) => (hepsi ? bulkSelected.delete(id) : bulkSelected.add(id)));
  if (!hepsi && !eskiSeritAcik) { eskiSeritAcik = true; renderTable(); return; }
  syncBulkUI();
}

// "FD · toplu · 4 vaka · 13:22" — vaka sayısı gönderimin tamamı (yüklü satırlardan).
const topluVakaSayisi = (topluId) => new Set(rows.filter((x) => x.toplu_id === topluId).map((x) => x.istem_id)).size;
function topluZaman(iso) {
  if (!iso) return "";
  const d = new Date(iso), bugun = new Date();
  return d.toDateString() === bugun.toDateString() ? `${iki(d.getHours())}:${iki(d.getMinutes())}` : kisaTarih(iso);
}
const topluEtiketi = (r) => `${r.isteyen_kisaltma || initials(r.isteyen_adi || "")} · toplu · ${topluVakaSayisi(r.toplu_id)} vaka · ${topluZaman(r.istem_created_at)}`;
const topluIpucu = (r) => `Toplu gönderim: ${r.isteyen_adi || "—"} · ${topluVakaSayisi(r.toplu_id)} vaka · ${formatDateFull(r.istem_created_at || r.created_at)}`;

// Durum hücresi: rozet (gerçek durum, HER ZAMAN) + bitişiğinde küçük ↺
// (geri al; yalnız yetkisi olana — canRevert) + tek birincil buton (yalnız
// bir sonraki adım; Tamamlandı'da yok). ↺ olmayan satırda aynı genişlikte
// boşluk kalır ki birincil butonlar alt alta hizalı dursun.
function durumAksiyon(r, onEk = "") {
  const pill = `${onEk}<span class="pill ${PILL[r.durum][0]}">${PILL[r.durum][1]}</span>`;
  const yer = `<span class="ab-geri-yer" aria-hidden="true"></span>`;
  const gec = teslimGecikmeRozeti(r);
  if (!canAdvance()) {
    // Uzman/asistan: yalnız rozet; kendi Bekleyen kalemine "İptal Et";
    // Tamamlandı'da birincil aksiyon "Teslim al" (alınmışsa teslim bilgisi).
    if (r.durum === "tamamlandi") return `<div class="dacts">${pill}${teslimGeriDugmesi(r) || yer}${teslimBirincil(r)}${gec}</div>`;
    const iptal = r.durum === "bekleyen" && canDeleteKalem(r)
      ? `${yer}<button class="ab ab-iptal" data-aks="iptal" data-id="${r.kalem_id}">İptal Et</button>`
      : "";
    return `<div class="dacts">${pill}${iptal}</div>`;
  }
  const geriHedef = REVERT_TO[r.durum];
  // Teslim alınmışsa ↺ teslimi geri alır (yalnız işaretleyen / yönetici);
  // durum geri alma o zaman kapalı.
  const geri = teslimGeriDugmesi(r)
    || (geriHedef && canRevert(r)
      ? `<button class="ab-geri" data-aks="geri" data-id="${r.kalem_id}" data-tip="Geri Al" aria-label="Geri Al: ${PILL[r.durum][1]} → ${PILL[geriHedef][1]}">${GERI_IKON}<span class="ab-geri-y">Geri Al</span></button>`
      : yer);
  const sonraki = r.durum === "bekleyen" ? ["cihazda", "ab-cihaza", "İşleme Al"]
    : r.durum === "cihazda" ? ["tamamlandi", "ab-tamamla", "Tamamla"] : null;
  // Tamamlandı: yönetici "Teslim al" / teslim bilgisi; teknisyen küçük "✓ teslim" işareti.
  const birincil = sonraki ? `<button class="ab ${sonraki[1]}" data-aks="${sonraki[0]}" data-id="${r.kalem_id}">${sonraki[2]}</button>`
    : r.durum === "tamamlandi" ? (isAdmin() ? teslimBirincil(r) : teslimIsareti(r)) : "";
  return `<div class="dacts">${pill}${geri}${birincil}${gec}</div>`;
}

// ---------------- Teslim alındı (teslim_sema.sql) ----------------
// Teslim yeni bir durum değil: durum Tamamlandı kalır, teslim_alan_id /
// teslim_at ayrı işarettir. teslim_takipte / teslim_bekliyor / tamamlandi_at
// görünümden gelir (takip başlangıcından önce tamamlananlar takip dışı).
// Görünümde bu kolonlar yoksa (SQL henüz çalışmadıysa) hiçbiri görünmez.
const teslimEsikSaat = () => { const n = Number(AYARLAR.teslim_gecikme_saat); return n >= 1 ? n : 24; };
const teslimBekliyor = (r) => Boolean(r && r.teslim_bekliyor && r.durum === "tamamlandi" && !r.teslim_at);
// Gecikme: Tamamlandı olalı eşikten (takvim saati) uzun süre geçmiş.
const teslimGecikti = (r) => teslimBekliyor(r) && Boolean(r.tamamlandi_at)
  && Date.now() - new Date(r.tamamlandi_at).getTime() > teslimEsikSaat() * 3600000;
// Sekmeler: SQL çalıştıysa (ayar tablosu ya da görünüm kolonu var).
const teslimAktif = () => "teslim_gecikme_saat" in AYARLAR || rows.some((r) => "teslim_bekliyor" in r);
const iki = (n) => String(n).padStart(2, "0");
// "22.10 10:30" (yerel saat)
function kisaTarih(iso) {
  const d = new Date(iso);
  return `${iki(d.getDate())}.${iki(d.getMonth() + 1)} ${iki(d.getHours())}:${iki(d.getMinutes())}`;
}
const teslimKim = (r) => r.teslim_alan_kisaltma || (r.teslim_alan_adi ? initials(r.teslim_alan_adi) : "?");
const teslimIpucu = (r) => `Teslim alındı: ${r.teslim_alan_adi || "?"} · ${formatDateFull(r.teslim_at)}`;
function teslimGecikmeRozeti(r) {
  if (!teslimGecikti(r)) return "";
  const sa = Math.floor((Date.now() - new Date(r.tamamlandi_at).getTime()) / 3600000);
  return `<span class="badge-gec" data-ipucu title="Teslim bekliyor — Tamamlandı olalı ${sa} saat (${esc(formatDateFull(r.tamamlandi_at))})">${teslimEsikSaat()}+ sa</span>`;
}
// Uzman/asistan ve yönetici: "Teslim al" ya da "✓ Teslim · FD · 22.10 10:30".
function teslimBirincil(r) {
  if (r.teslim_at) return `<span class="teslim-bilgi" data-ipucu title="${esc(teslimIpucu(r))}">✓ Teslim · ${esc(teslimKim(r))} · ${esc(kisaTarih(r.teslim_at))}</span>`;
  return canTeslimAl(r) ? `<button class="ab ab-teslim" data-aks="teslim" data-id="${r.kalem_id}">Teslim al</button>` : "";
}
// Teknisyen: Tamamlandı rozetinin yanında küçük işaret.
const teslimIsareti = (r) => (r.teslim_at
  ? `<span class="teslim-isaret" data-ipucu title="${esc(teslimIpucu(r))}" aria-label="${esc(teslimIpucu(r))}">✓ teslim</span>` : "");
const teslimGeriDugmesi = (r) => (canTeslimGeriAl(r)
  ? `<button class="ab-geri" data-aks="teslim-geri" data-id="${r.kalem_id}" data-tip="Teslimi Geri Al" aria-label="Teslimi geri al">${GERI_IKON}<span class="ab-geri-y">Geri Al</span></button>` : "");

function teslimHataMesaji(e, varsayilan) {
  if (e && e.uygunDegil) return e.message;
  // Tetikleyici mesajları Türkçe ve açıklayıcı (yetki / zaten teslim / Tamamlandı değil).
  if (e && (e.code === "42501" || e.code === "22023") && e.message) return e.message;
  return varsayilan;
}
async function teslimAl(r) {
  if (!canTeslimAl(r)) return;
  try {
    await Api.teslimAl(r.kalem_id);
    toast("Teslim alındı");
    await loadQueue();
  } catch (e) {
    toast(teslimHataMesaji(e, "Teslim alınamadı"), true);
    await loadQueue();
  }
}
async function teslimGeriAl(r) {
  if (!canTeslimGeriAl(r)) return;
  if (!confirm(`${r.patoloji_no} · ${r.blok_no || "—"} · ${r.test_adi}\n\nTeslim alındı işareti geri alınsın mı?\n(${teslimIpucu(r)})`)) return;
  try {
    await Api.teslimGeriAl(r.kalem_id);
    toast("Teslim geri alındı");
    await loadQueue();
  } catch (e) {
    toast(teslimHataMesaji(e, "Teslim geri alınamadı"), true);
    await loadQueue();
  }
}
// ---------------- Teslim alınacaklar (istatistik_teslim_sema.sql) ----------------
// "Teslim bekliyor": tamamlanalı teslim_kayit_yok_gun'den (varsayılan 7) az;
// daha eskiler "Teslim kaydı yok (7+ gün)" — ayrı sayılır, yine teslim alınabilir.
const teslimKayitYokGun = () => { const n = Number(AYARLAR.teslim_kayit_yok_gun); return Number.isInteger(n) && n >= 1 ? n : 7; };
const teslimKayitYok = (r) => teslimBekliyor(r) && Boolean(r.tamamlandi_at)
  && Date.now() - new Date(r.tamamlandi_at).getTime() >= teslimKayitYokGun() * 86400000;
let teslimAlt = "yeni"; // "Teslim bekleyen" sekmesinde: "yeni" (< N gün) | "eski" (N+ gün)
// Kişinin kendi (istemi giren ya da adına istenen) teslim bekleyen kalemleri.
const benimTeslim = (r) => Boolean(session) && teslimBekliyor(r)
  && (r.istem_yapan_id === session.id || r.uzman_id === session.id) && canTeslimAl(r);
const teslimSeridiVar = () => Boolean(session) && yetki("teslim_al") && teslimAktif();
// performans2_sema.sql: kuyruk 7+ günlük teslimsizleri getirmez. Sayılar
// teslim_sayilari()'ndan (hafif), liste istek üzerine teslim_listesi()'nden
// (__tsEski işaretli satırlar; yalnız "7+ gün" görünümlerinde).
let teslimSunucu = null;      // { yeni, eski, gec } ya da null (fonksiyon yok / yüklenmedi)
let teslimEskiYuklu = false;  // 7+ gün listesi rows'a eklendi mi
let teslimEskiYukleniyor = null;
let teslimSayiZaman = null;
function teslimSayiTazele(hemen = false) {
  if (!session || !teslimSeridiVar()) return;
  clearTimeout(teslimSayiZaman);
  teslimSayiZaman = setTimeout(async () => {
    try {
      const o = await Api.teslimSayilari();
      teslimSunucu = o && typeof o.eski === "number" ? o : null;
    } catch (e) { return; }
    teslimArayuzuGuncelle();
    if (currentPage === "kuyruk" && teslimSekmesiAcik()) renderDurumSekmeleri();
    if ($("#tsPanel")) teslimPanelCiz();
  }, hemen ? 0 : 800);
}
// 7+ gün sayısı: sunucudan (yoksa yüklü satırlardan).
const teslimEskiSayi = (o) => (teslimSunucu && !teslimEskiYuklu ? teslimSunucu.eski : o.eski.length);
async function teslimEskiYukle() {
  if (teslimEskiYukleniyor) return teslimEskiYukleniyor;
  teslimEskiYukleniyor = (async () => {
    try {
      const l = await Api.teslimListesiGetir("eski", 1000);
      if (!Array.isArray(l)) return false; // eski veritabanı: zaten kuyrukta
      const ids = new Set(rows.map((x) => x.kalem_id));
      rows = rows.filter((x) => !x.__tsEski).concat(l.filter((x) => !ids.has(x.kalem_id) || rows.find((y) => y.kalem_id === x.kalem_id)?.__tsEski).map((x) => ({ ...x, __tsEski: true }))).sort(kuyrukSirasi);
      teslimEskiYuklu = true;
      if (l.toplam > l.length) toast(`İlk ${l.length} kalem gösteriliyor (toplam ${l.toplam})`);
      return true;
    } catch (e) {
      toast("Eski teslim bekleyenler yüklenemedi", true);
      return false;
    } finally { teslimEskiYukleniyor = null; }
  })();
  return teslimEskiYukleniyor;
}
const teslimEskiGorunumu = () => (teslimSekmesiAcik() && teslimAlt === "eski") || Boolean($("#tsPanel") && tsEskiDahil);
function teslimOzet(liste = rows) {
  const l = liste.filter(benimTeslim);
  const yeni = l.filter((r) => !teslimKayitYok(r));
  return { yeni, eski: l.filter(teslimKayitYok), gec: yeni.filter(teslimGecikti) };
}
// Menü rozeti (İş Kuyruğu) + kuyruktaki şerit; her tablo çiziminde.
function teslimArayuzuGuncelle() {
  const var_ = teslimSeridiVar();
  const o = var_ ? teslimOzet() : { yeni: [], eski: [], gec: [] };
  const rozet = $("#tsNavSay");
  if (rozet) {
    rozet.hidden = !o.yeni.length;
    rozet.textContent = o.yeni.length > 99 ? "99+" : String(o.yeni.length);
    rozet.classList.toggle("gec", o.gec.length > 0);
    rozet.title = o.yeni.length ? `${o.yeni.length} kalem teslim alınmayı bekliyor${o.gec.length ? ` — ${o.gec.length} kalem ${teslimEsikSaat()} saati geçti` : ""}` : "";
  }
  const el = $("#teslimSerit");
  if (!el) return;
  const goster = var_ && caseView === null && (o.yeni.length || teslimEskiSayi(o));
  el.classList.toggle("hidden", !goster);
  if (!goster) return;
  const vaka = new Set(o.yeni.map((r) => patNorm(r.patoloji_no))).size;
  el.classList.toggle("gec", o.gec.length > 0);
  const eskiN = teslimEskiSayi(o);
  el.innerHTML = `<button type="button" class="ts-ac" data-ts-ac>
      <span class="ts-ikon" aria-hidden="true">📥</span>
      <span><b>Teslim alınacaklar (${o.yeni.length})</b>${o.yeni.length ? ` · ${vaka} vaka` : ""}${o.gec.length ? ` · <span class="ts-gec">${o.gec.length} kalem ${teslimEsikSaat()} saati geçti</span>` : ""}${eskiN ? ` <span class="ts-eski">+${eskiN} teslim kaydı yok (${teslimKayitYokGun()}+ gün)</span>` : ""}</span>
      <span class="ts-git">Aç →</span></button>`;
}
// Günde bir kez (bu tarayıcıda, kullanıcı başına), yalnız gecikmiş kalem varsa.
const teslimHatirlatmaKey = () => "istem_teslim_hatirlatma:" + (session ? session.id : "");
function teslimHatirlatmaKontrol() {
  const el = $("#teslimHatirlatma");
  if (!el || !teslimSeridiVar() || currentPage !== "kuyruk") return;
  const bugun = new Date().toLocaleDateString("sv-SE");
  try { if (localStorage.getItem(teslimHatirlatmaKey()) === bugun) return; } catch (e) { /* yine de göster */ }
  const { gec } = teslimOzet();
  if (!gec.length) return;
  try { localStorage.setItem(teslimHatirlatmaKey(), bugun); } catch (e) { /* bu oturumda bir kez */ }
  el.innerHTML = `<span>Lamlar size ulaştıysa işaretlemeyi unutmayın: <b>${gec.length}</b> kalem tamamlanalı ${teslimEsikSaat()} saatten uzun süredir teslim bekliyor.</span><button type="button" class="linkbtn" data-th-goster>Göster</button><button type="button" class="eh-x" data-th-kapat aria-label="Kapat">×</button>`;
  el.classList.remove("hidden");
}

// ---- Panel: vaka bazında teslim ----
let tsEskiDahil = false;
let tsVaka = null;          // barkod / elle girilen patoloji no (o vakaya süzülür)
let tsAramaSatirlari = [];  // vaka kuyrukta yüklü değilse sunucu aramasından gelenler
const tsSecili = new Set(); // seçili vakalar (patNorm)
const tsSure = (iso) => { const sa = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000); return sa < 48 ? `${Math.max(0, sa)} sa` : `${Math.floor(sa / 24)} gün`; };
function teslimPanelAc(vaka = null) {
  if (!teslimSeridiVar()) return;
  tsVaka = vaka; tsAramaSatirlari = []; tsSecili.clear();
  let ov = $("#tsPanel");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "tsPanel";
    ov.className = "dy-ov ts-ov";
    document.body.appendChild(ov);
    ov.addEventListener("click", teslimPanelTik);
    ov.addEventListener("change", (e) => {
      if (e.target.matches("[data-ts-sec]")) { const k = e.target.dataset.tsSec; if (e.target.checked) tsSecili.add(k); else tsSecili.delete(k); teslimPanelAltCiz(); }
      if (e.target.id === "tsEski") {
        tsEskiDahil = e.target.checked;
        if (tsEskiDahil && !teslimEskiYuklu) { e.target.disabled = true; teslimEskiYukle().then(() => teslimPanelCiz()); }
        else teslimPanelCiz();
      }
    });
    ov.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); teslimPanelKapat(); }
      if (e.key === "Enter" && e.target.id === "tsPat") { e.preventDefault(); teslimVakaBul(e.target.value); }
    });
  }
  ov.innerHTML = `<div class="dy-panel ts-panel" role="dialog" aria-modal="true" aria-labelledby="tsBaslik">
      <div class="dy-panel-bas"><h2 id="tsBaslik">Teslim alınacaklar</h2><button class="rx" type="button" data-ts-kapat title="Kapat" aria-label="Kapat">×</button></div>
      <div class="ts-ara">
        <input class="finput" id="tsPat" placeholder="Patoloji no yazın ya da okutun" autocomplete="off" inputmode="text" aria-label="Patoloji no">
        <button type="button" class="btn-ghost btn-sm" data-ts-bul>Bul</button>
        <button type="button" class="btn-ghost btn-sm" data-ts-tara title="DataMatrix barkodunu okut">${TARA_IKON} Okut</button>
      </div>
      <div class="ts-govde" id="tsGovde"></div>
      <div class="ts-alt" id="tsAlt"></div>
    </div>`;
  ov.classList.remove("hidden");
  teslimPanelCiz();
  setTimeout(() => $("#tsPat")?.focus(), 30);
}
function teslimPanelKapat() { const ov = $("#tsPanel"); if (ov) ov.remove(); tsSecili.clear(); }
function tsVakalar() {
  const kaynak = tsVaka ? rows.concat(tsAramaSatirlari.filter((x) => !rows.some((r) => r.kalem_id === x.kalem_id))) : rows;
  const o = teslimOzet(kaynak);
  let l = tsEskiDahil || tsVaka ? o.yeni.concat(o.eski) : o.yeni;
  if (tsVaka) l = l.filter((r) => patTamEslesir(r, tsVaka));
  const m = new Map();
  l.forEach((r) => {
    const k = patNorm(r.patoloji_no);
    if (!m.has(k)) m.set(k, { k, pat: r.patoloji_no, kalemler: [] });
    m.get(k).kalemler.push(r);
  });
  const v = [...m.values()];
  v.forEach((x) => { x.enEski = x.kalemler.reduce((a, r) => (!a || r.tamamlandi_at < a ? r.tamamlandi_at : a), null); });
  return { vakalar: v.sort((a, b) => String(a.enEski).localeCompare(String(b.enEski))), ozet: o };
}
function teslimPanelCiz() {
  const g = $("#tsGovde"); if (!g) return;
  const { vakalar, ozet } = tsVakalar();
  [...tsSecili].forEach((k) => { if (!vakalar.some((v) => v.k === k)) tsSecili.delete(k); });
  const kalemHTML = (r) => `<span class="ts-test${teslimKayitYok(r) ? " eski" : teslimGecikti(r) ? " gec" : ""}" title="Tamamlandı: ${esc(formatDateFull(r.tamamlandi_at))}">${esc(r.test_adi)}${r.blok_no ? ` <small>${esc(r.blok_no)}</small>` : ""}</span>`;
  let ust = "";
  if (tsVaka) {
    ust = `<div class="ts-bilgi">“${esc(tsVaka)}” vakası${vakalar.length ? "" : " — "}${vakalar.length ? "" : (tsVakaNot || "sizin teslim alacağınız kalem yok.")} <button type="button" class="linkbtn" data-ts-tumu>Tüm listeye dön</button></div>`;
  } else if (teslimEskiSayi(ozet)) {
    ust = `<label class="ilsk-anahtar ts-eski-kutu"><input type="checkbox" id="tsEski" ${tsEskiDahil ? "checked" : ""}> Teslim kaydı yok (${teslimKayitYokGun()}+ gün) olanları da göster (${teslimEskiSayi(ozet)})</label>`;
  }
  g.innerHTML = ust + (vakalar.length ? `<ul class="ts-liste">${vakalar.map((v) => `<li class="ts-vaka">
      <label class="ts-sec"><input type="checkbox" data-ts-sec="${esc(v.k)}" ${tsSecili.has(v.k) ? "checked" : ""} aria-label="${esc(v.pat)} vakasını seç"></label>
      <div class="ts-vaka-ic">
        <div class="ts-vaka-bas"><b class="ts-pat">${esc(v.pat)}</b><span class="ts-zaman">tamamlanalı ${tsSure(v.enEski)}</span>${v.kalemler.some(teslimGecikti) ? `<span class="badge-gec">${teslimEsikSaat()}+ sa</span>` : ""}${v.kalemler.some(teslimKayitYok) ? `<span class="ts-eski-rozet">${teslimKayitYokGun()}+ gün</span>` : ""}</div>
        <div class="ts-testler">${v.kalemler.map(kalemHTML).join("")}</div>
      </div>
      <button type="button" class="btn-ghost btn-sm ts-hepsi" data-ts-vaka="${esc(v.k)}">Bu vakanın hepsini teslim aldım${v.kalemler.length > 1 ? ` (${v.kalemler.length})` : ""}</button>
    </li>`).join("")}</ul>`
    : !tsVaka ? `<div class="dy-bos">Teslim alınacak kaleminiz yok.${teslimEskiSayi(ozet) && !tsEskiDahil ? ` (${teslimEskiSayi(ozet)} eski kalem gizli)` : ""}</div>` : "");
  teslimPanelAltCiz();
}
let tsVakaNot = "";
function teslimPanelAltCiz() {
  const a = $("#tsAlt"); if (!a) return;
  const { vakalar } = tsVakalar();
  const sec = vakalar.filter((v) => tsSecili.has(v.k));
  const n = sec.reduce((t, v) => t + v.kalemler.length, 0);
  a.innerHTML = `<button type="button" class="btn-ghost btn-sm" data-ts-hepsini-sec ${vakalar.length ? "" : "disabled"}>${vakalar.length && vakalar.every((v) => tsSecili.has(v.k)) ? "Seçimi kaldır" : "Tümünü seç"}</button>
    <span class="grow"></span>
    <button type="button" class="btn-ghost" data-ts-kapat>Kapat</button>
    <button type="button" class="btn-primary" data-ts-secilenler ${n ? "" : "disabled"}>Seçilenleri teslim al${n ? ` (${sec.length} vaka, ${n} kalem)` : ""}</button>`;
}
async function teslimVakaBul(v) {
  const q = String(v || "").trim();
  if (!q) { tsVaka = null; tsVakaNot = ""; teslimPanelCiz(); return; }
  tsVaka = q; tsVakaNot = ""; tsSecili.clear();
  if (!rows.some((r) => patTamEslesir(r, q)) && typeof Api.kuyrukAra === "function") {
    $("#tsGovde").innerHTML = `<div class="dy-bos">Aranıyor…</div>`;
    try { tsAramaSatirlari = (await Api.kuyrukAra(q)) || []; } catch (e) { tsAramaSatirlari = []; }
  }
  const tumu = rows.concat(tsAramaSatirlari).filter((r) => patTamEslesir(r, q));
  if (!tumu.length) tsVakaNot = "bulunamadı.";
  else if (!tumu.some(teslimBekliyor)) tsVakaNot = "teslim bekleyen kalemi yok.";
  else if (!tumu.some(benimTeslim)) tsVakaNot = "teslim bekleyen kalemleri var ama sizin istediğiniz ya da adınıza istenen değil.";
  const { vakalar } = tsVakalar();
  if (vakalar.length === 1) tsSecili.add(vakalar[0].k);
  teslimPanelCiz();
}
async function teslimKalemleriAl(kalemler) {
  if (!kalemler.length) return;
  const btns = $$("#tsPanel button"); btns.forEach((b) => { b.disabled = true; });
  try {
    const r = await Api.teslimAlToplu(kalemler.map((x) => x.kalem_id));
    toast(`${r.teslim} kalem teslim alındı${r.atlanan ? ` · ${r.atlanan} kalem atlandı (uygun değil ya da zaten alınmış)` : ""}${r.hata ? ` · ${r.hata} başarısız` : ""}`, r.teslim === 0);
  } catch (e) {
    toast(teslimHataMesaji(e, "Teslim alınamadı"), true);
  }
  tsAramaSatirlari = [];
  const alinan = new Set(kalemler.map((x) => x.kalem_id));
  rows = rows.filter((x) => !(x.__tsEski && alinan.has(x.kalem_id)));
  await loadQueue();
  teslimSayiTazele(true);
  if ($("#tsPanel")) { tsSecili.clear(); teslimPanelCiz(); }
}
function teslimPanelTik(e) {
  const ov = $("#tsPanel");
  if (e.target === ov || e.target.closest("[data-ts-kapat]")) { teslimPanelKapat(); return; }
  if (e.target.closest("[data-ts-bul]")) { teslimVakaBul($("#tsPat").value); return; }
  if (e.target.closest("[data-ts-tumu]")) { $("#tsPat").value = ""; teslimVakaBul(""); return; }
  if (e.target.closest("[data-ts-tara]")) {
    if (!window.BarkodOkuyucu) { toast("Barkod okuyucu yüklenemedi — patoloji no'yu elle yazın", true); return; }
    BarkodOkuyucu.ac({
      baslik: "Barkodu okut — teslim alınacak vaka",
      onSonuc: (v) => { $("#tsPat").value = v; teslimVakaBul(v); toast(`Barkod okundu: ${v}`); },
      onElle: () => { const i = $("#tsPat"); if (i) { i.focus(); i.select(); } },
    });
    return;
  }
  const hs = e.target.closest("[data-ts-hepsini-sec]");
  if (hs) { const { vakalar } = tsVakalar(); const hepsi = vakalar.every((v) => tsSecili.has(v.k)); vakalar.forEach((v) => (hepsi ? tsSecili.delete(v.k) : tsSecili.add(v.k))); teslimPanelCiz(); return; }
  const vb = e.target.closest("[data-ts-vaka]");
  if (vb) { const v = tsVakalar().vakalar.find((x) => x.k === vb.dataset.tsVaka); if (v) teslimKalemleriAl(v.kalemler); return; }
  if (e.target.closest("[data-ts-secilenler]")) {
    const sec = tsVakalar().vakalar.filter((v) => tsSecili.has(v.k));
    teslimKalemleriAl(sec.flatMap((v) => v.kalemler));
  }
}

// Toplu "Teslim al" — yalnız uygun kalemler (Tamamlandı, takipte, alınmamış,
// yetkili); tek tek gönderilir (biri reddedilse diğerleri sürer), sonunda özet.
async function bulkTeslim() {
  const secili = rows.filter((r) => bulkSelected.has(r.kalem_id));
  const say = { tamamlanmamis: 0, zaten: 0, takipDisi: 0, yetkisiz: 0 };
  const targets = [];
  secili.forEach((r) => {
    if (r.durum !== "tamamlandi") say.tamamlanmamis++;
    else if (r.teslim_at) say.zaten++;
    else if (!r.teslim_takipte) say.takipDisi++;
    else if (!canTeslimAl(r)) say.yetkisiz++;
    else targets.push(r);
  });
  const atlananlar = [
    say.tamamlanmamis && `${say.tamamlanmamis} tamamlanmamış`,
    say.zaten && `${say.zaten} zaten teslim alınmış`,
    say.takipDisi && `${say.takipDisi} takip öncesi`,
    say.yetkisiz && `${say.yetkisiz} yetkiniz yok`,
  ].filter(Boolean).join(", ");
  if (!targets.length) { toast(`Teslim alınacak uygun kalem yok${atlananlar ? ` (${atlananlar})` : ""}`, true); return; }
  let ok = 0, fail = 0;
  try {
    const r = await Api.teslimAlToplu(targets.map((x) => x.kalem_id)); // tek istek
    ok = r.teslim; fail = r.atlanan + r.hata;
  } catch (e) { fail = targets.length; }
  clearBulkSelection();
  await loadQueue();
  toast(`${ok} kalem teslim alındı${atlananlar ? ` · atlanan: ${atlananlar}` : ""}${fail ? ` · ${fail} başarısız` : ""}`, ok === 0 && fail > 0);
}

// İsteyen / Uzman Adına: kısaltma varsa o (tam ad ipucu), yoksa tam ad.
// tfKey verilirse metin tıklanabilir: o kişiye göre TAM eşleşme filtresi.
function kisiTd(ad, kisa, tfKey, ek = "") {
  if (!ad || ad === "—") return `<td class="c-kisi">—${ek}</td>`;
  const metin = tfKey
    ? `<span class="tf" data-tf="${tfKey}" data-v="${esc(ad)}">${esc(kisa || ad)}</span>`
    : esc(kisa || ad);
  return `<td class="c-kisi${kisa ? " kisa" : ""}" title="${esc(ad)}">${metin}${ek}</td>`;
}

// İstemin notları (istem_notlari, en yeniden eskiye). Görünüm eskiyse
// (ek_ozellikler_sema.sql henüz çalışmadıysa) tekil not_metni'ne düşer.
// Patoloji no yanındaki küçük öğeler (öncelik rozeti, 💬, yazıcı ikonu) tek
// grupta, aralarında 4 px; dar ekranda grup patoloji no'nun altına inebilir.
function patEkHTML(...parcalar) {
  const ic = parcalar.filter(Boolean).join("");
  return ic ? `<span class="pat-ek">${ic}</span>` : "";
}
// Patoloji no iki satır: ilk boşluğa kadarki kısım üstte (normal), kalanı
// altında küçük gri ("20423/26 (dm no 17281/26)" → "20423/26" /
// "(dm no 17281/26)"). Sütun genişliğini yalnız ilk kısım belirler (.pat-alt
// genişliğe katılmaz). Arama, filtre, kopyalama, Excel ve çıktılar TAM değeri
// kullanır; kayıtlara dokunulmaz. Konsültasyon no (kons_eski_sema.sql) aynı
// biçimde "Kons: 17281/26" satırı olarak.
function patParcala(v) {
  const t = String(v == null ? "" : v).trim();
  const m = t.match(/^(\S+)\s+(\S[\s\S]*)$/);
  return m ? [m[1], m[2]] : [t, ""];
}
function patBasHTML(v) {
  const tam = String(v == null ? "" : v).trim();
  const [bas, kalan] = patParcala(tam);
  return `<span class="pat-no" data-pat="${esc(tam)}"${kalan ? ` title="${esc(tam)}"` : ""}>${esc(bas)}</span>`;
}
function patAltHTML(pat, kons, konsEk = "") {
  const kalan = patParcala(pat)[1];
  return (kalan ? `<span class="pat-alt">${esc(kalan)}</span>` : "")
    + (kons ? `<span class="pat-alt pat-kons">Kons: ${esc(kons)}${konsEk}</span>` : "");
}
// Blok satırları (kesit / arşiv): bloğun konsültasyon no'su (ilk dolu kalem).
const blokKons = (items) => (items.find((r) => r.kons_no) || {}).kons_no || null;
// Çıktılarda patoloji no altına: "Kons: 17281/26"
const konsNot = (k) => (k ? `<div class="yl-kons">Kons: ${esc(k)}</div>` : "");
// Blok hücresi en fazla ~10 karakter: daha uzun değer ilk öğeler + "+7"
// rozeti ("Yp1 yp12 +7"); tek uzun öğe kısaltılıp "…". Rozete dokununca /
// üzerine gelince tam değer balonda (blokBalonAc). Arama, filtre, detay ve
// çıktılar tam değeri kullanır.
const BLOK_HUCRE = 10;
function blokKisaHTML(v) {
  const tam = String(v == null ? "" : v).trim();
  if (!tam) return "—";
  if (tam.length <= BLOK_HUCRE) return esc(tam);
  const p = blokParcala(tam);
  const goster = [];
  let uzunluk = 0;
  for (const x of p) {
    const ek = (goster.length ? 1 : 0) + x.length;
    if (goster.length >= 2 || (goster.length && uzunluk + ek > BLOK_HUCRE)) break;
    goster.push(x);
    uzunluk += ek;
  }
  const kalan = p.length - goster.length;
  let metin = goster.join(" ");
  if (metin.length > BLOK_HUCRE) metin = metin.slice(0, BLOK_HUCRE - 1);
  const rozet = kalan > 0 ? `+${kalan}` : "…";
  return `<span class="blok-kisa">${esc(metin)}</span><button type="button" class="blok-daha" data-blok-ac data-blok-tam="${esc(tam)}" aria-label="Tüm bloklar: ${esc(tam)}" aria-haspopup="dialog">${rozet}</button>`;
}
// Tarih hücresi: geniş ekranda "06.11.2026 13:22", dar ekranda (CSS) "06.11 13:22".
const tarihHucre = (iso) => (iso ? `<span class="t-uzun">${formatDateFull(iso)}</span><span class="t-kisa">${kisaTarih(iso)}</span>` : "");
// Patoloji no yanında: "Ç.ACİL" / "ACİL" — yazı olarak (renge dayanmadan
// okunur); tam ad üzerine gelince ya da dokununca.
function oncelikRozeti(o) {
  if (o !== "stat" && o !== "acil") return "";
  return `<span class="onc-rozet onc-${o}" title="${PRIO[o][1]}" data-ipucu="${PRIO[o][1]}">${PRIO_BUYUK[o]}</span>`;
}
// Notu olan kalemde patoloji no yanında 💬 + sayı; dokununca / üzerine
// gelince son notu gösteren balon (notBalonAc).
function notIkonHTML(r) {
  const { sayi } = notOzeti(r);
  if (!sayi) return "";
  return `<button type="button" class="not-ikon" data-not-ac="${r.kalem_id}" aria-label="${sayi} not — son notu göster" aria-haspopup="dialog"><span aria-hidden="true">💬</span>${sayi}</button>`;
}
let notBalonTimer = null;
// Balon (not / blok): data-not-ac ya da data-blok-ac taşıyan öğeye göre.
const BALON_SEC = "[data-not-ac], [data-blok-ac]";
function balonAc(el, sabit) { if (el.hasAttribute("data-blok-ac")) blokBalonAc(el, sabit); else notBalonAc(el, sabit); }
function balonKimlik(el) { return el.hasAttribute("data-blok-ac") ? "blok:" + el.dataset.blokTam : el.dataset.notAc; }
function blokBalonAc(el, sabit) {
  const tam = el.dataset.blokTam || "";
  const p = blokParcala(tam);
  const b = balonHazirla();
  b.innerHTML = `<div class="nb-baslik">Bloklar · ${p.length}</div><div class="nb-metin nb-bloklar">${p.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`;
  balonGoster(b, el, balonKimlik(el), sabit);
}
function notBalonAc(btn, sabit) {
  const r = rows.find((x) => x.kalem_id === btn.dataset.notAc);
  const { sayi, son } = r ? notOzeti(r) : { sayi: 0, son: null };
  if (!sayi || !son) return;
  const b = balonHazirla();
  const kim = son.kisaltma || (son.yazan ? initials(son.yazan) : "");
  b.innerHTML = `<div class="nb-metin">${esc(son.metin)}</div>
    <div class="nb-alt">${kim ? `<b title="${esc(son.yazan || "")}">${esc(kim)}</b>` : ""}${son.zaman ? `<span>${kisaTarih(son.zaman)}</span>` : ""}${sayi > 1 ? `<span class="nb-daha">+${sayi - 1} not daha</span>` : ""}</div>
    <button type="button" class="linkbtn nb-detay" data-nb-detay="${r.kalem_id}">Detay panelinde aç →</button>`;
  balonGoster(b, btn, balonKimlik(btn), sabit);
}
function balonHazirla() {
  clearTimeout(notBalonTimer);
  let b = $("#notBalon");
  if (!b) {
    b = document.createElement("div");
    b.id = "notBalon";
    b.className = "not-balon";
    b.setAttribute("role", "dialog");
    b.setAttribute("aria-label", "Son not");
    document.body.appendChild(b);
    b.addEventListener("pointerenter", () => clearTimeout(notBalonTimer));
    b.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !b.dataset.sabit) notBalonKapatGecikmeli(); });
    b.addEventListener("click", (e) => {
      const d = e.target.closest("[data-nb-detay]");
      if (!d) return;
      const k = rows.find((x) => x.kalem_id === d.dataset.nbDetay);
      notBalonKapat();
      if (k) showDetail(k);
    });
  }
  return b;
}
function balonGoster(b, btn, kimlik, sabit) {
  b.dataset.kalem = kimlik;
  b.setAttribute("aria-label", kimlik.startsWith("blok:") ? "Tüm bloklar" : "Son not");
  b.dataset.sabit = sabit ? "1" : "";
  b.dataset.acilis = String(Date.now());
  b.hidden = false;
  const ir = btn.getBoundingClientRect(), bw = b.offsetWidth, bh = b.offsetHeight;
  b.style.left = `${Math.max(8, Math.min(ir.left, window.innerWidth - bw - 8))}px`;
  b.style.top = `${ir.bottom + bh + 8 > window.innerHeight ? Math.max(8, ir.top - bh - 6) : ir.bottom + 6}px`;
}
function notBalonKapat() { clearTimeout(notBalonTimer); const b = $("#notBalon"); if (b) b.hidden = true; }
function notBalonKapatGecikmeli() { clearTimeout(notBalonTimer); notBalonTimer = setTimeout(notBalonKapat, 250); }
// Dışarı tıklama, Esc, kaydırma, pencere boyutu → balon kapanır.
// Yakalama aşamasında: satır işleyicileri olayı durdursa da dışarı dokunuş balonu kapatır.
document.addEventListener("pointerdown", (e) => {
  const b = $("#notBalon");
  if (b && !b.hidden && !b.contains(e.target) && !(e.target.closest && e.target.closest(BALON_SEC))) notBalonKapat();
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") notBalonKapat(); });
// (Açılıştan hemen sonraki kaydırma — dokunulan ikonun görünür alana alınması — sayılmaz.)
document.addEventListener("scroll", (e) => {
  const b = $("#notBalon");
  if (b && !b.hidden && !b.contains(e.target) && Date.now() - Number(b.dataset.acilis || 0) > 400) notBalonKapat();
}, true);
window.addEventListener("resize", () => notBalonKapat());

function notlarOf(r) {
  if (Array.isArray(r.notlar)) return r.notlar.map((n) => (n && /STAT/.test(n.metin || "") ? { ...n, metin: oncelikNotMetni(n.metin) } : n));
  return r.not_metni ? [{ metin: r.not_metni }] : [];
}
// Liste için yeter: not sayısı + en yeni not. İnce listede (performans_sema.sql)
// not_sayisi + son_not; tam satırda notlar dizisinden.
function notOzeti(r) {
  if (!r) return { sayi: 0, son: null };
  if (Array.isArray(r.notlar)) { const n = notlarOf(r); return { sayi: n.length, son: n[0] || null }; }
  if (typeof r.not_sayisi === "number") {
    const son = r.son_not ? { ...r.son_not, metin: oncelikNotMetni(r.son_not.metin) } : null;
    return { sayi: r.not_sayisi, son };
  }
  return r.not_metni ? { sayi: 1, son: { metin: r.not_metni } } : { sayi: 0, son: null };
}
// Tabloda: en yeni not TAM metin (teknisyene talimat — fareyle üzerine
// gelmeye bağlı kalmasın) + yazanın kısaltması + "+N not".
function notHucre(r) {
  const o = notOzeti(r);
  if (!o.sayi || !o.son) return "";
  const n = { length: o.sayi };
  const son = o.son;
  const kim = son.yazan
    ? `<span class="note-by" title="${esc(son.yazan)} · ${esc(formatDateFull(son.zaman))}">${esc(son.kisaltma || initials(son.yazan))}</span>`
    : "";
  const fazla = n.length > 1 ? `<span class="note-more" title="Toplam ${n.length} not — tümü detay panelinde">+${n.length - 1} not</span>` : "";
  return `<span class="note-txt">${kim}${esc(son.metin)}${fazla}</span>`;
}

function updateCounts() {
  gecImza = gecikmisImzasi();
  const totalEl = $("#totalN"); if (!totalEl) return;
  // Sayaçlar görünen kapsamı yansıtır: gizli eski Tamamlandı'lar sayılmaz.
  // Başlık altı: kapsamdaki istek sayısı; Kesit ekranında kesilecek blok sayısı.
  if (arsivEkraniMi()) {
    const b = arsivBloklari().filter((x) => !x.cikarildi);
    $("#qSub").innerHTML = `<b id="totalN">${b.length}</b> blok çıkarılacak · ${b.reduce((n, x) => n + x.kalemler.length, 0)} kalem`;
  } else if (kesitEkraniMi()) {
    const b = kesitBloklari().filter((x) => x.kesilecek.length);
    $("#qSub").innerHTML = `<b id="totalN">${b.length}</b> blok kesilecek · ${b.reduce((n, x) => n + x.kesilecek.length, 0)} kalem`;
  } else {
    $("#qSub").innerHTML = `<b id="totalN">${rows.filter((r) => !eskiGizli(r) && kapsamaUyar(r)).length}</b> istek · ${esc(kapsamEtiketi())}`;
  }
  renderDurumSekmeleri();

  // Tamamlanan penceresi: seçici + pencere dışında kalan sayısı ("nereye gitti" kalmasın).
  const kutu = $("#tamKutu");
  if (kutu) {
    kutu.classList.toggle("hidden", caseView !== null || kesitEkraniMi() || arsivEkraniMi());
    const sec = $("#tamGun"); if (sec && sec.value !== String(tamamlananGun)) sec.value = String(tamamlananGun);
    const sayac = $("#eskiSayac");
    sayac.textContent = tamamlananGun && gizliEskiSayisi ? `${gizliEskiSayisi} daha eski` : "";
    sayac.title = tamamlananGun && gizliEskiSayisi
      ? `Son ${tamamlananGun} günden önce tamamlanmış ${gizliEskiSayisi} kayıt yüklenmedi — "Tümü"nü seçin ya da patoloji no ile vakayı açın` : "";
  }
  // Arama yapılıyor ve pencere dışında kayıt varsa: aranan şey orada olabilir.
  // "Tümünü göster" o an sınırsız yükler (aranan en eskilerden olabilir).
  const ip = $("#eskiIpucu");
  if (ip) {
    const aramada = caseView === null && !kesitEkraniMi() && !arsivEkraniMi() && !aramaSonucQ && Boolean(searchQ || colFilters.pat || colFilters.blok);
    const pencereDisi = aramada && tamamlananGun > 0 && gizliEskiSayisi > 0;
    const limitte = aramada && !pencereDisi && dahaEskiVar;
    ip.classList.toggle("hidden", !pencereDisi && !limitte);
    ip.innerHTML = pencereDisi
      ? `Aradığın burada yoksa: son ${tamamlananGun} günden önce tamamlanmış <b>${gizliEskiSayisi}</b> kayıt yüklenmedi. <button class="linkbtn" data-eski-goster>Tümünü göster</button>`
      : limitte ? `Aradığın burada yoksa: daha eski tamamlanan kayıtlar henüz yüklenmedi. <button class="linkbtn" data-eski-goster>Hepsini yükle</button>`
      : "";
  }
  const an = $("#aramaNot");
  if (an) an.classList.toggle("hidden", !(aramaSonucQ && aramaSonucQ === searchQ.trim() && caseView === null));
  // Pencerede TAMAMLANAN_LIMIT'ten fazla tamamlanan varsa: "Daha eskileri yükle".
  const de = $("#dahaEski");
  if (de) {
    de.classList.toggle("hidden", !(dahaEskiVar && caseView === null && !kesitEkraniMi() && !arsivEkraniMi()));
    const b = $("#dahaEskiBtn");
    if (b) {
      b.disabled = false;
      b.textContent = `Daha eskileri yükle (+${TAMAMLANAN_LIMIT} tamamlanan${tamamlananGun ? `, son ${tamamlananGun} gün` : ""})`;
    }
  }
}

async function advance(kalemId, toDurum) {
  try {
    await Api.advanceDurum(kalemId, toDurum, session.id);
    await loadQueue();
  } catch (e) {
    toast("Durum güncellenemedi", true);
  }
}

// Durum geri alma — Tamamlandı→Cihazda, Cihazda→Bekleyen. Api.advanceDurum
// yön bağımsız (sadece durum günceller + istem_log'a satır düşer), bu yüzden
// aynı fonksiyon yeniden kullanılıyor; burada eklenen tek şey onay diyaloğu.
const REVERT_TO = { cihazda: "bekleyen", tamamlandi: "cihazda" };
async function revertDurum(r) {
  const fromDurum = r.durum, toDurum = REVERT_TO[fromDurum];
  if (!toDurum || !canRevert(r)) return;
  if (!confirm(`↺ Geri Al: "${PILL[fromDurum][1]}" → "${PILL[toDurum][1]}"\n\nOnaylıyor musun?`)) return;
  try {
    await Api.advanceDurum(r.kalem_id, toDurum, session.id);
    toast(`"${PILL[fromDurum][1]}" durumu geri alındı`);
    await loadQueue();
  } catch (e) {
    toast(e && e.code === "42501" ? "Bu kalemin durumunu geri alma yetkin yok" : "Durum geri alınamadı", true);
  }
}

// ================================================================
// KAPSAM ÇİPLERİ + DURUM SEKMELERİ
// ================================================================
const benimEkip = () => (session && session.ekip) || null;
const ekipGruplari = (ekip) => Object.values(GRUP_BILGI).filter((g) => g.ekip === ekip).map((g) => g.kod);
// Arşiv ekibinin kendi test grubu yok — "Ekibim"i arşiv ekranıdır.
// "Ekibim" görünümündeki gruplar: Ayarlar > Yetkiler > Ana sayfa grupları
// (ekip_gruplari); kurulmadıysa grubun kendi ekibi. Grup çipleri ve bildirim
// tercihleri bundan etkilenmez.
const ekibimGruplari = () => (ANA_GRUPLAR ? ANA_GRUPLAR.filter((k) => GRUP_BILGI[k]) : ekipGruplari(benimEkip()));
const arsivEkibi = () => benimEkip() === "arsiv" && yetki("s_arsiv");
// Arşiv ekibinde olmayıp Arşiv sayfası yetkisi verilenlere ayrı "Arşiv" çipi.
const arsivCipiVar = () => Boolean(YETKI) && yetki("s_arsiv") && benimEkip() !== "arsiv";
const arsivKapsami = () => kapsam === "arsiv" || (kapsam === "ekibim" && arsivEkibi());
const ekibimVar = () => Boolean(benimEkip() && (arsivEkibi() || ekibimGruplari().length));
// Uzman/asistan: Benim İsteklerim · teknisyen: Ekibim (ekibi yoksa Tümü) ·
// yönetici: Tümü. Kesit ekibinde "Ekibim" = Kesit ekranı.
function varsayilanKapsam() {
  if (!session || isAdmin()) return "tumu";
  if (arsivEkibi()) return "ekibim"; // rolü ne olursa olsun arşiv ekranı
  if (session.rol === "teknisyen") return ekibimVar() ? "ekibim" : "tumu";
  if (session.rol === "uzman" || session.rol === "asistan") return "benim";
  return "tumu";
}
function kesitEkraniMi() {
  if (caseView !== null || !session) return false;
  if (!yetki("s_kesit")) return false;
  if (kapsam === "ekibim") return benimEkip() === "kesit";
  if (kapsam.startsWith("g:")) return GRUP_BILGI[kapsam.slice(2)]?.ekip === "kesit";
  return false;
}
// Arşiv ekranı: arşiv ekibinin "Ekibim"i (blok bazlı arşiv listesi).
function arsivEkraniMi() {
  return caseView === null && Boolean(session) && arsivKapsami() && yetki("s_arsiv");
}
function kapsamaUyar(r) {
  if (!session) return true;
  if (kapsam === "benim") return r.istem_yapan_id === session.id || r.uzman_id === session.id;
  if (arsivKapsami()) return grupK(r.grup) || grupE(r.grup);
  if (kapsam === "ekibim") return ANA_GRUPLAR ? ANA_GRUPLAR.includes(r.grup) : GRUP_BILGI[r.grup]?.ekip === benimEkip();
  if (kapsam.startsWith("g:")) return r.grup === kapsam.slice(2);
  return true;
}
function kapsamEtiketi() {
  if (kapsam === "benim") return "Benim İsteklerim";
  if (kapsam === "ekibim") return `Ekibim · ${EKIP_AD[benimEkip()] || ""}`;
  if (kapsam === "arsiv") return "Arşiv";
  if (kapsam.startsWith("g:")) return TIP[kapsam.slice(2)] || kapsam.slice(2);
  return "Tümü";
}
// Teknisyen: "Benim İsteklerim" yok, "Ekibim" ilk sırada; ekibi atanmamışsa
// Tümü + "Ekibiniz atanmamış" uyarısı. Diğerleri: Benim İsteklerim · Ekibim · Tümü.
function renderKapsamlar() {
  const el = $("#kapsamlar"); if (!el) return;
  const teknisyen = Boolean(session && session.rol === "teknisyen");
  const cipler = [];
  if (!teknisyen) cipler.push(["benim", "Benim İsteklerim"]);
  if (ekibimVar()) cipler.push(["ekibim", `Ekibim · ${EKIP_AD[benimEkip()]}`]);
  if (arsivCipiVar()) cipler.push(["arsiv", "Arşiv"]);
  cipler.push(["tumu", "Tümü"]);
  const ayrac = cipler.length;
  GROUPS.forEach(([k, l]) => cipler.push(["g:" + k, l]));
  // grup pasifleşmiş / ekip değişmiş / teknisyene "benim" kalmış
  if (!cipler.some(([k]) => k === kapsam)) kapsam = teknisyen && ekibimVar() ? "ekibim" : "tumu";
  $("#ekipUyari")?.classList.toggle("hidden", !(teknisyen && !ekibimVar()));
  el.innerHTML = cipler.map(([k, l], i) => `${i === ayrac ? `<span class="kcip-ayrac" aria-hidden="true"></span>` : ""}<button class="kcip${kapsam === k ? " on" : ""}" data-kapsam="${k}" role="tab" aria-selected="${kapsam === k}">${esc(l)}</button>`).join("")
    + (iliskiliKapsamMi()
      ? `<label class="ilsk-anahtar" title="Aynı patoloji no + bloktaki (blok yoksa aynı vakanın bloksuz) diğer grupların tamamlanmamış kalemleri, ana kalemin altında gösterilir"><input type="checkbox" data-ilsk-toggle ${iliskiliTercih() ? "checked" : ""}> İlişkilileri göster</label>`
        + (iliskiliTercih() ? `<label class="ilsk-anahtar" title="Açıkken ilişkili satırlar da seçilebilir ve kendi İşleme Al / Tamamla düğmeleri olur; tümünü seç ve vaka seçimi onları da kapsar. Sayaçlar yalnız ana grubu sayar."><input type="checkbox" data-ilsk-dahil ${iliskiliDahilTercih() ? "checked" : ""}> İlişkilileri dahil et</label>` : "")
      : "")
    + (!kesitEkraniMi() && !arsivEkraniMi() && caseView === null
      ? `<label class="ilsk-anahtar acil-anahtar" title="Açıkken Çok Acil ve Acil kalemler, seçili sıralamadan bağımsız olarak listenin başında (önce Çok Acil, sonra Acil)"><input type="checkbox" data-acil-ustte ${acilUstteTercih() ? "checked" : ""}> Acilleri üstte tut</label>`
      : "");
}

// ---------------- İlişkili kalemler (grup çipi / Ekibim) ----------------
// Ana kalemlerin (kapsam içindekilerin) aynı vaka + bloğundaki KAPSAM DIŞI,
// tamamlanmamış kalemleri. İstem kaydından bağımsız (farklı zamanda girilmiş
// istemler de); blok boşsa aynı vakanın bloksuz kalemleri birbirine ilişkili.
// "İlişkilileri dahil et" açıksa seçilebilir ve kendi aksiyonları vardır;
// sayaçlara hiçbir durumda girmez.
const ILSK_KEY = "istem_iliskili";
const ILSK_DAHIL_KEY = "istem_iliskili_dahil";
function iliskiliTercih() {
  try { return localStorage.getItem(ILSK_KEY) !== "0"; } catch (e) { return true; }
}
function iliskiliDahilTercih() {
  try { return localStorage.getItem(ILSK_DAHIL_KEY) !== "0"; } catch (e) { return true; }
}
const iliskiliKapsamMi = () => caseView === null && !arsivEkraniMi() && (kapsam === "ekibim" || kapsam.startsWith("g:"));
const iliskiliAktif = () => iliskiliKapsamMi() && iliskiliTercih();
const iliskiliDahil = () => iliskiliAktif() && iliskiliDahilTercih();

// Karşılaştırma anahtarları: blokta boşluklar (tire çevresindekiler dahil)
// ve büyük/küçük harf yok sayılır — "1 - 2" = "1-2", "a1" = "A1"; patoloji
// no'da boşluklar. Ekranda bloğun ilk görülen yazılışı gösterilir.
function blokAnahtar(b) {
  return String(b || "").replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, "")
    .replace(/[İIıŞşĞğÜüÖöÇç]/g, (c) => TR_SADE[c]).toLowerCase();
}
const patNorm = (p) => String(p || "").replace(/\s+/g, "").toUpperCase();
const vakaBlokAnahtari = (r) => patNorm(r.patoloji_no) + "\u0000" + blokAnahtar(r.blok_no);
const iliskiAnahtari = vakaBlokAnahtari;

// Seçim kapsamı (tümünü seç, vaka kısayolu, Shift aralığı): görünen ana
// satırlar + "dahil et" açıksa ilişkililer — ekrandaki sırayla.
function secilebilirSatirlar() {
  const ana = getVisibleRows();
  if (kesitEkraniMi() || arsivEkraniMi() || !iliskiliDahil()) return ana;
  return iliskiliEkle(ana).map((x) => x.r);
}

// Dönen: [{ r, ilsk }] — her ilişkili kalem BİR kez, o bloğun (ardışık) ana
// kalemlerinin hemen altında, kendi içinde giriş sırasıyla (ya da verilen sırayla).
function iliskiliEkle(ana, havuzKaynak = rows, sirala = null) {
  if (!iliskiliAktif()) return ana.map((r) => ({ r, ilsk: false }));
  const anaIdler = new Set(ana.map((r) => r.kalem_id));
  const havuz = new Map();
  havuzKaynak.forEach((x) => {
    if (x.durum === "tamamlandi" || anaIdler.has(x.kalem_id) || kapsamaUyar(x)) return;
    const k = iliskiAnahtari(x);
    if (!havuz.has(k)) havuz.set(k, []);
    havuz.get(k).push(x);
  });
  const cmp = sirala || girisKarsilastirici(havuzKaynak);
  havuz.forEach((l) => l.sort(cmp));
  const out = [], gosterildi = new Set();
  ana.forEach((r, i) => {
    out.push({ r, ilsk: false });
    const k = iliskiAnahtari(r);
    if (i + 1 < ana.length && iliskiAnahtari(ana[i + 1]) === k) return; // bloğun ana kalemleri sürüyor
    (havuz.get(k) || []).forEach((x) => {
      if (gosterildi.has(x.kalem_id)) return;
      gosterildi.add(x.kalem_id);
      out.push({ r: x, ilsk: true });
    });
  });
  return out;
}
function iliskiliSatirHTML(r, dahil = false) {
  const etiket = `<span class="ilsk-etiket">ilişkili</span>`;
  return `<td class="bulkcell">${dahil ? `<input type="checkbox" data-bulk-check="${r.kalem_id}" aria-label="Seç">` : ""}</td>
      <td class="c-durum">${dahil ? durumAksiyon(r, etiket) : `<div class="dacts">${etiket}<span class="pill ${PILL[r.durum][0]}">${PILL[r.durum][1]}</span></div>`}</td>
      <td class="c-pat"><span class="pat-bas">${patBasHTML(r.patoloji_no)}${duzRozet(r, "patoloji_no")}</span>${patEkHTML(oncelikRozeti(r.oncelik), notIkonHTML(r), dahil ? yazdirIkonu([r], "calisma") : "")}${patAltHTML(r.patoloji_no, r.kons_no)}${duzEski(r, "patoloji_no")}${dahil ? ciktiEskiHTML(ciktiEskimi(r, "calisma")) : ""}</td>
      <td class="c-blok">${blokKisaHTML(r.blok_no)}${duzRozet(r, "blok_no")}${duzEski(r, "blok_no")}</td>
      <td class="c-test">${esc(r.test_adi)}${adetRozet(r)}${kromRozet(r)}${duzRozet(r, "test")}${kesitRozeti(r)}${klonKontrolHTML(r)}${duzEski(r, "test")}</td>
      <td class="c-tip">${tipTag(r.grup)}</td>
      ${kisiTd(r.isteyen_adi, r.isteyen_kisaltma)}
      ${kisiTd(r.uzman_adi, r.uzman_kisaltma, null, duzRozet(r, "uzman") + duzEski(r, "uzman"))}
      <td class="c-zaman">${tarihHucre(r.created_at)}</td>
      <td class="c-onc">${prioCip(r.oncelik)}${duzRozet(r, "oncelik")}${duzEski(r, "oncelik")}</td>
      <td class="c-not">${notHucre(r)}</td>`;
}
// Kesit ekranı: bloktaki, satırın kalemleri dışındaki tamamlanmamış kalemler.
function blokIliskilileri(b, items) {
  if (!iliskiliAktif()) return [];
  const satirda = new Set([...items, ...b.kesilecek].map((r) => r.kalem_id));
  return rows.filter((x) => vakaBlokAnahtari(x) === b.key && x.durum !== "tamamlandi" && !satirda.has(x.kalem_id))
    .sort(girisKarsilastirici(rows));
}
const iliskiliOzet = (list) => list.map((x) => `${grupKisa(x.grup)} ${x.test_adi} (${PILL[x.durum][1]})`).join(" · ");
function renderDurumSekmeleri() {
  const el = $("#tabs"); if (!el) return;
  if (arsivEkraniMi() || kesitEkraniMi()) renderAcilCip(); // kesit / arşivde gizli
  if (arsivEkraniMi()) {
    const b = arsivBloklari();
    const say = { hepsi: b.length, cikarilacak: b.filter((x) => !x.cikarildi).length, cikarildi: b.filter((x) => x.cikarildi).length };
    el.innerHTML = [["hepsi", "Hepsi"], ["cikarilacak", "Çıkarılacak"], ["cikarildi", "Çıkarıldı"]]
      .map(([k, l]) => `<button class="${arsivSekme === k ? "on" : ""}" data-as="${k}">${l} <span class="count">${say[k]}</span></button>`).join("");
    return;
  }
  if (kesitEkraniMi()) {
    const b = kesitBloklari();
    const say = { kesilecek: b.filter((x) => x.kesilecek.length).length, kesildi: b.filter((x) => !x.kesilecek.length).length, hepsi: b.length };
    el.innerHTML = [["kesilecek", "Kesilecek"], ["kesildi", `Kesildi (${KESILDI_GUN} gün)`], ["hepsi", "Hepsi"]]
      .map(([k, l]) => `<button class="${kesitSekme === k ? "on" : ""}" data-ks="${k}">${l} <span class="count">${say[k]}</span></button>`).join("");
    return;
  }
  const kapsamdakiler = rows.filter((r) => !eskiGizli(r) && kapsamaUyar(r));
  const say = (f) => (f === "all" ? kapsamdakiler.length
    : f === "teslim" ? kapsamdakiler.filter((r) => teslimBekliyor(r) && !teslimKayitYok(r)).length
    : kapsamdakiler.filter((r) => r.durum === f).length);
  // Gecikmiş teslim sayısı: Benim İsteklerim'de "Teslim bekleyen"in, diğer
  // kapsamlarda (teknisyen / yönetici takibi) Tamamlandı'nın yanında.
  const teslimSekme = teslimSekmesiVar();
  const gecN = teslimAktif() ? kapsamdakiler.filter(teslimGecikti).length : 0;
  const gecEki = (f) => (gecN && (teslimSekme ? f === "teslim" : f === "tamamlandi")
    ? `<span class="gec-say" title="Tamamlandı olalı ${teslimEsikSaat()} saatten uzun süredir teslim bekleyen">· ${gecN} gecikmiş</span>` : "");
  const sekmeler = [["bekleyen", "Bekleyen"], ["cihazda", "İşlemde"], ["tamamlandi", "Tamamlandı"]];
  if (teslimSekme) sekmeler.push(["teslim", "Teslim bekleyen"]);
  sekmeler.push(["all", "Hepsi"]);
  el.innerHTML = sekmeler
    .map(([f, l]) => `<button class="${isTabActive(f) ? "on" : ""}" data-f="${f}">${l} <span class="count">${say(f)}</span>${gecEki(f)}</button>`).join("");
  // "Teslim bekleyen" içinde: son N gün / teslim kaydı yok (N+ gün)
  const ta = $("#teslimAlt");
  if (ta) {
    const acik = teslimSekmesiAcik();
    ta.classList.toggle("hidden", !acik);
    if (acik) {
      const eskiN = teslimEskiYuklu || !teslimSunucu ? rows.filter((x) => !(eskiGizli(x) && !x.__tsEski) && kapsamaUyar(x) && teslimKayitYok(x)).length : teslimSunucu.eski;
      ta.innerHTML = `<button type="button" class="${teslimAlt === "yeni" ? "on" : ""}" data-ta="yeni">Son ${teslimKayitYokGun()} gün <span class="count">${say("teslim")}</span></button>`
        + `<button type="button" class="${teslimAlt === "eski" ? "on" : ""}" data-ta="eski" title="Tamamlanalı ${teslimKayitYokGun()} günden fazla, teslim alınmamış — yine teslim alınabilir">Teslim kaydı yok (${teslimKayitYokGun()}+ gün) <span class="count">${eskiN}</span></button>`;
    }
  }
  renderAcilCip();
}

// ---------------- Aktif filtre çipleri ----------------
function aktifFiltreler() {
  const f = [];
  if (searchQ) f.push(["ara", aramaTam ? `Barkod: ${searchQ}` : `Arama: ${searchQ}`]);
  [["testTam", "İstek"], ["isteyenTam", "İsteyen"], ["uzmanTam", "Uzman Adına"]]
    .forEach(([k, l]) => { if (colFilters[k]) f.push([k, `${l}: ${colFilters[k]}`]); });
  [["pat", "Patoloji No"], ["blok", "Blok"], ["test", "İstek"], ["isteyen", "İsteyen"], ["uzman", "Uzman Adına"]]
    .forEach(([k, l]) => { if (colFilters[k]) f.push([k, `${l} içinde: "${colFilters[k]}"`]); });
  if (colFilters.tip.size) f.push(["tip", `Tip: ${[...colFilters.tip].map((k) => TIP[k] || k).join(", ")}`]);
  if (colFilters.oncelik.size) f.push(["oncelik", `Öncelik: ${[...colFilters.oncelik].map((k) => PRIO[k][1]).join(", ")}`]);
  if (colFilters.tekrar.size === 1) f.push(["tekrar", colFilters.tekrar.has("tekrar") ? "Yalnız tekrarlar" : "Tekrar olmayanlar"]);
  if (colFilters.durum.size > 1) f.push(["durum", `Durum: ${[...colFilters.durum].map((k) => PILL[k][1]).join(", ")}`]);
  return f;
}
function renderFiltreCipleri() {
  const el = $("#filtreCipleri"); if (!el) return;
  // Kesit ekranında yalnız arama geçerli; vaka görünümünde filtre uygulanmaz.
  const f = caseView !== null ? [] : kesitEkraniMi() ? aktifFiltreler().filter(([k]) => k === "ara") : aktifFiltreler();
  el.classList.toggle("hidden", !f.length);
  el.innerHTML = f.map(([k, l]) => `<span class="fcip">${esc(l)}<button type="button" data-fc="${k}" aria-label="${esc(l)} filtresini kaldır" title="Kaldır">×</button></span>`).join("")
    + (f.length > 1 ? `<button type="button" class="linkbtn" data-fc="hepsi">Tümünü temizle</button>` : "");
}
function filtreKaldir(k) {
  if (k === "hepsi") { clearAllFilters(); return; }
  if (k === "ara") { searchQ = ""; aramaTam = false; const qs = $("#qSearch"); if (qs) qs.value = ""; kuyrukAramasiniTemizle(); }
  else if (["tip", "oncelik", "tekrar", "durum"].includes(k)) { colFilters[k] = new Set(); if (k === "durum") teslimSekmesi = false; }
  else colFilters[k] = "";
  clearBulkSelection();
  renderTable();
}

// ---------------- Çapraz uyarı + kesit göstergesi (normal satırlar) ----------------
const grupKisa = (g) => GRUP_BILGI[g]?.kisa_ad || TIP[g] || g;
// "patoloji\0blok" -> o bloktaki TAMAMLANMAMIŞ kalemler (kapsamdan bağımsız:
// Bekleyen/İşlemde kalemler her zaman yüklü olduğu için eksiksiz).
function acikBlokHaritasi() {
  const m = new Map();
  rows.forEach((r) => {
    if (r.durum === "tamamlandi" || !r.blok_no) return;
    const k = vakaBlokAnahtari(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  return m;
}
function caprazRozet(r, acik) {
  if (!r.blok_no) return "";
  const digerleri = (acik.get(vakaBlokAnahtari(r)) || []).filter((x) => x.grup !== r.grup);
  if (!digerleri.length) return "";
  return [...new Set(digerleri.map((x) => x.grup))].map((g) => {
    const l = digerleri.filter((x) => x.grup === g);
    const ipucu = `Aynı blokta ${grupKisa(g)}: ${l.map((x) => `${x.test_adi} (${PILL[x.durum][1]})`).join(", ")}`;
    return `<span class="capraz" data-capraz title="${esc(ipucu)}">+${esc(grupKisa(g))}</span>`;
  }).join("");
}
// Aşama: Kesit bekleniyor → Blok çıkarıldı (arşivden) → Kesit hazır.
function kesitRozeti(r) {
  if (!GRUP_BILGI[r.grup]?.kesit_gerektirir || r.durum !== "bekleyen") return "";
  if (r.kesildi_at) return `<span class="badge-kesit hazir" title="Kesildi: ${esc(formatDateFull(r.kesildi_at))}${r.kesen_adi ? ` · ${esc(r.kesen_adi)}` : ""}">Kesit hazır</span>`;
  if (r.blok_cikarildi_at) return blokCikarildiRozeti(r);
  return `<span class="badge-kesit bekliyor" title="Kesit ekibi henüz kesmedi">Kesit bekleniyor</span>`;
}
const blokCikarildiRozeti = (r) =>
  `<span class="badge-kesit cikti" title="Blok arşivden çıkarıldı: ${esc(formatDateFull(r.blok_cikarildi_at))}${r.cikaran_adi ? ` · ${esc(r.cikaran_adi)}` : ""}">Blok çıkarıldı</span>`;

async function kalemIptal(r) {
  if (!confirm(`${r.patoloji_no} · ${r.blok_no || "—"} · ${r.test_adi}\n\nBu istek iptal edilsin mi? (Silinir, geri alınamaz.)`)) return;
  try {
    await Api.deleteIstemKalem(r.kalem_id);
    toast("İstek iptal edildi");
    if (selId === r.kalem_id) showEmpty();
    await loadQueue();
  } catch (e) {
    toast(e && e.isForbidden ? "Bu isteği iptal etme yetkin yok" : "İptal edilemedi", true);
  }
}

// ================================================================
// KESİT EKRANI — blok bazlı iş listesi (yüklü kuyruktan; Bekleyen/İşlemde
// kalemler her zaman yüklü).
//   K = kesit_gerektirir gruplar (İHK/HK/MOL/FISH) · E = ekip 'kesit' grupları
//   kesilecek = (K ve Bekleyen ve kesildi_at boş) veya (E ve Tamamlandı değil)
//   satır = (patoloji_no, blok_no)
// "Kesildi" yalnız satırda görünen kalemlerin id'leriyle çağrılır (blok_kesildi).
// ================================================================
const grupK = (g) => Boolean(GRUP_BILGI[g]?.kesit_gerektirir);
const grupE = (g) => GRUP_BILGI[g]?.ekip === "kesit";
function kesitBloklari() {
  const sinir = Date.now() - KESILDI_GUN * 86400000;
  const m = new Map();
  rows.forEach((r) => {
    const K = grupK(r.grup), E = grupE(r.grup);
    if (!K && !E) return;
    const kesilecek = (E && r.durum !== "tamamlandi") || (K && !E && r.durum === "bekleyen" && !r.kesildi_at);
    const kesilen = !kesilecek && r.kesildi_at && new Date(r.kesildi_at).getTime() >= sinir;
    if (!kesilecek && !kesilen) return;
    const key = vakaBlokAnahtari(r);
    if (!m.has(key)) m.set(key, { key, pat: r.patoloji_no, blok: r.blok_no || "", kesilecek: [], kesilen: [] });
    m.get(key)[kesilecek ? "kesilecek" : "kesilen"].push(r);
  });
  return [...m.values()];
}
// Bloğun en son "Kesildi" işlemindeki kalemler (aynı zaman damgası = aynı işlem).
function sonKesim(b) {
  if (!b.kesilen.length) return [];
  const son = b.kesilen.reduce((m, r) => (r.kesildi_at > m ? r.kesildi_at : m), "");
  return b.kesilen.filter((r) => r.kesildi_at === son);
}
// Satırın temsil ettiği (seçilen / yazdırılan) kalemler.
const blokKalemleri = (b) => (b.tur === "arsiv" ? b.kalemler : b.kesilecek.length && kesitSekme !== "kesildi" ? b.kesilecek : sonKesim(b));
const blokAcilMi = (b) => blokKalemleri(b).some((r) => r.oncelik === "acil" || r.oncelik === "stat");
const enEski = (list) => list.reduce((m, r) => (!m || r.created_at < m ? r.created_at : m), null);

// Ekrandaki blok satırları: arşiv ekranında arşiv blokları, kesit ekranında kesit blokları.
function gorunenBloklar() {
  return arsivEkraniMi() ? gorunenArsivBloklari() : gorunenKesitBloklari();
}
function gorunenKesitBloklari() {
  let list = kesitBloklari().filter((b) =>
    kesitSekme === "kesilecek" ? b.kesilecek.length : kesitSekme === "kesildi" ? !b.kesilecek.length : true);
  if (searchQ) list = list.filter(blokAramayaUyar);
  // Kesilecek: acil üstte, sonra en eski istek önce. Kesildi: en yeni kesim önce.
  return list.sort((a, b) => {
    if (!a.kesilecek.length && !b.kesilecek.length) return (sonKesim(b)[0]?.kesildi_at || "").localeCompare(sonKesim(a)[0]?.kesildi_at || "");
    return (blokAcilMi(b) - blokAcilMi(a)) || String(enEski(blokKalemleri(a))).localeCompare(String(enEski(blokKalemleri(b))));
  });
}

// "2 boş lam İHK: CD3, CD20 · 1 boş lam HK: PAS · Derin kesit"
// html true → çıktı için HTML (test adı + KIRMIZI + kontrol etiketi "[K: Tonsil]");
// false → düz metin (ekran; kırmızıda "CD20 KIRMIZI").
function kesitOzeti(list, html = false) {
  const k = new Map(), e = [];
  const ad = (r) => (html
    ? `<span class="yl-test">${esc(r.test_adi)}${adetSayi(r) > 1 ? ` <b class="yl-adet">×${adetSayi(r)}</b>` : ""}${r.kromojen === "kirmizi" ? ` <b class="yl-krom">KIRMIZI</b>` : ""}</span>${r.kontrol ? ` <span class="yl-kontrol">K: ${esc(r.kontrol)}</span>` : ""}`
    : `${r.test_adi}${adetSayi(r) > 1 ? ` ×${adetSayi(r)}` : ""}${r.kromojen === "kirmizi" ? " KIRMIZI" : ""}`);
  list.forEach((r) => {
    if (grupE(r.grup)) { e.push(ad(r)); return; }
    if (!k.has(r.grup)) k.set(r.grup, []);
    k.get(r.grup).push(ad(r));
  });
  const sira = (g) => GRUP_BILGI[g]?.sira ?? 999;
  const h = (x) => (html ? esc(x) : x);
  const parca = [...k].sort((a, b) => sira(a[0]) - sira(b[0])).map(([g, t]) => `${h(`${t.length} boş lam ${grupKisa(g)}:`)} ${t.join(", ")}`);
  if (e.length) parca.push(e.join(", "));
  return parca.join(" · ");
}
function blokNotu(list) {
  const goruldu = new Set();
  let sayi = 0, son = null;
  list.forEach((r) => {
    if (goruldu.has(r.istem_id)) return;
    goruldu.add(r.istem_id);
    const o = notOzeti(r);
    sayi += o.sayi;
    if (o.son && (!son || String(o.son.zaman || "") > String(son.zaman || ""))) son = o.son;
  });
  if (!sayi || !son) return "";
  return notHucre({ not_sayisi: sayi, son_not: son });
}

function renderKesitSatirlari(tb) {
  gorunenBloklar().forEach((b) => {
    const tr = document.createElement("tr");
    tr.dataset.blok = b.key;
    const items = blokKalemleri(b);
    const acil = blokAcilMi(b), stat = items.some((r) => r.oncelik === "stat");
    if (acil) tr.classList.add("row-acil");
    const ilsk = blokIliskilileri(b, items);
    const son = sonKesim(b);
    const kesimBilgi = son.length
      ? `<span class="kesim-bilgi">Kesildi ${esc(formatDT(son[0].kesildi_at))}${son[0].kesen_adi ? ` · ${esc(son[0].kesen_kisaltma || initials(son[0].kesen_adi))}` : ""}</span>`
        + (canKesildi() ? `<button class="ab-geri" data-kesit-geri data-tip="Geri Al" aria-label="Son kesimi geri al">${GERI_IKON}<span class="ab-geri-y">Geri Al</span></button>` : "")
      : "";
    const aksiyon = b.kesilecek.length && kesitSekme !== "kesildi"
      ? `${canKesildi() ? `<button class="ab ab-kesildi" data-kesildi>Kesildi</button>` : ""}${son.length ? `<span class="kesim-ek">${kesimBilgi}</span>` : ""}`
      : kesimBilgi;
    const cikan = items.find((r) => r.blok_cikarildi_at);
    tr.innerHTML = `<td class="bulkcell"><input type="checkbox" data-blok-check aria-label="Bloğu seç"></td>
      <td class="c-pat">${patBasHTML(b.pat)}${duzRozet(blokDuzKalem(items, "patoloji_no"), "patoloji_no")}${yazdirIkonu(items, "calisma")}${patAltHTML(b.pat, blokKons(items))}${duzEski(blokDuzKalem(items, "patoloji_no"), "patoloji_no")}${ciktiEskiHTML(blokCiktiEskimi(items, "calisma"))}</td>
      <td class="c-blok">${blokKisaHTML(b.blok)}${duzRozet(blokDuzKalem(items, "blok_no"), "blok_no")}${cikan ? blokCikarildiRozeti(cikan) : ""}${duzEski(blokDuzKalem(items, "blok_no"), "blok_no")}</td>
      <td class="c-kesit">${esc(kesitOzeti(items))}${ilsk.length ? `<div class="ilsk-satir"><span class="ilsk-etiket">ilişkili</span> ${esc(iliskiliOzet(ilsk))}</div>` : ""}</td>
      <td>${acil ? prioBuyukCip(stat ? "stat" : "acil") : ""}</td>
      <td style="color:var(--ink-3);font-size:12px;white-space:nowrap">${formatDT(enEski(items))}</td>
      <td class="c-not">${blokNotu(items)}</td>
      <td class="c-kesit-aks"><div class="dacts">${aksiyon}</div></td>`;
    tb.appendChild(tr);
  });
  if (!tb.children.length) {
    tb.innerHTML = `<tr class="bos-satir"><td colspan="8">${kesitSekme === "kesildi" ? `Son ${KESILDI_GUN} günde kesilen blok yok.` : "Kesilecek blok yok."}</td></tr>`;
  }
}

function blokSecimToggle(b) {
  const ids = blokKalemleri(b).map((r) => r.kalem_id);
  const hepsi = ids.length > 0 && ids.every((id) => bulkSelected.has(id));
  ids.forEach((id) => (hepsi ? bulkSelected.delete(id) : bulkSelected.add(id)));
  syncBulkUI();
}

async function blokKesildiYap(ids) {
  if (!ids.length) { toast("Kesilecek kalem yok", true); return; }
  try {
    const s = await Api.blokKesildi(ids);
    const parca = [];
    if (s.damga) parca.push(`${s.damga} boş lam hazır`);
    if (s.tamamlanan) parca.push(`${s.tamamlanan} kesit isteği tamamlandı`);
    if (s.atlanan) parca.push(`${s.atlanan} atlandı`);
    toast(`Kesildi — ${parca.join(", ") || "değişiklik yok"}`);
    clearBulkSelection();
    await loadQueue();
  } catch (e) {
    toast(e && e.code === "42501" ? "Kesildi işaretleme yetkin yok" : "Kesildi işaretlenemedi", true);
  }
}
async function blokKesildiGeriAl(b) {
  const ids = sonKesim(b).map((r) => r.kalem_id);
  if (!ids.length) return;
  if (!confirm(`${b.pat} · ${b.blok || "—"}\n\nSon "Kesildi" işlemi geri alınsın mı?\n(İşleme alınmış kalemlere dokunulmaz.)`)) return;
  try {
    const s = await Api.blokKesildiGeriAl(ids);
    toast(`Kesim geri alındı — ${s.geri + s.damga} kalem${s.atlanan ? `, ${s.atlanan} atlandı (işleme alınmış)` : ""}`);
    clearBulkSelection();
    await loadQueue();
  } catch (e) {
    toast(e && e.code === "42501" ? "Geri alma yetkin yok" : "Geri alınamadı", true);
  }
}

// Blok detayı: o patoloji no + bloktaki TÜM kalemler (her grup) — kesit
// teknisyeni notları ve diğer istekleri görsün; kaleme tıklayınca detayı.
function showBlokDetay(b) {
  selId = null;
  const kalemler = rows.filter((r) => vakaBlokAnahtari(r) === b.key)
    .sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
  const tamNot = kalemler.every((r) => Array.isArray(r.notlar));
  const notlar = tamNot ? blokNotlari(kalemler) : "";
  if (!tamNot && typeof Api.istemNotlari === "function") {
    Promise.resolve(Api.istemNotlari(kalemler.map((r) => r.istem_id))).then((l) => {
      const el = $("#blokNotlar");
      if (!el || !Array.isArray(l)) return;
      el.innerHTML = l.length ? notListesiHTML(l) : `<div class="not-bos">Not yok.</div>`;
    }).catch(() => { const el = $("#blokNotlar"); if (el) el.innerHTML = `<div class="not-bos">Notlar yüklenemedi.</div>`; });
  }
  $("#rail").innerHTML = `<div class="rail-head"><h2>Blok ${esc(b.pat)} · ${esc(b.blok || "—")}</h2><button class="rx" id="closeDetail">×</button></div>
    <div class="rail-body">
      <div class="m-label">${b.tur === "arsiv" ? "Arşiv" : "Kesilecekler"}</div>
      <div class="blok-ozet">${b.tur === "arsiv" ? `İHK için ${b.kalemler.filter((r) => ihkMi(r.grup)).length} · YK/HK için ${b.kalemler.filter((r) => !ihkMi(r.grup)).length}` : esc(kesitOzeti(b.kesilecek)) || "—"}</div>
      <div class="m-label" style="margin-top:16px">Bu bloktaki istekler</div>
      <div class="blok-kalemler">${kalemler.map((r) => `<a href="#" class="blok-kalem" data-goto="${r.kalem_id}">
        <span class="bk-test">${esc(r.test_adi)}</span>${adetRozet(r)}${kromRozet(r)}${tipTag(r.grup)}<span class="pill ${PILL[r.durum][0]}">${PILL[r.durum][1]}</span>${kesitRozeti(r)}
      </a>`).join("")}</div>
      <div class="m-label" style="margin-top:16px">Notlar</div>
      <div class="notlar" id="blokNotlar">${notlar || (tamNot ? `<div class="not-bos">Not yok.</div>` : `<div class="not-bos">Notlar yükleniyor…</div>`)}</div>
    </div>`;
  $("#closeDetail").onclick = showEmpty;
  $$("#rail [data-goto]").forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); const r = rows.find((x) => x.kalem_id === a.dataset.goto); if (r) showDetail(r); };
  });
}
function blokNotlari(kalemler) {
  const goruldu = new Set(), list = [];
  kalemler.forEach((r) => { if (goruldu.has(r.istem_id)) return; goruldu.add(r.istem_id); list.push(...notlarOf(r)); });
  list.sort((a, b) => String(b.zaman || "").localeCompare(String(a.zaman || "")));
  return notListesiHTML(list);
}
const notListesiHTML = (list) => list.map((n) => `<div class="not-item"><div class="not-meta"><b>${esc(n.yazan || "—")}</b>${n.zaman ? ` · ${formatDateFull(n.zaman)}` : ""}</div><div class="not-metin">${esc(oncelikNotMetni(n.metin))}</div></div>`).join("");

// Kesit ekranında Yazdır: blok listesi (seçilen bloklar; seçim yoksa görünenler),
// arşiv sırasıyla — patoloji no (yıl, numara), sonra blok.
async function kesitListesiYazdir(mod = "gorunen") {
  let bloklar = bloklariSec(gorunenBloklar(), mod, "calisma");
  if (!bloklar.length) { toast(YAZDIR_BOS[mod] || YAZDIR_BOS.gorunen, true); return; }
  bloklar = blokYazdirSirala(bloklar);
  const kalemSayisi = bloklar.reduce((n, b) => n + blokKalemleri(b).length, 0);
  const notlar = await yazdirNotlariGetir(bloklar.flatMap((b) => blokKalemleri(b).map((r) => r.kalem_id)));
  const gorulenIstem = new Set();
  $("#yazdirAlani").innerHTML = `
    <div class="yl-bas"><div class="yl-baslik">Kesit Listesi</div><div>${esc(formatDateFull(new Date().toISOString()))}</div></div>
    <div class="yl-alt">${bloklar.length} blok · ${kalemSayisi} kalem · Hazırlayan: ${esc(kisaAd(session.ad_soyad, session.kisaltma))}</div>
    <table class="yl-tablo">
      <thead><tr><th class="yl-kutu"></th><th>Patoloji No</th><th>Blok</th><th>Kesilecekler</th><th>Öncelik</th><th>İstendi</th></tr></thead>
      <tbody>${bloklar.map((b, i) => {
        const items = blokKalemleri(b);
        const onc = items.some((r) => r.oncelik === "stat") ? PRIO_CIKTI.stat : blokAcilMi(b) ? PRIO_CIKTI.acil : "";
        // İstem notu: istemin ilk göründüğü blok satırının altında bir kez;
        // kalite notları ilgili blokta, test adıyla.
        let notSatiri = "";
        if (notlar) {
          const istemNot = [];
          items.forEach((r) => { if (!gorulenIstem.has(r.istem_id)) { gorulenIstem.add(r.istem_id); istemNot.push(...(notlar.istem.get(r.istem_id) || [])); } });
          const kalite = items.filter((r) => notlar.kalite.has(r.kalem_id)).map((r) => `${r.test_adi}: ${notlar.kalite.get(r.kalem_id)}`).join(" · ");
          notSatiri = yazdirNotSatiri(6, istemNot, kalite);
        }
        const cls = [onc ? "acil" : "", i > 0 && bloklar[i - 1].pat !== b.pat ? "vaka-bas" : "", notSatiri ? "notlu" : ""].filter(Boolean).join(" ");
        return `<tr${cls ? ` class="${cls}"` : ""}>
          <td class="yl-kutu"><span class="kutu"></span></td>
          <td class="yl-id">${esc(b.pat)}${konsNot(blokKons(blokKalemleri(b)))}${duzNot(blokDuzKalem(blokKalemleri(b), "patoloji_no"), "patoloji_no")}</td>
          <td class="yl-id">${esc(b.blok || "—")}${duzNot(blokDuzKalem(blokKalemleri(b), "blok_no"), "blok_no")}</td>
          <td>${kesitOzeti(items, true)}${blokIliskilileri(b, items).length ? `<div class="yl-ilsk">ilişkili: ${esc(iliskiliOzet(blokIliskilileri(b, items)))}</div>` : ""}</td>
          <td>${onc}</td>
          <td>${esc(formatDT(enEski(items)))}</td>
        </tr>${notSatiri}`;
      }).join("")}</tbody>
    </table>`;
  yazdirmayiBaslat({ baglam: "calisma", kalemIdler: bloklar.flatMap((b) => blokKalemleri(b).map((r) => r.kalem_id)), patlar: bloklar.map((b) => b.pat) });
}
// Blok satırları için mod seçimi: seçili = içinde seçili kalem olan bloklar;
// yazdırılmamış = en az bir kalemi o bağlamda hiç yazdırılmamış bloklar.
function bloklariSec(bloklar, mod, baglam) {
  if (mod === "secili") return bloklar.filter((b) => blokKalemleri(b).some((r) => bulkSelected.has(r.kalem_id)));
  if (mod === "yazdirilmamis") return bloklar.filter((b) => blokKalemleri(b).some((r) => !yazdirildiMi(r, baglam)));
  return bloklar;
}

// ================================================================
// ARŞİV EKRANI — arşiv ekibinin "Ekibim"i. Blok bazlı (kesit ekranıyla aynı
// altyapı), boya adı yok, türe göre sayı:
//   arşiv kalemi = (kesit gerektiren grup ya da kesit grubu) VE tamamlanmamış
//   satır = (patoloji_no, blok_no) · İHK için = ekip 'immun' grupları ·
//   YK/HK için = diğerleri (YK + HK + MOL + FISH) · çıkarıldı = tüm kalemlerde damga
// "Çıkarıldı" yalnız satırda görünen (damgasız) kalemlerin id'leriyle çağrılır.
// ================================================================
const ihkMi = (g) => GRUP_BILGI[g]?.ekip === "immun";
// Blok çıkarma: Arşiv sayfası ya da durum değiştirme yetkisi (blok_cikarma_yetkisi()).
const canCikar = () => yetki("s_arsiv") || yetki("durum_degistir");
function arsivBloklari() {
  const m = new Map();
  rows.forEach((r) => {
    if (r.durum === "tamamlandi" || !(grupK(r.grup) || grupE(r.grup))) return;
    const key = vakaBlokAnahtari(r);
    if (!m.has(key)) m.set(key, { key, tur: "arsiv", pat: r.patoloji_no, blok: r.blok_no || "", kalemler: [] });
    m.get(key).kalemler.push(r);
  });
  return [...m.values()].map((b) => Object.assign(b, { cikarildi: b.kalemler.every((r) => r.blok_cikarildi_at) }));
}
// Bloğun en son "Çıkarıldı" işlemindeki kalemler (aynı zaman damgası).
function sonCikarma(b) {
  const damgali = b.kalemler.filter((r) => r.blok_cikarildi_at);
  if (!damgali.length) return [];
  const son = damgali.reduce((m, r) => (r.blok_cikarildi_at > m ? r.blok_cikarildi_at : m), "");
  return damgali.filter((r) => r.blok_cikarildi_at === son);
}
function gorunenArsivBloklari() {
  let list = arsivBloklari().filter((b) => (arsivSekme === "cikarilacak" ? !b.cikarildi : arsivSekme === "cikarildi" ? b.cikarildi : true));
  if (searchQ) list = list.filter(blokAramayaUyar);
  // Çıkarılacaklar üstte (acil önce, sonra arşiv sırası: patoloji no + blok); çıkarılmışlar altta.
  return list.sort((a, b) => (a.cikarildi - b.cikarildi) || (blokAcilMi(b) - blokAcilMi(a))
    || yazdirSirasi({ patoloji_no: a.pat, blok_no: a.blok }, { patoloji_no: b.pat, blok_no: b.blok }));
}
function renderArsivSatirlari(tb) {
  gorunenArsivBloklari().forEach((b) => {
    const tr = document.createElement("tr");
    tr.dataset.blok = b.key;
    tr.className = "arsiv-satir";
    const ihk = b.kalemler.filter((r) => ihkMi(r.grup)).length, ykhk = b.kalemler.length - ihk;
    const acil = blokAcilMi(b), stat = b.kalemler.some((r) => r.oncelik === "stat");
    if (b.cikarildi) tr.classList.add("row-cikarildi");
    else if (acil) tr.classList.add("row-acil");
    const son = sonCikarma(b);
    const bilgi = son.length
      ? `<span class="kesim-bilgi">Çıkarıldı ${esc(formatDT(son[0].blok_cikarildi_at))}${son[0].cikaran_adi ? ` · ${esc(son[0].cikaran_kisaltma || initials(son[0].cikaran_adi))}` : ""}</span>`
        + (canCikar() ? `<button class="ab-geri" data-cikar-geri data-tip="Geri Al" aria-label="Son çıkarmayı geri al">${GERI_IKON}<span class="ab-geri-y">Geri Al</span></button>` : "")
      : "";
    const aksiyon = !b.cikarildi
      ? `${canCikar() ? `<button class="ab ab-cikar" data-cikarildi>Çıkarıldı</button>` : ""}${son.length ? `<span class="kesim-ek">${bilgi}</span>` : ""}`
      : bilgi;
    tr.innerHTML = `<td class="bulkcell"><input type="checkbox" data-blok-check aria-label="Bloğu seç"></td>
      <td class="c-pat">${patBasHTML(b.pat)}${duzRozet(blokDuzKalem(b.kalemler, "patoloji_no"), "patoloji_no")}${yazdirIkonu(b.kalemler, "arsiv")}${patAltHTML(b.pat, blokKons(b.kalemler))}${duzEski(blokDuzKalem(b.kalemler, "patoloji_no"), "patoloji_no")}${ciktiEskiHTML(blokCiktiEskimi(b.kalemler, "arsiv"))}</td>
      <td class="c-blok">${blokKisaHTML(b.blok)}${duzRozet(blokDuzKalem(b.kalemler, "blok_no"), "blok_no")}${duzEski(blokDuzKalem(b.kalemler, "blok_no"), "blok_no")}</td>
      <td class="sayi c-arsiv">${ihk || `<span class="sifir">–</span>`}</td>
      <td class="sayi c-arsiv">${ykhk || `<span class="sifir">–</span>`}</td>
      <td>${acil ? prioBuyukCip(stat ? "stat" : "acil") : ""}</td>
      <td class="c-tarih" style="color:var(--ink-3);font-size:12px;white-space:nowrap">${formatDT(enEski(b.kalemler))}</td>
      <td class="c-kesit-aks"><div class="dacts">${aksiyon}</div></td>`;
    tb.appendChild(tr);
  });
  if (!tb.children.length) {
    tb.innerHTML = `<tr class="bos-satir"><td colspan="8">${arsivSekme === "cikarildi" ? "Çıkarılmış blok yok." : "Çıkarılacak blok yok."}</td></tr>`;
  }
}
async function blokCikarildiYap(ids) {
  if (!ids.length) { toast("Çıkarılacak kalem yok", true); return; }
  try {
    const s = await Api.blokCikarildi(ids);
    toast(`Blok çıkarıldı — ${s.damga} kalem${s.atlanan ? `, ${s.atlanan} atlandı` : ""}`);
    clearBulkSelection();
    await loadQueue();
  } catch (e) {
    toast(e && e.code === "42501" ? "Blok çıkarma yetkin yok" : "İşaretlenemedi", true);
  }
}
async function blokCikarildiGeriAl(b) {
  const ids = sonCikarma(b).map((r) => r.kalem_id);
  if (!ids.length) return;
  if (!confirm(`${b.pat} · ${b.blok || "—"}\n\nSon "Çıkarıldı" işlemi geri alınsın mı?`)) return;
  try {
    const s = await Api.blokCikarildiGeriAl(ids);
    toast(`Blok çıkarma geri alındı — ${s.geri} kalem`);
    clearBulkSelection();
    await loadQueue();
  } catch (e) {
    toast(e && e.code === "42501" ? "Geri alma yetkin yok" : "Geri alınamadı", true);
  }
}
// Arşiv çıktısı: Patoloji No | Blok | İHK | YK/HK | Acil — boya adı yok,
// patoloji no (yıl, numara) ve bloğa göre sıralı. Bağlam "arsiv".
function arsivListesiYazdir(mod = "gorunen") {
  let bloklar = bloklariSec(gorunenArsivBloklari(), mod, "arsiv");
  if (!bloklar.length) { toast(YAZDIR_BOS[mod] || YAZDIR_BOS.gorunen, true); return; }
  bloklar = blokYazdirSirala(bloklar);
  $("#yazdirAlani").innerHTML = `
    <div class="yl-bas"><div class="yl-baslik">Arşiv Listesi</div><div>${esc(formatDateFull(new Date().toISOString()))}</div></div>
    <div class="yl-alt">${bloklar.length} blok · Hazırlayan: ${esc(kisaAd(session.ad_soyad, session.kisaltma))}</div>
    <table class="yl-tablo">
      <thead><tr><th class="yl-kutu"></th><th>Patoloji No</th><th>Blok</th><th class="yl-sayi">İHK</th><th class="yl-sayi">YK/HK</th><th>Acil</th></tr></thead>
      <tbody>${bloklar.map((b, i) => {
        const ihk = b.kalemler.filter((r) => ihkMi(r.grup)).length;
        const onc = b.kalemler.some((r) => r.oncelik === "stat") ? PRIO_CIKTI.stat : blokAcilMi(b) ? PRIO_CIKTI.acil : "";
        const cls = [onc ? "acil" : "", i > 0 && bloklar[i - 1].pat !== b.pat ? "vaka-bas" : ""].filter(Boolean).join(" ");
        return `<tr${cls ? ` class="${cls}"` : ""}>
          <td class="yl-kutu"><span class="kutu"></span></td>
          <td class="yl-id">${esc(b.pat)}${konsNot(blokKons(blokKalemleri(b)))}${duzNot(blokDuzKalem(blokKalemleri(b), "patoloji_no"), "patoloji_no")}</td>
          <td class="yl-id">${esc(b.blok || "—")}${duzNot(blokDuzKalem(blokKalemleri(b), "blok_no"), "blok_no")}</td>
          <td class="yl-sayi">${ihk || "–"}</td>
          <td class="yl-sayi">${b.kalemler.length - ihk || "–"}</td>
          <td>${onc}</td>
        </tr>`;
      }).join("")}</tbody>
    </table>`;
  yazdirmayiBaslat({ baglam: "arsiv", kalemIdler: bloklar.flatMap((b) => b.kalemler.map((r) => r.kalem_id)), patlar: bloklar.map((b) => b.pat) });
}

// ================================================================
// YAZDIRMA KAYDI — bağlamlar: calisma (İş Kuyruğu + Kesit ekranı) · arsiv ·
// hizmetler. Yazdırılmamış = o bağlamda hiç kaydı olmayan kalem; satır
// (blok/istem) içinde en az biri yazdırılmamışsa satır yazdırılmamış.
// Tarayıcı yazdırma penceresinde "İptal"e basıldığını bildirmez — kayıt
// yazdırma başlarken düşer, 15 sn "Yazdırılmadı — geri al" sunulur.
// ================================================================
const YZ_IKON = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/></svg>`;
// ---- Çıktıda notlar (Çalışma Listesi + Kesit Listesi) ----
// Tercih bu tarayıcıda; varsayılan açık. Notlar yazdırma anında TEK istekte
// çekilir (liste yalnız son notu taşır); alınamazsa çıktı notsuz basılır.
const YZ_NOT_KEY = "istem_yazdir_notlar";
function yazdirNotTercih() { try { return localStorage.getItem(YZ_NOT_KEY) !== "0"; } catch (e) { return true; } }
async function yazdirNotlariGetir(kalemIdler) {
  if (!yazdirNotTercih() || typeof Api.yazdirmaNotlari !== "function" || !kalemIdler.length) return null;
  try {
    const r = await Api.yazdirmaNotlari(kalemIdler);
    return r && r.istem instanceof Map ? r : null;
  } catch (e) {
    toast("Notlar alınamadı — liste notsuz basılıyor", true);
    return null;
  }
}
// "HD: Derin kesit istenir · ÖEP: Dekal blok" — yazar kısaltması + metin, tarih yok.
const yazdirNotMetni = (l) => l.map((n) => `${n.kisaltma || (n.yazan ? initials(n.yazan) : "")}${n.kisaltma || n.yazan ? ": " : ""}${oncelikNotMetni(n.metin)}`).join(" · ");
// Satırın altındaki tam genişlikte not satırı (yoksa boş).
function yazdirNotSatiri(sutun, istemNotlari, kaliteMetni) {
  const parca = [];
  if (istemNotlari && istemNotlari.length) parca.push(`<div class="yl-not">Not: ${esc(yazdirNotMetni(istemNotlari))}</div>`);
  if (kaliteMetni) parca.push(`<div class="yl-not">Kalite notu: ${esc(kaliteMetni)}</div>`);
  return parca.length ? `<tr class="yl-not-satir"><td class="yl-kutu"></td><td colspan="${sutun - 1}">${parca.join("")}</td></tr>` : "";
}

function yazdirMenuHTML(seciliVar) { // "yazdır" yetkisi yoksa CSS gizler (body.yzd-yok)
  return `<div class="exportbox yzbox">
    <button class="btn-ghost btn-sm yzbtn" type="button">${YAZDIR_IKON} Yazdır ▾</button>
    <div class="thfilter" style="right:auto;left:0">
      <button class="thopt" type="button" data-yz="yazdirilmamis"><b>Yazdırılmamışları yazdır</b></button>
      ${seciliVar ? `<button class="thopt" type="button" data-yz="secili">Seçilileri yazdır</button>` : ""}
      <button class="thopt" type="button" data-yz="gorunen">Görünenleri yazdır</button>
      <div class="yz-ayrac" role="separator"></div>
      ${seciliVar ? `<label class="yz-not" data-yz-not-kap><input type="checkbox" data-yz-not> Notları yazdır</label><div class="yz-ayrac" role="separator" data-yz-not-kap></div>` : ""}
      <div class="yz-baslik">Sıralama</div>
      ${YZ_SIRALAR.map(([k, l]) => `<button class="thopt yz-sira" type="button" data-yz-sira="${k}" aria-pressed="false"><span class="yz-nokta" aria-hidden="true"></span>${l}</button>`).join("")}
    </div>
  </div>`;
}
function bindYazdirMenu(boxSel, onPick) {
  const box = $(boxSel); if (!box) return;
  const panel = box.querySelector(".thfilter");
  const siraIsaretle = () => panel.querySelectorAll("[data-yz-sira]").forEach((b) => {
    const on = b.dataset.yzSira === yazdirSiraTercih();
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  box.querySelector(".yzbtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const secili = panel.querySelector('[data-yz="secili"]');
    if (secili) secili.disabled = bulkSelected.size === 0;
    // "Notları yazdır" yalnız Çalışma Listesi ve Kesit Listesi'nde (arşivde yok)
    panel.querySelectorAll("[data-yz-not-kap]").forEach((x) => x.classList.toggle("hidden", arsivEkraniMi()));
    const notKutu = panel.querySelector("[data-yz-not]");
    if (notKutu) notKutu.checked = yazdirNotTercih();
    siraIsaretle();
    panel.classList.toggle("open");
  });
  const notKap = panel.querySelector("label[data-yz-not-kap]");
  if (notKap) {
    notKap.addEventListener("click", (e) => e.stopPropagation()); // menü kapanmasın
    notKap.querySelector("input").addEventListener("change", (e) => {
      try { localStorage.setItem(YZ_NOT_KEY, e.target.checked ? "1" : "0"); } catch (err) { /* bu oturumda */ }
    });
  }
  // Sıralama seçimi menüyü kapatmaz; tarayıcıda hatırlanır.
  panel.querySelectorAll("[data-yz-sira]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    try { localStorage.setItem(YZ_SIRA_KEY, b.dataset.yzSira); } catch (err) { /* hatırlanmaz */ }
    siraIsaretle();
  }));
  panel.querySelectorAll("[data-yz]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    panel.classList.remove("open");
    onPick(b.dataset.yz);
  }));
}
// Satırın (kalem ya da blok) o bağlamdaki yazdırma durumu: hepsi yazdırılmışsa
// son yazdırma bilgisiyle ikon; değilse hiçbir şey.
function yazdirIkonu(kalemler, baglam) {
  if (!kalemler.length) return "";
  const kayitlar = kalemler.map((r) => r.yazdirmalar && r.yazdirmalar[baglam]);
  if (!kayitlar.every(Boolean) || kalemler.some((r) => ciktiEskimi(r, baglam))) return ""; // eski çıktı: ikon yok, uyarı var
  const son = kayitlar.reduce((m, k) => (!m || k.zaman > m.zaman ? k : m), null);
  return yazdirIkonuHTML(son);
}
const yazdirIkonuHTML = (k) =>
  `<span class="yz-ikon" data-ipucu title="Yazdırıldı · ${esc(k.kisaltma || (k.kim ? initials(k.kim) : "—"))} · ${esc(formatDT(k.zaman))}">${YZ_IKON}</span>`;

async function yazdirmaKaydet(kalemIdler, baglam) {
  const yenile = () => (currentPage === "hizmetler" ? loadHizmetler() : loadQueue());
  let kayitIdler;
  try {
    kayitIdler = await Api.yazdirmaKaydet([...new Set(kalemIdler)], baglam, session.id);
  } catch (e) {
    toast("Yazdırma kaydı tutulamadı (liste yine de basıldı)", true);
    await yenile(); // iyimser güncelleme yapıldıysa geri alınsın
    return;
  }
  geriAlBandi(`Yazdırma kaydedildi (${kayitIdler.length} kalem)`, "Yazdırılmadı — geri al", async () => {
    try {
      await Api.yazdirmaKaydiSil(kayitIdler);
      toast("Yazdırma kaydı geri alındı");
    } catch (e) {
      toast("Geri alınamadı (15 dakikadan eski ya da başkasının kaydı)", true);
    }
    await yenile();
  });
  await yenile();
}
let geriAlTimer = null;
function geriAlBandi(metin, dugme, onGeriAl) {
  let el = $("#geriAlBant");
  if (!el) {
    el = document.createElement("div");
    el.id = "geriAlBant";
    el.className = "geri-al-bant";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${esc(metin)}</span><button type="button" class="linkbtn">${esc(dugme)}</button><button type="button" class="ub-x" aria-label="Kapat">×</button>`;
  el.classList.add("show");
  const kapat = () => { el.classList.remove("show"); clearTimeout(geriAlTimer); };
  el.querySelector(".linkbtn").onclick = () => { kapat(); onGeriAl(); };
  el.querySelector(".ub-x").onclick = kapat;
  clearTimeout(geriAlTimer);
  geriAlTimer = setTimeout(kapat, 15000);
}

// ================================================================
// İSTEM DÜZELTME (duzeltme_sema.sql) — patoloji no (istem), blok (kalem),
// uzman adına, öncelik; test adı düzeltilemez. Yalnız istemi giren kişi ve
// yönetici; her düzeltme istem_duzeltmeleri'ne (değiştirilemez) ve istemin
// notlarına yazılır. r.duzeltmeler: { alan: { eski (İLK girilen), yeni, kim,
// kisaltma, zaman (son), adet } }
// ================================================================
const DUZ_ALAN = { patoloji_no: "Patoloji no", kons_no: "Konsültasyon no", blok_no: "Blok", test: "Test", uzman: "Uzman adına", oncelik: "Öncelik", kromojen: "Kromojen" };
const duzBilgi = (r, alan) => (r && r.duzeltmeler && r.duzeltmeler[alan]) || null;
const duzDeger = (alan, v) => (alan === "oncelik" ? (PRIO[v] && PRIO[v][1]) || v || "—"
  : alan === "kromojen" ? ({ kirmizi: "Kırmızı", dab: "DAB" })[v] || v || "—" : v || "—");
const canDuzelt = (r) => Boolean(session && (isAdmin() || (r.istem_yapan_id === session.id && yetki("duzeltme"))));
function duzRozet(r, alan) {
  const d = duzBilgi(r, alan);
  if (!d) return "";
  return `<span class="duz-rozet" title="Düzeltildi: ${esc(d.kim || "—")} · ${esc(formatDateFull(d.zaman))}${d.adet > 1 ? ` (${d.adet} kez)` : ""} — ilk girilen: ${esc(duzDeger(alan, d.eski))}">düzeltildi</span>`;
}
const duzEski = (r, alan) => { const d = duzBilgi(r, alan); return d ? `<div class="duz-eski">${esc(duzDeger(alan, d.eski))}</div>` : ""; };
// Çıktıda: "(düzeltildi: eski 17730/26)"
// Çıktıda test: "CD20 (L26) KIRMIZI  [K: Tonsil]" — tek satır. Test adı +
// klon + KIRMIZI bölünmez (yl-test); kontrol test adıyla aynı boyda, kalın,
// ince çerçeveli etiket; satır sığmazsa yalnız etiket bütün halde alt satıra
// kayar. Kontrol yoksa etiket yok. Yalnız yazdırma.
const yazdirTestHTML = (r) => `<span class="yl-test">${esc(r.test_adi)}${adetSayi(r) > 1 ? ` <b class="yl-adet">×${adetSayi(r)}</b>` : ""}${r.klon ? ` <span class="yl-klon">(${esc(r.klon)})</span>` : ""}${r.kromojen === "kirmizi" ? ` <b class="yl-krom">KIRMIZI</b>` : ""}</span>`
  + (r.kontrol ? ` <span class="yl-kontrol">K: ${esc(r.kontrol)}</span>` : "");
// Ekran: kırmızı kromojen rozeti; bekleyen kalemde stokta yok uyarısı.
const kromRozet = (r) => (r && r.kromojen === "kirmizi" ? `<span class="krom-rozet" title="Kırmızı kromojen">KIRMIZI</span>` : "");
// Adet (hizmet_disi_adet_sema.sql): 1'den büyükse "×5".
const adetSayi = (r) => Math.max(1, Number(r && r.adet) || 1);
const adetRozet = (r) => (adetSayi(r) > 1 ? `<span class="adet-rozet" title="${adetSayi(r)} adet">×${adetSayi(r)}</span>` : "");
let STOK_YOK = new Map(); // test_id → test (stok "yok")
function stokRozet(r) {
  if (!KV3 || !r || r.durum !== "bekleyen" || !r.test_id) return "";
  const t = STOK_YOK.get(r.test_id);
  return t ? `<span class="stok-rozet" title="${esc(`Stokta yok${t.stok_aciklama ? `: ${t.stok_aciklama}` : ""}`)}">⚠ Stokta yok</span>` : "";
}
const duzNot = (r, alan) => { const d = duzBilgi(r, alan); return d ? `<div class="yl-duz">(düzeltildi: eski ${esc(duzDeger(alan, d.eski))})</div>` : ""; };
// Blok satırları (kesit / arşiv): bloğun düzeltilmiş ilk kalemi
const blokDuzKalem = (items, alan) => items.find((r) => duzBilgi(r, alan)) || null;
const blokTumKalemler = (b) => (b.tur === "arsiv" ? b.kalemler : [...b.kesilecek, ...b.kesilen]);
// Excel / yedek: "Patoloji no: 17730/26 → 17703/26; Blok: A1 → A2"
function duzeltmeOzeti(r) {
  if (!r.duzeltmeler) return "";
  const guncel = { patoloji_no: r.patoloji_no, kons_no: r.kons_no, blok_no: r.blok_no, test: r.test_adi, uzman: r.uzman_adi, oncelik: r.oncelik, kromojen: r.kromojen };
  return Object.keys(DUZ_ALAN).filter((a) => r.duzeltmeler[a])
    .map((a) => `${DUZ_ALAN[a]}: ${duzDeger(a, r.duzeltmeler[a].eski)} → ${duzDeger(a, guncel[a])}`).join("; ");
}
// Kalemin bu bağlamdaki son çıktısından SONRA düzeltme yapıldıysa çıktı
// eskidir: null | "numara" (patoloji no / blok) | "bilgi" (uzman / öncelik).
// Yeniden yazdırılınca kendiliğinden kalkar.
function ciktiEskimi(r, baglam) {
  const y = r.yazdirmalar && r.yazdirmalar[baglam];
  if (!y || !r.duzeltmeler) return null;
  const sonra = Object.keys(r.duzeltmeler).filter((a) => new Date(r.duzeltmeler[a].zaman) > new Date(y.zaman));
  if (!sonra.length) return null;
  return sonra.some((a) => a === "patoloji_no" || a === "blok_no") ? "numara" : "bilgi";
}
const blokCiktiEskimi = (items, baglam) => {
  const t = items.map((r) => ciktiEskimi(r, baglam)).filter(Boolean);
  return t.includes("numara") ? "numara" : t[0] || null;
};
const ciktiEskiHTML = (tur) => (tur ? `<div class="cikti-eski" title="Çıktı basıldıktan sonra düzeltildi — yeniden yazdırın (Yazdırılmamışları yazdır'a dahil)">⚠ Çıktı eski ${tur === "numara" ? "numarayla" : "bilgiyle"} basıldı</div>` : "");
// Bu bağlamda GÜNCEL bir çıktısı var mı (kayıt var, sonrasında düzeltme yok)
const yazdirildiMi = (r, baglam) => Boolean(r.yazdirmalar && r.yazdirmalar[baglam]) && !ciktiEskimi(r, baglam);
// Arama / filtre: güncel ya da eski patoloji no
const patEslesir = (r, q) => String(r.patoloji_no).toLowerCase().includes(q) || (r.eski_patoloji_nolar || []).some((p) => String(p).toLowerCase().includes(q))
  || (r.kons_no ? String(r.kons_no).toLowerCase().includes(q) : false);
const blokPatEslesir = (b, q) => b.pat.toLowerCase().includes(q) || blokTumKalemler(b).some((r) => patEslesir(r, q));
// Barkoddan gelen arama: patoloji no (güncel ya da düzeltilmeden önceki) TAM eşleşme — "18788/26" "118788/26"yı bulmaz.
const patTamEslesir = (r, q) => [r.patoloji_no, ...(r.eski_patoloji_nolar || []), ...(r.kons_no ? [r.kons_no] : [])].some((p) => patNorm(p) === patNorm(q));
// Kesit / Arşiv blok satırları.
function blokAramayaUyar(b) {
  if (aramaTam) return patNorm(b.pat) === patNorm(searchQ) || blokTumKalemler(b).some((r) => patTamEslesir(r, searchQ));
  const q = searchQ.toLowerCase();
  return blokPatEslesir(b, q) || b.blok.toLowerCase().includes(q);
}

function duzGecmisHTML(liste) {
  if (!liste.length) return `<div class="not-bos">Düzeltme yapılmadı.</div>`;
  const test = (id) => { const k = rows.find((x) => x.kalem_id === id); return k ? k.test_adi : "silinmiş kalem"; };
  return liste.map((d) => `<div class="duz-satir">
      <div class="not-meta"><b>${esc(d.kisaltma || d.kim || "—")}</b> · ${esc(formatDateFull(d.created_at))}</div>
      <div>${esc(DUZ_ALAN[d.alan] || d.alan)}: <s>${esc(duzDeger(d.alan, d.eski_deger))}</s> → <b>${esc(duzDeger(d.alan, d.yeni_deger))}</b>${d.kalem_id ? ` <span class="duz-kalem">(${esc(test(d.kalem_id))})</span>` : ""}</div>
    </div>`).join("");
}

// Detay panelinde ✎: patoloji no, blok, uzman, öncelik düzenlenebilir hale gelir.
function duzeltmeFormu(r) {
  const alan = $("#dKimlik");
  if (!alan) return;
  duzeltmeAcik = true;
  const ayniBlok = rows.filter((x) => x.istem_id === r.istem_id && x.kalem_id !== r.kalem_id && blokAnahtar(x.blok_no) === blokAnahtar(r.blok_no));
  const uzmanlar = UZMANLAR.slice();
  if (r.uzman_id && !uzmanlar.some((u) => u.id === r.uzman_id)) uzmanlar.push({ id: r.uzman_id, ad_soyad: r.uzman_adi || "—" });
  let oncelik = r.oncelik;
  // Test: katalogdaki aktif testler (grup grup). Satırda test_id yok — mevcut
  // test ad + klon + gruptan bulunur; bulunamazsa (pasif / serbest metin)
  // "mevcut" seçeneği olarak kalır (değer boş = değişmez).
  const testKilit = r.durum !== "bekleyen";
  const mevcutTestId = ((CAT[r.grup] || []).find((t) => t.ad === r.test_adi && (t.klon || "") === (r.klon || "")) || {}).id || "";
  const testById = new Map(Object.values(CAT).flat().map((t) => [t.id, t]));
  const grupAd = (g) => (GROUPS.find(([k]) => k === g) || [g, TIP[g] || g])[1];
  const testSecenek = `${mevcutTestId ? "" : `<option value="" selected>${esc(r.test_adi)} (mevcut)</option>`}`
    + GROUPS.filter(([g]) => (CAT[g] || []).length).map(([g, l]) => `<optgroup label="${esc(l)}">${CAT[g].map((t) =>
      `<option value="${t.id}" ${t.id === mevcutTestId ? "selected" : ""}>${esc(t.ad)}${t.klon ? ` (${esc(t.klon)})` : ""}</option>`).join("")}</optgroup>`).join("");
  let faturaGirildi = false;
  alan.innerHTML = `<div class="duz-form">
      <div class="duz-baslik">İstemi düzelt</div>
      <div class="duz-ipucu">Her düzeltme kayda geçer ve istemin notlarına yazılır.</div>
      <label class="m-label" for="dzPat">Patoloji No <span class="duz-ipucu">— istemin tüm kalemleri</span></label>
      <input class="finput" id="dzPat" value="${esc(r.patoloji_no)}" autocomplete="off">
      ${Api.konsDestekli() ? `<label class="m-label" for="dzKons">Konsültasyon no <span class="duz-ipucu">— dış merkez no; boş = konsültasyon değil</span></label>
      <input class="finput" id="dzKons" value="${esc(r.kons_no || "")}" maxlength="60" autocomplete="off">` : ""}
      <label class="m-label" for="dzBlok">Blok</label>
      <input class="finput" id="dzBlok" value="${esc(r.blok_no || "")}" autocomplete="off">
      ${ayniBlok.length ? `<label class="duz-kutu"><input type="checkbox" id="dzBlokHepsi" checked> Bu istemin aynı bloktaki diğer ${ayniBlok.length} kalemine de uygula (${esc(ayniBlok.map((x) => x.test_adi).join(", "))})</label>` : ""}
      <label class="m-label" for="dzTest">Test <span class="duz-ipucu">— yalnız bu kalem; klon ve kontrol katalogdan gelir</span></label>
      <select class="finput" id="dzTest" ${testKilit ? "disabled" : ""}>${testSecenek}</select>
      ${testKilit ? `<div class="duz-ipucu duz-kilit">🔒 Test yalnız Bekleyen kalemde düzeltilebilir — önce Bekleyen'e geri alın.</div>` : ""}
      <div class="duz-uyari hidden" id="dzFaturaUyari">⚠ Bu istemin faturası girildi, düzeltme fatura özetini değiştirir. Kaydedilirse fatura işareti kaldırılır, sekreter Hizmetler'de yeniden görür.</div>
      <label class="m-label" for="dzUzman">Uzman adına</label>
      <select class="finput" id="dzUzman"><option value="">— seçilmedi —</option>${uzmanlar.map((u) => `<option value="${u.id}" ${u.id === r.uzman_id ? "selected" : ""}>${esc(u.ad_soyad)}</option>`).join("")}</select>
      ${kromojenGrubu(r.grup) ? `<div class="m-label">Kromojen <span class="duz-ipucu">— yalnız bu kalem</span></div>
      <div class="prios" id="dzKrom">${[["dab", "DAB"], ["kirmizi", "Kırmızı"]].map(([k, l]) => `<button type="button" data-k="${k}" class="${k === (r.kromojen || "dab") ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
      <div class="m-label">Öncelik</div>
      <div class="prios" id="dzPrio">${["rutin", "acil", "stat"].map((p) => `<button type="button" data-p="${p}" class="${p === r.oncelik ? "on" : ""}">${PRIO[p][1]}</button>`).join("")}</div>
    </div>`;
  // Alt çubuk: düzeltme açıkken durum düğmeleri (İşleme al / Tamamla / Sil …)
  // gizlenir — yalnız Vazgeç + Değişiklikleri kaydet. Vazgeç ya da kayıttan
  // sonra panel yeniden kurulur, durum düğmeleri geri gelir.
  const rail = $("#rail");
  let ayak = rail.querySelector(".rail-foot");
  if (!ayak) { ayak = document.createElement("div"); ayak.className = "rail-foot"; rail.appendChild(ayak); }
  ayak.classList.add("duz-ayak");
  ayak.innerHTML = `<button type="button" class="btn-ghost" id="dzIptal">Vazgeç</button><button type="button" class="btn-primary" id="dzKaydet">Değişiklikleri kaydet</button>`;
  // Fatura durumu (Hizmetler'de "Gir") — test değişirse uyarı için.
  if (Api.istemFaturaDurumu) Api.istemFaturaDurumu(r.istem_id).then((v) => { faturaGirildi = Boolean(v); testDegisti(); }).catch(() => {});
  const testDegisti = () => {
    const el = $("#dzFaturaUyari"), sec = $("#dzTest");
    if (el && sec) el.classList.toggle("hidden", !(faturaGirildi && sec.value && sec.value !== mevcutTestId));
  };
  $("#dzTest").onchange = testDegisti;
  $("#dzPrio").onclick = (e) => {
    const b = e.target.closest("[data-p]"); if (!b) return;
    oncelik = b.dataset.p;
    $$("#dzPrio button").forEach((x) => x.classList.toggle("on", x === b));
  };
  let kromojen = r.kromojen || "dab";
  if ($("#dzKrom")) $("#dzKrom").onclick = (e) => {
    const b = e.target.closest("[data-k]"); if (!b) return;
    kromojen = b.dataset.k;
    $$("#dzKrom button").forEach((x) => x.classList.toggle("on", x === b));
  };
  $("#dzIptal").onclick = () => { duzeltmeAcik = false; showDetail(rows.find((x) => x.kalem_id === r.kalem_id) || r); };
  $("#dzKaydet").onclick = async () => {
    const pat = $("#dzPat").value.trim();
    const blok = $("#dzBlok").value.trim();
    const uzman = $("#dzUzman").value;
    if (!pat) { toast("Patoloji no boş olamaz", true); return; }
    const degisiklik = {}, satirlar = [];
    if (pat !== r.patoloji_no) { degisiklik.patoloji_no = pat; satirlar.push(`Patoloji no: ${r.patoloji_no} → ${pat}`); }
    const konsEl = $("#dzKons");
    if (konsEl && konsEl.value.trim() !== (r.kons_no || "")) {
      const k = konsEl.value.trim() || null;
      degisiklik.kons_no = k;
      satirlar.push(`Konsültasyon no: ${r.kons_no || "—"} → ${k || "—"}`);
    }
    if (blok !== (r.blok_no || "")) {
      const hedef = [r, ...($("#dzBlokHepsi") && $("#dzBlokHepsi").checked ? ayniBlok : [])];
      degisiklik.bloklar = hedef.map((x) => ({ kalem_id: x.kalem_id, blok_no: blok }));
      satirlar.push(`Blok: ${r.blok_no || "—"} → ${blok || "—"} (${hedef.map((x) => x.test_adi).join(", ")})`);
    }
    if ((uzman || null) !== (r.uzman_id || null)) {
      degisiklik.uzman_id = uzman || null;
      satirlar.push(`Uzman adına: ${r.uzman_adi || "—"} → ${uzman ? (uzmanlar.find((u) => u.id === uzman) || {}).ad_soyad || "?" : "—"}`);
    }
    if (oncelik !== r.oncelik) { degisiklik.oncelik = oncelik; satirlar.push(`Öncelik: ${PRIO[r.oncelik][1]} → ${PRIO[oncelik][1]}`); }
    const yeniTest = testKilit ? "" : $("#dzTest").value;
    let faturaNotu = "";
    if (yeniTest && yeniTest !== mevcutTestId) {
      const t = testById.get(yeniTest);
      degisiklik.testler = [{ kalem_id: r.kalem_id, test_id: yeniTest }];
      satirlar.push(`Test: ${r.test_adi} → ${t ? t.ad : "?"}${t && t.grup !== r.grup ? ` (${grupAd(r.grup)} → ${grupAd(t.grup)} — kalem o grubun listesine geçer)` : ""}`);
      if (faturaGirildi) faturaNotu = "\n\n⚠ Bu istemin faturası girildi, düzeltme fatura özetini değiştirir. Fatura işareti kaldırılacak, sekreter Hizmetler'de yeniden görecek.";
    }
    // Kromojen ayrı RPC (kalem_kromojen_duzelt); test İHK dışına geçiyorsa yok sayılır.
    const yeniTestGrup = degisiklik.testler ? (testById.get(yeniTest) || {}).grup : r.grup;
    const kromDegisti = Boolean($("#dzKrom")) && kromojen !== (r.kromojen || "dab") && kromojenGrubu(yeniTestGrup);
    if (kromDegisti) satirlar.push(`Kromojen: ${r.kromojen === "kirmizi" ? "Kırmızı" : "DAB"} → ${kromojen === "kirmizi" ? "Kırmızı" : "DAB"}`);
    if (!satirlar.length) { toast("Değişiklik yok"); return; }
    if (!confirm(`Şu düzeltmeler kaydedilecek ve kayda geçecek (geri alınamaz, yalnız yeniden düzeltilebilir):\n\n${satirlar.join("\n")}${faturaNotu}\n\nDevam edilsin mi?`)) return;
    $("#dzKaydet").disabled = true;
    try {
      let sonuc = null;
      if (Object.keys(degisiklik).length) sonuc = await Api.istemDuzelt(r.istem_id, degisiklik);
      if (kromDegisti) {
        await Api.kromojenDuzelt(r.kalem_id, kromojen);
        if (sonuc && sonuc.duzeltilen != null) sonuc.duzeltilen += 1;
      }
      toast(`Düzeltildi — ${sonuc && sonuc.duzeltilen != null ? sonuc.duzeltilen : satirlar.length} değişiklik kayda geçti${sonuc && sonuc.fatura_kaldirildi ? " · fatura işareti kaldırıldı" : ""}`);
      duzeltmeAcik = false;
      await loadQueue(); // açık detayı da yeniler
    } catch (e) {
      toast(e && e.code === "42501" && /Bekleyen/.test(e.message || "") ? e.message
        : e && e.code === "42501" ? "Bu istemi yalnız giren kişi ya da yönetici düzeltebilir" : (e && e.message) || "Düzeltilemedi", true);
      const b = $("#dzKaydet"); if (b) b.disabled = false;
    }
  };
  $("#dzPat").focus();
}

// ================================================================
// "YAZIYOR…" — Supabase Realtime Presence, private kanal "istem-yaziyor"
// (yaziyor_sema.sql: yalnız oturum açmış kullanıcılar). Tablo yok.
//   anahtar: sekme kimliği · yük: { kullanici_id, kisaltma, ad_soyad,
//   patoloji_no, gruplar, sepet, sepet_patlar, zaman }
// İstek Ver formunda patoloji no doluyken yayınlanır ve her etkileşimde
// (en fazla 15 sn'de bir) tazelenir; kanal yeniden bağlanınca ve sekme tekrar
// görünür olunca yeniden yayınlanır. Patoloji no YALNIZ istem gönderilince,
// form kapanınca ya da 2 dk hiç etkileşim olmayınca (ve çıkışta) düşer.
// Sepette vaka varken yayın sürer ("FD · 4 vaka hazırlıyor…"); sepet
// boşalınca (toplu gönderim / boşaltma) ya da çıkışta kalkar.
// Herkes dinler; kişinin kendisi listelenmez. Kişi başına tek kayıt.
// ================================================================
const YAZIYOR_SURE = 2 * 60 * 1000;   // SON etkileşimden sonra yayın kalkar
const YAZIYOR_TAZELE = 30 * 1000;     // değişmese de en fazla bu aralıkla yeniden yayın
// GEÇİCİ debug: konsolda "[yazıyor]" önekli kanal / track / untrack / sync
// olayları ve hareketsizlik / sekme görünürlüğü. Sorun çözülünce false.
const YAZIYOR_DEBUG = false;
const ylog = (...a) => { if (YAZIYOR_DEBUG) console.info("[yazıyor]", new Date().toLocaleTimeString("tr-TR"), ...a); };
const SEKME_KEY = window.crypto && crypto.randomUUID ? crypto.randomUUID() : `s${Date.now()}${Math.random().toString(36).slice(2)}`;
const yaziyorFormAcik = () => Boolean($("#mPat"));
let yaziyorSonEtkilesim = 0; // formdaki son etkileşim (patoloji no bundan 2 dk sonra düşer)
function yaziyorBaslat() {
  if (yaziyorKanal || !Api.yaziyorKanali) return;
  try {
    yaziyorKanal = Api.yaziyorKanali(SEKME_KEY, { onSync: yaziyorSync, onDurum: yaziyorKanalDurumu, log: ylog });
  } catch (e) { ylog("kanal açılamadı", e && e.message); yaziyorKanal = null; }
}
function yaziyorKapat() {
  yaziyorBirak();
  if (yaziyorKanal) { try { yaziyorKanal.kapat(); } catch (e) { /* önemli değil */ } }
  yaziyorKanal = null;
  yazanlar = [];
  yaziyorGoster();
}
// Kişi başına tek kayıt (iki sekme = tek satır): formlarda yazılan patoloji
// no'lar birleşir; sepet bilgisi en son yayından (sekmeler aynı sepeti paylaşır).
function yaziyorSync(durum) {
  const kisiler = new Map();
  Object.values(durum || {}).forEach((liste) => (liste || []).forEach((m) => {
    if (!m || !(m.patoloji_no || m.sepet > 0) || (session && m.kullanici_id === session.id)) return;
    let v = kisiler.get(m.kullanici_id);
    if (!v) { v = { kullanici_id: m.kullanici_id, patlar: [], gruplar: [], sepet: 0, sepet_patlar: [], zaman: 0, sepetZaman: -1 }; kisiler.set(m.kullanici_id, v); }
    if ((m.zaman || 0) >= v.zaman) { v.zaman = m.zaman || 0; v.kisaltma = m.kisaltma; v.ad_soyad = m.ad_soyad; }
    if (m.patoloji_no && !v.patlar.some((p) => patNorm(p) === patNorm(m.patoloji_no))) v.patlar.push(m.patoloji_no);
    (m.gruplar || []).forEach((g) => { if (!v.gruplar.includes(g)) v.gruplar.push(g); });
    if ((m.zaman || 0) > v.sepetZaman) { v.sepetZaman = m.zaman || 0; v.sepet = m.sepet || 0; v.sepet_patlar = m.sepet_patlar || []; }
  }));
  yazanlar = [...kisiler.values()].filter((v) => v.patlar.length || v.sepet > 0).sort((a, b) => a.zaman - b.zaman);
  yaziyorGoster();
}
// Kanal (yeniden) bağlandı: sunucu kopan bağlantının kaydını siler; Api son
// isteneni yeniden uygular — burada yalnız kayıt düşülür.
function yaziyorKanalDurumu(status) {
  if (status === "SUBSCRIBED" && yaziyorFormAcik() && yaziyorSon !== null) ylog("kanal bağlandı → yayın yeniden uygulandı");
}
// Formdaki her etkileşim (railIzle — yakalama aşamasında: tuş, tıklama,
// seçim, odak; alt düğmeler dahil): 2 dk sayacı baştan başlar; yayın
// değişiklik varsa 400 ms sonra, değişmese de en fazla 15 sn'de bir tazelenir.
function yaziyorEtkilesim() {
  if (!yaziyorFormAcik()) return;
  yaziyorSonEtkilesim = Date.now();
  clearTimeout(yaziyorBosTimer);
  // 2 dk sonra patoloji no düşer; sepet doluysa "N vaka hazırlıyor…" sürer.
  yaziyorBosTimer = setTimeout(() => { ylog("2 dk etkileşim yok → patoloji no yayından kalkıyor"); yaziyorYayinla(true); }, YAZIYOR_SURE);
  if (yaziyorSon !== null && Date.now() - yaziyorSonGonderim >= YAZIYOR_TAZELE) { yaziyorYayinla(false); return; }
  clearTimeout(yaziyorTimer);
  yaziyorTimer = setTimeout(() => yaziyorYayinla(false), 400);
}
function yaziyorYayinla(zorla) {
  const inp = $("#mPat");
  const simdi = Date.now();
  const pat = inp && simdi - yaziyorSonEtkilesim < YAZIYOR_SURE ? inp.value.trim() : "";
  const sepet = sepetOku();
  if ((!pat && !sepet.length) || !session || !yaziyorKanal) { yaziyorBirak(); return; }
  const gruplar = [...new Set([...(pat ? collectPickedTestler() : []), ...sepet.flatMap((v) => v.testler || [])].map((t) => t.grup))];
  const sepetPatlar = sepet.map((v) => v.patoloji_no);
  const imza = JSON.stringify([pat, gruplar, sepetPatlar]);
  if (!zorla && imza === yaziyorSon && simdi - yaziyorSonGonderim < YAZIYOR_TAZELE) return;
  if (pat) {
    // Patoloji no yayındayken 2 dk sayacı çalışır (form dışından gelen yayın da).
    clearTimeout(yaziyorBosTimer);
    yaziyorBosTimer = setTimeout(() => { ylog("2 dk etkileşim yok → patoloji no yayından kalkıyor"); yaziyorYayinla(true); }, Math.max(0, YAZIYOR_SURE - (simdi - yaziyorSonEtkilesim)) + 50);
  }
  yaziyorSon = imza;
  yaziyorSonGonderim = simdi;
  yaziyorKanal.yayinla({ kullanici_id: session.id, kisaltma: session.kisaltma || initials(session.ad_soyad), ad_soyad: session.ad_soyad, patoloji_no: pat || null, gruplar, sepet: sepet.length, sepet_patlar: sepetPatlar, zaman: simdi });
}
function yaziyorBirak() {
  clearTimeout(yaziyorTimer);
  clearTimeout(yaziyorBosTimer);
  if (yaziyorSon !== null && yaziyorKanal) yaziyorKanal.yayinla(null);
  yaziyorSon = null;
  yaziyorSonGonderim = 0;
}
window.addEventListener("pagehide", () => yaziyorBirak());
// Sekme yeniden görünür: form açık ve patoloji no doluysa (dönmek de etkileşim
// sayılır — 2 dk sayacı baştan) ya da sepet doluysa yayın hemen yenilenir.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !session) return;
  const formda = yaziyorFormAcik() && $("#mPat").value.trim();
  if (!formda && !sepetOku().length) return;
  ylog("sekme göründü → yeniden yayın");
  if (formda) yaziyorEtkilesim();
  yaziyorYayinla(true);
});

const yaziyorKimler = (l) => l.map((y) => y.ad_soyad || y.kisaltma || "?").join(", ");
// Şerit (İş Kuyruğu üstü) + aynı vakanın satırlarında "✎ yazılıyor" işareti.
// Tablo yeniden çizilmez; yalnız işaretler eklenir/kalkar.
// Kişinin yazdığı / sepetinde biriktirdiği bütün vakalar.
const yaziyorPatlari = (y) => [...y.patlar, ...(y.sepet_patlar || [])];
function yaziyorGoster() {
  const el = $("#yaziyorSerit");
  if (el) {
    el.classList.toggle("hidden", !yazanlar.length);
    el.innerHTML = yazanlar.map((y) => {
      const grup = y.gruplar && y.gruplar.length ? esc(y.gruplar.map(grupKisa).join(", ")) : "";
      const metin = y.sepet > 0
        ? `${y.sepet} vaka hazırlıyor…${grup || y.patlar.length ? ` <span class="ys-grup">(${[grup, y.patlar.length ? `şu an ${esc(y.patlar.join(", "))}` : ""].filter(Boolean).join(" · ")})</span>` : ""}`
        : `${esc(y.patlar.join(", "))} için istem yazıyor…${grup ? ` <span class="ys-grup">(${grup})</span>` : ""}`;
      const ipucu = y.sepet > 0 ? `${y.ad_soyad || ""} — sepette: ${(y.sepet_patlar || []).join(", ")}` : (y.ad_soyad || "");
      return `<span class="ys-kayit" title="${esc(ipucu)}"><b>${esc(y.kisaltma || "?")}</b> · ${metin}</span>`;
    }).join("");
  }
  const harita = new Map();
  yazanlar.forEach((y) => new Set(yaziyorPatlari(y).map(patNorm)).forEach((k) => { if (!harita.has(k)) harita.set(k, []); harita.get(k).push(y); }));
  $$("#rows .c-pat").forEach((td) => {
    const l = harita.get(patNorm(td.querySelector(".pat-no")?.dataset.pat));
    let isaret = td.querySelector(".yaziyor-isaret");
    if (!l) { if (isaret) isaret.remove(); return; }
    if (!isaret) {
      td.insertAdjacentHTML("beforeend", `<span class="yaziyor-isaret">✎ yazılıyor</span>`);
      isaret = td.querySelector(".yaziyor-isaret");
    }
    isaret.title = `${yaziyorKimler(l)} şu anda bu vaka için istem yazıyor`;
  });
}
// Yazdırılacak listede şu an başkasının istem yazdığı vaka varsa sorar.
function yaziyorYazdirOnayi(patlar) {
  if (!yazanlar.length || !patlar || !patlar.length) return true;
  const liste = new Set(patlar.map(patNorm));
  const yazilan = [...new Set(yazanlar.flatMap(yaziyorPatlari).filter((p) => liste.has(patNorm(p))))];
  if (!yazilan.length) return true;
  return confirm(`${yazilan.join(", ")} için hâlâ istem yazılıyor, yine de yazdırılsın mı?`);
}

// ================================================================
// DUYURULAR / UYARILAR (duyuru_sema.sql) — istemden bağımsız.
// Aktif: cozuldu_at boş VE (bitis_at boş YA DA gelecekte). Liste sunucudan
// (duyuru_v.aktif — veritabanı saati) gelir; bitiş saati ekran açıkken de
// dolabileceği (veritabanı değişmez, canlı olay gelmez) için dakikada bir
// burada da süzülür.
// Gizleme: yalnız BİLGİ, kişi başına. Gizlenen bilgi duyurusu şeritte ve
// bağlamsal yerlerde (form, kuyruk, detay) görünmez — panelde
// "Gizlediklerin" altında, sayfada "Göster" ile.
// Bağlamsal: test seçici (! işareti), form içi kutu, kritik onayı (İstek Ver,
// Sepete ekle; Toplu gönder'de yalnız sonradan çıkanlar), İş Kuyruğu ⚠,
// detay paneli, Tekrar İste uyarısı, Çalışma Listesi çıktısı.
// ================================================================
let DUYURULAR = [];             // aktif duyurular (duyuru_v satırları)
let duyuruVar = false;          // tablo var mı (duyuru_sema.sql çalışmış mı)
let duyuruUnsub = null, duyuruReloadTimer = null, duyuruSaat = null, duyuruImza = "";
let duyuruPanelAcik = false, dyBagli = false, dyGizliAcik = false, dyBekleyenCizim = false;
let dyArsiv = null, dyArsivLimit = 100, dySekme = "aktif", dyFiltreTest = "", dyFiltreCihaz = "";
const dyGuncTaslak = new Map();      // duyuru id → açık "Güncelleme ekle" metni
const dyBenimDegisikligim = new Map(); // id → zaman: kendi değişikliğimin canlı olayı bildirim üretmesin
const DY_ONEM = {
  kritik: { ad: "KRİTİK", kisa: "Kritik", sira: 0 },
  uyari: { ad: "UYARI", kisa: "Uyarı", sira: 1 },
  bilgi: { ad: "BİLGİ", kisa: "Bilgi", sira: 2 },
};
const dyOnem = (d) => DY_ONEM[d && d.onem] || DY_ONEM.bilgi;
const duyuruAktifMi = (d) => Boolean(d) && !d.cozuldu_at && (!d.bitis_at || Date.parse(d.bitis_at) > Date.now());
const duyuruGorunur = (d) => duyuruAktifMi(d) && !(d.onem === "bilgi" && d.gizledim);
const duyuruSirala = (a, b) => dyOnem(a).sira - dyOnem(b).sira || Date.parse(b.created_at) - Date.parse(a.created_at);
const gorunurDuyurular = () => (duyuruVar ? DUYURULAR.filter(duyuruGorunur).sort(duyuruSirala) : []);
const gorunurImza = () => gorunurDuyurular().map((d) => d.id + d.onem).join(",");
const gunAy = (iso) => { const d = new Date(iso); return `${iki(d.getDate())}.${iki(d.getMonth() + 1)}`; };
function katalogTest(id) {
  if (!id) return null;
  for (const l of Object.values(CAT)) { const t = (l || []).find((x) => x.id === id); if (t) return t; }
  return null;
}
const dyTestAd = (d) => d.test_adi || katalogTest(d.test_id)?.ad || "";
const duyuruKisa = (d) => `${dyTestAd(d) ? dyTestAd(d) + " — " : ""}${d.baslik}`;
const dyKisi = (ad, kisaltma) => kisaltma || (ad ? initials(ad) : "?");
const dyBul = (id) => DUYURULAR.find((d) => d.id === id) || (dyArsiv || []).find((d) => d.id === id) || null;
const dyBenim = (id) => { if (id) dyBenimDegisikligim.set(id, Date.now()); };
// Bir testin / kalemin (test ya da atanmış cihaz) aktif ve görünür duyuruları, önem sırasıyla.
const testDuyurulari = (testId) => (testId ? gorunurDuyurular().filter((d) => d.test_id === testId) : []);
const kalemDuyurulari = (r) => (r ? gorunurDuyurular().filter((d) => (d.test_id && d.test_id === r.test_id) || (d.cihaz_id && d.cihaz_id === r.cihaz_id)) : []);
// Kritik onayı için: verilen testlere bağlı aktif kritik duyurular (kritik gizlenemez).
const kritikDuyurular = (testIdler) => gorunurDuyurular().filter((d) => d.onem === "kritik" && d.test_id && testIdler.includes(d.test_id));
// Düzenleme / Çözüldü / yeniden açma: yazan kişi, teknisyen, yönetici (RLS de öyle).
const canDuyuruDuzenle = (d) => Boolean(session && d) && (d.yazan_id === session.id || yetki("duyuru_yonet"));
const dyHata = (e) => (e && (e.code === "42501" || /row-level security|yetki/i.test(String(e.message || ""))) ? " — bu işlem için yetkiniz yok" : "");

// ---------------- Yükleme, canlı güncelleme ----------------
async function duyurulariYukle() {
  if (!session || !Api.getDuyurular) return;
  let l;
  try { l = await Api.getDuyurular({ aktif: true }); } catch (e) { return; } // geçici bağlantı sorunu: eldekiyle devam
  if (!session) return;
  duyuruVar = l !== null;
  DUYURULAR = l || [];
  duyuruUygula();
}
function duyuruBaslat() {
  duyurulariYukle(); // canlı değişiklik: duyuruCanli (tek kanal)
  clearInterval(duyuruSaat);
  duyuruSaat = setInterval(() => { if (duyuruVar && gorunurImza() !== duyuruImza) duyuruUygula(); }, 60000);
}
function duyuruKapat() {
  if (duyuruUnsub) { try { duyuruUnsub(); } catch (e) { /* önemli değil */ } duyuruUnsub = null; }
  clearInterval(duyuruSaat); duyuruSaat = null;
  clearTimeout(duyuruReloadTimer);
  DUYURULAR = []; duyuruVar = false; dyArsiv = null; duyuruImza = ""; dyGuncTaslak.clear();
  dsSifirla();
  duyuruPaneliKapat();
  const b = $("#duyuruBildirim"); if (b) b.hidden = true;
  renderDuyuruSerit();
  const nav = $('#nav a[data-page="duyurular"]'); if (nav) nav.classList.add("hidden");
  const say = $("#dyNavSay"); if (say) say.hidden = true;
}
function duyuruDegisti(p) {
  try { duyuruOlayi(p); } catch (e) { /* bildirim üretilemedi — liste yine yenilenir */ }
  clearTimeout(duyuruReloadTimer);
  duyuruReloadTimer = setTimeout(async () => {
    await duyurulariYukle();
    if (currentPage === "duyurular" && dySekme === "arsiv") duyuruArsiviYukle();
  }, 250);
}
// Canlı olay: yeni (ya da kritiğe yükseltilen / yeniden açılan) kritik → ekran
// bildirimi (yazan / değiştiren kişide değil); teste bağlı duyuru çözüldü →
// o testi son 7 günde istemiş kişiye kısa bildirim.
function duyuruOlayi(p) {
  if (!p || p.table !== "duyurular" || !p.new || !p.new.id || !session) return;
  const n = p.new, once = DUYURULAR.find((d) => d.id === n.id);
  const benim = Date.now() - (dyBenimDegisikligim.get(n.id) || 0) < 15000;
  const simdiKritik = n.onem === "kritik" && duyuruAktifMi(n);
  const onceKritik = Boolean(once) && once.onem === "kritik" && duyuruAktifMi(once);
  if (simdiKritik && !onceKritik) {
    dsSerit.atla = { id: n.id, zaman: Date.now() }; // liste yenilenince şerit hemen ona geçer
    if (n.yazan_id !== session.id && !benim) kritikBildir({ ...n, test_adi: once?.test_adi });
  }
  if (p.eventType === "UPDATE" && n.cozuldu_at && once && !once.cozuldu_at && n.test_id && n.cozen_id !== session.id && !benim && Api.testiSonGunlerdeIstedim) {
    const ad = once.test_adi || katalogTest(n.test_id)?.ad || n.baslik;
    Api.testiSonGunlerdeIstedim(n.test_id, session.id, 7).then((evet) => { if (evet) toast(`${ad} duyurusu çözüldü`); }).catch(() => {});
  }
}
function kritikBildir(d) {
  const el = $("#duyuruBildirim");
  if (!el) return;
  $("#duyuruBildirimMetin").innerHTML = `<b>Kritik duyuru</b><span class="yb-ozet">${esc(duyuruKisa(d))}</span>`;
  el.dataset.dyId = d.id;
  el.hidden = false;
  el.classList.remove("parla"); void el.offsetWidth; el.classList.add("parla");
  const s = $("#duyuruSerit");
  if (s) { s.classList.remove("parla"); void s.offsetWidth; s.classList.add("parla"); }
  if (sesAcik()) zilCal();
}

// Liste değişti: her görünüm kendini yeniler (tablo yeniden çizilmez).
function duyuruUygula() {
  duyuruImza = gorunurImza();
  const nav = $('#nav a[data-page="duyurular"]');
  if (nav) nav.classList.toggle("hidden", !duyuruVar || !session);
  const say = $("#dyNavSay");
  if (say) { const n = gorunurDuyurular().length; say.hidden = !n; say.textContent = n; }
  renderDuyuruSerit();
  if (duyuruPanelAcik) renderDuyuruPanel();
  if (currentPage === "duyurular") { if (duyuruVar) renderDuyuruListesi(); else navigate("kuyruk"); }
  duyuruIsaretleri();
  const r = selId ? rows.find((x) => x.kalem_id === selId) : null;
  const dd = $("#dDuyuru"); if (dd) dd.innerHTML = r ? detayDuyuruHTML(r) : "";
  const dt = $("#dTekrarUyari"); if (dt) dt.innerHTML = r ? tekrarUyariHTML(r) : "";
  if ($("#mPat") && $("#antis")) renderAntis($("#antiSearch")?.value || ""); // seçicideki işaretler + form içi kutu
}

function duyuruArayuzuBagla() {
  if (dyBagli) return;
  dyBagli = true;
  const s = $("#duyuruSerit");
  if (s) {
    s.addEventListener("click", (e) => {
      const ok = e.target.closest("[data-ds-ok]");
      if (ok) { dsGec(Number(ok.dataset.dsOk)); return; } // elle geçiş — sayaç baştan
      const ana = e.target.closest(".ds-ana");
      if (ana) duyuruPaneliAc(ana.dataset.dyId); // gösterilen duyuru panelde açılır
    });
    // Duraklatma: fare üzerindeyken, dokunup basılı tutulurken, klavye odağındayken.
    s.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") dsDuraklat("fare"); });
    s.addEventListener("pointerleave", (e) => dsDevam(e.pointerType === "mouse" ? "fare" : "dokunma"));
    s.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") dsDuraklat("dokunma"); });
    ["pointerup", "pointercancel"].forEach((t) => s.addEventListener(t, (e) => { if (e.pointerType !== "mouse") dsDevam("dokunma"); }));
    s.addEventListener("contextmenu", (e) => { if (dsSerit.dur.has("dokunma")) e.preventDefault(); }); // uzun basış menü açmasın
    s.addEventListener("focusin", (e) => { if (e.target.matches && e.target.matches(":focus-visible")) dsDuraklat("odak"); });
    s.addEventListener("focusout", (e) => { if (!s.contains(e.relatedTarget)) dsDevam("odak"); });
  }
  // Sekme arka plandayken zamanlayıcı durur; dönünce kalan süreden devam eder.
  if (document.visibilityState === "hidden") dsDuraklat("gizli");
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") dsDuraklat("gizli"); else dsDevam("gizli"); });
  const bg = $("#duyuruBildirimGoster"); if (bg) bg.onclick = () => { const b = $("#duyuruBildirim"); b.hidden = true; duyuruPaneliAc(b.dataset.dyId); };
  const bk = $("#duyuruBildirimKapat"); if (bk) bk.onclick = () => { $("#duyuruBildirim").hidden = true; };
  document.addEventListener("click", (e) => { const x = e.target.closest && e.target.closest("[data-dy-panel]"); if (x) { e.preventDefault(); duyuruPaneliAc(x.dataset.dyPanel || null); } });
}

// ---------------- Üst şerit: otomatik geçiş ----------------
// Görünür aktif duyurular önem sırasıyla (kritik → uyarı → bilgi; eşitse en
// yeni) döner: kritik 8, uyarı 6, bilgi 5 sn kalır, ~300 ms yumuşak geçişle
// (yukarı kayıp solarak; "hareketi azalt" açıksa animasyonsuz) sıradakine
// geçer, sondan başa döner. Şerit rengi gösterilen duyurunun önemi.
// Duraklar: fare üzerindeyken, dokunup basılı tutulurken, klavye odağı
// içindeyken, sekme arka plandayken — dönünce KALAN süreden devam eder.
// ‹ › elle geçer, süre o andan baştan sayılır. Yeni kritik gelince hemen ona
// atlanır. Tek duyuruda geçiş, ok ve sayaç yok.
const DS_SURE = { kritik: 8000, uyari: 6000, bilgi: 5000 };
const dsSerit = { id: null, idx: 0, aktif: false, timer: null, bitis: 0, kalan: 0, dur: new Set(), atla: null, gecis: null };
const dsSure = (d) => DS_SURE[d && d.onem] || DS_SURE.bilgi;
const azHareket = () => Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
// Süre sayacı: duraklatılmışsa yalnız kalan süre saklanır.
function dsZamanla(ms) {
  clearTimeout(dsSerit.timer);
  dsSerit.timer = null;
  dsSerit.kalan = ms;
  if (dsSerit.dur.size || !dsSerit.aktif) return;
  dsSerit.bitis = Date.now() + ms;
  dsSerit.timer = setTimeout(() => { dsSerit.timer = null; dsGec(1); }, ms);
}
function dsDuraklat(neden) {
  if (dsSerit.dur.has(neden)) return;
  dsSerit.dur.add(neden);
  if (dsSerit.timer) {
    clearTimeout(dsSerit.timer);
    dsSerit.timer = null;
    dsSerit.kalan = Math.max(0, dsSerit.bitis - Date.now());
  }
}
function dsDevam(neden) {
  if (!dsSerit.dur.delete(neden) || dsSerit.dur.size || dsSerit.timer || !dsSerit.aktif) return;
  dsZamanla(Math.max(dsSerit.kalan, 300));
}
function dsSifirla() {
  clearTimeout(dsSerit.timer); clearTimeout(dsSerit.gecis);
  Object.assign(dsSerit, { id: null, idx: 0, aktif: false, timer: null, kalan: 0, atla: null, gecis: null });
  ["fare", "dokunma", "odak"].forEach((n) => dsSerit.dur.delete(n));
}
function renderDuyuruSerit() {
  const el = $("#duyuruSerit");
  if (!el) return;
  const l = gorunurDuyurular();
  const yukseklik = (h) => document.documentElement.style.setProperty("--dy-serit-h", `${h}px`); // sağdan kayan panel şeridin altından açılsın
  if (!l.length) { dsSifirla(); el.className = "duyuru-serit hidden"; el.innerHTML = ""; yukseklik(0); return; }
  // Gösterilecek: yeni gelen kritik → gösterilen (listede kaldıysa) → aynı sıradaki.
  const onceki = el.classList.contains("hidden") ? null : dsSerit.id;
  let i = -1;
  if (dsSerit.atla) {
    if (Date.now() - dsSerit.atla.zaman > 15000) dsSerit.atla = null;
    else if ((i = l.findIndex((d) => d.id === dsSerit.atla.id)) >= 0) dsSerit.atla = null;
  }
  if (i < 0) i = l.findIndex((d) => d.id === dsSerit.id);
  if (i < 0) i = Math.min(dsSerit.idx, l.length - 1);
  const yeni = l[i].id !== dsSerit.id;
  dsSerit.idx = i;
  dsSerit.id = l[i].id;
  dsSerit.aktif = l.length > 1;
  dsCiz(el, l, i, yeni && onceki !== null);
  yukseklik(el.offsetHeight);
  if (!dsSerit.aktif) { clearTimeout(dsSerit.timer); dsSerit.timer = null; dsSerit.kalan = 0; return; }
  if (yeni) dsZamanla(dsSure(l[i]));
  else if (!dsSerit.timer) {
    if (dsSerit.kalan <= 0) dsSerit.kalan = dsSure(l[i]);
    if (!dsSerit.dur.size) dsZamanla(dsSerit.kalan);
  }
}
// yon: +1 sonraki, -1 önceki (sondan başa / baştan sona döner).
function dsGec(yon) {
  const el = $("#duyuruSerit");
  const l = gorunurDuyurular();
  if (!el || l.length < 2) { renderDuyuruSerit(); return; }
  let i = l.findIndex((d) => d.id === dsSerit.id);
  if (i < 0) i = dsSerit.idx;
  i = (i + yon + l.length) % l.length;
  dsSerit.idx = i;
  dsSerit.id = l[i].id;
  dsSerit.aktif = true;
  dsCiz(el, l, i, true);
  dsZamanla(dsSure(l[i]));
}
function dsCiz(el, l, i, animasyon) {
  const d = l[i], o = dyOnem(d), coklu = l.length > 1;
  if (!el.querySelector(".ds-ana")) {
    el.innerHTML = `<button type="button" class="ds-ana"><span class="ds-govde"></span></button>`
      + `<span class="ds-nav"><button type="button" class="ds-ok" data-ds-ok="-1" aria-label="Önceki duyuru" title="Önceki duyuru">‹</button>`
      + `<span class="ds-sayac" aria-hidden="true"></span>`
      + `<button type="button" class="ds-ok" data-ds-ok="1" aria-label="Sonraki duyuru" title="Sonraki duyuru">›</button></span>`;
  }
  const ana = el.querySelector(".ds-ana"), govde = el.querySelector(".ds-govde");
  el.querySelector(".ds-nav").hidden = !coklu;
  el.querySelector(".ds-sayac").textContent = coklu ? `${i + 1} / ${l.length}` : "";
  ana.dataset.dyId = d.id;
  ana.title = `${duyuruKisa(d)} — panelde aç`;
  ana.setAttribute("aria-label", `${o.kisa}: ${duyuruKisa(d)}${coklu ? ` (duyuru ${i + 1} / ${l.length})` : ""} — panelde aç`);
  const html = `<span class="ds-ikon" aria-hidden="true">${d.onem === "bilgi" ? "ℹ" : "⚠"}</span><b class="ds-onem">${o.ad}</b><span class="ds-metin">${esc(duyuruKisa(d))}</span>`;
  const uygula = () => {
    govde.innerHTML = html;
    el.className = `duyuru-serit ds-${d.onem}${el.classList.contains("parla") ? " parla" : ""}`;
  };
  clearTimeout(dsSerit.gecis);
  govde.classList.remove("ds-cikiyor", "ds-giriyor");
  if (!animasyon || azHareket()) { uygula(); return; }
  // ~300 ms: 150 ms yukarı kayıp solar, içerik ve renk değişir, 150 ms aşağıdan gelir.
  govde.classList.add("ds-cikiyor");
  dsSerit.gecis = setTimeout(() => {
    uygula();
    govde.classList.remove("ds-cikiyor");
    govde.classList.add("ds-giriyor");
    void govde.offsetWidth;
    govde.classList.remove("ds-giriyor");
  }, 150);
}

// ---------------- Kart (panel + sayfa) ----------------
function duyuruKartHTML(d) {
  const o = dyOnem(d), aktif = duyuruAktifMi(d), yetki = canDuyuruDuzenle(d);
  const testTxt = d.test_id ? `Test: ${esc(dyTestAd(d) || "?")}${d.test_grup ? ` (${esc(grupKisa(d.test_grup))})` : ""}` : "";
  const cihazAd = d.cihaz_adi || CIHAZLAR.find((c) => c.id === d.cihaz_id)?.ad || "?";
  const meta = [
    `<span title="${esc(d.yazan_adi || "")}">${esc(dyKisi(d.yazan_adi, d.yazan_kisaltma))}</span> · ${kisaTarih(d.created_at)}`,
    testTxt, d.cihaz_id ? `Cihaz: ${esc(cihazAd)}` : "",
    d.bitis_at && aktif ? `Bitiş: ${gunAy(d.bitis_at)}` : "",
  ].filter(Boolean).join(" · ");
  const kapanis = d.cozuldu_at
    ? `<div class="dy-kapanis">✓ Çözüldü — <span title="${esc(d.cozen_adi || "")}">${esc(dyKisi(d.cozen_adi, d.cozen_kisaltma))}</span> · ${kisaTarih(d.cozuldu_at)}</div>`
    : !aktif ? `<div class="dy-kapanis">Süresi doldu · ${kisaTarih(d.bitis_at)}</div>` : "";
  const gunc = (d.guncellemeler || []).map((u) => `<li><span class="dy-g-meta"><b title="${esc(u.yazan || "")}">${esc(dyKisi(u.yazan, u.kisaltma))}</b> · ${kisaTarih(u.zaman)}</span> ${esc(u.metin)}</li>`).join("");
  const taslak = dyGuncTaslak.get(d.id);
  const aks = [
    taslak === undefined ? `<button type="button" class="linkbtn" data-dy-gunc="${d.id}">Güncelleme ekle</button>` : "",
    aktif && yetki ? `<button type="button" class="linkbtn" data-dy-coz="${d.id}">Çözüldü</button>` : "",
    yetki ? `<button type="button" class="linkbtn" data-dy-duz="${d.id}">Düzenle</button>` : "",
    aktif && d.onem === "bilgi" && !d.gizledim ? `<button type="button" class="linkbtn" data-dy-gizle="${d.id}" title="Yalnız senin ekranından kalkar">Gizle</button>` : "",
    aktif && d.onem === "bilgi" && d.gizledim ? `<button type="button" class="linkbtn" data-dy-goster="${d.id}">Göster</button>` : "",
    d.cozuldu_at && yetki ? `<button type="button" class="linkbtn" data-dy-yac="${d.id}">Yeniden aç</button>` : "",
    isAdmin() ? `<button type="button" class="linkbtn dy-sil" data-dy-sil="${d.id}">Sil</button>` : "",
  ].filter(Boolean).join("");
  return `<article class="dy-kart dy-${esc(d.onem)}${aktif ? "" : " dy-kapali"}" data-dy="${d.id}">
      <div class="dy-ust"><span class="dy-onem">${o.ad}</span><b class="dy-baslik">${esc(d.baslik)}</b>${d.gizledim && d.onem === "bilgi" ? `<span class="dy-gizli-not">gizledin</span>` : ""}</div>
      ${d.metin ? `<div class="dy-metin">${esc(d.metin)}</div>` : ""}
      <div class="dy-meta">${meta}</div>
      ${kapanis}
      ${gunc ? `<ul class="dy-gunc">${gunc}</ul>` : ""}
      ${taslak !== undefined ? `<div class="dy-gunc-form"><textarea class="finput" data-dy-gunc-metin="${d.id}" maxlength="2000" rows="2" placeholder="Ek bilgi… ör. Yeni lot geldi, deneniyor">${esc(taslak)}</textarea>
        <div class="dy-gunc-btn"><button type="button" class="btn-ghost btn-sm" data-dy-gunc-vazgec="${d.id}">Vazgeç</button><button type="button" class="btn-primary btn-sm" data-dy-gunc-kaydet="${d.id}">Ekle</button></div></div>` : ""}
      <div class="dy-aks">${aks}</div>
    </article>`;
}
// Güncelleme yazılırken (alan odakta) liste yeniden çizilmez; odak çıkınca çizilir.
function dyCizimErtele(kap) {
  const a = document.activeElement;
  if (a && kap.contains(a) && a.matches && a.matches("[data-dy-gunc-metin]")) { dyBekleyenCizim = true; return true; }
  return false;
}
function duyuruYenidenCiz() {
  dyBekleyenCizim = false;
  if (duyuruPanelAcik) renderDuyuruPanel();
  if (currentPage === "duyurular") renderDuyuruListesi();
}
function dyKapBagla(kap) {
  kap.addEventListener("click", duyuruTikla);
  kap.addEventListener("input", (e) => { const t = e.target; if (t.matches && t.matches("[data-dy-gunc-metin]")) dyGuncTaslak.set(t.dataset.dyGuncMetin, t.value); });
  kap.addEventListener("focusout", () => { setTimeout(() => { if (dyBekleyenCizim && !dyCizimErtele(kap)) duyuruYenidenCiz(); }, 250); });
  kap.addEventListener("toggle", (e) => { if (e.target.matches && e.target.matches(".dy-gizli")) dyGizliAcik = e.target.open; }, true);
}
async function duyuruSonrasi() {
  await duyurulariYukle();
  if (currentPage === "duyurular" && dySekme === "arsiv") await duyuruArsiviYukle();
  duyuruYenidenCiz();
}
async function duyuruTikla(e) {
  const yakin = (s) => e.target.closest(s);
  let x;
  if (yakin("[data-dy-yeni]")) { duyuruFormuAc(null); return; }
  if ((x = yakin("[data-dy-daha]"))) { dyArsivLimit += 100; duyuruArsiviYukle(); return; }
  if ((x = yakin("[data-dy-gunc]"))) {
    const id = x.dataset.dyGunc;
    if (!dyGuncTaslak.has(id)) dyGuncTaslak.set(id, "");
    duyuruYenidenCiz();
    const ta = document.querySelector(`[data-dy-gunc-metin="${id}"]`); if (ta) ta.focus();
    return;
  }
  if ((x = yakin("[data-dy-gunc-vazgec]"))) { dyGuncTaslak.delete(x.dataset.dyGuncVazgec); duyuruYenidenCiz(); return; }
  if ((x = yakin("[data-dy-gunc-kaydet]"))) {
    const id = x.dataset.dyGuncKaydet;
    const ta = document.querySelector(`[data-dy-gunc-metin="${id}"]`);
    const metin = (ta ? ta.value : "").trim();
    if (!metin) { toast("Güncelleme metni boş", true); if (ta) ta.focus(); return; }
    x.disabled = true;
    try {
      dyBenim(id);
      await Api.duyuruGuncellemeEkle(id, metin);
      dyGuncTaslak.delete(id);
      toast("Güncelleme eklendi");
      await duyuruSonrasi();
    } catch (err) { x.disabled = false; toast(`Güncelleme eklenemedi${dyHata(err)}`, true); }
    return;
  }
  const islem = async (id, fn, basari) => {
    try { dyBenim(id); await fn(); toast(basari); await duyuruSonrasi(); }
    catch (err) { toast(`İşlem yapılamadı${dyHata(err)}`, true); }
  };
  if ((x = yakin("[data-dy-coz]"))) {
    const d = dyBul(x.dataset.dyCoz); if (!d) return;
    if (!(await onayPenceresi({
      baslik: `"${duyuruKisa(d)}" çözüldü olarak işaretlensin mi?`,
      aciklama: d.test_id ? `Duyuru arşive taşınır; bu testi son 7 günde isteyenlere "${dyTestAd(d)} duyurusu çözüldü" bildirimi gider.` : "Duyuru arşive taşınır.",
      onayMetni: "Çözüldü",
    }))) return;
    islem(d.id, () => Api.duyuruCozuldu(d.id), "Duyuru çözüldü olarak işaretlendi");
    return;
  }
  if ((x = yakin("[data-dy-yac]"))) {
    const d = dyBul(x.dataset.dyYac); if (!d) return;
    if (!(await onayPenceresi({ baslik: `"${duyuruKisa(d)}" yeniden açılsın mı?`, aciklama: d.bitis_at && Date.parse(d.bitis_at) <= Date.now() ? "Bitiş tarihi geçmiş — aktif olması için Düzenle'den bitiş tarihini de değiştirin." : "Duyuru yeniden aktif olur.", onayMetni: "Yeniden aç" }))) return;
    islem(d.id, () => Api.duyuruYenidenAc(d.id), "Duyuru yeniden açıldı");
    return;
  }
  if ((x = yakin("[data-dy-duz]"))) { const d = dyBul(x.dataset.dyDuz); if (d) duyuruFormuAc(d); return; }
  if ((x = yakin("[data-dy-gizle]"))) { const id = x.dataset.dyGizle; islem(id, () => Api.duyuruGizle(id, session.id), "Duyuru gizlendi — yalnız senin ekranından kalktı"); return; }
  if ((x = yakin("[data-dy-goster]"))) { const id = x.dataset.dyGoster; islem(id, () => Api.duyuruGoster(id, session.id), "Duyuru yeniden gösteriliyor"); return; }
  if ((x = yakin("[data-dy-sil]"))) {
    const d = dyBul(x.dataset.dySil); if (!d) return;
    if (!(await onayPenceresi({ baslik: `"${duyuruKisa(d)}" silinsin mi?`, aciklama: "Duyuru ve güncellemeleri kalıcı olarak silinir. Bu geri alınamaz.", onayMetni: "Sil" }))) return;
    islem(d.id, () => Api.duyuruSil(d.id), "Duyuru silindi");
  }
}

// ---------------- Panel (şeride tıklayınca) ----------------
// odakId: panel o duyuruya kaydırılır ve kısa süre vurgulanır (şeritten açılınca).
function duyuruPaneliAc(odakId) {
  if (!duyuruVar || !session) return;
  duyuruPanelAcik = true;
  if (!$("#dyPanelOv")) {
    const ov = document.createElement("div");
    ov.id = "dyPanelOv";
    ov.className = "dy-ov";
    ov.innerHTML = `<div class="dy-panel" role="dialog" aria-modal="true" aria-labelledby="dyPanelBaslik">
        <div class="dy-panel-bas"><h2 id="dyPanelBaslik">Duyurular</h2><button class="btn-primary btn-sm" type="button" data-dy-yeni>+ Yeni duyuru</button><button class="rx" type="button" data-dy-kapat title="Kapat" aria-label="Kapat">×</button></div>
        <div class="dy-panel-govde" id="dyPanelGovde"></div>
        <div class="dy-panel-alt"><button class="linkbtn" type="button" data-dy-sayfa>Tüm duyurular ve arşiv →</button></div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      if (e.target === ov || e.target.closest("[data-dy-kapat]")) { duyuruPaneliKapat(); return; }
      if (e.target.closest("[data-dy-sayfa]")) { duyuruPaneliKapat(); navigate("duyurular"); }
    });
    dyKapBagla(ov.querySelector(".dy-panel"));
    document.addEventListener("keydown", dyPanelTus, true);
  }
  renderDuyuruPanel();
  const kapat = $("#dyPanelOv [data-dy-kapat]"); if (kapat) kapat.focus({ preventScroll: true });
  const kart = odakId ? [...$$("#dyPanelGovde .dy-kart")].find((k) => k.dataset.dy === odakId) : null;
  if (kart) {
    kart.scrollIntoView({ block: "nearest", behavior: azHareket() ? "auto" : "smooth" });
    kart.classList.add("dy-vurgu");
    setTimeout(() => kart.classList.remove("dy-vurgu"), 1800);
  }
}
function dyPanelTus(e) {
  if (e.key !== "Escape" || !$("#dyPanelOv") || document.querySelector(".onay-ov")) return;
  e.preventDefault(); e.stopPropagation();
  duyuruPaneliKapat();
}
function duyuruPaneliKapat() {
  duyuruPanelAcik = false;
  const ov = $("#dyPanelOv"); if (ov) ov.remove();
  document.removeEventListener("keydown", dyPanelTus, true);
}
function renderDuyuruPanel() {
  const g = $("#dyPanelGovde");
  if (!g || dyCizimErtele(g)) return;
  const aktif = gorunurDuyurular();
  const gizli = DUYURULAR.filter((d) => duyuruAktifMi(d) && d.onem === "bilgi" && d.gizledim).sort(duyuruSirala);
  g.innerHTML = (aktif.length ? aktif.map(duyuruKartHTML).join("") : `<div class="dy-bos">Aktif duyuru yok.</div>`)
    + (gizli.length ? `<details class="dy-gizli"${dyGizliAcik ? " open" : ""}><summary>Gizlediklerin (${gizli.length})</summary>${gizli.map(duyuruKartHTML).join("")}</details>` : "");
}

// ---------------- Duyurular sayfası ----------------
function renderDuyurularPage() {
  $("#mainView").innerHTML = `<div class="dy-sayfa" id="dySayfa">
      <div class="page-head">
        <h1>Duyurular</h1>
        <div class="sub">Laboratuvar duyuruları ve uyarılar — teste ya da cihaza bağlı olanlar ilgili ekranlarda da görünür.</div>
        <div class="spacer"></div>
        <button class="btn-primary btn-sm" type="button" data-dy-yeni>+ Yeni duyuru</button>
      </div>
      <div class="dy-sayfa-ust">
        <div class="tabs" id="dyTabs"><button type="button" data-s="aktif">Aktif <span class="count" id="dyAktifSay"></span></button><button type="button" data-s="arsiv">Arşiv</button></div>
        <select class="finput dy-filtre" id="dyFiltreTest" aria-label="Teste göre filtre"></select>
        <select class="finput dy-filtre" id="dyFiltreCihaz" aria-label="Cihaza göre filtre"></select>
      </div>
      <div class="dy-liste" id="dyListe"></div>
    </div>`;
  const kap = $("#dySayfa");
  dyKapBagla(kap);
  $("#dyTabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-s]"); if (!b || b.dataset.s === dySekme) return;
    dySekme = b.dataset.s;
    dyFiltreTest = ""; dyFiltreCihaz = "";
    if (dySekme === "arsiv") { dyArsiv = null; duyuruArsiviYukle(); }
    renderDuyuruListesi();
  });
  $("#dyFiltreTest").onchange = (e) => { dyFiltreTest = e.target.value; renderDuyuruListesi(); };
  $("#dyFiltreCihaz").onchange = (e) => { dyFiltreCihaz = e.target.value; renderDuyuruListesi(); };
  if (dySekme === "arsiv") duyuruArsiviYukle();
  renderDuyuruListesi();
}
function renderDuyuruListesi() {
  const el = $("#dyListe");
  if (!el) return;
  $$("#dyTabs button").forEach((b) => b.classList.toggle("on", b.dataset.s === dySekme));
  const say = $("#dyAktifSay"); if (say) say.textContent = DUYURULAR.filter(duyuruAktifMi).length;
  if (dyCizimErtele(el)) return;
  const kaynak = dySekme === "aktif" ? DUYURULAR.filter(duyuruAktifMi).sort(duyuruSirala) : (dyArsiv || []);
  // Filtre seçenekleri: bu sekmede geçen testler / cihazlar.
  const secenek = (sel, harita, deger, tumu) => {
    if (!sel) return;
    const l = [...harita].sort((a, b) => a[1].localeCompare(b[1], "tr"));
    sel.innerHTML = `<option value="">${tumu}</option>` + l.map(([id, ad]) => `<option value="${esc(id)}"${id === deger ? " selected" : ""}>${esc(ad)}</option>`).join("");
    sel.disabled = !l.length;
  };
  const testler = new Map(), cihazlar = new Map();
  kaynak.forEach((d) => {
    if (d.test_id) testler.set(d.test_id, dyTestAd(d) || "?");
    if (d.cihaz_id) cihazlar.set(d.cihaz_id, d.cihaz_adi || "?");
  });
  if (dyFiltreTest && !testler.has(dyFiltreTest)) dyFiltreTest = "";
  if (dyFiltreCihaz && !cihazlar.has(dyFiltreCihaz)) dyFiltreCihaz = "";
  secenek($("#dyFiltreTest"), testler, dyFiltreTest, "Tüm testler");
  secenek($("#dyFiltreCihaz"), cihazlar, dyFiltreCihaz, "Tüm cihazlar");
  if (dySekme === "arsiv" && dyArsiv === null) { el.innerHTML = `<div class="dy-bos">Yükleniyor…</div>`; return; }
  const l = kaynak.filter((d) => (!dyFiltreTest || d.test_id === dyFiltreTest) && (!dyFiltreCihaz || d.cihaz_id === dyFiltreCihaz));
  const filtreli = dyFiltreTest || dyFiltreCihaz;
  el.innerHTML = l.length
    ? l.map(duyuruKartHTML).join("") + (dySekme === "arsiv" && (dyArsiv || []).length >= dyArsivLimit ? `<button class="btn-ghost btn-sm dy-daha" type="button" data-dy-daha>Daha fazla göster</button>` : "")
    : `<div class="dy-bos">${dySekme === "aktif" ? "Aktif duyuru yok." : "Arşivde duyuru yok."}${filtreli ? " (filtreye uyan)" : ""}</div>`;
}
async function duyuruArsiviYukle() {
  try { const l = await Api.getDuyurular({ aktif: false, limit: dyArsivLimit }); dyArsiv = l || []; }
  catch (e) { if (dyArsiv === null) dyArsiv = []; toast("Arşiv yüklenemedi", true); }
  if (currentPage === "duyurular") renderDuyuruListesi();
}

// ---------------- Yeni / düzenle formu (açılır pencere) ----------------
const tarihInput = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`; };
// Bitiş: seçilen günün sonuna kadar (yerel 23:59:59).
const bitisISO = (v) => { if (!v) return null; const [y, m, g] = v.split("-").map(Number); return new Date(y, m - 1, g, 23, 59, 59).toISOString(); };
function duyuruFormuAc(d) {
  if (document.querySelector(".dy-form-ov")) return;
  let onem = d ? d.onem : "bilgi", testId = d ? d.test_id : null;
  const testAdlari = d && d.test_id ? { ad: dyTestAd(d), grup: d.test_grup } : null;
  const cihazlar = CIHAZLAR.filter((c) => c.aktif !== false || (d && c.id === d.cihaz_id));
  const ov = document.createElement("div");
  ov.className = "onay-ov dy-form-ov";
  ov.innerHTML = `<form class="onay-kutu dy-form" role="dialog" aria-modal="true" aria-labelledby="dyFormBaslik" novalidate>
      <h3 id="dyFormBaslik">${d ? "Duyuruyu düzenle" : "Yeni duyuru"}</h3>
      <label class="m-label" for="dyBaslik">Başlık</label>
      <input class="finput" id="dyBaslik" maxlength="200" placeholder="ör. Çalışmıyor" value="${esc(d ? d.baslik : "")}">
      <label class="m-label" for="dyMetin">Metin</label>
      <textarea class="finput" id="dyMetin" maxlength="4000" rows="3" placeholder="Ayrıntı (isteğe bağlı)">${esc(d ? d.metin : "")}</textarea>
      <p class="m-label">Önem</p>
      <div class="dy-onem-sec" id="dyOnem">${["bilgi", "uyari", "kritik"].map((k) => `<button type="button" data-o="${k}" class="dy-o-${k}${k === onem ? " on" : ""}" aria-pressed="${k === onem}">${DY_ONEM[k].kisa}</button>`).join("")}</div>
      <label class="m-label" for="dyTestAra">Test (isteğe bağlı)</label>
      <div class="dy-test-sec"><div id="dyTestSecili"></div>
        <input class="finput" id="dyTestAra" placeholder="Katalogda ara… ör. CD3" autocomplete="off">
        <div class="dy-test-sonuc" id="dyTestSonuc"></div></div>
      <label class="m-label" for="dyCihaz">Cihaz (isteğe bağlı)</label>
      <select class="finput" id="dyCihaz"><option value="">— cihaz yok —</option>${cihazlar.map((c) => `<option value="${esc(c.id)}"${d && d.cihaz_id === c.id ? " selected" : ""}>${esc(c.ad)}</option>`).join("")}</select>
      <label class="m-label" for="dyBitis">Bitiş tarihi (isteğe bağlı — o günün sonuna kadar)</label>
      <input class="finput" type="date" id="dyBitis" value="${d && d.bitis_at ? tarihInput(d.bitis_at) : ""}" min="${tarihInput(new Date().toISOString())}">
      <div class="onay-btns"><button type="button" class="btn-ghost" data-dy-iptal>Vazgeç</button><button type="submit" class="btn-primary" id="dyKaydet">${d ? "Kaydet" : "Yayınla"}</button></div>
    </form>`;
  document.body.appendChild(ov);
  const kapat = () => { document.removeEventListener("keydown", tus, true); ov.remove(); };
  const tus = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); kapat(); } };
  document.addEventListener("keydown", tus, true);
  const tumTestler = Object.values(CAT).flat().filter(Boolean);
  const secili = () => {
    const t = katalogTest(testId) || (testId && testAdlari) || null;
    $("#dyTestSecili").innerHTML = testId ? `<span class="bchip">${esc(t ? t.ad : "?")}${t && t.grup ? ` (${esc(grupKisa(t.grup))})` : ""} <span class="x" data-dy-test-sil role="button" aria-label="Testi kaldır">×</span></span>` : "";
  };
  const ara = () => {
    const q = aramaNorm($("#dyTestAra").value);
    const l = q ? tumTestler.filter((t) => aramaNorm(t.ad).includes(q)).slice(0, 8) : [];
    $("#dyTestSonuc").innerHTML = l.map((t) => `<button type="button" data-dy-t="${esc(t.id)}">${esc(t.ad)}${t.klon ? ` <small>${esc(t.klon)}</small>` : ""} <small>· ${esc(grupKisa(t.grup))}</small></button>`).join("")
      + (q && !l.length ? `<div class="dy-test-yok">Katalogda yok</div>` : "");
  };
  secili();
  $("#dyTestAra").addEventListener("input", ara);
  ov.addEventListener("click", (e) => {
    if (e.target === ov || e.target.closest("[data-dy-iptal]")) { kapat(); return; }
    const o = e.target.closest("[data-o]");
    if (o) { onem = o.dataset.o; ov.querySelectorAll("#dyOnem button").forEach((b) => { b.classList.toggle("on", b === o); b.setAttribute("aria-pressed", String(b === o)); }); return; }
    const t = e.target.closest("[data-dy-t]");
    if (t) { testId = t.dataset.dyT; $("#dyTestAra").value = ""; ara(); secili(); return; }
    if (e.target.closest("[data-dy-test-sil]")) { testId = null; secili(); }
  });
  ov.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const baslik = $("#dyBaslik").value.trim();
    if (!baslik) { toast("Başlık gerekli", true); $("#dyBaslik").focus(); return; }
    const v = { baslik, metin: $("#dyMetin").value.trim(), onem, test_id: testId || null, cihaz_id: $("#dyCihaz").value || null, bitis_at: bitisISO($("#dyBitis").value) };
    if (v.bitis_at && Date.parse(v.bitis_at) <= Date.now()) { toast("Bitiş tarihi geçmişte olamaz", true); return; }
    const btn = $("#dyKaydet"); btn.disabled = true;
    try {
      let id;
      if (d) { id = d.id; dyBenim(id); await Api.duyuruGuncelle(id, v); }
      else { id = await Api.duyuruEkle(v); dyBenim(id); }
      if (v.onem === "kritik" && (!d || d.onem !== "kritik")) dsSerit.atla = { id, zaman: Date.now() };
      kapat();
      toast(d ? "Duyuru güncellendi" : v.onem === "kritik" ? "Kritik duyuru yayınlandı — herkese bildirim gidiyor" : "Duyuru yayınlandı");
      await duyuruSonrasi();
    } catch (err) {
      btn.disabled = false;
      toast(`Duyuru kaydedilemedi${dyHata(err)}`, true);
    }
  });
  setTimeout(() => $("#dyBaslik").focus(), 0);
}

// ---------------- Bağlamsal gösterim ----------------
// Test seçici çipi: kritikte kırmızı, uyarıda turuncu "!".
function testDuyuruIsareti(testId) {
  const d = testDuyurulari(testId).find((x) => x.onem !== "bilgi");
  if (!d) return "";
  const m = `${dyOnem(d).kisa} duyuru: ${d.baslik}`;
  return `<span class="dy-cip dy-${d.onem}" title="${esc(m)}" aria-label="${esc(m)}">!</span>`;
}
// İstek Ver formu: seçili testlere bağlı duyurular (seçilenlerin altında).
function renderFormDuyurulari() {
  const el = $("#formDuyurular");
  if (!el) return;
  const ids = [...selectedTests.keys()];
  const l = gorunurDuyurular().filter((d) => d.test_id && ids.includes(d.test_id));
  el.innerHTML = l.map((d) => `<div class="dy-kutu dy-${d.onem}"><div class="dy-kutu-bas"><span class="dy-onem">${dyOnem(d).ad}</span> <b>${esc(duyuruKisa(d))}</b></div>${d.metin ? `<div class="dy-kutu-metin">${esc(d.metin)}</div>` : ""}<div class="dy-kutu-meta">${esc(dyKisi(d.yazan_adi, d.yazan_kisaltma))} · ${kisaTarih(d.created_at)}</div></div>`).join("");
}
// "CD3 için kritik duyuru var: çalışmıyor. Yine de istensin mi?"
function kritikOnayi(l, onayMetni) {
  const tek = l.length === 1;
  return onayPenceresi({
    baslik: tek ? `${dyTestAd(l[0])} için kritik duyuru var: ${l[0].baslik}` : "Seçilen testlerde kritik duyuru var",
    aciklama: "Yine de istensin mi?",
    liste: tek ? [] : l.map((d) => `${dyTestAd(d)} — ${d.baslik}`),
    onayMetni,
    tekSutun: true,
  });
}
// İş Kuyruğu: tamamlanmamış satırda test (ya da atanmış cihaz) duyurusu → ⚠
function duyuruSatirIsaretiHTML(r) {
  if (!r || r.durum === "tamamlandi") return "";
  const l = kalemDuyurulari(r);
  if (!l.length) return "";
  const m = l.map((d) => `${dyOnem(d).kisa}: ${duyuruKisa(d)}`).join("\n");
  return `<span class="dy-isaret dy-${l[0].onem}" title="${esc(m)}" aria-label="${esc(m)}">${l[0].onem === "bilgi" ? "ℹ" : "⚠"}</span>`;
}
function duyuruIsaretleri() {
  const tb = $("#rows");
  if (!tb) return;
  const trs = tb.querySelectorAll("tr[data-kalem]");
  if (!trs.length) return;
  const byId = new Map(rows.map((r) => [r.kalem_id, r]));
  trs.forEach((tr) => {
    const td = tr.querySelector(".c-test");
    if (!td) return;
    const html = duyuruSatirIsaretiHTML(byId.get(tr.dataset.kalem));
    const eski = td.querySelector(".dy-isaret");
    if (eski && eski.outerHTML === html) return;
    if (eski) eski.remove();
    if (!html) return;
    const tf = td.querySelector(".tf");
    if (tf) tf.insertAdjacentHTML("afterend", html); else td.insertAdjacentHTML("afterbegin", html);
  });
}
// Detay paneli (en üstte): kalemin testine ya da atanmış cihazına bağlı aktif duyurular.
function detayDuyuruHTML(r) {
  return kalemDuyurulari(r).map((d) => {
    const son = (d.guncellemeler || []).slice(-1)[0];
    const bag = d.test_id && d.test_id === r.test_id ? "" : ` <span class="dy-bag">(cihaz: ${esc(d.cihaz_adi || "")})</span>`;
    return `<div class="dy-kutu dy-${d.onem}">
        <div class="dy-kutu-bas"><span class="dy-onem">${dyOnem(d).ad}</span> <b>${esc(duyuruKisa(d))}</b>${bag}</div>
        ${d.metin ? `<div class="dy-kutu-metin">${esc(d.metin)}</div>` : ""}
        ${son ? `<div class="dy-kutu-son">Son güncelleme: ${esc(son.metin)} <span>(${esc(dyKisi(son.yazan, son.kisaltma))} · ${kisaTarih(son.zaman)})</span></div>` : ""}
        <div class="dy-kutu-meta">${esc(dyKisi(d.yazan_adi, d.yazan_kisaltma))} · ${kisaTarih(d.created_at)} · <button type="button" class="linkbtn" data-dy-panel="${d.id}">Duyuruyu aç</button></div>
      </div>`;
  }).join("");
}
// Tekrar İste: onay istenmez; testte uyarı / kritik duyuru varsa engellemeyen uyarı.
function tekrarUyarilari(testIdler) {
  return gorunurDuyurular().filter((d) => d.onem !== "bilgi" && d.test_id && testIdler.includes(d.test_id))
    .map((d) => (d.onem === "kritik" ? `${dyTestAd(d)} için kritik duyuru var: ${d.baslik}` : `${dyTestAd(d)} için uyarı var: ${d.baslik}`));
}
function tekrarUyariHTML(r) {
  if (!(r.durum === "cihazda" || r.durum === "tamamlandi")) return "";
  return tekrarUyarilari([r.test_id]).map((m) => `<div class="dy-tekrar-uyari">⚠ ${esc(m)}</div>`).join("");
}
// Çalışma Listesi çıktısı: teste bağlı aktif uyarı / kritik — "! Kontrol kötü — 03.11"
function yazdirDuyuruHTML(r) {
  if (!r.test_id || !duyuruVar) return "";
  return DUYURULAR.filter((d) => duyuruAktifMi(d) && d.onem !== "bilgi" && d.test_id === r.test_id).sort(duyuruSirala)
    .map((d) => `<div class="yl-duyuru">! ${esc(d.baslik)} — ${gunAy(d.created_at)}</div>`).join("");
}

// ================================================================
// ÇIKTI SIRALAMASI — Yazdır menüsünden; tüm çıktılarda tek tercih (localStorage)
//   giris: istemin zamanı, aynı istemin kalemleri giriliş sırasıyla
//          (kalem created_at — yaziyor_sema.sql'den sonra satır satır;
//          eski kayıtlarda eşitse blok, sonra test adı)
//   pat:   patoloji no (yıl, numara), blok, test adı
// ================================================================
const YZ_SIRA_KEY = "istem_yazdir_sira";
const YZ_SIRALAR = [["giris", "Giriş sırası"], ["pat", "Patoloji no / blok"]];
function yazdirSiraTercih() {
  try { return localStorage.getItem(YZ_SIRA_KEY) === "pat" ? "pat" : "giris"; } catch (e) { return "giris"; }
}
// created_at ISO metin olarak karşılaştırılır (mikrosaniye korunur).
// İstemin zamanı: istemler.created_at (görünümde istem_created_at — toplu
// gönderimin tüm istemlerinde aynı); yoksa istemin en eski kaleminin zamanı.
// Eşitlikte toplu_sira (sepetteki sıra) → toplu gönderim bölünmez.
function girisKarsilastirici(liste) {
  const istemZamani = new Map();
  rows.concat(liste || []).forEach((r) => {
    const z = istemZamani.get(r.istem_id);
    const t = String(r.istem_created_at || r.created_at);
    if (!z || t < z) istemZamani.set(r.istem_id, t);
  });
  return (a, b) => String(istemZamani.get(a.istem_id) || "").localeCompare(String(istemZamani.get(b.istem_id) || ""))
    || (a.toplu_sira || 0) - (b.toplu_sira || 0)
    || String(a.istem_id).localeCompare(String(b.istem_id))
    || String(a.created_at).localeCompare(String(b.created_at))
    || String(a.blok_no || "").localeCompare(String(b.blok_no || ""), "tr", { numeric: true })
    || String(a.test_adi || "").localeCompare(String(b.test_adi || ""), "tr", { numeric: true });
}
const patBlokKarsilastir = (a, b) => yazdirSirasi({ ...a, blok_no: blokAnahtar(a.blok_no) }, { ...b, blok_no: blokAnahtar(b.blok_no) });
const yazdirKarsilastirici = (liste) => (yazdirSiraTercih() === "pat" ? patBlokKarsilastir : girisKarsilastirici(liste));
// Çalışma listesi satırları: ana kalemler tercih edilen sırayla, ilişkililer
// ana kalemin hemen altında. Seçilerek basılan ilişkili (kapsam dışı) kalem,
// ana kalemi listede yoksa kendi sırasında — yine "ilişkili" işaretli.
function yazdirSatirlari(ana) {
  const cmp = yazdirKarsilastirici(ana);
  if (!iliskiliAktif()) return ana.slice().sort(cmp).map((r) => ({ r, ilsk: false }));
  const anaK = ana.filter(kapsamaUyar);
  const yerlesen = new Set(iliskiliEkle(anaK.slice().sort(cmp), rows, cmp).map((x) => x.r.kalem_id));
  const tek = ana.filter((r) => !kapsamaUyar(r) && !yerlesen.has(r.kalem_id));
  return iliskiliEkle([...anaK, ...tek].sort(cmp), rows, cmp).map(({ r, ilsk }) => ({ r, ilsk: ilsk || !kapsamaUyar(r) }));
}
// Blok çıktıları (kesit, arşiv): giriş = bloğun en eski kalemi.
function blokYazdirSirala(bloklar) {
  const pat = (a, b) => yazdirSirasi({ patoloji_no: a.pat, blok_no: blokAnahtar(a.blok) }, { patoloji_no: b.pat, blok_no: blokAnahtar(b.blok) });
  if (yazdirSiraTercih() === "pat") return bloklar.slice().sort(pat);
  const ilk = (b) => String(enEski(blokKalemleri(b)) || "");
  return bloklar.slice().sort((a, b) => ilk(a).localeCompare(ilk(b)) || pat(a, b));
}

// ---------------- Toplu aksiyonlar (İş Kuyruğu çoklu seçim) ----------------
function renderBulkBar() {
  const bar = $("#bulkBar");
  if (!bar) return;
  const n = bulkSelected.size;
  if (!n) secimModu = false;
  bar.classList.toggle("hidden", n === 0);
  const arsiv = arsivEkraniMi();
  const kesit = kesitEkraniMi() || arsiv;
  const ilerlet = canAdvance();
  // Kesit ekranında: Kesildi + Yazdır; arşivde: Çıkarıldı + Yazdır;
  // uzman/asistanda durum butonları yok.
  $("#bulkKesildiBtn").classList.toggle("hidden", arsiv || !kesitEkraniMi() || !canKesildi());
  $("#bulkCikarildiBtn").classList.toggle("hidden", !arsiv || !canCikar());
  ["#bulkCihazaBtn", "#bulkTamamlaBtn", "#bulkGeriBtn"].forEach((s) => $(s).classList.toggle("hidden", kesit || !ilerlet));
  ["#bulkTekrarBtn", "#bulkSilBtn"].forEach((s) => $(s).classList.toggle("hidden", kesit));
  // Teslim al: teknisyen (yönetici değilse) hiçbir zaman.
  $("#bulkTeslimBtn").classList.toggle("hidden", kesit || !yetki("teslim_al") || !teslimAktif());
  $("#bulkSilBtn").textContent = ilerlet ? "Sil" : "İptal Et";
  if (!n) return;
  const gorunen = secilebilirSatirlar();
  const tumu = gorunen.length > 0 && n === gorunen.length && gorunen.every((r) => bulkSelected.has(r.kalem_id));
  const ilskN = !kesit && iliskiliAktif()
    ? [...bulkSelected].filter((id) => { const r = rows.find((x) => x.kalem_id === id); return r && !kapsamaUyar(r); }).length : 0;
  if (kesit) {
    const bloklar = gorunenBloklar().filter((b) => blokKalemleri(b).some((r) => bulkSelected.has(r.kalem_id))).length;
    $("#bulkCount").textContent = `${bloklar} blok (${n} kalem) seçili${tumu ? " · görünenlerin tümü" : ""}`;
  } else {
    $("#bulkCount").textContent = `${n} seçili${ilskN ? ` (${ilskN} ilişkili)` : ""}${tumu ? ` · görünen ${gorunen.length} satırın tümü` : ""}`;
  }
}

function summarize(prefix, ok, skipped, fail) {
  let msg = `${ok} ${prefix}, ${skipped} atlandı (uygun değildi)`;
  if (fail) msg += `, ${fail} başarısız`;
  toast(msg, ok === 0 && fail > 0);
}

// İşleme Al / Tamamla — mevcut tekli advance() ile aynı primitif
// (Api.advanceDurum), sadece seçili+uygun (fromDurum'daki) kalemler için
// paralel çalıştırılır. İleri aksiyonlarda (tekli davranışla simetrik) onay
// istenmez.
async function bulkAdvance(toDurum, fromDurum) {
  const targets = rows.filter((r) => bulkSelected.has(r.kalem_id) && r.durum === fromDurum);
  const skipped = bulkSelected.size - targets.length;
  if (!targets.length) { toast("Uygun satır yok", true); return; }
  const results = await Promise.allSettled(targets.map((r) => Api.advanceDurum(r.kalem_id, toDurum, session.id)));
  const ok = results.filter((r) => r.status === "fulfilled").length;
  clearBulkSelection();
  await loadQueue();
  summarize("güncellendi", ok, skipped, results.length - ok);
}

// Geri Al — her satır KENDİ durumuna göre bir önceki adıma döner
// (REVERT_TO), tekli revertDurum ile aynı kural (canRevert); tek bir toplu onay.
async function bulkRevert() {
  const targets = rows.filter((r) => bulkSelected.has(r.kalem_id) && REVERT_TO[r.durum] && canRevert(r));
  const skipped = bulkSelected.size - targets.length;
  if (!targets.length) { toast("Uygun satır yok", true); return; }
  if (!confirm(`${targets.length} kaydın durumu geri alınsın mı?`)) return;
  const results = await Promise.allSettled(targets.map((r) => Api.advanceDurum(r.kalem_id, REVERT_TO[r.durum], session.id)));
  const ok = results.filter((r) => r.status === "fulfilled").length;
  clearBulkSelection();
  await loadQueue();
  summarize("güncellendi", ok, skipped, results.length - ok);
}

// Tekrar İste (toplu) — yalnız Cihazda/Tamamlandı kalemler; aynı kaynak
// istemden gelenler sunucuda TEK yeni istemde toplanır. Tek prompt: hem
// onay hem opsiyonel tekrar nedeni (yeni istem(ler)in notu).
async function bulkTekrar() {
  const targets = rows.filter((r) => bulkSelected.has(r.kalem_id) && (r.durum === "cihazda" || r.durum === "tamamlandi"));
  const skipped = bulkSelected.size - targets.length;
  if (!targets.length) { toast("Uygun satır yok — yalnız İşlemde/Tamamlandı kalemler tekrar istenebilir", true); return; }
  const uyari = tekrarUyarilari([...new Set(targets.map((r) => r.test_id).filter(Boolean))]).map((m) => `⚠ ${m}\n`).join("");
  const neden = prompt(`${uyari}${uyari ? "\n" : ""}${targets.length} kalem için tekrar istensin mi?${skipped ? ` (${skipped} uygun olmayan atlanacak)` : ""}\nAynı istemden gelenler tek yeni istemde toplanır.\n\nTekrar nedeni (opsiyonel, teknisyene not olarak gider):`, "");
  if (neden === null) return;
  try {
    const s = await Api.tekrarIsteToplu(targets.map((r) => r.kalem_id), neden.trim());
    clearBulkSelection();
    await loadQueue();
    const atlanan = skipped + Number(s?.atlanan || 0);
    toast(`${s?.kalem ?? targets.length} kalem tekrar istendi (${s?.istem ?? "?"} yeni istem)${atlanan ? `, ${atlanan} atlandı (uygun değildi)` : ""}`);
  } catch (e) {
    toast("Tekrar istenemedi", true);
  }
}

// Sil — tekli silmeyle aynı kural (canDeleteKalem): admin her kalemi
// (Tamamlandı dahil), diğerleri kendi istemindeki Tamamlandı olmayanları.
async function bulkDelete() {
  // Uzman/asistan: yalnız kendi BEKLEYEN kalemleri ("İptal Et").
  const targets = rows.filter((r) => bulkSelected.has(r.kalem_id) && canDeleteKalem(r) && (canAdvance() || r.durum === "bekleyen"));
  const skipped = bulkSelected.size - targets.length;
  if (!targets.length) { toast("Uygun satır yok", true); return; }
  const tamamlanan = targets.filter((r) => r.durum === "tamamlandi").length;
  const ek = tamamlanan ? `\n\nDİKKAT: ${tamamlanan} tanesi Tamamlandı durumunda (yönetici yetkisiyle siliniyor).` : "";
  if (!confirm(`${targets.length} kaydı silmek istediğinize emin misiniz? Bu geri alınamaz.${ek}`)) return;
  const results = await Promise.allSettled(targets.map((r) => Api.deleteIstemKalem(r.kalem_id)));
  const ok = results.filter((r) => r.status === "fulfilled").length;
  clearBulkSelection();
  await loadQueue(); // silinen satır o an detayda açıksa loadQueue kendi showEmpty()'yi tetikler
  summarize("silindi", ok, skipped, results.length - ok);
}

// Kuyruk sırası (sunucudaki kuyruk_getir ile aynı): istemin zamanı ↓ →
// toplu gönderim → toplu sırası → istem → kalem zamanı ↓ → kalem.
const azalanSira = (x, y) => (x < y ? 1 : x > y ? -1 : 0);
const artanNullSon = (x, y) => (x == null ? (y == null ? 0 : 1) : y == null ? -1 : x < y ? -1 : x > y ? 1 : 0);
function kuyrukSirasi(a, b) {
  return azalanSira(a.istem_created_at || a.created_at || "", b.istem_created_at || b.created_at || "")
    || artanNullSon(a.toplu_id, b.toplu_id) || artanNullSon(a.toplu_sira, b.toplu_sira)
    || artanNullSon(a.istem_id, b.istem_id) || azalanSira(a.created_at || "", b.created_at || "")
    || artanNullSon(a.kalem_id, b.kalem_id);
}

// İşlemlerden sonra çağrılır (28 yer): kendi işlemimizin kimlikleri biliniyorsa
// yalnız o kalemler çekilir; bilinmiyorsa tam senkron.
async function loadQueue() {
  const isl = islemKimlikleri;
  islemKimlikleri = null;
  if (isl && sonTamSenkron && rows.length) {
    await artimliUygula({ k: [...isl.k], i: [...isl.i], silK: [...isl.silK] });
    return;
  }
  await tamSenkron();
}

// Tam senkron: listenin tamamı (tek istek: Api.listQueue → kuyruk_getir).
async function tamSenkron() {
  const seq = ++queueSeq;
  const gun = tamamlananGun;
  // Bekleyen canlı olaylar bu yüklemenin kapsamında (sonradan gelenler ayrıca uygulanır).
  clearTimeout(canliZaman);
  [bekKalem, bekIstem, bekYeni, bekSilKalem, bekSilIstem].forEach((x) => x.clear());
  bekTam = false; gizliyken = false; islemKimlikleri = null;
  let liste, gizli;
  try {
    liste = await Api.listQueue({ tamamlananGun: gun, tamamlananLimit, kesildiGun: KESILDI_GUN });
    gizli = typeof liste.eskiSayisi === "number" ? liste.eskiSayisi
      : gun ? await Promise.resolve(Api.gizliEskiSayisi(gun)).catch(() => 0) : 0;
  } catch (e) {
    if (seq === queueSeq) toast("İş kuyruğu yüklenemedi", true);
    return;
  }
  const daha = Boolean(liste.dahaVar);
  // Vaka görünümü açıksa o vakanın pencere dışı kalemleri de (tüm geçmiş).
  const vaka = caseView;
  if ((gun || daha) && vaka !== null) {
    try { liste = mergeRows(liste, await Api.vakaKalemleri(vaka)); } catch (e) { /* yüklü olanlarla devam */ }
  }
  if (seq !== queueSeq) return; // bu arada daha yeni bir yükleme başladı
  // Arama sürüyorsa sunucudan gelen (pencere dışı) sonuçlar korunur.
  if (aramaSonucQ) {
    const ids = new Set(liste.map((r) => r.kalem_id));
    const kalan = rows.filter((r) => r.__arama && !ids.has(r.kalem_id));
    if (kalan.length) liste = liste.concat(kalan).sort(kuyrukSirasi);
  }
  const eskiSecili = selId ? rows.find((r) => r.kalem_id === selId) : null;
  // 7+ gün teslim listesi yüklüyse korunur (arkadan tazelenir).
  if (teslimEskiYuklu) {
    const ids = new Set(liste.map((x) => x.kalem_id));
    const kalan = rows.filter((x) => x.__tsEski && !ids.has(x.kalem_id));
    if (kalan.length) liste = liste.concat(kalan).sort(kuyrukSirasi);
  }
  rows = liste; gizliEskiSayisi = gizli; dahaEskiVar = daha;
  sonTamSenkron = Date.now();
  teslimSayiTazele(true);
  if (teslimEskiYuklu && teslimEskiGorunumu()) teslimEskiYukle().then((ok) => { if (ok && currentPage === "kuyruk") renderTable(); });
  else if (teslimEskiYuklu && !teslimEskiGorunumu()) { teslimEskiYuklu = false; rows = rows.filter((x) => !x.__tsEski); }
  detayOnbellek.clear();
  yeniIstemKontrol(liste);
  sistemSayfasiTazele();
  kuyrukEkraniTazele(eskiSecili);
  eskiHatirlatmaKontrol();
  teslimHatirlatmaKontrol();
}

// Liste değişti: tablo + (değiştiyse) açık detay yeniden çizilir.
function kuyrukEkraniTazele(eskiSecili) {
  renderYeniBildirim();
  if (currentPage !== "kuyruk") return;
  renderTable();
  if (selId) {
    const cur = rows.find((r) => r.kalem_id === selId);
    if (!cur) { showEmpty(); return; }
    if (eskiSecili && satirImzasi(eskiSecili) === satirImzasi(cur)) return; // seçili kalem değişmedi
    // Detayda yazı yazılırken paneli yeniden çizmek imleci/odağı koparır —
    // yenileme, alan odaktan çıkınca yapılır (bkz. showDetail → blur).
    if (detailEditing()) detailStale = true;
    else showDetail(cur);
  }
}
const satirImzasi = (r) => JSON.stringify(r, (k, v) => (k === "notlar" || k === "kalite_notu" || k === "cihaz_adi" ? undefined : v));

// ---------------- Canlı olaylar ----------------
function islemKaydet(x) {
  if (!x) return;
  if (!islemKimlikleri) islemKimlikleri = { k: new Set(), i: new Set(), silK: new Set() };
  (x.k || []).forEach((id) => id && islemKimlikleri.k.add(id));
  (x.i || []).forEach((id) => id && islemKimlikleri.i.add(id));
  (x.silK || []).forEach((id) => id && islemKimlikleri.silK.add(id));
}
// Kendi işlemlerimiz: etkilenen kimlikler kaydedilir (ardından gelen
// loadQueue artımlı çalışır). Burada olmayan işlemlerden sonra tam senkron.
const ISLEM_KIMLIK = {
  advanceDurum: (a) => ({ k: [a[0]] }),
  teslimAl: (a) => ({ k: [a[0]] }),
  teslimGeriAl: (a) => ({ k: [a[0]] }),
  deleteIstemKalem: (a) => ({ silK: [a[0]] }),
  assignCihaz: (a) => ({ k: [a[0]] }),
  blokKesildi: (a) => ({ k: [].concat(a[0] || []) }),
  blokKesildiGeriAl: (a) => ({ k: [].concat(a[0] || []) }),
  blokCikarildi: (a) => ({ k: [].concat(a[0] || []) }),
  blokCikarildiGeriAl: (a) => ({ k: [].concat(a[0] || []) }),
  yazdirmaKaydet: (a) => ({ k: [].concat(a[0] || []) }),
  updateKaliteNotu: (a) => ({ k: [a[0]] }),
  notEkle: (a) => ({ i: [a[0]] }),
  istemDuzelt: (a) => ({ i: [a[0]] }),
  tekrarIste: (a, r) => ({ k: [a[0], typeof r === "string" ? r : null] }),
  createIstem: (a, r) => ({ i: [r && r.id] }),
};
let islemKaydiKurulu = false;
function islemKaydiKur() {
  if (islemKaydiKurulu || !window.Api) return;
  islemKaydiKurulu = true;
  Object.entries(ISLEM_KIMLIK).forEach(([ad, f]) => {
    const asil = Api[ad];
    if (typeof asil !== "function") return;
    Api[ad] = async (...a) => {
      const r = await asil.apply(Api, a);
      try { islemKaydet(f(a, r)); } catch (e) { /* kimlik çıkarılamadı → tam senkron */ }
      return r;
    };
  });
}

function canliBaslat() {
  canliKapat();
  if (typeof Api.canliKanal !== "function") return;
  let abone = false, oncekiMod = null;
  const k = Api.canliKanal({
    onOlay: canliOlay,
    onDurum: (mod, durum) => {
      const modDegisti = oncekiMod !== null && mod !== oncekiMod;
      oncekiMod = mod;
      const eski = canliDurum;
      canliMod = mod; canliDurum = durum;
      if (durum === "SUBSCRIBED") {
        // Koptuktan sonra yeniden bağlandı (ya da yedeğe geçildi): kaçan olaylar için tam senkron.
        if (eski !== "SUBSCRIBED" && (abone || modDegisti) && sonTamSenkron) senkronIste();
        abone = true;
      }
      sistemSayfasiTazele();
    },
  });
  canli = k && typeof k.kapat === "function" ? k : null;
}
function canliKapat() {
  if (canli) { try { canli.kapat(); } catch (e) { /* önemli değil */ } }
  canli = null; canliMod = null; canliDurum = "BEKLENIYOR";
  clearTimeout(canliZaman);
}

// Olay biçimi: { t: tablo, o: INSERT|UPDATE|DELETE, k?: kalem, i?: istem, id? }
function canliOlay(e) {
  if (!e || !e.t || !session) return;
  canliSonOlay = Date.now();
  switch (e.t) {
    case "istem_kalemleri":
      if (e.o === "DELETE") { if (e.k) bekSilKalem.add(e.k); else bekTam = true; }
      else if (e.k) { bekKalem.add(e.k); if (e.o === "INSERT") bekYeni.add(e.k); detayOnbellek.delete(e.k); }
      else bekTam = true;
      hizmetlerDegisti();
      teslimSayiTazele();
      break;
    case "istemler":
      if (e.o === "DELETE") { if (e.id) bekSilIstem.add(e.id); } else if (e.id) bekIstem.add(e.id); else bekTam = true;
      hizmetlerDegisti();
      break;
    case "istem_notlari":
      if (e.i) { bekIstem.add(e.i); rows.forEach((r) => { if (r.istem_id === e.i) detayOnbellek.delete(r.kalem_id); }); }
      else bekTam = true;
      break;
    case "yazdirma_kayitlari":
      if (e.k) bekKalem.add(e.k); else bekTam = true;
      hizmetlerDegisti();
      break;
    case "duyurular": case "duyuru_guncellemeleri": duyuruCanli(e); return;
    case "istek_setleri": case "istek_seti_kalemleri": setlerCanli(); return;
    case "cihazlar": cihazlarCanli(); return;
    case "sistem_ayarlari": ayarlariTazele(); return;
    case "kullanicilar": kullaniciCanli(e.id); return;
    case "rol_yetkileri": case "kullanici_yetkileri": case "ekip_gruplari": yetkiCanli(); return;
    case "test_katalog": katalogCanli(); return;
    case "katalog_talepleri": talepSayisiTazele(); return;
    case "test_gruplari": gruplarCanli(); return;
    default: return;
  }
  kuyrukTazeleZamanla();
}
function kuyrukTazeleZamanla() {
  clearTimeout(canliZaman);
  if (document.visibilityState === "hidden") {
    // Gizliyken yenileme yok; yalnız yeni istem bildirimi (zil) için yeni kalemler.
    gizliyken = true;
    if (bekYeni.size) canliZaman = setTimeout(gizliYenileriCek, 2000);
    return;
  }
  canliZaman = setTimeout(bekleyenleriUygula, 500);
}
async function gizliYenileriCek() {
  const ids = [...bekYeni];
  bekYeni.clear();
  ids.forEach((id) => bekKalem.delete(id));
  if (ids.length) await artimliUygula({ k: ids });
  if (bekKalem.size || bekIstem.size || bekSilKalem.size || bekSilIstem.size || bekTam) gizliyken = true;
}
async function bekleyenleriUygula() {
  if (!session) return;
  if (bekTam || bekKalem.size + bekIstem.size > 150) { await tamSenkron(); return; }
  const k = [...bekKalem], i = [...bekIstem], silK = [...bekSilKalem], silI = [...bekSilIstem];
  [bekKalem, bekIstem, bekYeni, bekSilKalem, bekSilIstem].forEach((x) => x.clear());
  await artimliUygula({ k, i, silK, silI });
}
// Yalnız değişen kalemler: silinenler çıkar, istenenler sunucudan çekilip
// yerine konur / eklenir (yüklü pencereye uyuyorsa). Yanıt boş ya da
// beklenmedikse güvenli tarafta kalınır: tam senkron.
async function artimliUygula({ k = [], i = [], silK = [], silI = [] }) {
  const seq = queueSeq;
  const eskiSecili = selId ? rows.find((r) => r.kalem_id === selId) : null;
  if (silK.length || silI.length) {
    const sK = new Set(silK), sI = new Set(silI);
    rows = rows.filter((r) => !sK.has(r.kalem_id) && !sI.has(r.istem_id));
  }
  const kk = k.filter((id) => !silK.includes(id));
  if (kk.length || i.length) {
    let gelen;
    try { gelen = await Api.kalemleriGetir({ kalemIds: kk, istemIds: i }); } catch (e) { gelen = null; }
    if (seq !== queueSeq) return; // arada tam senkron başladı (o bunları da kapsar)
    if (!Array.isArray(gelen) || !gelen.length) { await tamSenkron(); return; }
    satirlariBirlestir(gelen);
  }
  kuyrukEkraniTazele(eskiSecili);
}
// Gelen satır yüklü listede varsa yerine konur; yoksa yüklü pencereye
// uyuyorsa eklenir (açık iş, pencere içinde tamamlanan, teslim bekleyen,
// son kesilen; vaka / arama görünümündekiler işaretleriyle).
function satirlariBirlestir(gelen) {
  const yeni = new Map(gelen.map((r) => [r.kalem_id, r]));
  const sinir = tamamlananGun ? Date.now() - tamamlananGun * 86400000 : null;
  const kesSinir = Date.now() - KESILDI_GUN * 86400000;
  const pencerede = (r) => r.durum !== "tamamlandi" || teslimBekliyor(r)
    || (r.kesildi_at && Date.parse(r.kesildi_at) >= kesSinir)
    || sinir === null || (r.tamamlandi_at && Date.parse(r.tamamlandi_at) >= sinir);
  const isaretle = (g, eski) => (eski && eski.__tsEski ? (teslimBekliyor(g) ? { ...g, __tsEski: true } : { ...g, __vaka: true })
    : pencerede(g) ? g : { ...g, __vaka: eski && eski.__vaka, __arama: eski && eski.__arama });
  const gorulen = new Set();
  const out = rows.map((r) => {
    const g = yeni.get(r.kalem_id);
    if (!g) return r;
    gorulen.add(r.kalem_id);
    return isaretle(g, r);
  });
  gelen.forEach((g) => {
    if (gorulen.has(g.kalem_id)) return;
    if (pencerede(g)) out.push(g);
    else if (caseView !== null && g.patoloji_no === caseView) out.push({ ...g, __vaka: true });
    else if (aramaSonucQ && aramayaUyar(g)) out.push({ ...g, __arama: true });
  });
  rows = out.sort(kuyrukSirasi);
  gelen.forEach((g) => detayOnbellek.delete(g.kalem_id));
  yeniIstemKontrol(gelen);
}
function senkronIste() {
  if (!session) return;
  if (currentPage === "kuyruk" && document.visibilityState === "visible") tamSenkron();
  else sonTamSenkron = 0; // İş Kuyruğu'na dönünce / görünür olunca
}
// Sekme görünür olunca: gizliyken değişiklik geldiyse ya da son tam
// senkrondan 30 sn geçtiyse sessiz tam senkron; Hizmetler bekliyorsa o da.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !session) return;
  if (currentPage === "kuyruk" && (gizliyken || bekTam || Date.now() - sonTamSenkron > 30000)) tamSenkron();
  if (hizBekliyor && currentPage === "hizmetler") { hizBekliyor = false; loadHizmetler(); }
});
// Görünürken 5 dakikada bir sessiz tam senkron (yalnız İş Kuyruğu açıkken).
setInterval(() => {
  if (!session || document.visibilityState !== "visible" || currentPage !== "kuyruk") return;
  if (Date.now() - sonTamSenkron >= TAM_SENKRON_ARALIK) tamSenkron();
}, 30000);

// Hizmetler: olayda 500 ms biriktirip yeniden yüklenir (yalnız o sayfa açık ve görünürken).
let hizZaman = null, hizBekliyor = false;
function hizmetlerDegisti() {
  if (currentPage !== "hizmetler") return;
  if (document.visibilityState === "hidden") { hizBekliyor = true; return; }
  clearTimeout(hizZaman);
  hizZaman = setTimeout(() => { if (currentPage === "hizmetler") loadHizmetler(); }, 500);
}
let setZaman = null, cihazZaman = null, kisiZaman = null;
function setlerCanli() {
  clearTimeout(setZaman);
  setZaman = setTimeout(async () => {
    try { ISTEK_SETLERI = await Api.getIstekSetleri(); SETS_INST = activeSetsInst(ISTEK_SETLERI); if (currentPage === "setler") renderSetlerPage(); } catch (e) { /* geçici bağlantı sorunu */ }
  }, 800);
}
function cihazlarCanli() {
  clearTimeout(cihazZaman);
  cihazZaman = setTimeout(async () => {
    try { CIHAZLAR = await Api.getCihazlar(); if (currentPage === "cihazlar") renderCihazlarPage(); } catch (e) { /* geçici bağlantı sorunu */ }
  }, 800);
}
// Kullanıcı değişti: ad listesi (kısaltmalar) tazelenir; kendisiyse profil (ekip / rol / yetki).
let grupZaman = null;
function gruplarCanli() {
  clearTimeout(grupZaman);
  grupZaman = setTimeout(async () => {
    if (!session) return;
    try { await refreshGruplar(); } catch (e) { return; }
    if (currentPage === "kuyruk") { renderKapsamlar(); renderTable(); }
  }, 1500);
}
function kullaniciCanli(id) {
  if (session && id === session.id) { profilSonOkuma = 0; profilTazele(); }
  if (currentPage === "yetkiler") yetkiSayfasiTazele();
  clearTimeout(kisiZaman);
  kisiZaman = setTimeout(async () => {
    try {
      if (Api.kisileriTazele) await Api.kisileriTazele();
      UZMANLAR = await Api.getUzmanlar();
    } catch (e) { /* geçici bağlantı sorunu */ }
  }, 2000);
}
// Duyuru olayı: yükte yalnız kimlik var — kritik / çözüldü bildirimi için o
// duyuru çekilir, ardından liste yenilenir.
async function duyuruCanli(e) {
  if (e.t === "duyurular" && e.o !== "DELETE" && e.id && typeof Api.getDuyuru === "function") {
    let d = null;
    try { d = await Api.getDuyuru(e.id); } catch (x) { d = null; }
    if (d && d.id) { duyuruDegisti({ table: "duyurular", eventType: e.o, new: d }); return; }
  }
  duyuruDegisti(null);
}

// ---------------- Arama: tüm tarihlerde (sunucuda) ----------------
// En az 3 karakter (barkodda her zaman): tarih filtresi devre dışı, sunucuda
// tüm kayıtlarda patoloji no / eski patoloji no / kons no / blok. Gelen
// pencere dışı satırlar __arama işaretli; arama silinince listeden çıkar.
function aramayaUyar(r) {
  const q = searchQ.trim();
  if (!q) return false;
  return aramaTam ? patTamEslesir(r, q) : (String(r.blok_no || "").toLowerCase().includes(q.toLowerCase()) || patEslesir(r, q.toLowerCase()));
}
function kuyrukAramasiniTemizle() {
  clearTimeout(aramaZaman);
  aramaSonucQ = "";
  if (rows.some((r) => r.__arama)) rows = rows.filter((r) => !r.__arama);
}
function sunucudaAraZamanla() {
  clearTimeout(aramaZaman);
  const q = searchQ.trim();
  if (!q || (!aramaTam && q.length < 3)) { if (aramaSonucQ || rows.some((r) => r.__arama)) { kuyrukAramasiniTemizle(); renderTable(); } return; }
  aramaZaman = setTimeout(() => sunucudaAra(q), aramaTam ? 0 : 350);
}
async function sunucudaAra(q) {
  let gelen;
  try { gelen = await Api.kuyrukAra(q); } catch (e) { return; }
  if (searchQ.trim() !== q || !Array.isArray(gelen)) return;
  const ids = new Set();
  rows = rows.filter((r) => !r.__arama);
  rows.forEach((r) => ids.add(r.kalem_id));
  gelen.forEach((g) => { if (!ids.has(g.kalem_id)) rows.push({ ...g, __arama: true }); });
  rows.sort(kuyrukSirasi);
  aramaSonucQ = q;
  if (currentPage === "kuyruk") renderTable();
}

function detailEditing() {
  if (duzeltmeAcik) return true; // düzeltme formu açıkken panel yeniden kurulmaz
  const a = document.activeElement;
  return Boolean(a && (a.id === "kaliteNot" || a.id === "yeniNot"));
}

async function kalemDetayi(r) {
  if (Array.isArray(r.notlar) || typeof Api.kalemDetay !== "function") return null;
  if (detayOnbellek.has(r.kalem_id)) return detayOnbellek.get(r.kalem_id);
  const d = await Api.kalemDetay(r.kalem_id);
  if (d && !Array.isArray(d)) detayOnbellek.set(r.kalem_id, d);
  return d;
}

// Detay panelindeki "Tekrar İste" — aynı test/klon/blok ile yeni bir
// Bekleyen kalem (ayrı bir istem kaydı olarak) kuyruğa düşer. prompt():
// hem onay (İptal = vazgeç) hem opsiyonel tekrar nedeni (yeni istemin notu).
async function tekrarIste(r) {
  // Onay istenmez; testte uyarı / kritik duyuru varsa engellemeyen bir uyarı satırı.
  const uyari = tekrarUyarilari([r.test_id]).map((m) => `⚠ ${m}\n`).join("");
  const neden = prompt(`${uyari}${uyari ? "\n" : ""}${r.patoloji_no} · ${r.blok_no || "—"} · ${r.test_adi}\n\nBu kalem için tekrar istensin mi?\nTekrar nedeni (opsiyonel, teknisyene not olarak gider):`, "");
  if (neden === null) return;
  try {
    const yeniId = await Api.tekrarIste(r.kalem_id, neden.trim());
    toast("Tekrar istendi — kuyruğa Bekleyen olarak eklendi");
    selId = yeniId || selId;
    await loadQueue();
  } catch (e) {
    toast("Tekrar istenemedi", true);
  }
}

// ---------------- Sağ panel: boş / detay ----------------
function showEmpty() {
  selId = null;
  duzeltmeAcik = false;
  const m = EMPTY_MSG[currentPage] || EMPTY_MSG.kuyruk;
  $("#rail").innerHTML = `<div class="empty">
    <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M9 2v6l-5 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-5-9V2M9 2h6M7 14h10"/></svg>
    <div class="t">${esc(m.t)}</div>
    <div class="d">${esc(m.d)}</div>
  </div>`;
  renderTable();
}

// Sağ panel yalnız içinde başlıklı bir panel (istek detayı, form) varken
// açıktır — boş durum ("Bir istek seç") hiçbir genişlikte yer kaplamaz.
// Açık/kapalı, CSS :has() yerine sınıfla: :has() eski Firefox'ta (ESR 115)
// yok ve orada orta genişlikte panel hiç açılmıyordu.
(function railIzle() {
  const rail = $("#rail");
  if (!rail) return;
  const guncelle = () => {
    rail.classList.toggle("acik", Boolean(rail.querySelector(".rail-head")));
    // İstek Ver formu kapandı: patoloji no düşer, sepet doluysa yayın sürer.
    if (!rail.querySelector("#mPat") && yaziyorSon !== null) yaziyorYayinla(false);
  };
  // "Yazıyor…": formdaki her etkileşim — yakalama aşamasında (alt düğmeler
  // dahil, hiçbir olay kaçmaz); form yoksa yaziyorEtkilesim hiçbir şey yapmaz.
  ["keydown", "input", "change", "pointerdown", "click", "focusin"].forEach((ev) => rail.addEventListener(ev, yaziyorEtkilesim, true));
  new MutationObserver(guncelle).observe(rail, { childList: true });
  guncelle();
})();

// Test hücresinin alt satırı: "L26 · K: Tonsil". Kontrol italik ve renksiz
// (siyah-beyaz baskıda da ayrışır); ikisi de boşsa hiçbir şey çıkmaz.
function klonKontrolHTML(r) {
  if (!r.klon && !r.kontrol) return "";
  return `<small>${r.klon ? esc(r.klon) : ""}${r.klon && r.kontrol ? " · " : ""}${r.kontrol ? `<span class="kontrol">K: ${esc(r.kontrol)}</span>` : ""}</small>`;
}

async function showDetail(r) {
  selId = r.kalem_id;
  duzeltmeAcik = false;
  if (yeniKalemler.delete(r.kalem_id)) renderYeniBildirim();
  renderTable();
  const rail = $("#rail");
  rail.innerHTML = `<div class="rail-head"><h2>İstek Detayı</h2>${canDuzelt(r) ? `<button class="btn-ghost btn-sm rx-duz" id="duzBtn" title="Düzelt — patoloji no, blok, uzman adına, öncelik"><span class="ik" aria-hidden="true">✎</span> Düzenle</button>` : ""}<button class="rx" id="closeDetail">×</button></div>
    <div class="rail-body" id="detailBody">Yükleniyor…</div>`;
  $("#closeDetail").onclick = showEmpty;

  // Durum geçmişi + düzeltme geçmişi birlikte; biri okunamazsa onsuz devam.
  // İnce listede notların tamamı ve kalite notu yok: o kalem için ayrıca
  // (önbellekli; not / kalem değişince canlı olayla geçersizleşir).
  const [logS, duzS, detS] = await Promise.allSettled([Api.getTimeline(r.kalem_id), Api.getDuzeltmeler ? Api.getDuzeltmeler(r.istem_id) : Promise.resolve([]), kalemDetayi(r)]);
  const logs = logS.status === "fulfilled" ? logS.value || [] : [];
  const duzGecmis = duzS.status === "fulfilled" ? duzS.value || [] : [];
  if (selId !== r.kalem_id) return; // kullanıcı başka satıra geçti
  if (detS.status === "fulfilled" && detS.value && !Array.isArray(detS.value)) r = { ...r, ...detS.value };

  const steps = [["bekleyen", "İstendi"], ["cihazda", "İşleme alındı"], ["tamamlandi", "Tamamlandı"]];
  // 4. adım: teslim alındı (kim, ne zaman) — teslimli ya da teslim bekleyen kalemde.
  if (r.teslim_at || teslimBekliyor(r)) steps.push(["teslim", r.teslim_at ? "Teslim alındı" : "Teslim bekleniyor"]);
  const order = r.teslim_at ? 3 : steps.findIndex((s) => s[0] === r.durum);
  const timeFor = (key) => {
    if (key === "teslim") return r.teslim_at ? `${esc(r.teslim_alan_adi || "?")} · ${formatDT(r.teslim_at)}` : null;
    const f = logs.find((l) => l.yeni_durum === key); return f ? formatDT(f.created_at) : null;
  };
  const tl = steps.map(([key, lbl], i) => {
    const cls = i < order ? "done" : i === order ? "cur" : "";
    const t = timeFor(key);
    const ek = key === "teslim" && !r.teslim_at ? teslimGecikmeRozeti(r) : "";
    return `<div class="step ${cls}"><div class="node"></div><div><div class="lbl">${lbl}${ek}</div>${t ? `<div class="time">${t}</div>` : ""}</div></div>`;
  }).join("");

  // Son log kaydı bir geri alma ise (yeni_durum, eski_durum'dan geriyse)
  // şeffaflık için ayrı, göze çarpan bir not olarak gösterilir — sessizce
  // geçilmez.
  const lastLog = logs[logs.length - 1];
  const isRevert = lastLog && SORT_RANK.durum[lastLog.yeni_durum] < SORT_RANK.durum[lastLog.eski_durum];
  const revertNote = isRevert
    ? `<div class="revert-note">↩ ${esc(lastLog.kullanicilar?.ad_soyad || "Bilinmeyen kullanıcı")} tarafından ${formatDT(lastLog.created_at)} tarihinde "${esc(PILL[lastLog.eski_durum][1])}" durumu geri alındı.</div>`
    : lastLog && lastLog.yeni_durum === "teslim_geri_alindi" && !r.teslim_at
      ? `<div class="revert-note">↩ ${esc(lastLog.kullanicilar?.ad_soyad || "Bilinmeyen kullanıcı")} tarafından ${formatDT(lastLog.created_at)} tarihinde teslim alındı işareti geri alındı.</div>`
      : "";
  // Teslim alınmış kalemde durum geri alınamaz — teknisyen/yöneticiye neden.
  const teslimNot = canAdvance() && r.teslim_at
    ? `<div class="teslim-not">Teslim alındığı için durum geri alınamaz${canTeslimGeriAl(r) ? " — önce teslimi geri alın" : " — teslimi yalnız işaretleyen kişi ya da yönetici geri alabilir"}.</div>`
    : "";

  const aktifCihazlar = CIHAZLAR.filter((c) => c.aktif || c.id === r.cihaz_id);

  // Tekrar ilişkisi: bu satır bir tekrarsa kaynağı, kaynak bir satırsa
  // kendisinden açılan tekrarlar (kuyrukta yüklü olanlar üzerinden).
  const kaynak = r.tekrar_kaynagi_id ? rows.find((x) => x.kalem_id === r.tekrar_kaynagi_id) : null;
  const tekrarlari = rows.filter((x) => x.tekrar_kaynagi_id === r.kalem_id);
  const tekrarInfo = r.tekrar_kaynagi_id
    ? `<div class="tekrar-info">${TEKRAR_BADGE} ${kaynak
        ? `Kaynak kalem: <a href="#" data-goto="${kaynak.kalem_id}">${formatDT(kaynak.created_at)} · ${esc(PILL[kaynak.durum]?.[1] || kaynak.durum)}</a>`
        : tamamlananGun || dahaEskiVar
          ? "Kaynak kalem listede yok (seçili \"Tamamlanan\" süresinden önce tamamlanmış ya da silinmiş olabilir — patoloji no'ya tıklayınca vaka geçmişinde görünür)."
          : "Kaynak kalem artık kuyrukta yok."}</div>`
    : tekrarlari.length
      ? `<div class="tekrar-info">Bu kalem için ${tekrarlari.length} kez tekrar istendi: ${tekrarlari
          .map((t) => `<a href="#" data-goto="${t.kalem_id}">${formatDT(t.created_at)}</a>`).join(", ")}</div>`
      : "";
  const canTekrar = r.durum === "cihazda" || r.durum === "tamamlandi";
  const kaliteVal = kaliteDrafts.has(r.kalem_id) ? kaliteDrafts.get(r.kalem_id) : (r.kalite_notu || "");
  // Notlar istem düzeyindedir (istemin tüm kalemlerinde ortak); düzenleme
  // yok, yazan kendi notunu / yönetici her notu siler.
  const notlar = notlarOf(r);
  const notDraft = notDrafts.get(r.istem_id) || "";
  const notlarHTML = notlar.length
    ? notlar.map((n) => `<div class="not-item">
        <div class="not-meta"><b>${esc(n.yazan || "—")}</b>${n.zaman ? ` · ${formatDateFull(n.zaman)}` : ""}
          ${n.id && (isAdmin() || n.yazan_id === session.id) ? `<button class="not-sil" data-not-sil="${n.id}" title="Notu sil" aria-label="Notu sil">Sil</button>` : ""}</div>
        <div class="not-metin">${esc(n.metin)}</div>
      </div>`).join("")
    : `<div class="not-bos">Henüz not yok.</div>`;

  $("#detailBody").innerHTML = `
    <div id="dDuyuru">${detayDuyuruHTML(r)}</div>
    <div id="dKimlik">
      <div class="d-pat"${patParcala(r.patoloji_no)[1] ? ` title="${esc(r.patoloji_no)}"` : ""}>${esc(patParcala(r.patoloji_no)[0])}${duzRozet(r, "patoloji_no")}</div>${duzEski(r, "patoloji_no")}
      ${patParcala(r.patoloji_no)[1] || r.kons_no ? `<div class="d-pat-alt">${patAltHTML(r.patoloji_no, r.kons_no, duzRozet(r, "kons_no"))}</div>${duzEski(r, "kons_no")}` : ""}
      <div class="d-blok">${esc(r.blok_no)}${duzRozet(r, "blok_no")}</div>${duzEski(r, "blok_no")}
      ${ciktiEskiHTML(ciktiEskimi(r, "calisma"))}
    </div>
    <div class="d-test"><div class="n">${esc(r.test_adi)}${adetRozet(r)}${kromRozet(r)}${stokRozet(r)}${duzRozet(r, "test")}</div>${duzEski(r, "test")}${r.klon ? `<div class="c">Klon ${esc(r.klon)}</div>` : ""}${r.kontrol ? `<div class="c kontrol">Kontrol: ${esc(r.kontrol)}</div>` : ""}</div>
    ${tekrarInfo}
    ${canTekrar ? `<div class="m-sec"><button class="btn-ghost btn-sm" id="tekrarBtn" style="width:100%">↻ Tekrar İste</button><div id="dTekrarUyari">${tekrarUyariHTML(r)}</div></div>` : ""}
    <div class="d-grid">
      <div><div class="k">Tip</div><div class="v">${tipTag(r.grup)}</div></div>
      <div><div class="k">Öncelik</div><div class="v"><span class="prio ${PRIO[r.oncelik][0]}">${PRIO[r.oncelik][1]}</span>${duzRozet(r, "oncelik")}</div></div>
      <div><div class="k">İsteyen</div><div class="v pchip">${r.isteyen_adi ? avatarHTML({ id: r.istem_yapan_id, ad: r.isteyen_adi }, "av-sm") : ""}<span>${esc(r.isteyen_adi || "—")}</span></div></div>
      <div><div class="k">Uzman adına</div><div class="v pchip">${r.uzman_adi ? avatarHTML({ ad: r.uzman_adi }, "av-sm") : ""}<span>${esc(r.uzman_adi || "—")}</span>${duzRozet(r, "uzman")}</div></div>
    </div>
    <div class="m-label">Cihaz</div>
    <div class="m-sec">
      <select class="finput" id="cihazSel">
        <option value="">— cihaz seçilmedi —</option>
        ${aktifCihazlar.map((c) => `<option value="${c.id}" ${c.id === r.cihaz_id ? "selected" : ""}>${esc(c.ad)}${c.tip ? ` (${esc(c.tip)})` : ""}</option>`).join("")}
      </select>
    </div>
    <div class="m-label" style="margin-bottom:10px">Durum geçmişi</div>
    <div class="tl">${tl}</div>
    ${revertNote}${teslimNot}
    <div class="m-label">Düzeltme geçmişi${duzGecmis.length ? ` (${duzGecmis.length})` : ""}</div>
    <div class="duz-gecmis">${duzGecmisHTML(duzGecmis)}</div>
    <div class="m-label">Notlar${notlar.length ? ` (${notlar.length})` : ""}</div>
    <div class="notlar">${notlarHTML}</div>
    <textarea id="yeniNot" placeholder="Not ekle — bu istemin tüm kalemlerinde görünür…">${esc(notDraft)}</textarea>
    <div style="display:flex;justify-content:flex-end;margin-top:6px">
      <button class="btn-ghost btn-sm" id="notEkleBtn" ${notDraft.trim() ? "" : "disabled"}>Not Ekle</button>
    </div>
    <div class="m-label" style="margin-top:18px">Kalite Değerlendirmesi</div>
    <textarea id="kaliteNot" placeholder="Boyanın kalitesi — ör. zemin boyanması, zayıf boyanma, doku kalkması…">${esc(kaliteVal)}</textarea>
    <div style="display:flex;justify-content:flex-end;margin-top:6px">
      <button class="btn-ghost btn-sm" id="kaliteSaveBtn" ${kaliteVal === (r.kalite_notu || "") ? "disabled" : ""}>Kaydet</button>
    </div>`;

  $$("#detailBody [data-goto]").forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      const hedef = rows.find((x) => x.kalem_id === a.dataset.goto);
      if (hedef) showDetail(hedef);
    };
  });
  if (canTekrar) $("#tekrarBtn").onclick = () => tekrarIste(r);
  if ($("#duzBtn")) $("#duzBtn").onclick = () => duzeltmeFormu(r);

  const kaliteEl = $("#kaliteNot"), kaliteBtn = $("#kaliteSaveBtn");
  kaliteEl.addEventListener("input", () => {
    const dirty = kaliteEl.value !== (r.kalite_notu || "");
    if (dirty) kaliteDrafts.set(r.kalem_id, kaliteEl.value); else kaliteDrafts.delete(r.kalem_id);
    kaliteBtn.disabled = !dirty;
  });
  kaliteEl.addEventListener("blur", () => {
    // Kaydedilmemiş taslak varsa yeniden çizme: kullanıcı büyük ihtimalle
    // Kaydet'e basıyor ve paneli şimdi yeniden kurmak butonu tıklama
    // gerçekleşmeden DOM'dan söker (Safari'de buton odak almadığı için
    // relatedTarget'a da güvenilemez). Kaydetme akışı zaten yeniler.
    if (!detailStale || kaliteDrafts.has(r.kalem_id) || notDrafts.has(r.istem_id)) return;
    detailStale = false;
    const cur = rows.find((x) => x.kalem_id === r.kalem_id);
    if (cur && selId === r.kalem_id) showDetail(cur);
  });
  kaliteBtn.onclick = async () => {
    kaliteBtn.disabled = true;
    try {
      await Api.updateKaliteNotu(r.kalem_id, kaliteEl.value.trim());
      kaliteDrafts.delete(r.kalem_id);
      detailStale = false;
      toast("Kalite notu kaydedildi");
      await loadQueue();
    } catch (err) {
      kaliteBtn.disabled = false;
      toast("Kalite notu kaydedilemedi", true);
    }
  };

  // Yeni not — kalite notuyla aynı taslak/erteleme deseni (bkz. yukarısı).
  const notEl = $("#yeniNot"), notBtn = $("#notEkleBtn");
  notEl.addEventListener("input", () => {
    if (notEl.value) notDrafts.set(r.istem_id, notEl.value); else notDrafts.delete(r.istem_id);
    notBtn.disabled = !notEl.value.trim();
  });
  notEl.addEventListener("blur", () => {
    if (!detailStale || notDrafts.has(r.istem_id) || kaliteDrafts.has(r.kalem_id)) return;
    detailStale = false;
    const cur = rows.find((x) => x.kalem_id === r.kalem_id);
    if (cur && selId === r.kalem_id) showDetail(cur);
  });
  notBtn.onclick = async () => {
    const metin = notEl.value.trim();
    if (!metin) return;
    notBtn.disabled = true;
    try {
      await Api.notEkle(r.istem_id, session.id, metin);
      notDrafts.delete(r.istem_id);
      detailStale = false;
      toast("Not eklendi");
      await loadQueue();
    } catch (err) {
      notBtn.disabled = false;
      toast("Not eklenemedi", true);
    }
  };
  $$("#detailBody [data-not-sil]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("Bu not silinsin mi? Geri alınamaz.")) return;
      try {
        await Api.notSil(b.dataset.notSil);
        toast("Not silindi");
        await loadQueue();
      } catch (err) {
        toast(err && err.isForbidden ? "Bu notu silme yetkin yok" : "Not silinemedi", true);
      }
    };
  });

  $("#cihazSel").onchange = async (e) => {
    try {
      await Api.assignCihaz(r.kalem_id, e.target.value || null);
      toast("Cihaz güncellendi");
      await loadQueue();
    } catch (err) {
      toast("Cihaz atanamadı", true);
    }
  };

  let toDurum = null;
  if (canAdvance() && r.durum === "bekleyen") toDurum = "cihazda";
  else if (canAdvance() && r.durum === "cihazda") toDurum = "tamamlandi";
  const advLabel = toDurum === "cihazda" ? "İşleme al" : toDurum === "tamamlandi" ? "Tamamla" : null;
  const revertTo = canRevert(r) ? REVERT_TO[r.durum] || null : null;
  // Uzman/asistan: yalnız kendi Bekleyen kalemini "İptal Et".
  const canDelete = canDeleteKalem(r) && (canAdvance() || r.durum === "bekleyen");
  const teslimAlinir = canTeslimAl(r), teslimGeriAlinir = canTeslimGeriAl(r);
  if (canDelete || advLabel || revertTo || teslimAlinir || teslimGeriAlinir) {
    rail.insertAdjacentHTML("beforeend", `<div class="rail-foot">
      ${canDelete ? `<button class="btn-ghost" id="delIstemBtn">${canAdvance() ? "Sil" : "İptal Et"}</button>` : ""}
      ${revertTo ? `<button class="btn-ghost" id="revertBtn">↩ Geri Al</button>` : ""}
      ${teslimGeriAlinir ? `<button class="btn-ghost" id="teslimGeriBtn">↩ Teslimi geri al</button>` : ""}
      ${advLabel ? `<button class="btn-primary" id="advBtn">${advLabel}</button>` : ""}
      ${teslimAlinir ? `<button class="btn-primary" id="teslimAlBtn">Teslim al</button>` : ""}
    </div>`);
    if (toDurum) $("#advBtn").onclick = () => advance(r.kalem_id, toDurum);
    if (revertTo) $("#revertBtn").onclick = () => revertDurum(r);
    if (teslimAlinir) $("#teslimAlBtn").onclick = () => teslimAl(r);
    if (teslimGeriAlinir) $("#teslimGeriBtn").onclick = () => teslimGeriAl(r);
    if (canDelete) {
      const label = `${r.patoloji_no} — ${r.test_adi}${r.durum === "tamamlandi" ? " (Tamamlandı — yönetici yetkisiyle)" : ""}`;
      $("#delIstemBtn").onclick = () => confirmAndDelete(label, () => Api.deleteIstemKalem(r.kalem_id), async () => {
        toast("Kalem silindi");
        kaliteDrafts.delete(r.kalem_id);
        showEmpty();
        await loadQueue();
      });
    }
  }
}

// ================================================================
// Paylaşılan test seçici (Yeni İstek formu + Şablon düzenleyici)
// ================================================================
function pickerSectionsHTML({ withQuickFill }) {
  return `
    <div class="m-sec"><div class="groups" id="groups">
      ${GROUPS.map(([k, l], i) => `<button class="${i === 0 ? "on" : ""}" data-g="${k}">${l}</button>`).join("")}
    </div></div>
    <div class="m-sec" id="antiSec"><p class="m-label">Tek Tek Seç <button type="button" class="bulkpick-toggle" id="bulkPickToggle">Toplu Seç</button></p>
      <div class="antisearch">${SEARCH_ICON}
        <input id="antiSearch" placeholder="Test ara… ER, HER2, CK7… (Enter ile hızlı ekle)"></div>
      <div class="bulkpick-box" id="bulkPickBox">
        <textarea id="bulkPickText" placeholder="Her satıra bir test adı, opsiyonel olarak virgülle klon…&#10;ER, SP1&#10;PR"></textarea>
        <button class="btn-ghost btn-sm" id="bulkPickAdd">Seç</button>
      </div>
      <div id="pickedSec" style="display:none;margin-bottom:12px">
        <p class="m-label">Seçilenler</p>
        <div class="antis" id="pickedChips"></div>
        <div class="form-duyurular" id="formDuyurular"></div>
      </div>
      <div class="antis" id="antis"></div>
      <div class="otherbox" id="otherbox"><input id="otherin" placeholder="Katalogda olmayan istek…"><button class="add" id="addOtherBtn">+</button></div></div>
    ${withQuickFill ? `
    <div class="m-sec" id="mySetsSec"><p class="m-label">Şablonlar</p><div class="sets" id="mySets"></div></div>
    <div class="m-sec" id="setsSec"><p class="m-label">Hazır Setler</p>
      <div class="antisearch">${SEARCH_ICON}
        <input id="setSearch" placeholder="Set ara…"></div>
      <div class="sets" id="sets"></div></div>` : ""}`;
}
// Sıra: Grup sekmeleri → Tek Tek Seç (en sık kullanılan) → Şablonlar → Hazır Setler.

// Serbest metin (katalogda olmayan) öğe: SQL öncesi seçime girer; sonra
// (KV3) yeni kayıtta kabul edilmez → atlanır, bir kez bildirilir.
let serbestAtlanan = [];
function serbestEkle(ad, grup) {
  if (!ad) return false;
  if (KV3) { serbestAtlanan.push(ad); return false; }
  const c = customItems.find((x) => x.ad === ad);
  if (c) c.sel = true; else customItems.push({ ad, sel: true, grup });
  return true;
}
function serbestAtlananBildir() {
  if (!serbestAtlanan.length) return;
  const l = [...new Set(serbestAtlanan)];
  serbestAtlanan = [];
  toast(`Katalogda olmayan ${l.length === 1 ? `“${l[0]}”` : `${l.length} test (${l.join(", ")})`} seçilmedi — kataloğa eklenmesini isteyebilirsiniz`, true);
}
// Set / şablon düzenlerken eski serbest metin satırları görünür ama artık
// kaydedilemez (KV3): kayıttan önce sorulur, onaylanırsa çıkarılır.
async function serbestKayitOnayi() {
  const l = customItems.filter((c) => c.sel);
  if (!KV3 || !l.length) return true;
  const ok = await onayPenceresi({
    baslik: "Katalogda olmayan testler kaydedilmez",
    aciklama: "Bunlar eski serbest metin kayıtları. Çıkarılıp kaydedilsin mi? (Katalog → Eşleşmemiş eski kayıtlar'dan bir teste bağlanabilirler.)",
    liste: l.map((c) => c.ad), onayMetni: "Çıkar ve kaydet", tekSutun: true,
  });
  if (ok) { l.forEach((c) => { c.sel = false; }); renderPicked(); }
  return ok;
}

function applySetTestler(testler) {
  testler.forEach((t) => {
    if (t.custom) serbestEkle(t.ad, t.grup);
    else selectedTests.set(t.id, { ad: t.ad, klon: t.klon, grup: t.grup, kromojen: "dab" });
  });
  serbestAtlananBildir();
  const yok = testler.filter((t) => !t.custom).map((t) => katalogTest(t.id)).filter(stokYok);
  if (yok.length) toast(`Stokta yok: ${yok.map((t) => t.ad).join(", ")}`, true);
}

// Varsayılan (arama boş): kullanıcının bu grupta en son kullandığı setler
// (RECENT_SETLER, en fazla RECENT_SET_CAP) — hiç kullanım geçmişi yoksa
// mevcut "sira" sırasına göre ilk N. Arama doluysa: ada göre tam liste.
function renderSets() {
  const s = $("#sets"); if (!s) return;
  const all = SETS_INST[grp] || [];
  $("#setsSec").style.display = all.length ? "" : "none";
  const q = ($("#setSearch")?.value || "").trim().toLowerCase();

  let list;
  if (q) {
    list = all.filter((set) => set.ad.toLowerCase().includes(q));
  } else {
    const used = all
      .map((set) => ({ set, usage: RECENT_SETLER.get(set.id) }))
      .filter((x) => x.usage)
      .sort((a, b) => new Date(b.usage.son_kullanim) - new Date(a.usage.son_kullanim));
    list = used.length ? used.slice(0, RECENT_SET_CAP).map((x) => x.set) : all.slice(0, RECENT_SET_CAP);
  }

  s.innerHTML = "";
  list.forEach((set) => {
    const el = document.createElement("button");
    el.className = "set";
    el.textContent = set.ad;
    el.onclick = () => {
      applySetTestler(set.testler);
      el.classList.add("hot");
      Api.logSetKullanimi(session.id, set.id).catch(() => {}); // best-effort — başarısız olursa forma engel olmaz
      renderAntis($("#antiSearch")?.value || "");
    };
    s.appendChild(el);
  });
}

// Kendi şablonların + başkalarının herkese açık şablonları (kendi
// şablonların önce — bkz. Api.getSablonlar). Başkasınınki sahibinin adıyla.
function renderMySets() {
  const s = $("#mySets"); if (!s) return;
  const list = SETS_SABLON[grp] || [];
  $("#mySetsSec").style.display = list.length ? "" : "none";
  s.innerHTML = "";
  list.forEach((set) => {
    const el = document.createElement("button");
    el.className = "set";
    const baskasi = set.sahip_id !== session.id;
    el.textContent = set.ad;
    if (baskasi) {
      el.classList.add("set-shared");
      el.title = `Herkese açık — ${set.sahip_adi}`;
    }
    el.onclick = () => { applySetTestler(set.testler); el.classList.add("hot"); renderAntis($("#antiSearch")?.value || ""); };
    s.appendChild(el);
  });
}

// Varsayılan (arama boş): kullanıcının bu grupta en son kullandığı testler
// (RECENT_TESTS, en fazla RECENT_CAP) — hiç kullanım geçmişi yoksa mevcut
// "sira" sırasına göre ilk N. Arama doluysa: tüm katalogda ada göre arar
// (eski davranış). Zaten seçilmiş testler burada TEKRAR gösterilmez —
// "Seçilenler" sabit alanında (renderPicked) yaşarlar.
// Test araması için sadeleştirme: büyük/küçük harf, Türkçe karakter (ı/İ/ç/ş…),
// tire ve boşluk farkı yok sayılır — "ki67" → Ki-67, "kongo kir" → Kongo Kırmızısı.
function aramaNorm(s) {
  return String(s || "").replace(/[İIı]/g, "i").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

// ---------------- Test araması (eş ad, klon, benzer yazım) ----------------
// Sıra: adın başı → adda geçen → eş ad → klon → benzer yazım ("≈", en sonda).
// Benzer yazım: 4+ harfte 1, 8+ harfte 2 harf farkı (eksik/fazla/yanlış/yer
// değiştirmiş) — "Grocot" → Grocott (GMS), "kalretinin" → Calretinin.
function harfFarki(a, b, sinir) {
  if (Math.abs(a.length - b.length) > sinir) return sinir + 1;
  const m = a.length, n = b.length;
  let d1 = new Array(n + 1), d2 = null;
  for (let j = 0; j <= n; j++) d1[j] = j;
  for (let i = 1; i <= m; i++) {
    const d = new Array(n + 1);
    d[0] = i;
    let enAz = d[0];
    for (let j = 1; j <= n; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[j] = Math.min(d1[j] + 1, d[j - 1] + 1, d1[j - 1] + c);
      if (d2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[j] = Math.min(d[j], d2[j - 2] + 1);
      if (d[j] < enAz) enAz = d[j];
    }
    if (enAz > sinir) return sinir + 1;
    d2 = d1; d1 = d;
  }
  return d1[n];
}
// Sorgu metnin başına (ya da bütününe) benzer mi?
function benzerYazim(q, metin) {
  if (q.length < 4 || !metin) return false;
  const sinir = q.length >= 8 ? 2 : 1;
  for (let k = Math.max(1, q.length - sinir); k <= Math.min(metin.length, q.length + sinir); k++) {
    if (harfFarki(q, metin.slice(0, k), sinir) <= sinir) return true;
  }
  return false;
}
// liste: test nesneleri; dönen [{t, tur: "ad"|"es"|"klon"|"benzer", es}]
function testAra(liste, query) {
  if (!query) return [];
  const out = [];
  (liste || []).forEach((t) => {
    const ad = aramaNorm(t.ad);
    if (ad.startsWith(query)) { out.push({ t, tur: "ad", p: 0 }); return; }
    if (ad.includes(query)) { out.push({ t, tur: "ad", p: 1 }); return; }
    const es = esAdEslesen(t, query);
    if (es !== null) { out.push({ t, tur: "es", es, p: 2 }); return; }
    if (query.length >= 2 && t.klon && aramaNorm(t.klon).includes(query)) { out.push({ t, tur: "klon", p: 3 }); return; }
    if (benzerYazim(query, ad)) { out.push({ t, tur: "benzer", p: 4 }); return; }
    const esB = (t.es_adlar || []).find((x) => benzerYazim(query, aramaNorm(x)));
    if (esB) out.push({ t, tur: "benzer", es: esB, p: 4 });
  });
  return out.sort((a, b) => a.p - b.p);
}
const stokYok = (t) => Boolean(KV3 && t && t.stok === "yok");
// YENİ: eklenme tarihinden (katalog_yeni_sema.sql) bu yana katalog_yeni_gun (30) gün.
const katalogYeniGun = () => { const n = Number(AYARLAR.katalog_yeni_gun); return Number.isInteger(n) && n >= 1 ? n : 30; };
const testYeniMi = (t) => Boolean(t && t.created_at && Date.now() - new Date(t.created_at).getTime() < katalogYeniGun() * 86400000);
const yeniRozet = (t) => (testYeniMi(t) ? `<span class="yeni-rozet" title="Son ${katalogYeniGun()} günde kataloğa eklendi">YENİ</span>` : "");
const stokEtiketi = (t) => (stokYok(t) ? `<small class="anti-stok" title="${esc(t.stok_aciklama || "Stokta yok")}">Stokta yok</small>` : stokNokta(t));
function aramaCipi(m, grupAdiGoster) {
  const t = m.t;
  const el = document.createElement("span");
  el.className = "anti" + (stokYok(t) ? " stokyok" : "") + (m.tur === "benzer" ? " benzer" : "");
  const ek = m.tur === "es" ? `<small class="anti-es">= ${esc(m.es)}</small>`
    : m.tur === "benzer" ? `<small class="anti-es" title="Benzer yazım">≈ ${esc(m.es || t.ad)}</small>`
    : "";
  el.innerHTML = `${grupAdiGoster ? `<small class="anti-grup">${esc(TIP[t.grup] || t.grup)}</small>` : ""}${esc(t.ad)}${yeniRozet(t)}${t.klon ? `<small>${esc(t.klon)}</small>` : ""}${ek}${stokEtiketi(t)}${testDuyuruIsareti(t.id)}${testBilgiIkonu(t)}`;
  el.onclick = async (e) => {
    const bilgi = e.target.closest("[data-test-bilgi]");
    if (bilgi) { e.stopPropagation(); testBilgiBalonu(bilgi); return; }
    if (stokYok(t) && !(await stokOnayi([t]))) return;
    selectedTests.set(t.id, { ad: t.ad, klon: t.klon, grup: t.grup, kromojen: "dab" });
    aramaTemizle();
  };
  return el;
}
// "Stokta yok, yine de istem verilsin mi?"
function stokOnayi(testler) {
  return onayPenceresi({
    baslik: testler.length === 1 ? `${testler[0].ad} stokta yok` : `${testler.length} test stokta yok`,
    aciklama: "Stokta yok, yine de istem verilsin mi?",
    liste: testler.map((t) => `${t.ad}${t.stok_aciklama ? ` — ${t.stok_aciklama}` : ""}`),
    onayMetni: "Yine de iste",
    tekSutun: true,
  });
}

function renderAntis(q = "") {
  const wrap = $("#antis");
  if (!wrap) return;
  const isDiger = grp === "diger";
  // Serbest metin yalnız SQL öncesi (katalog_talepleri yoksa) — sonra yalnız katalog.
  $("#otherbox").classList.toggle("show", isDiger && !KV3);
  wrap.innerHTML = "";
  const query = aramaNorm(q);

  let catMatches;
  if (query) {
    catMatches = testAra((CAT[grp] || []).filter((t) => !selectedTests.has(t.id)), query);
  } else {
    const recent = (RECENT_TESTS[grp] || []).filter((t) => !selectedTests.has(t.id));
    catMatches = (recent.length
      ? recent.slice(0, RECENT_CAP)
      : (CAT[grp] || []).filter((t) => !selectedTests.has(t.id)).slice(0, RECENT_CAP))
      .map((t) => ({ t: katalogTest(t.id) || t, tur: "ad" }));
  }
  catMatches.forEach((m) => wrap.appendChild(aramaCipi(m, false)));

  // Diğer gruplarda eşleşenler (gruba göre etiketli) — "Grocot" İHK sekmesindeyken de GMS'i bulur.
  let digerMatches = [];
  if (query) {
    const burada = new Set(catMatches.map((m) => m.t.id));
    digerMatches = testAra(Object.entries(CAT).filter(([g]) => g !== grp).flatMap(([, l]) => l)
      .filter((t) => !selectedTests.has(t.id) && !burada.has(t.id)), query).slice(0, 8);
    if (digerMatches.length) {
      const b = document.createElement("span");
      b.className = "anti-ayrac";
      b.textContent = catMatches.length ? "Diğer gruplarda" : `${TIP[grp] || "Bu grup"}ta yok — diğer gruplarda:`;
      wrap.appendChild(b);
      digerMatches.forEach((m) => wrap.appendChild(aramaCipi(m, true)));
    }
  }

  // Eski davranış (SQL öncesi): "Diğer" grubunun serbest-metin öğeleri.
  let customMatches = [];
  if (isDiger && !KV3) {
    const unsel = customItems.filter((c) => !c.sel);
    customMatches = query ? unsel.filter((c) => aramaNorm(c.ad).includes(query)) : unsel;
    customMatches.forEach((c) => {
      const el = document.createElement("span");
      el.className = "anti";
      el.textContent = c.ad;
      el.onclick = () => { c.sel = true; aramaTemizle(); };
      wrap.appendChild(el);
    });
  }

  if (query && catMatches.length === 0 && customMatches.length === 0 && digerMatches.length === 0) {
    if (KV3) {
      // Yalnız katalog: talep (herkes) + yetkiliye doğrudan ekleme.
      const kutu = document.createElement("div");
      kutu.className = "katalog-yok";
      kutu.innerHTML = `<div class="ky-baslik">Katalogda yok: <b>${esc(q.trim())}</b></div>
        <div class="ky-btns"><button type="button" class="btn-ghost btn-sm" data-ky="iste">Kataloğa eklenmesini iste</button>${canKatalogEkle() ? `<button type="button" class="anti-add" data-ky="ekle">+ Kataloğa ekle</button>` : ""}</div>`;
      kutu.querySelector('[data-ky="iste"]').onclick = () => katalogTalepFormu(q.trim());
      const ek = kutu.querySelector('[data-ky="ekle"]');
      if (ek) ek.onclick = () => formdanKatalogaEkle(q.trim());
      wrap.appendChild(kutu);
    } else if (canKatalogEkle()) {
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "anti-add";
      addBtn.textContent = `+ "${q.trim()}" olarak ekle`;
      addBtn.onclick = () => addTestToKatalog(q.trim());
      wrap.appendChild(addBtn);
    } else {
      const yok = document.createElement("span");
      yok.className = "anti-yok";
      yok.textContent = isDiger
        ? "Katalogda yok — alttaki kutuya yazıp serbest metin olarak ekleyin."
        : "Katalogda yok — “Diğer” grubunda serbest metinle isteyebilirsiniz.";
      wrap.appendChild(yok);
    }
  }

  renderPicked();
}

// Bir sonuç seçilince: arama kutusu temizlenir, liste varsayılana (son
// kullanılanlar) döner, odak kutuda kalır — "er → tıkla → pr → tıkla" hiç
// silmeden. Kullanıcı yazmadan bir "son kullanılan"a dokunduysa klavye zorla
// açılmaz (odak zaten kutuda değildi).
function aramaTemizle() {
  const input = $("#antiSearch");
  const odakta = Boolean(input && document.activeElement === input);
  if (input) input.value = "";
  renderAntis("");
  if (odakta) input.focus();
}

// Kırmızı kromojen yalnız İHK grup kodunda (veritabanı da başka grupta reddeder).
const kromojenGrubu = (g) => KV3 && g === "ihc";
// Zaten seçilmiş tüm testler/serbest-metin öğeleri — TÜM gruplar (bir istem
// birden fazla gruptan test içerebilir, bkz. collectPickedTestler), sabit bir
// alanda. Tıklamak seçimi kaldırır (antis listesine geri döner). İHK çiplerinde
// ● düğmesi o testin kromojenini değiştirir (kırmızı = kırmızı nokta).
function renderPicked() {
  const wrap = $("#pickedChips"), sec = $("#pickedSec");
  if (!wrap || !sec) return;
  const chips = [];
  selectedTests.forEach((v, id) => chips.push({ kind: "cat", key: id, ad: v.ad, klon: v.klon, grup: v.grup, kromojen: v.kromojen || "dab" }));
  customItems.filter((c) => c.sel).forEach((c) => chips.push({ kind: "custom", key: c.ad, ad: c.ad, klon: "" }));

  sec.style.display = chips.length ? "" : "none";
  wrap.innerHTML = chips.map((c) => {
    const t = c.kind === "cat" ? katalogTest(c.key) : null;
    const krom = c.kind === "cat" && kromojenGrubu(c.grup)
      ? `<button type="button" class="krom-nokta${c.kromojen === "kirmizi" ? " kirmizi" : ""}" data-krom="${esc(c.key)}" title="Kromojen: ${c.kromojen === "kirmizi" ? "Kırmızı" : "DAB"} — değiştirmek için dokunun" aria-label="${esc(c.ad)} kromojen: ${c.kromojen === "kirmizi" ? "Kırmızı" : "DAB"}"></button>`
      : "";
    const eski = c.kind === "custom" && KV3 ? `<small class="anti-stok" title="Katalogda yok — kaydedilmez">katalogda yok</small>` : "";
    const adetKutu = c.kind === "cat" && t && t.adet_sorulur
      ? `<label class="adet-kutu" title="Adet (lam sayısı)">×<input type="number" min="1" max="20" step="1" inputmode="numeric" data-adet="${esc(c.key)}" value="${adetSayi(selectedTests.get(c.key))}" aria-label="${esc(c.ad)} adet"></label>` : "";
    return `<span class="anti sel${c.kind === "cat" && c.kromojen === "kirmizi" && kromojenGrubu(c.grup) ? " krom-kirmizi" : ""}${t && stokYok(t) ? " stokyok" : ""}" data-kind="${c.kind}" data-key="${esc(c.key)}">${krom}${esc(c.ad)}${yeniRozet(t)}${c.klon ? `<small>${esc(c.klon)}</small>` : ""}${t ? stokEtiketi(t) : ""}${eski}${adetKutu}${c.kind === "cat" ? testDuyuruIsareti(c.key) : ""}</span>`;
  }).join("");
  // Kromojen satırı: seçili İHK testi varsa — hepsine birden DAB / Kırmızı.
  let ks = $("#kromSatir");
  const ihkSay = chips.filter((c) => c.kind === "cat" && kromojenGrubu(c.grup)).length;
  if (!ks && ihkSay) {
    ks = document.createElement("div");
    ks.id = "kromSatir";
    ks.className = "krom-satir";
    wrap.after(ks);
  }
  if (ks) {
    if (!ihkSay) ks.remove();
    else {
      const kirmizi = chips.filter((c) => c.kind === "cat" && kromojenGrubu(c.grup) && c.kromojen === "kirmizi").length;
      ks.innerHTML = `<span class="ks-ad">Kromojen (İHK)</span><span class="seg ks-seg"><button type="button" data-krom-tum="dab" class="${kirmizi === 0 ? "on" : ""}">DAB</button><button type="button" data-krom-tum="kirmizi" class="${kirmizi === ihkSay ? "on" : ""}">Kırmızı</button></span><span class="ks-ipucu">${kirmizi && kirmizi < ihkSay ? `${kirmizi}/${ihkSay} test kırmızı · ` : ""}tek teste: çipteki ●</span>`;
      ks.querySelectorAll("[data-krom-tum]").forEach((b) => (b.onclick = () => {
        selectedTests.forEach((v) => { if (kromojenGrubu(v.grup)) v.kromojen = b.dataset.kromTum; });
        renderPicked();
      }));
    }
  }
  renderFormDuyurulari();
  wrap.querySelectorAll("[data-adet]").forEach((inp) => {
    const yaz = () => { const v = selectedTests.get(inp.dataset.adet); if (v) { v.adet = Math.min(20, Math.max(1, Math.round(Number(inp.value) || 1))); inp.value = v.adet; } };
    inp.addEventListener("change", yaz);
    inp.addEventListener("input", () => { const v = selectedTests.get(inp.dataset.adet); const n = Math.round(Number(inp.value)); if (v && n >= 1 && n <= 20) v.adet = n; });
    ["pointerdown", "mousedown", "click"].forEach((ev) => inp.addEventListener(ev, (e) => e.stopPropagation()));
  });
  wrap.querySelectorAll(".anti").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest(".adet-kutu")) return;
      const kb = e.target.closest("[data-krom]");
      if (kb) {
        e.stopPropagation();
        const v = selectedTests.get(kb.dataset.krom);
        if (v) v.kromojen = v.kromojen === "kirmizi" ? "dab" : "kirmizi";
        renderPicked();
        return;
      }
      if (el.dataset.kind === "cat") selectedTests.delete(el.dataset.key);
      else { const c = customItems.find((x) => x.ad === el.dataset.key); if (c) c.sel = false; }
      renderAntis($("#antiSearch")?.value || "");
    };
  });
}

// Basit form penceresi (onay penceresi görünümünde) — Promise<{alan: değer} | null>.
// alanlar: [{ad, etiket, tip: "text"|"textarea"|"select", deger, secenekler: [[v, l]], zorunlu, ipucu}]
function formPenceresi({ baslik, aciklama = "", alanlar = [], onayMetni = "Kaydet", iptalMetni = "Vazgeç", kontrol = null }) {
  return new Promise((coz) => {
    const ov = document.createElement("div");
    ov.className = "onay-ov";
    ov.innerHTML = `<form class="onay-kutu fp-kutu" role="dialog" aria-modal="true" aria-labelledby="fpBaslik">
        <h3 id="fpBaslik">${esc(baslik)}</h3>
        ${aciklama ? `<p class="onay-aciklama">${esc(aciklama)}</p>` : ""}
        ${alanlar.map((a, i) => `<label class="fp-alan"><span>${esc(a.etiket)}${a.zorunlu ? " *" : ""}</span>${
          a.tip === "textarea" ? `<textarea class="finput" data-fp="${i}" rows="3" ${a.yer ? `placeholder="${esc(a.yer)}"` : ""}>${esc(a.deger || "")}</textarea>`
          : a.tip === "select" ? `<select class="finput" data-fp="${i}">${(a.secenekler || []).map(([v, l]) => `<option value="${esc(v)}"${v === a.deger ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`
          : `<input class="finput" data-fp="${i}"${a.tip === "date" ? ` type="date"` : ""} value="${esc(a.deger || "")}" ${a.yer ? `placeholder="${esc(a.yer)}"` : ""} maxlength="${a.uzunluk || 200}">`
        }${a.ipucu ? `<small class="fp-ipucu">${esc(a.ipucu)}</small>` : ""}</label>`).join("")}
        <p class="fp-hata" hidden></p>
        <div class="onay-btns"><button type="button" class="btn-ghost" data-fp-iptal>${esc(iptalMetni)}</button><button type="submit" class="btn-primary">${esc(onayMetni)}</button></div>
      </form>`;
    const form = ov.querySelector("form");
    const bitir = (sonuc) => { document.removeEventListener("keydown", tus, true); ov.remove(); coz(sonuc); };
    const tus = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); bitir(null); } };
    ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-fp-iptal]")) bitir(null); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = {};
      alanlar.forEach((a, i) => { v[a.ad] = form.querySelector(`[data-fp="${i}"]`).value.trim(); });
      const eksik = alanlar.find((a) => a.zorunlu && !v[a.ad]);
      const hataEl = form.querySelector(".fp-hata");
      const hata = eksik ? `${eksik.etiket} gerekli` : kontrol ? await kontrol(v) : null;
      if (hata) { hataEl.textContent = hata; hataEl.hidden = false; return; }
      bitir(v);
    });
    document.addEventListener("keydown", tus, true);
    document.body.appendChild(ov);
    const ilk = form.querySelector("[data-fp]");
    if (ilk) ilk.focus();
  });
}

// "Kataloğa eklenmesini iste": test adı + kısa not → yetkililere bildirim.
async function katalogTalepFormu(ad) {
  const v = await formPenceresi({
    baslik: "Kataloğa eklenmesini iste",
    aciklama: "Katalog düzenleme yetkisi olanlara bildirim gider; eklenince ya da katalogda varsa size haber verilir.",
    alanlar: [
      { ad: "ad", etiket: "Test adı", deger: ad, zorunlu: true },
      { ad: "notu", etiket: "Kısa not", tip: "textarea", yer: "ör. klon, hangi vaka için, eş adı…", uzunluk: 1000 },
    ],
    onayMetni: "Talep gönder",
  });
  if (!v) return;
  try {
    await Api.katalogTalepEkle({ ad: v.ad, notu: v.notu || null, grup: grp, talep_eden_id: session.id });
    toast(`“${v.ad}” için talep gönderildi`);
    aramaTemizle();
    talepSayisiTazele();
  } catch (e) {
    toast(katalogHata(e, "Talep gönderilemedi"), true);
  }
}
// Yetkili: formdan kataloğa ekleme — grup zorunlu, tekrar kontrolü veritabanında.
async function formdanKatalogaEkle(ad, onDeger = {}) {
  const gruplar = GROUPS.filter(([k]) => k !== "diger" || (CAT.diger || []).length);
  const v = await formPenceresi({
    baslik: "Kataloğa ekle",
    alanlar: [
      { ad: "ad", etiket: "Test adı", deger: ad, zorunlu: true },
      { ad: "grup", etiket: "Grup", tip: "select", deger: onDeger.grup || (grp !== "diger" ? grp : "ihc"), secenekler: gruplar, zorunlu: true },
      { ad: "klon", etiket: "Klon", deger: onDeger.klon || "" },
      { ad: "kontrol", etiket: "Kontrol", deger: onDeger.kontrol || "" },
      { ad: "es_adlar", etiket: "Eş adlar", deger: onDeger.es_adlar || "", ipucu: "Virgülle ayırın" },
    ],
    onayMetni: "Ekle",
    kontrol: (x) => {
      const a = testAnahtar(x.ad);
      const ayni = KATALOG.find((t) => t.grup === x.grup && !t.birlesti_id && (testAnahtar(t.ad) === a || (t.es_adlar || []).some((e) => testAnahtar(e) === a)));
      return ayni ? `Bu test zaten var: ${ayni.ad}${ayni.aktif === false ? " (gizli)" : ""}` : null;
    },
  });
  if (!v) return null;
  try {
    const es = v.es_adlar ? v.es_adlar.split(",").map((x) => x.trim()).filter(Boolean) : [];
    const row = await Api.katalogKaydet({ grup: v.grup, ad: v.ad, klon: v.klon, kontrol: v.kontrol, aciklama: null, es_adlar: es });
    await katalogYukle();
    const t = katalogTest(row.id) || { id: row.id, ad: v.ad, klon: v.klon, grup: v.grup };
    if ($("#antis")) {
      selectedTests.set(t.id, { ad: t.ad, klon: t.klon || "", grup: t.grup, kromojen: "dab" });
      aramaTemizle();
    }
    toast(`“${v.ad}” kataloğa eklendi${$("#antis") ? " ve seçildi" : ""}`);
    return t;
  } catch (e) {
    toast(katalogHata(e, "Eklenemedi"), true);
    return null;
  }
}

async function addTestToKatalog(ad) {
  try {
    const row = await Api.addTestKatalogQuick(grp, ad);
    (CAT[grp] ??= []).push({ id: row.id, ad: row.ad, klon: "", grup: grp });
    selectedTests.set(row.id, { ad: row.ad, klon: "", grup: grp });
    const input = $("#antiSearch");
    if (input) input.value = "";
    renderAntis("");
    toast(`"${ad}" kataloğa ve seçime eklendi`);
  } catch (e) {
    toast(katalogHata(e, "Eklenemedi"), true);
  }
}
// Katalog yazma hataları: tekrar ("Bu test zaten var: X") ve yetki.
function katalogHata(e, varsayilan) {
  const m = String((e && e.message) || "");
  if (e && e.code === "23505") return /zaten var/.test(m) ? m : "Bu test zaten var";
  if (e && (e.code === "42501" || e.status === 403 || /row-level security|yetki/i.test(m))) return /yetki/i.test(m) && !/row-level/i.test(m) ? m : "Katalog düzenleme yetkiniz yok";
  if (e && (e.code === "P0001" || e.code === "22023") && m) return m;
  return varsayilan;
}
// Tekrar anahtarı — veritabanındaki test_anahtar() ile aynı: Türkçe harfler
// sade, küçük harf, boşluk / tire / nokta / parantez / eğik çizgi atılır.
const TA_HARF = { "İ": "i", I: "i", "ı": "i", "Ş": "s", "ş": "s", "Ğ": "g", "ğ": "g", "Ü": "u", "ü": "u", "Ö": "o", "ö": "o", "Ç": "c", "ç": "c", "Â": "a", "â": "a", "Î": "i", "î": "i", "Û": "u", "û": "u", "É": "e", "é": "e" };
function testAnahtar(s) {
  return String(s || "").replace(/[İIıŞşĞğÜüÖöÇçÂâÎîÛûÉé]/g, (c) => TA_HARF[c]).toLowerCase().replace(/[\s.()/\\\u2010-\u2015-]/g, "");
}
// Arama metni testin bir eş adında geçiyorsa o eş ad (yoksa null).
function esAdEslesen(t, query) {
  const l = t.es_adlar || [];
  for (let i = 0; i < l.length; i++) if (aramaNorm(l[i]).includes(query)) return l[i];
  return null;
}
// (i): testin açıklaması, klonu, kontrolü, eş adları — bilgisi olan testlerde.
function testBilgiIkonu(t) {
  if (!t || !(t.aciklama || t.kontrol || (t.es_adlar || []).length)) return "";
  return `<button type="button" class="test-bilgi" data-test-bilgi="${t.id}" aria-label="${esc(t.ad)} — test bilgisi" aria-haspopup="dialog">i</button>`;
}
function testBilgiHTML(t) {
  const satir = (b, v) => (v ? `<div class="tb-satir"><b>${b}</b><span>${esc(v)}</span></div>` : "");
  return `<div class="nb-baslik">${esc(t.ad)}</div>${t.aciklama ? `<div class="nb-metin">${esc(t.aciklama)}</div>` : ""}`
    + satir("Klon", t.klon) + satir("Kontrol", t.kontrol) + satir("Eş adlar", (t.es_adlar || []).join(", "));
}
function testBilgiBalonu(el) {
  const t = KATALOG.find((x) => x.id === el.dataset.testBilgi) || katalogTest(el.dataset.testBilgi);
  if (!t) return;
  const b = balonHazirla();
  b.innerHTML = testBilgiHTML(t);
  balonGoster(b, el, "test:" + t.id, true);
  b.setAttribute("aria-label", "Test bilgisi");
}

function bindPicker(withQuickFill) {
  $("#groups").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $$("#groups button").forEach((x) => x.classList.remove("on")); b.classList.add("on");
    grp = b.dataset.g;
    if (withQuickFill) { renderSets(); renderMySets(); }
    renderAntis();
  });
  $("#antiSearch").addEventListener("input", (e) => renderAntis(e.target.value));
  // Sonuçlara / seçilenlere dokunmak odağı arama kutusundan ALMASIN — mobilde
  // klavye kapanmasın, masaüstünde imleç kutuda kalsın (tıklama yine çalışır).
  ["#antis", "#pickedChips"].forEach((s) => ["pointerdown", "mousedown"].forEach((ev) =>
    $(s).addEventListener(ev, (e) => { if (e.target.closest(".anti, .anti-add")) e.preventDefault(); })));
  // Enter: o an görünen ilk sonucu (ya da eşleşme yoksa "+ ... olarak ekle"
  // seçeneğini) seçip kutuyu temizler — art arda isim yazıp Enter'a basarak
  // fareye dokunmadan hızlıca ekleme.
  $("#antiSearch").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const input = $("#antiSearch");
    if (!input.value.trim()) return;
    const first = $("#antis .anti, #antis .anti-add");
    if (!first) return; // katalogda yok + ekleme yetkisi yok: yazılan kalsın
    first.click();
    input.value = "";
    renderAntis("");
    input.focus();
  });
  if (withQuickFill) {
    $("#setSearch").addEventListener("input", renderSets);
  }
  $("#addOtherBtn").addEventListener("click", () => {
    const v = $("#otherin").value.trim(); if (!v) return;
    const existing = customItems.find((c) => c.ad === v);
    if (existing) existing.sel = true; else customItems.push({ ad: v, sel: true, grup: "diger" });
    $("#otherin").value = ""; renderAntis();
  });
  $("#bulkPickToggle").addEventListener("click", () => {
    $("#bulkPickBox").classList.toggle("show");
  });
  $("#bulkPickAdd").addEventListener("click", bulkPickSelect);
  if (withQuickFill) { renderSets(); renderMySets(); }
  renderAntis();
}

// "Toplu Seç" — yapıştırılan satırları (İsim, Klon — klon opsiyonel)
// mevcut katalogla eşleştirir; eşleşenler doğrudan seçime eklenir,
// eşleşmeyenler test_katalog'a yeni kayıt olarak eklenip (bulkCreateTestKatalogEntries
// ile — Test Kataloğu'ndaki toplu ekleme ile aynı mekanizma) seçime eklenir.
async function bulkPickSelect() {
  const items = parseBulkLines($("#bulkPickText").value);
  if (!items.length) { toast("Eklenecek satır yok", true); return; }
  const btn = $("#bulkPickAdd");
  btn.disabled = true;
  try {
    const catalog = CAT[grp] || [];
    const toCreate = [];
    let matchedCount = 0;
    items.forEach((it) => {
      const a = testAnahtar(it.ad);
      const esit = (t) => testAnahtar(t.ad) === a || (t.es_adlar || []).some((x) => testAnahtar(x) === a);
      const found = catalog.find(esit) || Object.values(CAT).flat().find(esit);
      if (found) {
        selectedTests.set(found.id, { ad: found.ad, klon: found.klon, grup: found.grup, kromojen: "dab" });
        matchedCount++;
      } else if (!toCreate.some((t) => t.ad.toLowerCase() === it.ad.toLowerCase())) {
        toCreate.push(it);
      }
    });
    if (toCreate.length && !canKatalogEkle()) {
      // Kataloğa ekleme yetkisi yok: bulunamayanlar kutuda kalır.
      $("#bulkPickText").value = toCreate.map((t) => t.ad).join("\n");
      renderAntis("");
      toast(KV3 ? `${matchedCount} test seçildi; ${toCreate.length} satır katalogda yok — arama kutusundan “Kataloğa eklenmesini iste”`
        : `${matchedCount} test seçildi; ${toCreate.length} satır katalogda yok — “Diğer” grubunda serbest metinle isteyebilirsiniz`, true);
      return;
    }
    if (toCreate.length) {
      const created = await Api.bulkCreateTestKatalogEntries(grp, toCreate);
      created.forEach((row) => {
        (CAT[grp] ??= []).push({ id: row.id, ad: row.ad, klon: row.klon || "", grup: grp });
        selectedTests.set(row.id, { ad: row.ad, klon: row.klon || "", grup: grp });
      });
    }
    $("#bulkPickText").value = "";
    $("#bulkPickBox").classList.remove("show");
    renderAntis("");
    toast(`${matchedCount} kataloğa kayıtlıydı, ${toCreate.length} yeni eklendi — hepsi seçime alındı`);
  } catch (e) {
    toast(katalogHata(e, "Toplu seçim başarısız"), true);
  } finally {
    btn.disabled = false;
  }
}

function collectPickedTestler() {
  const testler = [];
  selectedTests.forEach((v, id) => testler.push({ test_id: id, grup: v.grup, ...(kromojenGrubu(v.grup) && v.kromojen === "kirmizi" ? { kromojen: "kirmizi" } : {}), ...(adetSayi(v) > 1 ? { adet: adetSayi(v) } : {}) }));
  customItems.filter((c) => c.sel).forEach((c) => testler.push({ ozel_test: c.ad, grup: c.grup }));
  return testler;
}

// ================================================================
// YENİ İSTEK FORMU
// ================================================================
function showForm(prefill) {
  // Teknisyen sıfırdan istem giremez (RLS de reddeder) — tek yolu "Tekrar İste".
  if (!canCreateIstem()) { toast("Yeni istem girme yetkiniz yok — mevcut bir kalem için \"Tekrar İste\"yi kullanın", true); return; }
  navigate("kuyruk");
  grp = "ihc"; prio = "rutin";
  selectedTests = new Map(); customItems = [];
  if (prefill && prefill.testler) {
    grp = prefill.grup || "ihc";
    applySetTestler(prefill.testler);
  }

  const seciliUzman = varsayilanUzman();
  const rail = $("#rail");
  rail.innerHTML = `
    <div class="rail-head"><h2>Yeni İstek</h2><button class="rx" id="closeForm">×</button></div>
    <div class="rail-body">
      <div class="sepet-bar hidden" id="sepetBar"></div>
      <div class="sepet-duz hidden" id="sepetDuzSerit"></div>
      <div class="m-sec"><p class="m-label">Uzman adına</p>
        <select class="onbehalf" id="mUzman"><option value="">${uzmanSecenekleri().length ? "— Uzman seçin —" : "— başkası adına istem yetkiniz yok —"}</option>${uzmanSecenekleri().map((u) => `<option value="${u.id}"${u.id === seciliUzman ? " selected" : ""}>${esc(u.ad_soyad)}</option>`).join("")}</select></div>
      <div class="m-sec"><p class="m-label">Patoloji No</p>
        <div class="patrow"><input id="mPat" placeholder="ör. 11240/26">
          <button type="button" class="scan" id="scanBtn" title="Barkodu okut (istem kağıdındaki etiket)" aria-label="Patoloji No'yu barkoddan oku">${TARA_IKON}</button></div>
        <div class="bk-not hidden" id="mPatBk">Barkoddan okundu — İstek Ver'den önce kontrol edin.</div>
        <div class="kons-uyari hidden" id="mKonsUyari" role="status"></div>
        ${Api.konsDestekli() ? `<label class="kons-cb"><input type="checkbox" id="mKons"> Konsültasyon</label>
        <div class="kons-alan hidden" id="mKonsAlan"><input class="finput" id="mKonsNo" placeholder="Dış merkez no — ör. 17281/26" maxlength="60" autocomplete="off" aria-label="Dış merkez no"></div>` : ""}</div>
      <div class="m-sec"><p class="m-label">Blok Seçimi <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— manuel, opsiyonel</span></p>
        <div class="blocks" id="blocks"><input class="bin" id="blockin" placeholder="+ blok"></div></div>
      <div class="onceki-sec hidden" id="oncekiSec"></div>
      ${pickerSectionsHTML({ withQuickFill: true })}
      <div class="m-sec"><p class="m-label">Öncelik</p>
        <div class="prios" id="prios"><button class="on" data-p="rutin">Rutin</button><button data-p="acil">Acil</button><button data-p="stat">Çok Acil</button></div></div>
      <div class="m-sec" style="margin-bottom:2px"><p class="m-label">Not</p><textarea id="mNot" placeholder="Teknisyene not…"></textarea></div>
    </div>
    <div class="rail-foot"><button class="btn-ghost" id="cancelForm">İptal</button>${topluAktif() ? `<button class="btn-ghost btn-sepet" id="sepeteEkleBtn" title="Göndermeden sepete ekle — patoloji no, blok ve testler temizlenir, uzman ve öncelik kalır">Sepete ekle</button>` : ""}<button class="btn-primary" id="submitForm">İstek Ver</button></div>`;

  sepetDuzenlenen = null;
  $("#closeForm").onclick = showEmpty;
  // Barkod (barkod.js): kalıba uyan değer alana yazılır; alan düzenlenebilir
  // kalır, form kendiliğinden gönderilmez. Odak blok alanına geçer (sıradaki
  // giriş); bloğa bir şey yazılmaz.
  $("#scanBtn").onclick = () => {
    if (!window.BarkodOkuyucu) { toast("Barkod okuyucu yüklenemedi — Patoloji No'yu elle girin", true); return; }
    BarkodOkuyucu.ac({
      baslik: "Patoloji No — barkodu okut",
      onSonuc: (deger) => {
        const inp = $("#mPat");
        if (!inp) return; // form bu arada kapatıldı
        inp.value = deger;
        yaziyorEtkilesim();
        inp.classList.add("bk-dolu");
        $("#mPatBk").classList.remove("hidden");
        ($("#blockin") || inp).focus();
      },
      // "Elle Gir": kamera kapanır, doğrudan Patoloji No alanında yazmaya devam edilir.
      onElle: () => {
        const inp = $("#mPat");
        if (!inp) return;
        inp.focus();
        inp.select();
      },
    });
  };
  $("#mPat").addEventListener("input", () => {
    $("#mPat").classList.remove("bk-dolu");
    $("#mPatBk").classList.add("hidden");
    konsUyariZamanla();
  });
  $("#mPat").addEventListener("blur", () => konsUyariGoster());
  const konsCb = $("#mKons");
  if (konsCb) {
    konsCb.onchange = () => {
      $("#mKonsAlan").classList.toggle("hidden", !konsCb.checked);
      if (konsCb.checked) $("#mKonsNo").focus();
    };
  }
  $("#mKonsUyari").onclick = (e) => {
    const b = e.target.closest("[data-kons]");
    if (!b) return;
    if (b.dataset.kons === "tasi") konsTasi();
    else { konsBirakilan = $("#mPat").value.trim(); konsUyariGizle(); }
  };
  $("#cancelForm").onclick = showEmpty;
  $$("#groups button").forEach((b) => b.classList.toggle("on", b.dataset.g === grp));
  bindPicker(true);

  $("#blockin").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.value.trim()) {
      e.preventDefault();
      bloklariEkle(e.target.value);
      e.target.value = "";
    }
  });
  // Satır sonlu yapıştırma: tek satırlık alan satır sonlarını silerdi
  // ("Yp1\nYp2" → "Yp1Yp2") — satırlar ayrı blok olarak eklenir.
  $("#blockin").addEventListener("paste", (e) => {
    const t = (e.clipboardData && e.clipboardData.getData("text")) || "";
    if (!/[\r\n]/.test(t)) return;
    e.preventDefault();
    const inp = e.target;
    const metin = inp.value.slice(0, inp.selectionStart) + "\n" + t + "\n" + inp.value.slice(inp.selectionEnd);
    inp.value = "";
    bloklariEkle(metin);
  });
  $("#prios").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $$("#prios button").forEach((x) => x.classList.remove("on")); b.classList.add("on");
    prio = b.dataset.p;
  });
  $("#submitForm").onclick = submitForm;
  if ($("#sepeteEkleBtn")) $("#sepeteEkleBtn").onclick = sepeteEkle;
  sepetFormunuBagla();
  renderSepet();
  renderOncekiTestler();
}

// "Uzman adına": son kullanılan uzman kullanıcı başına hatırlanır (ortak
// bilgisayar) — İstek Ver başarılı olunca yazılır. Hatırlanan uzman artık
// aktif uzman listesinde değilse alan boş gelir; hiç kayıt yoksa giriş yapan
// uzman kendi adıyla başlar. Boş alanla İstek Ver yapılamaz.
const sonUzmanKey = () => "istem_son_uzman:" + (session ? session.id : "");
function sonUzmanKaydet(id) {
  try { localStorage.setItem(sonUzmanKey(), id); } catch (e) { /* hatırlanmaz */ }
}
// "Uzman adına" yetkisi yoksa yalnız kendi adı seçilebilir (uzman değilse
// alan boş kalır; veritabanı da başkası adına kaydı reddeder).
const uzmanSecenekleri = () => (yetki("uzman_adina") ? UZMANLAR : UZMANLAR.filter((u) => session && u.id === session.id));
function varsayilanUzman() {
  const liste = uzmanSecenekleri();
  let kayitli = null;
  try { kayitli = localStorage.getItem(sonUzmanKey()); } catch (e) { kayitli = null; }
  if (kayitli && liste.some((u) => u.id === kayitli)) return kayitli;
  if (kayitli && yetki("uzman_adina")) return null;
  return session && liste.some((u) => u.id === session.id) ? session.id : null;
}

// İş Kuyruğu / Hizmetler arama kutusu: barkod okutulunca değer kutuya yazılır,
// uygula(v) süzmeyi yapar (TAM eşleşme). "Elle Gir" kutuya odaklar.
function barkodlaAra(inputSel, uygula) {
  if (!window.BarkodOkuyucu) { toast("Barkod okuyucu yüklenemedi — numarayı elle yazın", true); return; }
  BarkodOkuyucu.ac({
    baslik: "Barkodu okut — vakayı ara",
    onSonuc: (v) => {
      const inp = $(inputSel);
      if (inp) inp.value = v;
      uygula(v);
      toast(`Barkod okundu: ${v}`);
    },
    onElle: () => { const inp = $(inputSel); if (inp) { inp.focus(); inp.select(); } },
  });
}

// ================================================================
// SEPET — toplu istem (toplu_sema.sql). Vakalar göndermeden tarayıcıda,
// kullanıcı başına (istem_sepet:<id>) birikir; "Toplu gönder" hepsini TEK
// RPC'yle (tek veritabanı işlemi: ya hepsi ya hiçbiri) kaydeder.
// Vaka: { id, patoloji_no, bloklar: [..], testler: [{ test_id, ozel_test,
//         grup, ad, klon }], uzman_id, uzman_adi, oncelik, not_metni, eklendi }
// "Test" sayısı = oluşacak kalem sayısı (blok × test).
// ================================================================
let sepetDuzenlenen = null; // formda düzenlenen sepet vakasının id'si
let sepetAcik = false;      // sepet listesi açık mı (form içinde)
const sepetKey = () => "istem_sepet:" + (session ? session.id : "");
const oncekiTestKey = () => "istem_onceki_testler:" + (session ? session.id : "");
// Sepet ancak toplu_sema.sql çalıştıysa (görünümde toplu kolonları varsa) açılır.
const topluAktif = () => (Api.topluDestekli ? Api.topluDestekli() : rows.some((r) => "toplu_id" in r));
function sepetOku() {
  if (!session) return [];
  try { const v = JSON.parse(localStorage.getItem(sepetKey()) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function sepetYaz(liste) {
  try { if (liste.length) localStorage.setItem(sepetKey(), JSON.stringify(liste)); else localStorage.removeItem(sepetKey()); } catch (e) { toast("Sepet bu tarayıcıda saklanamadı", true); }
  renderSepet();
  yaziyorYayinla(true); // "FD · 4 vaka hazırlıyor…"
}
const sepetKalemSayisi = (v) => Math.max(1, (v.bloklar || []).length) * (v.testler || []).length;
const sepetOzet = (liste) => ({ vaka: liste.length, test: liste.reduce((n, v) => n + sepetKalemSayisi(v), 0) });
const sepetBlokTxt = (v) => (v.bloklar && v.bloklar.length ? v.bloklar.join(", ") : "—");
const sepetTestTxt = (v) => v.testler.map((t) => `${t.ad}${adetSayi(t) > 1 ? ` ×${adetSayi(t)}` : ""}${t.kromojen === "kirmizi" ? " (Kırmızı)" : ""}`).join(", ");

// Formdaki seçili testler, adlarıyla (sepet ve "önceki vakanın testleri" için).
function secilenTestler() {
  const l = [];
  selectedTests.forEach((v, id) => l.push({ test_id: id, ozel_test: null, grup: v.grup, ad: v.ad, klon: v.klon || "", ...(kromojenGrubu(v.grup) && v.kromojen === "kirmizi" ? { kromojen: "kirmizi" } : {}), ...(adetSayi(v) > 1 ? { adet: adetSayi(v) } : {}) }));
  customItems.filter((c) => c.sel).forEach((c) => l.push({ test_id: null, ozel_test: c.ad, grup: c.grup, ad: c.ad, klon: "" }));
  return l;
}
// ---------------- Konsültasyon no (kons_eski_sema.sql) ----------------
// Patoloji no'ya dış merkez numarası eklenmişse ("20423/26 (dm no 17281/26)")
// öneri: "Ek bilgiyi Konsültasyon alanına taşı?" [Taşı] [Olduğu gibi bırak].
// Taşı → patoloji no ilk kısım kalır; parantez ve "dm no" / "kons" gibi
// önekler atılıp yalnız numara Dış merkez no alanına yazılır. "Olduğu gibi
// bırak" o değer için bir daha sorulmaz.
let konsBirakilan = null;
let konsUyariZaman = null;
// Dönen: { pat, kons } ya da null (taşınacak ek bilgi yok).
function konsAyikla(deger) {
  const t = String(deger == null ? "" : deger).trim();
  const m = t.match(/\s|\(|\[|dm|kons/i);
  if (!m || !m.index) return null;
  const pat = t.slice(0, m.index).trim();
  let kalan = t.slice(m.index).replace(/[()[\]]/g, " ");
  kalan = kalan.replace(/(?:d[ıi]ş\s*merkez|dm|kons(?:[üu]ltasyon)?)\.?\s*(?:no|numaras[ıi]|nu)?\.?\s*[:#=-]?/gi, " ")
    .replace(/\s+/g, " ").trim();
  const sayi = kalan.match(/\d[\w/.-]*/);
  const kons = (sayi ? sayi[0] : kalan).replace(/[.,;:-]+$/, "").slice(0, 60);
  return pat && kons ? { pat, kons } : null;
}
function konsUyariGizle() {
  clearTimeout(konsUyariZaman);
  const el = $("#mKonsUyari");
  if (el) { el.classList.add("hidden"); el.innerHTML = ""; delete el.dataset.deger; }
}
function konsUyariZamanla() {
  clearTimeout(konsUyariZaman);
  konsUyariZaman = setTimeout(konsUyariGoster, 700);
}
function konsUyariGoster() {
  clearTimeout(konsUyariZaman);
  const inp = $("#mPat"), el = $("#mKonsUyari");
  if (!inp || !el || !Api.konsDestekli()) return;
  const deger = inp.value.trim();
  const a = deger && deger !== konsBirakilan ? konsAyikla(deger) : null;
  if (!a) { konsUyariGizle(); return; }
  // Aynı öneri zaten görünüyorsa yeniden çizilmez — alandan çıkış (blur)
  // "Taşı"ya basılırken düğmeyi değiştirip tıklamayı kaybettirmesin.
  if (!el.classList.contains("hidden") && el.dataset.deger === deger) return;
  el.dataset.deger = deger;
  el.innerHTML = `<div class="ku-metin">Ek bilgiyi Konsültasyon alanına taşı? <span class="ku-onizleme"><b>${esc(a.pat)}</b> · Kons: <b>${esc(a.kons)}</b></span></div>
    <div class="ku-aks"><button type="button" class="btn-primary btn-sm" data-kons="tasi">Taşı</button><button type="button" class="btn-ghost btn-sm" data-kons="birak">Olduğu gibi bırak</button></div>`;
  el.classList.remove("hidden");
}
function konsTasi() {
  const inp = $("#mPat");
  const a = inp && konsAyikla(inp.value);
  if (!a) { konsUyariGizle(); return; }
  inp.value = a.pat;
  const cb = $("#mKons");
  if (cb) { cb.checked = true; $("#mKonsAlan").classList.remove("hidden"); $("#mKonsNo").value = a.kons; }
  konsUyariGizle();
  if (typeof yaziyorEtkilesim === "function") yaziyorEtkilesim();
  toast(`Konsültasyon no: ${a.kons}`);
}
// Formdaki konsültasyon no: işaretli değilse null; işaretli ama boşsa uyarı
// verip undefined (gönderim durur).
function formKonsNo() {
  const cb = $("#mKons");
  if (!cb || !cb.checked) return null;
  const v = $("#mKonsNo").value.trim();
  if (!v) { toast("Dış merkez no girin ya da Konsültasyon işaretini kaldırın", true); $("#mKonsNo").focus(); return undefined; }
  return v.slice(0, 60);
}
function formKonsYukle(kons) {
  const cb = $("#mKons");
  if (!cb) return;
  cb.checked = Boolean(kons);
  $("#mKonsAlan").classList.toggle("hidden", !kons);
  $("#mKonsNo").value = kons || "";
}

// İstek Ver ile aynı kurallar; Enter'sız yazılan blok da eklenir. Hata → null (bildirim gösterildi).
function formdanVaka() {
  const patNo = $("#mPat").value.trim();
  if (!patNo) { toast("Patoloji no gerekli", true); $("#mPat").focus(); return null; }
  if (bekleyenBlokGonderimdeDur()) return null;
  const bloklar = formBloklari();
  const testler = secilenTestler();
  if (!testler.length) { toast("En az bir test seçin", true); return null; }
  const uzmanEl = $("#mUzman");
  if (!uzmanEl.value && uzmanSecenekleri().length) { toast("Uzman adına seçin", true); uzmanEl.focus(); return null; }
  const kons_no = formKonsNo();
  if (kons_no === undefined) return null;
  return {
    id: window.crypto && crypto.randomUUID ? crypto.randomUUID() : `v${Date.now()}${Math.random().toString(36).slice(2)}`,
    patoloji_no: patNo, kons_no, bloklar, testler,
    uzman_id: uzmanEl.value, uzman_adi: uzmanEl.selectedOptions[0]?.textContent || "",
    oncelik: prio, not_metni: $("#mNot").value.trim() || null, eklendi: new Date().toISOString(),
  };
}

// "Bu test bu blok için zaten istenmiş": aynı patoloji no + blok + test sepette
// (düzenlenen vaka hariç) ya da kuyrukta tamamlanmamış olarak. Karşılaştırma
// ilişkili-kalem eşleştirmesiyle aynı (boşluk / büyük-küçük harf yok sayılır);
// test adı + grup.
function mukerrerler(vaka, sepet) {
  const tAd = (ad) => String(ad || "").trim().toLocaleLowerCase("tr");
  const anahtar = (pat, blok, ad, grup) => `${patNorm(pat)}\u0000${blokAnahtar(blok)}\u0000${tAd(ad)}\u0000${grup}`;
  const yeni = new Map();
  (vaka.bloklar.length ? vaka.bloklar : [""]).forEach((b) => vaka.testler.forEach((t) => yeni.set(anahtar(vaka.patoloji_no, b, t.ad, t.grup), `${vaka.patoloji_no} · ${b || "—"} · ${t.ad}`)));
  const bulunan = new Map();
  sepet.forEach((v) => (v.bloklar.length ? v.bloklar : [""]).forEach((b) => v.testler.forEach((t) => {
    const k = anahtar(v.patoloji_no, b, t.ad, t.grup);
    if (yeni.has(k) && !bulunan.has(k)) bulunan.set(k, `${yeni.get(k)} (sepette)`);
  })));
  rows.forEach((r) => {
    if (r.durum === "tamamlandi") return;
    const k = anahtar(r.patoloji_no, r.blok_no, r.test_adi, r.grup);
    if (yeni.has(k) && !bulunan.has(k)) bulunan.set(k, `${yeni.get(k)} (kuyrukta ${PILL[r.durum][1]})`);
  });
  return [...bulunan.values()];
}

// Patoloji no, blok, testler ve not temizlenir; uzman ve öncelik kalır.
function formuSepetSonrasiTemizle() {
  const pat = $("#mPat");
  pat.value = "";
  pat.classList.remove("bk-dolu");
  $("#mPatBk")?.classList.add("hidden");
  $$("#blocks .bchip").forEach((c) => c.remove());
  const bi = $("#blockin"); if (bi) bi.value = "";
  selectedTests = new Map(); customItems = [];
  const ara = $("#antiSearch"); if (ara) ara.value = "";
  renderAntis("");
  const not = $("#mNot"); if (not) not.value = "";
  formKonsYukle(null);
  konsBirakilan = null;
  konsUyariGizle();
}

async function sepeteEkle() {
  const vaka = formdanVaka();
  if (!vaka) return;
  const liste = sepetOku();
  const cakisan = mukerrerler(vaka, liste.filter((v) => v.id !== sepetDuzenlenen));
  if (cakisan.length && !(await onayPenceresi({
    baslik: "Bu test bu blok için zaten istenmiş",
    aciklama: "Yine de sepete eklensin mi?",
    liste: cakisan,
    onayMetni: "Yine de ekle",
    tekSutun: true,
  }))) return;
  // Kritik duyuru onayı vaka bazında burada; onaylananlar vakaya yazılır —
  // Toplu gönder'de yalnız bundan SONRA açılan / kritiğe yükseltilenler sorulur.
  // (Düzenlenen vakada daha önce onaylananlar tekrar sorulmaz.)
  const kritik = kritikDuyurular(vaka.testler.map((t) => t.test_id).filter(Boolean));
  const oncekiOnay = (sepetDuzenlenen && liste.find((v) => v.id === sepetDuzenlenen)?.onayli_duyurular) || [];
  const sorulacak = kritik.filter((d) => !oncekiOnay.includes(d.id));
  if (sorulacak.length && !(await kritikOnayi(sorulacak, "Yine de ekle"))) return;
  vaka.onayli_duyurular = kritik.map((d) => d.id);
  const duzenlenen = sepetDuzenlenen && liste.findIndex((v) => v.id === sepetDuzenlenen);
  if (sepetDuzenlenen && duzenlenen >= 0) liste[duzenlenen] = { ...vaka, id: sepetDuzenlenen, eklendi: liste[duzenlenen].eklendi };
  else liste.push(vaka);
  const guncellendi = Boolean(sepetDuzenlenen && duzenlenen >= 0);
  sepetDuzenlenen = null;
  oncekiTestleriKaydet(vaka.testler);
  formuSepetSonrasiTemizle(); // önce: yayın eklenen vakanın patoloji no'suyla gitmesin
  sepetYaz(liste);
  renderOncekiTestler();
  const oz = sepetOzet(liste);
  toast(`${guncellendi ? "Sepette güncellendi" : "Sepete eklendi"}: ${vaka.patoloji_no} · Sepet: ${oz.vaka} vaka · ${oz.test} test`);
  $("#mPat").focus(); // barkodla art arda okutulabilsin
}

// Sepetteki vaka forma geri yüklenir; "Sepette güncelle" onu yerinde değiştirir.
function sepetDuzenle(id) {
  const v = sepetOku().find((x) => x.id === id);
  if (!v || !$("#mPat")) return;
  const dolu = $("#mPat").value.trim() || $$("#blocks .bchip").length || selectedTests.size || customItems.some((c) => c.sel);
  if (dolu && sepetDuzenlenen !== id && !confirm("Formdaki gönderilmemiş bilgiler silinip sepetteki vaka yüklensin mi?")) return;
  formuSepetSonrasiTemizle();
  $("#mPat").value = v.patoloji_no;
  formKonsYukle(v.kons_no || null);
  v.bloklar.forEach((b) => addBlockChip(b));
  v.testler.forEach((t) => {
    if (t.test_id) selectedTests.set(t.test_id, { ad: t.ad, klon: t.klon || "", grup: t.grup, kromojen: t.kromojen || "dab", adet: adetSayi(t) });
    else serbestEkle(t.ozel_test || t.ad, t.grup);
  });
  serbestAtlananBildir();
  renderAntis("");
  const uz = $("#mUzman");
  uz.value = uzmanSecenekleri().some((u) => u.id === v.uzman_id) ? v.uzman_id : "";
  if (!uz.value && uzmanSecenekleri().length) toast(`${v.uzman_adi || "Seçilen uzman"} artık listede yok — uzman seçin`, true);
  prio = v.oncelik || "rutin";
  $$("#prios button").forEach((b) => b.classList.toggle("on", b.dataset.p === prio));
  $("#mNot").value = v.not_metni || "";
  sepetDuzenlenen = id;
  sepetAcik = false;
  renderSepet();
  $("#rail .rail-body")?.scrollTo({ top: 0 });
  $("#mPat").focus();
}
function sepetDuzenlemeBitir() {
  sepetDuzenlenen = null;
  formuSepetSonrasiTemizle();
  renderSepet();
}
function sepettenSil(id) {
  const liste = sepetOku();
  const v = liste.find((x) => x.id === id);
  if (!v || !confirm(`${v.patoloji_no} sepetten çıkarılsın mı?`)) return;
  if (sepetDuzenlenen === id) sepetDuzenlemeBitir();
  sepetYaz(liste.filter((x) => x.id !== id));
  toast(`Sepetten çıkarıldı: ${v.patoloji_no}`);
}
async function sepetiBosalt() {
  const liste = sepetOku();
  if (!liste.length) return;
  if (!(await onayPenceresi({ baslik: `Sepetteki ${liste.length} vaka silinsin mi?`, aciklama: "Gönderilmemiş vakalar kalıcı olarak silinir.", liste: liste.map((v) => v.patoloji_no), onayMetni: "Sepeti boşalt" }))) return;
  if (sepetDuzenlenen) sepetDuzenlemeBitir();
  sepetYaz([]);
  toast("Sepet boşaltıldı");
}

// Toplu gönder — onay → TEK RPC (tek işlem). Başarıda sepet boşalır; hata
// olursa sepet aynen kalır.
async function topluGonder() {
  let liste = sepetOku();
  if (!liste.length) return;
  if (sepetDuzenlenen) { toast("Önce düzenlenen vakayı \"Sepette güncelle\" ile kaydedin ya da düzenlemeden vazgeçin", true); return; }
  // Yalnız sepete eklendikten SONRA açılan ya da kritiğe yükseltilen kritik
  // duyurular sorulur (eklerken onaylananlar vakada kayıtlı).
  const yeniKritik = [];
  liste.forEach((v) => kritikDuyurular(v.testler.map((t) => t.test_id).filter(Boolean))
    .forEach((d) => { if (!(v.onayli_duyurular || []).includes(d.id)) yeniKritik.push({ v, d }); }));
  if (yeniKritik.length) {
    if (!(await onayPenceresi({
      baslik: "Sepete eklendikten sonra kritik duyuru açıldı",
      aciklama: "Bu vakalar yine de gönderilsin mi?",
      liste: yeniKritik.map(({ v, d }) => `${v.patoloji_no} · ${dyTestAd(d)} — ${d.baslik}`),
      onayMetni: "Yine de gönder",
      tekSutun: true,
    }))) return;
    // Onaylananlar kaydedilir — gönderim başarısız olur da tekrar denenirse yeniden sorulmaz.
    liste = liste.map((v) => {
      const ek = yeniKritik.filter((x) => x.v.id === v.id).map((x) => x.d.id);
      return ek.length ? { ...v, onayli_duyurular: [...new Set([...(v.onayli_duyurular || []), ...ek])] } : v;
    });
    sepetYaz(liste);
  }
  const oz = sepetOzet(liste);
  if (!(await onayPenceresi({
    baslik: `${oz.vaka} vaka, ${oz.test} test toplu gönderilecek`,
    aciklama: "Hepsi tek işlemde kaydedilir: biri bile kaydedilemezse hiçbiri kaydedilmez.",
    liste: liste.map((v) => `${v.patoloji_no} · ${sepetBlokTxt(v)} · ${sepetTestTxt(v)}`),
    onayMetni: "Toplu gönder",
    tekSutun: true,
  }))) return;
  const btn = $("#topluGonderBtn"); if (btn) btn.disabled = true;
  try {
    const s = await Api.topluIstemOlustur(liste.map((v) => ({
      patoloji_no: v.patoloji_no, ...(v.kons_no ? { kons_no: v.kons_no } : {}), uzman_id: v.uzman_id, oncelik: v.oncelik, not_metni: v.not_metni,
      bloklar: v.bloklar, testler: v.testler.map((t) => ({ test_id: t.test_id || null, ozel_test: t.ozel_test || null, grup: t.grup, ...(t.kromojen === "kirmizi" ? { kromojen: "kirmizi" } : {}), ...(adetSayi(t) > 1 ? { adet: adetSayi(t) } : {}) })),
    })));
    sonUzmanKaydet(liste[liste.length - 1].uzman_id);
    sepetAcik = false;
    sepetYaz([]);
    toast(`${s?.istem ?? oz.vaka} vaka, ${s?.kalem ?? oz.test} test gönderildi`);
    setDurumTab("all");
    $$("#tabs button").forEach((x) => x.classList.toggle("on", isTabActive(x.dataset.f)));
    showEmpty();
    await loadQueue();
    Api.getSonKullanilanTestler(session.id).then((r) => { RECENT_TESTS = buildRecentTests(r); }).catch(() => {});
  } catch (e) {
    const b = $("#topluGonderBtn"); if (b) b.disabled = false;
    toast(`Toplu gönderilemedi — sepet olduğu gibi duruyor. ${topluHataMesaji(e)}`, true);
  }
}
function topluHataMesaji(e) {
  const m = String((e && e.message) || "");
  if (e && (e.code === "PGRST202" || e.code === "42883")) return "Toplu gönderim için toplu_sema.sql çalıştırılmalı.";
  if (e && (e.code === "42501" || /row-level security/i.test(m))) return "Bu istemleri açma yetkiniz yok.";
  if (e && e.code === "23503") return "Bir vakadaki uzman ya da test artık geçerli değil — düzenleyip tekrar deneyin.";
  if (e && e.code === "22023") return m;
  return m || "Bağlantıyı kontrol edip tekrar deneyin.";
}

// ---------------- "Önceki vakanın testleri" ----------------
function oncekiTestleriKaydet(testler) {
  try { localStorage.setItem(oncekiTestKey(), JSON.stringify(testler.map((t) => ({ test_id: t.test_id || null, ozel_test: t.ozel_test || null, grup: t.grup, ad: t.ad, klon: t.klon || "" })))); } catch (e) { /* hatırlanmaz */ }
}
function oncekiTestler() {
  try { const v = JSON.parse(localStorage.getItem(oncekiTestKey()) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function renderOncekiTestler() {
  const el = $("#oncekiSec"); if (!el) return;
  const l = oncekiTestler();
  el.classList.toggle("hidden", !l.length);
  el.innerHTML = l.length ? `<button type="button" class="onceki-btn" id="oncekiBtn" title="Bir önceki vakada seçilen testleri tekrar seç">↻ Önceki vakanın testleri</button><span class="onceki-ad">${esc(l.map((t) => t.ad).join(", "))}</span>` : "";
}
function oncekiTestleriSec() {
  const l = oncekiTestler();
  if (!l.length) return;
  // Katalog testi hâlâ katalogda (aktif) olmalı; serbest testler aynen.
  const katalog = new Map(Object.values(CAT).flat().map((t) => [t.id, t]));
  let atlanan = 0;
  l.forEach((t) => {
    if (t.test_id) {
      const k = katalog.get(t.test_id);
      if (!k) { atlanan++; return; }
      selectedTests.set(t.test_id, { ad: k.ad, klon: k.klon || "", grup: k.grup, kromojen: kromojenGrubu(k.grup) && t.kromojen === "kirmizi" ? "kirmizi" : "dab" });
    } else if (!serbestEkle(t.ozel_test, t.grup)) atlanan++;
  });
  renderAntis($("#antiSearch")?.value || "");
  yaziyorEtkilesim();
  toast(`${l.length - atlanan} test seçildi${atlanan ? ` · ${atlanan} test artık katalogda yok` : ""}`);
}

// ---------------- Sepet görünümü (form içinde + "Yeni İstek" rozeti) ----------------
function renderSepet() {
  const liste = sepetOku();
  const oz = sepetOzet(liste);
  // Sol menüdeki "Yeni İstek" düğmesinde rozet — form kapalıyken de görünür.
  const nb = $("#newBtn");
  if (nb) {
    let r = nb.querySelector(".sepet-rozet");
    if (!r) { nb.insertAdjacentHTML("beforeend", `<span class="sepet-rozet" hidden></span>`); r = nb.querySelector(".sepet-rozet"); }
    r.hidden = !liste.length;
    r.textContent = liste.length;
    r.title = liste.length ? `Sepet: ${oz.vaka} vaka · ${oz.test} test` : "";
  }
  const bar = $("#sepetBar");
  if (bar) {
    bar.classList.toggle("hidden", !liste.length);
    bar.innerHTML = liste.length ? `
      <div class="sepet-ust">
        <button type="button" class="sepet-ac" id="sepetAcBtn" aria-expanded="${sepetAcik}">🧺 Sepet: <b>${oz.vaka} vaka · ${oz.test} test</b> <span aria-hidden="true">${sepetAcik ? "▴" : "▾"}</span></button>
        <button type="button" class="btn-primary btn-sm" id="topluGonderBtn">Toplu gönder</button>
      </div>
      ${sepetAcik ? `<ol class="sepet-liste">${liste.map((v) => `
        <li class="sepet-vaka${v.id === sepetDuzenlenen ? " duzenleniyor" : ""}" data-sv="${esc(v.id)}">
          <div class="sv-ust"><b class="sv-pat"${patParcala(v.patoloji_no)[1] ? ` title="${esc(v.patoloji_no)}"` : ""}>${esc(patParcala(v.patoloji_no)[0])}</b><span class="sv-blok">Blok: ${esc(sepetBlokTxt(v))}</span>${v.oncelik !== "rutin" ? `<span class="prio ${PRIO[v.oncelik][0]}">${PRIO[v.oncelik][1]}</span>` : ""}
            <span class="sv-aks"><button type="button" class="linkbtn" data-sv-duz="${esc(v.id)}">Düzenle</button><button type="button" class="linkbtn sv-sil" data-sv-sil="${esc(v.id)}">Sil</button></span></div>
          ${patParcala(v.patoloji_no)[1] || v.kons_no ? `<div class="sv-pat-alt">${patAltHTML(v.patoloji_no, v.kons_no)}</div>` : ""}
          <div class="sv-test">${esc(sepetTestTxt(v))} <span class="sv-say">· ${sepetKalemSayisi(v)} test</span></div>
          <div class="sv-alt">Uzman: ${esc(v.uzman_adi || "—")}${v.not_metni ? ` · Not: ${esc(v.not_metni)}` : ""}</div>
        </li>`).join("")}</ol>
        <div class="sepet-alt"><button type="button" class="linkbtn" id="sepetBosaltBtn">Sepeti boşalt</button></div>` : ""}` : "";
  }
  const serit = $("#sepetDuzSerit");
  const duz = sepetDuzenlenen && liste.find((v) => v.id === sepetDuzenlenen);
  if (sepetDuzenlenen && !duz) sepetDuzenlenen = null;
  if (serit) {
    serit.classList.toggle("hidden", !duz);
    serit.innerHTML = duz ? `<span>Sepetteki <b>${esc(duz.patoloji_no)}</b> düzenleniyor</span><button type="button" class="linkbtn" id="sepetDuzVazgec">Düzenlemeden vazgeç</button>` : "";
  }
  const ekle = $("#sepeteEkleBtn");
  if (ekle) {
    ekle.textContent = duz ? "Sepette güncelle" : "Sepete ekle";
    ekle.classList.toggle("btn-primary", Boolean(duz));
    ekle.classList.toggle("btn-ghost", !duz);
  }
  const gonder = $("#submitForm");
  if (gonder) gonder.classList.toggle("hidden", Boolean(duz)); // düzenlerken tek gönderim yok
}
// Form içi sepet düğmeleri (tek dinleyici; form her açılışta yeniden kurulur).
function sepetFormunuBagla() {
  const body = $("#rail .rail-body"); if (!body) return;
  body.addEventListener("click", (e) => {
    if (e.target.closest("#sepetAcBtn")) { sepetAcik = !sepetAcik; renderSepet(); return; }
    if (e.target.closest("#topluGonderBtn")) { topluGonder(); return; }
    if (e.target.closest("#sepetBosaltBtn")) { sepetiBosalt(); return; }
    if (e.target.closest("#sepetDuzVazgec")) { sepetDuzenlemeBitir(); return; }
    if (e.target.closest("#oncekiBtn")) { oncekiTestleriSec(); return; }
    const d = e.target.closest("[data-sv-duz]"); if (d) { sepetDuzenle(d.dataset.svDuz); return; }
    const s = e.target.closest("[data-sv-sil]"); if (s) sepettenSil(s.dataset.svSil);
  });
}
// Sepette vaka varken sekme kapatılır / yenilenirse tarayıcı uyarır (tarayıcılar
// kendi standart metnini gösterir). Sepet yine de bu tarayıcıda saklı kalır.
// Aynı kullanıcının başka sekmesi sepeti değiştirdi: rozet / liste / yayın güncellenir.
window.addEventListener("storage", (e) => {
  if (!session || e.key !== sepetKey()) return;
  renderSepet();
  yaziyorYayinla(true);
});
window.addEventListener("beforeunload", (e) => {
  const n = session ? sepetOku().length : 0;
  if (!n) return;
  e.preventDefault();
  e.returnValue = `Sepette gönderilmemiş ${n} vaka var`;
  return e.returnValue;
});

function addBlockChip(v) {
  const c = document.createElement("span");
  c.className = "bchip";
  c.dataset.blok = v;
  c.innerHTML = `${esc(v)} <span class="x">×</span>`;
  c.querySelector(".x").onclick = () => c.remove();
  $("#blocks").insertBefore(c, $("#blockin"));
  return c;
}

// ---------------- Blok girişi: otomatik ayırma ----------------
// Boşluk, virgül, noktalı virgül ya da satır sonu ile ayrılmış değerler ayrı
// blok çiplerine bölünür ("Yp1 yp12, yp14" → 3 blok). Tire içerenler
// bölünmez: "1-10", "1-em1" (tire çevresindeki boşluk yok sayılır: "1 - 10").
function blokParcala(v) {
  return String(v == null ? "" : v).replace(/\s*-\s*/g, "-").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
}
const formBloklari = () => [...$$("#blocks .bchip")].map((c) => c.dataset.blok ?? c.textContent.replace("×", "").trim()).filter(Boolean);
// Yazılan değeri çiplere ekler. Aynı blok (büyük/küçük harf ve boşluk farkı
// yok sayılarak — "Yp1" = "yp1") bir kez eklenir, uyarı verilir. Birden fazla
// bloğa bölündüyse bant: "9 blok olarak ayrıldı" + "Geri al (tek blok bırak)".
// gonderim: İstek Ver / Sepete ekle anında bölündü — gönderim durur, bakıp
// tekrar basılır (geri alma gönderimden önce yapılabilsin).
// Dönen: birden fazla bloğa bölündü mü.
function bloklariEkle(ham, { gonderim = false } = {}) {
  const parcalar = blokParcala(ham);
  if (!parcalar.length) return false;
  const varolan = new Set(formBloklari().map(blokAnahtar));
  const eklenen = [], tekrar = [];
  parcalar.forEach((p) => {
    const k = blokAnahtar(p);
    if (varolan.has(k)) { if (!tekrar.includes(p)) tekrar.push(p); return; }
    varolan.add(k);
    eklenen.push(addBlockChip(p));
  });
  if (tekrar.length) toast(`${tekrar.join(", ")} iki kez girildi — bir kez eklendi (büyük/küçük harf farkı yok sayılır)`, true);
  const bolundu = parcalar.length > 1;
  if (bolundu && eklenen.length > 1) {
    const tek = String(ham).trim().replace(/\s+/g, " ");
    geriAlBandi(`${eklenen.length} blok olarak ayrıldı${gonderim ? " — kontrol edip tekrar gönderin" : ""}`, "Geri al (tek blok bırak)", () => {
      if (!$("#blocks")) return; // form kapandı
      eklenen.forEach((c) => c.remove());
      if (!formBloklari().map(blokAnahtar).includes(blokAnahtar(tek))) addBlockChip(tek);
      toast("Tek blok olarak bırakıldı");
    });
  }
  return bolundu && eklenen.length > 1;
}
// Enter'sız yazılıp gönderilen blok: çipe çevrilir; birden fazla bloğa
// bölündüyse gönderim durur (true döner).
function bekleyenBlokGonderimdeDur() {
  const bi = $("#blockin");
  const bekleyen = bi ? bi.value.trim() : "";
  if (!bekleyen) return false;
  bi.value = "";
  const dur = bloklariEkle(bekleyen, { gonderim: true });
  if (dur) bi.focus();
  return dur;
}

async function submitForm() {
  const patNo = $("#mPat").value.trim();
  if (!patNo) { toast("Patoloji no gerekli", true); return; }

  // Enter'a basılmadan input'ta kalan yazı da otomatik chip'e dönüşsün —
  // blok girişi opsiyonel, Enter'a basmak artık zorunlu değil.
  if (bekleyenBlokGonderimdeDur()) return;

  let bloklar = formBloklari();
  if (!bloklar.length) bloklar = [""]; // blok girilmemişse tek, boş bloklu kalemler oluşur

  const testler = collectPickedTestler();
  if (!testler.length) { toast("En az bir test seçin", true); return; }

  const uzmanEl = $("#mUzman");
  const uzman_id = uzmanEl && uzmanEl.value ? uzmanEl.value : null;
  if (!uzman_id && uzmanSecenekleri().length) { toast("Uzman adına seçin", true); uzmanEl?.focus(); return; }
  const not_metni = $("#mNot").value.trim() || null;
  const kons_no = formKonsNo();
  if (kons_no === undefined) return;
  const secilenler = secilenTestler();
  // Seçili testte aktif kritik duyuru: "CD3 için kritik duyuru var: … Yine de istensin mi?"
  const kritik = kritikDuyurular(testler.map((t) => t.test_id).filter(Boolean));
  if (kritik.length && !(await kritikOnayi(kritik, "Yine de iste"))) return;

  $("#submitForm").disabled = true;
  try {
    await Api.createIstem({ patoloji_no: patNo, kons_no, istem_yapan_id: session.id, uzman_id, oncelik: prio, not_metni, bloklar, testler });
    sonUzmanKaydet(uzman_id);
    oncekiTestleriKaydet(secilenler);
    yaziyorSonEtkilesim = 0; // gönderilen vaka yayından düşer; sepet doluysa yayın sürer
    yaziyorYayinla(true);
    setDurumTab("all");
    $$("#tabs button").forEach((x) => x.classList.toggle("on", isTabActive(x.dataset.f)));
    toast("İstek oluşturuldu");
    showEmpty();
    await loadQueue();
    if (currentPage === "kuyruk") renderTable();
    // Az önce kullanılan testler bu oturumda hemen "son kullanılanlar"a
    // yansısın diye — best-effort, başarısız olursa sessizce geç.
    Api.getSonKullanilanTestler(session.id).then((rows) => { RECENT_TESTS = buildRecentTests(rows); }).catch(() => {});
  } catch (e) {
    toast("İstek oluşturulamadı", true);
  } finally {
    const btn = $("#submitForm"); if (btn) btn.disabled = false;
  }
}

// ================================================================
// İSTEK SETLERİ (kurumsal, ortak)
// ================================================================
function renderSetlerPage() {
  const uzmanlikList = Array.from(new Set(ISTEK_SETLERI.map((s) => s.uzmanlik).filter(Boolean))).sort();
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>İstek Setleri</h1>
      <div class="sub">Kurumsal hazır setler — bir karta dokunup doğrudan istek ver.</div>
      <div class="spacer"></div>
      ${canManageSets() ? `<button class="btn-primary btn-sm" id="newSetBtn">+ Yeni Set</button>` : ""}
    </div>
    <div class="setpage">
      <div class="setfilter" id="setFilter">
        <p class="flabel">Uzmanlık Alanı</p>
        <button class="fchip ${setFilterUzmanlik === "all" ? "on" : ""}" data-uz="all">Tümü</button>
        ${uzmanlikList.map((u) => `<button class="fchip ${setFilterUzmanlik === u ? "on" : ""}" data-uz="${esc(u)}">${esc(u)}</button>`).join("")}
        <p class="flabel">Tip</p>
        <button class="fchip ${setFilterGrup === "all" ? "on" : ""}" data-gr="all">Tümü</button>
        ${GROUPS.map(([k, l]) => `<button class="fchip ${setFilterGrup === k ? "on" : ""}" data-gr="${k}">${l}</button>`).join("")}
      </div>
      <div class="tilegrid" id="setGrid"></div>
    </div>`;

  $("#setFilter").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.uz !== undefined) setFilterUzmanlik = b.dataset.uz;
    if (b.dataset.gr !== undefined) setFilterGrup = b.dataset.gr;
    renderSetlerPage();
  });
  if (canManageSets()) $("#newSetBtn").onclick = () => showSetForm(null);

  renderSetGrid();
}

// Setleri teknisyen dışında herkes ekler/düzenler/siler (RLS de öyle).
// Teknisyen sadece görür — pasif setler (yalnızca düzenleyende anlamlı)
// ona gösterilmez; sıfırdan istem giremediği için "İstek Ver" de
// gösterilmez (bkz. canCreateIstem).
function renderSetGrid() {
  const grid = $("#setGrid"); if (!grid) return;
  const manage = canManageSets();
  const list = ISTEK_SETLERI.filter((s) =>
    (manage || s.aktif) &&
    (setFilterGrup === "all" || s.grup === setFilterGrup) &&
    (setFilterUzmanlik === "all" || s.uzmanlik === setFilterUzmanlik)
  );
  if (!list.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="t">Set bulunamadı</div><div class="d">Filtreyi değiştirin.</div></div>`;
    return;
  }
  grid.innerHTML = list.map((s) => `
    <div class="tile" data-id="${s.id}">
      <div class="nm">${esc(s.ad)} ${!s.aktif ? '<span class="status pasif" style="margin-left:6px">Pasif</span>' : ""}</div>
      <div class="meta">${TIP[s.grup] || "Diğer"}${s.uzmanlik ? " · " + esc(s.uzmanlik) : ""}</div>
      <div class="chips">${s.testler.length ? s.testler.map((t) => `<span class="chip">${esc(t.ad)}</span>`).join("") : '<span class="chip">—</span>'}</div>
      <div class="btnrow">${s.aktif && canCreateIstem() ? `<button class="btn-primary" data-act="ver">İstek Ver</button>` : ""}${manage ? `<button class="btn-ghost" data-act="duzenle">Düzenle</button>` : ""}</div>
    </div>`).join("");
  grid.querySelectorAll(".tile").forEach((tile) => {
    const find = () => list.find((s) => s.id === tile.dataset.id);
    const verBtn = tile.querySelector('[data-act="ver"]');
    if (verBtn) verBtn.onclick = (e) => { e.stopPropagation(); showForm(find()); };
    const duzBtn = tile.querySelector('[data-act="duzenle"]');
    if (duzBtn) duzBtn.onclick = (e) => { e.stopPropagation(); showSetForm(find()); };
  });
}

async function refreshIstekSetleri() {
  ISTEK_SETLERI = await Api.getIstekSetleri();
  SETS_INST = activeSetsInst(ISTEK_SETLERI);
}

function showSetForm(existing) {
  if (!canManageSets()) return;
  grp = existing ? existing.grup : "ihc";
  selectedTests = new Map(); customItems = [];
  if (existing) existing.testler.forEach((t) => {
    if (t.custom) customItems.push({ ad: t.ad, sel: true, grup: t.grup });
    else selectedTests.set(t.id, { ad: t.ad, klon: t.klon, grup: t.grup });
  });

  const rail = $("#rail");
  rail.innerHTML = `
    <div class="rail-head"><h2>${existing ? "Seti Düzenle" : "Yeni Set"}</h2><button class="rx" id="closeSet">×</button></div>
    <div class="rail-body">
      <div class="m-sec"><p class="m-label">Ad</p><input class="finput" id="setAd" value="${existing ? esc(existing.ad) : ""}" placeholder="ör. Meme IHC Temel"></div>
      <div class="m-sec"><p class="m-label">Uzmanlık Alanı <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— opsiyonel, filtrede kullanılır</span></p><input class="finput" id="setUzmanlik" value="${existing && existing.uzmanlik ? esc(existing.uzmanlik) : ""}" placeholder="ör. Meme"></div>
      ${pickerSectionsHTML({ withQuickFill: false })}
    </div>
    <div class="rail-foot">
      ${existing ? `<button class="btn-ghost" id="delSet">Sil</button><button class="btn-danger" id="toggleSetAktif">${existing.aktif ? "Pasifleştir" : "Aktifleştir"}</button>` : `<button class="btn-ghost" id="cancelSet">İptal</button>`}
      <button class="btn-primary" id="saveSet">${existing ? "Kaydet" : "Oluştur"}</button>
    </div>`;

  $("#closeSet").onclick = showEmpty;
  if (existing) {
    $("#toggleSetAktif").onclick = async () => {
      try {
        await Api.setIstekSetiAktif(existing.id, !existing.aktif);
        toast(existing.aktif ? "Set pasifleştirildi" : "Set aktifleştirildi");
        await refreshIstekSetleri();
        showEmpty();
        if (currentPage === "setler") renderSetlerPage();
      } catch (e) { toast("Güncellenemedi", true); }
    };
    $("#delSet").onclick = () => confirmAndDelete(existing.ad, () => Api.deleteIstekSeti(existing.id), async () => {
      toast("Set silindi");
      await refreshIstekSetleri();
      showEmpty();
      if (currentPage === "setler") renderSetlerPage();
    });
  } else {
    $("#cancelSet").onclick = showEmpty;
  }

  $$("#groups button").forEach((b) => b.classList.toggle("on", b.dataset.g === grp));
  bindPicker(false);

  $("#saveSet").onclick = async () => {
    const ad = $("#setAd").value.trim();
    if (!ad) { toast("Ad girin", true); return; }
    const uzmanlik = $("#setUzmanlik").value.trim();
    if (!(await serbestKayitOnayi())) return;
    const testler = collectPickedTestler();
    if (!testler.length) { toast("En az bir test seçin", true); return; }
    $("#saveSet").disabled = true;
    try {
      if (existing) await Api.updateIstekSeti(existing.id, { ad, grup: grp, uzmanlik, testler });
      else await Api.createIstekSeti({ grup: grp, ad, uzmanlik, testler });
      toast(existing ? "Set güncellendi" : "Set oluşturuldu");
      await refreshIstekSetleri();
      showEmpty();
      if (currentPage === "setler") renderSetlerPage();
    } catch (e) {
      toast("Kaydedilemedi", true);
    } finally {
      const btn = $("#saveSet"); if (btn) btn.disabled = false;
    }
  };
}

// ================================================================
// ŞABLONLAR (kişisel / herkese açık — teknisyen erişemez)
// ================================================================
function renderSablonlarPage() {
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Şablonlar</h1>
      <div class="sub">Kendi test kombinasyonların ve başkalarının herkese açık paylaştıkları — Yeni İstek formunda hızlıca kullanılır.</div>
      <div class="spacer"></div>
      <button class="btn-primary btn-sm" id="newSablonBtn">+ Yeni Şablon</button>
    </div>
    <div class="sablonpage" id="sablonPage"></div>`;
  $("#newSablonBtn").onclick = () => showSablonForm(null);
  renderSablonGrid();
}

function sablonTileHTML(s) {
  const mine = s.sahip_id === session.id;
  const vis = s.herkese_acik
    ? `<span class="vis-badge acik">Herkese açık</span>`
    : `<span class="vis-badge ozel">Sadece bana özel</span>`;
  const btns = [
    canCreateIstem() ? `<button class="btn-primary" data-act="ver">İstek Ver</button>` : "",
    canEditSablon(s) ? `<button class="btn-ghost" data-act="duzenle">Düzenle</button>` : "",
  ].join("");
  return `
    <div class="tile${canEditSablon(s) ? "" : " tile-ro"}" data-id="${s.id}">
      <div class="nm">${esc(s.ad)}</div>
      <div class="meta">${TIP[s.grup] || "Diğer"}${mine ? "" : ` · ${esc(s.sahip_adi)}`} ${vis}</div>
      <div class="chips">${s.testler.length ? s.testler.map((t) => `<span class="chip">${esc(t.ad)}</span>`).join("") : '<span class="chip">—</span>'}</div>
      <div class="btnrow">${btns}</div>
    </div>`;
}

function renderSablonGrid() {
  const page = $("#sablonPage"); if (!page) return;
  const mine = SABLONLAR.filter((s) => s.sahip_id === session.id);
  const shared = SABLONLAR.filter((s) => s.sahip_id !== session.id);
  page.innerHTML = `
    <p class="gridlabel">Şablonlarım</p>
    <div class="tilegrid">${mine.length
      ? mine.map(sablonTileHTML).join("")
      : `<div class="empty" style="grid-column:1/-1"><div class="t">Henüz şablonun yok</div><div class="d">"+ Yeni Şablon" ile ilk kombinasyonunu oluştur.</div></div>`}</div>
    ${shared.length ? `<p class="gridlabel">Herkese açık (diğer kullanıcılar)</p><div class="tilegrid">${shared.map(sablonTileHTML).join("")}</div>` : ""}`;
  page.querySelectorAll(".tile").forEach((tile) => {
    const find = () => SABLONLAR.find((s) => s.id === tile.dataset.id);
    const verBtn = tile.querySelector('[data-act="ver"]');
    if (verBtn) verBtn.onclick = (e) => { e.stopPropagation(); showForm(find()); };
    const duzBtn = tile.querySelector('[data-act="duzenle"]');
    if (duzBtn) {
      duzBtn.onclick = (e) => { e.stopPropagation(); showSablonForm(find()); };
      tile.onclick = () => showSablonForm(find());
    }
  });
}

function showSablonForm(existing) {
  if (isTeknisyen() || (existing && !canEditSablon(existing))) return;
  grp = existing ? existing.grup : "ihc";
  let herkeseAcik = existing ? existing.herkese_acik : false;
  selectedTests = new Map(); customItems = [];
  if (existing) existing.testler.forEach((t) => {
    if (t.custom) customItems.push({ ad: t.ad, sel: true, grup: t.grup });
    else selectedTests.set(t.id, { ad: t.ad, klon: t.klon, grup: t.grup });
  });

  const rail = $("#rail");
  rail.innerHTML = `
    <div class="rail-head"><h2>${existing ? "Şablonu Düzenle" : "Yeni Şablon"}</h2><button class="rx" id="closeSablon">×</button></div>
    <div class="rail-body">
      ${existing && existing.sahip_id !== session.id ? `<div class="m-sec"><p class="m-label">Sahibi</p><div class="v" style="font-size:13px">${esc(existing.sahip_adi)} <span style="color:var(--ink-3)">— yönetici olarak düzenliyorsun</span></div></div>` : ""}
      <div class="m-sec"><p class="m-label">Ad</p><input class="finput" id="sablonAd" value="${existing ? esc(existing.ad) : ""}" placeholder="ör. fd meme 1"></div>
      <div class="m-sec"><p class="m-label">Görünürlük</p>
        <div class="segs" id="sablonVis">
          <button type="button" data-vis="ozel" class="${herkeseAcik ? "" : "on"}">Sadece bana özel</button>
          <button type="button" data-vis="acik" class="${herkeseAcik ? "on" : ""}">Herkese açık</button>
        </div></div>
      ${pickerSectionsHTML({ withQuickFill: false })}
    </div>
    <div class="rail-foot">
      ${existing ? `<button class="btn-danger" id="delSablon">Sil</button>` : `<button class="btn-ghost" id="cancelSablon">İptal</button>`}
      <button class="btn-primary" id="saveSablon">${existing ? "Kaydet" : "Oluştur"}</button>
    </div>`;

  $("#closeSablon").onclick = showEmpty;
  if (existing) $("#delSablon").onclick = () => confirmAndDelete(existing.ad, () => Api.deleteSablon(existing.id), afterSablonChange("Şablon silindi"));
  else $("#cancelSablon").onclick = showEmpty;
  $("#sablonVis").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-vis]"); if (!b) return;
    herkeseAcik = b.dataset.vis === "acik";
    $$("#sablonVis button").forEach((x) => x.classList.toggle("on", x === b));
  });

  $$("#groups button").forEach((b) => b.classList.toggle("on", b.dataset.g === grp));
  bindPicker(false);

  $("#saveSablon").onclick = async () => {
    const ad = $("#sablonAd").value.trim();
    if (!ad) { toast("Ad girin", true); return; }
    if (!(await serbestKayitOnayi())) return;
    const testler = collectPickedTestler();
    if (!testler.length) { toast("En az bir test seçin", true); return; }
    $("#saveSablon").disabled = true;
    try {
      if (existing) await Api.updateSablon(existing.id, { ad, grup: grp, herkese_acik: herkeseAcik, testler });
      else await Api.createSablon({ sahip_id: session.id, grup: grp, ad, herkese_acik: herkeseAcik, testler });
      await afterSablonChange(existing ? "Şablon güncellendi" : "Şablon oluşturuldu")();
    } catch (e) {
      toast(e && e.isForbidden ? e.message : "Kaydedilemedi", true);
    } finally {
      const btn = $("#saveSablon"); if (btn) btn.disabled = false;
    }
  };
}

function afterSablonChange(msg) {
  return async () => {
    toast(msg);
    await refreshSablonlar();
    showEmpty();
    if (currentPage === "sablonlar") renderSablonlarPage();
  };
}

// ================================================================
// CİHAZLAR
// ================================================================
function renderCihazlarPage() {
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Cihazlar</h1>
      <div class="sub">İstek kalemlerine atanabilecek cihazlar.</div>
      <div class="spacer"></div>
      <button class="btn-primary btn-sm" id="newCihazBtn">+ Yeni Cihaz</button>
    </div>
    <div class="devlist" id="devList"></div>`;
  $("#newCihazBtn").onclick = () => showCihazForm(null);
  renderDevList();
}

function renderDevList() {
  const wrap = $("#devList"); if (!wrap) return;
  if (!CIHAZLAR.length) {
    wrap.innerHTML = `<div class="empty"><div class="t">Henüz cihaz yok</div><div class="d">"+ Yeni Cihaz" ile ekleyin.</div></div>`;
    return;
  }
  wrap.innerHTML = CIHAZLAR.map((c) => `
    <div class="devrow" data-id="${c.id}">
      <div><div class="nm">${esc(c.ad)}</div>${c.tip ? `<div class="tip">${esc(c.tip)}</div>` : ""}</div>
      <div class="grow"></div>
      <span class="status ${c.aktif ? "aktif" : "pasif"}">${c.aktif ? "Aktif" : "Pasif"}</span>
    </div>`).join("");
  wrap.querySelectorAll(".devrow").forEach((row) => {
    row.onclick = () => showCihazForm(CIHAZLAR.find((c) => c.id === row.dataset.id));
  });
}

function showCihazForm(existing) {
  const rail = $("#rail");
  rail.innerHTML = `
    <div class="rail-head"><h2>${existing ? "Cihazı Düzenle" : "Yeni Cihaz"}</h2><button class="rx" id="closeCihaz">×</button></div>
    <div class="rail-body">
      <div class="m-sec"><p class="m-label">Ad</p><input class="finput" id="cihazAd" value="${existing ? esc(existing.ad) : ""}" placeholder="ör. Ventana BenchMark ULTRA"></div>
      <div class="m-sec"><p class="m-label">Tip</p><input class="finput" id="cihazTip" value="${existing && existing.tip ? esc(existing.tip) : ""}" placeholder="ör. IHC boyayıcı"></div>
    </div>
    <div class="rail-foot">
      ${existing ? `<button class="btn-ghost" id="delCihaz">Sil</button><button class="btn-danger" id="toggleAktif">${existing.aktif ? "Pasifleştir" : "Aktifleştir"}</button>` : `<button class="btn-ghost" id="cancelCihaz">İptal</button>`}
      <button class="btn-primary" id="saveCihaz">${existing ? "Kaydet" : "Ekle"}</button>
    </div>`;

  $("#closeCihaz").onclick = showEmpty;
  if (existing) {
    $("#toggleAktif").onclick = async () => {
      try {
        await Api.setCihazAktif(existing.id, !existing.aktif);
        toast(existing.aktif ? "Cihaz pasifleştirildi" : "Cihaz aktifleştirildi");
        CIHAZLAR = await Api.getCihazlar();
        showEmpty();
        if (currentPage === "cihazlar") renderCihazlarPage();
      } catch (e) { toast("Güncellenemedi", true); }
    };
    $("#delCihaz").onclick = () => confirmAndDelete(existing.ad, () => Api.deleteCihaz(existing.id), async () => {
      toast("Cihaz silindi");
      CIHAZLAR = await Api.getCihazlar();
      showEmpty();
      if (currentPage === "cihazlar") renderCihazlarPage();
    });
  } else {
    $("#cancelCihaz").onclick = showEmpty;
  }

  $("#saveCihaz").onclick = async () => {
    const ad = $("#cihazAd").value.trim();
    if (!ad) { toast("Ad girin", true); return; }
    const tip = $("#cihazTip").value.trim();
    $("#saveCihaz").disabled = true;
    try {
      if (existing) await Api.updateCihaz(existing.id, { ad, tip });
      else await Api.createCihaz({ ad, tip });
      toast(existing ? "Cihaz güncellendi" : "Cihaz eklendi");
      CIHAZLAR = await Api.getCihazlar();
      showEmpty();
      if (currentPage === "cihazlar") renderCihazlarPage();
    } catch (e) {
      toast("Kaydedilemedi", true);
    } finally {
      const btn = $("#saveCihaz"); if (btn) btn.disabled = false;
    }
  };
}

// ================================================================
// HİZMETLER (faturalama — laboratuvar iş akışından bağımsız)
// ================================================================
let hizmetlerList = [];
let hizColFilters = { pat: "", isteyen: "", uzman: "", ozet: "" };
let hizArama = "", hizAramaTam = false; // üstteki patoloji no araması; barkoddan geldiyse TAM eşleşme
let hizSortCol = null, hizSortDir = "asc";
const HIZ_SORT_FIELD = { pat: "patoloji_no", isteyen: "isteyen_adi", uzman: "uzman_adi", tarih: "created_at" };
// Yazdırma akışına göre üç sekme (istem bazında, sırayla):
//  Girilmiş      = fatura_girildi
//  Yazdırılmamış = girilmemiş VE (bir kalemi "hizmetler" bağlamında hiç
//                  yazdırılmamış YA DA son baskıdan sonra düzeltilmiş YA DA
//                  kalemi yok) — Api.getHizmetler → yazdirilmamis
//  Yazdırılmış   = girilmemiş ve yukarıdakilerin hiçbiri değil
// Tekrar istemleri ayrı sekme değil: rozetle + üstteki tekrar seçimiyle.
const HIZ_SEKMELER = [["yazdirilmamis", "Yazdırılmamış"], ["yazdirilmis", "Yazdırılmış"], ["girilmis", "Girilmiş"], ["girilemedi", "Girilemedi"]];
// Sunucu özeti (performans2_sema.sql → hizmetler_getir): sayılar, daha eski var mı,
// sayfalama sınırı; "Daha eskileri yükle" ile gelenler yenilemede korunur.
let hizSunucu = null;           // { sayilar, daha, sinir } | null (eski yol)
let hizEskiler = [];            // "Daha eskileri yükle" ile gelenler
let hizEskiSinir = null;        // bir sonraki sayfanın üst sınırı
const HIZ_PENCERE_GUN = 7;
let hizSekme = "yazdirilmamis";
const HIZ_TEKRAR = [["hepsi", "Tümü"], ["sadece", "Sadece tekrarlar"], ["haric", "Tekrarlar hariç"]];
let hizTekrar = "hepsi";
// Kullanıcının son Hizmetler yazdırması (sunucu saati, ISO) — "Yeni" etiketi
// bundan SONRA oluşturulan istemlere; hiç yazdırması yoksa (null) son 24 saat.
let hizSonYazdirma = null;
const HIZ_YENI_YEDEK_SAAT = 24;
let hizSecili = new Set(); // seçili istem_id'ler (sekme değişince temizlenir)
const HIZ_GRUPLA_KEY = "istem_hiz_grupla";
const hizKapali = new Set(); // kapatılmış uzman grupları (oturum boyunca)
function hizGrupla() {
  try { return localStorage.getItem(HIZ_GRUPLA_KEY) !== "0"; } catch (e) { return true; }
}
function hizSekmesi(h) {
  if (h.fatura_durumu === "girilemedi") return "girilemedi";
  return h.fatura_girildi ? "girilmis" : h.yazdirilmamis ? "yazdirilmamis" : "yazdirilmis";
}
const hizGirilemediDestek = () => hizmetlerList.some((h) => h.fatura_durumu !== undefined);
const canGirilemediGeriAl = (h) => isAdmin() || Boolean(session && h.girilemedi && h.girilemedi.kim_id === session.id);
const hizTekrarUyar = (h) => (hizTekrar === "sadece" ? h.tekrar : hizTekrar === "haric" ? !h.tekrar : true);
const hizYeniEsik = () => hizSonYazdirma || new Date(Date.now() - HIZ_YENI_YEDEK_SAAT * 3600000).toISOString();
const hizYeniMi = (h) => hizSekmesi(h) === "yazdirilmamis" && new Date(h.created_at) > new Date(hizYeniEsik());

function hizOzetSayilar(h) {
  return h.ozet.length ? h.ozet.map((o) => `${o.count} ${TIP[o.grup] || "Diğer"}`).join(", ") : "—";
}
// Özet sütunu filtresi "tekrar" yazarak tekrar istemlerini de bulabilsin.
function hizOzetTxt(h) {
  return h.tekrar ? `${hizOzetSayilar(h)} (tekrar)` : hizOzetSayilar(h);
}
function hizHasActiveFilters() {
  return Boolean(hizArama || hizColFilters.pat || hizColFilters.isteyen || hizColFilters.uzman || hizColFilters.ozet);
}
function hizClearFilters() {
  hizColFilters = { pat: "", isteyen: "", uzman: "", ozet: "" };
  hizArama = ""; hizAramaTam = false;
  const a = $("#hizAra"); if (a) a.value = "";
  renderHizTable();
}
// Üstteki arama: güncel ya da düzeltilmeden önceki patoloji no'lar.
function hizAramayaUyar(h) {
  const nolar = [h.patoloji_no, ...(h.eski_patoloji_nolar || []), ...(h.kons_no ? [h.kons_no] : [])];
  if (hizAramaTam) return nolar.some((x) => patNorm(x) === patNorm(hizArama));
  const q = hizArama.trim().toLowerCase();
  return nolar.some((x) => String(x).toLowerCase().includes(q));
}
// Barkodla aranan vaka bu sekmede yoksa, bulunduğu sekmeye geçilir.
function hizSekmeyeGec() {
  const uyan = hizmetlerList.filter((h) => hizTekrarUyar(h) && hizPassesFilter(h));
  if (!uyan.length || uyan.some((h) => hizSekmesi(h) === hizSekme)) return;
  const hedef = HIZ_SEKMELER.find(([k]) => uyan.some((h) => hizSekmesi(h) === k));
  if (hedef) hizSekmeSec(hedef[0]);
}
function hizSekmeSec(k) {
  hizSekme = k;
  hizSecili = new Set();
  $$("#hizTabs button").forEach((x) => x.classList.toggle("on", x.dataset.hs === hizSekme));
}
function hizPassesFilter(h) {
  if (hizArama && !hizAramayaUyar(h)) return false;
  if (hizColFilters.pat && ![h.patoloji_no, ...(h.eski_patoloji_nolar || [])].some((x) => String(x).toLowerCase().includes(hizColFilters.pat))) return false;
  if (hizColFilters.isteyen && !`${h.isteyen_adi || ""} ${h.isteyen_kisaltma || ""}`.toLowerCase().includes(hizColFilters.isteyen)) return false;
  if (hizColFilters.uzman && !`${h.uzman_adi || ""} ${h.uzman_kisaltma || ""}`.toLowerCase().includes(hizColFilters.uzman)) return false;
  if (hizColFilters.ozet && !hizOzetTxt(h).toLowerCase().includes(hizColFilters.ozet)) return false;
  return true;
}
function hizCompareForSort(a, b, col) {
  const field = HIZ_SORT_FIELD[col];
  return String(a[field] ?? "").localeCompare(String(b[field] ?? ""), "tr", { numeric: true });
}
// Bu sekmede tekrar seçimi + filtre/arama uygulanmış istemler (kapalı uzman
// grupları dahil). Excel'in "Görünenler"i, yazdırma ve renderHizTable kullanır.
function getVisibleHizmetler() {
  let list = hizmetlerList.filter((h) => hizSekmesi(h) === hizSekme && hizTekrarUyar(h) && hizPassesFilter(h));
  if (hizSortCol) {
    const dir = hizSortDir === "asc" ? 1 : -1;
    list = [...list].sort((a, b) => hizCompareForSort(a, b, hizSortCol) * dir);
  }
  return list;
}
// Ekranda gerçekten görünen satırlar (kapalı uzman gruplarınınkiler hariç) —
// başlıktaki "tümünü seç" bunları seçer.
function hizEkrandakiler() {
  const list = getVisibleHizmetler();
  return hizGrupla() ? list.filter((h) => !hizKapali.has(hizUzmanAdi(h))) : list;
}
// İşlemlere giren seçim: seçili VE bu sekmede filtreye uyan.
const hizSeciliGorunen = () => getVisibleHizmetler().filter((h) => hizSecili.has(h.istem_id));

const hizYazdirmaTxt = (h) => (h.yazdirma ? `Yazdırıldı · ${h.yazdirma.kim || "—"} · ${formatDT(h.yazdirma.zaman)}`
  : h.duzeltme_sonrasi ? "Yazdırıldıktan sonra düzeltildi" : "Yazdırılmadı");
const HIZMETLER_EXPORT_COLS = [
  { label: "Patoloji No", value: (h) => h.patoloji_no },
  { label: "Kons. No", value: (h) => h.kons_no || "" },
  { label: "İsteyen", value: (h) => h.isteyen_adi || "" },
  { label: "Uzman Adına", value: (h) => h.uzman_adi || "" },
  { label: "Özet", value: (h) => h.ozet.map((o) => `${o.count} ${TIP[o.grup] || "Diğer"}`).join(", ") },
  { label: "Tekrar", value: (h) => (h.tekrar ? "Evet" : "") },
  { label: "Düzeltildi", value: (h) => (h.pat_duzeltme ? `Patoloji no: ${h.pat_duzeltme.eski} → ${h.patoloji_no}` : "") },
  { label: "Tarih", value: (h) => formatDT(h.created_at) },
  { label: "Yazdırma", value: hizYazdirmaTxt },
  { label: "Fatura Durumu", value: (h) => (h.fatura_durumu === "girilemedi" ? "Girilemedi" : h.fatura_girildi ? "Girildi" : "Bekliyor") },
  { label: "Girilemedi Sebebi", value: (h) => (h.fatura_durumu === "girilemedi" && h.girilemedi ? h.girilemedi.sebep || "" : "") },
  { label: "Girilemedi İşaretleyen", value: (h) => (h.fatura_durumu === "girilemedi" && h.girilemedi ? `${h.girilemedi.kim || ""} · ${formatDT(h.girilemedi.zaman)}` : "") },
  { label: "Fatura Giren", value: (h) => h.fatura_giren_adi || "" },
  { label: "Fatura Zamanı", value: (h) => (h.fatura_zamani ? formatDT(h.fatura_zamani) : "") },
];

function renderHizmetlerPage() {
  hizSekme = "yazdirilmamis"; // her açılışta ilk sekme
  hizSecili = new Set();
  $("#mainView").innerHTML = `
    <div class="page-head hiz-head">
      <h1>Hizmetler</h1>
      <div class="sub">Faturalama özeti — her satır bir "İstek Ver" işlemini (istemler kaydını) temsil eder.</div>
      <div class="spacer"></div>
      <button class="btn-ghost btn-sm hidden" id="hizClearFiltersBtn">Filtreleri Temizle</button>
      <label class="ilsk-anahtar" title="Her uzmanın istemleri kendi başlığı altında; başlığa tıklayınca kapanır/açılır"><input type="checkbox" id="hizGruplaTgl" ${hizGrupla() ? "checked" : ""}> Uzmana göre grupla</label>
      <div class="hiz-yz">
        <button class="btn-ghost btn-sm" type="button" id="hizYazdirBtn">${YAZDIR_IKON} Yazdır</button>
        <div class="exportbox yzbox" id="hizSiraMenu">
          <button class="btn-ghost btn-sm yzbtn" type="button" title="Çıktı sıralaması" aria-label="Çıktı sıralaması">▾</button>
          <div class="thfilter" style="right:0;left:auto">
            <div class="yz-baslik">Sıralama</div>
            ${YZ_SIRALAR.map(([k, l]) => `<button class="thopt yz-sira" type="button" data-yz-sira="${k}" aria-pressed="false"><span class="yz-nokta" aria-hidden="true"></span>${l}</button>`).join("")}
          </div>
        </div>
      </div>
      <div id="hizExport">${EXPORT_MENU_HTML}</div>
    </div>
    <div class="barrow">
      <div class="tabs" id="hizTabs">
        ${HIZ_SEKMELER.map(([k, l]) => `<button class="${hizSekme === k ? "on" : ""}" data-hs="${k}">${l} <span class="count" data-hc="${k}">0</span><span class="hiz-yeni-say" data-hy="${k}"></span></button>`).join("")}
      </div>
      <div class="tabs hiz-tekrar" id="hizTekrar" role="group" aria-label="Tekrar istemleri">
        ${HIZ_TEKRAR.map(([k, l]) => `<button class="${hizTekrar === k ? "on" : ""}" data-ht="${k}" aria-pressed="${hizTekrar === k}">${l}</button>`).join("")}
      </div>
      <div class="grow"></div>
      <div class="msearch tarali">
        ${SEARCH_ICON}
        <input id="hizAra" placeholder="Patoloji no…" value="${esc(hizArama)}" aria-label="Patoloji no ara">
        <button type="button" class="ara-tara" id="hizTara" title="Barkodu okut — o vakayı bul" aria-label="Barkodu okutarak ara">${TARA_IKON}</button>
      </div>
    </div>
    <div class="bulkbar hidden" id="hizBulkBar">
      <span id="hizBulkCount"></span>
      <div class="grow"></div>
      <button class="act act-tamamla hidden" id="hizBulkGirBtn">Seçilenleri Girildi işaretle</button>
      <button class="btn-ghost btn-sm" id="hizBulkYazdirBtn">${YAZDIR_IKON} Seçilenleri yazdır</button>
      <button class="btn-ghost btn-sm hidden" id="hizBulkGeriBtn">↺ Seçilenlerin girişini geri al</button>
      <button class="btn-ghost btn-sm hidden" id="hizBulkGirilemediBtn">✕ Girilemedi olarak işaretle</button>
      <button class="btn-ghost btn-sm hidden" id="hizBulkGlGeriBtn">↺ Seçilenleri geri al</button>
      <button class="ub-x" id="hizBulkClearBtn" title="Seçimi temizle">×</button>
    </div>
    <div class="tablewrap">
      <table>
        <thead id="hizhead"></thead>
        <tbody id="hizRows"></tbody>
      </table>
    </div>`;

  bindExportMenu("#hizExport", (which) => {
    const list = which === "tum" ? hizmetlerList : getVisibleHizmetler();
    exportToExcel(list, HIZMETLER_EXPORT_COLS, which === "tum" ? "istem_hizmetler" : `istem_hizmetler_${hizSekme}`);
  });
  bindYazdirMenu("#hizSiraMenu", () => {}); // yalnız Sıralama tercihi
  $("#hizYazdirBtn").addEventListener("click", () => hizmetlerYazdir());
  $("#hizBulkYazdirBtn").addEventListener("click", () => hizmetlerYazdir());
  $("#hizBulkGirBtn").addEventListener("click", hizTopluGir);
  $("#hizBulkGeriBtn").addEventListener("click", hizTopluGeriAl);
  $("#hizBulkGirilemediBtn").addEventListener("click", () => hizGirilemediIsaretle(hizSeciliGorunen().filter((h) => h.fatura_durumu === "bekliyor")));
  $("#hizBulkGlGeriBtn").addEventListener("click", () => hizGirilemediGeriAl(hizSeciliGorunen().filter((h) => h.fatura_durumu === "girilemedi")));
  $("#hizBulkClearBtn").addEventListener("click", () => { hizSecili = new Set(); hizSecimiYansit(); });
  $("#hizTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-hs]"); if (!b) return;
    hizSekmeSec(b.dataset.hs);
    renderHizTable();
  });
  $("#hizTekrar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ht]"); if (!b) return;
    hizTekrar = b.dataset.ht;
    $$("#hizTekrar button").forEach((x) => { x.classList.toggle("on", x.dataset.ht === hizTekrar); x.setAttribute("aria-pressed", String(x.dataset.ht === hizTekrar)); });
    renderHizTable();
  });
  $("#hizClearFiltersBtn").addEventListener("click", hizClearFilters);
  $("#hizAra").addEventListener("input", (e) => { hizArama = e.target.value; hizAramaTam = false; renderHizTable(); });
  $("#hizTara").addEventListener("click", () => barkodlaAra("#hizAra", (v) => {
    hizArama = v; hizAramaTam = true;
    hizSekmeyeGec();
    renderHizTable();
  }));
  $("#hizGruplaTgl").addEventListener("change", (e) => {
    try { localStorage.setItem(HIZ_GRUPLA_KEY, e.target.checked ? "1" : "0"); } catch (err) { /* hatırlanmaz */ }
    renderHizTable();
  });
  $("#hizRows").addEventListener("click", (e) => {
    // "Bu hocanın tümünü seç" — grubu açıp kapatmaz.
    const grupSec = e.target.closest("[data-hiz-grup-sec]");
    if (grupSec) {
      e.stopPropagation();
      const ad = grupSec.dataset.hizGrupSec;
      const idler = getVisibleHizmetler().filter((h) => hizUzmanAdi(h) === ad).map((h) => h.istem_id);
      const hepsi = idler.length > 0 && idler.every((id) => hizSecili.has(id));
      idler.forEach((id) => (hepsi ? hizSecili.delete(id) : hizSecili.add(id)));
      hizSecimiYansit();
      return;
    }
    const grup = e.target.closest("[data-hiz-grup]");
    if (grup) {
      const ad = grup.dataset.hizGrup;
      if (hizKapali.has(ad)) hizKapali.delete(ad); else hizKapali.add(ad);
      renderHizTable();
      return;
    }
    const sec = e.target.closest("[data-hiz-sec]");
    if (sec) {
      const id = sec.dataset.hizSec;
      if (hizSecili.has(id)) hizSecili.delete(id); else hizSecili.add(id);
      hizSecimiYansit();
      return;
    }
    const ipucu = e.target.closest("[data-ipucu]");
    if (ipucu) { toast(ipucu.title); return; }
    const geri = e.target.closest("[data-hiz-geri]");
    if (geri) { const h = hizmetlerList.find((x) => x.istem_id === geri.dataset.hizGeri); if (h) faturaGeriAl(h); return; }
    const gl = e.target.closest("[data-hiz-girilemedi]");
    if (gl) { const h = hizmetlerList.find((x) => x.istem_id === gl.dataset.hizGirilemedi); if (h) hizGirilemediIsaretle([h]); return; }
    const glGeri = e.target.closest("[data-hiz-gl-geri]");
    if (glGeri) { const h = hizmetlerList.find((x) => x.istem_id === glGeri.dataset.hizGlGeri); if (h) hizGirilemediGeriAl([h]); return; }
    const daha = e.target.closest("[data-hiz-daha]");
    if (daha) { hizDahaEskiYukle(daha); return; }
    // Metne tıklamak hiçbir şey yapmaz (sekreter seçip kopyalayabilsin);
    // kopyalama ve vakaya gitme ayrı küçük ikonlarla.
    const kopya = e.target.closest("[data-kopyala]");
    if (kopya) { panoyaKopyala(kopya.dataset.kopyala, "Kopyalandı"); return; }
    const git = e.target.closest("[data-git]");
    if (git) {
      navigate("kuyruk");
      openCaseView(git.dataset.git);
      return;
    }
    const btn = e.target.closest("[data-hiz]");
    if (btn) markFatura(btn.dataset.hiz);
  });
  $("#hizhead").addEventListener("change", (e) => {
    if (!e.target.closest("[data-hiz-hepsi]")) return;
    const idler = hizEkrandakiler().map((h) => h.istem_id);
    const hepsi = idler.length > 0 && idler.every((id) => hizSecili.has(id));
    idler.forEach((id) => (hepsi ? hizSecili.delete(id) : hizSecili.add(id)));
    hizSecimiYansit();
  });
  $("#hizhead").addEventListener("click", (e) => {
    const caret = e.target.closest("[data-thopen]");
    if (caret) {
      e.stopPropagation();
      const panel = $(`[data-thpanel="${caret.dataset.thopen}"]`);
      const isOpen = panel.classList.contains("open");
      $$(".thfilter.open").forEach((p) => p.classList.remove("open"));
      if (!isOpen) {
        panel.classList.add("open");
        panel.querySelector("[data-thsearch]")?.focus();
      }
      return;
    }
    const label = e.target.closest("[data-sortcol]");
    if (label) {
      const key = label.dataset.sortcol;
      if (hizSortCol === key) hizSortDir = hizSortDir === "asc" ? "desc" : "asc";
      else { hizSortCol = key; hizSortDir = "asc"; }
      renderHizTable();
    }
  });
  $("#hizhead").addEventListener("input", (e) => {
    const inp = e.target.closest("[data-thsearch]");
    if (!inp) return;
    hizColFilters[inp.dataset.thsearch] = inp.value.toLowerCase();
    renderHizTable();
  });

  loadHizmetler();
}

async function loadHizmetler() {
  let son = hizSonYazdirma;
  try {
    let liste;
    [liste, son] = await Promise.all([
      typeof Api.hizmetlerGetir === "function" ? Api.hizmetlerGetir({ gun: HIZ_PENCERE_GUN }) : null,
      Api.sonHizmetlerYazdirmam(session.id)]);
    if (liste) {
      hizSunucu = { sayilar: liste.sayilar, daha: liste.daha, sinir: liste.sinir };
      if (!hizEskiler.length) hizEskiSinir = liste.sinir;
      const var_ = new Set(liste.map((h) => h.istem_id));
      // Önceden yüklenmiş eskiler: hâlâ pencere dışındaysa listede kalır.
      hizmetlerList = liste.concat(hizEskiler.filter((h) => !var_.has(h.istem_id)));
    } else {
      hizSunucu = null;
      hizmetlerList = await Api.getHizmetler();
    }
  } catch (e) {
    toast("Hizmetler yüklenemedi — hizmetler_sema.sql çalıştırıldı mı?", true);
    hizmetlerList = [];
  }
  hizSonYazdirma = son;
  if (currentPage !== "hizmetler") return;
  renderHizTable();
}
// "Daha eskileri yükle" (Girilmiş / Girilemedi): işlem zamanı sınırdan eskiler, sayfa sayfa.
async function hizDahaEskiYukle(btn) {
  if (!hizSunucu || !hizEskiSinir) return;
  if (btn) btn.disabled = true;
  try {
    const l = await Api.hizmetlerGetir({ once: hizEskiSinir, limit: 300 });
    if (!l) return;
    const var_ = new Set(hizmetlerList.map((h) => h.istem_id));
    const yeni = l.filter((h) => !var_.has(h.istem_id));
    hizEskiler = hizEskiler.concat(yeni);
    hizmetlerList = hizmetlerList.concat(yeni);
    hizEskiSinir = l.sinir || hizEskiSinir;
    hizSunucu.dahaEski = l.daha;
    renderHizTable();
    toast(yeni.length ? `${yeni.length} eski istem yüklendi` : "Daha eski kayıt yok");
  } catch (e) {
    toast("Eski kayıtlar yüklenemedi", true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderHizHead() {
  const head = $("#hizhead");
  if (!head) return;

  // İş Kuyruğu'ndaki renderQHead ile aynı odak/panel koruma deseni — bkz.
  // oradaki yorum.
  const openKey = head.querySelector(".thfilter.open")?.dataset.thpanel;
  const active = document.activeElement;
  const focusKey = active?.matches("[data-thsearch]") ? active.dataset.thsearch : null;
  const selStart = focusKey ? active.selectionStart : null;
  const selEnd = focusKey ? active.selectionEnd : null;

  const sortOf = (key) => ({ active: hizSortCol === key, dir: hizSortDir });
  head.innerHTML = `<tr>
    <th class="bulkcell"><input type="checkbox" data-hiz-hepsi aria-label="Görünenlerin tümünü seç" title="Görünenlerin tümünü seç"></th>
    ${thTextFilter("pat", "Patoloji No", hizColFilters.pat, sortOf("pat"))}
    ${thTextFilter("isteyen", "İsteyen", hizColFilters.isteyen, sortOf("isteyen"))}
    ${thTextFilter("uzman", "Uzman Adına", hizColFilters.uzman, sortOf("uzman"))}
    ${thTextFilter("ozet", "Özet", hizColFilters.ozet, null)}
    ${thSortOnly("tarih", "Tarih", sortOf("tarih"))}
    <th>Aksiyon</th>
  </tr>`;

  if (openKey) head.querySelector(`[data-thpanel="${openKey}"]`)?.classList.add("open");
  if (focusKey) {
    const input = head.querySelector(`[data-thsearch="${focusKey}"]`);
    if (input) { input.focus(); input.setSelectionRange(selStart, selEnd); }
  }
}

const HIZ_SUTUN = 7;
function renderHizTable() {
  renderHizHead();
  const tb = $("#hizRows");
  if (!tb) return;
  tb.innerHTML = "";
  // Sayaçlar: sekmenin tamamı (tekrar seçimine göre; arama/sütun filtresine bakılmaz).
  const kapsam = hizmetlerList.filter(hizTekrarUyar);
  const sunucuSayi = (k) => {
    const sy = hizSunucu && hizSunucu.sayilar;
    if (!sy || (k !== "girilmis" && k !== "girilemedi")) return null;
    const n = Number(sy[k] || 0), t = Number(sy[k + "_tekrar"] || 0);
    return hizTekrar === "sadece" ? t : hizTekrar === "haric" ? n - t : n;
  };
  HIZ_SEKMELER.forEach(([k]) => {
    const el = document.querySelector(`[data-hc="${k}"]`);
    const btn = document.querySelector(`#hizTabs [data-hs="${k}"]`);
    if (btn) btn.classList.toggle("hidden", k === "girilemedi" && !hizGirilemediDestek());
    if (el) { const sv = sunucuSayi(k); el.textContent = sv != null ? sv : kapsam.filter((h) => hizSekmesi(h) === k).length; }
    const y = document.querySelector(`[data-hy="${k}"]`);
    if (y) {
      const n = k === "yazdirilmamis" ? kapsam.filter(hizYeniMi).length : 0;
      y.textContent = n ? `· ${n} yeni` : "";
      y.title = n ? `Son Hizmetler yazdırmanızdan sonra gelen${hizSonYazdirma ? ` (${formatDT(hizSonYazdirma)})` : ` — hiç yazdırmanız yok, son ${HIZ_YENI_YEDEK_SAAT} saat`}` : "";
    }
  });
  // Görünmez olan seçimler düşer (silinen, başka sekmeye geçen, filtre dışı).
  const list = getVisibleHizmetler();
  const gorunurIdler = new Set(list.map((h) => h.istem_id));
  hizSecili = new Set([...hizSecili].filter((id) => gorunurIdler.has(id)));
  if (!list.length) {
    tb.innerHTML = `<tr class="bos-satir"><td colspan="${HIZ_SUTUN}">${hizHasActiveFilters() || hizTekrar !== "hepsi" ? "Filtreye uyan kayıt yok." : "Bu sekmede kayıt yok."}</td></tr>`;
  }
  // Uzmana göre gruplama: başlık satırı (seçim kutusu + ad + sayaç), tıklayınca kapanır/açılır.
  const gruplu = hizGrupla();
  const gruplar = gruplu ? hizUzmanGruplari(list) : [[null, list]];
  gruplar.forEach(([uzman, liste]) => {
    if (gruplu) {
      const kapali = hizKapali.has(uzman);
      const bas = document.createElement("tr");
      bas.className = `hiz-grup${kapali ? " kapali" : ""}`;
      bas.dataset.hizGrup = uzman;
      bas.innerHTML = `<td class="bulkcell"><input type="checkbox" data-hiz-grup-sec="${esc(uzman)}" aria-label="${esc(uzman)}: tümünü seç" title="Bu hocanın tümünü seç"></td><td colspan="${HIZ_SUTUN - 1}"><span class="hg-ok" aria-hidden="true">${kapali ? "▸" : "▾"}</span>${esc(uzman)} <span class="count">${liste.length}</span></td>`;
      tb.appendChild(bas);
      if (kapali) return;
    }
    liste.forEach((h) => hizSatiriEkle(tb, h));
  });
  if (hizSunucu && (hizSekme === "girilmis" || hizSekme === "girilemedi") && (hizEskiler.length ? hizSunucu.dahaEski !== false : hizSunucu.daha)) {
    const tr = document.createElement("tr");
    tr.className = "hiz-daha";
    tr.innerHTML = `<td colspan="${HIZ_SUTUN}"><button type="button" class="btn-ghost btn-sm" data-hiz-daha>Daha eskileri yükle</button> <span class="hiz-daha-not">Son ${HIZ_PENCERE_GUN} günden eski girilmiş / girilemedi kayıtlar</span></td>`;
    tb.appendChild(tr);
  }
  $("#hizClearFiltersBtn")?.classList.toggle("hidden", !hizHasActiveFilters());
  hizSecimiYansit();
}

// Seçimle ilgili her şey (kutular, araç çubuğu, yazdır düğmesi) tabloyu
// yeniden kurmadan güncellenir.
function hizSecimiYansit() {
  const list = getVisibleHizmetler();
  $$("#hizRows tr[data-istem]").forEach((tr) => {
    const on = hizSecili.has(tr.dataset.istem);
    tr.classList.toggle("bulk-checked", on);
    const cb = tr.querySelector("[data-hiz-sec]");
    if (cb) cb.checked = on;
  });
  $$("#hizRows [data-hiz-grup-sec]").forEach((cb) => {
    const idler = list.filter((h) => hizUzmanAdi(h) === cb.dataset.hizGrupSec).map((h) => h.istem_id);
    const n = idler.filter((id) => hizSecili.has(id)).length;
    cb.checked = idler.length > 0 && n === idler.length;
    cb.indeterminate = n > 0 && n < idler.length;
  });
  const hepsi = $("[data-hiz-hepsi]");
  if (hepsi) {
    const ekran = hizEkrandakiler();
    const n = ekran.filter((h) => hizSecili.has(h.istem_id)).length;
    hepsi.checked = ekran.length > 0 && n === ekran.length;
    hepsi.indeterminate = n > 0 && n < ekran.length;
  }
  const secili = hizSeciliGorunen();
  const n = secili.length;
  const bar = $("#hizBulkBar");
  if (bar) {
    bar.classList.toggle("hidden", n === 0);
    $("#hizBulkCount").textContent = `${n} seçili`;
    $("#hizBulkGirBtn").classList.toggle("hidden", hizSekme !== "yazdirilmis");
    $("#hizBulkGeriBtn").classList.toggle("hidden", hizSekme !== "girilmis");
    $("#hizBulkGirilemediBtn").classList.toggle("hidden", !hizGirilemediDestek() || (hizSekme !== "yazdirilmamis" && hizSekme !== "yazdirilmis"));
    $("#hizBulkGlGeriBtn").classList.toggle("hidden", hizSekme !== "girilemedi");
    $("#hizBulkYazdirBtn").innerHTML = `${YAZDIR_IKON} ${hizSekme === "yazdirilmis" ? "Seçilenleri tekrar yazdır" : "Seçilenleri yazdır"}`;
  }
  const yb = $("#hizYazdirBtn");
  if (yb) {
    const tekrar = hizSekme === "yazdirilmis";
    const adet = n || list.length;
    yb.innerHTML = `${YAZDIR_IKON} ${n ? (tekrar ? "Seçilenleri tekrar yazdır" : "Seçilenleri yazdır") : tekrar ? "Tekrar yazdır" : "Yazdır"} (${adet})`;
    yb.disabled = adet === 0;
  }
}

const HIZ_SECILMEDI = "(uzman seçilmedi)";
const hizUzmanAdi = (h) => (h.uzman_adi && h.uzman_adi !== "—" ? h.uzman_adi : HIZ_SECILMEDI);
function hizUzmanGruplari(list) {
  const m = new Map();
  list.forEach((h) => { const u = hizUzmanAdi(h); if (!m.has(u)) m.set(u, []); m.get(u).push(h); });
  return [...m].sort((a, b) => (a[0] === HIZ_SECILMEDI) - (b[0] === HIZ_SECILMEDI) || a[0].localeCompare(b[0], "tr"));
}
const canFaturaGeriAl = (h) => isAdmin() || (session && h.fatura_giren_id === session.id);
const KOPYA_IKON = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>`;
const GIT_IKON = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const kopyalaDugmesi = (deger, etiket) =>
  `<button type="button" class="hiz-ikon" data-kopyala="${esc(deger)}" title="${esc(etiket)}" aria-label="${esc(etiket)}">${KOPYA_IKON}</button>`;
// Yazdırıldıktan sonra düzeltildi → Yazdırılmamış'a döner, bu rozetle.
function hizDuzeltildiRozeti(h) {
  const d = h.duzeltme_sonrasi;
  if (!d) return "";
  const alanlar = d.alanlar.map((a) => DUZ_ALAN[a] || a).join(", ");
  return `<span class="duz-rozet" data-ipucu title="Yazdırıldıktan sonra düzeltildi (${esc(alanlar)}): ${esc(d.kim)} · ${esc(formatDateFull(d.zaman))} — yeniden yazdırın">düzeltildi</span>`;
}

function hizSatiriEkle(tb, h) {
    const tr = document.createElement("tr");
    tr.dataset.istem = h.istem_id;
    const geriBilgi = h.son_geri_alma ? ` · Daha önce geri alındı: ${h.son_geri_alma.kim || "—"}, ${formatDT(h.son_geri_alma.zaman)}` : "";
    const gl = h.girilemedi;
    const act = h.fatura_durumu === "girilemedi"
      ? `<span class="hiz-girilemedi" title="Girilemedi: ${esc((gl && gl.sebep) || "—")} · ${esc((gl && gl.kim) || "—")} · ${esc(gl ? formatDateFull(gl.zaman) : "")}"><b>✕ ${esc((gl && gl.sebep) || "Girilemedi")}</b> · ${esc((gl && gl.kim) || "—")} · ${gl ? formatDT(gl.zaman) : ""}</span>${canGirilemediGeriAl(h) ? `<button class="ab-geri" data-hiz-gl-geri="${h.istem_id}" data-tip="Geri al" aria-label="Girilemedi işaretini geri al">${GERI_IKON}<span class="ab-geri-y">Geri al</span></button>` : ""}`
      : h.fatura_girildi
      ? `<span class="hiz-girildi" title="Girdi: ${esc(h.fatura_giren_adi || "—")} · ${esc(formatDateFull(h.fatura_zamani))}${esc(geriBilgi)}">✓ ${esc(h.fatura_giren_adi || "—")} · ${formatDT(h.fatura_zamani)}</span>${canFaturaGeriAl(h) ? `<button class="ab-geri" data-hiz-geri="${h.istem_id}" data-tip="Geri Al" aria-label="Fatura girişini geri al">${GERI_IKON}<span class="ab-geri-y">Geri Al</span></button>` : ""}`
      : `<button class="act" data-hiz="${h.istem_id}">Gir</button>${h.fatura_durumu !== undefined ? `<button class="act act-girilemedi" data-hiz-girilemedi="${h.istem_id}" title="Faturası girilemedi (ör. süresi geçti) — Girilemedi sekmesine taşı">Girilemedi</button>` : ""}`;
    // Baskıdan sonra düzeltildiyse o rozet; değilse (yalnız) patoloji no düzeltmesi rozeti.
    const patDuz = h.duzeltme_sonrasi ? hizDuzeltildiRozeti(h)
      : h.pat_duzeltme ? `<span class="duz-rozet" title="Düzeltildi: ${esc(h.pat_duzeltme.kim)} · ${esc(formatDateFull(h.pat_duzeltme.zaman))}">düzeltildi</span>` : "";
    const patDuzEski = h.pat_duzeltme ? `<div class="duz-eski">${esc(h.pat_duzeltme.eski)}</div>` : "";
    const yeni = hizYeniMi(h) ? `<span class="badge-yeni">Yeni</span>` : "";
    const ozet = hizOzetSayilar(h);
    tr.innerHTML = `<td class="bulkcell"><input type="checkbox" data-hiz-sec="${h.istem_id}" aria-label="Seç"></td>
      <td class="c-pat hiz-pat"><span class="hiz-metin"${patParcala(h.patoloji_no)[1] ? ` title="${esc(h.patoloji_no)}"` : ""}>${esc(patParcala(h.patoloji_no)[0])}</span>${kopyalaDugmesi(h.patoloji_no, "Patoloji no'yu kopyala")}<button type="button" class="hiz-ikon" data-git="${esc(h.patoloji_no)}" title="Vakaya git" aria-label="Vakaya git">${GIT_IKON}</button>${yeni}${h.yazdirma ? yazdirIkonuHTML(h.yazdirma) : ""}${patDuz}${patAltHTML(h.patoloji_no, h.kons_no)}${patDuzEski}</td>
      ${kisiTd(h.isteyen_adi, h.isteyen_kisaltma)}
      ${kisiTd(h.uzman_adi === "—" ? null : h.uzman_adi, h.uzman_kisaltma)}
      <td class="hiz-ozet"><span class="hiz-metin">${esc(ozet)}</span>${h.ozet.length ? kopyalaDugmesi(ozet, "Özeti kopyala") : ""}${h.tekrar ? TEKRAR_BADGE : ""}</td>
      <td style="color:var(--ink-3);font-size:12px">${formatDT(h.created_at)}</td>
      <td><div class="dacts">${act}</div></td>`;
    tb.appendChild(tr);
}

async function faturaGeriAl(h) {
  if (!confirm(`${h.patoloji_no}\n\nFatura girişi geri alınsın mı?\n(Girilmemiş olarak işaretlenir; geri alma kim/ne zaman olarak kaydedilir.)`)) return;
  try {
    await Api.faturaGeriAl(h.istem_id);
    toast("Fatura girişi geri alındı");
    await loadHizmetler();
  } catch (e) {
    toast(e && e.code === "42501" ? "Bu girişi yalnız işaretleyen kişi ya da yönetici geri alabilir" : "Geri alınamadı", true);
  }
}

// Toplu Gir (Yazdırılmış sekmesi) — onay penceresinde patoloji no listesi;
// tek güncellemeyle fatura_girildi / fatura_giren_id / fatura_zamani.
async function hizTopluGir() {
  const list = hizSeciliGorunen().filter((h) => !h.fatura_girildi);
  if (!list.length) { toast("Girilecek istem yok", true); return; }
  const onay = await onayPenceresi({
    baslik: `${list.length} istem Girildi olarak işaretlenecek`,
    liste: list.map((h) => h.patoloji_no),
    onayMetni: "Girildi işaretle",
  });
  if (!onay) return;
  let tamam = [], hata = null;
  try { tamam = await Api.faturaGirildiToplu(list.map((h) => h.istem_id), session.id); } catch (e) { hata = e; tamam = (e && e.tamamlanan) || []; }
  hizSecili = new Set();
  await loadHizmetler();
  const atlanan = hata ? 0 : list.length - tamam.length;
  if (hata) toast(`${tamam.length} istem girildi — kalan ${list.length - tamam.length} işaretlenemedi`, true);
  else toast(`${tamam.length} istem girildi${atlanan ? ` · ${atlanan} zaten girilmişti` : ""}`);
}

// Toplu geri alma (Girilmiş sekmesi) — tekli ↺ ile aynı yetki: işaretleyen
// kişi ya da yönetici (veritabanında da tetikleyici). Yetkisizler baştan ayıklanır.
async function hizTopluGeriAl() {
  const secili = hizSeciliGorunen().filter((h) => h.fatura_girildi);
  const list = secili.filter(canFaturaGeriAl);
  const yetkisiz = secili.length - list.length;
  if (!list.length) { toast(yetkisiz ? "Seçilenlerin girişini geri alma yetkiniz yok (yalnız işaretleyen kişi ya da yönetici)" : "Geri alınacak istem yok", true); return; }
  const onay = await onayPenceresi({
    baslik: `${list.length} istemin fatura girişi geri alınacak`,
    aciklama: `Girilmemiş olarak işaretlenir; her geri alma kim/ne zaman olarak kaydedilir.${yetkisiz ? ` ${yetkisiz} istem atlanacak (yalnız işaretleyen kişi ya da yönetici geri alabilir).` : ""}`,
    liste: list.map((h) => h.patoloji_no),
    onayMetni: "Geri al",
  });
  if (!onay) return;
  let tamam = [], hata = null;
  try { tamam = await Api.faturaGeriAlToplu(list.map((h) => h.istem_id)); } catch (e) { hata = e; tamam = (e && e.tamamlanan) || []; }
  hizSecili = new Set();
  await loadHizmetler();
  if (hata) {
    toast(hata.code === "42501" ? "Geri alınamadı — yetkiniz olmayan bir giriş var (yalnız işaretleyen kişi ya da yönetici)" : `${tamam.length} istemin girişi geri alındı — kalanlar geri alınamadı`, true);
    return;
  }
  toast(`${tamam.length} istemin girişi geri alındı${yetkisiz ? ` · ${yetkisiz} yetkiniz yok` : ""}`);
}

// Hizmetler yazdırma (bağlam "hizmetler"): uzmana göre gruplu, sekreterin
// HBYS'ye gireceği sade liste. Basılan: seçim varsa seçilenler, yoksa bu
// sekmede görünenlerin TÜMÜ (kapalı gruplar dahil). Basılan istemlerin TÜM
// kalemleri kaydedilir; ekranda hemen Yazdırılmış'a geçerler (kayıt sonra
// sunucudan doğrulanır). Yazdırılmış sekmesinde "Tekrar yazdır": yerinde kalır.
function hizmetlerYazdir() {
  const list = hizSecili.size ? hizSeciliGorunen() : getVisibleHizmetler();
  if (!list.length) { toast(YAZDIR_BOS.gorunen, true); return; }
  const ozet = (h) => h.ozet.map((o) => `${o.count} ${grupKisa(o.grup)}`).join(", ") || "—";
  const gruplar = hizUzmanGruplari(list.slice().sort(yazdirSiraTercih() === "pat" ? yazdirSirasi
    : (a, b) => String(a.created_at).localeCompare(String(b.created_at)) || (a.toplu_sira || 0) - (b.toplu_sira || 0) || yazdirSirasi(a, b)));
  $("#yazdirAlani").innerHTML = `
    <div class="yl-bas"><div class="yl-baslik">Hizmetler — HBYS Giriş Listesi</div><div>${esc(formatDateFull(new Date().toISOString()))}</div></div>
    <div class="yl-alt">${list.length} istem · ${gruplar.length} uzman · Hazırlayan: ${esc(kisaAd(session.ad_soyad, session.kisaltma))}</div>
    <table class="yl-tablo">
      <thead><tr><th class="yl-kutu"></th><th>Patoloji No</th><th>Uzman</th><th>Özet</th><th>Tarih</th></tr></thead>
      <tbody>${gruplar.map(([uzman, liste]) => `<tr class="yl-grup"><td colspan="5">${esc(uzman)} (${liste.length})</td></tr>`
        + liste.map((h) => `<tr>
          <td class="yl-kutu"><span class="kutu"></span></td>
          <td class="yl-id">${esc(h.patoloji_no)}${konsNot(h.kons_no)}${h.pat_duzeltme ? `<div class="yl-duz">(düzeltildi: eski ${esc(h.pat_duzeltme.eski)})</div>` : ""}</td>
          <td>${esc(kisaAd(h.uzman_adi === "—" ? null : h.uzman_adi, h.uzman_kisaltma))}</td>
          <td>${esc(ozet(h))}${h.tekrar ? " (tekrar)" : ""}</td>
          <td>${esc(formatDT(h.created_at))}</td>
        </tr>`).join("")).join("")}</tbody>
    </table>`;
  yazdirmayiBaslat({
    baglam: "hizmetler",
    kalemIdler: list.flatMap((h) => h.kalem_idler || []),
    patlar: list.map((h) => h.patoloji_no),
    oncesi: () => hizYazdirildiIsaretle(list),
  });
}
// İyimser güncelleme: basılanlar hemen Yazdırılmış'a geçer, "Yeni" sınırı şimdi olur.
function hizYazdirildiIsaretle(list) {
  const simdi = new Date().toISOString();
  list.forEach((h) => {
    h.yazdirilmamis = false;
    h.cikti_eski = null;
    h.duzeltme_sonrasi = null;
    h.yazdirma = { zaman: simdi, kim: session.ad_soyad, kisaltma: session.kisaltma || null };
  });
  hizSonYazdirma = simdi;
  hizSecili = new Set();
  if (currentPage === "hizmetler") renderHizTable();
}

// Onay penceresi (başlık, açıklama, kaydırılabilir liste) — Promise<boolean>.
// Esc / dışına tık = vazgeç; Enter = onayla.
function onayPenceresi({ baslik, aciklama = "", liste = [], onayMetni = "Onayla", iptalMetni = "Vazgeç", tekSutun = false }) {
  return new Promise((coz) => {
    const ov = document.createElement("div");
    ov.className = "onay-ov";
    ov.innerHTML = `<div class="onay-kutu" role="dialog" aria-modal="true" aria-labelledby="onayBaslik">
        <h3 id="onayBaslik">${esc(baslik)}</h3>
        ${aciklama ? `<p class="onay-aciklama">${esc(aciklama)}</p>` : ""}
        ${liste.length ? `<ul class="onay-liste${tekSutun ? " tek" : ""}">${liste.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        <div class="onay-btns"><button type="button" class="btn-ghost" data-onay="0">${esc(iptalMetni)}</button><button type="button" class="btn-primary" data-onay="1">${esc(onayMetni)}</button></div>
      </div>`;
    const bitir = (sonuc) => {
      document.removeEventListener("keydown", tus, true);
      ov.remove();
      coz(sonuc);
    };
    const tus = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); bitir(false); }
      else if (e.key === "Enter") {
        e.preventDefault(); e.stopPropagation();
        const odak = document.activeElement && document.activeElement.closest && document.activeElement.closest("[data-onay]");
        bitir(odak ? odak.dataset.onay === "1" : true);
      }
    };
    ov.addEventListener("click", (e) => {
      if (e.target === ov) { bitir(false); return; }
      const b = e.target.closest("[data-onay]");
      if (b) bitir(b.dataset.onay === "1");
    });
    document.addEventListener("keydown", tus, true);
    document.body.appendChild(ov);
    ov.querySelector('[data-onay="1"]').focus();
  });
}

// "Girilemedi": sebep (Süresi geçti — varsayılan / Diğer: kısa metin). Tek ya da toplu.
async function hizGirilemediIsaretle(list) {
  list = (list || []).filter((h) => h.fatura_durumu === "bekliyor");
  if (!list.length) { toast("İşaretlenecek (girilmemiş) istem yok", true); return; }
  const v = await formPenceresi({
    baslik: list.length === 1 ? `${list[0].patoloji_no} — fatura girilemedi` : `${list.length} istem — fatura girilemedi`,
    aciklama: "İstem Girilecekler'den çıkar, Girilemedi sekmesine geçer. Kim ve ne zaman kaydedilir; Geri al ile tekrar bekleyene döner.",
    alanlar: [
      { ad: "sebep", etiket: "Sebep", tip: "select", deger: "Süresi geçti", secenekler: [["Süresi geçti", "Süresi geçti"], ["Diğer", "Diğer"]] },
      { ad: "metin", etiket: "Açıklama (Diğer için)", yer: "ör. hasta bilgisi eksik", uzunluk: 200 },
    ],
    onayMetni: "Girilemedi olarak işaretle",
    kontrol: (x) => (x.sebep === "Diğer" && !x.metin ? "Diğer için kısa bir açıklama yazın" : null),
  });
  if (!v) return;
  const sebep = v.sebep === "Diğer" ? v.metin : "Süresi geçti";
  let tamam = [], hata = null;
  try { tamam = await Api.faturaGirilemedi(list.map((h) => h.istem_id), sebep); } catch (e) { hata = e; tamam = (e && e.tamamlanan) || []; }
  hizSecili = new Set();
  await loadHizmetler();
  if (hata) toast(`${tamam.length} istem işaretlendi — kalanlar işaretlenemedi${hata.message ? `: ${hata.message}` : ""}`, true);
  else toast(`${tamam.length} istem Girilemedi olarak işaretlendi (${sebep})`);
}
async function hizGirilemediGeriAl(list) {
  list = (list || []).filter((h) => h.fatura_durumu === "girilemedi");
  const izinli = list.filter(canGirilemediGeriAl);
  const yetkisiz = list.length - izinli.length;
  if (!izinli.length) { toast(yetkisiz ? "Bu işareti yalnız işaretleyen kişi ya da yönetici geri alabilir" : "Geri alınacak istem yok", true); return; }
  const onay = await onayPenceresi({
    baslik: `${izinli.length} istem tekrar Girilecekler'e dönecek`,
    aciklama: `Girilemedi işareti kaldırılır; geri alma kaydedilir.${yetkisiz ? ` ${yetkisiz} istem atlanacak (yalnız işaretleyen ya da yönetici).` : ""}`,
    liste: izinli.map((h) => `${h.patoloji_no} — ${(h.girilemedi && h.girilemedi.sebep) || ""}`),
    onayMetni: "Geri al", tekSutun: true,
  });
  if (!onay) return;
  let tamam = [], hata = null;
  try { tamam = await Api.faturaGirilemediGeriAl(izinli.map((h) => h.istem_id)); } catch (e) { hata = e; tamam = (e && e.tamamlanan) || []; }
  hizSecili = new Set();
  hizEskiler = hizEskiler.filter((h) => !tamam.includes(h.istem_id));
  await loadHizmetler();
  if (hata) toast(hata.code === "42501" ? "Geri alınamadı — yalnız işaretleyen kişi ya da yönetici" : `${tamam.length} geri alındı — kalanlar alınamadı`, true);
  else toast(`${tamam.length} istem tekrar Girilecekler'de`);
}

async function markFatura(istemId) {
  try {
    await Api.markFaturaGirildi(istemId, session.id);
    toast("Fatura girildi olarak işaretlendi");
    await loadHizmetler();
  } catch (e) {
    toast("İşaretlenemedi", true);
  }
}

// ================================================================
// KULLANICILAR (yönetim)
// ================================================================
let KULLANICILAR_LIST = [];

function renderKullanicilarPage() {
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Kullanıcılar</h1>
      <div class="sub">Sistemdeki tüm kullanıcılar.</div>
      <div class="spacer"></div>
      <button class="btn-ghost btn-sm hidden" id="migrateAuthBtn">Auth hesabı olmayanları taşı</button>
      <button class="btn-primary btn-sm" id="newKullaniciBtn">+ Yeni Kullanıcı</button>
    </div>
    <div class="devlist" id="kullaniciList"></div>`;
  $("#newKullaniciBtn").onclick = () => showKullaniciForm(null);
  $("#migrateAuthBtn").onclick = bulkMigrateUsersToAuth;
  loadKullanicilar();
}

let PUSH_ABONE = null; // kullanici_id → cihaz sayısı (yalnız yönetici; fonksiyon yoksa null)
let PUSH_OZET = null;  // bildirim_kayit_sema.sql: kullanici_id → {cihaz, son_basarili, son_hata_zaman, son_hata}
function pushOzetHTML(id) {
  const o = PUSH_OZET && PUSH_OZET.get(id);
  if (!o) return "";
  const p = [o.cihaz ? `🔔 ${o.cihaz} cihaz` : "🔕 abonelik yok"];
  if (o.son_basarili) p.push(`son bildirim ${formatDT(o.son_basarili)}`);
  const hataYeni = o.son_hata_zaman && (!o.son_basarili || o.son_hata_zaman > o.son_basarili);
  return ` · <span class="push-ozet${o.cihaz ? "" : " yok"}">${p.join(" · ")}</span>${hataYeni ? ` · <span class="push-hata" title="${esc(o.son_hata || "")}">son hata ${formatDT(o.son_hata_zaman)}: ${esc(String(o.son_hata || "").split(" · ")[0])}</span>` : ""}`;
}
async function loadKullanicilar() {
  try {
    const [liste, abone, ozet] = await Promise.all([Api.getAllKullanicilar(),
      typeof Api.pushAboneKullanicilar === "function" ? Api.pushAboneKullanicilar().catch(() => null) : null,
      typeof Api.pushKullaniciOzet === "function" ? Api.pushKullaniciOzet().catch(() => null) : null]);
    KULLANICILAR_LIST = liste;
    PUSH_ABONE = abone;
    PUSH_OZET = ozet;
  } catch (e) {
    toast("Kullanıcılar yüklenemedi", true);
    KULLANICILAR_LIST = [];
  }
  if (currentPage !== "kullanicilar") return;
  renderKullaniciList();
}

function renderKullaniciList() {
  const wrap = $("#kullaniciList"); if (!wrap) return;
  const missingBtn = $("#migrateAuthBtn");
  const missingCount = KULLANICILAR_LIST.filter((u) => !u.auth_user_id).length;
  if (missingBtn) {
    missingBtn.classList.toggle("hidden", missingCount === 0);
    missingBtn.textContent = `Auth hesabı olmayanları taşı (${missingCount})`;
  }
  if (!KULLANICILAR_LIST.length) {
    wrap.innerHTML = `<div class="empty"><div class="t">Henüz kullanıcı yok</div><div class="d">"+ Yeni Kullanıcı" ile ekleyin.</div></div>`;
    return;
  }
  wrap.innerHTML = KULLANICILAR_LIST.map((u) => `
    <div class="devrow" data-id="${u.id}">
      ${avatarHTML({ id: u.id, ad: u.ad_soyad }, "av-sm av-md")}
      <div><div class="nm">${esc(u.ad_soyad)}${u.kisaltma ? ` <span class="kisa-chip">${esc(u.kisaltma)}</span>` : ""}${PUSH_ABONE && PUSH_ABONE.get(u.id) ? ` <span class="abone-ikon" title="Bildirimler açık — ${PUSH_ABONE.get(u.id)} cihaz" aria-label="Bildirimler açık, ${PUSH_ABONE.get(u.id)} cihaz">🔔</span>` : ""}</div><div class="tip">${esc(ROL_LABEL[u.rol] || u.rol)}${u.ekip ? ` · ${esc(EKIP_AD[u.ekip] || u.ekip)}` : ""}${u.is_admin ? " · Yönetici" : ""}${!u.auth_user_id ? " · Auth hesabı yok" : ""}${pushOzetHTML(u.id)}</div></div>
      <div class="grow"></div>
      <span class="status ${u.aktif ? "aktif" : "pasif"}">${u.aktif ? "Aktif" : "Pasif"}</span>
    </div>`).join("")
    + (PUSH_ABONE ? `<div class="ayar-not abone-ozet">🔔 Bildirim aboneliği: ${KULLANICILAR_LIST.filter((u) => u.aktif && PUSH_ABONE.get(u.id)).length} / ${KULLANICILAR_LIST.filter((u) => u.aktif).length} aktif kullanıcı</div>` : "");
  wrap.querySelectorAll(".devrow").forEach((row) => {
    row.onclick = () => showKullaniciForm(KULLANICILAR_LIST.find((u) => u.id === row.dataset.id));
  });
}

async function bulkMigrateUsersToAuth() {
  const targets = KULLANICILAR_LIST.filter((u) => !u.auth_user_id);
  if (!targets.length) return;
  const btn = $("#migrateAuthBtn");
  btn.disabled = true;
  let ok = 0, fail = 0;
  for (const row of targets) {
    try {
      await Api.migrateKullaniciToAuth(row);
      ok++;
    } catch (e) {
      fail++;
    }
    // Supabase signUp rate-limit'ine takılmamak için küçük bir ara.
    await new Promise((r) => setTimeout(r, 350));
  }
  toast(fail ? `${ok} taşındı, ${fail} başarısız` : `${ok} kullanıcı Auth'a taşındı`, fail > 0);
  await loadKullanicilar();
  btn.disabled = false;
}

function showKullaniciForm(existing) {
  const rail = $("#rail");
  rail.innerHTML = `
    <div class="rail-head"><h2>${existing ? "Kullanıcıyı Düzenle" : "Yeni Kullanıcı"}</h2><button class="rx" id="closeKullanici">×</button></div>
    <div class="rail-body">
      <div class="m-sec"><p class="m-label">Ad Soyad</p><input class="finput" id="kAd" value="${existing ? esc(existing.ad_soyad) : ""}" placeholder="ör. Dr. A. Yılmaz"></div>
      <div class="m-sec"><p class="m-label">Kısaltma <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— İş Kuyruğu'nda İsteyen / Uzman Adına'da görünür; opsiyonel, benzersiz</span></p><input class="finput" id="kKisa" value="${existing ? esc(existing.kisaltma || "") : ""}" placeholder="ör. FD" maxlength="10" autocomplete="off"></div>
      <div class="m-sec"><p class="m-label">Ekip <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— "Ekibim" kapsamı; Kesit ekibi Kesit ekranında, Sekreter Hizmetler'de açılır</span></p>
        <select class="finput" id="kEkip"><option value="">— yok —</option>${EKIPLER.map(([k, l]) => `<option value="${k}" ${existing && existing.ekip === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="m-sec"><p class="m-label">Rol</p>
        <select class="finput" id="kRol">
          <option value="uzman" ${existing && existing.rol === "uzman" ? "selected" : ""}>Uzman Patolog</option>
          <option value="asistan" ${existing && existing.rol === "asistan" ? "selected" : ""}>Asistan</option>
          <option value="teknisyen" ${existing && existing.rol === "teknisyen" ? "selected" : ""}>Teknisyen</option>
        </select></div>
      <div class="m-sec"><label class="chkrow"><input type="checkbox" id="kAdmin" ${existing && existing.is_admin ? "checked" : ""} ${existing && existing.id === session.id ? "disabled" : ""}> Yönetici <span style="color:var(--ink-3);font-weight:400">— Yönetim sayfaları, her kalemi silme, tüm şablon/setleri düzenleme</span></label>
        ${existing && existing.id === session.id ? `<div class="v" style="font-size:12px;color:var(--ink-3);margin-top:4px">Kendi yönetici yetkini kaldıramazsın (kilitlenmeyi önlemek için) — başka bir yönetici kaldırabilir.</div>` : ""}</div>
      ${existing
        ? `<div class="m-sec"><p class="m-label">PIN <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— değiştirilemez</span></p><div class="v" style="font-size:13px;color:var(--ink-3)">${existing.auth_user_id ? "Supabase Auth üzerinden yönetiliyor" : "Auth hesabı yok — \"Auth hesabı olmayanları taşı\" ile oluşturulur"}</div></div>`
        : `<div class="m-sec"><p class="m-label">PIN <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— Auth hesabının şifresi olacak</span></p><input class="finput" id="kPin" placeholder="ör. 1234" inputmode="numeric" maxlength="6"></div>`}
      ${existing ? `<div class="m-sec ky-bolum" id="kYetki" data-id="${existing.id}"></div>` : ""}
    </div>
    <div class="rail-foot">
      ${existing ? `<button class="btn-ghost" id="delKullanici">Sil</button><button class="btn-danger" id="toggleKullaniciAktif">${existing.aktif ? "Pasifleştir" : "Aktifleştir"}</button>` : `<button class="btn-ghost" id="cancelKullanici">İptal</button>`}
      <button class="btn-primary" id="saveKullanici">${existing ? "Kaydet" : "Ekle"}</button>
    </div>`;

  $("#closeKullanici").onclick = showEmpty;
  if (existing) kullaniciYetkiBolumu(existing);
  if (existing) {
    $("#toggleKullaniciAktif").onclick = async () => {
      try {
        await Api.setKullaniciAktif(existing.id, !existing.aktif);
        toast(existing.aktif ? "Kullanıcı pasifleştirildi" : "Kullanıcı aktifleştirildi");
        UZMANLAR = await Api.getUzmanlar();
        await loadKullanicilar();
        showEmpty();
      } catch (e) { toast("Güncellenemedi", true); }
    };
    $("#delKullanici").onclick = () => confirmAndDelete(existing.ad_soyad, () => Api.deleteKullanici(existing.id), async () => {
      toast(existing.auth_user_id ? "Kullanıcı silindi — Auth hesabı dashboard'dan elle temizlenebilir (isteğe bağlı)" : "Kullanıcı silindi");
      UZMANLAR = await Api.getUzmanlar();
      await loadKullanicilar();
      showEmpty();
    });
  } else {
    $("#cancelKullanici").onclick = showEmpty;
  }

  $("#saveKullanici").onclick = async () => {
    const ad_soyad = $("#kAd").value.trim();
    if (!ad_soyad) { toast("Ad soyad girin", true); return; }
    const rol = $("#kRol").value;
    const kisaltma = $("#kKisa").value.trim();
    const ekip = $("#kEkip").value || null;
    // Benzersizlik veritabanında da var (kullanicilar_kisaltma_uniq); burada
    // önceden bakmak, yeni kullanıcıda Auth hesabı açıldıktan sonra
    // kayıt hatası almayı (yetim Auth hesabını) önler.
    const cakisan = kisaltma && KULLANICILAR_LIST.find((u) => u.id !== existing?.id && (u.kisaltma || "").toLowerCase() === kisaltma.toLowerCase());
    if (cakisan) { toast(`"${kisaltma}" kısaltması zaten ${cakisan.ad_soyad} için kullanılıyor`, true); return; }
    // Kendi satırında kutu kilitli — değer her zaman mevcut hali (true) kalır.
    const is_admin = existing && existing.id === session.id ? existing.is_admin : $("#kAdmin").checked;
    $("#saveKullanici").disabled = true;
    try {
      if (existing) {
        await Api.updateKullanici(existing.id, { ad_soyad, kisaltma, ekip, rol, is_admin });
        if (existing.id === session.id) session.ekip = ekip;
      } else {
        const pin = $("#kPin").value.trim();
        if (!pin) { toast("PIN girin", true); $("#saveKullanici").disabled = false; return; }
        await Api.createKullanici({ ad_soyad, kisaltma, ekip, rol, is_admin, pin });
      }
      toast(existing ? "Kullanıcı güncellendi" : "Kullanıcı eklendi");
      UZMANLAR = await Api.getUzmanlar();
      await loadKullanicilar();
      showEmpty();
    } catch (e) {
      toast(e && e.code === "23505" && /kisaltma/.test(e.message || "") ? "Bu kısaltma başka bir kullanıcıda var"
        : e && /Son aktif yönetici/.test(e.message || "") ? e.message : "Kaydedilemedi", true);
    } finally {
      const btn = $("#saveKullanici"); if (btn) btn.disabled = false;
    }
  };
}

// ================================================================
// YETKİLER (Yönetim, yalnız yönetici) — rol/ekip profiline göre sayfa
// görünürlüğü ve işlem yetkileri, "Ekibim" grupları, kişi istisnaları.
// Asıl uygulama veritabanında (yetki_var — RLS / tetikleyici / RPC);
// buradaki değişiklik anında kaydedilir ve yayın kanalıyla açık ekranlara
// ulaşır. Yönetici her zaman tam yetkilidir (kendini kilitleyemez).
// ================================================================
const YETKI_PROFILLER = [["uzman", "Uzman"], ["asistan", "Asistan"], ["teknisyen-immun", "Teknisyen · İmmün"],
  ["teknisyen-histomol", "Teknisyen · Histokimya-Moleküler"], ["teknisyen-sito", "Teknisyen · Sitoloji"],
  ["teknisyen-ekipsiz", "Teknisyen (ekibi atanmamış)"], ["kesit", "Kesit ekibi"], ["arsiv", "Arşiv ekibi"], ["sekreter", "Sekreter"]];
// "İstek Ver" sayfası ile "istem ver" işlemi tek yetkidir (istem_ver).
const YETKI_SAYFALAR = [["s_kuyruk", "İş Kuyruğu"], ["istem_ver", "İstek Ver"], ["s_hizmetler", "Hizmetler"], ["s_kesit", "Kesit"],
  ["s_arsiv", "Arşiv"], ["s_katalog", "Test Kataloğu"], ["s_duyurular", "Duyurular"], ["s_istatistik", "İstatistik"]];
const YETKI_ISLEMLER = [["uzman_adina", "Uzman adına"], ["durum_degistir", "Durum değiştir"], ["teslim_al", "Teslim al"], ["sil", "Sil"],
  ["duzeltme", "Düzeltme"], ["katalog_duzenle", "Katalog düzenle"], ["duyuru_yayinla", "Duyuru yayınla"], ["duyuru_yonet", "Duyuru yönet"], ["yazdir", "Yazdır"]];
const YETKI_AD = Object.fromEntries(YETKI_SAYFALAR.map(([k, l]) => [k, k === "istem_ver" ? "İstek Ver" : l + " sayfası"]).concat(YETKI_ISLEMLER));
const YETKI_IPUCU = {
  s_kesit: "Kesit ekranı (blok bazlı kesilecekler listesi)",
  s_arsiv: "Arşiv ekranı (blok çıkarma listesi). Arşiv ekibinde olmayan kişide kapsam satırında “Arşiv” çipi olarak görünür.",
  istem_ver: "“Yeni İstek” düğmesi ve istem girme (sayfa ile işlem tek yetkidir). “Tekrar İste” bundan bağımsızdır.",
  uzman_adina: "Başka bir uzman adına istem verme. Yoksa yalnız kendi adına.",
  durum_degistir: "İşleme Al / Tamamla / Geri Al / Kesildi. Blok çıkarma için bu ya da Arşiv sayfası yeterlidir.",
  teslim_al: "Kendi istemini (ya da adına isteneni) teslim alma",
  sil: "Kendi istemindeki tamamlanmamış kalemi silme / iptal etme",
  duzeltme: "Kendi isteminde patoloji no, blok, uzman, öncelik düzeltme",
  katalog_duzenle: "Kataloğa test ekleme / düzenleme, birleştirme, liste içe aktarma; İstek Ver formundan kataloğa test ekleme",
  duyuru_yayinla: "Yeni duyuru yazma",
  duyuru_yonet: "Başkasının duyurusunu düzenleme / çözüldü işaretleme",
  yazdir: "Çalışma listesi ve Hizmetler çıktıları",
};
// Veritabanındaki yetki_profili(rol, ekip) ile aynı.
function yetkiProfili(rol, ekip) {
  if (ekip === "sekreter" || ekip === "arsiv" || ekip === "kesit") return ekip;
  if (rol === "teknisyen") return "teknisyen-" + (["immun", "histomol", "sito"].includes(ekip) ? ekip : "ekipsiz");
  return rol === "uzman" ? "uzman" : "asistan";
}
const YT_EKIPLER = ["immun", "histomol", "sito", "kesit"];
let ytVeri = null, ytKisiler = [], ytImza = "";

function renderYetkilerPage() {
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Yetkiler</h1>
      <div class="sub">Rol ve ekibe göre sayfa görünürlüğü ve işlem yetkileri. Değişiklik anında kaydedilir; açık ekranlar kendiliğinden güncellenir.</div>
      <div class="spacer"></div>
    </div>
    <div class="kk-wrap yt-wrap" id="ytWrap"><p class="kk-acik">Yükleniyor…</p></div>`;
  ytImza = "";
  $("#ytWrap").addEventListener("change", ytDegisti);
  $("#ytWrap").addEventListener("click", ytTiklandi);
  yetkiSayfasiYukle();
}
async function yetkiSayfasiYukle() {
  const wrap = $("#ytWrap"); if (!wrap) return;
  if (!YETKI) {
    wrap.innerHTML = `<p class="kk-acik"><b>Yetki sistemi henüz kurulu değil.</b> Supabase SQL Editor'de <b>yetki_katalog_sema.sql</b> dosyasını çalıştırın, ardından sayfayı yenileyin. O zamana kadar uygulama eski rol kurallarıyla çalışır (teknisyen durum değiştirir, uzman / asistan istem verir, yönetim sayfaları yalnız yöneticide).</p>`;
    return;
  }
  let m, kisiler;
  try { [m, kisiler] = await Promise.all([Api.getYetkiMatrisi(), Api.getAllKullanicilar()]); }
  catch (e) { if ($("#ytWrap") && !ytVeri) $("#ytWrap").innerHTML = `<p class="kk-acik">Yetkiler okunamadı.</p>`; return; }
  const imza = JSON.stringify([m, kisiler.map((u) => [u.id, u.ad_soyad, u.rol, u.ekip, u.is_admin, u.aktif])]);
  if (imza === ytImza) return;
  ytImza = imza;
  ytVeri = {
    rol: new Set(m.rol.map((x) => x.profil + "|" + x.yetki)),
    kisi: m.kisi,
    eg: new Set(m.ekipGruplari.map((x) => x.ekip + "|" + x.grup_kod)),
  };
  ytKisiler = kisiler;
  ytCiz();
}
let ytZaman = null;
function yetkiSayfasiTazele() {
  clearTimeout(ytZaman);
  ytZaman = setTimeout(() => { if (currentPage === "yetkiler") yetkiSayfasiYukle(); }, 700);
}
function ytCiz() {
  const wrap = $("#ytWrap"); if (!wrap || !ytVeri) return;
  const konum = wrap.scrollTop;
  const aktifler = ytKisiler.filter((u) => u.aktif !== false);
  const sayi = (p) => aktifler.filter((u) => yetkiProfili(u.rol, u.ekip) === p).length;
  const kolonlar = YETKI_SAYFALAR.concat(YETKI_ISLEMLER);
  const basHucre = ([k, l]) => `<th title="${esc(YETKI_IPUCU[k] || l)}"><span>${esc(l)}</span></th>`;
  const kilit = `<td class="yt-kilit" title="Yönetim sayfaları (Kullanıcılar, Test Grupları, Yedekler, Sistem, Yetkiler) yalnız yöneticide"><span aria-label="Yalnız yönetici">🔒</span></td>`;
  const gruplar = Object.values(GRUP_BILGI).filter((g) => g.aktif !== false).map((g) => [g.kod, g.ad]);
  const kisiAd = (id) => ytKisiler.find((u) => u.id === id);
  const istisnalar = new Map();
  ytVeri.kisi.forEach((x) => { if (!istisnalar.has(x.kullanici_id)) istisnalar.set(x.kullanici_id, []); istisnalar.get(x.kullanici_id).push(x); });
  const istisnaSirali = [...istisnalar.entries()].map(([id, l]) => ({ u: kisiAd(id), id, l })).filter((x) => x.u)
    .sort((a, b) => trSirala(a.u.ad_soyad, b.u.ad_soyad));
  wrap.innerHTML = `
    <section class="kk-bolum"><h3>Sayfalar ve işlemler</h3>
      <p class="kk-not">Her satır bir profil: kişinin rolü ve ekibinden kendiliğinden belirlenir (ekibi Kesit / Arşiv / Sekreter olanlar rolüne bakılmadan o profildedir). Başlıkların üzerine gelince açıklaması görünür.</p>
      <div class="kk-kaydir"><table class="kk-tablo yt-tablo">
        <thead><tr><th rowspan="2" class="yt-profil">Profil</th><th colspan="${YETKI_SAYFALAR.length + 1}" class="yt-grup">Sayfalar</th><th colspan="${YETKI_ISLEMLER.length}" class="yt-grup">İşlemler</th></tr>
          <tr>${YETKI_SAYFALAR.map(basHucre).join("")}<th title="Kullanıcılar, Test Grupları, Yedekler, Sistem, Yetkiler — yalnız yönetici"><span>Yönetim</span></th>${YETKI_ISLEMLER.map(basHucre).join("")}</tr></thead>
        <tbody>
          <tr class="yt-yonetici"><td class="yt-profil"><b>Yönetici</b><small>her zaman tam yetkili</small></td>${kolonlar.slice(0, YETKI_SAYFALAR.length).map(() => `<td><input type="checkbox" checked disabled aria-label="Yönetici — her zaman açık"></td>`).join("")}<td><input type="checkbox" checked disabled aria-label="Yönetim — yalnız yönetici"></td>${YETKI_ISLEMLER.map(() => `<td><input type="checkbox" checked disabled aria-label="Yönetici — her zaman açık"></td>`).join("")}</tr>
          ${YETKI_PROFILLER.map(([p, l]) => `<tr><td class="yt-profil"><b>${esc(l)}</b><small>${sayi(p)} kişi</small></td>${YETKI_SAYFALAR.map(([k, kl]) => `<td><input type="checkbox" data-yt-rol="${p}|${k}" ${ytVeri.rol.has(p + "|" + k) ? "checked" : ""} aria-label="${esc(l)} — ${esc(kl)}"></td>`).join("")}${kilit}${YETKI_ISLEMLER.map(([k, kl]) => `<td><input type="checkbox" data-yt-rol="${p}|${k}" ${ytVeri.rol.has(p + "|" + k) ? "checked" : ""} aria-label="${esc(l)} — ${esc(kl)}"></td>`).join("")}</tr>`).join("")}
        </tbody></table></div>
    </section>
    <section class="kk-bolum"><h3>Ana sayfa grupları</h3>
      <p class="kk-not">Her ekibin İş Kuyruğu'ndaki <b>Ekibim</b> görünümünde hangi test grupları yer alsın? Yalnız “Ekibim”i etkiler; grup çipleri ve bildirim tercihleri değişmez.</p>
      <div class="kk-kaydir"><table class="kk-tablo yt-tablo">
        <thead><tr><th class="yt-profil">Ekip</th>${gruplar.map(([, ad]) => `<th><span>${esc(ad)}</span></th>`).join("")}</tr></thead>
        <tbody>${YT_EKIPLER.map((e) => `<tr><td class="yt-profil"><b>${esc(EKIP_AD[e] || e)}</b></td>${gruplar.map(([k, ad]) => `<td><input type="checkbox" data-yt-eg="${e}|${esc(k)}" ${ytVeri.eg.has(e + "|" + k) ? "checked" : ""} aria-label="${esc(EKIP_AD[e] || e)} — ${esc(ad)}"></td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>
    </section>
    <section class="kk-bolum"><h3>Kişi istisnaları <span class="count">${istisnaSirali.length}</span></h3>
      <p class="kk-not">Profilinden farklı yetkisi olan kişiler. <b>Otomatik</b>: kurulumda kişinin eski hakları korunsun diye eklendi. <b>Elle</b>: yönetici ekledi. Yeni istisna eklemek için <button type="button" class="linkbtn" data-yt-kullanicilar>Kullanıcılar</button> sayfasında kişiyi açın.</p>
      ${istisnaSirali.length ? `<div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th>Kişi</th><th>Profil</th><th>Yetki</th><th>İstisna</th><th>Kaynak</th><th>Sebep</th><th></th></tr></thead><tbody>
        ${istisnaSirali.map(({ u, id, l }) => l.sort((a, b) => trSirala(YETKI_AD[a.yetki] || a.yetki, YETKI_AD[b.yetki] || b.yetki)).map((x, i) => `<tr>${i === 0 ? `<td rowspan="${l.length}"><b>${esc(u.ad_soyad)}</b>${u.is_admin ? ` <span class="kk-yol">yönetici — istisna etkisiz</span>` : ""}${u.aktif === false ? ` <span class="kk-pasif">pasif</span>` : ""}</td><td rowspan="${l.length}">${esc((YETKI_PROFILLER.find(([p]) => p === yetkiProfili(u.rol, u.ekip)) || [])[1] || "")}</td>` : ""}
          <td>${esc(YETKI_AD[x.yetki] || x.yetki)}</td><td><span class="kk-rozet ${x.izin ? "degis" : "uyari"}">${x.izin ? "Verildi" : "Alındı"}</span></td><td><span class="kk-rozet${x.kaynak === "otomatik" ? " atla" : ""}">${x.kaynak === "otomatik" ? "Otomatik" : "Elle"}</span></td><td class="yt-sebep">${esc(x.sebep || "")}</td>
          <td><button type="button" class="linkbtn" data-yt-kaldir="${id}|${x.yetki}" title="İstisnayı kaldır — kişi profilindeki kurala döner">Kaldır</button></td></tr>`).join("")).join("")}
        </tbody></table></div>` : `<p class="kk-not">Kişi istisnası yok — herkes profilindeki yetkilerle çalışıyor.</p>`}
    </section>`;
  wrap.scrollTop = konum;
}
async function ytDegisti(e) {
  const t = e.target;
  if (!ytVeri || t.type !== "checkbox") return;
  const rol = t.dataset.ytRol, eg = t.dataset.ytEg;
  if (!rol && !eg) return;
  const [a, b] = (rol || eg).split("|");
  t.disabled = true;
  try {
    if (rol) { await Api.rolYetkiAyarla(a, b, t.checked); ytVeri.rol[t.checked ? "add" : "delete"](rol); }
    else { await Api.ekipGrupAyarla(a, b, t.checked); ytVeri.eg[t.checked ? "add" : "delete"](eg); }
    ytImza = "";
  } catch (x) {
    t.checked = !t.checked;
    toast(x && (x.isForbidden || x.code === "42501") ? "Yetkileri yalnız yönetici değiştirebilir" : "Kaydedilemedi", true);
  } finally { t.disabled = false; }
}
async function ytTiklandi(e) {
  if (e.target.closest("[data-yt-kullanicilar]")) { navigate("kullanicilar"); return; }
  const k = e.target.closest("[data-yt-kaldir]"); if (!k) return;
  const [id, kod] = k.dataset.ytKaldir.split("|");
  k.disabled = true;
  try { await Api.kisiYetkiAyarla(id, kod, null); ytImza = ""; await yetkiSayfasiYukle(); }
  catch (x) { toast("Kaldırılamadı", true); k.disabled = false; }
}

// Kullanıcılar > kişi formu: yetki istisnaları (Role göre / Ver / Al).
async function kullaniciYetkiBolumu(u) {
  const el = $("#kYetki"); if (!el) return;
  if (!YETKI) { el.innerHTML = ""; return; }
  let m;
  try { m = await Api.getYetkiMatrisi(); } catch (e) { el.innerHTML = ""; return; }
  const el2 = $("#kYetki"); if (!el2 || el2.dataset.id !== u.id) return;
  const profil = yetkiProfili(u.rol, u.ekip);
  const rol = new Set(m.rol.filter((x) => x.profil === profil).map((x) => x.yetki));
  const kisi = new Map(m.kisi.filter((x) => x.kullanici_id === u.id).map((x) => [x.yetki, x]));
  const satir = ([k, l]) => {
    const x = kisi.get(k), v = x ? (x.izin ? "1" : "0") : "";
    return `<label class="ky-satir${x ? " istisna" : ""}" title="${esc(YETKI_IPUCU[k] || "")}"><span>${esc(k === "istem_ver" ? "İstek Ver" : l)}${x && x.kaynak === "otomatik" ? ` <small title="${esc(x.sebep || "")}">otomatik</small>` : ""}</span>
      <select class="finput" data-ky="${k}"><option value="" ${v === "" ? "selected" : ""}>Role göre (${rol.has(k) ? "var" : "yok"})</option><option value="1" ${v === "1" ? "selected" : ""}>Ver</option><option value="0" ${v === "0" ? "selected" : ""}>Al</option></select></label>`;
  };
  el2.innerHTML = `<p class="m-label">Yetki istisnaları <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— profil: ${esc((YETKI_PROFILLER.find(([p]) => p === profil) || [])[1] || profil)}; seçim anında kaydedilir</span></p>
    ${u.is_admin ? `<div class="kt-not">Yönetici her zaman tam yetkilidir — istisnalar yöneticilik kaldırılırsa geçerli olur.</div>` : ""}
    <div class="ky-baslik">Sayfalar</div>${YETKI_SAYFALAR.map(satir).join("")}
    <div class="ky-baslik">İşlemler</div>${YETKI_ISLEMLER.map(satir).join("")}`;
  el2.onchange = async (e) => {
    const s = e.target.closest("[data-ky]"); if (!s) return;
    const deger = s.value === "" ? null : s.value === "1";
    s.disabled = true;
    try {
      await Api.kisiYetkiAyarla(u.id, s.dataset.ky, deger);
      s.closest(".ky-satir").classList.toggle("istisna", deger !== null);
      toast(deger === null ? "İstisna kaldırıldı — role göre" : deger ? "Yetki verildi" : "Yetki alındı");
    } catch (x) { toast("Kaydedilemedi", true); kullaniciYetkiBolumu(u); }
    finally { s.disabled = false; }
  };
}

// ================================================================
// TEST KATALOĞU — herkese açık liste (Test Kataloğu sayfası yetkisi).
// Düzenleme, birleştirme ve liste içe aktarma "katalog düzenle" yetkisiyle
// (RLS / RPC'ler de aynı kuralı uygular). Veri: KATALOG — oturumda bir kez
// çekilir, değişince yayın kanalından tazelenir (katalogCanli).
// ================================================================
const TR_SADE = { "İ": "i", "I": "i", "ı": "i", "Ş": "s", "ş": "s", "Ğ": "g", "ğ": "g", "Ü": "u", "ü": "u", "Ö": "o", "ö": "o", "Ç": "c", "ç": "c" };
const parantezIcsiz = (s) => String(s || "").replace(/\([^)]*\)/g, " ");
let ktGrup = "", ktAra = "", ktPasif = false, ktStokYok = false;
// Sıralama: "yeni" (Yeni → eski, varsayılan) | "az" (A → Z) | "grup" (Gruba göre) — tarayıcıda hatırlanır.
const KT_SIRA_KEY = "istem_katalog_sira";
let ktSira = (() => { try { const v = localStorage.getItem(KT_SIRA_KEY); return ["yeni", "az", "grup"].includes(v) ? v : "yeni"; } catch (e) { return "yeni"; } })();
let ktSecili = [];   // seçilen testler: 2 → Birleştir; 1+ → Gruba taşı (KV3)
const ktDuzenler = () => yetki("katalog_duzenle");
const ktTest = (id) => KATALOG.find((t) => t.id === id) || null;
const trSirala = (a, b) => String(a).localeCompare(String(b), "tr", { numeric: true, sensitivity: "base" });

function renderTestKatalogPage() {
  const duz = ktDuzenler();
  const v3 = duz && KV3;
  ktSecili = [];
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Test Kataloğu</h1>
      <div class="sub">Laboratuvarda çalışılan testler — klon, kontrol dokusu ve kullanım bilgisi.</div>
      <div class="spacer"></div>
      ${v3 ? `<button class="btn-ghost btn-sm" id="ktTalepBtn">Ekleme talepleri <span class="kt-talep-say" id="ktTalepSay"></span></button><button class="btn-ghost btn-sm" id="ktEskiBtn">Eşleşmemiş eski kayıtlar</button><button class="btn-ghost btn-sm" id="ktSilinenBtn">Silinen testler</button>` : ""}
      ${duz && KATALOG_YENI ? `<button class="btn-ghost btn-sm" id="ktTekrarBtn">Olası tekrarlar</button><button class="btn-ghost btn-sm" id="ktIceBtn">Liste içe aktar</button>` : ""}
      ${duz ? `<button class="btn-primary btn-sm" id="ktYeniBtn">+ Yeni Test</button>` : ""}
    </div>
    ${duz && !KATALOG_YENI ? `<div class="kt-uyari">Açıklama, eş ad, geçmiş, birleştirme ve liste içe aktarma için <b>yetki_katalog_sema.sql</b> çalıştırılmalı.</div>` : ""}
    <div class="kt-arac">
      <input class="finput kt-ara" id="ktAra" type="search" autocomplete="off" placeholder="Test, eş ad, klon, kontrol ya da açıklamada ara…" value="${esc(ktAra)}" aria-label="Katalogda ara">
      <select class="finput kt-sira" id="ktSira" aria-label="Sıralama">${[["yeni", "Yeni → eski"], ["az", "A → Z"], ["grup", "Gruba göre"]].map(([v, l]) => `<option value="${v}" ${v === ktSira ? "selected" : ""}>${l}</option>`).join("")}</select>
      <label class="ilsk-anahtar"><input type="checkbox" id="ktPasif" ${ktPasif ? "checked" : ""}> Gizlenenleri göster</label>
      ${KV3 ? `<label class="ilsk-anahtar"><input type="checkbox" id="ktStokYok" ${ktStokYok ? "checked" : ""}> Stokta olmayanlar</label>` : ""}
      <span class="kt-say" id="ktSay"></span>
    </div>
    <div class="kt-gruplar"><div class="groups" id="ktGruplar"></div></div>
    <div class="kt-bir hidden" id="ktBirBar"></div>
    <div class="kt-liste" id="ktListe"></div>`;
  $("#ktAra").addEventListener("input", (e) => { ktAra = e.target.value; katalogListeCiz(); });
  $("#ktPasif").addEventListener("change", (e) => { ktPasif = e.target.checked; katalogListeCiz(); });
  $("#ktSira").addEventListener("change", (e) => {
    ktSira = e.target.value;
    try { localStorage.setItem(KT_SIRA_KEY, ktSira); } catch (x) { /* yalnız bu oturum */ }
    katalogListeCiz();
  });
  if ($("#ktStokYok")) $("#ktStokYok").addEventListener("change", (e) => { ktStokYok = e.target.checked; katalogListeCiz(); });
  $("#ktGruplar").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    ktGrup = b.dataset.grup; katalogListeCiz();
  });
  $("#ktListe").addEventListener("click", (e) => {
    const sec = e.target.closest("[data-kt-sec]");
    if (sec) {
      const id = sec.dataset.ktSec;
      if (sec.checked) {
        ktSecili.push(id);
        if (!KV3 && ktSecili.length > 2) ktSecili.shift(); // SQL öncesi: yalnız birleştirme (iki test)
      } else ktSecili = ktSecili.filter((x) => x !== id);
      $$("#ktListe [data-kt-sec]").forEach((c) => { c.checked = ktSecili.includes(c.dataset.ktSec); });
      if ($("#rail .rail-head")) showEmpty(); // dar ekranda sağ panel çubuğu örtmesin
      ktBirBarCiz();
      return;
    }
    if (e.target.closest(".kt-sec")) return;
    const tr = e.target.closest("tr[data-id]");
    if (tr) ktDetay(tr.dataset.id);
  });
  $("#ktBirBar").addEventListener("click", (e) => {
    if (e.target.closest("[data-kt-temizle]")) { ktSecili = []; katalogListeCiz(); return; }
    if (e.target.closest("[data-kt-birlestir]") && ktSecili.length === 2) birlestirPenceresi(ktSecili[0], ktSecili[1]);
    if (e.target.closest("[data-kt-tasi]")) ktGrubaTasi(ktSecili.slice(), $("#ktTasiGrup").value);
  });
  if (duz) $("#ktYeniBtn").onclick = () => ktForm(null);
  if (duz && KATALOG_YENI) {
    $("#ktTekrarBtn").onclick = renderOlasiTekrarlar;
    $("#ktIceBtn").onclick = renderIceAktar;
  }
  if (v3) {
    $("#ktTalepBtn").onclick = renderTalepler;
    $("#ktEskiBtn").onclick = renderEskiKayitlar;
    $("#ktSilinenBtn").onclick = renderSilinenler;
    katalogTalepRozeti();
  }
  katalogListeCiz();
}
function katalogTalepRozeti() {
  const el = $("#ktTalepSay");
  if (el) { el.textContent = TALEP_SAYI ? String(TALEP_SAYI) : ""; el.hidden = !TALEP_SAYI; }
}

function ktSuzulmus() {
  const q = aramaNorm(ktAra);
  return KATALOG.filter((t) => (ktPasif || (t.aktif !== false && !t.birlesti_id))
    && (!ktGrup || t.grup === ktGrup)
    && (!ktStokYok || t.stok === "yok")
    && (!q || [t.ad, t.klon, t.kontrol, t.aciklama].concat(t.es_adlar || []).some((x) => x && aramaNorm(x).includes(q))))
    .sort(ktSiralayici());
}
function ktSiralayici() {
  const ad = (a, b) => trSirala(a.ad, b.ad) || trSirala(a.klon || "", b.klon || "");
  if (ktSira === "grup") {
    const sira = (g) => { const i = GROUPS.findIndex(([k]) => k === g); return i < 0 ? 999 : i; };
    return (a, b) => sira(a.grup) - sira(b.grup) || trSirala(TIP[a.grup] || a.grup, TIP[b.grup] || b.grup) || ad(a, b);
  }
  if (ktSira === "yeni") {
    const z = (t) => (t.created_at ? new Date(t.created_at).getTime() : 0);
    return (a, b) => z(b) - z(a) || ad(a, b);
  }
  return ad;
}
function ktDurumHTML(t) {
  if (t.birlesti_id) return `<span class="status pasif">Birleştirildi</span>`;
  return `<span class="status ${t.aktif !== false ? "aktif" : "pasif"}">${t.aktif !== false ? "Aktif" : "Gizli"}</span>`
    + (t.hizmet_disi ? ` <span class="hizdisi-rozet" title="Hizmetler'de görünmez, faturalanmaz">Hizmet dışı</span>` : "")
    + (t.adet_sorulur ? ` <span class="hizdisi-rozet adet" title="İstek Ver'de adet sorulur">Adet</span>` : "")
    + (KV3 && t.stok === "yok" ? ` <span class="stok-rozet" title="${esc(t.stok_aciklama || "")}">Stokta yok</span>` : "");
}
function katalogListeCiz() {
  const wrap = $("#ktListe"); if (!wrap) return;
  const duz = ktDuzenler() && KATALOG_YENI;
  const kodlar = [...new Set(KATALOG.filter((t) => ktPasif || (t.aktif !== false && !t.birlesti_id)).map((t) => t.grup))];
  const sirali = GROUPS.map(([k]) => k).filter((k) => kodlar.includes(k)).concat(kodlar.filter((k) => !GROUPS.some(([g]) => g === k)));
  if (ktGrup && !sirali.includes(ktGrup)) ktGrup = "";
  $("#ktGruplar").innerHTML = `<button type="button" class="${ktGrup ? "" : "on"}" data-grup="">Tümü</button>`
    + sirali.map((k) => `<button type="button" class="${k === ktGrup ? "on" : ""}" data-grup="${esc(k)}">${esc(TIP[k] || k)}</button>`).join("");
  ktSecili = ktSecili.filter((id) => { const t = ktTest(id); return t && !t.birlesti_id; });
  const l = ktSuzulmus();
  $("#ktSay").textContent = `${l.length} test`;
  if (!l.length) {
    wrap.innerHTML = `<div class="empty"><div class="t">${KATALOG.length ? "Aramaya uyan test yok" : "Katalog boş"}</div><div class="d">${ktAra ? "Farklı bir yazımla ya da eş adıyla deneyin." : ""}</div></div>`;
    ktBirBarCiz();
    return;
  }
  wrap.innerHTML = `<table class="kt-tablo"><thead><tr>${duz ? `<th class="kt-sec" title="${KV3 ? "Seçin: iki test → Birleştir; bir ya da daha çok → Gruba taşı" : "Birleştirmek için iki test seçin"}"></th>` : ""}<th>Test</th><th class="kt-g">Grup</th><th>Klon</th><th>Kontrol</th><th>Açıklama</th><th>Durum</th></tr></thead><tbody>`
    + l.map((t) => `<tr data-id="${t.id}" class="${t.aktif === false || t.birlesti_id ? "pasif" : ""}${KV3 && t.stok === "yok" ? " stokyok" : ""}" tabindex="0">
        ${duz ? `<td class="kt-sec"><input type="checkbox" data-kt-sec="${t.id}" ${ktSecili.includes(t.id) ? "checked" : ""} ${t.birlesti_id ? "disabled" : ""} aria-label="${esc(t.ad)} — seç"></td>` : ""}
        <td class="kt-ad">${stokNokta(t)}<b>${esc(t.ad)}</b>${yeniRozet(t)}${(t.es_adlar || []).length ? `<div class="kt-es">= ${esc(t.es_adlar.join(", "))}</div>` : ""}</td>
        <td class="kt-g">${esc(TIP[t.grup] || t.grup)}</td>
        <td class="kt-klon">${esc(t.klon || "")}</td>
        <td>${esc(t.kontrol || "")}</td>
        <td class="kt-acik">${esc(t.aciklama || "")}</td>
        <td>${ktDurumHTML(t)}</td></tr>`).join("")
    + `</tbody></table>`;
  ktBirBarCiz();
}
function ktBirBarCiz() {
  const bar = $("#ktBirBar"); if (!bar) return;
  bar.classList.toggle("hidden", !ktSecili.length);
  if (!ktSecili.length) return;
  const adlar = ktSecili.map((id) => (ktTest(id) || {}).ad).filter(Boolean);
  const ozet = adlar.length <= 3 ? `<b>${adlar.map(esc).join("</b> + <b>")}</b>` : `<b>${adlar.length} test</b> seçili`;
  const gruplar = GROUPS.filter(([k]) => k !== "diger");
  bar.innerHTML = `<span>${ozet}${!KV3 && ktSecili.length < 2 ? " — birleştirmek için bir test daha seçin" : ""}</span>
    <span class="grow"></span>
    <button type="button" class="btn-ghost btn-sm" data-kt-temizle>Seçimi temizle</button>
    ${KV3 ? `<span class="kt-tasi"><select class="finput" id="ktTasiGrup" aria-label="Taşınacak grup">${gruplar.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("")}</select><button type="button" class="btn-ghost btn-sm" data-kt-tasi>Gruba taşı…</button></span>` : ""}
    <button type="button" class="btn-primary btn-sm" data-kt-birlestir ${ktSecili.length === 2 ? "" : "disabled"} title="${ktSecili.length === 2 ? "" : "Birleştirmek için tam iki test seçin"}">Birleştir…</button>`;
}

// ---- Gruba taşı (bir ya da daha çok test; KV3) ----
// Test grubu değişince o testin TÜM istem kalemleri (tamamlanmışlar dahil)
// yeni gruba geçer (veritabanı tetikleyicisi) — ekip görünümleri ve
// istatistik buna göre değişir; İHK dışına çıkan kırmızı kromojen DAB olur.
async function ktGrubaTasi(ids, hedef) {
  const testler = ids.map(ktTest).filter((t) => t && !t.birlesti_id && t.grup !== hedef);
  if (!testler.length) { toast(`Seçili testler zaten ${TIP[hedef] || hedef} grubunda`, true); return; }
  // Hedef grupta aynı ad/eş ad varsa taşınamaz → birleştirme önerilir.
  const cakisan = testler.map((t) => ({ t, var_: ktAyniAdHedefte(t, hedef) })).filter((x) => x.var_);
  if (cakisan.length) {
    const c = cakisan[0];
    const ok = await onayPenceresi({
      baslik: "Hedef grupta aynı test var",
      aciklama: `${TIP[hedef] || hedef} grubunda “${c.var_.ad}” zaten var. “${c.t.ad}” taşınamaz; ikisi aynı testse birleştirin.${cakisan.length > 1 ? ` (${cakisan.length} testte çakışma var.)` : ""}`,
      onayMetni: "Birleştir…",
    });
    if (ok) birlestirPenceresi(c.var_.id, c.t.id, null, hedef);
    return;
  }
  let kalem = 0;
  try {
    const say = await Promise.all(testler.map((t) => Api.testSil(t.id, true).then((o) => Number((o.kullanim || {}).istem_kalemleri) || 0).catch(() => 0)));
    kalem = say.reduce((a, b) => a + b, 0);
  } catch (e) { /* sayı yoksa da sorulur */ }
  const ok = await onayPenceresi({
    baslik: `${testler.length} test ${TIP[hedef] || hedef} grubuna taşınsın mı?`,
    aciklama: `Bu testlerin TÜM istem kalemleri (${kalem} kalem, tamamlanmışlar dahil) yeni gruba geçer; ekip görünümleri ve istatistikler buna göre değişir.${hedef !== "ihc" ? " Kırmızı kromojenli kalemler DAB olur." : ""}`,
    liste: testler.map((t) => `${t.ad} (${TIP[t.grup] || t.grup} → ${TIP[hedef] || hedef})`),
    onayMetni: "Taşı", tekSutun: true,
  });
  if (!ok) return;
  let basarili = 0;
  for (const t of testler) {
    try {
      await Api.katalogKaydet({ ...t, grup: hedef, grupDegistir: true });
      basarili++;
    } catch (e) { toast(`${t.ad}: ${katalogHata(e, "taşınamadı")}`, true); }
  }
  ktSecili = [];
  await katalogYukle();
  if (currentPage === "test-katalogu") katalogListeCiz();
  if (basarili) toast(`${basarili} test ${TIP[hedef] || hedef} grubuna taşındı · ${kalem} istem kalemi yeni grupta`);
}
// Hedef grupta aynı adlı (ya da eş adlı) başka bir test.
function ktAyniAdHedefte(t, hedef) {
  const adlar = [t.ad, ...(t.es_adlar || [])].map(testAnahtar);
  return KATALOG.find((x) => x.id !== t.id && x.grup === hedef && !x.birlesti_id
    && [x.ad, ...(x.es_adlar || [])].some((y) => adlar.includes(testAnahtar(y)))) || null;
}

// ---- Test bilgisi (herkes) + geçmiş ----
const KT_ALAN = { hizmet_disi: "Faturalama", adet_sorulur: "Adet", eklendi: "Eklendi", ad: "Ad", klon: "Klon", kontrol: "Kontrol", aciklama: "Açıklama", es_adlar: "Eş adlar", aktif: "Durum", grup: "Grup", birlestirme: "Birleştirme", stok: "Stok", grup_kalem: "İstem kalemleri", eslestirme: "Eski kayıt eşleştirme", geri_yuklendi: "Geri yüklendi" };
function ktLogDeger(alan, v) {
  if (v === null || v === undefined || v === "") return "boş";
  if (alan === "aktif") return v === "true" || v === true ? "Aktif" : v === "false" || v === false ? "Gizli" : String(v);
  if (alan === "grup") return TIP[v] || v;
  if (alan === "es_adlar") return String(v).replace(/^\{|\}$/g, "").replace(/"/g, "").split(",").filter(Boolean).join(", ") || "boş";
  return String(v);
}
function ktLogSatir(x) {
  const kim = x.kim ? ` · ${esc(x.kim)}` : "";
  const zaman = `<span class="kt-gz">${x.created_at ? kisaTarih(x.created_at) : ""}${kim}</span>`;
  if (x.alan === "eklendi") return `<li><b>Eklendi</b> ${esc(x.yeni || "")}${zaman}</li>`;
  if (x.alan === "birlestirme") return `<li><b>Birleştirme</b> “${esc(x.eski || "")}” → “${esc(x.yeni || "")}”${zaman}</li>`;
  if (x.alan === "grup_kalem" || x.alan === "eslestirme" || x.alan === "geri_yuklendi") return `<li><b>${esc(KT_ALAN[x.alan])}</b> ${esc(x.yeni || "")}${zaman}</li>`;
  return `<li><b>${esc(KT_ALAN[x.alan] || x.alan)}</b> <span class="kt-eski">${esc(ktLogDeger(x.alan, x.eski))}</span> → ${esc(ktLogDeger(x.alan, x.yeni))}${zaman}</li>`;
}
async function ktGecmisYukle(id) {
  const el = $("#ktGecmis"); if (!el) return;
  if (!KATALOG_YENI) { el.textContent = "Geçmiş kaydı için yetki_katalog_sema.sql çalıştırılmalı."; return; }
  let l;
  try { l = await Api.katalogLog(id); } catch (e) { el.textContent = "Geçmiş okunamadı."; return; }
  const el2 = $("#ktGecmis");
  if (!el2 || el2.dataset.id !== id) return;
  el2.innerHTML = (l || []).length ? `<ul>${l.map(ktLogSatir).join("")}</ul>` : "Kayıtlı değişiklik yok.";
}
function ktDetay(id) {
  const t = ktTest(id); if (!t) return;
  const duz = ktDuzenler();
  const satir = (b, v) => `<div class="m-sec"><p class="m-label">${b}</p><div class="kt-v${v ? "" : " bos"}">${v ? esc(v) : "—"}</div></div>`;
  const kalan = t.birlesti_id ? ktTest(t.birlesti_id) : null;
  const stokYokMu = KV3 && t.stok === "yok";
  $("#rail").innerHTML = `
    <div class="rail-head"><h2>Test Bilgisi</h2><button class="rx" id="ktKapat" aria-label="Kapat">×</button></div>
    <div class="rail-body">
      <div class="m-sec"><div class="kt-baslik">${esc(t.ad)} ${yeniRozet(t)}${ktDurumHTML(t)}</div><div class="kt-grupad">${esc(TIP[t.grup] || t.grup)}</div>
        ${t.birlesti_id ? `<div class="kt-not">Bu test “${esc(kalan ? kalan.ad : "başka bir test")}” ile birleştirildi; adı onun eş adıdır.</div>` : ""}
        ${stokYokMu ? `<div class="kt-stok-not">⚠ Stokta yok${t.stok_yok_baslangic ? ` — ${esc(kisaTarih(t.stok_yok_baslangic))}'den beri` : ""}${t.stok_aciklama ? `<br>${esc(t.stok_aciklama)}` : ""}</div>` : ""}</div>
      ${satir("Açıklama / kullanım", t.aciklama)}
      ${satir("Klon", t.klon)}
      ${satir("Kontrol", t.kontrol)}
      ${satir("Eş adlar", (t.es_adlar || []).join(", "))}
      ${t.created_at ? satir("Kataloğa eklendi", new Date(t.created_at).getTime() <= Date.parse("2026-01-01T00:00:00+03:00") ? "Başlangıç kataloğu" : formatDateFull(t.created_at)) : ""}
      ${duz && KV3 && !t.birlesti_id ? `<div class="m-sec kt-islemler"><p class="m-label">Stok ve kayıt</p>
        ${stokYokMu ? `<button type="button" class="btn-primary btn-sm" id="ktGeldiBtn">✓ Geldi — tekrar mevcut</button>`
          : `<button type="button" class="btn-ghost btn-sm kt-tukendi" id="ktTukendiBtn">Tükendi / temin edilemiyor…</button>`}
        <button type="button" class="btn-ghost btn-sm kt-sil" id="ktSilBtn">Sil…</button></div>` : ""}
      <div class="m-sec"><p class="m-label">Geçmiş</p><div class="kt-gecmis" id="ktGecmis" data-id="${t.id}">Yükleniyor…</div></div>
    </div>
    <div class="rail-foot">
      ${duz && !t.birlesti_id
        ? `<button class="btn-danger" id="ktAktifBtn">${t.aktif !== false ? "Gizle" : "Geri getir"}</button><button class="btn-primary" id="ktDuzBtn">Düzenle</button>`
        : `<button class="btn-ghost" id="ktKapat2">Kapat</button>`}
    </div>`;
  $("#ktKapat").onclick = showEmpty;
  if ($("#ktKapat2")) $("#ktKapat2").onclick = showEmpty;
  if ($("#ktDuzBtn")) $("#ktDuzBtn").onclick = () => ktForm(t);
  if ($("#ktAktifBtn")) $("#ktAktifBtn").onclick = () => ktGizle(t, t.aktif === false);
  if ($("#ktTukendiBtn")) $("#ktTukendiBtn").onclick = () => ktStok(t, true);
  if ($("#ktGeldiBtn")) $("#ktGeldiBtn").onclick = () => ktStok(t, false);
  if ($("#ktSilBtn")) $("#ktSilBtn").onclick = () => ktSil(t);
  ktGecmisYukle(t.id);
}
// Gizle (pasif) / geri getir — eski kayıtlar korunur.
async function ktGizle(t, geriGetir) {
  const b = $("#ktAktifBtn"); if (b) b.disabled = true;
  try {
    if (KATALOG_YENI) await Api.katalogAktif(t.id, geriGetir); else await Api.setTestKatalogAktif(t.id, geriGetir);
    toast(geriGetir ? "Test geri getirildi" : "Test gizlendi — yeni istemlerde görünmez, eski kayıtlar korunur");
    await katalogYukle();
    if (currentPage === "test-katalogu") { katalogListeCiz(); ktDetay(t.id); }
  } catch (e) {
    toast(katalogHata(e, "Güncellenemedi"), true);
    const b2 = $("#ktAktifBtn"); if (b2) b2.disabled = false;
  }
}
// Stok: Tükendi → kısa açıklama sorulur, KRİTİK duyuru açılır (herkese
// bildirim). Geldi → duyuru çözülür, "✓ X tekrar mevcut" bilgisi + bildirim.
async function ktStok(t, yok) {
  let aciklama = null;
  if (yok) {
    const v = await formPenceresi({
      baslik: `${t.ad} — tükendi / temin edilemiyor`,
      aciklama: "Herkese kritik duyuru gider: “⚠ " + t.ad + " tükendi — açıklama”. İstek Ver'de test “Stokta yok” görünür; seçen onay verir.",
      alanlar: [{ ad: "aciklama", etiket: "Kısa açıklama", tip: "textarea", zorunlu: true, yer: "ör. firmadan bekleniyor, tahmini 2 hafta", uzunluk: 300 }],
      onayMetni: "Tükendi olarak işaretle",
    });
    if (!v) return;
    aciklama = v.aciklama;
  } else {
    const ok = await onayPenceresi({
      baslik: `${t.ad} geldi mi?`,
      aciklama: "Kritik duyuru çözülür; herkese “✓ " + t.ad + " tekrar mevcut” bildirimi gider. Bekleyen kalemi olanlara ayrıca haber verilir.",
      onayMetni: "Geldi",
    });
    if (!ok) return;
  }
  try {
    await Api.katalogStok(t.id, yok, aciklama);
    toast(yok ? `${t.ad}: stokta yok — kritik duyuru yayınlandı` : `${t.ad}: tekrar mevcut — duyuru çözüldü`);
    await katalogYukle();
    if (typeof duyuruCanli === "function") duyuruCanli({ t: "duyurular" });
    if (currentPage === "test-katalogu") { katalogListeCiz(); ktDetay(t.id); }
  } catch (e) {
    toast(katalogHata(e, "Stok güncellenemedi"), true);
  }
}
// Sil: kullanılmamış → kalıcı silme (onay + kayıt, geri yüklenebilir);
// kullanılmış → kullanım sayıları + "Başka testle birleştir" ya da "Gizle".
async function ktSil(t) {
  let o;
  try { o = await Api.testSil(t.id, true); } catch (e) { toast(katalogHata(e, "Kullanım bilgisi alınamadı"), true); return; }
  const k = o.kullanim || {};
  if (o.silinebilir) {
    const ok = await onayPenceresi({
      baslik: `${t.ad} kalıcı olarak silinsin mi?`,
      aciklama: `Bu test hiç kullanılmamış${Number(k.duyurular) ? ` (${k.duyurular} duyurudan bağı kalkar)` : ""}. Tüm alanları (ad, grup, klon, kontrol, açıklama, eş adlar) silinenler kaydında saklanır; “Silinen testler”den geri yüklenebilir.`,
      onayMetni: "Sil",
    });
    if (!ok) return;
    try {
      await Api.testSil(t.id, false);
      toast(`${t.ad} silindi — Silinen testler'den geri yüklenebilir`);
      await katalogYukle();
      showEmpty();
      if (currentPage === "test-katalogu") katalogListeCiz();
    } catch (e) { toast(katalogHata(e, "Silinemedi"), true); }
    return;
  }
  const say = [["istem_kalemleri", "istem kalemi"], ["sablon_kalemleri", "şablon kalemi"], ["istek_seti_kalemleri", "set kalemi"], ["duyurular", "duyuru"]]
    .filter(([a]) => Number(k[a])).map(([a, l]) => `${k[a]} ${l}`);
  const ov = document.createElement("div");
  ov.className = "onay-ov";
  ov.innerHTML = `<div class="onay-kutu" role="dialog" aria-modal="true" aria-labelledby="silBaslik">
      <h3 id="silBaslik">${esc(t.ad)} kullanılmış — silinemez</h3>
      <p class="onay-aciklama">Kullanım: <b>${esc(say.join(", "))}</b>. Eski kayıtlar bozulmasın diye silinmez. Aynı testin başka bir kaydı varsa birleştirin; artık istenmeyecekse gizleyin (eski kayıtlar korunur, istendiğinde geri getirilir).</p>
      <label class="fp-alan"><span>Birleştirilecek test</span><select class="finput" id="silHedef"><option value="">— seçin —</option>${KATALOG.filter((x) => x.id !== t.id && !x.birlesti_id).sort((a, b) => trSirala(a.ad, b.ad)).map((x) => `<option value="${x.id}">${esc(x.ad)}${x.klon ? ` (${esc(x.klon)})` : ""} — ${esc(TIP[x.grup] || x.grup)}</option>`).join("")}</select></label>
      <div class="onay-btns"><button type="button" class="btn-ghost" data-sil="0">Vazgeç</button><button type="button" class="btn-ghost" data-sil="gizle">Gizle</button><button type="button" class="btn-primary" data-sil="bir">Başka testle birleştir…</button></div>
    </div>`;
  const kapat = () => { document.removeEventListener("keydown", tus, true); ov.remove(); };
  const tus = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); kapat(); } };
  ov.addEventListener("click", (e) => {
    if (e.target === ov) { kapat(); return; }
    const b = e.target.closest("[data-sil]"); if (!b) return;
    if (b.dataset.sil === "0") { kapat(); return; }
    if (b.dataset.sil === "gizle") { kapat(); ktGizle(t, false); return; }
    const hedef = ov.querySelector("#silHedef").value;
    if (!hedef) { toast("Birleştirilecek testi seçin", true); return; }
    kapat();
    birlestirPenceresi(hedef, t.id);
  });
  document.addEventListener("keydown", tus, true);
  document.body.appendChild(ov);
}

// ---- Ekle / düzenle (katalog düzenle yetkisi) ----
function ktForm(existing, onDeger = null, kaydedilince = null) {
  if (!ktDuzenler()) return;
  const ops = `<span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">`;
  const d = onDeger || {};
  const grup = existing ? existing.grup : (d.grup || ktGrup || (GROUPS[0] && GROUPS[0][0]) || "");
  const grupSecilir = !existing || KV3; // SQL sonrası grup değiştirilebilir (kalemler taşınır)
  const gruplar = GROUPS.some(([k]) => k === grup) ? GROUPS : [...GROUPS, [grup, TIP[grup] || grup]];
  $("#rail").innerHTML = `
    <div class="rail-head"><h2>${existing ? "Testi Düzenle" : "Yeni Test"}</h2><button class="rx" id="ktFKapat" aria-label="Kapat">×</button></div>
    <div class="rail-body">
      <div class="m-sec"><p class="m-label">Grup${existing && KV3 ? ` ${ops}— değişirse bu testin tüm istem kalemleri yeni gruba taşınır</span>` : ""}</p>${!grupSecilir
        ? `<div class="v" style="font-size:13px">${esc(TIP[grup] || grup)}</div>`
        : `<select class="finput" id="tkGrupSec">${gruplar.map(([k, l]) => `<option value="${esc(k)}" ${k === grup ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`}</div>
      <div class="m-sec"><p class="m-label">Ad ${ops}— farklı klon ayrı test ise parantezle: “Ki-67 (MIB-1)”</span></p><input class="finput" id="tkAd" value="${esc(existing ? existing.ad : d.ad || "")}" placeholder="ör. ER"></div>
      <div class="m-sec"><p class="m-label">Klon ${ops}— opsiyonel</span></p><input class="finput" id="tkKlon" value="${esc(existing ? existing.klon || "" : d.klon || "")}" placeholder="ör. SP1"></div>
      <div class="m-sec"><p class="m-label">Kontrol ${ops}— opsiyonel, iş listesinde test adının yanında görünür</span></p><input class="finput" id="tkKontrol" maxlength="120" value="${esc(existing ? existing.kontrol || "" : d.kontrol || "")}" placeholder="ör. Tonsil"></div>
      ${KATALOG_YENI ? `
      <div class="m-sec"><p class="m-label">Açıklama / kullanım ${ops}— opsiyonel; katalogda ve İstek Ver'deki (i) balonunda görünür</span></p><textarea class="finput" id="tkAciklama" rows="3" maxlength="1000" placeholder="ör. Meme karsinomunda hormon reseptörü değerlendirmesi">${esc(existing ? existing.aciklama || "" : d.aciklama || "")}</textarea></div>
      <div class="m-sec"><p class="m-label">Eş adlar ${ops}— her satıra bir ad; aramada ve tekrar kontrolünde kullanılır</span></p><textarea class="finput" id="tkEsAd" rows="3" placeholder="ör. Östrojen reseptörü">${esc(existing ? (existing.es_adlar || []).join("\n") : (d.es_adlar || []).join("\n"))}</textarea></div>` : ""}
      ${KATALOG.some((x) => "hizmet_disi" in x) ? `<div class="m-sec kt-kutular">
        <label class="ilsk-anahtar"><input type="checkbox" id="tkHizmetDisi" ${(existing ? existing.hizmet_disi : d.hizmet_disi) ? "checked" : ""}> Hizmet/faturalama dışı ${ops}— Hizmetler'de görünmez, faturalanmaz</span></label>
        <label class="ilsk-anahtar"><input type="checkbox" id="tkAdetSorulur" ${(existing ? existing.adet_sorulur : d.adet_sorulur) ? "checked" : ""}> Adet sorulur ${ops}— İstek Ver'de adet kutusu (1–20)</span></label></div>` : ""}
      ${existing ? `<div class="m-sec"><p class="m-label">Sıra ${ops}— İstek Ver'deki varsayılan sıra</span></p><input class="finput" id="tkSira" type="number" value="${existing.sira ?? 0}"></div>` : ""}
    </div>
    <div class="rail-foot">
      <button class="btn-ghost" id="ktFIptal">İptal</button>
      <button class="btn-primary" id="saveTk">Kaydet</button>
    </div>`;
  const kapat = () => (existing ? ktDetay(existing.id) : showEmpty());
  $("#ktFKapat").onclick = showEmpty;
  $("#ktFIptal").onclick = kapat;
  $("#saveTk").onclick = async () => {
    const ad = $("#tkAd").value.trim().replace(/\s+/g, " ");
    if (!ad) { toast("Ad girin", true); return; }
    const g = grupSecilir ? $("#tkGrupSec").value : existing.grup;
    if (!g) { toast("Grup seçin", true); return; }
    const klon = $("#tkKlon").value.trim();
    const kontrol = $("#tkKontrol").value.trim().replace(/\s+/g, " ");
    const sira = existing ? Number($("#tkSira").value) || 0 : undefined;
    const grupDegisti = Boolean(existing && g !== existing.grup);
    const es_adlar = KATALOG_YENI ? $("#tkEsAd").value.split("\n").map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean) : [];
    if (grupDegisti) {
      // Yeni grupta aynı test varsa: kaydetmek yerine birleştirme önerilir.
      const ayni = ktAyniAdHedefte({ ...existing, ad, es_adlar }, g);
      if (ayni) {
        const ok = await onayPenceresi({ baslik: "Yeni grupta aynı test var", aciklama: `${TIP[g] || g} grubunda “${ayni.ad}” zaten var. İkisi aynı testse birleştirin.`, onayMetni: "Birleştir…" });
        if (ok) birlestirPenceresi(ayni.id, existing.id, null, g);
        return;
      }
      let n = 0;
      try { n = Number(((await Api.testSil(existing.id, true)).kullanim || {}).istem_kalemleri) || 0; } catch (e) { /* sayı yok */ }
      const ok = await onayPenceresi({
        baslik: `Grup değişiyor: ${TIP[existing.grup] || existing.grup} → ${TIP[g] || g}`,
        aciklama: `Bu testin ${n} istem kalemi (tamamlanmışlar dahil) yeni gruba taşınacak; ekip görünümleri ve istatistikler buna göre değişir.${g !== "ihc" ? " Kırmızı kromojenli kalemler DAB olur." : ""}`,
        onayMetni: "Kaydet ve taşı",
      });
      if (!ok) return;
    }
    $("#saveTk").disabled = true;
    try {
      let id = existing && existing.id;
      if (KATALOG_YENI) {
        const ek = $("#tkHizmetDisi") ? { hizmet_disi: $("#tkHizmetDisi").checked, adet_sorulur: $("#tkAdetSorulur").checked } : {};
        const r = await Api.katalogKaydet({ id, grup: g, ad, klon, kontrol, aciklama: $("#tkAciklama").value.trim(), es_adlar, sira, grupDegistir: grupDegisti, ...ek });
        id = id || (r && r.id);
      } else if (existing) await Api.updateTestKatalogEntry(existing.id, { ad, klon, kontrol, sira });
      else await Api.createTestKatalogEntry({ grup: g, ad, klon, kontrol, sira: 0 });
      toast(existing ? (grupDegisti ? `Test güncellendi — istem kalemleri ${TIP[g] || g} grubuna taşındı` : "Test güncellendi") : "Test eklendi");
      await katalogYukle();
      if (kaydedilince) { await kaydedilince(id); return; }
      if (currentPage !== "test-katalogu") return;
      katalogListeCiz();
      if (id && ktTest(id)) ktDetay(id); else showEmpty();
    } catch (e) {
      // Yeni grupta tekrar (23505): birleştirme öner.
      const ayni = grupDegisti && e && e.code === "23505" ? ktAyniAdHedefte({ ...existing, ad, es_adlar }, g) : null;
      if (ayni) {
        if (await onayPenceresi({ baslik: "Yeni grupta aynı test var", aciklama: katalogHata(e, "Bu test zaten var"), onayMetni: "Birleştir…" })) birlestirPenceresi(ayni.id, existing.id, null, g);
      } else toast(katalogHata(e, "Kaydedilemedi"), true);
    } finally {
      const btn = $("#saveTk"); if (btn) btn.disabled = false;
    }
  };
}

// ================================================================
// EKLEME TALEPLERİ (KV3) — İstek Ver'de "Kataloğa eklenmesini iste".
// Yetkili: Ekle (form ön dolu) · Var: X (talep edilen ad X'in eş adı olur) ·
// Reddet. Talep edene bildirim gider (push + ekranda).
// ================================================================
const TALEP_DURUM = { bekliyor: "Bekliyor", eklendi: "Eklendi", var: "Katalogda var", reddedildi: "Reddedildi" };
async function renderTalepler() {
  if (!ktDuzenler() || !KV3) return;
  showEmpty();
  $("#mainView").innerHTML = `
    <div class="page-head"><button class="btn-ghost btn-sm" id="tlGeri">← Test Kataloğu</button><h1>Ekleme talepleri</h1><div class="spacer"></div></div>
    <div class="kk-wrap" id="tlWrap"><div class="empty"><div class="t">Yükleniyor…</div></div></div>`;
  $("#tlGeri").onclick = renderTestKatalogPage;
  let l;
  try { l = await Api.katalogTalepleri(); } catch (e) { $("#tlWrap").innerHTML = `<div class="empty"><div class="t">Talepler okunamadı</div></div>`; return; }
  TALEPLER = l;
  talepSayisiTazele();
  const bek = l.filter((t) => t.durum === "bekliyor"), biten = l.filter((t) => t.durum !== "bekliyor").slice(0, 50);
  const kisiAd = (u) => (u ? esc(u.kisaltma || u.ad || "") : "—");
  const oneri = (t) => { const m = testAra(KATALOG.filter((x) => !x.birlesti_id), aramaNorm(t.ad))[0]; return m ? m.t : null; };
  $("#tlWrap").innerHTML = `
    <p class="kk-acik">İstek Ver'de katalogda bulunamayan testler için gönderilen talepler. <b>Ekle</b>: form ön dolu açılır; <b>Var</b>: talep edilen ad seçilen testin eş adı olur; <b>Reddet</b>: kısa gerekçe. Talep edene bildirim gider.</p>
    ${bek.length ? `<div class="kk-kaydir"><table class="kk-tablo tl-tablo"><thead><tr><th>Test adı</th><th>Not</th><th>İsteyen</th><th>Tarih</th><th></th></tr></thead><tbody>
      ${bek.map((t) => { const o = oneri(t); return `<tr data-talep="${t.id}"><td><b>${esc(t.ad)}</b>${t.grup ? `<div class="kt-es">${esc(TIP[t.grup] || t.grup)}</div>` : ""}</td><td>${esc(t.notu || "")}</td><td>${kisiAd(t.isteyen)}</td><td>${kisaTarih(t.created_at)}</td>
        <td class="ot-aks"><button type="button" class="btn-primary btn-sm" data-tl="ekle">Ekle…</button><button type="button" class="btn-ghost btn-sm" data-tl="var" ${o ? `data-oneri="${o.id}"` : ""}>${o ? `Var: ${esc(o.ad)}` : "Var…"}</button><button type="button" class="btn-ghost btn-sm" data-tl="red">Reddet…</button></td></tr>`; }).join("")}
      </tbody></table></div>` : `<div class="empty"><div class="t">Bekleyen talep yok</div></div>`}
    ${biten.length ? `<p class="m-label" style="margin-top:20px">Sonuçlananlar</p><div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th>Test adı</th><th>Sonuç</th><th>İsteyen</th><th>Karar</th></tr></thead><tbody>
      ${biten.map((t) => `<tr><td>${esc(t.ad)}</td><td>${esc(TALEP_DURUM[t.durum] || t.durum)}${t.sonuc_test_id && ktTest(t.sonuc_test_id) ? `: ${esc(ktTest(t.sonuc_test_id).ad)}` : ""}${t.cevap ? ` — ${esc(t.cevap)}` : ""}</td><td>${kisiAd(t.isteyen)}</td><td>${kisiAd(t.karar_veren)} · ${t.karar_at ? kisaTarih(t.karar_at) : ""}</td></tr>`).join("")}
      </tbody></table></div>` : ""}`;
  $("#tlWrap").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-tl]"); if (!b) return;
    const t = l.find((x) => x.id === b.closest("tr").dataset.talep); if (!t) return;
    const karar = async (k, testId, cevap) => {
      try {
        await Api.katalogTalepKarar(t.id, k, testId, cevap);
        toast(k === "eklendi" ? `“${t.ad}” eklendi — talep edene bildirildi` : k === "var" ? "Eş ad eklendi — talep edene bildirildi" : "Talep reddedildi — talep edene bildirildi");
        await katalogYukle();
        renderTalepler();
      } catch (x) { toast(katalogHata(x, "Kaydedilemedi"), true); }
    };
    if (b.dataset.tl === "ekle") {
      ktForm(null, { ad: t.ad, grup: t.grup && t.grup !== "diger" ? t.grup : "", aciklama: "" }, async (id) => { if (id) await karar("eklendi", id, null); });
    } else if (b.dataset.tl === "var") {
      const v = await formPenceresi({
        baslik: `“${t.ad}” katalogda var`,
        aciklama: "Seçilen testin eş adı olarak eklenir; bundan sonra aramada bulunur.",
        alanlar: [
          { ad: "test", etiket: "Test", tip: "select", deger: b.dataset.oneri || "", zorunlu: true,
            secenekler: [["", "— seçin —"], ...KATALOG.filter((x) => !x.birlesti_id && x.aktif !== false).sort((a, c) => trSirala(a.ad, c.ad)).map((x) => [x.id, `${x.ad}${x.klon ? ` (${x.klon})` : ""} — ${TIP[x.grup] || x.grup}`])] },
          { ad: "cevap", etiket: "Not (opsiyonel)" },
        ],
        onayMetni: "Kaydet",
      });
      if (v) karar("var", v.test, v.cevap || null);
    } else {
      const v = await formPenceresi({ baslik: `“${t.ad}” talebi reddedilsin mi?`, alanlar: [{ ad: "cevap", etiket: "Kısa gerekçe", tip: "textarea", zorunlu: true }], onayMetni: "Reddet" });
      if (v) karar("reddedildi", null, v.cevap);
    }
  });
}

// ================================================================
// EŞLEŞMEMİŞ ESKİ KAYITLAR (KV3) — SQL öncesi serbest metinle girilmiş
// istem / şablon / set kalemleri. Aynı metin (büyük/küçük harf, Türkçe harf,
// boşluk farkı yok sayılarak) tek satır; en sık geçen en üstte. Öneri güveni:
// tam eşleşme / eş ad / benzer yazım. Tam ve eş ad önerileri hazır seçili;
// benzer yazım önerisi seçili gelmez (onay gerekir). Bağlanınca kalem test_id
// alır, serbest metin (ozel_test) saklanır, grubu testin grubu olur.
// ================================================================
let eskiListe = [], eskiSecim = new Map(); // anahtar → test_id
async function renderEskiKayitlar() {
  if (!ktDuzenler() || !KV3) return;
  showEmpty();
  $("#mainView").innerHTML = `
    <div class="page-head"><button class="btn-ghost btn-sm" id="esGeri">← Test Kataloğu</button><h1>Eşleşmemiş eski kayıtlar</h1><div class="spacer"></div></div>
    <div class="kk-wrap" id="esWrap"><div class="empty"><div class="t">Yükleniyor…</div></div></div>`;
  $("#esGeri").onclick = renderTestKatalogPage;
  try { eskiListe = await Api.eskiSerbestListesi(); } catch (e) { $("#esWrap").innerHTML = `<div class="empty"><div class="t">${esc(katalogHata(e, "Liste okunamadı"))}</div></div>`; return; }
  eskiSecim = new Map();
  const aktifler = KATALOG.filter((t) => !t.birlesti_id);
  eskiListe.forEach((x) => {
    const a = testAnahtar(x.metin);
    let t = aktifler.find((k) => testAnahtar(k.ad) === a), guven = "tam";
    if (!t) { t = aktifler.find((k) => (k.es_adlar || []).some((e) => testAnahtar(e) === a)); guven = "es"; }
    if (!t) { const m = testAra(aktifler, aramaNorm(x.metin)).find((m2) => m2.tur === "benzer" || m2.tur === "ad"); t = m ? m.t : null; guven = "benzer"; }
    // Kelime kelime: "Grocot boyası" → "Grocot" ≈ Grocott (GMS'in eş adı). Her zaman onay ister.
    if (!t) {
      const kelimeler = String(x.metin).split(/\s+/).map(aramaNorm).filter((k) => k.length >= 3);
      for (const k of kelimeler) {
        const m = testAra(aktifler, k).find((m2) => m2.tur !== "klon" && (m2.tur === "benzer" || aramaNorm(m2.es || m2.t.ad).length <= k.length + 2));
        if (m) { t = m.t; break; }
      }
      guven = "benzer";
    }
    x.oneri = t ? t.id : null;
    x.guven = t ? guven : null;
    if (t && guven !== "benzer") eskiSecim.set(x.anahtar, t.id);
  });
  eskiCiz();
}
const GUVEN = { tam: ["Tam eşleşme", "g-tam"], es: ["Eş ad", "g-es"], benzer: ["Benzer yazım — onay gerekir", "g-benzer"] };
function eskiCiz() {
  const w = $("#esWrap"); if (!w) return;
  const secenek = (sec) => `<option value="">— test seçin —</option>` + KATALOG.filter((t) => !t.birlesti_id).sort((a, b) => trSirala(a.ad, b.ad))
    .map((t) => `<option value="${t.id}" ${t.id === sec ? "selected" : ""}>${esc(t.ad)}${t.klon ? ` (${esc(t.klon)})` : ""} — ${esc(TIP[t.grup] || t.grup)}${t.aktif === false ? " · gizli" : ""}</option>`).join("");
  const toplam = (x) => Number(x.istem || 0) + Number(x.sablon || 0) + Number(x.set || 0);
  w.innerHTML = `
    <p class="kk-acik">Katalog dışı (serbest metin) girilmiş eski kalemler — en sık geçen en üstte. Bir teste bağlayın ya da yeni test olarak ekleyin. <b>Tam eşleşme</b> ve <b>eş ad</b> önerileri seçili gelir; <b>benzer yazım</b> önerisi seçili gelmez, kontrol edip işaretleyin. Bağlanan kalemin grubu testin grubu olur; yazılan metin saklanır.</p>
    ${eskiListe.length ? `<div class="es-ust"><span>${eskiListe.length} farklı metin · ${eskiListe.reduce((n, x) => n + toplam(x), 0)} kalem</span><span class="grow"></span><button type="button" class="btn-primary btn-sm" id="esBagla" disabled>Seçilenleri bağla</button></div>
    <div class="kk-kaydir"><table class="kk-tablo es-tablo"><thead><tr><th class="kt-sec"></th><th>Yazılan metin</th><th>Adet</th><th>Öneri</th><th>Bağlanacak test</th><th></th></tr></thead><tbody>
      ${eskiListe.map((x) => `<tr data-es="${esc(x.anahtar)}">
        <td class="kt-sec"><input type="checkbox" data-es-sec ${eskiSecim.has(x.anahtar) ? "checked" : ""} aria-label="${esc(x.metin)} — bağla"></td>
        <td><b>${esc(x.metin)}</b>${(x.gruplar || []).length ? `<div class="kt-es">${esc(x.gruplar.map((g) => TIP[g] || g).join(", "))}</div>` : ""}</td>
        <td class="es-adet"><b>${toplam(x)}</b><div class="kt-es">${[x.istem ? `${x.istem} istem` : "", x.sablon ? `${x.sablon} şablon` : "", x.set ? `${x.set} set` : ""].filter(Boolean).join(" · ")}</div></td>
        <td>${x.guven ? `<span class="es-guven ${GUVEN[x.guven][1]}">${GUVEN[x.guven][0]}</span>` : `<span class="kt-es">öneri yok</span>`}</td>
        <td><select class="finput" data-es-test>${secenek(eskiSecim.get(x.anahtar) || x.oneri)}</select></td>
        <td><button type="button" class="btn-ghost btn-sm" data-es-yeni>Yeni test olarak ekle…</button></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty"><div class="t">Eşleşmemiş eski kayıt yok</div><div class="d">Tüm kalemler katalog testlerine bağlı.</div></div>`}`;
  const btnGuncelle = () => { const b = $("#esBagla"); if (b) { b.disabled = !eskiSecim.size; b.textContent = eskiSecim.size ? `Seçilenleri bağla (${eskiSecim.size})` : "Seçilenleri bağla"; } };
  btnGuncelle();
  w.onchange = (e) => {
    const tr = e.target.closest("tr[data-es]"); if (!tr) return;
    const an = tr.dataset.es, sel = tr.querySelector("[data-es-test]"), cb = tr.querySelector("[data-es-sec]");
    if (e.target.matches("[data-es-test]")) { cb.checked = Boolean(sel.value); }
    if (cb.checked && sel.value) eskiSecim.set(an, sel.value);
    else { eskiSecim.delete(an); if (cb.checked && !sel.value) { cb.checked = false; toast("Önce bağlanacak testi seçin", true); } }
    btnGuncelle();
  };
  w.onclick = async (e) => {
    if (e.target.closest("#esBagla")) { eskiBagla(); return; }
    const y = e.target.closest("[data-es-yeni]"); if (!y) return;
    const x = eskiListe.find((z) => z.anahtar === y.closest("tr").dataset.es); if (!x) return;
    const g = (x.gruplar || []).find((k) => k !== "diger") || "";
    ktForm(null, { ad: x.metin, grup: g }, async (id) => {
      if (!id) return;
      eskiSecim = new Map([[x.anahtar, id]]);
      await eskiBagla(true);
    });
  };
}
async function eskiBagla(sorma = false) {
  const l = [...eskiSecim].map(([anahtar, test_id]) => ({ anahtar, test_id }));
  if (!l.length) return;
  const satir = l.map(({ anahtar, test_id }) => { const x = eskiListe.find((z) => z.anahtar === anahtar) || {}; const t = ktTest(test_id) || {}; return `“${x.metin}” → ${t.ad || "?"} (${TIP[t.grup] || t.grup || ""})`; });
  if (!sorma && !(await onayPenceresi({ baslik: `${l.length} metin bağlansın mı?`, aciklama: "İstem kalemleri, şablon ve set satırları seçilen teste bağlanır; kalemin grubu testin grubu olur, yazılan metin saklanır.", liste: satir, onayMetni: "Bağla", tekSutun: true }))) return;
  try {
    const o = await Api.eskiSerbestBagla(l);
    toast(`Bağlandı: ${o.istem || 0} istem kalemi, ${o.sablon || 0} şablon, ${o.set || 0} set satırı`);
    renderEskiKayitlar();
  } catch (e) { toast(katalogHata(e, "Bağlanamadı"), true); }
}

// ================================================================
// SİLİNEN TESTLER (KV3) — kalıcı silinen (kullanılmamış) testlerin tüm
// alanları saklanır; geri yüklenebilir.
// ================================================================
async function renderSilinenler() {
  if (!ktDuzenler() || !KV3) return;
  showEmpty();
  $("#mainView").innerHTML = `
    <div class="page-head"><button class="btn-ghost btn-sm" id="slGeri">← Test Kataloğu</button><h1>Silinen testler</h1><div class="spacer"></div></div>
    <div class="kk-wrap" id="slWrap"><div class="empty"><div class="t">Yükleniyor…</div></div></div>`;
  $("#slGeri").onclick = renderTestKatalogPage;
  let l;
  try { l = await Api.silinenTestler(); } catch (e) { $("#slWrap").innerHTML = `<div class="empty"><div class="t">${esc(katalogHata(e, "Liste okunamadı"))}</div></div>`; return; }
  $("#slWrap").innerHTML = l.length ? `<div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th>Test</th><th>Grup</th><th>Klon</th><th>Kontrol</th><th>Açıklama</th><th>Silen</th><th></th></tr></thead><tbody>
    ${l.map((x) => `<tr data-sl="${x.id}"><td><b>${esc(x.ad)}</b>${(x.es_adlar || []).length ? `<div class="kt-es">= ${esc(x.es_adlar.join(", "))}</div>` : ""}</td><td>${esc(TIP[x.grup] || x.grup || "")}</td><td>${esc(x.klon || "")}</td><td>${esc(x.kontrol || "")}</td><td class="kt-acik">${esc(x.aciklama || "")}</td>
      <td>${esc(x.silen ? x.silen.kisaltma || x.silen.ad : "—")} · ${kisaTarih(x.silindi_at)}</td>
      <td>${x.geri_yuklendi_at ? `<span class="kt-es">geri yüklendi ${kisaTarih(x.geri_yuklendi_at)}</span>` : `<button type="button" class="btn-ghost btn-sm" data-sl-geri>Geri yükle</button>`}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty"><div class="t">Silinen test yok</div></div>`;
  $("#slWrap").onclick = async (e) => {
    const b = e.target.closest("[data-sl-geri]"); if (!b) return;
    b.disabled = true;
    try {
      await Api.testGeriYukle(b.closest("tr").dataset.sl);
      toast("Test geri yüklendi");
      await katalogYukle();
      renderSilinenler();
    } catch (x) { toast(katalogHata(x, "Geri yüklenemedi"), true); b.disabled = false; }
  };
}

// "İsim, Klon" satırlarını ayrıştırır — klon opsiyonel (virgül yoksa boş),
// boş satırlar yok sayılır. (İstek Ver > toplu seçim)
function parseBulkLines(text) {
  return text.split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(",");
      const ad = (idx === -1 ? line : line.slice(0, idx)).trim();
      const klon = idx === -1 ? "" : line.slice(idx + 1).trim();
      return { ad, klon };
    })
    .filter((it) => it.ad);
}

// ================================================================
// BİRLEŞTİRME — iki test → biri kalır. Önizleme (kaç istem kalemi / şablon /
// set taşınacak) ve işlem tek RPC: test_birlestir (tek transaction).
// ================================================================
const BIR_TABLO = { istem_kalemleri: "istem kalemi", sablon_kalemleri: "şablon kalemi", istek_seti_kalemleri: "istek seti kalemi", duyurular: "duyuru" };
// grupOneri: kalacak grup (gruba taşıma / grup değişikliğinden gelince).
// SQL sonrası (KV3) farklı gruplardaki testler de birleşir; kalacak grup seçilir.
function birlestirPenceresi(aId, bId, bitince, grupOneri = null) {
  const a = ktTest(aId), b = ktTest(bId);
  if (!a || !b) return;
  if (a.grup !== b.grup && !KV3) { toast("Yalnız aynı gruptaki testler birleştirilebilir", true); return; }
  let kalan = a.aktif === false && b.aktif !== false ? b.id : a.id;
  const grupSecimi = KV3 && (a.grup !== b.grup || (grupOneri && grupOneri !== a.grup));
  let hedefGrup = grupOneri || (kalan === a.id ? a.grup : b.grup);
  const grupSecenek = [...new Set([grupOneri, a.grup, b.grup].filter(Boolean))];
  let sira = 0;
  const ov = document.createElement("div");
  ov.className = "onay-ov";
  const etiket = (t) => `<b>${esc(t.ad)}</b>${t.klon ? ` <span class="kk-klon">${esc(t.klon)}</span>` : ""}${t.aktif === false ? ` <span class="kk-pasif">pasif</span>` : ""}`;
  ov.innerHTML = `<div class="onay-kutu bir-kutu" role="dialog" aria-modal="true" aria-labelledby="birBaslik">
      <h3 id="birBaslik">Testleri birleştir</h3>
      <p class="onay-aciklama">Hangi test <b>kalacak</b>? Diğeri pasife alınır, adı kalanın eş adı olur; tüm istem kalemleri, şablonlar ve setler kalan teste taşınır.</p>
      <div class="bir-sec">${[a, b].map((t) => `<label><input type="radio" name="birKalan" value="${t.id}" ${t.id === kalan ? "checked" : ""}> ${etiket(t)}${grupSecimi ? ` <span class="kt-es">${esc(TIP[t.grup] || t.grup)}</span>` : ""}</label>`).join("")}</div>
      ${grupSecimi ? `<label class="fp-alan"><span>Kalacak grup</span><select class="finput" id="birGrup">${grupSecenek.map((g) => `<option value="${esc(g)}" ${g === hedefGrup ? "selected" : ""}>${esc(TIP[g] || g)}</option>`).join("")}</select></label>` : ""}
      <div class="bir-onizleme" id="birOnizleme" aria-live="polite">Önizleme hazırlanıyor…</div>
      <div class="onay-btns"><button type="button" class="btn-ghost" data-bir="0">Vazgeç</button><button type="button" class="btn-primary" data-bir="1" disabled>Birleştir</button></div>
    </div>`;
  const kapat = () => { document.removeEventListener("keydown", tus, true); ov.remove(); };
  const tus = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); kapat(); } };
  const onizle = async () => {
    const benim = ++sira;
    const el = ov.querySelector("#birOnizleme"), btn = ov.querySelector('[data-bir="1"]');
    btn.disabled = true;
    el.textContent = "Önizleme hazırlanıyor…";
    const giden = kalan === a.id ? b.id : a.id;
    try {
      const o = await Api.testBirlestir(kalan, giden, true, grupSecimi ? hedefGrup : null);
      if (benim !== sira) return;
      const say = Object.entries(o.sayilar || {}).filter(([, n]) => n > 0).map(([t, n]) => `<li><b>${n}</b> ${esc(BIR_TABLO[t] || t)}</li>`);
      const dol = Object.entries(o.doldurulacak || {}).map(([k, v]) => `${esc(KT_ALAN[k] || k)}: ${esc(v)}`);
      el.innerHTML = `<div class="bir-ok">“${esc(o.giden.ad)}” → “${esc(o.kalan.ad)}”</div>
        ${say.length ? `<p>Kalan teste taşınacak:</p><ul>${say.join("")}</ul>` : `<p>Taşınacak kayıt yok (giden test hiç kullanılmamış).</p>`}
        ${(o.eklenecek_es_adlar || []).length ? `<p>Eklenecek eş adlar: <b>${esc(o.eklenecek_es_adlar.join(", "))}</b></p>` : ""}
        ${dol.length ? `<p>Kalanda boş olup gidenden doldurulacak: ${dol.join(" · ")}</p>` : ""}
        ${o.grup && o.grup !== o.kalan.grup ? `<p>Kalan test <b>${esc(TIP[o.grup] || o.grup)}</b> grubuna geçer.</p>` : ""}
        ${Number(o.grup_degisecek) ? `<p><b>${o.grup_degisecek}</b> istem kaleminin grubu ${esc(TIP[o.grup] || o.grup)} olur (tamamlanmışlar dahil; ekip görünümleri ve istatistik buna göre değişir${o.grup !== "ihc" ? "; kırmızı kromojen DAB olur" : ""}).</p>` : ""}
        <p class="bir-not">Giden test silinmez; pasife alınır ve “birleştirildi” olarak işaretlenir. İşlem geçmişe yazılır.</p>`;
      btn.disabled = false;
    } catch (e) {
      if (benim !== sira) return;
      el.innerHTML = `<p class="bir-hata">${esc(katalogHata(e, "Önizleme alınamadı"))}</p>`;
    }
  };
  ov.addEventListener("change", (e) => {
    if (e.target.name === "birKalan") {
      kalan = e.target.value;
      if (grupSecimi && !grupOneri) { hedefGrup = (kalan === a.id ? a : b).grup; const gs = ov.querySelector("#birGrup"); if (gs) gs.value = hedefGrup; }
      onizle();
    }
    if (e.target.id === "birGrup") { hedefGrup = e.target.value; onizle(); }
  });
  ov.addEventListener("click", async (e) => {
    if (e.target === ov) { kapat(); return; }
    const b2 = e.target.closest("[data-bir]"); if (!b2) return;
    if (b2.dataset.bir === "0") { kapat(); return; }
    b2.disabled = true;
    const giden = kalan === a.id ? b.id : a.id;
    try {
      const o = await Api.testBirlestir(kalan, giden, false, grupSecimi ? hedefGrup : null);
      kapat();
      toast(`“${o.giden.ad}”, “${o.kalan.ad}” ile birleştirildi`);
      ktSecili = [];
      await katalogYukle();
      if (bitince) bitince(); else if (currentPage === "test-katalogu") { katalogListeCiz(); showEmpty(); }
    } catch (x) {
      toast(katalogHata(x, "Birleştirilemedi"), true);
      b2.disabled = false;
    }
  });
  document.addEventListener("keydown", tus, true);
  document.body.appendChild(ov);
  onizle();
}

// ---- Olası tekrarlar: aynı gruptaki benzer adlar (istemci tarafında) ----
function tekFark(a, b) { // düzenleme uzaklığı ≤ 1 mi
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1);
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
const rakamlar = (s) => s.replace(/\D+/g, " ").trim();
// İki ad benzer mi? Dönüş: neden metni ya da null. Rakamı farklı olanlar
// (CD10 / CD20, Bcl-2 / Bcl-6) benzer sayılmaz.
function adBenzerligi(ad1, ad2) {
  const k1 = testAnahtar(ad1), k2 = testAnahtar(ad2);
  if (!k1 || !k2) return null;
  if (k1 === k2) return "aynı ad";
  const p1 = testAnahtar(parantezIcsiz(ad1)), p2 = testAnahtar(parantezIcsiz(ad2));
  if (p1 && p1 === p2) return "parantez dışında aynı";
  if (Math.min(k1.length, k2.length) >= 5 && rakamlar(k1) === rakamlar(k2) && tekFark(k1, k2)) return "benzer yazım";
  return null;
}
function testBenzerligi(a, b) {
  const adlarA = [a.ad].concat(a.es_adlar || []), adlarB = [b.ad].concat(b.es_adlar || []);
  let zayif = null;
  for (const x of adlarA) for (const y of adlarB) {
    const n = adBenzerligi(x, y);
    if (n === "aynı ad") return x === a.ad && y === b.ad ? "aynı ad" : "eş adla aynı";
    if (n && !zayif) zayif = n;
  }
  return zayif;
}
const yoksayKey = "istem_tekrar_yoksay";
function yoksayOku() { try { return new Set(JSON.parse(localStorage.getItem(yoksayKey) || "[]")); } catch (e) { return new Set(); } }
function olasiTekrarlar() {
  const yoksay = yoksayOku();
  const l = KATALOG.filter((t) => !t.birlesti_id);
  const cift = [];
  const grup = new Map();
  l.forEach((t) => { if (!grup.has(t.grup)) grup.set(t.grup, []); grup.get(t.grup).push(t); });
  grup.forEach((ts) => {
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
      const neden = testBenzerligi(ts[i], ts[j]);
      if (!neden) continue;
      const anahtar = [ts[i].id, ts[j].id].sort().join("|");
      if (yoksay.has(anahtar)) continue;
      cift.push({ a: ts[i], b: ts[j], neden, anahtar });
    }
  });
  const oncelik = { "aynı ad": 0, "eş adla aynı": 1, "parantez dışında aynı": 2, "benzer yazım": 3 };
  return cift.sort((x, y) => oncelik[x.neden] - oncelik[y.neden] || trSirala(x.a.ad, y.a.ad));
}
function renderOlasiTekrarlar() {
  if (!ktDuzenler()) return;
  showEmpty();
  const l = olasiTekrarlar();
  const hucre = (t) => `<b>${esc(t.ad)}</b>${t.klon ? ` <span class="kk-klon">${esc(t.klon)}</span>` : ""}${t.aktif === false ? ` <span class="kk-pasif">pasif</span>` : ""}${(t.es_adlar || []).length ? `<div class="kt-es">= ${esc(t.es_adlar.join(", "))}</div>` : ""}`;
  $("#mainView").innerHTML = `
    <div class="page-head">
      <button class="btn-ghost btn-sm" id="otGeri">← Test Kataloğu</button>
      <h1>Olası tekrarlar</h1>
      <div class="spacer"></div>
    </div>
    <div class="kk-wrap">
      <p class="kk-acik">Aynı grupta adı aynı ya da çok benzer olan testler. Aynı test iseler <b>Birleştir</b> ile tek kayda indirin (istem kalemleri, şablonlar ve setler taşınır). Gerçekten farklı testlerse (ör. farklı klon) <b>Farklı</b> deyin; bu tarayıcıda bir daha sorulmaz.</p>
      ${l.length ? `<div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th>Grup</th><th>Test</th><th>Test</th><th>Neden</th><th></th></tr></thead><tbody>
        ${l.map((c) => `<tr data-cift="${c.anahtar}"><td>${esc(TIP[c.a.grup] || c.a.grup)}</td><td>${hucre(c.a)}</td><td>${hucre(c.b)}</td><td><span class="kk-rozet${c.neden === "benzer yazım" || c.neden === "parantez dışında aynı" ? "" : " uyari"}">${c.neden}</span></td>
          <td class="ot-aks"><button type="button" class="btn-ghost btn-sm" data-ot-farkli>Farklı</button><button type="button" class="btn-primary btn-sm" data-ot-bir>Birleştir…</button></td></tr>`).join("")}
        </tbody></table></div>` : `<div class="empty"><div class="t">Olası tekrar bulunamadı</div><div class="d">Katalogda adı çakışan ya da çok benzeyen test yok.</div></div>`}
    </div>`;
  $("#otGeri").onclick = renderTestKatalogPage;
  $("#mainView").querySelector(".kk-wrap").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-cift]"); if (!tr) return;
    const c = l.find((x) => x.anahtar === tr.dataset.cift); if (!c) return;
    if (e.target.closest("[data-ot-farkli]")) {
      const s = yoksayOku(); s.add(c.anahtar);
      try { localStorage.setItem(yoksayKey, JSON.stringify([...s])); } catch (x) { /* yalnız bu oturum */ }
      tr.remove();
    } else if (e.target.closest("[data-ot-bir]")) {
      birlestirPenceresi(c.a.id, c.b.id, () => { if (currentPage === "test-katalogu") renderOlasiTekrarlar(); });
    }
  });
}

// ================================================================
// LİSTE İÇE AKTAR — Excel / CSV dosyası ya da yapıştırılan metin.
// Sütunlar: ad (zorunlu), grup, klon, kontrol, açıklama. Önizlemede dört
// grup: eşleşen (fark) · yeni · olası tekrar / eş ad (aynı mı farklı mı
// kullanıcı seçer) · katalogda olup listede olmayan (yalnız bilgi).
// Onaylanınca tek işlem: katalog_ice_aktar. (Eski "Toplu Ekle" ve
// "Kontrol listesi yükle" bunun içindedir.)
// ================================================================
const IA_ALANLAR = [["ad", "Ad"], ["grup", "Grup"], ["klon", "Klon"], ["kontrol", "Kontrol"], ["aciklama", "Açıklama"], ["", "Yoksay"]];
let iaMetin = "", iaTablo = [], iaBaslikVar = false, iaEsleme = [], iaGrup = "", iaDuyuru = false, iaYeni = false;
let iaSatirlar = [], iaYok = [];

function renderIceAktar() {
  if (!ktDuzenler()) return;
  showEmpty();
  if (!iaGrup || !GROUPS.some(([k]) => k === iaGrup)) iaGrup = ktGrup || (Object.values(GRUP_BILGI).find((g) => g.ekip === "immun") || {}).kod || (GROUPS[0] && GROUPS[0][0]) || "";
  $("#mainView").innerHTML = `
    <div class="page-head">
      <button class="btn-ghost btn-sm" id="iaGeri">← Test Kataloğu</button>
      <h1>Liste içe aktar</h1>
      <div class="spacer"></div>
    </div>
    <div class="kk-wrap" id="iaWrap"></div>`;
  $("#iaGeri").onclick = renderTestKatalogPage;
  iaGirisGoster();
}
function iaGirisGoster() {
  $("#iaWrap").innerHTML = `
    <p class="kk-acik">Bir Excel / CSV dosyası seçin ya da Excel'den kopyaladığınız satırları yapıştırın. Sütunlar: <b>ad</b> (zorunlu), grup, klon, kontrol, açıklama — başlık satırı varsa sütunlar kendiliğinden eşlenir, yoksa önizlemede siz seçersiniz. Kontrolü <b>X</b> olanlar boş sayılır. Hiçbir şey önizlemeyi onaylamadan kaydedilmez; listedeki boş hücreler katalogdaki değeri silmez.</p>
    <div class="ia-ust">
      <label class="ia-alan">Grup yazılmamış satırlar için grup
        <select class="finput" id="iaGrupSec">${GROUPS.map(([k, l]) => `<option value="${esc(k)}" ${k === iaGrup ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label class="ia-alan">Dosya (.xlsx, .xls, .csv)
        <input class="finput" type="file" id="iaDosya" accept=".xlsx,.xls,.csv,.tsv,.txt"></label>
    </div>
    <textarea id="iaMetin" class="kk-metin" spellcheck="false" placeholder="Ad&#9;Grup&#9;Klon&#9;Kontrol&#9;Açıklama&#10;Bcl-2&#9;İHK&#9;124&#9;Tonsil&#9;Foliküler lenfoma ayırıcı tanısı&#10;CD20&#9;&#9;L26&#9;Tonsil&#9;">${esc(iaMetin)}</textarea>
    <div class="kk-aks"><button class="btn-primary" id="iaOnizle">Önizle</button></div>`;
  $("#iaGrupSec").onchange = (e) => { iaGrup = e.target.value; };
  $("#iaDosya").onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try {
      if (/\.(xlsx|xls)$/i.test(f.name)) {
        if (!window.XLSX) throw new Error("xlsx");
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const m = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
        iaBasla(m.map((r) => r.map((c) => String(c ?? ""))));
      } else {
        iaMetin = await f.text();
        iaBasla(iaMetniBol(iaMetin));
      }
    } catch (x) {
      toast("Dosya okunamadı — satırları kopyalayıp yapıştırmayı deneyin", true);
    }
  };
  $("#iaOnizle").onclick = () => { iaMetin = $("#iaMetin").value; iaBasla(iaMetniBol(iaMetin)); };
}
// Yapıştırılan metin → hücre tablosu. Ayraç: TAB; yoksa ";" ; o da yoksa ",".
function iaMetniBol(metin) {
  const satirlar = String(metin || "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!satirlar.length) return [];
  const ayrac = satirlar.some((l) => l.includes("\t")) ? "\t" : satirlar.some((l) => l.includes(";")) ? ";" : ",";
  return satirlar.map((l) => l.split(ayrac).map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
}
function iaBaslikAlani(h) {
  const k = aramaNorm(h);
  if (!k) return null;
  if (/grup|group|kategori/.test(k)) return "grup";
  if (/klon|clone/.test(k)) return "klon";
  if (/kontrol|control/.test(k)) return "kontrol";
  if (/aciklama|kullanim|not|description/.test(k)) return "aciklama";
  if (/^(ad|adi|isim|test|testadi|antikor|antikoradi|name|boya)$/.test(k) || /antikor|testad/.test(k)) return "ad";
  return null;
}
function iaBasla(tablo) {
  iaTablo = (tablo || []).map((r) => r.map((c) => String(c || "").trim().replace(/\s+/g, " "))).filter((r) => r.some(Boolean));
  if (!iaTablo.length) { toast("Listede satır yok", true); return; }
  const genislik = Math.max(...iaTablo.map((r) => r.length));
  const bas = iaTablo[0].map(iaBaslikAlani);
  iaBaslikVar = bas.includes("ad") || bas.filter(Boolean).length >= 2;
  const varsayilan = ["ad", "grup", "klon", "kontrol", "aciklama"];
  iaEsleme = [];
  for (let i = 0; i < genislik; i++) {
    const a = iaBaslikVar ? bas[i] || "" : varsayilan[i] || "";
    iaEsleme.push(a && !iaEsleme.includes(a) ? a : "");
  }
  if (iaBaslikVar && !iaEsleme.includes("ad")) iaEsleme[0] = "ad";
  iaSinifla();
  renderIaOnizleme();
}
function iaGrupCoz(v) {
  if (!v) return iaGrup;
  const k = aramaNorm(v);
  const g = Object.values(GRUP_BILGI).find((x) => aramaNorm(x.kod) === k || aramaNorm(x.ad) === k)
    || GROUPS.map(([kod, ad]) => ({ kod, ad })).find((x) => aramaNorm(x.kod) === k || aramaNorm(x.ad) === k);
  return g ? g.kod : null;
}
// Satırları katalogla karşılaştırır. Önceki kullanıcı seçimleri (karar /
// aday / dahil) aynı satır + aynı adda korunur.
function iaSinifla() {
  const onceki = new Map(iaSatirlar.map((s) => [s.no + "|" + s.ad, s]));
  const kol = (alan) => iaEsleme.indexOf(alan);
  const cAd = kol("ad"), cGrup = kol("grup"), cKlon = kol("klon"), cKontrol = kol("kontrol"), cAcik = kol("aciklama");
  const havuz = KATALOG.filter((t) => !t.birlesti_id);
  const grupTestleri = new Map();
  havuz.forEach((t) => { if (!grupTestleri.has(t.grup)) grupTestleri.set(t.grup, []); grupTestleri.get(t.grup).push(t); });
  const gorulen = new Set(), eslesenler = new Set(), gruplar = new Set();
  iaSatirlar = iaTablo.slice(iaBaslikVar ? 1 : 0).map((r, i) => {
    const al = (c) => (c >= 0 ? r[c] || "" : "");
    const s = { no: i + (iaBaslikVar ? 2 : 1), ad: al(cAd), klon: al(cKlon), kontrol: al(cKontrol), aciklama: al(cAcik), tur: "", hata: "", adaylar: [], aday: "", karar: "", dahil: true, farklar: [] };
    if (/^x$/i.test(s.kontrol)) s.kontrol = "";
    if (!s.ad) { s.tur = "hata"; s.hata = "ad boş"; return s; }
    s.grup = iaGrupCoz(al(cGrup));
    if (!s.grup) { s.tur = "hata"; s.hata = `grup tanınmadı: “${al(cGrup)}”`; return s; }
    gruplar.add(s.grup);
    const a = testAnahtar(s.ad);
    if (!a) { s.tur = "hata"; s.hata = "ad geçersiz"; return s; }
    if (gorulen.has(s.grup + "|" + a)) { s.tur = "hata"; s.hata = "listede tekrar ediyor"; return s; }
    gorulen.add(s.grup + "|" + a);
    const ts = grupTestleri.get(s.grup) || [];
    let tam = ts.filter((t) => testAnahtar(t.ad) === a || (t.es_adlar || []).some((x) => testAnahtar(x) === a));
    if (tam.length > 1 && tam.some((t) => t.aktif !== false)) tam = tam.filter((t) => t.aktif !== false);
    const es = onceki.get(s.no + "|" + s.ad);
    if (tam.length) {
      const t = tam[0];
      s.tur = "eslesen"; s.test = t; eslesenler.add(t.id);
      [["klon", cKlon], ["kontrol", cKontrol], ["aciklama", cAcik]].forEach(([alan, c]) => {
        if (c >= 0 && s[alan] && s[alan] !== (t[alan] || "")) s.farklar.push(alan);
      });
      if (es && es.tur === "eslesen") s.dahil = es.dahil;
      return s;
    }
    s.adaylar = ts.map((t) => ({ t, neden: testBenzerligi({ ad: s.ad, es_adlar: [] }, t) })).filter((x) => x.neden);
    if (s.adaylar.length) {
      s.tur = "olasi"; s.aday = s.adaylar[0].t.id;
      if (es && es.tur === "olasi") { s.karar = es.karar; if (s.adaylar.some((x) => x.t.id === es.aday)) s.aday = es.aday; }
      return s;
    }
    s.tur = "yeni";
    if (es && es.tur === "yeni") s.dahil = es.dahil;
    return s;
  });
  iaSatirlar.forEach((s) => { if (s.tur === "olasi" && s.karar === "ayni") eslesenler.add(s.aday); });
  iaYok = havuz.filter((t) => t.aktif !== false && gruplar.has(t.grup) && !eslesenler.has(t.id)).sort((x, y) => trSirala(x.ad, y.ad));
}
function iaIslemler() {
  const ops = [];
  iaSatirlar.forEach((s) => {
    if (s.tur === "eslesen" && s.dahil && s.farklar.length) {
      const o = { islem: "guncelle", id: s.test.id };
      s.farklar.forEach((a) => { o[a] = s[a]; });
      ops.push(o);
    } else if ((s.tur === "yeni" && s.dahil) || (s.tur === "olasi" && s.karar === "farkli")) {
      ops.push({ islem: "ekle", grup: s.grup, ad: s.ad, klon: s.klon, kontrol: s.kontrol, aciklama: s.aciklama });
    } else if (s.tur === "olasi" && s.karar === "ayni") {
      ops.push({ islem: "es_ad", id: s.aday, es_ad: s.ad });
    }
  });
  return ops;
}
function renderIaOnizleme() {
  const wrap = $("#iaWrap"); if (!wrap) return;
  const konum = wrap.scrollTop;
  const tur = (t) => iaSatirlar.filter((s) => s.tur === t);
  const eslesen = tur("eslesen"), degisen = eslesen.filter((s) => s.farklar.length), yeni = tur("yeni"), olasi = tur("olasi"), hata = tur("hata");
  const kararsiz = olasi.filter((s) => !s.karar).length;
  const ops = iaIslemler();
  const say = { ekle: ops.filter((o) => o.islem === "ekle").length, guncelle: ops.filter((o) => o.islem === "guncelle").length, es: ops.filter((o) => o.islem === "es_ad").length };
  const ornek = iaTablo.slice(iaBaslikVar ? 1 : 0, (iaBaslikVar ? 1 : 0) + 3);
  const kontrolHucre = (v) => (v ? esc(v) : `<span class="kk-bos">boş</span>`);
  const testEtiket = (t) => `<b>${esc(t.ad)}</b>${t.klon ? ` <span class="kk-klon">${esc(t.klon)}</span>` : ""}${t.aktif === false ? ` <span class="kk-pasif">pasif</span>` : ""}`;
  const grupAd = (g) => esc(TIP[g] || g);
  wrap.innerHTML = `
    <div class="kk-bar">
      <div class="kk-ozet">
        <span><b>${iaSatirlar.length}</b> satır</span>
        <span class="${say.ekle ? "degis" : ""}"><b>${say.ekle}</b> eklenecek</span>
        <span class="${say.guncelle ? "degis" : ""}"><b>${say.guncelle}</b> güncellenecek</span>
        <span class="${say.es ? "degis" : ""}"><b>${say.es}</b> eş ad</span>
        ${kararsiz ? `<span class="uyari"><b>${kararsiz}</b> karar bekliyor</span>` : ""}
        ${hata.length ? `<span class="uyari"><b>${hata.length}</b> atlanacak</span>` : ""}
      </div>
      <div class="kk-bar-aks">
        <label class="ilsk-anahtar" title="Açıkken eklenen yeni testler için tek bir özet duyuru yayınlanır ve bildirim gider. İlk büyük yüklemede kapalı bırakın."><input type="checkbox" id="iaDuyuru" ${iaDuyuru ? "checked" : ""}> Duyuru oluştur</label>
        ${KATALOG.some((t) => t.created_at) ? `<label class="ilsk-anahtar" title="Açıkken eklenen testler katalogda ve İstek Ver'de ${katalogYeniGun()} gün “YENİ” etiketiyle görünür. Kapalıysa eski test sayılır."><input type="checkbox" id="iaYeni" ${iaYeni ? "checked" : ""}> YENİ olarak işaretle</label>` : ""}
        <button class="btn-ghost" id="iaIptal">Geri</button>
        <button class="btn-primary" id="iaUygula" ${ops.length ? "" : "disabled"}>Uygula (${ops.length})</button>
      </div>
    </div>
    <details class="kk-bolum ia-esleme" ${iaEsleme.includes("ad") && iaBaslikVar ? "" : "open"}><summary>Sütun eşlemesi</summary>
      <label class="ilsk-anahtar"><input type="checkbox" id="iaBaslik" ${iaBaslikVar ? "checked" : ""}> İlk satır başlık</label>
      <div class="kk-kaydir"><table class="kk-tablo"><thead><tr>${iaEsleme.map((a, i) => `<th><select class="kk-sec ia-kol" data-ia-kol="${i}">${IA_ALANLAR.map(([k, l]) => `<option value="${k}" ${k === a ? "selected" : ""}>${l}</option>`).join("")}</select></th>`).join("")}</tr></thead>
        <tbody>${ornek.map((r) => `<tr>${iaEsleme.map((_, i) => `<td>${esc(r[i] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    </details>
    ${olasi.length ? `<section class="kk-bolum"><h3>Olası tekrar / eş ad <span class="count">${olasi.length}</span></h3>
      <p class="kk-not">Listedeki ad katalogdaki bir teste çok benziyor. <b>Aynı</b> derseniz ad o testin eş adı olarak eklenir; <b>Farklı</b> derseniz yeni test olarak eklenir. Seçilmeyenler atlanır.</p>
      <div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th class="kk-no">#</th><th>Listedeki ad</th><th>Grup</th><th>Katalogdaki test</th><th>Karar</th></tr></thead><tbody>
      ${olasi.map((s) => `<tr data-ia-no="${s.no}"><td class="kk-no">${s.no}</td><td><b>${esc(s.ad)}</b>${s.klon ? ` <span class="kk-klon">${esc(s.klon)}</span>` : ""}</td><td>${grupAd(s.grup)}</td>
        <td>${s.adaylar.length > 1
          ? `<select class="kk-sec" data-ia-aday>${s.adaylar.map((x) => `<option value="${x.t.id}" ${x.t.id === s.aday ? "selected" : ""}>${esc(x.t.ad)}${x.t.klon ? ` (${esc(x.t.klon)})` : ""} — ${x.neden}</option>`).join("")}</select>`
          : `${testEtiket(s.adaylar[0].t)} <span class="kk-yol">${s.adaylar[0].neden}</span>`}</td>
        <td class="ia-karar"><label><input type="radio" name="iaK${s.no}" value="ayni" ${s.karar === "ayni" ? "checked" : ""}> Aynı (eş ad)</label><label><input type="radio" name="iaK${s.no}" value="farkli" ${s.karar === "farkli" ? "checked" : ""}> Farklı (yeni test)</label><label><input type="radio" name="iaK${s.no}" value="" ${s.karar ? "" : "checked"}> Atla</label></td></tr>`).join("")}
      </tbody></table></div></section>` : ""}
    ${yeni.length ? `<section class="kk-bolum"><h3>Yeni eklenecek <span class="count">${yeni.length}</span></h3>
      <div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th class="kk-no"><input type="checkbox" data-ia-hepsi="yeni" ${yeni.every((s) => s.dahil) ? "checked" : ""} aria-label="Tümünü seç"></th><th>Ad</th><th>Grup</th><th>Klon</th><th>Kontrol</th><th>Açıklama</th></tr></thead><tbody>
      ${yeni.map((s) => `<tr data-ia-no="${s.no}"><td class="kk-no"><input type="checkbox" data-ia-dahil ${s.dahil ? "checked" : ""} aria-label="Ekle"></td><td><b>${esc(s.ad)}</b></td><td>${grupAd(s.grup)}</td><td class="kk-klon">${esc(s.klon)}</td><td>${esc(s.kontrol)}</td><td>${esc(s.aciklama)}</td></tr>`).join("")}
      </tbody></table></div></section>` : ""}
    ${eslesen.length ? `<section class="kk-bolum"><h3>Eşleşen <span class="count">${eslesen.length}</span></h3>
      <p class="kk-not">${degisen.length ? `${degisen.length} testte fark var — işaretli olanlar listedeki değerle güncellenir.` : ""} ${eslesen.length - degisen.length ? `${eslesen.length - degisen.length} test katalogla aynı (değişiklik yok).` : ""}</p>
      ${degisen.length ? `<div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th class="kk-no"><input type="checkbox" data-ia-hepsi="eslesen" ${degisen.every((s) => s.dahil) ? "checked" : ""} aria-label="Tümünü seç"></th><th>Test</th><th>Grup</th><th>Alan</th><th>Katalogda</th><th>Listede</th></tr></thead><tbody>
      ${degisen.map((s) => s.farklar.map((a, i) => `<tr data-ia-no="${s.no}">${i === 0 ? `<td class="kk-no" rowspan="${s.farklar.length}"><input type="checkbox" data-ia-dahil ${s.dahil ? "checked" : ""} aria-label="Güncelle"></td><td rowspan="${s.farklar.length}">${testEtiket(s.test)}${testAnahtar(s.test.ad) !== testAnahtar(s.ad) ? ` <span class="kk-yol">eş ad: ${esc(s.ad)}</span>` : ""}</td><td rowspan="${s.farklar.length}">${grupAd(s.grup)}</td>` : ""}<td>${KT_ALAN[a]}</td><td class="kk-eski">${kontrolHucre(s.test[a])}</td><td><span class="kk-rozet degis">${esc(s[a])}</span></td></tr>`).join("")).join("")}
      </tbody></table></div>` : ""}</section>` : ""}
    ${hata.length ? `<section class="kk-bolum"><h3>Atlanacak satırlar <span class="count">${hata.length}</span></h3>
      <div class="kk-kaydir"><table class="kk-tablo"><thead><tr><th class="kk-no">#</th><th>Ad</th><th>Neden</th></tr></thead><tbody>
      ${hata.map((s) => `<tr><td class="kk-no">${s.no}</td><td>${esc(s.ad) || `<span class="kk-bos">boş</span>`}</td><td><span class="kk-rozet uyari">${esc(s.hata)}</span></td></tr>`).join("")}
      </tbody></table></div></section>` : ""}
    ${iaYok.length ? `<details class="kk-bolum"><summary>Katalogda olup listede olmayan <span class="count">${iaYok.length}</span></summary>
      <p class="kk-not">Yalnız bilgi — bu testlere dokunulmaz.</p>
      <div class="ia-yok">${iaYok.map((t) => `<span>${esc(t.ad)}${t.klon ? ` <i>${esc(t.klon)}</i>` : ""} <small>${grupAd(t.grup)}</small></span>`).join("")}</div></details>` : ""}`;
  wrap.scrollTop = konum;
  const satirOf = (el) => { const tr = el.closest("[data-ia-no]"); return tr ? iaSatirlar.find((s) => String(s.no) === tr.dataset.iaNo) : null; };
  wrap.onchange = (e) => {
    const t = e.target;
    if (t.id === "iaDuyuru") { iaDuyuru = t.checked; return; }
    if (t.id === "iaYeni") { iaYeni = t.checked; return; }
    if (t.id === "iaBaslik") { iaBaslikVar = t.checked; iaSinifla(); renderIaOnizleme(); return; }
    if (t.matches("[data-ia-kol]")) {
      const i = Number(t.dataset.iaKol);
      if (t.value) iaEsleme = iaEsleme.map((a) => (a === t.value ? "" : a));
      iaEsleme[i] = t.value;
      iaSinifla(); renderIaOnizleme(); return;
    }
    if (t.matches("[data-ia-hepsi]")) { iaSatirlar.forEach((s) => { if (s.tur === t.dataset.iaHepsi) s.dahil = t.checked; }); renderIaOnizleme(); return; }
    const s = satirOf(t); if (!s) return;
    if (t.matches("[data-ia-dahil]")) s.dahil = t.checked;
    else if (t.matches("[data-ia-aday]")) s.aday = t.value;
    else if (t.type === "radio") s.karar = t.value;
    if (t.type === "radio" || t.matches("[data-ia-aday]")) iaSinifla();
    renderIaOnizleme();
  };
  $("#iaIptal").onclick = iaGirisGoster;
  $("#iaUygula").onclick = async () => {
    const islemler = iaIslemler();
    if (!islemler.length) return;
    if (!iaEsleme.includes("ad")) { toast("Ad sütununu seçin", true); return; }
    const kalan = iaSatirlar.filter((s) => s.tur === "olasi" && !s.karar).length;
    if (!(await onayPenceresi({
      baslik: "Liste kataloğa uygulansın mı?",
      aciklama: (kalan ? `${kalan} olası tekrar için karar verilmedi — bunlar atlanacak. ` : "") + (iaDuyuru && say.ekle ? "Yeni testler için duyuru yayınlanacak ve bildirim gidecek." : "Duyuru oluşturulmayacak.") + (say.ekle ? (iaYeni ? " Eklenenler YENİ etiketiyle görünecek." : " Eklenenler YENİ olarak işaretlenmeyecek.") : ""),
      liste: [`${say.ekle} yeni test`, `${say.guncelle} test güncellenecek`, `${say.es} eş ad eklenecek`], tekSutun: true, onayMetni: "Uygula",
    }))) return;
    const btn = $("#iaUygula"); if (btn) btn.disabled = true;
    try {
      const r = await Api.katalogIceAktar(islemler, iaDuyuru && say.ekle > 0, iaYeni && say.ekle > 0);
      toast(`${r.eklenen || 0} test eklendi, ${r.guncellenen || 0} güncellendi, ${r.es_ad || 0} eş ad eklendi`);
      iaMetin = ""; iaTablo = []; iaSatirlar = []; iaYok = []; iaDuyuru = false; iaYeni = false;
      await katalogYukle();
      if (currentPage === "test-katalogu") renderTestKatalogPage();
    } catch (e) {
      toast(katalogHata(e, "İçe aktarılamadı"), true);
      const b = $("#iaUygula"); if (b) b.disabled = false;
    }
  };
}

// ================================================================
// TEST GRUPLARI (yönetim)
// ================================================================
let TEST_GRUPLARI_LIST = [];

function renderTestGruplariPage() {
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Test Grupları</h1>
      <div class="sub">Üst gruplar — Test Kataloğu'ndaki grup sekmelerinin kaynağı.</div>
      <div class="spacer"></div>
      <button class="btn-primary btn-sm" id="newGrupBtn">+ Yeni Grup</button>
    </div>
    <div class="devlist" id="tgList"></div>`;
  $("#newGrupBtn").onclick = () => showTestGrubuForm(null);
  loadTestGruplariList();
}

async function loadTestGruplariList() {
  try {
    TEST_GRUPLARI_LIST = await Api.getAllTestGruplari();
  } catch (e) {
    toast("Test grupları yüklenemedi", true);
    TEST_GRUPLARI_LIST = [];
  }
  if (currentPage !== "test-gruplari") return;
  renderTgList();
}

function renderTgList() {
  const wrap = $("#tgList"); if (!wrap) return;
  if (!TEST_GRUPLARI_LIST.length) {
    wrap.innerHTML = `<div class="empty"><div class="t">Henüz grup yok</div><div class="d">"+ Yeni Grup" ile ekleyin.</div></div>`;
    return;
  }
  wrap.innerHTML = TEST_GRUPLARI_LIST.map((g) => `
    <div class="devrow" data-id="${g.id}">
      <div><div class="nm">${esc(g.ad)}${g.kisa_ad ? ` <span class="kisa-chip">${esc(g.kisa_ad)}</span>` : ""}</div><div class="tip">${esc(g.kod)} · sıra ${g.sira}${g.ekip ? ` · ${esc(EKIP_AD[g.ekip] || g.ekip)}` : " · ekip yok"}${g.kesit_gerektirir ? " · kesit gerektirir" : ""}</div></div>
      <div class="grow"></div>
      <span class="status ${g.aktif ? "aktif" : "pasif"}">${g.aktif ? "Aktif" : "Pasif"}</span>
    </div>`).join("");
  wrap.querySelectorAll(".devrow").forEach((row) => {
    row.onclick = () => showTestGrubuForm(TEST_GRUPLARI_LIST.find((g) => g.id === row.dataset.id));
  });
}

function showTestGrubuForm(existing) {
  const rail = $("#rail");
  rail.innerHTML = `
    <div class="rail-head"><h2>${existing ? "Grubu Düzenle" : "Yeni Grup"}</h2><button class="rx" id="closeGrup">×</button></div>
    <div class="rail-body">
      ${existing
        ? `<div class="m-sec"><p class="m-label">Kod</p><div class="v" style="font-size:13px">${esc(existing.kod)}</div></div>`
        : `<div class="m-sec"><p class="m-label">Kod <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— küçük harf, boşluksuz</span></p><input class="finput" id="gKod" placeholder="ör. fish"></div>`}
      <div class="m-sec"><p class="m-label">Ad</p><input class="finput" id="gAd" value="${existing ? esc(existing.ad) : ""}" placeholder="ör. FISH"></div>
      <div class="m-sec"><p class="m-label">Sıra</p><input class="finput" id="gSira" type="number" value="${existing ? existing.sira : 80}"></div>
      <div class="m-sec"><p class="m-label">Kısa ad <span style="text-transform:none;letter-spacing:0;color:var(--ink-3);font-weight:400">— çapraz uyarı ("+HK") ve kesit özeti ("2 boş lam İHK")</span></p><input class="finput" id="gKisa" value="${existing && existing.kisa_ad ? esc(existing.kisa_ad) : ""}" placeholder="ör. HK" maxlength="12"></div>
      <div class="m-sec"><p class="m-label">Ekip</p>
        <select class="finput" id="gEkip"><option value="">— yok —</option>${EKIPLER.filter(([k]) => k !== "sekreter" && k !== "arsiv").map(([k, l]) => `<option value="${k}" ${existing && existing.ekip === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="m-sec"><label class="chkrow"><input type="checkbox" id="gKesit" ${existing && existing.kesit_gerektirir ? "checked" : ""}> Kesit gerektirir <span style="color:var(--ink-3);font-weight:400">— bu gruptaki istekler kesit ekibinin listesine "boş lam" olarak düşer</span></label></div>
    </div>
    <div class="rail-foot">
      ${existing ? `<button class="btn-ghost" id="delGrup">Sil</button><button class="btn-danger" id="toggleGrupAktif">${existing.aktif ? "Pasifleştir" : "Aktifleştir"}</button>` : `<button class="btn-ghost" id="cancelGrup">İptal</button>`}
      <button class="btn-primary" id="saveGrup">${existing ? "Kaydet" : "Oluştur"}</button>
    </div>`;

  $("#closeGrup").onclick = showEmpty;
  if (existing) {
    $("#toggleGrupAktif").onclick = async () => {
      try {
        await Api.setTestGrubuAktif(existing.id, !existing.aktif);
        toast(existing.aktif ? "Grup pasifleştirildi" : "Grup aktifleştirildi");
        await refreshGruplar();
        await loadTestGruplariList();
        showEmpty();
      } catch (e) { toast("Güncellenemedi", true); }
    };
    $("#delGrup").onclick = () => confirmAndDelete(existing.ad, () => Api.deleteTestGrubu(existing.id), async () => {
      toast("Grup silindi");
      await refreshGruplar();
      await loadTestGruplariList();
      showEmpty();
    });
  } else {
    $("#cancelGrup").onclick = showEmpty;
  }

  $("#saveGrup").onclick = async () => {
    const ad = $("#gAd").value.trim();
    if (!ad) { toast("Ad girin", true); return; }
    const sira = Number($("#gSira").value) || 0;
    const ekBilgi = { kisa_ad: $("#gKisa").value.trim() || null, ekip: $("#gEkip").value || null, kesit_gerektirir: $("#gKesit").checked };
    $("#saveGrup").disabled = true;
    try {
      if (existing) {
        await Api.updateTestGrubu(existing.id, { ad, sira, ...ekBilgi });
      } else {
        const kod = $("#gKod").value.trim().toLowerCase();
        if (!kod) { toast("Kod girin", true); $("#saveGrup").disabled = false; return; }
        await Api.createTestGrubu({ kod, ad, sira, ...ekBilgi });
      }
      await refreshGruplar();
      toast(existing ? "Grup güncellendi" : "Grup oluşturuldu");
      await loadTestGruplariList();
      showEmpty();
    } catch (e) {
      toast(existing ? "Kaydedilemedi" : "Oluşturulamadı (kod zaten var olabilir)", true);
    } finally {
      const btn = $("#saveGrup"); if (btn) btn.disabled = false;
    }
  };
}

function panoyaKopyala(metin, mesaj, olmazsa) {
  const yedek = () => {
    const ta = document.createElement("textarea");
    ta.value = metin; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    if (ok) toast(mesaj);
    else if (olmazsa) olmazsa();
    else toast("Kopyalanamadı", true);
  };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(metin).then(() => toast(mesaj), yedek);
  else yedek();
}

// ---------------- Görünüm: tema / mod / tablo yoğunluğu ----------------
// Tercihin kendisi tema.js'te (Tema.*) — localStorage'da kullanıcı başına.
// Burası sadece kontrolleri (A−/A+ ve sol alttaki ayarlar paneli) çizer.
const MOD_LABEL = [["acik", "Açık"], ["koyu", "Koyu"], ["sistem", "Sistem"]];
const YOG_LABEL = [["kompakt", "Kompakt"], ["normal", "Normal"], ["genis", "Geniş"]];

function renderZoomCtl() {
  const box = $("#zoomCtl");
  if (!box || !window.Tema) return;
  const cur = Tema.get().yogunluk;
  const i = Tema.YOGUNLUKLAR.indexOf(cur);
  box.querySelector(".lvl").innerHTML = Tema.YOGUNLUKLAR.map((_, j) => `<i class="${j === i ? "on" : ""}"></i>`).join("");
  box.querySelector('[data-zoom="-1"]').disabled = i <= 0;
  box.querySelector('[data-zoom="1"]').disabled = i >= Tema.YOGUNLUKLAR.length - 1;
  box.title = `Tablo yoğunluğu: ${(YOG_LABEL.find(([k]) => k === cur) || [])[1] || cur}`;
}

function renderPrefs() {
  const el = $("#prefsPanel");
  if (!el || !window.Tema) return;
  const p = Tema.get();
  const mod = document.documentElement.dataset.mod === "koyu" ? "koyu" : "acik";
  const segs = (attr, opts, val) => opts.map(([k, l]) =>
    `<button type="button" data-${attr}="${k}" class="${k === val ? "on" : ""}" aria-pressed="${k === val}">${l}</button>`).join("");
  const profil = session ? `
    <div class="m-sec"><p class="m-label">Profil</p>
      <div class="prof-row">
        ${avatarHTML({ id: session.id, ad: session.ad_soyad }, "av")}
        <div class="prof-acts">
          <label class="btn-ghost btn-sm" for="avatarFile">Fotoğraf Yükle</label>
          <input type="file" id="avatarFile" accept="image/jpeg,image/png" hidden>
          ${session.avatar_url ? `<button type="button" class="btn-ghost btn-sm" data-avatar-kaldir>Fotoğrafı Kaldır</button>` : ""}
        </div>
      </div>
      <button type="button" class="linkbtn" data-pin-ac aria-expanded="${prefsPinOpen}">PIN'imi Değiştir</button>
      ${prefsPinOpen ? `
      <form class="pinform" id="pinForm" autocomplete="off" novalidate>
        <input class="finput pinmask" id="pinEski" type="text" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="Eski PIN" aria-label="Eski PIN">
        <input class="finput pinmask" id="pinYeni" type="text" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="Yeni PIN (4 hane)" aria-label="Yeni PIN">
        <input class="finput pinmask" id="pinYeni2" type="text" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="Yeni PIN (tekrar)" aria-label="Yeni PIN tekrar">
        <div class="err" id="pinErr" role="alert"></div>
        <div class="btnrow"><button type="button" class="btn-ghost btn-sm" data-pin-kapat>Vazgeç</button><button type="submit" class="btn-primary btn-sm" id="pinKaydet">Kaydet</button></div>
      </form>` : ""}
    </div>` : "";
  el.innerHTML = `${profil}
    <div class="m-sec"><p class="m-label">Tema</p>
      <div class="temalar">${Tema.TEMALAR.map((t) => `
        <button type="button" class="tema-opt ${t.id === p.tema ? "on" : ""}" data-tema-sec="${t.id}" aria-pressed="${t.id === p.tema}">
          <span class="sw" style="background:${t.renk[mod]}"></span>${esc(t.ad)}</button>`).join("")}</div></div>
    <div class="m-sec"><p class="m-label">Mod</p><div class="segs">${segs("mod-sec", MOD_LABEL, p.mod)}</div></div>
    <div class="m-sec"><p class="m-label">Tablo yoğunluğu</p><div class="segs">${segs("yog-sec", YOG_LABEL, p.yogunluk)}</div></div>
    ${session ? `<div class="m-sec"><p class="m-label">Yeni istem sesi</p><div class="segs">${segs("ses-sec", [["acik", "Açık"], ["kapali", "Kapalı"]], sesAcik() ? "acik" : "kapali")}</div></div>` : ""}
    ${bildirimBolumuHTML()}
    ${sistemAyarlariHTML()}`;
}

// ---------------- Sistem ayarları (yalnız yönetici; sistem_ayarlari, teslim_sema.sql) ----------------
// Okuma herkese açık; yazma RLS'te yalnız yönetici. Tablo yoksa bölüm çıkmaz.
function yerelTarihSaat(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}T${iki(d.getHours())}:${iki(d.getMinutes())}`;
}
function sistemAyarlariHTML() {
  if (!session || !isAdmin() || !("teslim_gecikme_saat" in AYARLAR)) return "";
  const bas = AYARLAR.teslim_takip_baslangic ? yerelTarihSaat(AYARLAR.teslim_takip_baslangic) : "";
  return `<div class="m-sec"><p class="m-label">Sistem ayarları (yönetici)</p>
    <form class="ayarform" id="ayarForm" novalidate>
      <label class="ayar-satir" for="ayarEsik">Teslim gecikme eşiği
        <span class="ayar-giris"><input class="finput" id="ayarEsik" type="number" inputmode="numeric" min="1" max="720" step="1" value="${teslimEsikSaat()}"> saat</span></label>
      <div class="ayar-not">Tamamlandı olalı bu kadar saat (takvim saati) geçen, teslim alınmamış kalemlere turuncu "${teslimEsikSaat()}+ sa" rozeti.</div>
      <label class="ayar-satir" for="ayarBaslangic">Teslim takibi başlangıcı</label>
      <input class="finput" id="ayarBaslangic" type="datetime-local" value="${bas}">
      <div class="ayar-not">Bundan önce tamamlanan kalemler takip dışıdır (Teslim al çıkmaz, sayılmaz). Geriye çekerek yakın tarihli kalemleri dahil edebilirsiniz.</div>
      ${"eski_acik_gun" in AYARLAR ? `<label class="ayar-satir" for="ayarEskiAcik">Eski açık iş eşiği
        <span class="ayar-giris"><input class="finput" id="ayarEskiAcik" type="number" inputmode="numeric" min="1" max="365" step="1" value="${eskiAcikGun()}"> gün</span></label>
      <div class="ayar-not">Bu kadar günden önce istenmiş Bekleyen / İşlemde kalemler İş Kuyruğu'nun başında ayrı, kapalı "Eski açık işler" şeridinde toplanır.</div>` : ""}
      ${"teslim_kayit_yok_gun" in AYARLAR ? `<label class="ayar-satir" for="ayarKayitYok">Teslim kaydı yok eşiği
        <span class="ayar-giris"><input class="finput" id="ayarKayitYok" type="number" inputmode="numeric" min="1" max="365" step="1" value="${teslimKayitYokGun()}"> gün</span></label>
      <div class="ayar-not">Tamamlanalı bu kadar gün geçmiş, teslim alınmamış kalemler "Teslim bekliyor"a sayılmaz; ayrı "Teslim kaydı yok" olarak gösterilir (yine teslim alınabilir).</div>` : ""}
      ${"katalog_yeni_gun" in AYARLAR ? `<label class="ayar-satir" for="ayarYeniGun">Katalogda “YENİ” etiketi
        <span class="ayar-giris"><input class="finput" id="ayarYeniGun" type="number" inputmode="numeric" min="1" max="365" step="1" value="${katalogYeniGun()}"> gün</span></label>
      <div class="ayar-not">Kataloğa eklenen test bu kadar gün katalogda ve İstek Ver'de “YENİ” etiketiyle görünür.</div>` : ""}
      <div class="err" id="ayarErr" role="alert"></div>
      <div class="btnrow"><button type="submit" class="btn-primary btn-sm" id="ayarKaydet">Kaydet</button></div>
    </form></div>`;
}
async function handleAyarSubmit() {
  const hata = (m) => { $("#ayarErr").textContent = m; };
  const esik = Number($("#ayarEsik").value);
  if (!Number.isInteger(esik) || esik < 1 || esik > 720) return hata("Eşik 1–720 arası tam saat olmalı");
  const basStr = $("#ayarBaslangic").value;
  const bas = basStr ? new Date(basStr) : null;
  if (!bas || Number.isNaN(bas.getTime())) return hata("Takip başlangıcını girin");
  if (bas.getTime() > Date.now()) return hata("Takip başlangıcı ileri bir tarih olamaz");
  const eskiAcikEl = $("#ayarEskiAcik");
  const eskiAcik = eskiAcikEl ? Number(eskiAcikEl.value) : null;
  if (eskiAcikEl && (!Number.isInteger(eskiAcik) || eskiAcik < 1 || eskiAcik > 365)) return hata("Eski açık iş eşiği 1–365 arası tam gün olmalı");
  const kayitYokEl = $("#ayarKayitYok");
  const kayitYok = kayitYokEl ? Number(kayitYokEl.value) : null;
  if (kayitYokEl && (!Number.isInteger(kayitYok) || kayitYok < 1 || kayitYok > 365)) return hata("Teslim kaydı yok eşiği 1–365 arası tam gün olmalı");
  const yeniGunEl = $("#ayarYeniGun");
  const yeniGun = yeniGunEl ? Number(yeniGunEl.value) : null;
  if (yeniGunEl && (!Number.isInteger(yeniGun) || yeniGun < 1 || yeniGun > 365)) return hata("YENİ etiketi süresi 1–365 arası tam gün olmalı");
  const eskiBas = AYARLAR.teslim_takip_baslangic ? yerelTarihSaat(AYARLAR.teslim_takip_baslangic) : "";
  $("#ayarKaydet").disabled = true;
  try {
    if (esik !== teslimEsikSaat()) await Api.setAyar("teslim_gecikme_saat", esik);
    if (basStr !== eskiBas) await Api.setAyar("teslim_takip_baslangic", bas.toISOString());
    if (eskiAcikEl && eskiAcik !== eskiAcikGun()) await Api.setAyar("eski_acik_gun", eskiAcik);
    if (kayitYokEl && kayitYok !== teslimKayitYokGun()) await Api.setAyar("teslim_kayit_yok_gun", kayitYok);
    if (yeniGunEl && yeniGun !== katalogYeniGun()) await Api.setAyar("katalog_yeni_gun", yeniGun);
    AYARLAR = await Api.getAyarlar();
    toast("Sistem ayarları kaydedildi");
    renderPrefs();
    if (currentPage === "kuyruk") await loadQueue(); // takip başlangıcı görünümü değiştirir
  } catch (e) {
    $("#ayarKaydet").disabled = false;
    hata(e && e.isForbidden ? "Bu ayarı yalnız yönetici değiştirebilir" : (e && e.message) || "Kaydedilemedi");
  }
}

// ---------------- Kendi profilim: PIN + fotoğraf (herkes, sadece kendi hesabı) ----------------
let prefsPinOpen = false;

async function handlePinSubmit() {
  const eski = $("#pinEski").value.trim(), yeni = $("#pinYeni").value.trim(), yeni2 = $("#pinYeni2").value.trim();
  const hata = (m) => { $("#pinErr").textContent = m; };
  if (!/^\d{4,6}$/.test(eski)) return hata("Eski PIN'inizi girin");
  if (!/^\d{4}$/.test(yeni)) return hata("Yeni PIN 4 haneli bir sayı olmalı");
  if (yeni !== yeni2) return hata("Yeni PIN'ler eşleşmiyor");
  if (yeni === eski) return hata("Yeni PIN eskisiyle aynı olamaz");
  hata("");
  $("#pinKaydet").disabled = true;
  try {
    await Api.changePin(eski, yeni);
    prefsPinOpen = false;
    renderPrefs();
    toast("PIN güncellendi — oturumunuz açık kalıyor; bir sonraki girişte yeni PIN'i kullanın");
  } catch (e) {
    if ($("#pinErr")) {
      hata(e && e.isWrongPin ? "Eski PIN hatalı"
        : e && e.code === "same_password" ? "Yeni PIN eskisiyle aynı olamaz"
        : `PIN güncellenemedi${e && e.message ? ` (${e.message})` : ""}`);
      $("#pinKaydet").disabled = false;
    }
  }
}

// Seçilen fotoğrafı ortadan kare kırpıp 256×256 JPEG'e küçültür (tarayıcıda).
// createImageBitmap EXIF yönünü uygular; desteklemeyen tarayıcıda <img>'e düşer.
async function kareKirp(file, size = 256) {
  let src, objUrl = null;
  try {
    src = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (e) {
    objUrl = URL.createObjectURL(file);
    src = await new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = objUrl; });
  }
  const w = src.width, h = src.height, k = Math.min(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; // saydam PNG → beyaz zemin (JPEG saydamlık taşımaz)
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(src, (w - k) / 2, (h - k) / 2, k, k, 0, 0, size, size);
  if (objUrl) URL.revokeObjectURL(objUrl);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Görüntü işlenemedi"))), "image/jpeg", 0.86));
}

async function handleAvatarFile(file) {
  if (!file) return;
  if (!["image/jpeg", "image/png"].includes(file.type)) { toast("Sadece JPG veya PNG yükleyebilirsiniz", true); return; }
  if (file.size > 2 * 1024 * 1024) { toast("Fotoğraf en fazla 2 MB olabilir", true); return; }
  toast("Fotoğraf yükleniyor…");
  try {
    const blob = await kareKirp(file);
    session.avatar_url = await Api.uploadAvatar(blob, session.avatar_url);
    await refreshAvatarlar();
    renderMe();
    renderPrefs();
    toast("Fotoğraf güncellendi");
  } catch (e) {
    toast("Fotoğraf yüklenemedi", true);
  }
}

async function handleAvatarRemove() {
  if (!confirm("Profil fotoğrafınız kaldırılsın mı?")) return;
  try {
    await Api.removeAvatar(session.avatar_url);
    session.avatar_url = null;
    delete AVATAR_BY_ID[session.id];
    delete AVATAR_BY_NAME[session.ad_soyad];
    renderMe();
    renderPrefs();
    toast("Fotoğraf kaldırıldı");
  } catch (e) {
    toast("Fotoğraf kaldırılamadı", true);
  }
}

function togglePrefs(open) {
  const el = $("#prefsPanel"), btn = $("#meBtn");
  if (!el || !btn) return;
  const willOpen = open === undefined ? !el.classList.contains("open") : open;
  if (!willOpen) prefsPinOpen = false;
  if (willOpen) { renderPrefs(); if (session) pushDurumYenile(); }
  el.classList.toggle("open", willOpen);
  btn.setAttribute("aria-expanded", String(willOpen));
}

// ---------------- Statik UI (sadece bir kez bağlanır) ----------------
function wireStaticUI() {
  if (uiWired) return;
  uiWired = true;

  $("#meBtn").addEventListener("click", (e) => { e.stopPropagation(); togglePrefs(); });
  $("#prefsPanel").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!window.Tema) return;
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.sesSec) { sesAyarla(b.dataset.sesSec === "acik"); return; }
    if (b.dataset.push) { pushAksiyon(b.dataset.push); return; }
    if (b.dataset.temaSec) Tema.set({ tema: b.dataset.temaSec });
    else if (b.dataset.modSec) Tema.set({ mod: b.dataset.modSec });
    else if (b.dataset.yogSec) Tema.set({ yogunluk: b.dataset.yogSec });
    else if (b.hasAttribute("data-pin-ac") || b.hasAttribute("data-pin-kapat")) {
      prefsPinOpen = b.hasAttribute("data-pin-ac") ? !prefsPinOpen : false;
      renderPrefs();
      if (prefsPinOpen) $("#pinEski")?.focus();
    } else if (b.hasAttribute("data-avatar-kaldir")) handleAvatarRemove();
  });
  $("#prefsPanel").addEventListener("change", (e) => {
    if (e.target.dataset.pushGrup) { pushGrupDegis(e.target.dataset.pushGrup, e.target.checked); return; }
    if (e.target.dataset.duyuruTercih) { duyuruTercihDegis(e.target.dataset.duyuruTercih); return; }
    if (e.target.hasAttribute("data-tamamlandi-ayar")) { tamamlandiAyarDegis(e.target.checked); return; }
    if (e.target.id === "avatarFile") handleAvatarFile(e.target.files && e.target.files[0]);
  });
  $("#prefsPanel").addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id === "pinForm") handlePinSubmit();
    else if (e.target.id === "ayarForm") handleAyarSubmit();
  });
  document.addEventListener("click", () => togglePrefs(false));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("#prefsPanel")?.classList.contains("open")) { togglePrefs(false); return; }
    // Esc yalnız İstem Detayı'nı kapatır — Yeni İstek / düzenleme formları
    // (yazılanlar kaybolmasın) ve yazı alanındayken kapanmaz.
    const a = document.activeElement;
    if ($("#closeDetail") && !(a && a.matches("input, textarea, select"))) showEmpty();
  });
  $("#sideDaraltBtn").addEventListener("click", () => navDarAyarla(!document.documentElement.hasAttribute("data-nav-dar")));
  $("#yeniBildirimGoster").addEventListener("click", yeniBildirimGoster);
  $("#yeniBildirimKapat").addEventListener("click", () => { yeniKalemler = new Set(); renderYeniBildirim(); renderTable(); });
  // Tarayıcılar sesi ancak sayfayla bir etkileşimden sonra çalar — ilk
  // tık/tuşta ses motoru hazırlanır (bkz. sesKilidiAc).
  ["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, sesKilidiAc, { capture: true, passive: true }));
  // tema.js her değişiklikte yayınlar (ayarlar paneli, A−/A+, "Sistem" modunda
  // işletim sistemi açık/koyu geçişi) — açık kontrolleri tazele.
  document.addEventListener("tema-degisti", () => {
    renderZoomCtl();
    if ($("#prefsPanel")?.classList.contains("open")) renderPrefs();
  });

  $("#nav").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-page]"); if (!a) return;
    navigate(a.dataset.page);
  });
  $("#newBtn").addEventListener("click", () => showForm());

  // Sütun filtre popover'ı dışına tıklanınca kapat — sayfa her yeniden
  // render olduğunda DOM'u taze sorguladığı için tek seferlik bağlama
  // yeterli, leak olmaz.
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".thfilter") && !e.target.closest("[data-thopen]")) {
      $$(".thfilter.open").forEach((p) => p.classList.remove("open"));
    }
  });
}

// sw.js zaten skipWaiting()+clients.claim() ile yeni sürümü otomatik
// devreye alıyor (bkz. sw.js) — burada yapılan tek şey, o geçiş olduğunda
// kullanıcıya haber vermek. "controllerchange", bu sayfa AÇIKKEN kontrolü
// devralan bir SW değiştiğinde tetiklenir; hadController kontrolü olmadan
// bunu dinlemek İLK KURULUMDA da (henüz hiçbir "eski sürüm" yokken) yanlışlıkla
// banner göstermeye yol açardı.
function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", async () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController) showUpdateBanner();
    });

    const reg = await navigator.serviceWorker.register("sw.js").catch(() => null);
    if (!reg) return;

    // Sekme uzun süre açık kalabilir (SPA) — tarayıcının kendi periyodik
    // güncelleme kontrolüne (~24 saat) ek olarak, saatte bir ve sekme tekrar
    // görünür olduğunda da elle bir güncelleme kontrolü tetikle.
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") reg.update().catch(() => {});
    });
  });
}

function showUpdateBanner() {
  const el = $("#updateBanner");
  if (el) el.classList.add("show");
}

// ================================================================
// YEDEKLER (otomatik günlük yedek dosyaları — Storage, bkz. yedekler_sema.sql)
// ================================================================
let YEDEKLER_LIST = [];

function formatBytes(n) {
  if (!n && n !== 0) return "—";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

// Tür dosya adından anlaşılır (daily-backup / ozet-yedek Edge Function'ları).
const YEDEK_TURLERI = [
  ["gunluk", "Günlük", "istem_otomatik_yedek_"],
  ["haftalik", "Haftalık", "istem_haftalik_ozet_"],
  ["aylik", "Aylık", "istem_aylik_ozet_"],
];
let yedekTurFiltre = "hepsi";
function yedekTuru(ad) {
  if (String(ad).startsWith("gunluk/")) return "gunluk"; // yedek_kayit_sema.sql: gunluk/<tarih>/...
  const t = YEDEK_TURLERI.find(([, , onek]) => String(ad).startsWith(onek));
  return t ? t[0] : "diger";
}

function renderYedeklerPage() {
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>Yedekler</h1>
      <div class="sub">Günlük ham veri yedeği her gece 02:00'de; haftalık özet Pazartesi, aylık özet ayın 1'inde 05:00'te (Türkiye saati).</div>
      <div class="spacer"></div>
    </div>
    <section class="yk-durum" id="yedekDurum"><div class="yk-bas"><div class="m-label">Son 14 gece</div><div class="grow"></div>
      <button type="button" class="btn-primary btn-sm" id="yedekSimdiBtn" title="Günlük yedeği şimdi al (e-posta da gönderilir)">Şimdi yedek al</button></div>
      <div id="yedekDurumIc" class="yk-ic"><div class="dy-bos">Yükleniyor…</div></div></section>
    <div class="barrow"><div class="tabs" id="yedekTabs"></div></div>
    <div class="devlist" id="yedekList"></div>`;
  $("#yedekSimdiBtn").addEventListener("click", yedekSimdiAl);
  $("#yedekTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-yt]"); if (!b) return;
    yedekTurFiltre = b.dataset.yt;
    renderYedekList();
  });
  loadYedekler();
  yedekKayitYukle();
}

// ---- Yedek çalışma kayıtları (yedek_kayit_sema.sql) ----
let YEDEK_KAYIT = null;
const YK_DURUM = { basarili: ["Başarılı", "iyi"], kismi: ["Kısmi", "uyari"], hata: ["Hata", "kotu"], basladi: ["Sürüyor…", "uyari"] };
function yedekDurumCiz() {
  const el = $("#yedekDurumIc"); if (!el) return;
  if (YEDEK_KAYIT === null) { el.innerHTML = `<div class="dy-bos">Çalışma kayıtları yok — yedek_kayit_sema.sql çalıştırıldı mı?</div>`; return; }
  const sinir = Date.now() - 14 * 86400000;
  const l = YEDEK_KAYIT.filter((k) => new Date(k.baslangic).getTime() >= sinir);
  if (!l.length) { el.innerHTML = `<div class="dy-bos">Son 14 günde kayıt yok.</div>`; return; }
  el.innerHTML = `<table class="yk-tablo"><thead><tr><th>Zaman</th><th>Tetik</th><th>Durum</th><th>Süre</th><th>Boyut</th><th>E-posta</th><th>Bellek</th><th>Ayrıntı</th></tr></thead><tbody>${l.map((k) => {
    const [ad, tur] = YK_DURUM[k.durum] || [k.durum, ""];
    const dosya = Array.isArray(k.dosyalar) ? k.dosyalar.length : 0;
    const ayr = k.hata || (dosya ? `${dosya} dosya${k.silinen && k.silinen.length ? ` · ${k.silinen.length} eski dosya silindi` : ""}` : "");
    return `<tr><td>${formatDT(k.baslangic)}</td><td>${{ cron: "Gece", elle: "Elle", bekci: "Bekçi" }[k.tetik] || esc(k.tetik)}</td>
      <td><b class="ss-deger ss-${tur}">${ad}</b></td><td>${k.sure_ms != null ? `${Math.round(k.sure_ms / 1000)} sn` : "—"}</td>
      <td>${k.toplam_bayt ? formatBytes(k.toplam_bayt) : "—"}</td>
      <td>${k.eposta === "ok" ? `✓${k.ek_bayt ? ` (${formatBytes(k.ek_bayt)} ek)` : ""}` : k.eposta ? `<span class="ss-kotu" title="${esc(k.eposta)}">✕</span>` : "—"}</td>
      <td>${k.bellek_mb ? `${k.bellek_mb} MB` : "—"}</td><td class="yk-ayr" title="${esc(ayr)}">${esc(ayr)}</td></tr>`;
  }).join("")}</tbody></table>`;
}
async function yedekKayitYukle() {
  try { YEDEK_KAYIT = await Api.yedekKayitlari(40); } catch (e) { YEDEK_KAYIT = null; }
  yedekDurumCiz();
  yedekUyariGuncelle();
}
async function yedekSimdiAl() {
  const b = $("#yedekSimdiBtn"); if (!b || b.disabled) return;
  if (!(await onayPenceresi({ baslik: "Yedek şimdi alınsın mı?", aciklama: "Tüm geçmiş (CSV) ve son 90 gün (Excel) hazırlanır, Storage'a yazılır ve e-postayla gönderilir. Yarım dakika kadar sürebilir.", onayMetni: "Yedek al" }))) return;
  b.disabled = true; b.textContent = "Yedek alınıyor…";
  try {
    const r = await Api.yedekSimdiAl();
    if (r && r.ok) toast(`Yedek alındı: ${(r.dosyalar || []).length} dosya, ${formatBytes(r.toplam)} · e-posta gönderildi`);
    else toast(`Yedek ${r && r.durum === "kismi" ? "kısmen alındı" : "alınamadı"}: ${(r && (r.hata || [r.depolama !== "ok" ? r.depolama : "", r.eposta !== "ok" ? r.eposta : ""].filter(Boolean).join(" · "))) || "bilinmeyen hata"}`, true);
  } catch (e) {
    toast("Yedek alınamadı", true);
  } finally {
    b.disabled = false; b.textContent = "Şimdi yedek al";
    await Promise.all([yedekKayitYukle(), loadYedekler()]);
  }
}
// Yöneticiye kırmızı şerit: son 26 saatte başarılı (ya da kısmi) günlük
// yedek yoksa ya da son çalışma hata verdiyse. Oturumda kapatılabilir.
let yedekUyariKapali = false;
function yedekUyariGuncelle() {
  let el = $("#yedekUyari");
  const l = YEDEK_KAYIT || [];
  const iyi = l.find((k) => k.tur === "gunluk" && (k.durum === "basarili" || k.durum === "kismi"));
  const son = l.find((k) => k.tur === "gunluk" && k.durum !== "basladi");
  const sorun = isAdmin() && YEDEK_KAYIT !== null && !yedekUyariKapali
    && (!iyi || Date.now() - new Date(iyi.baslangic).getTime() > 26 * 3600000 || (son && son.durum === "hata"));
  if (!sorun) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "yedekUyari"; el.className = "yedek-uyari"; el.setAttribute("role", "alert");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-yu-kapat]")) { yedekUyariKapali = true; el.remove(); return; }
      if (e.target.closest("[data-yu-git]")) { el.remove(); yedekUyariKapali = true; navigate("yedekler"); }
    });
  }
  const neden = son && son.durum === "hata" ? (son.hata || "hata") : "son 26 saatte başarılı yedek yok";
  el.innerHTML = `<span><b>Günlük yedek alınamadı</b> — ${esc(String(neden).slice(0, 140))}</span><button type="button" class="linkbtn" data-yu-git>Yedekler</button><button type="button" class="eh-x" data-yu-kapat aria-label="Kapat">×</button>`;
}

async function loadYedekler() {
  try {
    YEDEKLER_LIST = await Api.listYedekler();
  } catch (e) {
    toast("Yedekler yüklenemedi — yedekler_sema.sql çalıştırıldı mı?", true);
    YEDEKLER_LIST = [];
  }
  if (currentPage !== "yedekler") return;
  renderYedekList();
}

function renderYedekList() {
  const wrap = $("#yedekList"); if (!wrap) return;
  const tabs = $("#yedekTabs");
  if (tabs) {
    tabs.innerHTML = [["hepsi", "Tümü"], ...YEDEK_TURLERI].map(([k, l]) => {
      const n = k === "hepsi" ? YEDEKLER_LIST.length : YEDEKLER_LIST.filter((f) => yedekTuru(f.name) === k).length;
      return `<button class="${yedekTurFiltre === k ? "on" : ""}" data-yt="${k}">${l} <span class="count">${n}</span></button>`;
    }).join("");
  }
  const list = yedekTurFiltre === "hepsi" ? YEDEKLER_LIST : YEDEKLER_LIST.filter((f) => yedekTuru(f.name) === yedekTurFiltre);
  if (!list.length) {
    const ilk = { hepsi: "İlk otomatik yedek gece 02:00'de alınacak.", gunluk: "İlk günlük yedek gece 02:00'de alınacak.",
      haftalik: "İlk haftalık özet Pazartesi 05:00'te oluşur.", aylik: "İlk aylık özet ayın 1'inde 05:00'te oluşur." }[yedekTurFiltre];
    wrap.innerHTML = `<div class="empty"><div class="t">Bu türde henüz dosya yok</div><div class="d">${ilk}</div></div>`;
    return;
  }
  const TUR_AD = Object.fromEntries(YEDEK_TURLERI.map(([k, l]) => [k, l]));
  wrap.innerHTML = list.map((f) => `
    <div class="devrow" style="cursor:default">
      <span class="yedek-tur" data-tur="${yedekTuru(f.name)}">${TUR_AD[yedekTuru(f.name)] || "Diğer"}</span>
      <div><div class="nm">${esc(f.name)}</div><div class="tip">${formatBytes(f.metadata?.size)} · ${formatDT(f.created_at)}</div></div>
      <div class="grow"></div>
      <button class="act" data-indir="${esc(f.name)}">İndir</button>
    </div>`).join("");
  wrap.querySelectorAll("[data-indir]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const url = await Api.getYedekIndirLink(btn.dataset.indir);
        window.open(url, "_blank");
      } catch (e) {
        toast("İndirme linki alınamadı", true);
      }
    };
  });
}

// ================================================================
// İSTATİSTİKLER (yönetim) — canlı veritabanından, sayfa her açıldığında
// ve "Yenile"de yeniden hesaplanır (yedek dosyalarından DEĞİL). Hesap
// sunucuda: istatistik() (ek_ozellikler_sema.sql).
// ================================================================
const IST_ARALIKLAR = [["hafta", "Bu hafta"], ["ay", "Bu ay"], ["3ay", "Son 3 ay"], ["ozel", "Özel aralık"]];
let istAralik = "ay", istPeriyot = "week", istOzelBas = "", istOzelBit = "";
let istSeq = 0;

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseYmd(str) {
  const [y, m, d] = String(str).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}
// Seçili aralık → [bas, bit] ("YYYY-AA-GG", ikisi de dahil). Hafta Pazartesi başlar.
function istAralikTarihleri() {
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  if (istAralik === "hafta") {
    const bas = new Date(bugun); bas.setDate(bas.getDate() - ((bas.getDay() + 6) % 7));
    return [ymd(bas), ymd(bugun)];
  }
  if (istAralik === "ay") return [ymd(new Date(bugun.getFullYear(), bugun.getMonth(), 1)), ymd(bugun)];
  if (istAralik === "3ay") return [ymd(new Date(bugun.getFullYear(), bugun.getMonth() - 2, 1)), ymd(bugun)];
  return [istOzelBas, istOzelBit];
}
function fmtSure(saat) {
  if (saat === null || saat === undefined) return "—";
  const h = Number(saat);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} dk`;
  if (h < 48) return `${h.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} sa`;
  return `${(h / 24).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} gün`;
}
function fmtGun(str) {
  return parseYmd(str).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}
// Dönem etiketi; ilk/son hafta aralığın dışına taşıyorsa kırpılmış haliyle.
function donemEtiketi(d, per, bas, bit) {
  const t = parseYmd(d);
  if (per === "month") return t.toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
  const son = new Date(t); son.setDate(son.getDate() + 6);
  const b0 = parseYmd(bas), b1 = parseYmd(bit);
  const f = (x) => x.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  return `${f(t < b0 ? b0 : t)} – ${f(son > b1 ? b1 : son)}`;
}

function renderIstatistiklerPage() {
  if (!istOzelBas) [istOzelBas, istOzelBit] = istAralikTarihleri();
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>İstatistikler</h1>
      <div class="sub">Canlı veritabanından — her açılışta yeniden hesaplanır.</div>
      <div class="spacer"></div>
      <button class="btn-ghost btn-sm" id="istYenile">Yenile</button>
    </div>
    <div class="barrow">
      <div class="tabs" id="istAralik">
        ${IST_ARALIKLAR.map(([k, l]) => `<button class="${istAralik === k ? "on" : ""}" data-ar="${k}">${l}</button>`).join("")}
      </div>
      <div class="ist-ozel${istAralik === "ozel" ? "" : " hidden"}" id="istOzel">
        <input type="date" class="finput" id="istBas" value="${istOzelBas}" aria-label="Başlangıç">
        <span>–</span>
        <input type="date" class="finput" id="istBit" value="${istOzelBit}" aria-label="Bitiş">
        <button class="btn-ghost btn-sm" id="istUygula">Uygula</button>
      </div>
      <div class="grow"></div>
      <div class="tabs" id="istPeriyot">
        <button class="${istPeriyot === "week" ? "on" : ""}" data-p="week">Haftalık</button>
        <button class="${istPeriyot === "month" ? "on" : ""}" data-p="month">Aylık</button>
      </div>
    </div>
    <div class="ist-wrap" id="istIcerik"><div class="ist-mesaj">Hesaplanıyor…</div></div>`;

  $("#istAralik").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ar]"); if (!b) return;
    istAralik = b.dataset.ar;
    $$("#istAralik button").forEach((x) => x.classList.toggle("on", x.dataset.ar === istAralik));
    $("#istOzel").classList.toggle("hidden", istAralik !== "ozel");
    if (istAralik !== "ozel") loadIstatistik();
  });
  $("#istUygula").addEventListener("click", () => {
    istOzelBas = $("#istBas").value; istOzelBit = $("#istBit").value;
    loadIstatistik();
  });
  $("#istPeriyot").addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]"); if (!b) return;
    istPeriyot = b.dataset.p;
    $$("#istPeriyot button").forEach((x) => x.classList.toggle("on", x.dataset.p === istPeriyot));
    loadIstatistik();
  });
  $("#istYenile").addEventListener("click", loadIstatistik);
  loadIstatistik();
}

async function loadIstatistik() {
  const el = $("#istIcerik"); if (!el) return;
  // Özel aralıkta tarih kutularındaki GÜNCEL değer (Uygula'ya basılmadan
  // dönem değiştirilse de).
  if (istAralik === "ozel" && $("#istBas")) { istOzelBas = $("#istBas").value; istOzelBit = $("#istBit").value; }
  const [bas, bit] = istAralikTarihleri();
  if (!bas || !bit || bas > bit) { el.innerHTML = `<div class="ist-mesaj">Geçerli bir tarih aralığı seç (başlangıç ≤ bitiş).</div>`; return; }
  const seq = ++istSeq;
  el.classList.add("yukleniyor");
  try {
    // Önce kalem odaklı sürüm (istatistik_teslim_sema.sql); yoksa eski görünüm.
    const v2 = typeof Api.istatistikV2 === "function" ? await Api.istatistikV2(bas, bit, istPeriyot) : null;
    if (seq !== istSeq || currentPage !== "istatistikler") return;
    if (v2 && v2.surum >= 2) {
      IST = v2; istAraligi = [bas, bit];
      istTestSecili = null; istKisiSecili = null;
      el.innerHTML = istatistikV2HTML(v2);
      istOlaylariBagla(el);
      istFaturaKartiYukle(bas, bit, seq);
      istStokBlokYukle(bas, bit, seq);
      return;
    }
    IST = null;
    const s = await Api.istatistik(bas, bit, istPeriyot);
    if (seq !== istSeq || currentPage !== "istatistikler") return;
    el.innerHTML = istatistikHTML(s);
  } catch (e) {
    if (seq !== istSeq) return;
    const msg = e && e.code === "42501" ? "İstatistikleri görme yetkiniz yok."
      : e && (e.code === "PGRST202" || e.code === "42883") ? "istatistik() bulunamadı — ek_ozellikler_sema.sql çalıştırıldı mı?"
      : "İstatistikler yüklenemedi.";
    el.innerHTML = `<div class="ist-mesaj hata">${esc(msg)}</div>`;
  } finally {
    if (seq === istSeq) el.classList.remove("yukleniyor");
  }
}

// ================================================================
// İSTATİSTİKLER v2 (istatistik_teslim_sema.sql → istatistik_v2): kalem
// odaklı; tüm hesap sunucuda, buraya yalnız toplanmış sonuç gelir. Her
// tablo başlığa tıklayınca sıralanır ve Excel'e aktarılır (istTablo).
// ================================================================
let IST = null;                 // son istatistik_v2 sonucu
let istAraligi = ["", ""];      // [bas, bit] — sonuç hangi aralığın
const IST_TAB = {};             // tablo kimliği → { cols, rows, excel, sira, tikla, secili }
let istTestGrup = "", istTestAra = "", istKisiRol = "isteyen", istSureBoyut = "grup";
let istTestSecili = null, istKisiSecili = null, istDetaySeq = 0;
const IST_GUNLER = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const istN = (x) => Number(x || 0).toLocaleString("tr-TR");
const istOran = (x) => (x === null || x === undefined ? "—" : `%${Number(x).toLocaleString("tr-TR")}`);
const istGrupAd = (kod) => (IST && (IST.gruplar || []).find((g) => g.kod === kod)?.ad) || TIP[kod] || kod || "—";
const istGrupKisa = (g) => g.kisa_ad || g.ad || g.kod;
const istOnc = (p) => (PRIO[p] ? PRIO[p][1] : p);
const istEkipAd = (e) => (e ? EKIP_AD[e] || e : "(ekipsiz)");
// Önceki eşit döneme göre değişim. ters: artış kötü (süreler).
function istDegisim(cur, prev, ters = false) {
  if (prev === null || prev === undefined || cur === null || cur === undefined) return "";
  const c = Number(cur), p = Number(prev);
  if (!p) return c ? `<span class="ist-deg yeni" title="Önceki dönemde yoktu">yeni</span>` : "";
  const d = Math.round(((c - p) / p) * 100);
  const ipucu = `Önceki eşit dönem: ${Number(p).toLocaleString("tr-TR")}`;
  if (!d) return `<span class="ist-deg" title="${esc(ipucu)}">±%0</span>`;
  const renk = ters ? (d > 0 ? " kotu" : " iyi") : "";
  return `<span class="ist-deg ${d > 0 ? "art" : "az"}${renk}" title="${esc(ipucu)}">${d > 0 ? "▲" : "▼"} %${Math.abs(d).toLocaleString("tr-TR")}</span>`;
}
const istDegisimSayi = (cur, prev) => (prev ? Math.round(((Number(cur) - Number(prev)) / Number(prev)) * 100) : null);
// Kişi: kısaltma + tam ad (dar alanda yalnız kısaltma; tam ad ipucunda).
function istKisiHTML(k) {
  const ad = k.ad || "—";
  return `<span class="ist-kisi" title="${esc(ad)}">${k.kisaltma ? `<span class="kisa-chip">${esc(k.kisaltma)}</span>` : ""}<span class="tam${k.kisaltma ? "" : " yalniz"}">${esc(ad)}</span></span>`;
}

// ---------------- Sıralanabilir + Excel'e aktarılabilir tablo ----------------
// cols: [{ k, l, sayi, deger(r), html(r), excel(r), sinif, ipucu }]
function istTablo(id, { cols, rows, excel, sira, tikla, secili, ozetSatir }) {
  IST_TAB[id] = { cols, rows, excel, sira: (IST_TAB[id] && IST_TAB[id].sira) || sira || null, tikla, secili, ozetSatir };
  return `<div class="ist-tablo-kap" data-ist-tablo="${id}">${istTabloIc(id)}</div>`;
}
const istDeger = (c, r) => (c.deger ? c.deger(r) : r[c.k]);
function istSirali(t) {
  const s = t.sira, c = s && t.cols.find((x) => x.k === s.k);
  if (!c) return t.rows.slice();
  const yon = s.yon === "asc" ? 1 : -1;
  return t.rows.slice().sort((a, b) => {
    const x = istDeger(c, a), y = istDeger(c, b);
    const xb = x === null || x === undefined || x === "", yb = y === null || y === undefined || y === "";
    if (xb || yb) return xb && yb ? 0 : xb ? 1 : -1; // boşlar her zaman sonda
    if (typeof x === "number" && typeof y === "number") return (x - y) * yon;
    return String(x).localeCompare(String(y), "tr", { numeric: true, sensitivity: "base" }) * yon;
  });
}
function istTabloIc(id) {
  const t = IST_TAB[id];
  const s = t.sira || {};
  const rows = istSirali(t);
  const hucre = (c, r) => (c.html ? c.html(r) : esc(String(istDeger(c, r) ?? "—")));
  return `<div class="ist-tablo-ust"><span class="ist-tablo-say">${istN(t.rows.length)} satır</span>
      <button type="button" class="btn-ghost btn-sm" data-ist-excel="${id}">${EXCEL_IKON} Excel'e aktar</button></div>
    <div class="ist-tablo"><table>
      <thead><tr>${t.cols.map((c) => `<th class="${c.sayi ? "sayi" : ""}${c.sinif ? ` ${c.sinif}` : ""}" ${c.ipucu ? `title="${esc(c.ipucu)}"` : ""}
        aria-sort="${c.k === s.k ? (s.yon === "asc" ? "ascending" : "descending") : "none"}"><button type="button" class="ist-sira${c.k === s.k ? ` on ${s.yon}` : ""}" data-ist-sira="${id}" data-k="${c.k}">${c.l}</button></th>`).join("")}</tr></thead>
      <tbody>${t.ozetSatir ? `<tr class="ist-ozet-satir">${t.cols.map((c) => `<td class="${c.sayi ? "sayi" : ""}${c.sinif ? ` ${c.sinif}` : ""}">${hucre(c, t.ozetSatir)}</td>`).join("")}</tr>` : ""}
      ${rows.length ? rows.map((r) => `<tr${t.tikla ? ` class="tiklanir${t.secili && t.secili(r) ? " secili" : ""}" data-ist-satir="${id}" data-i="${t.rows.indexOf(r)}" tabindex="0"` : ""}>${t.cols.map((c) => `<td class="${c.sayi ? "sayi" : ""}${c.sinif ? ` ${c.sinif}` : ""}">${hucre(c, r)}</td>`).join("")}</tr>`).join("")
        : `<tr><td colspan="${t.cols.length}" class="ist-bos">Bu aralıkta kayıt yok.</td></tr>`}</tbody>
    </table></div>`;
}
function istTabloYenile(id) {
  const kap = document.querySelector(`[data-ist-tablo="${id}"]`);
  if (kap && IST_TAB[id]) kap.innerHTML = istTabloIc(id);
}
function istExcel(id) {
  const t = IST_TAB[id]; if (!t) return;
  const satirlar = (t.ozetSatir ? [t.ozetSatir] : []).concat(istSirali(t));
  const duz = (h) => String(h).replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim();
  exportToExcel(satirlar, t.cols.map((c) => ({ label: c.excelL || duz(c.l), value: (r) => { const v = c.excel ? c.excel(r) : istDeger(c, r); return v === null || v === undefined ? "" : v; } })),
    `istatistik_${t.excel || id}_${istAraligi[0]}_${istAraligi[1]}`);
}

// ---------------- Sayfa ----------------
// "Fatura girilemedi" (fatura_girilemedi_sema.sql) — ayrı, hafif çağrı.
async function istFaturaKartiYukle(bas, bit, seq) {
  let f = null;
  try { f = typeof Api.istatistikFatura === "function" ? await Api.istatistikFatura(bas, bit) : null; } catch (e) { f = null; }
  const el = $("#istFaturaKart");
  if (!f || !el || seq !== istSeq) return;
  const sebep = (f.sebepler || []).map((x) => `${esc(x.sebep)}: ${istN(x.n)}`).join(" · ");
  el.innerHTML = `<div class="k">Fatura girilemedi</div><div class="v">${istN(f.girilemedi)}</div><div class="a">faturalanacak ${istN(f.toplam)} istem içinde ${istOran(f.oran)}${sebep ? ` · ${sebep}` : ""}${f.bekliyor ? ` · ${istN(f.bekliyor)} bekliyor` : ""}</div>`;
  el.classList.remove("hidden");
}
function istatistikV2HTML(s) {
  const o = s.ozet || {}, on = s.onceki || {}, tsl = s.teslim || {};
  const per = s.aralik?.periyot || istPeriyot;
  const bas = String(s.aralik?.bas || ""), bit = String(s.aralik?.bit || "");
  const sTum = (s.sureler || []).find((x) => x.boyut === "tumu") || {};
  const takipTarih = tsl.takip_baslangic ? new Date(tsl.takip_baslangic).toLocaleDateString("tr-TR") : "—";
  const kart = (lbl, val, alt, deg, cls = "") => `<div class="ist-kart${cls}"><div class="k">${lbl}</div><div class="v">${val}${deg ? ` ${deg}` : ""}</div>${alt ? `<div class="a">${alt}</div>` : ""}</div>`;
  const onceki = s.aralik?.onceki_bas ? `${fmtGun(String(s.aralik.onceki_bas))} – ${fmtGun(String(s.aralik.onceki_bit))}` : "";
  return `
    <div class="ist-aralik">${esc(fmtGun(bas))} – ${esc(fmtGun(bit))}${onceki ? ` <span class="ist-onceki">· değişimler önceki eşit döneme göre (${esc(onceki)})</span>` : ""}</div>
    <div class="ist-kartlar">
      ${kart("Kalem", istN(o.kalem), `test × blok${o.tekrar ? ` · ${istN(o.tekrar)} tekrar dahil` : ""}`, istDegisim(o.kalem, on.kalem), " buyuk")}
      ${kart("İstem", istN(o.istem), "İstek Ver işlemi", istDegisim(o.istem, on.istem))}
      ${kart("Vaka", istN(o.vaka), "benzersiz patoloji no", istDegisim(o.vaka, on.vaka))}
      ${kart("Vaka başına test", o.vaka_basina == null ? "—" : Number(o.vaka_basina).toLocaleString("tr-TR"), "kalem ÷ vaka", istDegisim(o.vaka_basina, on.vaka_basina))}
      ${kart("Tamamlanan", istN(o.tamamlanan), "aralıkta tamamlanan; bir kısmı önceki dönemde istenmiş olabilir", istDegisim(o.tamamlanan, on.tamamlanan))}
      ${kart("Ort. tamamlanma", fmtSure(o.ort_saat), o.medyan_saat != null ? `medyan ${fmtSure(o.medyan_saat)} · istem → tamamlama` : "istem → tamamlama", istDegisim(o.ort_saat, on.ort_saat, true))}
      ${kart("Şu an açık", istN(o.acik), "Bekleyen + İşlemde (bugün)")}
      ${o.lam != null ? kart("Lam", istN(o.lam), `kalemlerin adetleri toplamı${Number(o.lam) > Number(o.kalem || 0) ? ` · ${istN(Number(o.lam) - Number(o.kalem || 0))} ek lam` : ""}`, istDegisim(o.lam, on.lam)) : ""}
      <div class="ist-kart hidden" id="istFaturaKart"></div>
      ${o.kirmizi != null ? kart("Kırmızı kromojen", istN(o.kirmizi), `İHK kalemi${o.kalem ? ` · kalemlerin %${(Math.round((Number(o.kirmizi) / Number(o.kalem)) * 1000) / 10).toLocaleString("tr-TR")}` : ""}`, istDegisim(o.kirmizi, on.kirmizi)) : ""}
    </div>
    <div class="ist-kartlar ist-teslim-kartlar">
      ${kart("Tamamlanma → teslim", fmtSure(sTum.teslim?.ort), `${sTum.teslim?.med != null ? `medyan ${fmtSure(sTum.teslim.med)} · ` : ""}${istN(sTum.teslim?.n)} teslim (aralıkta, yalnız teslim alınanlar)<br><b>Teslim alma oranı: ${istOran(tsl.oran)}</b> — aralıkta tamamlananların kaçı teslim alındı (${istN(tsl.aralik_alinan)} / ${istN(Number(tsl.aralik_alinan || 0) + Number(tsl.aralik_kayit_yok || 0))}${tsl.aralik_sonucsuz ? `; ${istN(tsl.aralik_sonucsuz)} kalemin ${tsl.kayit_yok_gun} günü dolmadı, sayılmadı` : ""})`)}
      ${kart("Teslim bekliyor", istN(tsl.bekliyor), `tamamlanalı ${tsl.kayit_yok_gun || 7} günden az${tsl.gecikmis ? ` · ${istN(tsl.gecikmis)} kalem ${tsl.gecikme_saat} saati geçti` : ""}`)}
      ${kart(`Teslim kaydı yok (${tsl.kayit_yok_gun || 7}+ gün)`, istN(tsl.kayit_yok), "tamamlanalı en az bu kadar gün; teslim alınmamış")}
    </div>
    <div class="ist-not ist-kural">Teslim sayıları "Teslim al" düğmesinin kuralıyla sayılır: <b>Tamamlandı</b> durumunda, teslim takibinin başladığı <b>${esc(takipTarih)}</b>'den sonra tamamlanmış ve teslim alınmamış kalemler (bugün itibarıyla). Tamamlanma zamanı yalnız kalemin tamamlanma kaydından alınır.</div>

    <section class="ist-blok hidden" id="istStokBlok"></section>

    <section class="ist-blok" id="istTestBlok">
      <div class="ist-blok-bas"><div class="m-label">Test bazında</div>
        <div class="grow"></div>
        <select class="finput ist-sec" id="istTestGrup" aria-label="Grup filtresi"><option value="">Tüm gruplar</option>${(s.gruplar || []).map((g) => `<option value="${esc(g.kod)}" ${g.kod === istTestGrup ? "selected" : ""}>${esc(g.ad)}</option>`).join("")}</select>
        <input class="finput ist-ara" id="istTestAra" type="search" placeholder="Test ara…" value="${esc(istTestAra)}" aria-label="Test ara">
      </div>
      <div id="istTestIcerik">${istTestlerHTML()}</div>
      <div id="istTestDetay" class="ist-detay hidden"></div>
    </section>

    <section class="ist-blok" id="istKisiBlok">
      <div class="ist-blok-bas"><div class="m-label">Kişi bazında</div>
        <div class="grow"></div>
        <div class="tabs ist-tabs" id="istKisiRol"><button type="button" data-rol="isteyen" class="${istKisiRol === "isteyen" ? "on" : ""}">İsteyen (girişi yapan)</button><button type="button" data-rol="uzman" class="${istKisiRol === "uzman" ? "on" : ""}">Uzman (adına)</button></div>
      </div>
      <div id="istKisiIcerik">${istKisilerHTML()}</div>
      <div id="istKisiDetay" class="ist-detay hidden"></div>
    </section>

    <div class="ist-dagilim">
      <section class="ist-blok"><div class="m-label">Teknisyen / kişi iş yükü</div>
        <div class="ist-alt">Aralıkta kimin kaç kalemi İşleme aldığı ve tamamladığı (durum geçmişinden).</div>
        ${istTablo("isyuku", {
          excel: "is_yuku", sira: { k: "tamamladi", yon: "desc" },
          rows: s.is_yuku?.kisiler || [],
          cols: [
            { k: "ad", l: "Kişi", html: istKisiHTML },
            { k: "ekip", l: "Ekip", deger: (r) => istEkipAd(r.ekip) },
            { k: "isleme", l: "İşleme aldı", sayi: true, html: (r) => istN(r.isleme) },
            { k: "tamamladi", l: "Tamamladı", sayi: true, html: (r) => istN(r.tamamladi) },
          ] })}
      </section>
      <section class="ist-blok"><div class="m-label">Ekip bazında</div>
        <div class="ist-alt">Ekip toplamı; kişinin bugünkü ekibine göre.</div>
        ${istTablo("ekip", {
          excel: "ekip", sira: { k: "tamamladi", yon: "desc" },
          rows: s.is_yuku?.ekipler || [],
          cols: [
            { k: "ekip", l: "Ekip", deger: (r) => istEkipAd(r.ekip) },
            { k: "kisi", l: "Kişi", sayi: true, html: (r) => istN(r.kisi) },
            { k: "isleme", l: "İşleme aldı", sayi: true, html: (r) => istN(r.isleme) },
            { k: "tamamladi", l: "Tamamladı", sayi: true, html: (r) => istN(r.tamamladi) },
          ] })}
      </section>
    </div>

    <section class="ist-blok" id="istSureBlok">
      <div class="ist-blok-bas"><div class="m-label">Süreler</div>
        <div class="grow"></div>
        <div class="tabs ist-tabs" id="istSureBoyut"><button type="button" data-b="grup" class="${istSureBoyut === "grup" ? "on" : ""}">Gruba göre</button><button type="button" data-b="oncelik" class="${istSureBoyut === "oncelik" ? "on" : ""}">Önceliğe göre</button></div>
      </div>
      <div class="ist-alt">Aralıkta tamamlanan kalemler. <b>Bekleme</b>: istem → işleme alma · <b>İşlem</b>: işleme alma → tamamlama · <b>Teslim</b>: tamamlama → teslim (aralıkta teslim alınanlar). Ortalama, medyan ve %90'lık dilim (kalemlerin %90'ı bu süreden kısa).</div>
      <div id="istSureIcerik">${istSurelerHTML()}</div>
    </section>

    <div class="ist-dagilim">
      <section class="ist-blok"><div class="m-label">Açık iş yaşlanması</div>
        <div class="ist-alt">Şu an açık (Bekleyen + İşlemde) kalemler, istenmesinden bu yana geçen güne göre. Tarih aralığından bağımsız (bugün).</div>
        ${istYaslanmaHTML(s)}
      </section>
      <section class="ist-blok"><div class="ist-blok-bas"><div class="m-label">Yoğunluk</div><div class="grow"></div>
        <button type="button" class="btn-ghost btn-sm" data-ist-yogunluk-excel>${EXCEL_IKON} Excel'e aktar</button></div>
        <div class="ist-alt">İstenen kalem sayısı — haftanın günü × saat.</div>
        ${istYogunlukHTML(s)}
      </section>
    </div>

    <section class="ist-blok"><div class="m-label">${per === "month" ? "Aylık" : "Haftalık"} döküm</div>
      ${istDokumHTML(s, per, bas, bit)}
    </section>
    <div class="ist-not">Kalem, istem, vaka, test ve kişi sayıları istendiği döneme sayılır. Tamamlanma süresi ve "Tamamlanan" tamamlandığı döneme sayılır; tamamlanma zamanı yalnız durum geçmişindeki "Tamamlandı" kaydından alınır (kaydı olmayan eski kalemler süre hesaplarına girmez). Silinmiş kalemler sayılmaz.</div>`;
}

function istTestlerHTML() {
  const s = IST; if (!s) return "";
  const q = aramaNorm(istTestAra);
  const rows = (s.testler || []).filter((t) => (!istTestGrup || t.grup === istTestGrup) && (!q || aramaNorm(t.ad).includes(q)));
  const top = rows.slice().sort((a, b) => b.kalem - a.kalem).slice(0, 15);
  const max = Math.max(1, ...top.map((t) => t.kalem));
  return `${top.length ? `<div class="ist-top"><div class="ist-alt">En çok istenen ${top.length} test (kalem)</div>${top.map((t) => `<button type="button" class="ist-bar ist-bar-btn" data-ist-test="${esc(t.key)}">
        <div class="l"><span class="ad" title="${esc(t.ad)}">${esc(t.ad)}</span></div>
        <div class="b"><i style="width:${((t.kalem / max) * 100).toFixed(1)}%"></i></div>
        <div class="n">${istN(t.kalem)}</div></button>`).join("")}</div>` : ""}
    ${istTablo("testler", {
      excel: "testler", sira: { k: "kalem", yon: "desc" }, rows,
      tikla: (r) => istTestDetay(r.key), secili: (r) => r.key === istTestSecili,
      cols: [
        { k: "ad", l: "Test", html: (r) => `<b>${esc(r.ad)}</b>` },
        { k: "grup", l: "Grup", deger: (r) => istGrupAd(r.grup) },
        { k: "kalem", l: "Kalem", sayi: true, html: (r) => istN(r.kalem) },
        { k: "vaka", l: "Vaka", sayi: true, html: (r) => istN(r.vaka) },
        { k: "degisim", l: "Değişim", sayi: true, ipucu: "Kalem sayısının önceki eşit döneme göre değişimi", deger: (r) => istDegisimSayi(r.kalem, r.onceki),
          html: (r) => istDegisim(r.kalem, r.onceki) || `<span class="sifir">—</span>`, excel: (r) => (r.onceki ? istDegisimSayi(r.kalem, r.onceki) : "") },
        { k: "onceki", l: "Önceki dönem", sayi: true, html: (r) => istN(r.onceki) },
        { k: "ort", l: "Ort. süre", sayi: true, deger: (r) => r.sure?.ort ?? null, html: (r) => fmtSure(r.sure?.ort), ipucu: "Aralıkta tamamlananlar: istem → tamamlama" },
        { k: "med", l: "Medyan", sayi: true, deger: (r) => r.sure?.med ?? null, html: (r) => fmtSure(r.sure?.med) },
        { k: "tekrar", l: "Tekrar", sayi: true, html: (r) => istN(r.tekrar) },
        { k: "tekrar_oran", l: "Tekrar %", sayi: true, deger: (r) => (r.kalem ? Math.round((r.tekrar / r.kalem) * 100) : null), html: (r) => (r.kalem ? istOran(Math.round((r.tekrar / r.kalem) * 100)) : "—") },
        ...((s.testler || []).some((t) => t.kirmizi != null) ? [{ k: "kirmizi", l: "Kırmızı", sayi: true, ipucu: "Kırmızı kromojenle istenen kalem", html: (r) => (r.kirmizi ? `<span class="krom-sayi">${istN(r.kirmizi)}</span>` : `<span class="sifir">0</span>`) }] : []),
      ] })}`;
}

function istKisilerHTML() {
  const s = IST; if (!s) return "";
  const rows = (s.kisiler && s.kisiler[istKisiRol]) || [];
  return istTablo("kisiler", {
    excel: istKisiRol === "uzman" ? "uzman_adina" : "isteyen", sira: { k: "kalem", yon: "desc" }, rows,
    tikla: (r) => istKisiDetay(r), secili: (r) => istKisiSecili === `${istKisiRol}:${r.id || ""}`,
    cols: [
      { k: "ad", l: istKisiRol === "uzman" ? "Uzman (adına)" : "İsteyen (girişi yapan)", html: istKisiHTML },
      { k: "kalem", l: "Kalem", sayi: true, html: (r) => istN(r.kalem) },
      { k: "istem", l: "İstem", sayi: true, html: (r) => istN(r.istem) },
      { k: "teslim_oran", l: "Teslim alma oranı", sayi: true,
        ipucu: `Aralıkta tamamlanan ve sonucu belli olan kalemlerin (teslim alınan + ${s.teslim?.kayit_yok_gun || 7}+ gündür kaydı olmayan) kaçı teslim alındı — her kalem yalnız ${istKisiRol === "uzman" ? "adına istenen uzmana" : "isteyene"} sayılır`,
        html: (r) => (r.teslim_taban ? `${istOran(r.teslim_oran)} <small class="ist-kucuk">${istN(r.teslim_alinan)}/${istN(r.teslim_taban)}</small>` : `<span class="sifir">—</span>`),
        excel: (r) => (r.teslim_taban ? r.teslim_oran : "") },
    ] });
}

function istSurelerHTML() {
  const s = IST; if (!s) return "";
  const l = s.sureler || [];
  const tum = l.find((x) => x.boyut === "tumu");
  const rows = l.filter((x) => x.boyut === istSureBoyut);
  if (istSureBoyut === "oncelik") rows.sort((a, b) => ["rutin", "acil", "stat"].indexOf(a.anahtar) - ["rutin", "acil", "stat"].indexOf(b.anahtar));
  const m = (alan, olcu) => ({ k: `${alan}_${olcu}`, sayi: true, deger: (r) => r[alan]?.[olcu] ?? null, html: (r) => fmtSure(r[alan]?.[olcu]), excel: (r) => r[alan]?.[olcu] ?? "" });
  const ad = (r) => (r.boyut === "tumu" ? "Tümü" : istSureBoyut === "oncelik" ? istOnc(r.anahtar) : istGrupAd(r.anahtar));
  return istTablo("sureler", {
    excel: istSureBoyut === "oncelik" ? "sureler_oncelik" : "sureler_grup", sira: { k: "bekleme_n", yon: "desc" }, rows, ozetSatir: tum,
    cols: [
      { k: "anahtar", l: istSureBoyut === "oncelik" ? "Öncelik" : "Grup", deger: ad, sinif: "ist-ilk" },
      { k: "bekleme_n", l: "Kalem", sayi: true, deger: (r) => r.toplam?.n ?? 0, html: (r) => istN(r.toplam?.n) },
      { ...m("bekleme", "ort"), l: "Bekleme<br>ort." }, { ...m("bekleme", "med"), l: "Bekleme<br>medyan" }, { ...m("bekleme", "p90"), l: "Bekleme<br>%90" },
      { ...m("islem", "ort"), l: "İşlem<br>ort." }, { ...m("islem", "med"), l: "İşlem<br>medyan" }, { ...m("islem", "p90"), l: "İşlem<br>%90" },
      { k: "teslim_n", l: "Teslim", sayi: true, deger: (r) => r.teslim?.n ?? 0, html: (r) => istN(r.teslim?.n) },
      { ...m("teslim", "ort"), l: "Teslim<br>ort." }, { ...m("teslim", "med"), l: "Teslim<br>medyan" }, { ...m("teslim", "p90"), l: "Teslim<br>%90" },
    ].map((c) => ({ ...c, excelL: String(c.l).replace("<br>", " ") })) });
}

function istYaslanmaHTML(s) {
  const rows = s.yaslanma || [];
  const top = rows.reduce((a, r) => { ["d0", "d1", "d3", "d7", "d14", "toplam"].forEach((k) => { a[k] = (a[k] || 0) + Number(r[k] || 0); }); return a; }, { grup: "" });
  const hucre = (k, uyari) => (r) => (Number(r[k]) ? `<span class="${uyari}">${istN(r[k])}</span>` : `<span class="sifir">0</span>`);
  return istTablo("yaslanma", {
    excel: "acik_is_yaslanma", sira: { k: "toplam", yon: "desc" }, rows, ozetSatir: rows.length > 1 ? top : null,
    cols: [
      { k: "grup", l: "Grup", deger: (r) => (r.grup === "" ? "Tümü" : istGrupAd(r.grup)), sinif: "ist-ilk" },
      { k: "d0", l: "0–1 gün", sayi: true, html: hucre("d0", "") },
      { k: "d1", l: "1–3", sayi: true, html: hucre("d1", "") },
      { k: "d3", l: "3–7", sayi: true, html: hucre("d3", "ist-yas1") },
      { k: "d7", l: "7–14", sayi: true, html: hucre("d7", "ist-yas2") },
      { k: "d14", l: "14+", sayi: true, html: hucre("d14", "ist-yas3") },
      { k: "toplam", l: "Toplam", sayi: true, html: (r) => `<b>${istN(r.toplam)}</b>` },
    ] });
}

function istYogunlukVeri(s) {
  const m = Array.from({ length: 7 }, () => Array(24).fill(0));
  (s.yogunluk || []).forEach((x) => { if (x.g >= 1 && x.g <= 7 && x.s >= 0 && x.s < 24) m[x.g - 1][x.s] = Number(x.n) || 0; });
  return m;
}
function istYogunlukHTML(s) {
  const m = istYogunlukVeri(s);
  const max = Math.max(1, ...m.flat());
  const toplamSaat = Array.from({ length: 24 }, (_, h) => m.reduce((a, g) => a + g[h], 0));
  return `<div class="ist-isi" role="table" aria-label="Haftanın günü ve saate göre istenen kalem">
      <div class="ist-isi-satir ist-isi-bas" role="row"><span role="columnheader"></span>${Array.from({ length: 24 }, (_, h) => `<span role="columnheader">${h % 3 === 0 ? h : ""}</span>`).join("")}<span role="columnheader">Σ</span></div>
      ${m.map((g, i) => `<div class="ist-isi-satir" role="row"><span class="gun" role="rowheader">${IST_GUNLER[i]}</span>${g.map((n, h) => `<span role="cell" class="hc" style="--y:${n ? Math.max(10, Math.round(Math.sqrt(n / max) * 100)) : 0}%" title="${IST_GUNLER[i]} ${iki(h)}:00–${iki(h)}:59 · ${istN(n)} kalem">${n ? "" : ""}</span>`).join("")}<span class="top" role="cell">${istN(g.reduce((a, b) => a + b, 0))}</span></div>`).join("")}
      <div class="ist-isi-satir ist-isi-alt" role="row"><span class="gun" role="rowheader">Σ</span>${toplamSaat.map((n, h) => `<span role="cell" title="${iki(h)}:00 · ${istN(n)} kalem">${n ? istN(n) : ""}</span>`).join("")}<span></span></div>
    </div>
    <div class="ist-isi-lejant"><span>az</span><i></i><span>çok (en yoğun saat: ${istN(max === 1 && !m.flat().some(Boolean) ? 0 : max)} kalem)</span></div>`;
}
function istYogunlukExcel() {
  if (!IST) return;
  const m = istYogunlukVeri(IST);
  exportToExcel(m.map((g, i) => ({ gun: IST_GUNLER[i], g })), [{ label: "Gün", value: (r) => r.gun }]
    .concat(Array.from({ length: 24 }, (_, h) => ({ label: `${iki(h)}:00`, value: (r) => r.g[h] })))
    .concat([{ label: "Toplam", value: (r) => r.g.reduce((a, b) => a + b, 0) }]), `istatistik_yogunluk_${istAraligi[0]}_${istAraligi[1]}`);
}

// Döküm: gruplar veritabanından (aktif olanlar + aralıkta kalemi olan pasifler).
function istDokumHTML(s, per, bas, bit) {
  const d = s.donemler || [];
  const dolu = new Set(d.flatMap((x) => Object.keys(x.tipler || {})));
  const gruplar = (s.gruplar || []).filter((g) => g.aktif !== false || dolu.has(g.kod));
  dolu.forEach((k) => { if (!gruplar.some((g) => g.kod === k)) gruplar.push({ kod: k, ad: TIP[k] || k }); });
  const sayi = (k, l, ipucu) => ({ k, l, sayi: true, ipucu, html: (r) => (r[k] ? istN(r[k]) : `<span class="sifir">0</span>`) });
  const sure = (k, l) => ({ k, l, sayi: true, deger: (r) => r[k] ?? null, html: (r) => fmtSure(r[k]), excel: (r) => r[k] ?? "" });
  const top = d.reduce((a, r) => {
    ["kalem", "istem", "vaka", "tekrar", "tamamlanan", "teslim"].forEach((k) => { a[k] = (a[k] || 0) + Number(r[k] || 0); });
    Object.entries(r.tipler || {}).forEach(([g, n]) => { a.tipler[g] = (a.tipler[g] || 0) + Number(n); });
    return a;
  }, { d: "", tipler: {} });
  top.ort_saat = s.ozet?.ort_saat; top.medyan_saat = s.ozet?.medyan_saat;
  const tS = (s.sureler || []).find((x) => x.boyut === "tumu") || {};
  top.teslim_ort_saat = tS.teslim?.ort ?? null; top.teslim_medyan_saat = tS.teslim?.med ?? null;
  top.vaka = s.ozet?.vaka; top.istem = s.ozet?.istem; // benzersiz sayılar dönem toplamı değildir
  return `<div class="ist-dokum">${istTablo("dokum", {
    excel: per === "month" ? "aylik_dokum" : "haftalik_dokum", sira: { k: "d", yon: "asc" }, rows: d, ozetSatir: d.length > 1 ? top : null,
    cols: [
      { k: "d", l: "Dönem", sinif: "ist-ilk", deger: (r) => r.d, html: (r) => (r.d ? esc(donemEtiketi(r.d, per, bas, bit)) : "<b>Toplam</b>"), excel: (r) => (r.d ? donemEtiketi(r.d, per, bas, bit) : "Toplam") },
      sayi("kalem", "Kalem"), sayi("istem", "İstem"), sayi("vaka", "Vaka"),
      ...gruplar.map((g) => ({ k: `g_${g.kod}`, l: esc(istGrupKisa(g)), excelL: g.ad || g.kod, ipucu: g.ad, sayi: true, deger: (r) => Number((r.tipler || {})[g.kod] || 0),
        html: (r) => ((r.tipler || {})[g.kod] ? istN(r.tipler[g.kod]) : `<span class="sifir">0</span>`) })),
      sayi("tekrar", "Tekrar"), sayi("tamamlanan", "Tamam&shy;lanan"), sure("ort_saat", "Ort. süre"), sure("medyan_saat", "Medyan"),
      sayi("teslim", "Teslim"), sure("teslim_ort_saat", "Teslime ort."), sure("teslim_medyan_saat", "Teslime medyan"),
    ].map((c) => ({ ...c, excelL: c.excelL || String(c.l).replace(/&shy;/g, "") })) })}</div>`;
}

// ---------------- Ayrıntılar (dokununca; sunucuda toplanmış) ----------------
async function istTestDetay(key) {
  const el = $("#istTestDetay"); if (!el || !IST) return;
  if (istTestSecili === key) { istTestSecili = null; el.classList.add("hidden"); istTabloYenile("testler"); return; }
  istTestSecili = key;
  istTabloYenile("testler");
  const t = (IST.testler || []).find((x) => x.key === key) || { ad: "?" };
  el.classList.remove("hidden");
  el.innerHTML = `<div class="ist-detay-bas"><b>${esc(t.ad)}</b> <span class="ist-alt">${esc(istGrupAd(t.grup))}</span><div class="grow"></div><button type="button" class="btn-ghost btn-sm" data-ist-detay-kapat="test">Kapat</button></div><div class="ist-mesaj">Yükleniyor…</div>`;
  const seq = ++istDetaySeq;
  let d;
  try { d = await Api.istatistikDetay(istAraligi[0], istAraligi[1], IST.aralik?.periyot || istPeriyot, "test", key); }
  catch (e) { if (seq === istDetaySeq) el.querySelector(".ist-mesaj").textContent = "Ayrıntı yüklenemedi."; return; }
  if (seq !== istDetaySeq || istTestSecili !== key) return;
  const seri = d.seri || [];
  const max = Math.max(1, ...seri.map((x) => x.kalem));
  const per = IST.aralik?.periyot || istPeriyot;
  const liste = (l) => (l || []).map((k) => `<li>${istKisiHTML(k)}<b>${istN(k.kalem)}</b></li>`).join("") || `<li class="sifir">—</li>`;
  el.innerHTML = `<div class="ist-detay-bas"><b>${esc(t.ad)}</b> <span class="ist-alt">${esc(istGrupAd(t.grup))} · ${istN(t.kalem)} kalem · ${istN(t.vaka)} vaka</span><div class="grow"></div><button type="button" class="btn-ghost btn-sm" data-ist-detay-kapat="test">Kapat</button></div>
    <div class="ist-detay-ic">
      <div><div class="m-label">${per === "month" ? "Aylık" : "Haftalık"} seyir (kalem)</div>
        <div class="ist-seri">${seri.map((x) => `<div class="sc" title="${esc(donemEtiketi(x.d, per, istAraligi[0], istAraligi[1]))}: ${istN(x.kalem)} kalem"><span class="n">${x.kalem ? istN(x.kalem) : ""}</span><i style="height:${((x.kalem / max) * 100).toFixed(1)}%"></i><span class="d">${esc(per === "month" ? parseYmd(x.d).toLocaleDateString("tr-TR", { month: "short" }) : parseYmd(x.d).toLocaleDateString("tr-TR", { day: "numeric", month: "short" }))}</span></div>`).join("")}</div></div>
      <div><div class="m-label">En çok isteyenler</div><ol class="ist-liste">${liste(d.isteyenler)}</ol></div>
      <div><div class="m-label">Uzman adına</div><ol class="ist-liste">${liste(d.uzmanlar)}</ol></div>
    </div>`;
}
async function istKisiDetay(k) {
  const el = $("#istKisiDetay"); if (!el || !IST) return;
  const anahtar = `${istKisiRol}:${k.id || ""}`;
  if (istKisiSecili === anahtar) { istKisiSecili = null; el.classList.add("hidden"); istTabloYenile("kisiler"); return; }
  istKisiSecili = anahtar;
  istTabloYenile("kisiler");
  el.classList.remove("hidden");
  const bas = `<div class="ist-detay-bas"><b>${esc(k.ad)}</b>${k.kisaltma ? ` <span class="kisa-chip">${esc(k.kisaltma)}</span>` : ""} <span class="ist-alt">${istKisiRol === "uzman" ? "adına istenen" : "istediği"} ${istN(k.kalem)} kalem · ${istN(k.istem)} istem</span><div class="grow"></div><button type="button" class="btn-ghost btn-sm" data-ist-detay-kapat="kisi">Kapat</button></div>`;
  el.innerHTML = `${bas}<div class="ist-mesaj">Yükleniyor…</div>`;
  const seq = ++istDetaySeq;
  let d;
  try { d = await Api.istatistikDetay(istAraligi[0], istAraligi[1], IST.aralik?.periyot || istPeriyot, istKisiRol, k.id || ""); }
  catch (e) { if (seq === istDetaySeq) el.querySelector(".ist-mesaj").textContent = "Ayrıntı yüklenemedi."; return; }
  if (seq !== istDetaySeq || istKisiSecili !== anahtar) return;
  const l = d.testler || [];
  const max = Math.max(1, ...l.map((x) => x.kalem));
  el.innerHTML = `${bas}<div class="m-label">En çok ${istKisiRol === "uzman" ? "adına istenen" : "istediği"} testler</div>
    ${l.length ? l.map((t) => `<div class="ist-bar"><div class="l"><span class="ad" title="${esc(t.ad)}">${esc(t.ad)}</span> <span class="ist-alt">${esc(istGrupAd(t.grup))}</span></div><div class="b"><i style="width:${((t.kalem / max) * 100).toFixed(1)}%"></i></div><div class="n">${istN(t.kalem)}</div></div>`).join("") : `<div class="ist-mesaj">Bu aralıkta kalem yok.</div>`}`;
}

// Olaylar (bir kez, #istIcerik üzerinde)
function istOlaylariBagla(el) {
  if (el.dataset.bagli) return;
  el.dataset.bagli = "1";
  el.addEventListener("click", (e) => {
    const s = e.target.closest("[data-ist-sira]");
    if (s) {
      const t = IST_TAB[s.dataset.istSira]; if (!t) return;
      const k = s.dataset.k;
      const c = t.cols.find((x) => x.k === k);
      const ilk = c && c.sayi ? "desc" : "asc";
      t.sira = t.sira && t.sira.k === k ? { k, yon: t.sira.yon === "asc" ? "desc" : "asc" } : { k, yon: ilk };
      istTabloYenile(s.dataset.istSira);
      return;
    }
    const x = e.target.closest("[data-ist-excel]");
    if (x) { istExcel(x.dataset.istExcel); return; }
    if (e.target.closest("[data-ist-yogunluk-excel]")) { istYogunlukExcel(); return; }
    const satir = e.target.closest("[data-ist-satir]");
    if (satir) { const t = IST_TAB[satir.dataset.istSatir]; const r = t && t.rows[Number(satir.dataset.i)]; if (r && t.tikla) t.tikla(r); return; }
    const tb = e.target.closest("[data-ist-test]");
    if (tb) { istTestDetay(tb.dataset.istTest); $("#istTestDetay")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
    const kap = e.target.closest("[data-ist-detay-kapat]");
    if (kap) {
      if (kap.dataset.istDetayKapat === "test") { istTestSecili = null; $("#istTestDetay").classList.add("hidden"); istTabloYenile("testler"); }
      else { istKisiSecili = null; $("#istKisiDetay").classList.add("hidden"); istTabloYenile("kisiler"); }
      return;
    }
    const rol = e.target.closest("[data-rol]");
    if (rol && rol.closest("#istKisiRol")) {
      istKisiRol = rol.dataset.rol; istKisiSecili = null;
      $$("#istKisiRol button").forEach((b) => b.classList.toggle("on", b === rol));
      delete IST_TAB.kisiler;
      $("#istKisiIcerik").innerHTML = istKisilerHTML();
      $("#istKisiDetay").classList.add("hidden");
      return;
    }
    const b = e.target.closest("[data-b]");
    if (b && b.closest("#istSureBoyut")) {
      istSureBoyut = b.dataset.b;
      $$("#istSureBoyut button").forEach((y) => y.classList.toggle("on", y === b));
      delete IST_TAB.sureler;
      $("#istSureIcerik").innerHTML = istSurelerHTML();
    }
  });
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const satir = e.target.closest && e.target.closest("[data-ist-satir]");
    if (!satir) return;
    e.preventDefault();
    const t = IST_TAB[satir.dataset.istSatir]; const r = t && t.rows[Number(satir.dataset.i)];
    if (r && t.tikla) t.tikla(r);
  });
  el.addEventListener("input", (e) => {
    if (e.target.id !== "istTestAra") return;
    istTestAra = e.target.value;
    istTestYenile();
  });
  el.addEventListener("change", (e) => {
    if (e.target.id !== "istTestGrup") return;
    istTestGrup = e.target.value;
    istTestYenile();
  });
}
function istTestYenile() {
  const t = IST_TAB.testler;
  const sira = t && t.sira;
  const c = $("#istTestIcerik"); if (!c) return;
  c.innerHTML = istTestlerHTML();
  if (sira && IST_TAB.testler) { IST_TAB.testler.sira = sira; istTabloYenile("testler"); }
}

function istatistikHTML(s) {
  const o = s.ozet || {};
  const per = s.aralik?.periyot || istPeriyot;
  const bas = String(s.aralik?.bas || ""), bit = String(s.aralik?.bit || "");
  const n = (x) => Number(x || 0).toLocaleString("tr-TR");
  const kart = (lbl, val, alt) => `<div class="ist-kart"><div class="k">${lbl}</div><div class="v">${val}</div>${alt ? `<div class="a">${alt}</div>` : ""}</div>`;
  const tipler = s.tipler || [];
  const toplamKalem = Number(o.kalem || 0);
  const maxTip = Math.max(1, ...tipler.map((t) => t.n));
  const donemler = s.donemler || [];
  // Kişi dağılımı kartı (Kullanıcı bazında / Uzman adına — aynı tasarım).
  // list undefined: sunucudaki istatistik() eski sürüm (ozet_yedek_sema.sql çalışmamış).
  const kisiKarti = (baslik, list) => `<div class="ist-blok">
      <div class="m-label">${baslik}</div>
      ${list === undefined ? `<div class="ist-mesaj">Bu dağılım için ozet_yedek_sema.sql çalıştırılmalı.</div>`
        : !list.length ? `<div class="ist-mesaj">Bu aralıkta istem yok.</div>`
        : list.map((u) => `<div class="ist-bar">
          <div class="l pchip" title="${esc(u.ad)}">${u.id && !u.ad.startsWith("(") ? avatarHTML({ id: u.id, ad: u.ad }, "av-sm") : ""}<span class="ad">${esc(u.ad)}</span>${u.kisaltma ? `<span class="kisa-chip">${esc(u.kisaltma)}</span>` : ""}</div>
          <div class="b"><i style="width:${(u.istem / Math.max(1, ...list.map((x) => x.istem)) * 100).toFixed(1)}%"></i></div>
          <div class="n">${n(u.istem)}</div>
        </div>`).join("")}
    </div>`;
  const tipAd = (t) => TIP[t.kod] || t.ad || t.kod;
  const sifir = `<span class="sifir">0</span>`;
  // "tamamlanma → teslim" (teslim_sema.sql); sunucu eski sürümse gösterilmez.
  const teslimVar = "teslim" in o;

  return `
    <div class="ist-aralik">${esc(fmtGun(bas))} – ${esc(fmtGun(bit))}</div>
    <div class="ist-kartlar">
      ${kart("İstem", n(o.istem), "İstek Ver işlemi")}
      ${kart("Kalem", n(o.kalem), o.tekrar ? `${n(o.tekrar)} tekrar dahil` : "test × blok")}
      ${kart("Tamamlanan", n(o.tamamlanan), "aralıkta tamamlanan kalem")}
      ${kart("Ort. tamamlanma", fmtSure(o.ort_saat), o.medyan_saat != null ? `medyan ${fmtSure(o.medyan_saat)}` : "")}
      ${kart("Şu an açık", n(o.acik), "Bekleyen + İşlemde")}
      ${teslimVar ? kart("Tamamlanma → teslim", fmtSure(o.teslim_ort_saat),
        `${o.teslim_medyan_saat != null ? `medyan ${fmtSure(o.teslim_medyan_saat)} · ` : ""}${n(o.teslim)} teslim · şu an ${n(o.teslim_bekleyen)} bekleyen`) : ""}
    </div>
    <div class="ist-blok">
      <div class="m-label">${per === "month" ? "Aylık" : "Haftalık"} döküm</div>
      <div class="ist-tablo"><table>
        <thead><tr>
          <th>Dönem</th><th class="sayi">İstem</th><th class="sayi">Kalem</th>
          ${tipler.map((t) => `<th class="sayi">${esc(tipAd(t))}</th>`).join("")}
          <th class="sayi">Tekrar</th><th class="sayi">Tamamlanan</th><th class="sayi">Ort. süre</th><th class="sayi">Medyan</th>
          ${teslimVar ? `<th class="sayi">Teslim</th><th class="sayi">Teslime ort.</th><th class="sayi">Teslime medyan</th>` : ""}
        </tr></thead>
        <tbody>${donemler.map((d) => `<tr>
          <td>${esc(donemEtiketi(d.d, per, bas, bit))}</td>
          <td class="sayi">${d.istem ? n(d.istem) : sifir}</td>
          <td class="sayi">${d.kalem ? n(d.kalem) : sifir}</td>
          ${tipler.map((t) => `<td class="sayi">${d.tipler && d.tipler[t.kod] ? n(d.tipler[t.kod]) : sifir}</td>`).join("")}
          <td class="sayi">${d.tekrar ? n(d.tekrar) : sifir}</td>
          <td class="sayi">${d.tamamlanan ? n(d.tamamlanan) : sifir}</td>
          <td class="sayi">${fmtSure(d.ort_saat)}</td>
          <td class="sayi">${fmtSure(d.medyan_saat)}</td>
          ${teslimVar ? `<td class="sayi">${d.teslim ? n(d.teslim) : sifir}</td>
          <td class="sayi">${fmtSure(d.teslim_ort_saat)}</td>
          <td class="sayi">${fmtSure(d.teslim_medyan_saat)}</td>` : ""}
        </tr>`).join("")}</tbody>
      </table></div>
    </div>
    <div class="ist-dagilim">
      <div class="ist-blok">
        <div class="m-label">Tip dağılımı (kalem)</div>
        ${tipler.length ? tipler.map((t) => `<div class="ist-bar">
          <div class="l"><span class="tag" data-g="${tipKey(t.kod)}">${PIXEL_SVG[tipKey(t.kod)]}${esc(tipAd(t))}</span></div>
          <div class="b"><i style="width:${(t.n / maxTip * 100).toFixed(1)}%"></i></div>
          <div class="n">${n(t.n)} <span>%${toplamKalem ? Math.round(t.n / toplamKalem * 100) : 0}</span></div>
        </div>`).join("") : `<div class="ist-mesaj">Bu aralıkta kalem yok.</div>`}
      </div>
      ${kisiKarti("Kullanıcı bazında istem (isteyen)", s.kullanicilar || [])}
      ${kisiKarti("Uzman adına dağılım (kimin adına istendi)", s.uzmanlar)}
    </div>
    <div class="ist-not">İstem, kalem, tip, kullanıcı ve uzman sayıları istendiği döneme sayılır; uzman adına dağılımda "Uzman Adına" boş bırakılan istemler "(uzman seçilmedi)" satırındadır. Tamamlanma süresi: kalemin istenmesinden son "Tamamlandı"ya geçişine kadar; tamamlanma tarihi aralıktaki kalemler, tamamlandığı döneme sayılır.${teslimVar ? ` Tamamlanma → teslim: son "Tamamlandı"dan "Teslim alındı"ya kadar (takvim saati); teslim tarihi aralıktaki kalemler, teslim alındığı döneme sayılır.` : ""} Silinmiş kalemler sayılmaz.</div>`;
}

// ================================================================
// ÇALIŞMA LİSTESİ (yazdır) — seçili kalemler, A4, siyah-beyaz.
// Aynı sayfada, ekranda hiç görünmeyen #yazdirAlani'na yazılır; yazdırırken
// (body.yazdiriliyor) uygulamanın geri kalanı gizlenir (styles.css @media
// print). Ayrı pencere değil: açılır pencere engelleyiciye ve ana ekrana
// eklenmiş uygulama/tablet kısıtlarına takılmaz, yazdırma ekranı hemen açılır.
// ================================================================
const EXCEL_IKON = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M9 13l4 5M13 13l-4 5"/></svg>`;
const YAZDIR_IKON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/></svg>`;

// "11240/26" → [26, 11240]: önce yıl, sonra numara (eski yıllar önce).
function patAnahtar(p) {
  const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(p || "");
  return m ? [Number(m[2]), Number(m[1])] : null;
}
function yazdirSirasi(a, b) {
  const pa = patAnahtar(a.patoloji_no), pb = patAnahtar(b.patoloji_no);
  const c = pa && pb ? (pa[0] - pb[0] || pa[1] - pb[1])
    : pa ? -1 : pb ? 1 : String(a.patoloji_no).localeCompare(String(b.patoloji_no), "tr", { numeric: true });
  return c
    || String(a.blok_no || "").localeCompare(String(b.blok_no || ""), "tr", { numeric: true })
    || String(a.test_adi || "").localeCompare(String(b.test_adi || ""), "tr", { numeric: true });
}
const kisaAd = (ad, kisa) => kisa || (ad ? initials(ad) : "—");

// Yazdır menüsünün dağıtıcısı — ekrana göre liste ve bağlam:
//   arşiv ekranı → arsiv · kesit ekranı + diğer kuyruk görünümleri → calisma
// mod: "yazdirilmamis" (o bağlamda kaydı olmayanlar) | "secili" | "gorunen"
function yazdirSecim(mod) {
  if (arsivEkraniMi()) return arsivListesiYazdir(mod);
  if (kesitEkraniMi()) return kesitListesiYazdir(mod);
  return calismaListesiYazdir(mod);
}
const YAZDIR_BOS = { yazdirilmamis: "Yazdırılmamış kayıt yok — hepsi daha önce yazdırılmış", secili: "Seçili kayıt yok", gorunen: "Yazdırılacak kayıt yok" };

async function calismaListesiYazdir(mod = "gorunen") {
  const gorunen = getVisibleRows();
  const ana = mod === "secili" ? rows.filter((r) => bulkSelected.has(r.kalem_id))
    : mod === "yazdirilmamis" ? gorunen.filter((r) => !yazdirildiMi(r, "calisma")) : gorunen;
  if (!ana.length) { toast(YAZDIR_BOS[mod] || YAZDIR_BOS.gorunen, true); return; }
  // Grup / Ekibim görünümünde ilişkili kalemler de basılır, "ilişkili" işaretli
  // (kesitçi de görsün), ana kalemin hemen altında. Sıra: Yazdır menüsündeki
  // tercih. Bilgi olarak eklenen ilişkililer kayda girmez; seçilerek basılanlar
  // (ana listede oldukları için) girer.
  const list = yazdirSatirlari(ana).map(({ r, ilsk }) => ({ ...r, __iliskili: ilsk }));
  if (!list.length) { toast("Yazdırılacak kalem yok", true); return; }
  const vakaSayisi = new Set(list.map((r) => r.patoloji_no)).size;
  const ilskSayisi = list.filter((r) => r.__iliskili).length;
  const ONC = PRIO_CIKTI;
  const notlar = await yazdirNotlariGetir(list.map((r) => r.kalem_id));
  const gorulenIstem = new Set();
  $("#yazdirAlani").innerHTML = `
    <div class="yl-bas"><div class="yl-baslik">Çalışma Listesi</div><div>${esc(formatDateFull(new Date().toISOString()))}</div></div>
    <div class="yl-alt">${list.length - ilskSayisi} kalem${ilskSayisi ? ` + ${ilskSayisi} ilişkili` : ""} · ${vakaSayisi} vaka · Hazırlayan: ${esc(kisaAd(session.ad_soyad, session.kisaltma))}</div>
    <table class="yl-tablo">
      <thead><tr><th class="yl-kutu"></th><th>Patoloji No</th><th>Blok</th><th class="yl-testsut">Test / Boya</th><th>Öncelik</th><th>Uzman Adına</th><th>İsteyen</th></tr></thead>
      <tbody>${list.map((r, i) => {
        // İstem notu istemin ilk satırının altında bir kez; kalite notu kendi satırının altında.
        let notSatiri = "";
        if (notlar) {
          const ilk = !gorulenIstem.has(r.istem_id);
          gorulenIstem.add(r.istem_id);
          notSatiri = yazdirNotSatiri(7, ilk ? notlar.istem.get(r.istem_id) : null, notlar.kalite.get(r.kalem_id));
        }
        const cls = [ONC[r.oncelik] && !r.__iliskili ? "acil" : "", r.__iliskili ? "ilsk" : "", i > 0 && list[i - 1].patoloji_no !== r.patoloji_no ? "vaka-bas" : "", notSatiri ? "notlu" : ""].filter(Boolean).join(" ");
        return `<tr${cls ? ` class="${cls}"` : ""}>
          <td class="yl-kutu"><span class="kutu"></span></td>
          <td class="yl-id">${esc(r.patoloji_no)}${konsNot(r.kons_no)}${duzNot(r, "patoloji_no")}</td>
          <td class="yl-id">${esc(r.blok_no || "—")}${duzNot(r, "blok_no")}</td>
          <td>${yazdirTestHTML(r)}${r.__iliskili ? ` <span class="yl-ilsk">(ilişkili · ${esc(grupKisa(r.grup))})</span>` : ""}${yazdirDuyuruHTML(r)}${duzNot(r, "test")}</td>
          <td>${ONC[r.oncelik] || ""}${duzNot(r, "oncelik")}</td>
          <td>${esc(kisaAd(r.uzman_adi, r.uzman_kisaltma))}${duzNot(r, "uzman")}</td>
          <td>${esc(kisaAd(r.isteyen_adi, r.isteyen_kisaltma))}</td>
        </tr>${notSatiri}`;
      }).join("")}</tbody>
    </table>`;
  yazdirmayiBaslat({ baglam: "calisma", kalemIdler: ana.map((r) => r.kalem_id), patlar: list.map((r) => r.patoloji_no) });
}

// kayit: { baglam, kalemIdler, patlar } — basılan kalemler o bağlamla
// kaydedilir; listedeki bir vaka için şu an istem yazılıyorsa önce sorulur.
function yazdirmayiBaslat(kayit) {
  if (kayit && !yaziyorYazdirOnayi(kayit.patlar)) { $("#yazdirAlani").innerHTML = ""; return; }
  document.body.classList.add("yazdiriliyor");
  window.print();
  if (kayit && kayit.oncesi) kayit.oncesi(); // ör. Hizmetler: basılanlar hemen "Yazdırılmış"a
  if (kayit && kayit.kalemIdler.length) yazdirmaKaydet(kayit.kalemIdler, kayit.baglam);
  // Ekran düzenine dönüş bir sonraki tık/dokunuşta — bazı mobil tarayıcılarda
  // print() hemen döner ve "afterprint"e güvenmek önizlemeyi boşaltabilir.
  document.addEventListener("pointerdown", () => {
    document.body.classList.remove("yazdiriliyor");
    $("#yazdirAlani").innerHTML = "";
  }, { once: true, capture: true });
}

// ================================================================
// SOL MENÜ DARALTMA — tercih bu tarayıcıda (localStorage). Hiç seçim
// yapılmamışsa orta genişlikte (< 1600 px) dar, geniş ekranda açık başlar.
// Telefon düzeninde (≤ 900 px) etkisi yok (styles.css).
// ================================================================
const NAV_DAR_KEY = "istem_nav_dar";
const NAV_GENIS_MQ = window.matchMedia ? window.matchMedia("(min-width: 1600px)") : null;
function navDarTercih() {
  try { const v = localStorage.getItem(NAV_DAR_KEY); return v === null ? null : v === "1"; } catch (e) { return null; }
}
function navDarUygula() {
  const t = navDarTercih();
  const dar = t !== null ? t : !(NAV_GENIS_MQ && NAV_GENIS_MQ.matches);
  document.documentElement.toggleAttribute("data-nav-dar", dar);
  const btn = $("#sideDaraltBtn");
  if (btn) {
    btn.title = dar ? "Menüyü genişlet" : "Menüyü daralt";
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-expanded", String(!dar));
  }
  // Dar modda yalnız ikon kalır — ad, üzerine gelince ipucu olarak.
  $$("#nav a[data-page]").forEach((a) => { if (dar) a.title = a.textContent.trim(); else a.removeAttribute("title"); });
  const nb = $("#newBtn"); if (nb) { if (dar) nb.title = "Yeni İstek"; else nb.removeAttribute("title"); }
}
function navDarAyarla(dar) {
  try { localStorage.setItem(NAV_DAR_KEY, dar ? "1" : "0"); } catch (e) { /* hatırlanmaz, önemli değil */ }
  navDarUygula();
}
if (NAV_GENIS_MQ) {
  const f = () => { if (navDarTercih() === null) navDarUygula(); };
  if (NAV_GENIS_MQ.addEventListener) NAV_GENIS_MQ.addEventListener("change", f); else if (NAV_GENIS_MQ.addListener) NAV_GENIS_MQ.addListener(f);
}

// ================================================================
// YENİ İSTEM BİLDİRİMİ — ayrı abonelik yok: canlı kanal değişen kalemleri
// getirir (artimliUygula; sekme gizliyken de yeni kalemler), tam senkron da
// listenin tamamını; ikisi de buradan geçer ve bir öncekiyle karşılaştırılır. Daha önce HİÇ görülmemiş ve
// Bekleyen kalem = yeni. Sayılmayanlar: ilk yükleme, kişinin kendi açtığı
// istemler. Geri alma (aynı kalem) ve eski kayıt / vaka geçmişi
// (Tamamlandı) yanlış alarm üretmez; toplu gelenler tek bildirimde toplanır.
// ================================================================
const SAYFA_BASLIGI = document.title;
function yeniIstemKontrol(liste) {
  const ilk = bilinenKalemler === null;
  if (ilk) bilinenKalemler = new Set();
  const gorulmemis = liste.filter((r) => !bilinenKalemler.has(r.kalem_id));
  gorulmemis.forEach((r) => bilinenKalemler.add(r.kalem_id));
  if (ilk || !session) return;
  const gelen = gorulmemis.filter((r) => r.durum === "bekleyen" && r.istem_yapan_id !== session.id);
  if (!gelen.length) return;
  gelen.forEach((r) => yeniKalemler.add(r.kalem_id));
  renderYeniBildirim(true);
  if (sesAcik()) zilCal();
}

function renderYeniBildirim(yeniGeldi = false) {
  const el = $("#yeniBildirim");
  // Silinen / artık listede olmayan kalemler düşülür.
  if (yeniKalemler.size) {
    const canli = new Set(rows.map((r) => r.kalem_id));
    yeniKalemler = new Set([...yeniKalemler].filter((id) => canli.has(id)));
  }
  const n = yeniKalemler.size;
  document.title = n ? `(${n}) ${SAYFA_BASLIGI}` : SAYFA_BASLIGI;
  if (!el) return;
  if (!n) { el.hidden = true; el.classList.remove("parla"); return; }
  // Toplu gönderim TEK özet: "FD · 4 vaka, 12 test (toplu)". Diğerleri vaka
  // bazında: "11240/26 (ER, PR, HER2) · 11198/26 (CD3)" — ilk 3 vaka.
  const vakalar = new Map(), topluler = new Map();
  rows.filter((r) => yeniKalemler.has(r.kalem_id)).forEach((r) => {
    if (r.toplu_id) {
      if (!topluler.has(r.toplu_id)) topluler.set(r.toplu_id, { kim: r.isteyen_kisaltma || initials(r.isteyen_adi || ""), istemler: new Set(), kalem: 0 });
      const t = topluler.get(r.toplu_id);
      t.istemler.add(r.istem_id); t.kalem++;
      return;
    }
    if (!vakalar.has(r.patoloji_no)) vakalar.set(r.patoloji_no, []);
    vakalar.get(r.patoloji_no).push(r.test_adi);
  });
  const topluMetin = [...topluler.values()].map((t) => `${t.kim} · ${t.istemler.size} vaka, ${t.kalem} test (toplu)`);
  const vakaMetin = [...vakalar].slice(0, 3).map(([p, t]) => `${p} (${t.join(", ")})`).join(" · ") + (vakalar.size > 3 ? ` · +${vakalar.size - 3} vaka` : "");
  const baslik = topluler.size === 1 && !vakalar.size ? topluMetin[0] : `${n} yeni istem geldi`;
  const ozet = [...(topluler.size === 1 && !vakalar.size ? [] : topluMetin), vakaMetin].filter(Boolean).join(" · ");
  $("#yeniBildirimMetin").innerHTML = `<b>${esc(baslik)}</b><span class="yb-ozet">${esc(ozet)}</span>`;
  el.hidden = false;
  if (yeniGeldi) { el.classList.remove("parla"); void el.offsetWidth; el.classList.add("parla"); }
}

// "Göster": İş Kuyruğu'na geçer, ilk yeni satıra kaydırır (filtreler değişmez).
function yeniBildirimGoster() {
  if (currentPage !== "kuyruk") navigate("kuyruk");
  const tr = $("#rows tr.row-yeni");
  if (tr) tr.scrollIntoView({ block: "center", behavior: "smooth" });
}

// ---------------- Ses (Web Audio — dosya yok, çevrimdışı da çalışır) ----------------
// Tercih kullanıcı başına (ortak bilgisayar); varsayılan açık.
const sesKey = () => "istem_ses:" + (session ? session.id : "");
function sesAcik() {
  try { return localStorage.getItem(sesKey()) !== "0"; } catch (e) { return true; }
}
function sesAyarla(acik) {
  try { localStorage.setItem(sesKey(), acik ? "1" : "0"); } catch (e) { /* hatırlanmaz */ }
  renderZil();
  if ($("#prefsPanel")?.classList.contains("open")) renderPrefs();
  if (acik) { sesKilidiAc(); zilCal(); } // açarken örnek ton (tık zaten etkileşim)
  toast(acik ? "Yeni istem sesi açık" : "Yeni istem sesi kapalı");
}
const ZIL_IKON = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;
const ZIL_KAPALI_IKON = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.73 21a2 2 0 0 1-3.46 0M18.63 13A17.9 17.9 0 0 1 18 8M6.26 6.26A5.9 5.9 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.33-5M2 2l20 20"/></svg>`;
function renderZil() {
  const b = $("#zilBtn"); if (!b) return;
  const acik = sesAcik();
  b.innerHTML = acik ? ZIL_IKON : ZIL_KAPALI_IKON;
  b.classList.toggle("kapali", !acik);
  b.title = acik ? "Yeni istem sesi açık — kapatmak için tıkla" : "Yeni istem sesi kapalı — açmak için tıkla";
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", String(acik));
}

let sesCtx = null;
function sesKilidiAc() {
  if (!sesAcik()) return; // ses kapalıyken ses motoru hiç açılmaz
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    if (!sesCtx) {
      sesCtx = new AC();
      // Safari: kilit, etkileşim içinde bir ses başlatılınca açılır — sessiz örnek.
      const kaynak = sesCtx.createBufferSource();
      kaynak.buffer = sesCtx.createBuffer(1, 1, 22050);
      kaynak.connect(sesCtx.destination);
      kaynak.start(0);
    }
    if (sesCtx.state === "suspended") sesCtx.resume();
  } catch (e) { /* ses yok — görsel bildirim yeter */ }
}
// Kısa, yumuşak iki notalı ton (~0,4 sn). Sayfayla henüz etkileşim yoksa
// tarayıcı izin vermez — sessizce geçilir (görsel bildirim yine çıkar).
function zilCal() {
  if (!sesCtx) return;
  try {
    if (sesCtx.state === "suspended") sesCtx.resume();
    const t0 = sesCtx.currentTime + 0.02;
    [[659.25, 0], [880, 0.15]].forEach(([frekans, dt]) => {
      const o = sesCtx.createOscillator(), g = sesCtx.createGain();
      o.type = "sine";
      o.frequency.value = frekans;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.13, t0 + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.3);
      o.connect(g);
      g.connect(sesCtx.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.32);
    });
  } catch (e) { /* ses çalınamadı */ }
}

// ================================================================
// WEB PUSH — uygulama kapalıyken de sistem bildirimi (push_sema.sql,
// supabase/functions/push-gonder). İzin YALNIZ "Bildirimleri aç" butonunda
// istenir (iOS şartı). Ekran içi banner + ses (yukarıda) aynen sürer.
// ================================================================
let pushDurum = { yuklendi: false, abone: false, tercihler: new Set(), mesgul: false, duyuruTercih: null, tamamlandi: null, deneme: null };
const pushDestek = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const iosMu = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const anaEkrandaMi = () => Boolean(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
function b64uToU8(s) {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const b = atob(t + "===".slice((t.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
const swHazir = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise((_, ko) => setTimeout(() => ko(new Error("Service worker hazır değil")), 10000)),
]);
async function pushAbonelik() {
  if (!pushDestek()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

// Ayarlar açılınca: bu cihazın aboneliği BU kullanıcıya mı kayıtlı + tercihler.
async function pushDurumYenile() {
  if (!session) return;
  try {
    const [sub, tercihler, dt, tam] = await Promise.all([pushAbonelik().catch(() => null), Api.getBildirimTercihleri(session.id).catch(() => []),
      typeof Api.getDuyuruTercihi === "function" ? Api.getDuyuruTercihi(session.id).catch(() => null) : null,
      typeof Api.getTamamlandiAyari === "function" ? Api.getTamamlandiAyari(session.id).catch(() => null) : null]);
    pushDurum.duyuruTercih = dt;
    pushDurum.tamamlandi = tam;
    const sunucuda = sub && Notification.permission === "granted" ? await Api.pushAbonelikVarMi(sub.endpoint).catch(() => false) : false;
    pushDurum.abone = Boolean(sunucuda);
    pushDurum.tercihler = new Set(tercihler);
  } finally {
    pushDurum.yuklendi = true;
  }
  if ($("#prefsPanel")?.classList.contains("open")) renderPrefs();
}

function bildirimBolumuHTML() {
  if (!session) return "";
  let govde;
  if (!pushDestek()) {
    govde = iosMu() && !anaEkrandaMi()
      ? `<div class="pb-not">iPhone/iPad'de önce Safari'de <b>Paylaş → Ana Ekrana Ekle</b>, sonra uygulamayı ana ekrandaki simgesinden açıp buradan açın (iOS 16.4+).</div>`
      : `<div class="pb-not">Bu tarayıcı sistem bildirimlerini desteklemiyor.</div>`;
  } else if (Notification.permission === "denied") {
    govde = `<div class="pb-not">Bildirim izni bu tarayıcıda engellenmiş — tarayıcının site ayarlarından izin verip sayfayı yenileyin.</div>`;
  } else if (!pushDurum.yuklendi) {
    govde = `<div class="pb-not">Yükleniyor…</div>`;
  } else if (!pushDurum.abone) {
    govde = `<button type="button" class="btn-primary btn-sm" data-push="ac" ${pushDurum.mesgul ? "disabled" : ""}>Bildirimleri aç</button>
      <div class="pb-not">Uygulama kapalıyken de seçtiğiniz grupların yeni istekleri bu cihaza bildirim olarak gelir.</div>`;
  } else {
    govde = `<div class="pb-gruplar">${GROUPS.map(([k, l]) => `<label class="pb-grup"><input type="checkbox" data-push-grup="${k}" ${pushDurum.tercihler.has(k) ? "checked" : ""}> ${esc(GRUP_BILGI[k]?.kisa_ad || l)}</label>`).join("")}</div>
      ${pushDurum.tercihler.size ? "" : `<div class="pb-not pb-uyari"><b>Yeni istem bildirimi almak için grup seçin.</b> Hiç grup seçili değilken yeni istek bildirimi gelmez (duyurular ve tamamlanma bildirimleri yine gelir).</div>`}
      <div class="pb-btn"><button type="button" class="btn-ghost btn-sm" data-push="deneme" ${pushDurum.mesgul ? "disabled" : ""}>Test bildirimi gönder</button><button type="button" class="linkbtn" data-push="kapat">Bu cihazda kapat</button></div>`;
  }
  // Test sonucu, abonelik o sırada silinse de (süresi dolmuş) görünür kalır.
  return `<div class="m-sec"><p class="m-label">Bildirimler (telefon / bilgisayar)</p>${govde}${denemeSonucHTML()}</div>${tamamlandiAyarHTML()}${duyuruTercihHTML()}`;
}
// "Test bildirimi gönder" sonucu — cihaz başına (bildirim_kayit_sema.sql / push-gonder detaylar)
const DENEME_DURUM = { gonderildi: ["Gönderildi", "iyi"], reddedildi: ["Servis reddetti", "kotu"], suresi_doldu: ["Abonelik süresi dolmuş — silindi", "kotu"], hata: ["Gönderilemedi", "kotu"] };
const CIHAZ_AD = (h) => (/apple/.test(h) ? "iPhone / iPad / Mac (Safari)" : /fcm|google/.test(h) ? "Android / Chrome" : /mozilla/.test(h) ? "Firefox" : /windows|wns/.test(h) ? "Windows (Edge)" : h || "Cihaz");
function denemeSonucHTML() {
  const r = pushDurum.deneme;
  if (!r) return "";
  const l = Array.isArray(r.detaylar) ? r.detaylar : [];
  const satir = l.length ? l.map((d, i) => { const [ad, tur] = DENEME_DURUM[d.durum] || [d.durum, ""];
      return `<li><span>${i + 1}. ${esc(CIHAZ_AD(d.cihaz))}</span> <b class="ss-deger ss-${tur}">${ad}</b>${d.http_kod && d.durum !== "gonderildi" ? ` <small>(HTTP ${d.http_kod})</small>` : ""}</li>`; }).join("")
    : `<li><b class="ss-deger ss-kotu">${esc(r.hata || "Gönderilemedi")}</b></li>`;
  const hepsiTamam = l.length && l.every((d) => d.durum === "gonderildi");
  return `<div class="pb-deneme" role="status"><ul>${satir}</ul>
    <details ${hepsiTamam ? "" : "open"}><summary>Bildirim gelmediyse</summary><ul class="pb-ipucu">
      <li><b>Android:</b> Ayarlar → Uygulamalar → Chrome → Pil: <i>Kısıtlanmamış</i>; Chrome'da site ayarları → Bildirimler: <i>İzin ver</i>. Telefon "Rahatsız etmeyin" kipinde olmasın.</li>
      <li><b>iPhone / iPad:</b> uygulamayı <i>ana ekrandaki simgesinden</i> açın (Safari sekmesinden değil); Ayarlar → Bildirimler → İstem: izin açık; Odak kipi kapalı.</li>
      <li><b>Bilgisayar:</b> tarayıcı bildirimleri işletim sisteminde açık olmalı (Windows: Bildirimler ve eylemler; macOS: Sistem Ayarları → Bildirimler → tarayıcı).</li>
      <li>"Abonelik süresi dolmuş" gördüyseniz: <b>Bu cihazda kapat</b>, sonra <b>Bildirimleri aç</b>.</li>
    </ul></details></div>`;
}
// "İstemlerim tamamlanınca bildir" (bildirim_kayit_sema.sql); fonksiyon yoksa gösterilmez.
function tamamlandiAyarHTML() {
  if (!session || pushDurum.tamamlandi == null) return "";
  return `<div class="m-sec"><p class="m-label">Tamamlanma</p><label class="pb-secenek"><input type="checkbox" data-tamamlandi-ayar ${pushDurum.tamamlandi ? "checked" : ""}> <span>İstemim tamamlanınca bildir<small>İstediğiniz (ya da adınıza istenen) bir istemin tüm testleri tamamlanınca tek bildirim</small></span></label></div>`;
}
async function tamamlandiAyarDegis(acik) {
  const eski = pushDurum.tamamlandi;
  pushDurum.tamamlandi = acik;
  try { await Api.setTamamlandiAyari(session.id, acik); }
  catch (e) { pushDurum.tamamlandi = eski; toast("Ayar kaydedilemedi", true); }
  renderPrefs();
}
// Duyuru bildirimleri: Tümü (varsayılan) / Sadece kritik / Kapalı — tablo yoksa gösterilmez.
const DUYURU_TERCIH = [["tumu", "Tümü", "Bilgi, uyarı ve kritik duyurular; yeni test, stok geldi"], ["kritik", "Sadece kritik", ""], ["kapali", "Kapalı", "Kritik duyurular her zaman gönderilir"]];
function duyuruTercihHTML() {
  if (!session || pushDurum.duyuruTercih == null) return "";
  return `<div class="m-sec"><p class="m-label">Duyurular</p><div class="pb-secim" role="radiogroup" aria-label="Duyuru bildirimleri">
    ${DUYURU_TERCIH.map(([v, l, n]) => `<label class="pb-secenek"><input type="radio" name="duyuruTercih" data-duyuru-tercih="${v}" ${pushDurum.duyuruTercih === v ? "checked" : ""}> <span>${l}${n ? `<small>${n}</small>` : ""}</span></label>`).join("")}
  </div>${pushDurum.abone ? "" : `<div class="pb-not">Bu cihazda bildirimler kapalı — tercih, bildirimleri açtığınız cihazlarda geçerli.</div>`}</div>`;
}
async function duyuruTercihDegis(secim) {
  const eski = pushDurum.duyuruTercih;
  pushDurum.duyuruTercih = secim;
  try { await Api.setDuyuruTercihi(session.id, secim); toast(secim === "tumu" ? "Tüm duyurular bildirilecek" : secim === "kritik" ? "Yalnız kritik duyurular bildirilecek" : "Duyuru bildirimleri kapalı — kritikler yine gelir"); }
  catch (e) { pushDurum.duyuruTercih = eski; toast("Tercih kaydedilemedi", true); }
  renderPrefs();
}


// ================================================================
// İHK STOK (stok_takip_sema.sql) — depodaki (cihaz dışı) stok, mL.
// Düşüm/iade veritabanında (kalem İşleme alınınca / geri alınınca).
// ================================================================
let STOK;                   // stok_ozet() satırları; null: fonksiyon yok; undefined: okunmadı
let STOK_DURUM = new Map(); // test_id → satır (takipteki testler)
let stokFiltre = "takip";   // takip | tumu
let stokSira = { k: "yuzde", yon: 1 };
let stokArama = "";
let stokAboneSayisi = null; // immün şeridi: bu kullanıcının push aboneliği
const stokYonetebilir = () => isAdmin() || benimEkip() === "immun";
const STOK_DURUM_AD = { yesil: "Yeterli", sari: "Azalıyor", kirmizi: "Yok", girilmedi: "Stok girilmedi", kapali: "Takip kapalı" };
const mlFmt = (v) => (v == null ? "—" : Number(v).toLocaleString("tr-TR", { maximumFractionDigits: 2 }));
const tbFmt = (v) => (v == null ? "—" : Number(v).toLocaleString("tr-TR", { maximumFractionDigits: 4 })); // test başı (konsantrede 0,002)
const sayiOku = (x) => { const t = String(x ?? "").replace(/\s/g, "").replace(",", "."); return t === "" ? null : Number(t); };

async function stokYukle() {
  if (!session || typeof Api.stokOzet !== "function") return;
  let l;
  try { l = await Api.stokOzet(); } catch (e) { return; }
  STOK = l; // null → stok_takip_sema.sql yok
  STOK_DURUM = new Map((l || []).filter((r) => r.takip).map((r) => [r.test_id, r]));
  $$('#nav a[data-page="stok"]').forEach((a) => a.classList.toggle("hidden", !pageAllowed("stok")));
  if ($("#antis") && typeof renderAntis === "function") renderAntis($("#antiSearch")?.value || "");
  stokSeritGuncelle();
}
// Katalog / İstek Ver: küçük durum noktası (yalnız takipte ve stok girilmiş).
function stokNokta(t) {
  const r = t && STOK_DURUM.get(t.id);
  if (!r || !["yesil", "sari", "kirmizi"].includes(r.durum)) return "";
  const b = r.durum === "yesil" ? `Stok yeterli (≈ ${r.test_sayisi ?? "?"} test)` : r.durum === "sari" ? `Stok azalıyor (≈ ${r.test_sayisi ?? "?"} test kaldı)` : "Stokta yok";
  return `<span class="stok-nokta ${r.durum}" title="${esc(b)}" role="img" aria-label="${esc(b)}"></span>`;
}

// İmmün ekibinde bildirim aboneliği olmayanlara uygulama içi şerit: azalan /
// biten testler. Kapatılınca aynı liste için bir daha gösterilmez.
const stokSeritKey = () => `istem_stok_serit:${session ? session.id : ""}`;
async function stokSeritGuncelle() {
  const el0 = $("#stokSerit");
  if (!session || benimEkip() !== "immun" || !STOK) { if (el0) el0.remove(); return; }
  const azalan = STOK.filter((r) => r.takip && (r.durum === "sari" || r.durum === "kirmizi"));
  if (stokAboneSayisi === null) {
    try { stokAboneSayisi = await Api.pushAbonelikSayisi(session.id); } catch (e) { stokAboneSayisi = 0; }
  }
  const imza = azalan.map((r) => `${r.test_id}:${r.durum}`).sort().join(",");
  let kapali = "";
  try { kapali = localStorage.getItem(stokSeritKey()) || ""; } catch (e) { /* yoksa göster */ }
  if (stokAboneSayisi > 0 || !azalan.length || kapali === imza) { if (el0) el0.remove(); return; }
  let el = el0;
  if (!el) {
    el = document.createElement("div");
    el.id = "stokSerit"; el.className = "stok-serit"; el.setAttribute("role", "status");
    const serit = $("#duyuruSerit");
    if (serit) serit.after(el); else $("#appRoot").prepend(el);
  }
  const ad = (r) => r.durum === "kirmizi" ? `${esc(r.ad)} <b>bitti</b>` : `${esc(r.ad)} (≈ ${r.test_sayisi ?? "?"} test)`;
  el.innerHTML = `<span class="pt-ikon" aria-hidden="true">📦</span><span class="pt-metin"><b>Stok uyarısı</b> — ${azalan.slice(0, 6).map(ad).join(" · ")}${azalan.length > 6 ? ` · +${azalan.length - 6}` : ""}</span>`
    + `<button type="button" class="btn-ghost btn-sm" data-stok-git>Stok</button><button type="button" class="pt-x" data-stok-x aria-label="Kapat">×</button>`;
  el.onclick = (e) => {
    if (e.target.closest("[data-stok-x]")) { try { localStorage.setItem(stokSeritKey(), imza); } catch (x) { /* oturumluk */ } el.remove(); }
    else if (e.target.closest("[data-stok-git]")) navigate("stok");
  };
}

function renderStokPage() {
  const yon = stokYonetebilir();
  $("#mainView").innerHTML = `
    <div class="page-head">
      <h1>İHK Stok</h1>
      <div class="sub">Depodaki (cihaz dışı) stok. Kalem İşleme alınınca adet × test başı mL düşülür, geri alınınca iade edilir.${yon ? "" : " Değişiklik: yönetici ve immün ekibi."}</div>
      <div class="spacer"></div>
      ${yon ? `<button class="btn-ghost btn-sm" id="stokIceBtn" title="Şablonu indirip doldurun; tüm testlerin stoku tek seferde kurulur">Excel'den içe aktar</button>` : ""}
      <button class="btn-ghost btn-sm" id="stokIhtiyacBtn" title="Son 90 günün tüketim hızıyla önümüzdeki 90 günün ihtiyacı">90 gün ihtiyacı (Excel)</button>
      <button class="btn-ghost btn-sm" id="stokYenile">Yenile</button>
    </div>
    <div class="barrow">
      <div class="tabs" id="stokTabs">
        <button data-sf="takip" class="${stokFiltre === "takip" ? "on" : ""}">Takipte</button>
        <button data-sf="tumu" class="${stokFiltre === "tumu" ? "on" : ""}">Tüm İHK</button>
      </div>
      <div class="grow"></div>
      <div class="msearch">${SEARCH_ICON}<input id="stokAra" placeholder="Test ara…" value="${esc(stokArama)}" aria-label="Test ara"></div>
    </div>
    <div class="stok-liste" id="stokListe"><div class="dy-bos">Yükleniyor…</div></div>`;
  $("#stokTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sf]"); if (!b) return;
    stokFiltre = b.dataset.sf;
    $$("#stokTabs button").forEach((x) => x.classList.toggle("on", x.dataset.sf === stokFiltre));
    stokListeCiz();
  });
  $("#stokAra").addEventListener("input", (e) => { stokArama = e.target.value; stokListeCiz(); });
  $("#stokYenile").addEventListener("click", async () => { await stokYukle(); stokListeCiz(); });
  $("#stokIhtiyacBtn").addEventListener("click", stokIhtiyacExcel);
  if ($("#stokIceBtn")) $("#stokIceBtn").addEventListener("click", stokIceAktarPenceresi);
  $("#stokListe").addEventListener("click", stokListeTik);
  stokYukle().then(stokListeCiz);
}
const stokSiraDeger = (r, k) => {
  if (k === "yuzde") return r.durum === "kapali" ? 3000 : r.durum === "girilmedi" ? 2000 : r.durum === "kirmizi" ? -1 : Number(r.yuzde ?? 1000);
  if (k === "ad") return String(r.ad || "").toLocaleLowerCase("tr");
  if (k === "skt") return r.skt || "9999";
  if (k === "bitis_gun") return r.bitis_gun == null ? 1e9 : Number(r.bitis_gun);
  const v = r[k]; return v == null ? -1e9 * stokSira.yon : Number(v);
};
function stokListeCiz() {
  const el = $("#stokListe"); if (!el) return;
  if (STOK === null) { el.innerHTML = `<div class="dy-bos">Stok takibi kurulu değil — stok_takip_sema.sql çalıştırıldı mı?</div>`; return; }
  if (!STOK) return;
  const q = stokArama.trim().toLocaleLowerCase("tr");
  let l = STOK.filter((r) => (stokFiltre === "tumu" || r.takip) && (!q || String(r.ad).toLocaleLowerCase("tr").includes(q)));
  const { k, yon } = stokSira;
  l = l.slice().sort((a, b) => { const x = stokSiraDeger(a, k), y = stokSiraDeger(b, k); return (x < y ? -1 : x > y ? 1 : 0) * yon || String(a.ad).localeCompare(String(b.ad), "tr"); });
  if (!l.length) {
    el.innerHTML = `<div class="dy-bos">${stokFiltre === "takip" ? `Takipte test yok.${stokYonetebilir() ? " “Tüm İHK” sekmesinden bir teste “Stok ekle” ile başlayın." : ""}` : "Eşleşen test yok."}</div>`;
    return;
  }
  const yonet = stokYonetebilir();
  const bugun = new Date().toLocaleDateString("sv-SE");
  const ay = new Date(Date.now() + 30 * 86400000).toLocaleDateString("sv-SE");
  const th = (kk, l2, cls = "") => `<th class="${cls}${stokSira.k === kk ? " sirali" : ""}" data-ss="${kk}" tabindex="0">${l2}${stokSira.k === kk ? (stokSira.yon > 0 ? " ▲" : " ▼") : ""}</th>`;
  el.innerHTML = `<table class="stok-tablo"><thead><tr>${th("ad", "Test")}${th("stok_ml", "Kalan mL", "sy")}${th("test_sayisi", "≈ Test", "sy")}${th("yuzde", "%", "sy")}${th("bitis_gun", "Tahmini bitiş", "sy")}${th("skt", "SKT")}<th></th></tr></thead><tbody>`
    + l.map((r) => {
      const veri = r.durum !== "kapali" && r.durum !== "girilmedi";
      const sktCls = r.skt && r.skt < bugun ? " skt-gecti" : r.skt && r.skt <= ay ? " skt-yakin" : "";
      return `<tr data-st="${r.test_id}" class="stk-${r.durum}">
        <td class="stk-ad"><span class="stok-nokta ${r.durum}" aria-hidden="true"></span><b>${esc(r.ad)}</b>${r.durum !== "yesil" ? ` <span class="stk-rozet ${r.durum}">${STOK_DURUM_AD[r.durum]}</span>` : ""}
          ${r.takip ? `<div class="stk-alt">test başı ${r.test_basi_ml != null ? `${tbFmt(r.test_basi_ml)} mL` : `<b class="stk-eksik">girilmedi — düşüm yapılmaz</b>`} · uyarı %${r.uyari_yuzde}</div>` : ""}</td>
        <td class="sy">${veri ? mlFmt(r.stok_ml) : "—"}</td>
        <td class="sy">${veri && r.test_sayisi != null ? `≈ ${r.test_sayisi.toLocaleString("tr-TR")}` : "—"}</td>
        <td class="sy">${veri && r.yuzde != null ? `<span class="stk-bar"><i style="width:${Math.max(0, Math.min(100, Number(r.yuzde)))}%"></i></span> %${Math.round(Number(r.yuzde))}` : "—"}</td>
        <td class="sy">${veri ? (r.bitis_gun != null ? `≈ ${r.bitis_gun.toLocaleString("tr-TR")} gün` : `<span class="stk-soluk" title="Son 30 günde tüketim yok">—</span>`) : "—"}</td>
        <td class="${sktCls}">${r.skt ? esc(new Date(r.skt + "T00:00:00").toLocaleDateString("tr-TR")) : "—"}</td>
        <td class="stk-islem">${yonet ? `<button type="button" class="btn-primary btn-sm" data-sa="ekle">Stok ekle</button>${veri ? `<button type="button" class="btn-ghost btn-sm" data-sa="duzelt">Düzelt</button>` : ""}<button type="button" class="btn-ghost btn-sm" data-sa="ayar">Ayar</button>` : ""}${r.takip ? `<button type="button" class="btn-ghost btn-sm" data-sa="gecmis">Geçmiş</button>` : ""}</td></tr>`;
    }).join("") + `</tbody></table>`;
}
function stokListeTik(e) {
  const h = e.target.closest("[data-ss]");
  if (h) { stokSira = stokSira.k === h.dataset.ss ? { k: h.dataset.ss, yon: -stokSira.yon } : { k: h.dataset.ss, yon: 1 }; stokListeCiz(); return; }
  const b = e.target.closest("[data-sa]"); if (!b) return;
  const r = (STOK || []).find((x) => x.test_id === b.closest("[data-st]").dataset.st); if (!r) return;
  ({ ekle: stokEkleFormu, duzelt: stokDuzeltFormu, ayar: stokAyarFormu, gecmis: stokGecmis })[b.dataset.sa](r);
}
const stokHata = (e, varsayilan) => (e && e.code === "42501" ? "Stok yönetme yetkiniz yok" : (e && e.message) || varsayilan);
const mlKontrol = (v, sifirOlur = false) => (v === null || !Number.isFinite(v) || (sifirOlur ? v < 0 : v <= 0) ? "Geçerli bir mL girin (ör. 2,5)" : null);
// Test başı mL: doğrudan ya da konsantre için lam başı hacim (µL) / dilüsyon.
const testBasiHesap = (v) => {
  const d = sayiOku(v.test_basi_ml);
  if (d !== null) return d;
  const hacim = sayiOku(v.hacim), dil = sayiOku(v.dilusyon);
  return hacim !== null && dil !== null && dil > 0 ? Math.round((hacim / 1000 / dil) * 10000) / 10000 : null;
};
const TEST_BASI_ALANLAR = (r) => [
  { ad: "test_basi_ml", etiket: "Test (lam) başı mL", deger: r.test_basi_ml != null ? String(r.test_basi_ml).replace(".", ",") : "", yer: "ör. 0,1", ipucu: "Hazır kullanımda lam başı mL. Konsantre ise boş bırakıp aşağıdaki iki alanı doldurun." },
  { ad: "hacim", etiket: "Konsantre: lam başı hacim (µL)", yer: "ör. 100" },
  { ad: "dilusyon", etiket: "Konsantre: dilüsyon (1:N için N)", yer: "ör. 50", ipucu: "Test başı mL = hacim µL ÷ 1000 ÷ N" },
];
async function stokEkleFormu(r) {
  const basiYok = r.test_basi_ml == null;
  const v = await formPenceresi({
    baslik: `${r.ad} — stok ekle`,
    aciklama: `Eklenen miktar kalan stoka eklenir; yüzde hesabının tabanı girişten sonraki toplam olur.${r.stok === "yok" ? " Test “Stokta yok” durumunda: kaydedince “Geldi” duyurusu yayınlanır." : ""}`,
    alanlar: [
      { ad: "ml", etiket: "Miktar (mL)", zorunlu: true, yer: "ör. 7" },
      { ad: "skt", etiket: "Son kullanma tarihi", tip: "date" },
      { ad: "notu", etiket: "Not", yer: "ör. lot no", uzunluk: 300 },
      ...(basiYok ? TEST_BASI_ALANLAR(r) : []),
    ],
    onayMetni: "Ekle",
    kontrol: (x) => mlKontrol(sayiOku(x.ml)) || (basiYok && (x.test_basi_ml || x.hacim || x.dilusyon) && !(testBasiHesap(x) > 0) ? "Test başı mL hesaplanamadı" : null),
  });
  if (!v) return;
  try {
    const tb = basiYok ? testBasiHesap(v) : null;
    if (tb > 0) await Api.stokAyar(r.test_id, true, tb, r.uyari_yuzde);
    const s = await Api.stokEkle(r.test_id, sayiOku(v.ml), v.skt || null, v.notu || null);
    toast(`${r.ad}: ${mlFmt(sayiOku(v.ml))} mL eklendi — kalan ${mlFmt(s && s.stok_ml)} mL${s && s.geldi ? " · “Geldi” duyurusu yayınlandı" : ""}${!tb && basiYok ? " · test başı mL girilmedi, düşüm yapılmayacak" : ""}`);
  } catch (e) { toast(stokHata(e, "Stok eklenemedi"), true); }
  await stokYukle(); stokListeCiz();
}
async function stokDuzeltFormu(r) {
  const v = await formPenceresi({
    baslik: `${r.ad} — sayım düzeltmesi`,
    aciklama: `Sistemdeki kalan: ${mlFmt(r.stok_ml)} mL. Elle sayılan miktarı girin; fark gerekçeyle kaydedilir.`,
    alanlar: [
      { ad: "ml", etiket: "Sayılan miktar (mL)", zorunlu: true, deger: r.stok_ml != null ? String(Number(r.stok_ml)).replace(".", ",") : "" },
      { ad: "gerekce", etiket: "Gerekçe", zorunlu: true, tip: "textarea", yer: "ör. aylık sayım, döküldü, tekrar boyama…", uzunluk: 300 },
    ],
    onayMetni: "Kaydet",
    kontrol: (x) => mlKontrol(sayiOku(x.ml), true),
  });
  if (!v) return;
  try {
    const s = await Api.stokDuzelt(r.test_id, sayiOku(v.ml), v.gerekce);
    const fark = Number(s && s.fark) || 0;
    toast(`${r.ad}: kalan ${mlFmt(s && s.stok_ml)} mL (fark ${fark > 0 ? "+" : ""}${mlFmt(fark)} mL)`);
  } catch (e) { toast(stokHata(e, "Düzeltme kaydedilemedi"), true); }
  await stokYukle(); stokListeCiz();
}
async function stokAyarFormu(r) {
  const v = await formPenceresi({
    baslik: `${r.ad} — stok ayarı`,
    alanlar: [
      { ad: "takip", etiket: "Stok takibi", tip: "select", deger: r.takip ? "1" : "0", secenekler: [["1", "Açık"], ["0", "Kapalı"]] },
      ...TEST_BASI_ALANLAR(r),
      { ad: "yuzde", etiket: "Uyarı eşiği (%)", deger: String(r.uyari_yuzde ?? 20), ipucu: "Kalan, son girişten sonraki toplamın bu yüzdesine inince immün ekibine uyarı" },
    ],
    onayMetni: "Kaydet",
    kontrol: (x) => {
      const y = sayiOku(x.yuzde);
      if (!(Number.isInteger(y) && y >= 1 && y <= 90)) return "Uyarı eşiği 1–90 arasında tam sayı olmalı";
      if ((x.test_basi_ml || x.hacim || x.dilusyon) && !(testBasiHesap(x) > 0)) return "Test başı mL hesaplanamadı";
      return null;
    },
  });
  if (!v) return;
  try {
    await Api.stokAyar(r.test_id, v.takip === "1", testBasiHesap(v), sayiOku(v.yuzde));
    toast(`${r.ad}: stok ayarı kaydedildi`);
  } catch (e) { toast(stokHata(e, "Ayar kaydedilemedi"), true); }
  await stokYukle(); stokListeCiz();
}
const STOK_TUR = { giris: "Giriş", tuketim: "Tüketim", iade: "İade", duzeltme: "Düzeltme" };
async function stokGecmis(r) {
  const ov = document.createElement("div");
  ov.className = "onay-ov";
  ov.innerHTML = `<div class="onay-kutu stok-gecmis" role="dialog" aria-modal="true" aria-label="${esc(r.ad)} stok geçmişi"><h3>${esc(r.ad)} — stok hareketleri</h3><div class="sg-ic"><div class="dy-bos">Yükleniyor…</div></div><div class="onay-btns"><button type="button" class="btn-ghost" data-sg-x>Kapat</button></div></div>`;
  const kapat = () => { document.removeEventListener("keydown", tus, true); ov.remove(); };
  const tus = (e) => { if (e.key === "Escape") { e.preventDefault(); kapat(); } };
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-sg-x]")) kapat(); });
  document.addEventListener("keydown", tus, true);
  document.body.appendChild(ov);
  let l;
  try { l = await Api.stokHareketleri(r.test_id, 200); } catch (e) { ov.querySelector(".sg-ic").innerHTML = `<div class="dy-bos">Geçmiş okunamadı.</div>`; return; }
  ov.querySelector(".sg-ic").innerHTML = l.length ? `<table class="stok-tablo sg-tablo"><thead><tr><th>Zaman</th><th>Tür</th><th class="sy">mL</th><th class="sy">Kalan</th><th>Kim / not</th></tr></thead><tbody>${l.map((h) => `<tr>
      <td>${esc(formatDateFull(h.created_at))}</td><td>${STOK_TUR[h.tur] || esc(h.tur)}${h.adet > 1 ? ` ×${h.adet}` : ""}</td>
      <td class="sy ${Number(h.ml) < 0 ? "stk-eksi" : "stk-arti"}">${Number(h.ml) > 0 ? "+" : ""}${mlFmt(h.ml)}${Number(h.eksik_ml) > 0 ? `<div class="stk-eksik" title="Stok yetmediği için düşülemeyen tüketim">eksik ${mlFmt(h.eksik_ml)}</div>` : ""}</td>
      <td class="sy">${mlFmt(h.kalan_ml)}</td>
      <td>${esc(h.yapan_adi || "")}${h.notu ? `<div class="stk-alt">${esc(h.notu)}</div>` : ""}${h.skt ? `<div class="stk-alt">SKT ${esc(new Date(h.skt + "T00:00:00").toLocaleDateString("tr-TR"))}</div>` : ""}</td></tr>`).join("")}</tbody></table>` : `<div class="dy-bos">Hareket yok.</div>`;
}
async function stokIhtiyacExcel() {
  let l;
  try { l = await Api.stokIhtiyac90(); } catch (e) { toast(stokHata(e, "İhtiyaç hesaplanamadı"), true); return; }
  const n = (v) => (v == null ? "" : Number(v));
  exportToExcel(l, [
    { label: "Test", value: (r) => r.ad },
    { label: "Test başı mL", value: (r) => n(r.test_basi_ml) },
    { label: "Son 90 gün tüketim (mL)", value: (r) => n(r.son90_ml) },
    { label: "Son 90 gün test", value: (r) => n(r.son90_test) },
    { label: "Önümüzdeki 90 gün ihtiyaç (mL)", value: (r) => n(r.ihtiyac90_ml) },
    { label: "Kalan (mL)", value: (r) => n(r.kalan_ml) },
    { label: "Eksik (mL)", value: (r) => n(r.eksik_ml) },
    { label: "Eksik (test)", value: (r) => n(r.eksik_test) },
    { label: "SKT", value: (r) => r.skt || "" },
  ], "stok_ihtiyac_90gun");
}

// ---- Excel'den içe aktar (stok_ice_aktar_sema.sql): toplu "ilk sayım" ----
// Uyarı / duyuru / bildirim üretmez. Şablonda katalogdaki tüm İHK testleri.
const SI_KOL = { id: "Test ID (değiştirmeyin)", ad: "Test", tb: "Test başı mL", hacim: "Lam başı µL (konsantre)", dil: "Dilüsyon 1:N (konsantre)", ml: "Mevcut stok mL", skt: "SKT (GG.AA.YYYY)", yz: "Uyarı %" };
function stokSablonIndir() {
  const l = (STOK || []).filter((r) => r.grup === "ihc").slice().sort((a, b) => String(a.ad).localeCompare(String(b.ad), "tr"));
  const tarih = (d) => (d ? d.split("-").reverse().join(".") : "");
  const rows = l.map((r) => ({
    [SI_KOL.id]: r.test_id, [SI_KOL.ad]: r.ad, [SI_KOL.tb]: r.test_basi_ml != null ? Number(r.test_basi_ml) : "",
    [SI_KOL.hacim]: "", [SI_KOL.dil]: "", [SI_KOL.ml]: r.stok_ml != null ? Number(r.stok_ml) : "",
    [SI_KOL.skt]: tarih(r.skt), [SI_KOL.yz]: r.uyari_yuzde ?? 20,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 38 }, { wch: 22 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 17 }, { wch: 9 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stok");
  XLSX.writeFile(wb, `stok_sablon_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
const siSayi = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  const t = String(v).trim().replace(/\s/g, "").replace(",", ".");
  return t === "" ? null : Number(t);
};
// SKT: Excel tarih seri no, Date, "GG.AA.YYYY" / "G.A.YY" ya da "YYYY-AA-GG" → "YYYY-AA-GG"
function siTarih(v) {
  if (v === null || v === undefined || v === "") return { d: null };
  let y, m, g;
  if (v instanceof Date) { y = v.getFullYear(); m = v.getMonth() + 1; g = v.getDate(); }
  else if (typeof v === "number") { const d = new Date(Math.round((v - 25569) * 86400000)); y = d.getUTCFullYear(); m = d.getUTCMonth() + 1; g = d.getUTCDate(); }
  else {
    const t = String(v).trim();
    let x = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
    if (x) { g = +x[1]; m = +x[2]; y = +x[3] < 100 ? 2000 + +x[3] : +x[3]; }
    else if ((x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +x[1]; m = +x[2]; g = +x[3]; }
    else return { hata: `SKT okunamadı: “${t}”` };
  }
  const d = new Date(Date.UTC(y, m - 1, g));
  if (!(y >= 2000 && y <= 2100) || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== g) return { hata: "SKT geçersiz tarih" };
  return { d: `${y}-${String(m).padStart(2, "0")}-${String(g).padStart(2, "0")}` };
}
// m: dizi dizisi (ilk satır başlık). Dönen: {eslesen, eslesmeyen, hatali, bos}
function stokIceAktarCozumle(m) {
  const sonuc = { eslesen: [], eslesmeyen: [], hatali: [], bos: 0 };
  if (!m || !m.length) return sonuc;
  const norm = (x) => String(x ?? "").toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const bas = m[0].map((x) => String(x ?? "").toLowerCase().replace(/\s+/g, " ").trim()); // "ID" → "id" (tr yerelinde "ıd" olur)
  const kol = (anah) => bas.findIndex((h) => anah.some((a) => h.startsWith(a)));
  const K = { id: kol(["test id"]), ad: kol(["test adı", "test"]), tb: kol(["test başı"]), hacim: kol(["lam başı"]), dil: kol(["dilüsyon"]), ml: kol(["mevcut stok", "stok"]), skt: kol(["skt", "son kullanma"]), yz: kol(["uyarı"]) };
  if (K.ad === K.id) K.ad = bas.findIndex((h, i) => i !== K.id && h.startsWith("test"));
  const ozet = new Map((STOK || []).map((r) => [r.test_id, r]));
  const adla = new Map();
  (KATALOG || []).filter((t) => t.aktif !== false && !t.birlesti_id).forEach((t) => {
    [t.ad, ...(t.es_adlar || [])].forEach((a) => { const k = norm(a); if (!adla.has(k) || t.grup === "ihc") adla.set(k, t); });
  });
  const gorulen = new Set();
  const al = (r, k) => (k >= 0 ? r[k] : "");
  for (let i = 1; i < m.length; i++) {
    const r = m[i] || [], satir = i + 1;
    const ad = String(al(r, K.ad) ?? "").trim(), id = String(al(r, K.id) ?? "").trim();
    const ham = { tb: al(r, K.tb), hacim: al(r, K.hacim), dil: al(r, K.dil), ml: al(r, K.ml), skt: al(r, K.skt), yz: al(r, K.yz) };
    if ([ham.tb, ham.hacim, ham.dil, ham.ml].every((v) => v === "" || v == null)) { if (ad || id) sonuc.bos++; continue; }
    const t = (id && (KATALOG || []).find((x) => x.id === id && !x.birlesti_id)) || (ad && adla.get(norm(ad))) || null;
    if (!t) { sonuc.eslesmeyen.push({ satir, ad: ad || id }); continue; }
    const hatalar = [];
    let tb = siSayi(ham.tb);
    const hacim = siSayi(ham.hacim), dil = siSayi(ham.dil);
    if (tb === null && hacim !== null && dil !== null && dil > 0) tb = Math.round((hacim / 1000 / dil) * 10000) / 10000;
    if (tb === null || !Number.isFinite(tb) || tb <= 0) hatalar.push("test başı mL yok ya da geçersiz (doğrudan ya da µL + dilüsyon)");
    const ml = siSayi(ham.ml);
    if (ml === null || !Number.isFinite(ml) || ml < 0) hatalar.push("mevcut stok mL yok ya da geçersiz");
    const yz = siSayi(ham.yz) ?? 20;
    if (!Number.isInteger(yz) || yz < 1 || yz > 90) hatalar.push("uyarı % 1–90 arası tam sayı olmalı");
    const skt = siTarih(ham.skt);
    if (skt.hata) hatalar.push(skt.hata);
    if (gorulen.has(t.id)) hatalar.push("aynı test dosyada birden çok kez");
    gorulen.add(t.id);
    if (hatalar.length) { sonuc.hatali.push({ satir, ad: t.ad, hata: hatalar.join("; ") }); continue; }
    const o = ozet.get(t.id);
    sonuc.eslesen.push({ satir, test_id: t.id, ad: t.ad, test_basi_ml: tb, stok_ml: ml, skt: skt.d, uyari_yuzde: yz,
      onceki: o && o.stok_ml != null ? Number(o.stok_ml) : null, stokYok: t.stok === "yok" });
  }
  return sonuc;
}
async function stokIceAktarPenceresi() {
  const ov = document.createElement("div");
  ov.className = "onay-ov";
  ov.innerHTML = `<div class="onay-kutu stok-ice" role="dialog" aria-modal="true" aria-labelledby="siBaslik">
      <h3 id="siBaslik">Excel'den içe aktar — ilk sayım</h3>
      <p class="onay-aciklama">1) Şablonu indirin: katalogdaki tüm İHK testleri listelidir. 2) Doldurduğunuz satırlar için stok takibi açılır, sayılan miktar “ilk sayım” olarak kaydedilir. Boş bırakılan satırlar atlanır. Bu yükleme <b>hiçbir uyarı, duyuru ya da bildirim</b> üretmez.</p>
      <div class="btnrow"><button type="button" class="btn-ghost btn-sm" id="siSablon">Şablonu indir</button>
        <label class="btn-ghost btn-sm si-dosya">Dosya seç…<input type="file" id="siDosya" accept=".xlsx,.xls,.csv" hidden></label></div>
      <div class="si-onizleme" id="siOnizleme"></div>
      <div class="onay-btns"><button type="button" class="btn-ghost" data-si-x>Vazgeç</button><button type="button" class="btn-primary" id="siOnay" disabled>İçe aktar</button></div>
    </div>`;
  const kapat = () => { document.removeEventListener("keydown", tus, true); ov.remove(); };
  const tus = (e) => { if (e.key === "Escape") { e.preventDefault(); kapat(); } };
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-si-x]")) kapat(); });
  document.addEventListener("keydown", tus, true);
  document.body.appendChild(ov);
  if (!STOK) await stokYukle();
  let c = null;
  ov.querySelector("#siSablon").onclick = stokSablonIndir;
  ov.querySelector("#siDosya").onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const el = ov.querySelector("#siOnizleme");
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      const m = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
      c = stokIceAktarCozumle(m);
    } catch (x) { el.innerHTML = `<div class="dy-bos">Dosya okunamadı.</div>`; return; }
    const tablo = (bas, satirlar) => `<table class="stok-tablo si-tablo"><thead><tr>${bas.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${satirlar.join("")}</tbody></table>`;
    el.innerHTML = `<div class="si-ozet"><span class="si-say iyi">Eşleşen ${c.eslesen.length}</span><span class="si-say${c.eslesmeyen.length ? " uyari" : ""}">Eşleşmeyen ${c.eslesmeyen.length}</span><span class="si-say${c.hatali.length ? " kotu" : ""}">Hatalı ${c.hatali.length}</span><span class="si-say">Boş (atlandı) ${c.bos}</span></div>
      ${c.hatali.length ? `<div class="m-label">Hatalı satırlar — aktarılmaz</div>${tablo(["Satır", "Test", "Sorun"], c.hatali.map((h) => `<tr><td>${h.satir}</td><td>${esc(h.ad)}</td><td class="stk-eksik">${esc(h.hata)}</td></tr>`))}` : ""}
      ${c.eslesmeyen.length ? `<div class="m-label">Katalogda bulunamayan — aktarılmaz</div>${tablo(["Satır", "Dosyadaki ad"], c.eslesmeyen.map((h) => `<tr><td>${h.satir}</td><td>${esc(h.ad)}</td></tr>`))}` : ""}
      ${c.eslesen.length ? `<div class="m-label">Aktarılacak</div>${tablo(["Test", "Test başı mL", "Stok mL", "≈ Test", "SKT", "Uyarı %", ""], c.eslesen.map((h) => `<tr><td>${esc(h.ad)}</td><td class="sy">${tbFmt(h.test_basi_ml)}</td><td class="sy">${mlFmt(h.stok_ml)}</td><td class="sy">≈ ${Math.floor(h.stok_ml / h.test_basi_ml).toLocaleString("tr-TR")}</td><td>${h.skt ? esc(h.skt.split("-").reverse().join(".")) : "—"}</td><td class="sy">%${h.uyari_yuzde}</td><td class="stk-alt">${h.onceki != null ? `mevcut ${mlFmt(h.onceki)} mL → sayım` : "yeni"}${h.stokYok ? " · katalogda “Stokta yok” (değişmez)" : ""}</td></tr>`))}` : ""}`;
    const b = ov.querySelector("#siOnay");
    b.disabled = !c.eslesen.length;
    b.textContent = c.eslesen.length ? `İçe aktar (${c.eslesen.length} test)` : "İçe aktar";
  };
  ov.querySelector("#siOnay").onclick = async (e) => {
    if (!c || !c.eslesen.length) return;
    e.target.disabled = true;
    try {
      const s = await Api.stokIceAktar(c.eslesen.map((h) => ({ test_id: h.test_id, test_basi_ml: h.test_basi_ml, stok_ml: h.stok_ml, skt: h.skt, uyari_yuzde: h.uyari_yuzde })));
      toast(`${c.eslesen.length} test içe aktarıldı (${s && s.giris || 0} ilk sayım, ${s && s.duzeltme || 0} sayım düzeltmesi)`);
      kapat();
    } catch (x) { toast(stokHata(x, "İçe aktarılamadı"), true); e.target.disabled = false; return; }
    await stokYukle(); stokListeCiz();
  };
}

// İstatistikler: aylık stok tüketimi (mL ve test) + 90 gün ihtiyacı.
async function istStokBlokYukle(bas, bit, seq) {
  if (typeof Api.stokAylik !== "function") return;
  let l = null;
  try { l = await Api.stokAylik(bas, bit); } catch (e) { l = null; }
  const el = $("#istStokBlok");
  if (!l || !el || seq !== istSeq) return;
  const aylar = [...new Set(l.map((r) => r.ay))];
  const toplam = (a, k) => l.filter((r) => r.ay === a).reduce((s2, r) => s2 + Number(r[k] || 0), 0);
  el.innerHTML = `<div class="ist-blok-bas"><div class="m-label">İHK stok tüketimi</div><div class="grow"></div>
      <button type="button" class="btn-ghost btn-sm" id="istStokExcel" ${l.length ? "" : "disabled"}>Aylık (Excel)</button>
      <button type="button" class="btn-ghost btn-sm" id="istStokIhtiyac">90 gün ihtiyacı (Excel)</button></div>
    <div class="ist-alt">Net tüketim (İşleme alınan − geri alınan), stok takibindeki testler.</div>
    ${l.length ? `<table class="stok-tablo ist-stok"><thead><tr><th>Ay</th><th>Test</th><th class="sy">mL</th><th class="sy">Test (lam)</th></tr></thead><tbody>${aylar.map((a) => l.filter((r) => r.ay === a).map((r, i) => `<tr>${i === 0 ? `<td rowspan="${l.filter((x) => x.ay === a).length + 1}">${esc(a)}</td>` : ""}<td>${esc(r.ad)}</td><td class="sy">${mlFmt(r.ml)}</td><td class="sy">${istN(r.test)}</td></tr>`).join("") + `<tr class="ist-stok-top"><td>Toplam</td><td class="sy">${mlFmt(toplam(a, "ml"))}</td><td class="sy">${istN(toplam(a, "test"))}</td></tr>`).join("")}</tbody></table>` : `<div class="dy-bos">Bu aralıkta stok tüketimi yok.</div>`}`;
  el.classList.remove("hidden");
  $("#istStokExcel").onclick = () => exportToExcel(l, [
    { label: "Ay", value: (r) => r.ay }, { label: "Test", value: (r) => r.ad },
    { label: "mL", value: (r) => Number(r.ml) }, { label: "Test (lam)", value: (r) => Number(r.test) },
  ], "stok_aylik_tuketim");
  $("#istStokIhtiyac").onclick = stokIhtiyacExcel;
}

// ---------------- Bildirim teşviki ----------------
// Hiç push aboneliği olmayan kullanıcıya, günde en fazla bir kez, kapatılabilir
// şerit. iOS'ta ana ekrana eklenmemişse önce "Ana ekrana ekle" talimatı (iOS
// bildirimleri yalnız ana ekrandaki uygulamada çalışır). İzin engellenmişse,
// tarayıcı desteklemiyorsa (iOS dışı) ya da bugün kapatıldıysa gösterilmez.
const tesvikKey = () => `istem_push_tesvik:${session ? session.id : ""}`;
const bugunStr = () => new Date().toLocaleDateString("sv-SE");
// Süresi dolduğu için (404/410) silinen abonelik sonrası: bu cihazda abonelik
// yoksa "Bildirimler kapandı — yeniden açın" şeridi (görülen zaman saklanır).
const kapandiKey = () => "istem_push_kapandi:" + (session ? session.id : "");
async function pushKapandiKontrol() {
  if (!session || !pushDestek() || Notification.permission !== "granted" || typeof Api.benimPushDurumum !== "function") return;
  let d;
  try { d = await Api.benimPushDurumum(); } catch (e) { return; }
  if (!d || !d.son_suresi_dolan) return;
  let gorulen = "";
  try { gorulen = localStorage.getItem(kapandiKey()) || ""; } catch (e) { /* yoksa göster */ }
  if (gorulen >= d.son_suresi_dolan) return;
  const sub = await pushAbonelik().catch(() => null);
  const sunucuda = sub ? await Api.pushAbonelikVarMi(sub.endpoint).catch(() => false) : false;
  if (sunucuda) return; // bu cihaz kayıtlı — kapanan başka bir cihazdı
  let el = $("#pushKapandi");
  if (!el) {
    el = document.createElement("div");
    el.id = "pushKapandi"; el.className = "push-tesvik push-kapandi"; el.setAttribute("role", "alert");
    const serit = $("#duyuruSerit");
    if (serit) serit.after(el); else $("#appRoot").prepend(el);
  }
  const kapat = () => { try { localStorage.setItem(kapandiKey(), d.son_suresi_dolan); } catch (e) { /* oturumluk */ } el.remove(); };
  el.innerHTML = `<span class="pt-ikon" aria-hidden="true">🔕</span><span class="pt-metin"><b>Bildirimler kapandı</b> — bu cihazın bildirim aboneliğinin süresi dolmuş. Bildirim almak için yeniden açın.</span><button type="button" class="btn-primary btn-sm" data-kapandi-ac>Yeniden aç</button><button type="button" class="pt-x" data-kapandi-x aria-label="Kapat">×</button>`;
  el.onclick = async (e) => {
    if (e.target.closest("[data-kapandi-x]")) { kapat(); return; }
    if (e.target.closest("[data-kapandi-ac]")) { await bildirimleriAc(); if (pushDurum.abone) kapat(); }
  };
}

async function pushTesvikKontrol() {
  if (!session) return;
  const iosEksik = iosMu() && !anaEkrandaMi();
  if (!iosEksik && (!pushDestek() || Notification.permission === "denied")) return;
  try { if (localStorage.getItem(tesvikKey()) === bugunStr()) return; } catch (e) { /* depolama yoksa yine göster */ }
  let n;
  try { n = await Api.pushAbonelikSayisi(session.id); } catch (e) { return; }
  if (n > 0 || !session) return;
  pushTesvikGoster(iosEksik);
}
function pushTesvikKapat() {
  try { localStorage.setItem(tesvikKey(), bugunStr()); } catch (e) { /* yalnız bu oturum */ }
  const el = $("#pushTesvik"); if (el) el.remove();
}
function pushTesvikGoster(iosEksik) {
  let el = $("#pushTesvik");
  if (!el) {
    el = document.createElement("div");
    el.id = "pushTesvik";
    el.className = "push-tesvik";
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "Bildirimleri açın");
    const serit = $("#duyuruSerit");
    if (serit) serit.after(el); else $("#appRoot").prepend(el);
  }
  el.innerHTML = iosEksik
    ? `<span class="pt-ikon" aria-hidden="true">🔔</span><span class="pt-metin">iPhone/iPad'de bildirimler yalnız ana ekrandaki uygulamada çalışır: Safari'de <b>Paylaş → Ana Ekrana Ekle</b>, sonra uygulamayı ana ekrandaki simgesinden açıp bildirimleri açın.</span><button type="button" class="pt-x" data-tesvik-kapat aria-label="Kapat">×</button>`
    : `<span class="pt-ikon" aria-hidden="true">🔔</span><span class="pt-metin">Kritik duyuruları ve istem bildirimlerini kaçırmamak için bildirimleri açın</span><button type="button" class="btn-primary btn-sm" data-tesvik-ac>Aç</button><button type="button" class="pt-x" data-tesvik-kapat aria-label="Kapat">×</button>`;
  el.onclick = async (e) => {
    if (e.target.closest("[data-tesvik-kapat]")) { pushTesvikKapat(); return; }
    if (e.target.closest("[data-tesvik-ac]")) {
      await bildirimleriAc();
      if (pushDurum.abone) pushTesvikKapat();
    }
  };
}

function pushAksiyon(ne) {
  if (ne === "ac") bildirimleriAc();
  else if (ne === "kapat") bildirimleriKapat();
  else if (ne === "deneme") bildirimDeneme();
}

async function bildirimleriAc() {
  if (!pushDestek()) return;
  // İzin isteği butona basma anında, ilk await'ten ÖNCE (iOS: kullanıcı hareketi içinde).
  const izin = await Notification.requestPermission();
  if (izin !== "granted") { toast("Bildirim izni verilmedi", true); renderPrefs(); return; }
  pushDurum.mesgul = true; renderPrefs();
  try {
    const anahtar = await Api.vapidAcikAnahtar();
    if (!anahtar) throw Object.assign(new Error("kurulum yok"), { kurulumYok: true });
    const reg = await swHazir();
    let sub = await reg.pushManager.getSubscription();
    // Sunucu anahtarı değişmişse eski abonelik geçersiz — yenisi alınır.
    const beklenen = b64uToU8(anahtar);
    const mevcut = sub && sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
    if (sub && (!mevcut || mevcut.length !== beklenen.length || mevcut.some((x, i) => x !== beklenen[i]))) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: beklenen });
    const j = sub.toJSON();
    await Api.pushAboneOl(j.endpoint, j.keys);
    // Varsayılan tercih: kişinin kendi ekibinin (aktif) grupları — yalnız hiç tercihi yoksa.
    let tercihler = await Api.getBildirimTercihleri(session.id);
    if (!tercihler.length && benimEkip()) {
      const varsayilan = ekipGruplari(benimEkip()).filter((k) => GROUPS.some(([g]) => g === k));
      if (varsayilan.length) { await Api.bildirimTercihleriEkle(session.id, varsayilan); tercihler = varsayilan; }
    }
    pushDurum.abone = true;
    pushDurum.tercihler = new Set(tercihler);
    const pt = $("#pushTesvik"); if (pt) pt.remove();
    toast("Bildirimler bu cihazda açıldı");
  } catch (e) {
    toast(e && e.kurulumYok ? "Bildirim sunucusu henüz kurulmamış (yönetici kurulum adımı)" : `Bildirimler açılamadı — ${pushHataAciklama(e)}`, true);
  } finally {
    pushDurum.mesgul = false;
    renderPrefs();
  }
}

// Cihazda nedenin görünmesi için: sık durumlar Türkçe ipucuyla, her zaman
// tarayıcının asıl mesajı köşeli parantezde.
function pushHataAciklama(e) {
  const m = `${e && e.name && e.name !== "Error" ? `${e.name}: ` : ""}${(e && e.message) || e}`;
  if (/push service|Registration failed|AbortError/i.test(m)) {
    return `tarayıcının push servisine ulaşılamadı. Google Play Hizmetleri olmayan telefonlarda (ör. bazı Huawei/Honor) ya da Brave, Samsung İnternet gibi tarayıcılarda olur; Chrome ile deneyin. [${m}]`;
  }
  if (/Service worker hazır değil/.test(m)) return `uygulamanın arka plan bileşeni yüklenemedi; sayfayı yenileyip tekrar deneyin. [${m}]`;
  if (/NotAllowedError|permission/i.test(m)) return `tarayıcı izin vermedi; site ayarlarından bildirime izin verin. [${m}]`;
  return m;
}

async function bildirimleriKapat({ sessiz = false } = {}) {
  const sub = await pushAbonelik().catch(() => null);
  if (sub) {
    try { await Api.pushAbonelikSil(sub.endpoint); } catch (e) { /* başkasının kaydıysa RLS dokundurmaz */ }
    try { await sub.unsubscribe(); } catch (e) { /* zaten düşmüş */ }
  }
  pushDurum.abone = false;
  if (!sessiz) { toast("Bu cihazda bildirimler kapatıldı"); renderPrefs(); }
}

async function bildirimDeneme() {
  pushDurum.mesgul = true; renderPrefs();
  try {
    const r = await Api.pushDeneme();
    pushDurum.deneme = r || { hata: "yanıt yok" };
    if (r && r.gonderilen) toast(`Test bildirimi gönderildi (${r.gonderilen} cihaz) — uygulama öndeyse görünmeyebilir`);
    else toast(`Test bildirimi gönderilemedi${r && r.hata ? `: ${r.hata}` : ""}`, true);
    if (r && r.silinen) { pushDurum.abone = false; pushDurumYenile(); }
  } catch (e) {
    pushDurum.deneme = { hata: (e && e.message) || "Gönderilemedi" };
    toast("Test bildirimi gönderilemedi", true);
  } finally {
    pushDurum.mesgul = false;
    renderPrefs();
  }
}

async function pushGrupDegis(kod, acik) {
  try {
    await Api.setBildirimTercihi(session.id, kod, acik);
    if (acik) pushDurum.tercihler.add(kod); else pushDurum.tercihler.delete(kod);
  } catch (e) {
    toast("Tercih kaydedilemedi", true);
  }
  renderPrefs();
}

// ---------------- Boot ----------------
(async function boot() {
  navDarUygula();
  $("#authSubmit").addEventListener("click", handleAuthSubmit);
  $("#authPin").addEventListener("keydown", (e) => { if (e.key === "Enter") handleAuthSubmit(); });
  $("#logoutBtn").addEventListener("click", handleLogout);
  $("#updateBannerBtn").addEventListener("click", () => location.reload());
  $("#updateBannerClose").addEventListener("click", () => $("#updateBanner").classList.remove("show"));
  registerSW();

  // Eski (Auth migrasyonundan önceki) "istem_session" localStorage işareti —
  // artık hiçbir yerde yazılmıyor/okunmuyor, sadece eski taraycılarda kalmış
  // olabilecek kopyayı bir kerelik temizliyoruz. ASLA güvenilmez: tek
  // güvenilir kaynak her zaman client.auth.getSession()'dır — secure_rls_
  // authenticated.sql çalıştıktan sonra RLS authenticated-only kilitli
  // olduğundan, doğrulanmamış bir oturumla açılan İş Kuyruğu'nda TÜM veri
  // istekleri sessizce başarısız oluyordu (kullanıcı elle çıkış yapıp tekrar
  // girene kadar).
  try { localStorage.removeItem("istem_session"); } catch (e) { /* localStorage kapalıysa önemli değil */ }

  // #bootLoadCard (index.html'de varsayılan görünür) bu kontrol sonuçlanana
  // kadar tek görünen şey — ne boş bir giriş formu flaşı, ne de doğrulanmamış
  // bir oturumla doğrudan uygulama.
  let real = null;
  try { real = await Api.getCurrentAuthSession(); } catch (e) { real = null; }
  if (real) {
    await initApp(real);
  } else {
    showAuth();
  }
})();
