# İstem — kurulum

## 1) Supabase
1. `istem_sistemi_sema.sql` dosyasını Supabase SQL Editor'de çalıştırın.
2. Ardından `policies.sql` dosyasını çalıştırın (RLS + realtime yayını).
3. Ardından `setler_sema.sql` dosyasını çalıştırın (İstek Setleri + Cihazlar tabloları, eski "hazır setler"i otomatik taşır — idempotenttir, tekrar çalıştırmak güvenlidir).
4. Ardından `hizmetler_sema.sql` dosyasını çalıştırın (faturalama alanları: `istemler.fatura_girildi/fatura_giren_id/fatura_zamani` — idempotenttir).
5. Ardından `yonetim_sema.sql` dosyasını çalıştırın (`test_gruplari` referans tablosu + `test_katalog`/`sablonlar`/`istem_kalemleri`/`istek_setleri`'ndeki sabit CHECK kısıtını FK'ya çevirir — idempotenttir, mevcut veriyi bozmaz).
6. Settings → API'den **Project URL** ve **anon public key**'i alıp [app/config.js](app/config.js) içine yazın.

## 1b) Supabase Auth'a geçiş (RLS'yi gerçekten kilitlemek için)
Prototipte RLS `anon` rolüne tam açıktı — bu, giriş ekranını hiç görmeden anon key ile doğrudan veriye erişimi engellemiyordu. Bunu kapatmak için sırasıyla:

1. `auth_setup_sema.sql`'i çalıştırın (katkısal — `kullanicilar.email`/`auth_user_id` kolonları + `kullanicilar_login_v` görünümü).
2. **Supabase Dashboard → Authentication → Sign In / Providers → Email → "Confirm email" kapatın.** Bu adım SQL ile yapılamaz. Kapatılmazsa `@istem.local` sahte adreslerine gerçek e-posta gitmediği için yeni hesaplar sonsuza dek onaylanmamış kalır, giriş yapamaz.
3. Bu kod deploy edildikten sonra (zaten deploy) mevcut kullanıcılarla eski yoldan (düz PIN karşılaştırma, geçici fallback) giriş yapılabilir. **Kullanıcılar** sayfasına gidip **"Auth hesabı olmayanları taşı"** butonuna basın — herkes için gerçek bir Supabase Auth hesabı oluşur, mevcut PIN'leri şifre olur.
4. Bir kullanıcıyla çıkış yapıp tekrar giriş yaparak artık gerçek Auth üzerinden girdiğini doğrulayın (liste "Auth hesabı yok" ibaresi göstermemeli).
5. **Ancak o zaman** `secure_rls_authenticated.sql`'i çalıştırın — bu, tüm tabloları `authenticated`-only yapar (anon erişimi tamamen keser). Migrasyon tamamlanmadan bu dosyayı çalıştırırsanız taşınmamış kullanıcılar kilitlenir.
6. (İsteğe bağlı, ileride) `api.js`'teki `login()` içindeki "GEÇİCİ fallback" bloğu kaldırılabilir, `kullanicilar.pin` kolonu düşürülebilir — artık kullanılmıyor.

## 1c) Rol bazlı yetkiler (`yetki_sema.sql`)
**Sıra önemli: önce SQL, sonra kod deploy.** Yeni kod girişte `kullanicilar.is_admin`'i okur; kolon yoksa giriş kırılır.

1. `secure_rls_authenticated.sql` çalışmış ve herkes Auth'a taşınmış olmalı (script bunu kendisi kontrol eder, değilse hiçbir şey yapmadan durur).
2. `yetki_sema.sql`'i SQL Editor'de çalıştırın (tek transaction, idempotent). İlk yönetici olarak **Öğr. Gör. Dr. Fatih Demir** hesabını id + birebir ad ile işaretler; birebir eşleşme tek değilse ya da benzer isimli başka bir hesap (pasifler dahil) varsa durur ve eşleşen satırları listeler — en yakın eşleşmeyi otomatik seçmez.
3. Kodu deploy edin.

