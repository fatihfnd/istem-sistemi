-- ============================================================
-- performans2_sema.sql — kuyruk ve Hizmetler yükünü azaltma
--
-- Ön koşul: performans_sema.sql, istatistik_teslim_sema.sql,
-- hizmet_disi_adet_sema.sql, fatura_girilemedi_sema.sql. İDEMPOTENT.
--
--  1) kuyruk_getir: genel kuyrukta yalnız
--       - açık kalemler (bekleyen, cihazda),
--       - son N gün tamamlananlar (p_tamamlanan_gun / p_limit),
--       - son p_kesildi_gun günde kesilenler,
--       - teslim bekleyenlerden yalnız OTURUMDAKİ KULLANICININ kendi istemi
--         ya da adına istenenler, teslim_kayit_yok_gun (7) içinde olanlar.
--     7+ günlük teslimsizler gelmez (teslim_listesi ile istek üzerine).
--     Seçim doğrudan tablolardan (indeksli); ağır sütunlar (son not,
--     yazdırmalar, düzeltmeler, eski patoloji no) yalnız seçilen satırlar
--     için görünümden TEK okumayla hesaplanır.
--     p_bicim = 2 (yeni istemci): istem bilgileri istem başına bir kez
--     ('ik' / 'i'), kalem satırları ('k' / 's'). p_bicim = 1 (varsayılan,
--     eski sekmeler): eski biçim aynen.
--  2) teslim_sayilari(): oturumdaki kişinin teslim bekleyen sayıları (yeni /
--     7+ gün / geciken) — satır döndürmez.
--  3) teslim_listesi(tur, limit, offset): kişinin teslim bekleyen kalem
--     kimlikleri, sayfalı (ayrıntı kuyruk_getir(p_kalem_ids) ile).
--  4) hizmetler_getir(gun, once, limit): Hizmetler listesi sunucuda
--     özetlenir (hizmet dışı kalemler hariç). Varsayılan: girilmemişler +
--     son p_gun günde girilmiş / girilemedi işaretlenmiş; daha eskileri
--     p_once ile sayfa sayfa. Sekme sayıları tüm istemler üzerinden.
--  5) İndeksler.
-- ============================================================

begin;

do $on$
begin
  if to_regclass('public.istem_liste_v') is null then
    raise exception 'istem_liste_v yok — önce performans_sema.sql';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'istem_liste_v' and column_name = 'adet') then
    raise exception 'istem_liste_v.adet yok — önce hizmet_disi_adet_sema.sql';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'istemler' and column_name = 'fatura_durumu') then
    raise exception 'istemler.fatura_durumu yok — önce fatura_girilemedi_sema.sql';
  end if;
end $on$;

-- 5) İndeksler ---------------------------------------------------------------------
create index if not exists istem_kalemleri_acik_durum_idx on public.istem_kalemleri (istem_id) where durum in ('bekleyen', 'cihazda');
create index if not exists istem_kalemleri_teslim_bekleyen_idx on public.istem_kalemleri (tamamlandi_at) where durum = 'tamamlandi' and teslim_at is null;
create index if not exists istemler_istem_yapan_idx on public.istemler (istem_yapan_id);
create index if not exists istemler_uzman_idx on public.istemler (uzman_id);
create index if not exists istem_duzeltmeleri_istem_alan_idx on public.istem_duzeltmeleri (istem_id, alan, created_at);