Getirdikleri:
- **Yönetici (`is_admin`)**: Yönetim sayfaları (İstatistikler, Kullanıcılar, Test Grupları, Test Kataloğu, Yedekler) sadece yöneticiye görünür; `kullanicilar`/`test_gruplari` yazma, `test_katalog` düzenleme/silme ve yedek indirme RLS'te de sadece yönetici.
- **İstek Setleri**: teknisyen dışında herkes ekler/düzenler/siler; teknisyen sadece görür. Yeni yöneticiyi Kullanıcılar formundaki "Yönetici" kutusuyla atayın.
- **Kalem silme**: yönetici her kalemi (Tamamlandı dahil); diğerleri sadece kendi açtığı istemdeki, Tamamlandı olmayan kalemleri.
- **Durum değiştirme** (İşleme Al / Tamamla / Geri Al): yalnız yönetici ve teknisyen; uzman/asistan (admin değilse) kendi Bekleyen kalemini yalnız "İptal Et" (silme kuralı) ile geri çeker (veritabanında trigger ile; son hali `ekip_sema.sql`'de). Arayüzde "Cihazda" durumu "İşlemde" olarak görünür; veritabanındaki değer `cihazda` kalır.
- **Teknisyen**: sıfırdan istem giremez, Şablonlar'a erişemez, İstek Setleri'ni düzenleyemez; tek istem yolu detay panelindeki "Tekrar İste".
- **Tekrar İste**: aynı test/blok için yeni bir istem kaydı + Bekleyen kalem (`istem_kalemleri.tekrar_kaynagi_id` kaynağa bağlı). Hizmetler'de "Tekrar" rozetiyle görünür.
- **Kalite notu** (`istem_kalemleri.kalite_notu`) ve **herkese açık şablon** (`sablonlar.herkese_acik`).
- `istemler` ve `istem_kalemleri`'nde UPDATE kolon bazlıdır (sadece fatura / durum-cihaz-kalite notu kolonları).

⚠️ Bu dosyadan SONRA `policies.sql`, `setler_sema.sql`, `yonetim_sema.sql` ya da `secure_rls_authenticated.sql`'i yeniden çalıştırmayın — eski "herkese açık" politikaları geri ekler. Çalıştırırsanız ardından `yetki_sema.sql`'i ve `ek_ozellikler_sema.sql`'i tekrar çalıştırın.

## 1d) Kendi profilim: PIN + fotoğraf (`profil_sema.sql`)
`yetki_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (idempotent). Yeni kod girişte `kullanicilar.avatar_url`'i okur.

- Herkes (rol farkı yok) sol alttaki kullanıcı alanından **kendi** PIN'ini değiştirir: eski PIN, girişle aynı yoldan doğrulanır, yeni PIN doğrudan Supabase Auth şifresi olur. `kullanicilar.pin`'e yeni PIN **yazılmaz** (o kolonu giriş yapan herkes okuyabilir; Auth hesabı olanlar için hiçbir yerde kullanılmıyor) — sadece varsa eski kopya temizlenir.
- Profil fotoğrafı: private `avatarlar` bucket'ı, herkes yalnızca kendi klasörüne (`<auth_uid>/…`) yazar, giriş yapan herkes okur (uygulama imzalı URL kullanır). Tarayıcıda 256×256 kare JPEG'e küçültülür; JPG/PNG, en fazla 2 MB.
- Tema / mod / tablo yoğunluğu tercihleri veritabanında değil, tarayıcının localStorage'ında kullanıcı başına tutulur (`app/tema.js`).

**Yeni kullanıcı eklerken / oluştururken:** Auth hesabı oturum saklamayan ayrı bir Supabase client ile açılır — yöneticinin kendi oturumu hiç değişmez.

## 1d2) Kısaltma, çoklu not, toplu tekrar, istatistikler (`ek_ozellikler_sema.sql`)
`yetki_sema.sql` ve `profil_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (tek transaction, idempotent). Yeni kod `istem_kuyruk_v`'nin `notlar` / `isteyen_kisaltma` / `uzman_kisaltma` kolonlarını ve `kullanicilar.kisaltma`'yı okur.

- **Kısaltma** (`kullanicilar.kisaltma`): Kullanıcılar formundan yönetici girer; İş Kuyruğu ve Hizmetler'de İsteyen / Uzman Adına'da kısaltma görünür (tam ad ipucu olarak; kısaltma yoksa tam ad). Büyük/küçük harf duyarsız benzersiz.
- **Çoklu not** (`istem_notlari`): istem başına yazan + zaman damgalı liste; düzenleme yok, yazan kendi notunu / yönetici her notu siler. Eski `istemler.not_metni` silinmez, içeriği listeye taşınır (tekrar çalıştırmak çift kayıt üretmez). Önbellekte kalmış eski sürüm hâlâ `not_metni` yazarsa trigger listeye kopyalar.
- **Toplu Tekrar İste** (`tekrar_iste_toplu`): seçili Cihazda/Tamamlandı kalemler; aynı kaynak istemden gelenler tek yeni istemde toplanır.
- **İstatistikler** (`istatistik()`, yalnız yönetici): canlı veriden haftalık/aylık istem, kalem, tip dağılımı, kullanıcı bazında istem, uzman adına dağılım, ortalama/medyan tamamlanma süresi. Son hali `ozet_yedek_sema.sql`'de.
- İş Kuyruğu'nda 30 günden eski **Tamamlandı** kayıtlar varsayılan gizlidir ("Eski kayıtları göster" + "N eski kayıt gizli" sayacı); vaka görünümü her zaman tüm geçmişi gösterir. Bu gizleme **yalnız İş Kuyruğu ekranı** içindir: İstatistikler, Excel'e Aktar (tıklandığı anda sunucudan tam liste çekilir; "Filtreye uyanlar" sütun filtrelerini eskiler dahil tam listeye uygular), Hizmetler ve otomatik yedekler her zaman tüm kayıtları kapsar.

## 1e) Günlük yedek (`daily-backup` Edge Function)
Her gece 02:00'de (pg_cron, `yedekler_sema.sql`) çalışır. Excel dosyasında önce okunabilir sayfalar (İstemler, İstem Kalemleri, Durum Geçmişi — ID yerine kullanıcı/test/cihaz adları), sonra geri yükleme için ham tablolar (`ham_*`, notlar dahil) bulunur. `ham_istem_log`'un sonundaki `patoloji_no` / `blok_no` / `test_adi` kolonları okuma kolaylığı içindir (geri yüklerken atılır). Dosya iki BAĞIMSIZ yere gider: `yedekler` bucket'ı ve Resend ile `patolojiselcuktip@gmail.com` (ek). Biri başarısız olursa diğeri yine tamamlanır; hata Edge Function loglarında görünür.

- `yedek_eposta_sema.sql`: Resend anahtarını Vault'tan (`istem_resend_key`) sadece fonksiyonun okuyabileceği `yedek_resend_anahtari()` + cron isteğinin zaman aşımını 60 sn'ye çıkarır.
- Fonksiyon kodu değişince: `npx supabase functions deploy daily-backup`
- Resend ücretsiz planda `onboarding@resend.dev` gönderen adresi sadece Resend hesabının sahibi olan e-postaya gönderebilir.

## 1f) Haftalık / aylık özet (`ozet-yedek` Edge Function, `ozet_yedek_sema.sql`)
Günlük ham veri yedeğinden ayrı ve ek. Aynı altyapı: Vault'taki service_role ve Resend anahtarları, `yedekler` bucket'ı, aynı alıcı. Hesap İstatistikler sayfasıyla **aynı** `istatistik()` fonksiyonundan gelir.

| İş (pg_cron, UTC) | Türkiye saati | Kapsam | Dosya |
|---|---|---|---|
| `haftalik-istem-ozet` `0 2 * * 1` | Pazartesi 05:00 | önceki hafta (Pzt–Paz) | `istem_haftalik_ozet_2026-W40.xlsx` (ISO hafta) |
| `aylik-istem-ozet` `0 2 1 * *` | ayın 1'i 05:00 | önceki ay | `istem_aylik_ozet_2026-09.xlsx` |

- Sayfalar: Özet, Günlük Döküm (haftalık) / Haftalık Döküm (aylık), Tip Dağılımı, Kullanıcı Bazında, Uzman Adına.
- Kurulum sırası: panelde `ozet-yedek` fonksiyonunu oluşturup `supabase/functions/ozet-yedek/index.ts`'yi yapıştırın, deploy edin → `ozet_yedek_sema.sql`'i çalıştırın.
- Elle / geçmişe dönük: gövde `{"periyot":"hafta"}` (önceki hafta) ya da `{"periyot":"ay","bas":"2026-09-01"}` (o tarihi içeren dönem) — sorgu `ozet_yedek_sema.sql`'in sonunda.
- Yedekler sayfası dosyaları adından Günlük / Haftalık / Aylık olarak etiketler ve süzer.

## 1g) Ekipler, kapsam, kesit iş listesi (`ekip_sema.sql`)
`ek_ozellikler_sema.sql` ve `ozet_yedek_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (idempotent; teslimde 4 parça).

| Grup | Ekip | Kesit gerektirir | Kısa ad |
|---|---|---|---|
| ihc | immun | ✓ | İHK |
| hk, mol, fish | histomol | ✓ | HK, MOL, FISH |
| diger | histomol | — | Diğer |
| hucre, yayma | sito | — | Hücre, Yayma |
| kesit | kesit | — | Kesit |

- Varsayılanlar yalnız kolon ilk eklendiğinde yazılır; sonra **Test Grupları** sayfasından düzenlenir (ekip, kesit gerektirir, kısa ad). Kullanıcının ekibi (`immun / histomol / sito / kesit / arsiv / sekreter`) **Kullanıcılar** sayfasından atanır; sekreter girişte Hizmetler'de açılır.
- **İş Kuyruğu:** üstte kapsam çipleri (Benim İsteklerim · Ekibim · Tümü · her aktif grup), altında durum sekmeleri (Bekleyen / İşlemde / Tamamlandı / Hepsi; sayaçlar kapsama göre). Varsayılan: uzman/asistan → Benim İsteklerim, teknisyen → Ekibim, yönetici → Tümü.
- **Kesit ekranı** (kesit grubunun çipi / kesit ekibinin "Ekibim"i): satır = patoloji no + blok; kesilecek = (kesit gerektiren grupta Bekleyen ve `kesildi_at` boş) veya (kesit grubunda Tamamlandı değil). **Kesildi** (`blok_kesildi`, yönetici + teknisyen) yalnız satırda görünen kalemlere uygulanır: kesit gerektirenlere `kesildi_at/kesen_id` (durum Bekleyen kalır → diğer ekranlarda "Kesit hazır"), kesit grubundakiler Tamamlandı. `blok_kesildi_geri_al` son işlemi geri alır (işleme alınmış kalemlere dokunmaz).
- Aynı patoloji no + blokta başka gruptan tamamlanmamış istek varsa satırda "+HK" gibi çapraz uyarı rozeti çıkar.
- Teknisyende "Benim İsteklerim" çipi yok, "Ekibim" ilk sırada ve varsayılan; ekibi atanmamışsa Tümü açılır ve "Ekibiniz atanmamış" uyarısı çıkar.
- Grup çipi ya da "Ekibim" seçiliyken, aynı vaka + bloktaki diğer grupların tamamlanmamış kalemleri ana kalemin altında "ilişkili" satırlar olarak görünür (eşleştirme kuralı ve "İlişkilileri dahil et" için bkz. 1k). Kapsam satırındaki "İlişkilileri göster" anahtarı tarayıcıda hatırlanır (`istem_iliskili`). Yazdır ve Excel'e Aktar ilişkilileri işaretli olarak içerir; Kesit ekranında blok satırının altında gösterilir.
- İHK altındaki "Yeni kesit" katalog girdisi silinmez, pasifleştirilir (isim tahmin edilmez: tek eşleşme yoksa hiçbir şey değişmez, 4. parçanın sonucu eşleşenleri listeler).

## 1h) Web Push bildirimleri (`push-gonder` Edge Function, `push_sema.sql`)
Uygulama kapalıyken de yeni istekler telefona/bilgisayara sistem bildirimi olarak gelir; ekran içi banner + ses aynen sürer.

**Akış:** `istem_kalemleri` INSERT → `push_tetikle()` trigger'ı → istem başına **tek** kez (`push_gonderimleri`) `net.http_post` → `push-gonder` → alıcıların her cihazına. pg_net isteği işlem kesinleştikten sonra gider (geri alınırsa hiç gitmez); hiç abonelik yoksa çağrı yapılmaz; hata istem kaydını asla engellemez.

- Alıcılar: `bildirim_tercihleri`nde istemin gruplarından birini seçmiş, aktif ve istemi açan kişi olmayan kullanıcılar. Metin alıcının kendi gruplarına göre: `17730/26 · 3 İHK (Acil)`. 404/410 dönen abonelik silinir.
- Şifreleme (RFC 8291, aes128gcm) ve VAPID imzası (RFC 8292, ES256) dış paket olmadan WebCrypto ile; RFC 8291 Ek A test vektörüyle birebir doğrulandı.
- VAPID anahtarını fonksiyon kendisi üretip Vault'a yazar (`istem_vapid_private`, `istem_vapid_public`) — özel anahtar kimseye görünmez; yalnız ilk kurulumda üretilir.
- Kullanıcı: Ayarlar → Bildirimler → **Bildirimleri aç** (izin yalnız bu butonla istenir), grup seçimi (ilk açılışta kendi ekibinin grupları), **Deneme bildirimi**, **Bu cihazda kapat**. Çıkışta o cihazın aboneliği silinir (ortak bilgisayar). iPhone/iPad: iOS 16.4+, önce Ana Ekrana Ekle.
- Uygulama açık ve öndeyken sistem bildirimi gösterilmez (iOS hariç — Apple her push'ta bildirim ister).

**Kurulum (panelden, CLI yok):**
1. Edge Functions → yeni fonksiyon `push-gonder` → `supabase/functions/push-gonder/index.ts`'yi yapıştır → Deploy ("Verify JWT" açık).
2. SQL Editor: `push_sema.sql` (3 parça).
3. SQL Editor: dosyanın sonundaki "KURULUM" sorgusu (anahtar üretimi) + iki kontrol sorgusu.
4. Teşhis: `select * from push_gonderimleri order by created_at desc limit 10;`

## 1i) Arşiv ekibi, yazdırma kayıtları, Hizmetler gruplama (`arsiv_yazdirma_sema.sql`)
`ekip_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (idempotent; teslimde 3 parça). `ekip_sema.sql` ya da bu dosya yeniden çalıştırılırsa kuyruk görünümünü (`istem_kuyruk_v`) geri almaz — son hali `kontrol_sema.sql`'dedir.

- **Arşiv ekibi** (`kullanicilar.ekip = 'arsiv'`, Kullanıcılar sayfasından): "Ekibim" arşiv ekranıdır ve rolü ne olursa olsun varsayılan açılır. Satır = patoloji no + blok; kapsam = kesit gerektiren gruplar + kesit grubu, tamamlanmamış tüm kalemler. Sütunlar: İHK için (ekibi `immun` olan gruplar) · YK/HK için (geri kalanı: YK, HK, MOL, FISH) · Acil · İstem tarihi. Boya adı gösterilmez.
- Sekmeler Hepsi (varsayılan) / Çıkarılacak / Çıkarıldı; çıkarılmışlar altta ve soluk. **Çıkarıldı** (`blok_cikarildi`: yönetici, teknisyen ya da arşiv ekibi) satırda görünen damgasız kalemlere `blok_cikarildi_at/blok_cikaran_id` yazar; ↺ son çıkarmayı geri alır. Kesit ve diğer ekranlarda aşama: Kesit bekleniyor → **Blok çıkarıldı** → Kesit hazır.
- **Yazdırma kaydı** (`yazdirma_kayitlari`): her baskıda basılan kalemler bağlamıyla kaydedilir — `calisma` (İş Kuyruğu ve Kesit ekranı), `arsiv`, `hizmetler`. Yazdır menüsü: **Yazdırılmamışları yazdır** (o bağlamda hiç kaydı olmayanlar), Seçilileri, Görünenleri. Bir satırın tüm kalemleri yazdırılmışsa yazıcı ikonu çıkar (üzerinde / dokununca kim, ne zaman). Tarayıcı yazdırma penceresinde "İptal"i bildirmediği için kayıt baskı başlarken düşer; 15 sn "Yazdırılmadı — geri al" bandı çıkar (kişi yalnız kendi, 15 dakikadan yeni kayıtlarını silebilir). İlişkili satırlar basılır ama kaydedilmez.
- Arşiv çıktısı: Patoloji No | Blok | İHK | YK/HK | Acil, patoloji no ve bloğa göre sıralı.
- **Hizmetler — yazdırma akışı:** üç sekme, sayfa her açılışta ilkinde: **Yazdırılmamış** (faturası girilmemiş ve `hizmetler` bağlamında en az bir kalemi hiç yazdırılmamış ya da son baskıdan SONRA düzeltilmiş — "düzeltildi" rozetiyle, hangi alanın kim/ne zaman düzeltildiği rozetin üzerinde), **Yazdırılmış** (tüm kalemleri basılmış, baskıdan sonra düzeltme yok, henüz "Gir" yok), **Girilmiş** (`fatura_girildi`). Sayaçlar sekmenin tamamını sayar (tekrar seçimine göre; arama/sütun filtresine bakmaz). Tekrar istemleri ayrı sekme değil: "Tekrar" rozeti + sekmelerin yanında Tümü / Sadece tekrarlar / Tekrarlar hariç. **"Yeni"** (yalnız Yazdırılmamış): istemin oluşturulma zamanı, giriş yapan kullanıcının son Hizmetler yazdırmasından (yazdırma kaydının sunucu saati) sonraysa; hiç yazdırması yoksa son 24 saat. Sayaçta "Yazdırılmamış 14 · 5 yeni". **Yazdır** düğmesi sekmeye göre: Yazdırılmamış'ta "Yazdır (N)" sekmedeki tümünü (seçim varsa seçilenleri) basar, basılanlar hemen Yazdırılmış'a geçer; Yazdırılmış'ta "Tekrar yazdır" (sekmede kalır). ▾ menüde Sıralama. Basılan istemlerin tüm kalemleri `yazdirma_kayitlari`'na `hizmetler` bağlamıyla yazılır; 15 sn "Yazdırılmadı — geri al" bandı kalır. Çıktı: uzmana göre gruplu Patoloji No | Uzman | Özet ("3 İHK, 1 HK") | Tarih. **Seçim:** satır kutuları, başlıktaki kutu (görünenlerin tümü), uzman grubunun başlığında "bu hocanın tümünü seç"; "Uzmana göre grupla" (varsayılan açık, tarayıcıda hatırlanır; başlığa tıklayınca kapanır). **Toplu Gir** (Yazdırılmış): "Seçilenleri Girildi işaretle" → onay penceresinde "N istem Girildi olarak işaretlenecek" + patoloji no listesi → tek güncellemeyle `fatura_girildi` / `fatura_giren_id` / `fatura_zamani`, "N istem girildi" özeti. **Toplu geri alma** (Girilmiş): tekli ↺ ile aynı yetki — yalnız işaretleyen kişi ya da yönetici (veritabanında trigger ile zorunlu); yetkisizler baştan ayıklanır. Tekli "Gir" ve ↺ aynen; her giriş ve geri alma `fatura_gecmisi`'ne kim/ne zaman olarak yazılır. Excel'de "Yazdırma" sütunu.

## 1j) Antikor kontrol listesi (`kontrol_sema.sql`)
`arsiv_yazdirma_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (idempotent; teslimde 2 parça). Yeniden çalıştırılırsa kuyruk görünümünü geri almaz — son hali `duzeltme_sema.sql`'dedir.

- `test_katalog.kontrol` (opsiyonel, ≤ 200 karakter): Test Kataloğu formunda tek tek düzenlenir; kuyruğa katalogdan **canlı** gelir (değişince eski istemlerde de güncel).
- Görünüm: ayrı sütun yok — test adının altında, klonla aynı satırda "L26 · *K: Tonsil*" (küçük + italik, renge dayanmaz). İş Kuyruğu ve detay panelinde böyle. **Çıktıda** (Çalışma Listesi ve Kesit Listesi) aynı satırda: "CD20 (L26) [K: Tonsil]" — klon test adının yanında parantez içinde, kontrol test adıyla aynı boyda, kalın, ince çerçeveli etiket; satır sığmazsa yalnız etiket alt satıra kayar, test adı bölünmez; kontrolü olmayan testte etiket yok (bkz. 1v).
- **Çıktıda notlar** (yalnız Çalışma Listesi ve Kesit Listesi; Arşiv ve Hizmetler değişmez): istem notları istemin ilk satırının altında bir kez, kalite notu ilgili satırın altında — tam genişlikte, küçük italik: "Not: HD: Derin kesit istenir · ÖEP: Dekal blok" (yazar kısaltması + metin, tarih yok; eskiden yeniye). Notlar yazdırma anında tek istekte çekilir (çok uzun listelerde 150 kalemlik paralel parçalar); alınamazsa çıktı notsuz basılır ve kısa uyarı çıkar. Yazdır menüsünde **"Notları yazdır"** kutusu (varsayılan açık, tercih bu tarayıcıda). Excel'e Aktar'da ayrı "Kontrol" sütunu. Boşsa hiç görünmez.
- *(1t ile değişti: "Kontrol listesi yükle" artık Test Kataloğu > **Liste içe aktar** içindedir.)* **Kontrol listesi yükle** (Test Kataloğu, yönetici): Excel'den yapıştırılan "Antikor ⇥ Kontrol" satırları. İlk satırda "antikor"/"kontrol" geçiyorsa başlık sayılır; kontrol "X" ise boş; TAB'sız satır okunamayan sayılıp atlanır.
- Eşleştirme anahtarı: Türkçe harfler sadeleşir (İ/I/ı→i, ş→s …), aksanlar atılır, küçük harf; boşluk, tire, nokta, parantez yok sayılır ("Bcl-2" = "BCL2", "/" korunur). İmmün ekibinin gruplarındaki testlerle eşleşir; aynı ada birden çok test düşerse aktif olan, yine birden çoksa "birden çok aday". Tam eşleşme yoksa parantez içi atılarak tekrar denenir ("Ki-67 (MIB-1)" → "Ki-67", işaretli).
- Önizleme: eşleşen / değişecek / aynı kalacak / eşleşmeyen sayıları; eşleşmeyen, belirsiz ve parantez dışı eşleşenler açılır menüden elle bağlanır ya da atlanır (kataloğa otomatik eklenmez — "Katalogda olmayanları kopyala" ile Toplu Ekle'ye yapıştırılabilir). Aynı teste iki satır düşerse **çakışma**: hangisinin kullanılacağı seçilmeden ("Bunu kullan" diğerlerini atlar) ya da biri atlanmadan kaydedilmez. Sayaç satırı ve "N kontrolü kaydet" / İptal kaydırırken üstte yapışık kalır (telefonda düğmeler ekranın altında). Onaylanan değişiklikler `katalog_kontrol_yukle` ile tek işlemde yazılır.

## 1k) "Yazıyor…" göstergesi, ilişkililer işleme dahil, çıktı sıralaması (`yaziyor_sema.sql`)
`kontrol_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (idempotent, tek parça). Tablo oluşturmaz.

- **Yazıyor… (Realtime Presence):** private kanal `istem-yaziyor` — yalnız oturum açmış kullanıcılar (`realtime.messages` üzerinde 2 politika; herkese açık kanalda sitenin açık anahtarını bilen herkes patoloji numaralarını görebilirdi). Anahtar: sekme kimliği; yük: `{ kullanici_id, kisaltma, ad_soyad, patoloji_no, gruplar, zaman }`. İstek Ver formunda patoloji no doluyken yayınlanır (değişiklikler 400 ms sonra) ve formdaki her etkileşimde (tuş, tıklama, seçim, odak — yakalama aşamasında, alt düğmeler dahil) en fazla 15 sn'de bir tazelenir; kanal yeniden bağlanınca ve sekme tekrar görünür olunca yeniden yayınlanır. YALNIZ istem gönderilince, form kapanınca, SON etkileşimden 2 dk sonra ve çıkışta kalkar; sekme kapanınca sunucu düşürür. Realtime canlı tutma sinyali Web Worker'da (`realtime.worker`) — arka plan sekmesinde bağlantı kopmasın. Geçici debug: konsolda `[yazıyor]` önekli kanal / track / untrack / sync / bağlantı sinyali olayları (`YAZIYOR_DEBUG`). İş Kuyruğu'nun üstünde şerit ("FD · 17730/26 için istem yazıyor… (İHK)"), aynı vakanın satırlarında "✎ yazılıyor"; kişinin kendisi listelenmez. Yazdırılacak listede yazılan bir vaka varsa önce sorulur. Kanal açılamazsa (SQL çalışmamışsa) gösterge sessizce kapalı kalır.
- **İlişkili eşleştirme:** anahtar = patoloji no (boşluksuz) + blok (boşluklar — tire çevresindekiler dahil — ve büyük/küçük harf yok sayılır: "1 - 2" = "1-2", "a1" = "A1"). İstem kaydından bağımsız (farklı zamanda girilmiş istemler de); blok boşsa aynı vakanın bloksuz kalemleri birbirine ilişkili. Aynı anahtar çapraz uyarı rozetlerinde, Kesit/Arşiv blok satırlarında ve blok detayında da kullanılır (ekranda ilk görülen yazılış).
- **İlişkilileri dahil et** (kapsam satırı, varsayılan açık, `istem_iliskili_dahil`): ilişkili satırlar seçilebilir ve kendi İşleme Al / Tamamla / ↺ düğmeleri vardır; başlıktaki tümünü seç, vaka kısayolu, Shift aralığı ve toplu işlemler onları da kapsar; seçim çubuğunda "N seçili (K ilişkili)". Kapalıyken eski davranış (yalnız bilgi). Sayaçlar her zaman yalnız ana grubu sayar.
- **Çıktı sıralaması** (Yazdır menüsü → Sıralama, tek tercih, `istem_yazdir_sira`; Çalışma, Kesit, Arşiv, Hizmetler): **Giriş sırası** (varsayılan — istemin zamanı, aynı istemin kalemleri giriliş sırasıyla; blok çıktılarında bloğun en eski kalemi) ya da **Patoloji no / blok**. İlişkili satırlar ana kalemin hemen altında, kendi içinde de aynı sırayla. Seçilerek basılan ilişkililer işaretli kalır ve kayda girer. Giriş sırası için kalem `created_at` artık `clock_timestamp()` (satır satır); eski kayıtlarda aynı istemin içi blok, sonra test adına göre (doğal sıra: CD3, CD20).

## 1l) İstem düzeltme (`duzeltme_sema.sql`, `daily-backup` yeniden deploy)
`yaziyor_sema.sql`'den sonra, **kod deploy edilmeden önce** çalıştırın (idempotent; teslimde 3 parça). `istem_kuyruk_v`'nin son hali artık `teslim_sema.sql`'dedir (bu dosya yeniden çalıştırılırsa onu geri almaz).

- **Düzeltilebilir:** patoloji no (istem → tüm kalemleri), blok (kalem; "aynı bloktaki diğer kalemlere de uygula" varsayılan işaretli), uzman adına, öncelik ve **test** (`test_duzeltme_sema.sql`, 3 parça).
- **Test düzeltmesi:** katalogdaki aktif testlerden seçilir (başka gruptan seçilirse grup da değişir, kalem o ekibin listesine geçer; onayda belirtilir); klon ve kontrol katalogdan gelir, serbest metin temizlenir. YALNIZ Bekleyen kalemde — formda kilit "Önce Bekleyen'e geri alın"; veritabanında da `istem_kalemleri_test_kontrol` tetikleyicisi (test_id / ozel_test / grup değişirken kalem Bekleyen değilse hata; yönetici dahil, SQL Editor bakımı muaf). Faturası girilmiş istemde uyarı ("Bu istemin faturası girildi, düzeltme fatura özetini değiştirir"); kaydedilirse fatura işareti kaldırılır (istem Hizmetler'de yeniden Bekleyen; `fatura_gecmisi`'ne düzelten adına "geri alındı" + not). Bu kaldırma yalnız `istem_duzelt` içinde, o işleme özel `istem.test_duzeltme` bayrağıyla fatura tetikleyicisinden geçer. Kayıt ve not: "Test ER → PR düzeltildi".
- **Yetki:** istemi giren kişi (`istem_yapan_id`) ve yönetici; kalemin durumu fark etmez. Kullanıcıların bu kolonları doğrudan güncelleme yetkisi yoktur (yalnız fatura/durum kolonları) — tek yol `istem_duzelt(p_istem_id, p_degisiklik)` (security definer, tek transaction; yetkisizse 42501).
- **Kayıt:** `istem_duzeltmeleri(id, istem_id, kalem_id, alan, eski_deger, yeni_deger, duzelten_id, created_at)` — oturum açmış herkes okur; ekleme yalnız `istem_duzelt` üzerinden; UPDATE/DELETE/TRUNCATE tetikleyiciyle engelli (yönetici, servis anahtarı, SQL Editor dahil). Yabancı anahtar yok: istem/kalem silinse de kayıt kalır. Her düzeltmede istemin notlarına otomatik not ("Patoloji no 17730/26 → 17703/26 olarak düzeltildi", yazan = düzelten).
- **Görünüm:** düzeltilmiş hücrede "düzeltildi" rozeti (üzerinde kim/ne zaman), altında İLK girilen değer üstü çizili. Detay panelinde ✎ (yalnız yetkiliye) → alanlar düzenlenir, Kaydet'te değişiklik listesiyle onay; "Düzeltme geçmişi" bölümü. Arama, Patoloji No filtresi, Kesit/Arşiv araması ve Hizmetler filtresi eski numaraları da tarar.
- **Yazdırılmış kalemler:** bağlamdaki (çalışma / arşiv / hizmetler) son çıktıdan SONRA düzeltildiyse satırda "⚠ Çıktı eski numarayla basıldı" (patoloji no / blok) ya da "…eski bilgiyle…" (uzman / öncelik), yazıcı ikonu gizlenir, "Yazdırılmamışları yazdır"a yeniden girer; yeniden yazdırılınca kalkar. Çıktıda yeni değer + "(düzeltildi: eski 17730/26)".
- **Excel'e Aktar ve günlük yedek:** "Düzeltildi" sütunu ("Patoloji no: 17730/26 → 17703/26; Blok: A1 → A2"); yedekte ayrıca "Düzeltmeler" ve `ham_istem_duzeltmeleri` sayfaları (tablo okunamazsa yedek yine alınır). `daily-backup` panelden yeniden deploy edilir (tek dosyalık sürüm).

## 1m) Teslim alındı — lam hekime ulaştı (`teslim_sema.sql`, `daily-backup` yeniden deploy)
`test_duzeltme_sema.sql`'den sonra çalıştırın (idempotent; tek seferde ya da 3 parça). Kod SQL'den önce yayınlansa da bozulmaz: görünümde teslim kolonları yoksa uygulama eski sorguya düşer, teslim arayüzü gizli kalır. `istem_kuyruk_v`, `istatistik()` ve `blok_kesildi_geri_al()`'ın son hali bu dosyadadır (`duzeltme_sema.sql`, `ozet_yedek_sema.sql`, `ekip_sema.sql` yeniden çalıştırılırsa onları geri almaz).

- **Yeni durum değil:** `istem_kalemleri.teslim_alan_id` + `teslim_at` ayrı işarettir; durum `tamamlandi` kalır. Sayaçlar, sekmeler ve diğer durum kuralları aynı.
- **Kim:** yalnız Tamamlandı kalem; istemi giren (`istem_yapan_id`), adına istenen uzman (`uzman_id`) ya da yönetici — teknisyen (yönetici değilse) hiçbir zaman (Tekrar İste ile açtığı istemde de). Kim / ne zaman **sunucuda** yazılır: hangisi önce basarsa kayıt onun adına düşer; aynı anda basan ikinci kişi "zaten teslim alındı" görür. Tekrar teslim alınamaz.
- **Geri alma:** işaretleyen kişi ya da yönetici, onaylı (satırdaki ↺ ya da detaydaki "Teslimi geri al"). Teslim alınmış kalemin durumu (Tamamlandı → İşlemde) değiştirilemez — önce teslim geri alınır; toplu Geri Al ve Kesit ekranındaki ↺ teslimli kalemleri atlar.
- **Veritabanında:** kolon bazlı izin (`teslim_alan_id`, `teslim_at` mevcut izinlere ek) + `istem_kalemleri_teslim_kontrol` tetikleyicisi (kim / geçiş kuralları — RLS politikası eski ve yeni satırı birlikte göremediği için) + CHECK kısıtı (`teslim_at` doluysa durum Tamamlandı; her yoldan). Her teslim ve geri alma `istem_log`'a yazılır: `tamamlandi → teslim_alindi`, `teslim_alindi → teslim_geri_alindi` (`tamamlandi` değil — tamamlanma süresi kaymasın).
- **Takip başlangıcı:** `sistem_ayarlari.teslim_takip_baslangic` = SQL'in çalıştırıldığı an. Öncesinde tamamlananlar takip dışıdır (Teslim al çıkmaz, sayılmaz). Yönetici ayarlardan geriye çekebilir.
- **Uzman / asistan:** Tamamlandı ve teslim alınmamış kalemde birincil aksiyon **Teslim al**; alınmışsa "✓ Teslim · FD · 22.10 10:30". Benim İsteklerim'de **Teslim bekleyen** sekmesi ("Teslim bekleyen 7 · 2 gecikmiş"). Toplu seçim çubuğunda **Teslim al** (yalnız uygun kalemlere; sonunda "5 kalem teslim alındı · atlanan: 2 tamamlanmamış, 1 zaten teslim alınmış" özeti).
- **Teknisyen:** Tamamlandı rozetinin yanında küçük "✓ teslim" işareti (üzerinde / dokununca kim, ne zaman). **Yönetici:** teknisyen düzeni + Teslim al / teslim bilgisi.
- **Gecikme:** teslim bekleyen ve Tamamlandı olalı eşikten (varsayılan 24, takvim saati) uzun süre geçen kalemlerde turuncu "24+ sa" rozeti — her rolde (satırın sol kenar şeridi önceliğe ayrıldı, bkz. 1p). Diğer kapsamlarda Tamamlandı sekmesinde "· N gecikmiş". Eşik: sol alttaki ayarlar → **Sistem ayarları (yönetici)** (1–720 saat). Teslim bekleyenler 30 günden eski olsa da İş Kuyruğu'nda gizlenmez.
- **Detay paneli:** durum geçmişinde 4. adım "Teslim alındı — kim · ne zaman" (alınmamışsa "Teslim bekleniyor").
- **Excel'e Aktar ve günlük yedek:** "Teslim Alan", "Teslim Zamanı" sütunları; yedekte Durum Geçmişi'nde "Teslim alındı / Teslim geri alındı", e-postada teslim bekleyen sayısı. `daily-backup` panelden yeniden deploy edilir (index.ts + yedek.ts birleşik tek dosya).
- **İstatistikler:** "Tamamlanma → teslim" kartı (ortalama, medyan, adet, şu an bekleyen) ve dönem dökümünde Teslim / Teslime ort. / Teslime medyan. Süre: teslimden önceki son "Tamamlandı" → "Teslim alındı"; teslim tarihi aralıktaki kalemler teslim dönemine sayılır.

## 1n) Toplu istem — sepet (`toplu_sema.sql`, `push-gonder` yeniden deploy)
`teslim_sema.sql`'den sonra çalıştırın (idempotent; tek seferde ya da 3 parça). Kod SQL'den önce yayınlansa da bozulmaz: görünümde toplu kolonları yoksa uygulama eski sıralamaya düşer ve "Sepete ekle" düğmesi çıkmaz. `push_tetikle()`'nin son hali bu dosyadadır (`push_sema.sql` yeniden çalıştırılırsa onu geri almaz); `istem_kuyruk_v`'nin son hali artık `duyuru_sema.sql`'dedir.

- **Sepete ekle:** İstek Ver formunda "İstek Ver"in yanında. Vaka (patoloji no, bloklar, testler, uzman, öncelik, not) gönderilmeden sepete girer; patoloji no, blok, testler ve not temizlenir, uzman ve öncelik kalır, odak patoloji no'ya döner (barkodla art arda okutma). "İstek Ver" eskisi gibi tek vakayı hemen gönderir.
- **↻ Önceki vakanın testleri:** test seçiminin üstünde; bir önceki vakada (sepete eklenen ya da gönderilen) seçilen testleri tekrar seçer (seçime ekler). Altında küçük yazıyla test adları. Katalogdan kalkmış test atlanır.
- **Sepet:** bu tarayıcıda, kullanıcı başına (`localStorage` → `istem_sepet:<kullanıcı id>`); sayfa yenilense, çıkış yapılsa da kalır, aynı tarayıcının diğer sekmeleriyle eşlenir. Formun üstünde "🧺 Sepet: 4 vaka · 12 test" (test = oluşacak kalem, blok × test); "Yeni İstek" düğmesinde vaka sayısı rozeti. Listede patoloji no, bloklar, testler; **Düzenle** (forma yükler, düğme "Sepette güncelle" olur), **Sil**, **Sepeti boşalt** (onaylı).
- **Mükerrer uyarısı:** aynı patoloji no + blok + test sepette ya da kuyrukta tamamlanmamış olarak varsa "Bu test bu blok için zaten istenmiş" (liste ile); "Yine de ekle" ile eklenebilir.
- **Uyarılar:** sepette vaka varken çıkışta "Sepette gönderilmemiş 4 vaka var" onayı; sekme kapatılır / yenilenirse tarayıcının standart "ayrılmak istiyor musunuz" uyarısı (metni tarayıcı belirler).
- **"Yazıyor…":** sepet doluyken yayın sürer — diğerlerinde "FD · 4 vaka hazırlıyor… (IHK · şu an 17730/26)"; sepetteki vakaların satırlarında da "✎ yazılıyor" ve yazdırırken uyarı. Sepet boşalınca (toplu gönderim / boşaltma) ya da çıkışta kalkar.
- **Toplu gönder:** onay penceresinde vaka/test sayısı ve patoloji listesi → TEK RPC `toplu_istem_olustur(p_vakalar jsonb)`, tek veritabanı işlemi: ya hepsi ya hiçbiri. Başarıda sepet boşalır; hata olursa sepet aynen kalır, hata mesajı gösterilir. Fonksiyon **security invoker**: istemler / kalemler / notlar / log mevcut RLS ekleme kurallarıyla yazılır (teknisyen yasakları dahil; tek vaka bile reddedilirse hiçbiri kaydedilmez). En fazla 300 vaka.
- **Sıra:** `istemler.toplu_id` (uuid) + `toplu_sira` (1, 2, 3…). Aynı gönderimin istemleri aynı `toplu_id` ve aynı `created_at`'i taşır. İş Kuyruğu, "Giriş sırası" çıktıları ve Hizmetler önce `created_at`, sonra `toplu_sira` ile sıralar — toplu gönderim bölünmez, sepetteki sırayla kalır. Kuyrukta gönderimin başında ayraç: "FD · toplu · 4 vaka · 13:22".
- **Bildirim:** Web Push ve ekrandaki "yeni istek" bildirimi gönderim başına BİR tane: "FD · 4 vaka, 12 test (toplu)" (+ "· 1 çok acil"); her alıcıya yalnız kendi ekiplerindeki test sayısı. `push_gonderimleri.toplu_id` tekil indeksiyle gönderim başına tek çağrı. `push-gonder` panelden yeniden deploy edilir (tek dosya); deploy edilmeden önce toplu gönderimde yalnız ilk vakanın bildirimi gider.

## 1o) Duyurular / uyarılar (`duyuru_sema.sql`, `push-gonder` yeniden deploy)
`toplu_sema.sql`'den sonra çalıştırın (idempotent; tek seferde ya da 3 parça). Kod SQL'den önce yayınlansa da bozulmaz: tablolar yoksa şerit, "Duyurular" menüsü ve işaretler hiç görünmez. `istem_kuyruk_v`'nin son hali bu dosyadadır (sona `test_id` eklendi; `toplu_sema.sql` / `teslim_sema.sql` yeniden çalıştırılırsa geri almaz).

- **Veri:** `duyurular` (başlık, metin, önem `bilgi` / `uyari` / `kritik`, isteğe bağlı test ve cihaz, yazan, açılış, bitiş, çözülme, çözen), `duyuru_guncellemeleri` (ek bilgi: "Yeni lot geldi, deneniyor"), `duyuru_gizleme` (kişinin gizlediği bilgi duyuruları). Uygulama `duyuru_v` görünümünü okur.
- **Aktif duyuru:** `cozuldu_at` boş VE (`bitis_at` boş YA DA gelecekte) — `duyuru_v.aktif`, veritabanı saatiyle; liste `where aktif order by onem_sira, created_at desc` (kritik → uyarı → bilgi, sonra en yeni). Bitiş saati dolan duyuru ekran açıkken de dakikada bir kendiliğinden kalkar. Arşiv = çözülmüş + süresi dolmuş.
- **Yetki (RLS):** okuma giriş yapan herkes; duyuru açma herkes (teknisyen, uzman, asistan, yönetici); düzenleme / Çözüldü / Yeniden aç yazan kişi, teknisyen ya da yönetici; silme yalnız yönetici. Güncelleme herkes ekler, değiştirilemez, yalnız yönetici siler. Gizleme kişinin kendi satırı ve yalnız bilgi duyurusu (sonradan önemi yükseltilirse gizleme geçersiz). Yazan, açılış zamanı, çözen ve çözülme zamanı sunucuda (tetikleyici) yazılır; istemciden gelen değer yok sayılır. Pasif kullanıcı yazamaz.
- **Üst şerit:** en üstte ince şerit; birden fazla aktif duyuru varsa otomatik döner — önem sırasıyla (kritik → uyarı → bilgi; eşitse en yeni), kritik 8, uyarı 6, bilgi 5 sn kalır, ~300 ms yumuşak geçişle (yukarı kayıp solarak) sıradakine geçer, sondan başa döner. Renk gösterilen duyurunun önemi (kritik kırmızı, uyarı turuncu, bilgi nötr). Sağda "2 / 4" ve ‹ › (elle geçiş; süre o andan baştan sayılır). Fare üzerindeyken, telefonda basılı tutulurken, klavye odağı içindeyken ve sekme arka plandayken durur; dönünce kalan süreden devam eder. Yeni kritik gelince hemen ona atlar. Tek duyuruda geçiş, ok ve sayaç yok. Sığmayan metin "…" ile kesilir (kayan yazı yok); "hareketi azalt" açıksa geçişler animasyonsuz. Şeride tıklamak gösterilen duyuruyu panelde açar (listede ona kayar, kısa süre vurgulanır). Panel: aktif duyurular (yazan, zaman, test / cihaz, bitiş, güncellemeler), Güncelleme ekle, Çözüldü, Düzenle, Gizle (yalnız bilgi), Sil (yönetici), "Gizlediklerin" bölümü ve "+ Yeni duyuru" formu (başlık, metin, önem, katalogdan aramalı test, cihaz, bitiş tarihi — o günün sonuna kadar).
- **Duyurular sayfası** (sol menü, aktif sayı rozeti): Aktif / Arşiv sekmeleri, teste ve cihaza göre filtre; arşivde "Çözüldü — MU · 04.11 09:12" / "Süresi doldu", yetkiliye "Yeniden aç".
- **Bağlamsal gösterim** (gizlenen bilgi duyurusu bu yerlerde görünmez):
  - İstek Ver test seçicisi: kritikte testin yanında kırmızı, uyarıda turuncu "!". Seçilen testin duyurusu formun içinde (seçilenlerin altında) kutu olarak.
  - Kritik onayı: "CD3 için kritik duyuru var: çalışmıyor. Yine de istensin mi?" — **İstek Ver** ve **Sepete ekle** anında (vaka bazında). Sepette her vakaya onaylanan duyuru id'leri kaydedilir; **Toplu gönder**'de yalnız sepete eklendikten SONRA açılan ya da kritiğe yükseltilen duyurular sorulur (onaylananlar tekrar sorulmaz, gönderim başarısız olsa da).
  - **Tekrar İste:** onay istenmez; testte uyarı / kritik varsa engellemeyen uyarı ("CD3 için kritik duyuru var: çalışmıyor") — detaydaki düğmenin altında ve tekrar nedeni penceresinde.
  - İş Kuyruğu: testi (ya da atanmış cihazı) eşleşen tamamlanmamış satırda test adının yanında küçük ⚠ (önem renginde), üzerine gelince başlık.
  - Detay paneli: kalemin testine ya da cihazına bağlı aktif duyurular en üstte (son güncelleme, "Duyuruyu aç").
  - Çalışma Listesi çıktısı: teste bağlı aktif uyarı / kritik, test adının altında "! Kontrol kötü — 03.11".
- **Bildirim:** yeni kritik (ya da kritiğe yükseltilen / yeniden açılan) duyuru → açık ekranlarda kırmızı bildirim kutusu, şerit yanıp söner, ses açıksa zil (yazan kişide çıkmaz); Web Push aboneliği olan herkese (yazan hariç, grup tercihinden bağımsız) "Kritik duyuru · CD3 · çalışmıyor". Teste bağlı duyuru çözülünce o testi son 7 günde istemiş kişilere "CD3 duyurusu çözüldü" (açık ekranda kısa bildirim, değilse push; çözen hariç). `push-gonder` panelden yeniden deploy edilir (tek dosya).

## 1p) Öncelik "Çok Acil" ve dar ekranda görünürlük (SQL yok)
- **Ad:** veritabanındaki değer `stat` kalır; görünen ad her yerde **Çok Acil** (arayüz, çıktılar, Excel'e Aktar, Web Push, günlük yedek). Satır içi rozette kısa hali **Ç.ACİL**; tam adı üzerine gelince ya da dokununca. Sunucunun daha önce yazdığı düzeltme notları ("Öncelik Acil → STAT olarak düzeltildi") ekranda ve yedeğin okunur sayfalarında "Çok Acil" diye görünür (kayıtlı metin değişmez; ham sayfalar olduğu gibi). `push-gonder` ve `daily-backup` panelden yeniden deploy edilir.
- **Sol kenar şeridi:** Çok Acil 4 px kırmızı, Acil 4 px turuncu, Rutin yok. Teslim gecikmesi yalnız "24+ sa" rozetiyle.
- **Patoloji no yanında rozet:** "Ç.ACİL" / "ACİL" (yazı olarak). Vakanın görünen kalemlerinin hepsi aynı öncelikteyse yalnız vaka grubunun ilk satırında, farklıysa her satırda kendi önceliği.
- **Not ikonu:** notu olan kalemde patoloji no yanında 💬 + sayı. Üzerine gelince ya da dokununca balon: son not, yazan, zaman, "+N not daha", "Detay panelinde aç".
- **Acilleri üstte tut** (kapsam satırındaki anahtar): Çok Acil, sonra Acil kalemler seçili sıralamadan bağımsız olarak başta (kendi içlerinde mevcut sırayla; vaka görünümünde uygulanmaz). Varsayılan teknisyende açık, diğerlerinde kapalı; tercih kullanıcı başına bu tarayıcıda. Durum sekmelerinin yanında hızlı filtre çipi "3 acil · 1 çok acil" (o anki sekme / kapsam / aramaya göre); tıklayınca yalnız acil ve çok acil kalemler, tekrar tıklayınca hepsi.
- **Dar ekran (≤ 900 px):** Öncelik ve Not sütunları gizlenir (bilgi soldaki şerit, rozet ve 💬'da); geniş ekranda yerinde.
- **Sütun genişlikleri:** Patoloji No, Blok, Durum, Tip, İsteyen / Uzman, Tarih, Öncelik ve Not içeriğe göre dar (width: 1% + nowrap); kalan alanı İstek (test) sütunu alır — uzun test adı ve klon / kontrol satırı sarar, kesilmez (en az 110 px). Patoloji no yanındaki rozet, 💬 ve yazıcı ikonu tek grupta, aralarında 4 px; dar ekranda grup patoloji no'nun altına iner. Tarih dar ekranda "06.11 13:22" (yıl yok). Hücre yatay dolgusu 6 px (Geniş yoğunlukta 8 px); yazı boyutu ve vaka çizgileri aynı.

## 1q) Uzun blok değerleri (SQL yok)
- **Girişte ayırma:** İstek Ver formunda (ve Sepete ekle'de) blok alanına boşluk, virgül, noktalı virgül ya da satır sonuyla ayrılmış birden fazla değer yazılırsa ayrı blok çiplerine bölünür ("Yp1 yp12 yp14" → 3 blok). Tire içerenler bölünmez ("1-10", "1-em1"; "1 - 10" = "1-10"). Enter'da hemen; Enter'a basmadan İstek Ver / Sepete ekle'ye basılırsa çiplere bölünür ve gönderim durur — bakıp tekrar basılır. Bant: "9 blok olarak ayrıldı" + "Geri al (tek blok bırak)" (15 sn). Satır sonlu yapıştırma da bölünür.
- **Tekrar:** aynı blok (büyük/küçük harf ve boşluk farkı yok sayılarak — "Yp1" = "yp1") bir kez eklenir, uyarı verilir.
- **Görüntü:** İş Kuyruğu ve Kesit / Arşiv ekranlarında blok hücresi en fazla ~10 karakter: "Yp1 yp12 +7" (tek uzun değer "1-em1-ek2…"). Rozete dokununca / üzerine gelince tüm bloklar balonda. Detay panelinde ve çıktılarda tam değer; arama ve filtre tam değerde çalışır.
- Daha önce tek blok olarak kaydedilmiş uzun değerler veritabanında aynen kalır (tek kalem); yalnız gösterimleri kısalır.

## 1r) Konsültasyon no, iki satırlı patoloji no, eski kayıtlar (`kons_eski_sema.sql`, `daily-backup` yeniden deploy)
`duyuru_sema.sql`'den sonra çalıştırın (idempotent; tek seferde ya da 3 parça). Kod SQL'den önce yayınlansa da bozulmaz: `kons_no` kolonu yoksa Konsültasyon alanı çıkmaz; `tamamlandi_at` yoksa tamamlanan penceresi eskisi gibi istem tarihine göre uygulanır. `istem_kuyruk_v`, `toplu_istem_olustur` ve `istem_duzelt`'in son halleri bu dosyadadır (eski dosyalar yeniden çalıştırılırsa geri almaz).

- **Patoloji no iki satır:** İş Kuyruğu (ilişkili satırlar dahil), Kesit / Arşiv, Hizmetler, sepet listesi ve detay panelinde değer ilk boşluktan bölünür: ilk kısım üstte normal, kalanı altında küçük gri ("20423/26" / "(dm no 17281/26)"). Sütun genişliğini yalnız ilk kısım belirler. Arama, filtre, kopyalama, Excel ve çıktılar tam değeri kullanır; kayıtlara dokunulmaz.
- **Konsültasyon no:** `istemler.kons_no` (boş olabilir, en fazla 60 karakter). İstek Ver formunda patoloji no'nun altında "Konsültasyon" kutusu → "Dış merkez no" alanı (işaretli ama boşsa gönderilmez). Patoloji no'da boşluk, parantez, "dm" ya da "kons" varsa öneri: "Ek bilgiyi Konsültasyon alanına taşı?" — **Taşı** patoloji no'yu ilk kısma indirir, parantezi ve "dm no" / "kons" / "dış merkez no" gibi önekleri atıp yalnız numarayı Dış merkez no'ya yazar; **Olduğu gibi bırak** o değer için bir daha sormaz. Sepet de taşır (Düzenle geri yükler, Toplu gönder iletir).
- **Görünüm:** patoloji no altında "Kons: 17281/26" (ikinci satırla aynı biçim) — kuyruk, Kesit / Arşiv, Hizmetler, sepet, detay paneli; çalışma listesi, kesim, arşiv ve Hizmetler çıktılarında patoloji no altında. Excel'e Aktar (kuyruk ve Hizmetler) ve günlük yedekte "Kons. No" sütunu. Arama (ve barkodla tam eşleşme) kons no'yu da bulur.
- **Tekrar ve düzeltme:** Tekrar İste'de yeni istem kaynağın kons no'sunu alır (tetikleyici). Detaydaki ✎ düzeltme formunda "Konsültasyon no" (boşaltmak = konsültasyon değil); değişiklik `istem_duzeltmeleri`'ne (alan `kons_no`) yazılır, istemin notlarına "Konsültasyon no X → Y olarak düzeltildi" düşer, satırda "düzeltildi" rozeti.
- **Tamamlanan penceresi:** İş Kuyruğu'nda Bekleyen ve İşlemde tarih sınırı olmadan hepsi; Tamamlandı yalnız seçilen sürede **tamamlanmış** olanlar — "Tamamlanan: 7 gün / 30 gün / 90 gün / Tümü" (varsayılan 7, kullanıcı başına bu tarayıcıda hatırlanır). Yanında "N daha eski". Teslim bekleyenler ve son 7 günde kesilenler süre dışında da gelir. Sorgu sunucuda süzülür (`istem_kalemleri.tamamlandi_at` + kısmi indeksler); tamamlanma zamanı durum Tamamlandı'ya geçince tetikleyiciyle yazılır, mevcutlar durum geçmişindeki son "tamamlandi"dan bir kerelik doldurulur. Seçilen sürede 200'den fazla tamamlanan varsa en yeniler gelir, tablonun sonunda **Daha eskileri yükle** (+200, aynı süre içinde). Arama kutusu tarih filtresinden bağımsız, tüm kayıtlarda arar (bkz. 1s); yalnız sütun filtreleriyle aranırken yüklenmemiş olabilecekse ipucu: "Tümünü göster" / "Hepsini yükle" (sınırsız). Vaka görünümü her zaman tüm geçmiştir. İstatistikler, Excel'e Aktar ve yedekler her zaman tüm kayıtları kapsar.
- **Eski açık işler:** `sistem_ayarlari.eski_acik_gun` (varsayılan 14; yönetici "Tercihler → Sistem ayarları"ndan 1–365 gün) günden önce istenmiş Bekleyen / İşlemde kalemler tablonun başında, varsayılan kapalı şeritte: "Eski açık işler (N) ▸". Açınca aynı tablo düzeninde, en eski önce (sıralama ayarından bağımsız); başlıktaki kutu şeridin hepsini seçer (toplu İşleme al / Tamamla / Teslim al / Sil yetkiye göre). Üst satırları itmez. Vaka görünümü, Kesit / Arşiv ve Tamamlandı / Teslim sekmelerinde yok. Bekleyen / İşlemde sekme sayıları şerit dahil toplamdır.
- **`daily-backup`:** "İstemler" ve "İstem Kalemleri" sayfalarına "Kons. No" sütunu, "Düzeltildi" / "Düzeltmeler"de "Konsültasyon no". Panelden yeniden deploy edilir (tek dosya).

## 1s) Performans: veritabanı yükünü azaltma (`performans_sema.sql`)
`kons_eski_sema.sql`'den sonra çalıştırın (idempotent; tek seferde ya da 3 parça). **Sıra serbest:** uygulama SQL'den önce yayınlanırsa eski sorgulara ve tablo dinlemeye düşer (yine çalışır); SQL önce çalışırsa eski uygulama etkilenmez. SQL'den sonra açık sekmeler bir kez yenilenmeli (özellik bilgisi oturum başında okunur).

- **Liste tek istek:** İş Kuyruğu `kuyruk_getir()` RPC'siyle yüklenir — ince görünüm `istem_liste_v` (yalnız ekranda gereken sütunlar; isim yerine kişi kimliği, tüm notlar yerine not sayısı + son not), sütun adları bir kez. Adlar oturum başında bir kez çekilen kullanıcı listesinden tamamlanır. Detay paneli açılınca o kalemin tüm notları ve kalite notu ayrıca gelir (önbellekli); blok detayının notları da. Excel'e Aktar, günlük yedek ve istatistikler tam görünümü (`istem_kuyruk_v`) kullanmaya devam eder.
- **Canlı güncelleme tek kanal:** veritabanı tetikleyicileri değişikliği özel yayın kanalına (`istem-canli`) gönderir; yükte YALNIZ tablo adı, olay türü ve kimlik(ler) vardır (patoloji no, isim, not metni yok). Dinleme izni `realtime.messages` RLS'iyle: oturum açmış aktif kullanıcı, yalnız bu kanal. Olayda liste baştan çekilmez: 500 ms içinde gelen olaylar birleştirilip yalnız değişen kalemler çekilir; silinen kalem istek atmadan çıkar. Kuyruk, Hizmetler (yalnız açıkken, 500 ms), duyurular, setler, cihazlar, sistem ayarları ve kullanıcılar aynı kanaldan; sayfa başına ayrı abonelik yok. Yayın kanalına abone olunamazsa ya da 10 sn içinde bağlanamazsa tablo dinlemeye (yedek, yine tek kanal) düşülür, konsola tek satır uyarı yazılır.
- **Kendi işlemleriniz:** işlemden sonra yalnız etkilenen kalemler çekilir (kimliği bilinmeyen işlemde tam senkron).
- **Sessiz tam senkron:** açılışta, tarih seçimi değişince, sekme görünür olunca (en sık 30 sn'de bir), bağlantı koptuktan sonra yeniden bağlanınca ve İş Kuyruğu görünürken 5 dakikada bir. Başlıkta **↻ Yenile**. Sekme gizliyken yenileme yapılmaz; yalnız yeni istem bildirimi (zil) için yeni kalemler çekilir. İş Kuyruğu'na başka sayfadan dönünce liste bellekten çizilir (5 dk'dan eskiyse senkron).
- **Arama:** arama kutusuna en az 3 karakter (barkodda her zaman) yazılınca tarih filtresi devre dışı kalır; sunucuda tüm kayıtlarda patoloji no (boşluklar yok sayılır), düzeltme öncesi patoloji no, konsültasyon no ve blokta aranır; yanında "Tüm tarihlerde arandı". Arama silinince yalnız arama için gelen eski kayıtlar listeden çıkar.
- **Eski açık işler:** şerit kapalıyken de sayı turuncu rozette. Teknisyene, eski açık iş varsa günde bir kez (kullanıcı başına, bu tarayıcıda) "N açık iş var — Göster" hatırlatması.
- **Seyreltilen çağrılar:** profil / sistem ayarları sekmeye her dönüşte değil, değişince (canlı kanal; yedek olarak en sık 10 dk'da bir). Kullanıcı listesi, katalog, gruplar, setler, cihazlar oturumda bir kez (değişince kanal üzerinden). "Yazıyor" yeniden yayını 15 → 30 sn; hata ayıklama kayıtları kapalı.
- **İndeksler:** `istemler (created_at)`, `istemler (patoloji_no)`, `istem_kalemleri (istem_id)` ve diğerleri — aynı sütunla başlayan indeks varsa eklenmez.
- **Yönetim > Sistem:** "Canlı güncelleme: Yayın kanalı / Tablo dinleme (yedek) / Bağlantı yok", kanal durumu, son canlı olay, son tam senkron, veritabanında kurulu parçalar, "Şimdi senkronla".
- **Ölçüm** (yerel PostgreSQL, 544 istem / ~2450 kalem, gerçek `api.js`): kuyruk yüklemesi 6 istek · 574 KB → 1 istek · 225 KB; başka ekrandaki bir değişikliğin bir ekrana maliyeti 6 istek · 574 KB → 1 istek · ~1 KB; kendi işleminiz 15 istek · 1148 KB → 5 istek · ~2 KB; İş Kuyruğu'na dönüş 6 istek → 0.
- **Tabloları yayından çıkarma (sonra):** yayın kanalı bir hafta sorunsuz çalıştıktan sonra (Yönetim > Sistem'de hep "Yayın kanalı") `realtime_yayin_kaldir_sema.sql`'i çalıştırın — eskiden dinlenen tablolar `supabase_realtime` yayınından çıkar, veritabanı bu değişiklikleri Realtime için artık çözümlemez. Sonrasında "Tablo dinleme (yedek)" olay almaz; ekranlar 5 dakikalık senkron ve ↻ ile güncellenir. Geri almak için: `realtime_yayin_geri_al_sema.sql`.

## 1t) Yetkiler ve herkese açık Test Kataloğu (`yetki_katalog_sema.sql`, `push-gonder` yeniden deploy)
**Sıra: önce uygulama (Netlify), sonra SQL.** SQL çalışana kadar uygulama bugünkü rol kurallarıyla çalışır (teknisyen durum değiştirir, uzman / asistan istem verir, Test Kataloğu ve yönetim sayfaları yalnız yöneticide). `performans_sema.sql`'den sonra, Supabase SQL Editor'de `yetki_katalog_sema.sql`'i çalıştırın (idempotent; tek seferde ya da 4 parça). Son sonuç tablosu **otomatik kişi istisnalarını** listeler. Ardından `push-gonder` Edge Function'ını yeniden deploy edin (yeni test bildirimi) ve açık sekmeleri bir kez yenileyin.

**Yetkiler (Yönetim > Yetkiler, yalnız yönetici)**
- **Profil** kişinin rolü ve ekibinden kendiliğinden belirlenir: Uzman · Asistan · Teknisyen-İmmün · Teknisyen-Histokimya/Moleküler · Teknisyen-Sitoloji · Teknisyen (ekibi atanmamış) · Kesit · Arşiv · Sekreter (ekibi Kesit / Arşiv / Sekreter olan, rolüne bakılmadan o profildedir).
- **Sayfalar:** İş Kuyruğu, İstek Ver, Hizmetler, Kesit, Arşiv, Test Kataloğu, Duyurular, İstatistik. **Yönetim** (Kullanıcılar, Test Grupları, Yedekler, Sistem, Yetkiler) yalnız yöneticidedir; matriste kilitli görünür.
- **İşlemler:** uzman adına, durum değiştir, teslim al, sil, düzeltme, katalog düzenle, duyuru yayınla, duyuru yönet (başkasının duyurusu), yazdır. "İstek Ver" sayfası ile istem verme tek yetkidir. Blok çıkarma için Arşiv sayfası ya da durum değiştirme yetkisi yeterlidir.
- **Ana sayfa grupları:** her ekibin İş Kuyruğu'ndaki "Ekibim" görünümünde hangi test grupları olacağı (varsayılan: grubun kendi ekibi; İmmün = İHK + Histokimya + Yeni Kesit). Yalnız "Ekibim"i etkiler; grup çipleri ve bildirim tercihleri değişmez.
- **Kişi istisnaları:** Kullanıcılar > kişi formunda her yetki için "Role göre / Ver / Al". İstisnası olanlar Yetkiler sayfasında ayrı bölümde, kaynağıyla (Otomatik: kurulumda eski hakkı korunsun diye eklendi, sebebiyle · Elle: yönetici ekledi). Arşiv ekibinde olmayan birine Arşiv yetkisi verilirse kapsam satırında "Arşiv" çipi çıkar.
- **Yönetici her zaman tam yetkilidir**; matris ve istisnalar onu kısıtlamaz. Son aktif yöneticinin yöneticiliği kaldırılamaz (veritabanı reddeder).
- **Kurulum bugünkü durumu korur:** profil varsayılanları, o profildeki kişilerin bugünkü haklarının çoğunluğundan çıkarılır; çoğunluktan sapan kişilere otomatik istisna yazılır. Kurulum bir kez yapılır — SQL yeniden çalıştırılınca matristeki ayarlarınız ezilmez.
- **Asıl kontrol veritabanındadır** (`yetki_var()` — RLS ilkeleri, tetikleyiciler, RPC'ler): arayüzde gizlenen bir işlem API'den doğrudan çağrılsa da reddedilir (42501). Yetkiler oturumda bir kez okunur (`yetkilerim()`); matris ya da istisna değişince yayın kanalından tazelenir — menü, düğmeler ve kapsam çipleri sayfa yenilenmeden güncellenir.
- **Geri alma:** `yetki_katalog_sema_geri_al.sql` işlem kontrollerini eski rol kurallarına döndürür; tablo / sütun / veri silmez (matris ayarlarınız kalır). Yeniden açmak için `yetki_katalog_sema.sql`'i tekrar çalıştırın.

**Test Kataloğu (herkese açık liste)**
- Liste: test, grup, klon, kontrol, açıklama, aktif/pasif. Grup filtresi; arama ad, **eş ad**, klon, kontrol ve açıklamada (Türkçe harf / tire / boşluk duyarsız). Satıra dokununca sağda test bilgisi ve **geçmiş** (ne, eskisi → yenisi, kim, ne zaman — `test_katalog_log`).
- İstek Ver'de test seçiminde bilgisi olan testlerde **(i)**: açıklama, klon, kontrol, eş adlar. Arama eş adlarda da çalışır ("östrojen" → ER).
- **Düzenleme** ("katalog düzenle" yetkisi; varsayılan: yönetici, immün ekibi, uzmanlar): ekle / düzenle (ad, klon, kontrol, açıklama, eş adlar), **silme yok — pasife al**. Yetkisi olmayan, formda aradığı testi bulamazsa "+ ekle" yerine "Katalogda yok — Diğer grubunda serbest metinle isteyebilirsiniz" notunu görür.
- **Tekrar önleme (veritabanında):** tekrar anahtarı = Türkçe harfler sade, küçük harf; boşluk, tire, nokta, parantez, eğik çizgi atılır. Aynı grupta adı ya da eş adı başka bir testin adı / eş adıyla çakışan kayıt reddedilir: "Bu test zaten var: X". Farklı klon ayrı test ise parantezle yazılır: "Ki-67 (MIB-1)".
- **Yeni test duyurusu:** kataloğa test eklenince kendiliğinden bilgi duyurusu ("Yeni İHK: GATA3 (klon L50-823)", 7 gün) ve aboneliği olan herkese (ekleyen hariç) normal öncelikli bildirim. Toplu eklemede tek özet duyuru + tek bildirim.

**Katalog birleştirme ve liste içe aktarma** ("katalog düzenle" yetkisi)
- **Olası tekrarlar:** aynı gruptaki adı aynı / eş adla aynı / parantez dışında aynı / tek harf farklı testler (rakamı farklı olanlar — CD10 / CD20 — sayılmaz). "Farklı" denirse o çift bu tarayıcıda bir daha sorulmaz.
- **Birleştir:** listede iki testi işaretleyin (ya da Olası tekrarlar'dan) → kalacak olanı seçin → önizleme: kaç istem kalemi / şablon kalemi / istek seti kalemi / duyuru taşınacak, hangi eş adlar eklenecek, hangi boş alanlar dolacak → onay. Tek işlemde (`test_birlestir`): testi kullanan tüm kayıtlar kalan teste taşınır, gidenin adı ve eş adları kalanın eş adı olur, kalanda boş olan klon / kontrol / açıklama gidenden dolar, giden pasife alınır ve "birleştirildi" işaretlenir, geçmişe yazılır. Yalnız aynı gruptaki testler birleştirilir.
- **Liste içe aktar** (eski "Toplu Ekle" ve "Kontrol listesi yükle" bunun içindedir): .xlsx / .csv dosyası ya da Excel'den yapıştırılan satırlar. Sütunlar: ad (zorunlu), grup, klon, kontrol, açıklama — başlık satırından kendiliğinden eşlenir, önizlemede elle değiştirilebilir; grup yazılmamış satırlar seçilen varsayılan gruba gider; kontrol "X" boş sayılır. Önizleme dört grup: **eşleşen** (fark varsa alan alan eski → yeni; işaretliler güncellenir, listedeki boş hücre katalogdaki değeri silmez) · **yeni eklenecek** · **olası tekrar / eş ad** ("Aynı" → listedeki ad o testin eş adı olur; "Farklı" → yeni test; seçilmeyen atlanır) · **katalogda olup listede olmayan** (yalnız bilgi). "Duyuru oluştur" kutusu varsayılan **kapalı** (ilk büyük yükleme sessiz). Onaylanınca tek işlem (`katalog_ice_aktar`).

## 1u) Kalem odaklı İstatistikler, teslim takibi ve teslim kolaylığı (`istatistik_teslim_sema.sql`)
**Sıra: önce uygulama (Netlify), sonra SQL.** `yetki_katalog_sema.sql`'den sonra SQL Editor'de çalıştırın (idempotent; tek seferde ya da 2 parça). SQL çalışana kadar İstatistikler sayfası eski görünümüyle açılır, toplu teslim tek tek isteğe düşer. Edge Function değişmez. Son sonuç tablosu bu haftanın kartlarını **eski kural / yeni kural** yan yana ve `tamamlandi_at` doldurma sonucunu gösterir.

**Tamamlanma zamanı — `updated_at` kullanılmaz**
- Tamamlanma zamanı yalnız `istem_kalemleri.tamamlandi_at` ve durum geçmişindeki (`istem_log`) "tamamlandi" kaydıdır. Boş `tamamlandi_at`'ler log'dan doldurulur; log da yoksa boş kalır.
- Süre ve dönem hesaplarına yalnız log'da "tamamlandi" kaydı olan kalemler girer (eski `kons_eski_sema.sql` doldurması log yoksa `updated_at` kullanmıştı).
- **Hata düzeltmesi:** "Tamamlanma → teslim" kartındaki bekleyen sayısı (eskiden log yoksa `updated_at`'e bakıyordu) artık "Teslim al" düğmesinin kuralıyla birebir: Tamamlandı, `tamamlandi_at ≥ teslim_takip_baslangic`, teslim alınmamış. `istatistik()` (özet e-postası) de aynı kurala döndü; imzası aynı.

**Teslim takibi**
- Yeni ayar `teslim_kayit_yok_gun` = 7 (Görünüm ayarları > Sistem ayarları, yönetici). Tamamlanalı bu kadar gün geçmiş, teslim alınmamış kalemler "Teslim bekliyor"a sayılmaz; ayrı **"Teslim kaydı yok (7+ gün)"** olarak gösterilir, yine teslim alınabilir.
- **Teslim alma oranı** = aralıkta tamamlananların teslim alınan / (teslim alınan + teslim kaydı yok). Henüz 7 günü dolmamış bekleyenler sayılmaz. Kişi bazında: "İsteyen" görünümünde istemi girene, "Uzman" görünümünde adına istenen uzmana — her kalem bir görünümde yalnız bir kişiye sayılır.

**İstatistikler sayfası** (yetki: "İstatistik" sayfa yetkisi; yetki sistemi yoksa yönetici). Ana ölçü **kalem**; tüm hesap sunucuda (`istatistik_v2`, ayrıntılar `istatistik_detay`), istemciye ham satır gelmez. Tarih aralığı (Bu hafta / Bu ay / Son 3 ay / Özel) tüm bölümlere uygulanır; açık iş yaşlanması bugünün durumudur. Her tablo başlığa tıklayınca sıralanır ve **Excel'e aktar** ile indirilir.
- Kartlar: Kalem, İstem, Vaka (benzersiz patoloji no), Vaka başına test, Tamamlanan, Ort./medyan tamamlanma, Şu an açık; önceki eşit döneme göre % değişim. Teslim: tamamlanma → teslim, teslim alma oranı, Teslim bekliyor, Teslim kaydı yok — sayım kuralı kart altında.
- Test bazında: kalem, vaka, değişim, ort./medyan süre, tekrar; grup filtresi, arama, en çok istenen 15 test grafiği; teste dokununca dönem seyri ve en çok isteyenler.
- Kişi bazında: İsteyen / Uzman (adına) geçişi, kalem, istem, teslim alma oranı; kişiye dokununca en çok istediği testler. Dar ekranda kısaltma, tam ad ipucunda.
- İş yükü: aralıkta kim kaç kalemi İşleme aldı / tamamladı; ekip toplamı.
- Süreler: gruba ya da önceliğe göre bekleme (istem → işleme alma), işlem (işleme alma → tamamlama), tamamlama → teslim; ortalama, medyan, %90.
- Açık iş yaşlanması (0–1 / 1–3 / 3–7 / 7–14 / 14+ gün, grup bazında) ve yoğunluk haritası (haftanın günü × saat).
- Haftalık/aylık döküm: tüm gruplar veritabanından (FISH, Moleküler, Diğer dahil); geniş ekranda kaydırmasız, dar ekranda ilk sütun sabit.

**Teslim almayı kolaylaştırma** ("Teslim al" yetkisi olanlar; teknisyende yok)
- İş Kuyruğu'nda **"Teslim alınacaklar (N)"** şeridi (kendi istediğiniz ya da adınıza istenen; 7+ günlükler ayrıca) ve menüde İş Kuyruğu rozeti — gecikme eşiğini geçen varsa turuncu.
- Şeride dokununca vaka bazında panel: **"Bu vakanın hepsini teslim aldım"**, çoklu seçim ve **Seçilenleri teslim al** (tek istekte: `teslim_al_toplu`; uygun olmayanlar atlanır ve sayılır). Patoloji no yazın ya da DataMatrix okutun → o vakanın teslim bekleyenleri.
- Gecikmiş kalem varsa günde bir kez nazik hatırlatma (bu tarayıcıda, kullanıcı başına); telefona bildirim gitmez.
- Benim İsteklerim > Teslim bekleyen: "Son 7 gün" ve "Teslim kaydı yok (7+ gün)" alt sekmeleri.

**Düğmeler**
- İstemi düzeltirken alt çubukta yalnız **Vazgeç** ve **Değişiklikleri kaydet** (durum düğmeleri — "Tamamla" — form kapanınca geri gelir). "Tamamla" yalnız kalemi Tamamlandı'ya alan işlemdedir.
- Simge düğmelere metin: **✎ Düzenle**, **↻ Yenile**, satırlardaki **Geri Al**, notlarda **Sil** (çok dar ekranda yalnız metin).

## 1v) Yalnız katalog, kırmızı kromojen, stok, grup taşıma, test silme (`katalog_stok_kromojen_sema.sql`, `push-gonder` + `daily-backup` yeniden deploy)
**Sıra: 1) uygulama (Netlify), 2) SQL, 3) `push-gonder`, 4) `daily-backup`.** SQL `yetki_katalog_sema.sql` ve `istatistik_teslim_sema.sql`'den sonra çalışır (idempotent, 3 parça, her parça tek işlem). Uygulama SQL'i `katalog_talepleri` tablosunun varlığından anlar: tablo yokken İstek Ver bugünkü gibi serbest metne izin verir; SQL çalışınca (açık sekmeler bir kez yenilendiğinde) serbest metin kalkar. Böylece deploy ile SQL arasında kimse takılmaz.

**Yedek ve geri alma**
- SQL toplu güncellemelerden önce şema içi kopyalar alır: `yedek_20261113_istem_kalemleri`, `_test_katalog`, `_sablon_kalemleri`, `_istek_seti_kalemleri` (varsa atlar; RLS açık, uygulamadan okunmaz).
- `katalog_stok_kromojen_geri_al.sql`: yeni kuralları kapatır (katalog zorunluluğu, grup taşıma, "Diğer"i pasife alma), `katalog_talepleri`'ni yeniden adlandırır (uygulama serbest metne döner) ve test kataloğu, kalemlerin test/grup bağı, şablon/set satırlarını yedekteki haline getirir. Yedekten sonra eklenenlere dokunmaz; kromojen/stok sütunları kalır. İdempotent.

**Serbest metin kalktı — yalnız katalog**
- Veritabanı yeni kalemde katalog testi ister (`test_id` dolu, test aktif ve birleştirilmemiş); eski kalemler olduğu gibi kalır. Set ve şablonlara da yalnız katalog testi eklenir. "Diğer" grubunda aktif test kalmayınca grup pasife düşer (testleri başka gruba taşınabilir).
- İstek Ver araması: büyük/küçük harf, Türkçe harf, tire/boşluk farkı yok sayılır; eş ad, klon ve **benzer yazım** (4+ harfte 1, 8+ harfte 2 harf farkı, "≈" ile, sonda) eşleşir — "Grocot" → GMS (eş ad Grocott, SQL ekler), "erb" → c-erb-B2. Seçili grupta yoksa **diğer gruplardaki** eşleşmeler grup etiketiyle gösterilir.
- Hiç yoksa **"Katalogda yok"** kutusu: herkes **"Kataloğa eklenmesini iste"** (test adı + kısa not) → katalog düzenleme yetkisi olanlara bildirim; yetkililer ayrıca **"+ Kataloğa ekle"** (grup zorunlu, tekrar kontrolü).
- Eski set/şablon/sepetteki serbest metin öğeleri istem formunda seçilmez (bildirilir); set/şablon düzenlerken görünür, kaydederken çıkarılması sorulur.

**Katalog sayfası (katalog düzenle yetkisi)**
- **Ekleme talepleri (N)** — menü rozetinde bekleyen sayısı. **Ekle** (form talep edilen adla açılır), **Var: X** (önerilen ya da seçilen test; talep edilen ad onun eş adı olur), **Reddet** (gerekçe). Talep edene bildirim gider (telefona + uygulama açıksa ekranda).
- **Eşleşmemiş eski kayıtlar** — eski serbest metinli istem/şablon/set kalemleri; aynı metin (harf/boşluk farkı yok sayılarak) tek satır, **en sık geçen en üstte**. Öneri güveni: **Tam eşleşme** ve **Eş ad** hazır seçili; **Benzer yazım** seçili gelmez, onay gerekir. Toplu bağlama; ya da "Yeni test olarak ekle". Bağlanan kalem `test_id` alır, yazılan metin saklanır, grubu testin grubu olur; test geçmişine yazılır.
- **Stok:** test bilgisinde **Tükendi / temin edilemiyor…** (kısa açıklama zorunlu) → herkese KRİTİK duyuru "⚠ X tükendi — açıklama", teste bağlı. İstek Ver'de test "Stokta yok" etiketiyle görünür, seçince "Stokta yok, yine de istem verilsin mi?" sorulur; İş Kuyruğu'nda o testin **bekleyen** kalemlerinde "⚠ Stokta yok". **Geldi** → kritik duyuru çözülür, "✓ X tekrar mevcut" bilgi duyurusu ve bildirim; o testin bekleyen kalemi olanlara "— bekleyen N kaleminiz var". Filtre: **Stokta olmayanlar**. Değişiklikler test geçmişinde.
- **Grup değiştirme:** düzenleme formunda grup seçilebilir. Değişince o testin **tüm istem kalemleri (tamamlanmışlar dahil)** yeni gruba taşınır — ekip görünümleri, iş listeleri ve istatistikler buna göre değişir; İHK dışına çıkan kırmızı kromojen DAB olur. Onayda kalem sayısı gösterilir; yeni grupta aynı ad/eş ad varsa kayıt yerine **Birleştir** önerilir. Çoklu seçim (sınırsız) → **Gruba taşı**.
- **Gruplar arası birleştirme:** iki test seçip **Birleştir…** — gruplar farklıysa **kalacak grup** seçilir; önizlemede kaç kalemin grubunun değişeceği yazar.
- **Sil…:** hiç kullanılmamış test kalıcı silinir (onay); tüm alanları (ad, grup, klon, kontrol, açıklama, eş adlar) ve geçmişi **Silinen testler**'de saklanır, **Geri yükle** ile döner. Kullanılmışsa kullanım sayıları gösterilir: **Başka testle birleştir…** ya da **Gizle**. "Pasife al" artık **Gizle** / **Geri getir**; liste filtresi **Gizlenenleri göster**.

**Kırmızı kromojen (yalnız İHK grup kodu `ihc`)**
- `istem_kalemleri.kromojen` = `dab` (varsayılan) | `kirmizi`. Veritabanı İHK dışı kalemde kırmızıyı reddeder (Histokimya, Yeni Kesit vb. — immün ekibinin ana sayfasındakiler dahil — seçenek görmez). "Tekrar İste" kaynağın kromojenini taşır.
- İstek Ver ve sepet: seçili İHK testi varsa **Kromojen (İHK): DAB | Kırmızı** (tüm İHK testlerine) ve her İHK çipinde ● (tek teste; kırmızı = kırmızı nokta).
- Listeler ve detay: kırmızı **KIRMIZI** rozeti. Çalışma Listesi ve Kesit Listesi çıktısında test adının yanında kalın kırmızı **KIRMIZI**.
- Düzeltme (yalnız İHK kalemi): **Kromojen** seçeneği; iz ve not ("CD20: kromojen DAB → Kırmızı olarak düzeltildi").
- İstatistik: "Kırmızı kromojen" kartı ve test tablosunda "Kırmızı" sütunu. Excel'e Aktar ve günlük yedekte "Kromojen" sütunu.

**Çıktıda kontrol daha belirgin**
- Çalışma Listesi ve **Kesit Listesi** (artık test başına kontrol basar): "CD20 (L26) KIRMIZI **[K: Tonsil]**" — kontrol test adıyla aynı boyda, kalın, siyah, ince çerçeveli etiket; satır sığmazsa yalnız etiket bütün halde alt satıra kayar.

**Edge Functions**
- `push-gonder`: `stok_geldi` duyuru olayı ve kataloğa ekleme talebi / sonucu (`talep_id`). Panelden tek dosya olarak yeniden deploy.
- `daily-backup`: İstem Kalemleri sayfasına "Kromojen" sütunu, düzeltmelerde "Kromojen" alanı. Panelden tek dosya (index.ts + yedek.ts birleşik) olarak yeniden deploy.

## 1w) Katalog "YENİ" etiketi ve sıralama (`katalog_yeni_sema.sql`)
- `test_katalog.created_at` (varsayılan `now()`). Mevcut testlere `test_katalog_log`'daki ilk "eklendi" tarihi, kaydı olmayanlara 2026-01-01 yazıldı; eski testler "yeni" görünmez.
- **YENİ rozeti:** eklendikten sonra `katalog_yeni_gun` gün (varsayılan 30; Görünüm ayarları > Sistem ayarları, yönetici) katalog listesinde, test bilgisinde ve İstek Ver çiplerinde küçük "YENİ". Test bilgisinde "Kataloğa eklendi" tarihi (başlangıç kataloğu ayrıca belirtilir).
- **Sıralama seçici** (Test Kataloğu): **Yeni → eski** (varsayılan) / **A → Z** (Türkçe alfabetik) / **Gruba göre**; seçim tarayıcıda hatırlanır.
- **Liste içe aktar:** "YENİ olarak işaretle" (varsayılan kapalı). Kapalıyken eklenen testler 2026-01-01 tarihli sayılır.
- Gizlenenden geri alma, birleştirme, stok "Geldi" tarihi değiştirmez; silinip geri yüklenen test eski tarihini korur (`test_geri_yukle`).
- `sistem_ayarlari` anahtar listesi `katalog_yeni_gun` ile genişledi (`istatistik_teslim_sema.sql`'deki liste de güncellendi; o dosya yeniden çalıştırılırsa ayar kaybolmaz).

## 1x) Tüm duyurular bildirim gönderir (`duyuru_bildirim_sema.sql`, `push-gonder` yeniden deploy)
- **Yeni duyuru** (bilgi / uyarı / kritik) açılınca yazan hariç herkese bildirim. Başlık: "Kritik duyuru" / "Duyuru" (uyarı) / "Bilgi"; gövde: başlık (teste bağlıysa "Test · başlık").
- **Kritik:** bugünkü gibi yüksek öncelik; çözülünce bildirim. Aktif kritik duyuruya **güncelleme** eklenince "Kritik duyuru · güncelleme" (uyarı/bilgi güncellemelerinde bildirim yok).
- Otomatik katalog duyuruları (yeni test, stok yok / geldi) kendi bildirimleriyle sürer; aynı olay için çift bildirim gitmez (`istem.duyuru_otomatik`). Toplu işlemlerde `istem.push_sessiz` aynen çalışır.
- **Tercih** (Ayarlar > Bildirimler > Duyurular): **Tümü** (varsayılan, kayıt yoksa) / **Sadece kritik** / **Kapalı**. Kritik duyurular ve güncellemeleri her durumda gider. Bilgi, uyarı, yeni test, stok geldi ("bekleyen N kaleminiz var" dahil) yalnız "Tümü" seçenlere. Tablo: `duyuru_bildirim_tercihi`.
- **Bildirim teşviki:** hiç push aboneliği olmayan kullanıcıya, günde en fazla bir kez, kapatılabilir şerit: "Kritik duyuruları ve istem bildirimlerini kaçırmamak için bildirimleri açın — Aç". iPhone/iPad'de uygulama ana ekrana eklenmemişse önce "Paylaş → Ana Ekrana Ekle" talimatı. İzin engellenmişse ya da tarayıcı desteklemiyorsa gösterilmez.
- **Yönetim > Kullanıcılar:** aboneliği olanların yanında 🔔 (cihaz sayısı ipucunda) ve "Bildirim aboneliği: N / M aktif kullanıcı" özeti (`push_abone_kullanicilar()`, yalnız yönetici).
- `push-gonder` her duyuru gönderiminde `[push-gonder] duyuru <id> <olay> gonderilen=… silinen=…` loglar (Edge Function logları).

## 1y) Hizmet dışı testler ve adet (`hizmet_disi_adet_sema.sql` — 2026-12-01 uygulandı)
- `test_katalog.hizmet_disi` (faturalanmaz) ve `test_katalog.adet_sorulur`; katalog formunda "Hizmet/faturalama dışı" ve "Adet sorulur" kutuları (değişiklikler `test_katalog_log`'a yazılır), listede "Hizmet dışı" / "Adet" rozetleri.
- **Polilizinli boş kesit** (Yeni Kesit grubu; eş adlar: Lizinli boş kesit, Poli-L-lizinli lam, Boş lam) hizmet dışı + adet sorulur olarak eklenir; benzer bir test zaten varsa eklenmez, çıktıda gösterilir. Yeni test duyurusu / bildirimi normal akışla gider.
- `istem_kalemleri.adet` (1–20, varsayılan 1). İstek Ver'de adet sorulan testin çipinde küçük "×" kutusu; listelerde, detayda, blok panelinde, çıktılarda ve Excel'de 1'den büyükse "×5". Tekrar kalemi kaynağın adedini alır. Düzeltme ekranında adet değiştirilmez.
- **Hizmetler:** hizmet dışı kalemler görünmez ve sayılmaz; yalnız hizmet dışı kalemli istem hiç listelenmez; karışık istemde yalnız faturalananlar özetlenir.
- **İstatistikler:** kalem sayısı değişmez; ayrıca "Lam" kartı (adetler toplamı).

## 1z) Hizmetler: "Girilemedi" (`fatura_girilemedi_sema.sql`, `daily-backup` yeniden deploy — 2026-12-01 uygulandı)
- `istemler.fatura_durumu` (`bekliyor` / `girildi` / `girilemedi`; mevcutlar `fatura_girildi`'den dolduruldu) ve `fatura_girilemedi_sebep`. `fatura_girildi` tetikleyiciyle eşit tutulur (eski istemciler çalışmaya devam eder).
- "Gir"in yanında **Girilemedi**: sebep "Süresi geçti" (varsayılan) ya da "Diğer" (kısa açıklama zorunlu). Kim / ne zaman `fatura_gecmisi`'nde. Toplu: "Girilemedi olarak işaretle".
- Ayrı **Girilemedi** sekmesi (sayılı): sebep, işaretleyen, tarih, **Geri al** (işaretleyen ya da yönetici; veritabanında denetlenir). Girilmiş bir istem doğrudan "girilemedi" yapılamaz.
- Yetki "Gir" ile aynı (Hizmetler sayfası erişimi). İstatistikler: "Fatura girilemedi" sayısı ve oranı (`istatistik_fatura`). Hizmetler Excel'i ve günlük yedek: "Fatura Durumu" (Bekliyor / Girildi / Girilemedi) + "Girilemedi Sebebi".

## 1aa) Performans 2: kuyruk yükü (`performans2_sema.sql` — 2026-12-01 uygulandı)
- `kuyruk_getir` seçimi doğrudan tablolardan yapar, ağır sütunlar (son not, yazdırmalar, düzeltmeler) yalnız seçilen satırlar için görünümden tek okumayla hesaplanır. Varsayılan kuyruk: açık işler + son N gün tamamlanan (limitli) + son 7 günde kesilen + **yalnız kişinin kendi** (istemi giren / adına istenen) son `teslim_kayit_yok_gun` gündeki teslim bekleyenleri. Yeni istemci kompakt biçimi kullanır (`p_bicim = 2`; istem bilgisi istem başına bir kez); eski istemciler eski biçimi alır. `istem_ozellikler()` yeni imzayı tanır.
- **Teslim alınacaklar:** sayılar hafif `teslim_sayilari()`'ndan; 7+ günlük teslimsizler kuyruğa gelmez, panelde "7+ gün" kutusu ya da "Teslim kaydı yok" alt sekmesi açılınca `teslim_listesi()` ile sayfa sayfa yüklenir.
- **Hizmetler** sunucuda özetlenir (`hizmetler_getir`): girilmemişler + son 7 günde girilmiş / girilemedi; daha eskiler "Daha eskileri yükle" ile. Sekme sayıları sunucudan.
- Yerel ölçüm (sentetik 6.200 kalem, büyük teslim birikimi): kuyruk 409 → 39 ms, 5.480 → 560 satır, 4.338 → 365 KB; Hizmetler 3.431 → 95 KB.
- **Canlı ölçüm (2026-12-01, uygulama sonrası, 5 tekrar medyanı):** kuyruk_getir 70 ms / 952 satır / 647 KB → 86 ms (eski biçim) · 83 ms / 952 satır / **499 KB** (yeni biçim); Hizmetler 149 ms / 1.589 istem / **4.362 KB** (eski tablo okumaları) → **38 ms / 565 istem / 328 KB**; teslim_sayilari 1,1 ms. Canlıda teslim birikimi o gün sıfırlandığından satır sayısı zaten düşüktü (952'nin 752'si açık iş); kuyrukta kazanç JSON boyutunda, süre ~15 ms arttı.
- **Olası sonraki adım (yapılmadı):** kuyruk süresini belirleyen, seçim değil görünümdeki satır başı ağır sütunlar. Canlı EXPLAIN (952 satır): seçim **1,7 ms**, ağır sütunlar (son not / not sayısı, yazdırmalar, düzeltmeler, eski patoloji no) **~36 ms**, sıralama + JSON **~15 ms**, plan **~7 ms**. Bu sütunları listeden çıkarıp detay açılınca (ya da yalnız görünen satırlar için) yüklemek < 50 ms hedefine götürür.
- Geri alma: `performans2_geri_al_sema.sql` (eski 6 parametreli `kuyruk_getir`'e döner, yeni dört fonksiyonu kaldırır; yeni istemci eski yollara düşer).
- Ardından `realtime_yayin_kaldir_sema.sql` uygulandı (bkz. 1s; 2026-12-01, `realtime.subscription` = 0 doğrulanarak). Yedek kipte (tablo dinleme) olay gelmez, İş Kuyruğu görünürken 5 dk'da bir ve sekmeye dönünce tam senkronlanır — Yönetim > Sistem'de belirtilir. Geri alma: `realtime_yayin_geri_al_sema.sql`.

## 1ab) Günlük yedek yeniden yazıldı (`yedek_kayit_sema.sql`, `yedek_parca_sema.sql`, `daily-backup` + `push-gonder` — 2026-12-18 uygulandı)
- **Sorun:** 2026-11-04'ten 2026-12-17'ye kadar 44 gece yedek oluşmadı. Cron "succeeded" gösteriyordu, çünkü yalnız isteği kuyruğa atıyor. Fonksiyon önce bellek sınırını (6 MB'lık tek xlsx bellekte kuruluyordu), düzeltmeden sonra da istek başına CPU süresi sınırını (~2 sn) aştı.
- **Yeni yapı:**
  - Satır biçimlendirme veritabanında yapılıyor (`yedek_csv_parca`, `yedek_xlsx_parca`, `yedek_ozet`; üçü de yalnız `service_role`'e açık).
  - `daily-backup` düzenleyici olarak çalışıyor: her CSV tablosu ve her Excel sayfası için kendine ayrı alt çağrı yapıyor (en fazla 3 eşzamanlı).
  - Alt çağrılar yalnız gzip'leyip Storage'a yazıyor. Excel hazır sayfa parçalarından birleştiriliyor; CRC gzip'in sonundan okunuyor.
- **Çıktı:**
  - `yedekler/gunluk/<TR tarihi>/` klasörüne son 90 günün okunabilir xlsx'i (İstemler, İstem Kalemleri + yazdırma özeti, Durum Geçmişi, Düzeltmeler) ve tablo başına tüm geçmiş CSV.gz (UTF-8, BOM'lu; `kullanicilar`'dan PIN, kimlik ve e-posta girmez).
  - Aynı dosyalar e-postaya eklenir. Ekler 25 MB'ı aşarsa yalnız Excel eklenir.
  - İlk başarılı çalışma (2026-12-18, elle): 13 dosya, 5,1 MB, 38,7 sn; 17 çağrının hepsi 200 döndü.
- **İzleme:**
  - `yedek_kayitlari` her çalışmayı kaydeder: durum, süre, dosyalar, ek boyutu, Resend yanıtı, hata.
  - `yedek_bekci()` 23:30 ve 07:00 UTC'de çalışır: yarıda kalan çalışmayı ya da son 26 saatte başarılı yedek olmamasını yakalar ve yöneticilere push gönderir (`push-gonder` `yedek_hata` olayı).
  - Uygulamada yöneticiye kırmızı şerit çıkar. Yönetim > Yedekler'de son 14 gecenin tablosu ve **Şimdi yedek al** düğmesi var.
- **Saklama:**
  - Günlükler 30 gün, her ayın 1'i 12 ay tutulur. Silme ancak yeni sistemle **üst üste 7 başarılı gece** (cron) olduktan sonra başlar.
  - `yedekler/kalici/` asla silinmez. İçinde: eski sistemin son sağlam yedeği 2026-11-04 ile 2026-10-01 ve 2026-11-01 yedekleri.
- **Yerel ölçüm** (canlı satır sayılarıyla sentetik veri):
  - Eski yol 1× hacimde 150 MB yığınla bile çöküyor.
  - Yeni yolda en pahalı alt çağrı ~0,1 sn JS CPU harcıyor; 3× hacim tahmini ~0,7 sn.
- `bellek_mb`: Supabase çalışma ortamı `Deno.memoryUsage()` değerini vermediği için boş kalıyor.

## 1ac) Bildirim teşhisi (`bildirim_kayit_sema.sql`, `push-gonder` — 2026-12-18 uygulandı)
- **Gönderim kaydı:** `push_gonderim_kayitlari` her cihaza yapılan gönderimin sonucunu tutar (gönderildi / servis reddetti / süresi doldu / hata, HTTP kodu, push servisi). 30 gün saklanır; `push-kayit-temizle` cron'u 03:17 UTC'de temizler.
- **Ayarlar > Bildirimler:**
  - **Test bildirimi gönder** sonucu cihaz başına gösterir; bildirim gelmezse Android, iPhone ve bilgisayar için ipuçları açılır.
  - Grup seçilmemişse "Yeni istem bildirimi almak için grup seçin" notu çıkar.
  - **İstemim tamamlanınca bildir** kutusu: varsayılan uzman ve asistanda açık, diğer rollerde kapalı (`bildirim_ayarlari`).
- **İstem tamamlandı bildirimi:** istemin son açık kalemi tamamlanınca istem başına bir kez; isteyene ve adına istenen uzmana gider, tamamlayan kişi hariç. `istem.push_sessiz` açıkken gönderilmez.
- **Yönetim > Kullanıcılar:** kullanıcı başına cihaz sayısı, son başarılı bildirim, son hata (`push_kullanici_ozet()`).
- **Süresi dolan abonelik:** 404/410 dönen abonelik silinir. Kullanıcı bir sonraki açılışta, o cihazda abonelik yoksa "Bildirimler kapandı — Yeniden aç" şeridini görür.

## 1ad) İHK stok takibi (`stok_takip_sema.sql`, `push-gonder` yeniden deploy)

Depodaki (cihaz dışı) stok, mL cinsinden. Barkod / cihaz entegrasyonu yok.

- **Katalog sütunları:** `stok_takibi`, `test_basi_ml` (konsantre: lam başı µL ÷ 1000 ÷ dilüsyon — formda yardımcı hesap), `stok_uyari_yuzde` (20), `stok_ml` (kalan), `stok_son_giris_ml` (yüzdenin tabanı), `skt`.
- **Düşüm (tetikleyici):** kalem Bekleyen → İşlemde: adet × test başı mL düşülür; geri alınınca ya da İşlemdeki kalem silinince yalnız o kalemden düşülen iade edilir. Stok 0'ın altına inmez; yetmeyen kısım `eksik_ml` olarak kaydedilir. Takip kapalı, test başı ya da stok girilmemişse dokunulmaz (kurulumda zaten İşlemde olan kalemler geri alınırsa iade yapılmaz).
- **Uyarı:** kalan ≤ son giriş × eşik% → "uyarı" duyurusu "X stoku azalıyor (≈ N test kaldı)" + yalnız immün ekibine bildirim (`stok_azaldi`). Aynı test için tekrar uyarı ancak yeni girişten sonra. Kalan 0 → mevcut "Stokta yok" akışı (kritik duyuru); "Stok ekle" → mevcut "Geldi" akışı. Bildirim aboneliği olmayan immün üyelerine uygulama içi şerit.
- **Ekran:** İHK Stok (herkes görür; Stok ekle / Düzelt / Ayar: yönetici + immün ekibi). Kalan, ≈ test, %, tahmini bitiş (son 30 gün), SKT; varsayılan en düşük yüzde. Düzeltme gerekçe ister. Katalog ve İstek Ver'de durum noktası. İstatistikler'de aylık tüketim (mL, test) ve "90 gün ihtiyacı" Excel.
- **Hareketler:** `stok_hareketleri` (giris / tuketim / iade / duzeltme); günlük yedeğe CSV olarak girer.
- **Excel'den içe aktar** (`stok_ice_aktar_sema.sql`; yönetici + immün ekibi): "Şablonu indir" katalogdaki tüm İHK testlerini (mevcut değerlerle) listeler; teknisyen test başı mL (ya da konsantre için lam başı µL + dilüsyon), mevcut stok mL, SKT ve uyarı %'sini doldurur. Yükleyince önizleme: eşleşen / katalogda bulunamayan / hatalı (gerekçeli) / boş satırlar. Onayda tek işlemde: takip açılır, kalan = yüzde tabanı = sayım; stoku hiç girilmemiş testte "ilk sayım" girişi, stoku olanda sayım farkı düzeltmesi yazılır. Uyarı, duyuru ya da bildirim üretmez; katalogdaki "Stokta yok" durumuna dokunmaz.
- Düşüm güncellemesinde canlı yayın bastırılır (her İşleme alma tüm istemcilerde katalog okutmasın); durum değişikliği (eşik / tükendi / giriş) yayınlanır.

## 2) Yerel önizleme
`app/` klasörünü herhangi bir statik sunucuyla açın (dosya:// ile açmayın, service worker ve modül gibi bazı özellikler çalışmaz):
```
npx serve app
```

## 3) Netlify deploy
Repo kökünde `netlify.toml` zaten `base/publish = app` olarak ayarlı. Netlify'a bağlayıp deploy etmeniz yeterli.

## Notlar
- **Barkod okuma** (`app/barkod.js`, OCR'ın yerine): İstem kağıdındaki etiketin DataMatrix barkodu yalnız biyopsi / patoloji no'yu içerir (ör. `18788/26`). Tarama düğmesi üç yerde: Yeni İstek formundaki Patoloji No, İş Kuyruğu arama kutusu (Kesit / Arşiv ekranları dahil) ve Hizmetler arama kutusu. Kamera açılınca "Yakala" yok, canlı görüntü sürekli taranır (kare hedef çerçevesinin içi tam çözünürlükte, arada bir görüntünün tamamı); değer `^\d+/\d{2}$` kalıbına uyarsa titreşim (destekleniyorsa — iOS'ta yok, çerçeve yeşile döner), kamera kapanır, alan dolar; uymazsa doldurulmaz, "Barkod okundu ama biyopsi no değil" uyarısı çıkar, tarama sürer. Fener (destekleyen cihazda) ve "Elle Gir" var. Arama kutularında barkoddan gelen değer **tam eşleşme** ile aranır (`18788/26`, `118788/26`'yı bulmaz; düzeltilmeden önceki numara da sayılır), elle yazılan arama "içerir" kalır; çipte "Barkod: …" yazar. Hizmetler'de okunan vaka bulunduğunuz sekmede yoksa bulunduğu sekmeye geçilir. **Okuyucu:** tarayıcının yerleşik `BarcodeDetector`'ı `data_matrix` destekliyorsa o (Android Chrome, macOS Chrome — hiçbir şey indirilmez); yoksa `barcode-detector@3.2.2` ponyfill'i (`cdn.jsdelivr.net/npm/barcode-detector@3.2.2/dist/iife/ponyfill.js`, SRI ile) — içinde zxing-cpp'nin WebAssembly derlemesi `zxing-wasm@3.1.3` sabitli (okuyucu wasm'ı ≈1,1 MB, `fastly.jsdelivr.net`). Bu ikisi yalnız ilk taramada indirilir, sonra tarayıcı önbelleğinden gelir; çevrimdışı ilk taramada "Elle Gir". iOS Safari'de yerleşik okuyucu kapalı olduğundan hep zxing-wasm yolu çalışır. Kamera ekranının altında hangi okuyucunun kullanıldığı yazar. Görüntü hiçbir sunucuya gitmez. Kamera HTTPS ister.
- **Uzman adına** (Yeni İstek): son kullanılan uzman kullanıcı başına tarayıcıda hatırlanır (`istem_son_uzman:<kullanıcı id>`, İstek Ver başarılı olunca yazılır). Hatırlanan uzman artık aktif değilse alan boş gelir; hiç kayıt yoksa giriş yapan uzman kendi adıyla başlar (asistan için boş). Alan boşken İstek Ver yapılamaz ("Uzman adına seçin").
- **Hizmetler — kopyalama:** patoloji no ve özet metni seçilebilir; satıra ya da numaraya tıklamak hiçbir yere götürmez. Numaranın yanında kopyala ve vakaya git (ok), özetin yanında kopyala ikonu; kopyalanınca "Kopyalandı".
- Auth: "ad seç + PIN" görünümü aynı kalır ama artık arka planda gerçek Supabase Auth (`signInWithPassword`) çalışır — bkz. "1b) Supabase Auth'a geçiş".
- Başka bir kullanıcının PIN'ini admin ekrandan sıfırlama şu an desteklenmiyor (service_role/Edge Function gerektirir) — PIN sadece hesap oluşturulurken belirlenir.
- Ekran düzeni (styles.css): sağ panel her genişlikte varsayılan kapalı (içinde detay/form varken açık — `.acik` sınıfını `railIzle` yönetir, CSS `:has()` kullanılmaz). ≤ 900 px telefon (panel tam ekran); 901–1599 px panel sağdan kayar, tabloyu itmez + sol menü varsayılan ikon modunda; ≥ 1600 px panel açılınca tablonun yanında durur, kapalıyken tablo tam genişlik. Menü daraltma tercihi tarayıcıda (`istem_nav_dar`), yeni istem sesi tercihi kullanıcı başına (`istem_ses:<kullanici_id>`) — ikisi de localStorage.
- Çalışma Listesi (seçim çubuğu → Yazdır): aynı sayfadaki `#yazdirAlani`'na yazılır, yazdırırken (`body.yazdiriliyor`) uygulamanın geri kalanı gizlenir. Normal Ctrl+P davranışı değişmez.
- Yeni istem bildirimi şema gerektirmez: canlı güncellemedeki her yeniden yüklemede, daha önce görülmemiş Bekleyen kalemler (kişinin kendi açtıkları hariç) sayılır.
- `secure_rls_authenticated.sql` çalıştırıldıktan sonra RLS `authenticated`-only olur; `policies.sql`/`setler_sema.sql`/`hizmetler_sema.sql`/`yonetim_sema.sql`'deki `anon_full_access` politikaları bu dosyayla değiştirilir.