-- Teslim penceresi (ayarlar) — tek yerde.
create or replace function public._teslim_pencere(out baslangic timestamptz, out kayit_yok_gun int, out gecikme_saat int)
language sql stable set search_path = public as $$
  select coalesce((select (s.deger #>> '{}')::timestamptz from sistem_ayarlari s where s.anahtar = 'teslim_takip_baslangic'), '-infinity'::timestamptz),
         coalesce((select (s.deger #>> '{}')::int from sistem_ayarlari s where s.anahtar = 'teslim_kayit_yok_gun'), 7),
         coalesce((select (s.deger #>> '{}')::int from sistem_ayarlari s where s.anahtar = 'teslim_gecikme_saat'), 24)
$$;

-- 1) kuyruk_getir ------------------------------------------------------------------
drop function if exists public.kuyruk_getir(integer, integer, integer, uuid[], uuid[], text);
create or replace function public.kuyruk_getir(
  p_tamamlanan_gun integer default 7, p_limit integer default 200, p_kesildi_gun integer default 7,
  p_kalem_ids uuid[] default null, p_istem_ids uuid[] default null, p_ara text default null, p_bicim integer default 1)
returns jsonb language sql stable set search_path = public as $$
  with ayar as (
    select case when coalesce(p_tamamlanan_gun, 0) > 0 then now() - make_interval(days => p_tamamlanan_gun) end as sinir,
           now() - make_interval(days => greatest(coalesce(p_kesildi_gun, 7), 0)) as kesildi_sinir,
           nullif(btrim(coalesce(p_ara, '')), '') as ara,
           (p_kalem_ids is not null or p_istem_ids is not null) as kimlikle,
           public.current_kullanici_id() as ben,
           greatest(tp.baslangic, now() - make_interval(days => tp.kayit_yok_gun)) as teslim_sinir
    from public._teslim_pencere() tp
  ), q as (
    select '%' || replace(replace(replace(ara, '\', '\\'), '%', '\%'), '_', '\_') || '%' as d,
           '%' || replace(replace(replace(regexp_replace(ara, '\s', '', 'g'), '\', '\\'), '%', '\%'), '_', '\_') || '%' as b
    from ayar where ara is not null
  ), eslesen as (
    select ik.id, ik.created_at
    from istem_kalemleri ik join istemler i on i.id = ik.istem_id, q
    where i.patoloji_no ilike q.d or regexp_replace(i.patoloji_no, '\s', '', 'g') ilike q.b
       or i.kons_no ilike q.d or ik.blok_no ilike q.d
    union
    select ik.id, ik.created_at
    from istem_duzeltmeleri x join istem_kalemleri ik on ik.istem_id = x.istem_id, q
    where x.alan = 'patoloji_no' and regexp_replace(x.eski_deger, '\s', '', 'g') ilike q.b
  ), tamam as (
    select ik.id
    from istem_kalemleri ik, ayar
    where not ayar.kimlikle and ayar.ara is null and ik.durum = 'tamamlandi'
      and (ayar.sinir is null or ik.tamamlandi_at >= ayar.sinir)
    order by ik.tamamlandi_at desc nulls last, ik.id
    limit case when coalesce(p_limit, 0) > 0 then p_limit + 1 end
  ), secilen as (
    select ik.id from istem_kalemleri ik, ayar
    where ayar.kimlikle and (ik.id = any (coalesce(p_kalem_ids, '{}')) or ik.istem_id = any (coalesce(p_istem_ids, '{}')))
    union
    select ik.id from istem_kalemleri ik, ayar
    where not ayar.kimlikle and ayar.ara is null and ik.durum in ('bekleyen', 'cihazda')
    union
    select ik.id from istem_kalemleri ik, ayar
    where not ayar.kimlikle and ayar.ara is null and ik.durum = 'tamamlandi' and ik.kesildi_at >= ayar.kesildi_sinir
    union
    select ik.id from istem_kalemleri ik join istemler i on i.id = ik.istem_id, ayar
    where not ayar.kimlikle and ayar.ara is null and ayar.ben is not null
      and ik.durum = 'tamamlandi' and ik.teslim_at is null and ik.tamamlandi_at >= ayar.teslim_sinir
      and (i.istem_yapan_id = ayar.ben or i.uzman_id = ayar.ben)
    union
    select t.id from (select id from tamam limit case when coalesce(p_limit, 0) > 0 then p_limit end) t
    union
    select e.id from (
      select e.id from eslesen e order by e.created_at desc, e.id
      limit least(greatest(coalesce(nullif(p_limit, 0), 300), 1), 1000)
    ) e
  ), satir as materialized (
    select v.* from istem_liste_v v where v.kalem_id = any (array(select id from secilen))
  )
  select jsonb_build_object(
    'v', case when coalesce(p_bicim, 1) = 2 then 2 else 1 end,
    'k', case when coalesce(p_bicim, 1) = 2 then
           array['kalem_id', 'istem_id', 'blok_no', 'test_adi', 'klon', 'kontrol', 'grup', 'test_id', 'durum', 'created_at',
                 'cihaz_id', 'tekrar_kaynagi_id', 'kesildi_at', 'kesen_id', 'blok_cikarildi_at', 'blok_cikaran_id', 'teslim_at',
                 'teslim_alan_id', 'tamamlandi_at', 'teslim_takipte', 'teslim_bekliyor', 'yazdirmalar', 'duzeltmeler', 'kromojen', 'adet']
         else
           array['kalem_id', 'istem_id', 'blok_no', 'test_adi', 'klon', 'kontrol', 'grup', 'test_id', 'patoloji_no', 'kons_no',
                 'oncelik', 'durum', 'created_at', 'istem_created_at', 'toplu_id', 'toplu_sira', 'istem_yapan_id', 'uzman_id',
                 'cihaz_id', 'tekrar_kaynagi_id', 'kesildi_at', 'kesen_id', 'blok_cikarildi_at', 'blok_cikaran_id', 'teslim_at',
                 'teslim_alan_id', 'tamamlandi_at', 'teslim_takipte', 'teslim_bekliyor', 'not_sayisi', 'son_not', 'yazdirmalar',
                 'duzeltmeler', 'eski_patoloji_nolar', 'kromojen', 'adet']
         end,
    's', coalesce((
      select jsonb_agg(case when coalesce(p_bicim, 1) = 2 then
               jsonb_build_array(r.kalem_id, r.istem_id, r.blok_no, r.test_adi, r.klon, r.kontrol, r.grup, r.test_id, r.durum, r.created_at,
                 r.cihaz_id, r.tekrar_kaynagi_id, r.kesildi_at, r.kesen_id, r.blok_cikarildi_at, r.blok_cikaran_id, r.teslim_at,
                 r.teslim_alan_id, r.tamamlandi_at, r.teslim_takipte, r.teslim_bekliyor, r.yazdirmalar, r.duzeltmeler, r.kromojen, r.adet)
             else
               jsonb_build_array(r.kalem_id, r.istem_id, r.blok_no, r.test_adi, r.klon, r.kontrol, r.grup, r.test_id, r.patoloji_no, r.kons_no,
                 r.oncelik, r.durum, r.created_at, r.istem_created_at, r.toplu_id, r.toplu_sira, r.istem_yapan_id, r.uzman_id,
                 r.cihaz_id, r.tekrar_kaynagi_id, r.kesildi_at, r.kesen_id, r.blok_cikarildi_at, r.blok_cikaran_id, r.teslim_at,
                 r.teslim_alan_id, r.tamamlandi_at, r.teslim_takipte, r.teslim_bekliyor, r.not_sayisi, r.son_not, r.yazdirmalar,
                 r.duzeltmeler, r.eski_patoloji_nolar, r.kromojen, r.adet)
             end
             order by r.istem_created_at desc, r.toplu_id nulls last, r.toplu_sira nulls last, r.istem_id, r.created_at desc, r.kalem_id)
      from satir r), '[]'::jsonb),
    'ik', case when coalesce(p_bicim, 1) = 2 then
            array['istem_id', 'patoloji_no', 'kons_no', 'oncelik', 'istem_created_at', 'toplu_id', 'toplu_sira', 'istem_yapan_id',
                  'uzman_id', 'not_sayisi', 'son_not', 'eski_patoloji_nolar'] end,
    'i', case when coalesce(p_bicim, 1) = 2 then coalesce((
            select jsonb_agg(jsonb_build_array(x.istem_id, x.patoloji_no, x.kons_no, x.oncelik, x.istem_created_at, x.toplu_id,
                     x.toplu_sira, x.istem_yapan_id, x.uzman_id, x.not_sayisi, x.son_not, x.eski_patoloji_nolar))
            from (select distinct on (r.istem_id) r.* from satir r order by r.istem_id) x), '[]'::jsonb) end,
    'daha', coalesce(p_limit, 0) > 0 and (select count(*) from tamam) > p_limit,
    'eski', case when not ayar.kimlikle and ayar.ara is null and ayar.sinir is not null then (
              select count(*) from istem_kalemleri ik
              where ik.durum = 'tamamlandi' and ik.tamamlandi_at < ayar.sinir
                and not (ik.id = any (array(select id from secilen))))
            end
  )
  from ayar
$$;
revoke all on function public.kuyruk_getir(integer, integer, integer, uuid[], uuid[], text, integer) from public, anon;
grant execute on function public.kuyruk_getir(integer, integer, integer, uuid[], uuid[], text, integer) to authenticated;

-- 1b) istem_ozellikler: 'getir' yeni imzayı da tanısın (yoksa istemciler
--     kuyruk_getir'i hiç kullanmaz, ağır tablo sorgularına düşer).
create or replace function public.istem_ozellikler() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'surum', 2,
    'liste_v', to_regclass('public.istem_liste_v') is not null,
    'getir', to_regprocedure('public.kuyruk_getir(integer,integer,integer,uuid[],uuid[],text,integer)') is not null
             or to_regprocedure('public.kuyruk_getir(integer,integer,integer,uuid[],uuid[],text)') is not null,
    'bicim2', to_regprocedure('public.kuyruk_getir(integer,integer,integer,uuid[],uuid[],text,integer)') is not null,
    'canli_yayin', exists (select 1 from pg_trigger
                           where tgname = 'istem_kalemleri_canli_yayin' and not tgisinternal)
  )
$$;

-- 2) teslim_sayilari --------------------------------------------------------------------
create or replace function public.teslim_sayilari() returns jsonb
language sql stable set search_path = public as $$
  with tp as (select * from public._teslim_pencere()),
  k as (
    select ik.tamamlandi_at
    from istem_kalemleri ik join istemler i on i.id = ik.istem_id, tp
    where ik.durum = 'tamamlandi' and ik.teslim_at is null and ik.tamamlandi_at >= tp.baslangic
      and (i.istem_yapan_id = public.current_kullanici_id() or i.uzman_id = public.current_kullanici_id())
  )
  select jsonb_build_object(
    'yeni', count(*) filter (where k.tamamlandi_at >= now() - make_interval(days => tp.kayit_yok_gun)),
    'eski', count(*) filter (where k.tamamlandi_at < now() - make_interval(days => tp.kayit_yok_gun)),
    'gec', count(*) filter (where k.tamamlandi_at >= now() - make_interval(days => tp.kayit_yok_gun)
                               and k.tamamlandi_at < now() - make_interval(hours => tp.gecikme_saat)),
    'kayit_yok_gun', tp.kayit_yok_gun, 'gecikme_saat', tp.gecikme_saat)
  from tp left join k on true
  group by tp.kayit_yok_gun, tp.gecikme_saat
$$;
revoke all on function public.teslim_sayilari() from public, anon;
grant execute on function public.teslim_sayilari() to authenticated;

-- 3) teslim_listesi ------------------------------------------------------------------------
-- p_tur: 'yeni' (son kayit_yok_gun) | 'eski' (daha eski) | 'hepsi'
create or replace function public.teslim_listesi(p_tur text default 'eski', p_limit integer default 100, p_offset integer default 0)
returns jsonb language sql stable set search_path = public as $$
  with tp as (select * from public._teslim_pencere()),
  k as (
    select ik.id, ik.tamamlandi_at
    from istem_kalemleri ik join istemler i on i.id = ik.istem_id, tp
    where ik.durum = 'tamamlandi' and ik.teslim_at is null and ik.tamamlandi_at >= tp.baslangic
      and (i.istem_yapan_id = public.current_kullanici_id() or i.uzman_id = public.current_kullanici_id())
      and case coalesce(p_tur, 'eski')
            when 'yeni' then ik.tamamlandi_at >= now() - make_interval(days => tp.kayit_yok_gun)
            when 'eski' then ik.tamamlandi_at < now() - make_interval(days => tp.kayit_yok_gun)
            else true end
  )
  select jsonb_build_object(
    'toplam', (select count(*) from k),
    'ids', coalesce((select jsonb_agg(x.id order by x.tamamlandi_at desc, x.id)
                     from (select id, tamamlandi_at from k order by tamamlandi_at desc, id
                           limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb))
$$;
revoke all on function public.teslim_listesi(text, integer, integer) from public, anon;
grant execute on function public.teslim_listesi(text, integer, integer) to authenticated;

-- 4) hizmetler_getir --------------------------------------------------------------------------
-- Dönen: { k: [sütunlar], s: [[satır]...], sayilar: {...}, daha, sinir }
--  p_once null: girilmemişler (hepsi) + son p_gun günde girilmiş / girilemedi.
--               sinir = bu pencerenin alt sınırı; daha = daha eskisi var mı.
--  p_once dolu: işlem zamanı p_once'tan eski girilmiş / girilemedi, en yeniden
--               p_limit kadar; daha = devamı var mı; sinir = son satırın zamanı.
create or replace function public.hizmetler_getir(p_gun integer default 7, p_once timestamptz default null, p_limit integer default 300)
returns jsonb language sql stable set search_path = public as $$
  with ayar as (
    select now() - make_interval(days => greatest(coalesce(p_gun, 7), 0)) as pencere,
           least(greatest(coalesce(p_limit, 300), 1), 2000) as lim
  ), fk as (
    -- istem → faturalanacak kalem sayısı / tümü tekrar mı (hizmet dışı kalemler hariç)
    select k.istem_id, count(*) as n, bool_and(k.tekrar_kaynagi_id is not null) as tekrar
    from istem_kalemleri k left join test_katalog t on t.id = k.test_id
    where not coalesce(t.hizmet_disi, false)
    group by k.istem_id
  ), ist as (
    select i.id, i.fatura_durumu, i.created_at, coalesce(fk.tekrar, false) as tekrar,
           case when i.fatura_durumu = 'girildi' then i.fatura_zamani
                when i.fatura_durumu = 'girilemedi' then (select max(g.created_at) from fatura_gecmisi g where g.istem_id = i.id and g.islem = 'girilemedi')
           end as islem_zamani
    from istemler i left join fk on fk.istem_id = i.id
    where fk.istem_id is not null or not exists (select 1 from istem_kalemleri k where k.istem_id = i.id)
  ), secim as (
    select s.* from (
      select ist.*, row_number() over (order by coalesce(ist.islem_zamani, ist.created_at) desc, ist.id) as sira
      from ist, ayar
      where case when p_once is null
                 then ist.fatura_durumu = 'bekliyor' or coalesce(ist.islem_zamani, ist.created_at) >= ayar.pencere
                 else ist.fatura_durumu <> 'bekliyor' and coalesce(ist.islem_zamani, ist.created_at) < p_once end
    ) s, ayar
    where p_once is null or s.sira <= ayar.lim + 1
  ), kal as (
    select k.istem_id, k.id, k.grup, yz.son_baski, yz.son_kim
    from istem_kalemleri k
    left join test_katalog t on t.id = k.test_id
    left join lateral (select y.created_at as son_baski, y.yazdiran_id as son_kim from yazdirma_kayitlari y
                       where y.kalem_id = k.id and y.baglam = 'hizmetler' order by y.created_at desc limit 1) yz on true
    where k.istem_id in (select id from secim) and not coalesce(t.hizmet_disi, false)
  ), ko as (
    select istem_id, array_agg(id order by id) as kalem_idler, bool_or(son_baski is null) as eksik_baski,
           min(son_baski) as en_eski, max(son_baski) as en_son,
           (array_agg(son_kim order by son_baski desc nulls last))[1] as en_son_kim
    from kal group by istem_id
  ), og as (
    select istem_id, jsonb_object_agg(grup, n) as ozet
    from (select istem_id, grup, count(*) as n from kal group by istem_id, grup) z group by istem_id
  ), dz as (
    select istem_id, alan, max(created_at) as son, (array_agg(duzelten_id order by created_at desc))[1] as kim,
           (array_agg(eski_deger order by created_at))[1] as ilk_eski, array_agg(eski_deger order by created_at) as eskiler
    from istem_duzeltmeleri where istem_id in (select id from secim) group by istem_id, alan
  ), satir as (
    select s.*, ko.kalem_idler, ko.en_son, ko.en_son_kim, og.ozet,
           p.ilk_eski as pat_eski, p.kim as pat_kim, p.son as pat_son, p.eskiler as eski_patlar,
           so.alanlar as sonraki, so.son as sonraki_son, so.kim as sonraki_kim,
           (ko.istem_id is null or ko.eksik_baski) as baskisiz
    from secim s
    left join ko on ko.istem_id = s.id
    left join og on og.istem_id = s.id
    left join dz p on p.istem_id = s.id and p.alan = 'patoloji_no'
    left join lateral (
      -- Son baskıdan (tüm kalemlerin en eski son baskısı) SONRA düzeltilen alanlar
      select array_agg(d.alan order by d.alan) as alanlar, max(d.son) as son,
             (array_agg(d.kim order by d.son desc))[1] as kim
      from dz d where d.istem_id = s.id and ko.en_eski is not null and not ko.eksik_baski and d.son > ko.en_eski
      having count(*) > 0
    ) so on true
  )
  select jsonb_build_object(
    'k', array['istem_id', 'patoloji_no', 'kons_no', 'istem_yapan_id', 'uzman_id', 'created_at', 'toplu_id', 'toplu_sira',
               'fatura_durumu', 'fatura_giren_id', 'fatura_zamani', 'ozet', 'kalem_idler', 'tekrar', 'yazdirilmamis', 'cikti_eski',
               'duzeltme_sonrasi', 'pat_duzeltme', 'eski_patoloji_nolar', 'yazdirma', 'son_geri_alma', 'girilemedi', 'islem_zamani'],
    's', coalesce((
      select jsonb_agg(jsonb_build_array(
               r.id, i.patoloji_no, i.kons_no, i.istem_yapan_id, i.uzman_id, i.created_at, i.toplu_id, i.toplu_sira,
               r.fatura_durumu, i.fatura_giren_id, i.fatura_zamani, coalesce(r.ozet, '{}'::jsonb), coalesce(r.kalem_idler, '{}'), r.tekrar,
               (r.baskisiz or r.sonraki is not null),
               case when r.sonraki && array['patoloji_no', 'blok_no'] then 'numara' when r.sonraki is not null then 'bilgi' end,
               case when r.sonraki is not null then jsonb_build_object('alanlar', to_jsonb(r.sonraki), 'zaman', r.sonraki_son, 'kim_id', r.sonraki_kim) end,
               case when r.pat_eski is not null or r.pat_son is not null then jsonb_build_object('eski', r.pat_eski, 'kim_id', r.pat_kim, 'zaman', r.pat_son) end,
               coalesce(to_jsonb(r.eski_patlar), '[]'::jsonb),
               case when not r.baskisiz and r.sonraki is null and r.en_son is not null then jsonb_build_object('zaman', r.en_son, 'kim_id', r.en_son_kim) end,
               (select jsonb_build_object('zaman', g.created_at, 'kim_id', g.kullanici_id) from fatura_gecmisi g
                 where g.istem_id = r.id and g.islem = 'geri_alindi' order by g.created_at desc limit 1),
               case when r.fatura_durumu = 'girilemedi' then
                 (select jsonb_build_object('zaman', g.created_at, 'kim_id', g.kullanici_id, 'sebep', i.fatura_girilemedi_sebep) from fatura_gecmisi g
                   where g.istem_id = r.id and g.islem = 'girilemedi' order by g.created_at desc limit 1) end,
               r.islem_zamani)
             order by i.created_at desc, i.toplu_sira nulls last, i.id)
      from satir r join istemler i on i.id = r.id
      where p_once is null or r.sira <= (select lim from ayar)), '[]'::jsonb),
    'sayilar', (select jsonb_build_object(
                  'girilmis', count(*) filter (where fatura_durumu = 'girildi'),
                  'girilmis_tekrar', count(*) filter (where fatura_durumu = 'girildi' and tekrar),
                  'girilemedi', count(*) filter (where fatura_durumu = 'girilemedi'),
                  'girilemedi_tekrar', count(*) filter (where fatura_durumu = 'girilemedi' and tekrar)) from ist),
    'daha', case when p_once is null
                 then exists (select 1 from ist, ayar where ist.fatura_durumu <> 'bekliyor' and coalesce(ist.islem_zamani, ist.created_at) < ayar.pencere)
                 else (select count(*) from secim) > (select lim from ayar) end,
    'sinir', case when p_once is null then (select pencere from ayar)
                  else (select min(coalesce(islem_zamani, created_at)) from secim, ayar where secim.sira <= ayar.lim) end
  )
$$;
revoke all on function public.hizmetler_getir(integer, timestamptz, integer) from public, anon;
grant execute on function public.hizmetler_getir(integer, timestamptz, integer) to authenticated;

commit;

notify pgrst, 'reload schema';

select 'kuyruk_getir (yeni imza)' as bilgi, pg_get_function_identity_arguments('public.kuyruk_getir'::regproc) as deger
union all select 'teslim_sayilari', coalesce(to_regprocedure('public.teslim_sayilari()')::text, 'yok')
union all select 'teslim_listesi', coalesce(to_regprocedure('public.teslim_listesi(text,integer,integer)')::text, 'yok')
union all select 'hizmetler_getir', coalesce(to_regprocedure('public.hizmetler_getir(integer,timestamptz,integer)')::text, 'yok')
union all select 'istem_ozellikler', public.istem_ozellikler()::text;
