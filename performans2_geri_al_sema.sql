-- ============================================================
-- performans2_geri_al_sema.sql — performans2_sema.sql'i GERİ ALIR
--
-- kuyruk_getir'i önceki (6 parametreli, adet'li) haline döndürür;
-- teslim_sayilari / teslim_listesi / hizmetler_getir / _teslim_pencere
-- kaldırılır. Yeni istemci bunlar yokken eski yollara düşer (kuyruk_getir
-- eski biçim, Hizmetler tablo okumaları, teslim sayıları satırlardan).
-- İndeksler zararsızdır, kalır. istem_ozellikler iki imzayı da tanır, kalır.
-- ============================================================

begin;

drop function if exists public.kuyruk_getir(integer, integer, integer, uuid[], uuid[], text, integer);

CREATE OR REPLACE FUNCTION public.kuyruk_getir(p_tamamlanan_gun integer DEFAULT 7, p_limit integer DEFAULT 200, p_kesildi_gun integer DEFAULT 7, p_kalem_ids uuid[] DEFAULT NULL::uuid[], p_istem_ids uuid[] DEFAULT NULL::uuid[], p_ara text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with ayar as (
    select case when coalesce(p_tamamlanan_gun, 0) > 0 then now() - make_interval(days => p_tamamlanan_gun) end as sinir,
           now() - make_interval(days => greatest(coalesce(p_kesildi_gun, 7), 0)) as kesildi_sinir,
           nullif(btrim(coalesce(p_ara, '')), '') as ara,
           (p_kalem_ids is not null or p_istem_ids is not null) as kimlikle
  ), q as (
    select '%' || replace(replace(replace(ara, '\', '\\'), '%', '\%'), '_', '\_') || '%' as d,
           '%' || replace(replace(replace(regexp_replace(ara, '\s', '', 'g'), '\', '\\'), '%', '\%'), '_', '\_') || '%' as b
    from ayar where ara is not null
  ), eslesen as (
    select ik.id
    from istem_kalemleri ik join istemler i on i.id = ik.istem_id, q
    where i.patoloji_no ilike q.d or regexp_replace(i.patoloji_no, '\s', '', 'g') ilike q.b
       or i.kons_no ilike q.d or ik.blok_no ilike q.d
    union
    select ik.id
    from istem_duzeltmeleri x join istem_kalemleri ik on ik.istem_id = x.istem_id, q
    where x.alan = 'patoloji_no' and regexp_replace(x.eski_deger, '\s', '', 'g') ilike q.b
  ), tamam as (
    select v.kalem_id
    from istem_liste_v v, ayar
    where not ayar.kimlikle and ayar.ara is null and v.durum = 'tamamlandi'
      and (ayar.sinir is null or v.tamamlandi_at >= ayar.sinir)
    order by v.tamamlandi_at desc nulls last, v.kalem_id
    limit case when coalesce(p_limit, 0) > 0 then p_limit + 1 end
  ), secilen as (
    select v.kalem_id from istem_liste_v v, ayar
    where ayar.kimlikle and (v.kalem_id = any (coalesce(p_kalem_ids, '{}')) or v.istem_id = any (coalesce(p_istem_ids, '{}')))
    union
    select v.kalem_id from istem_liste_v v, ayar
    where not ayar.kimlikle and ayar.ara is null
      and (v.durum in ('bekleyen', 'cihazda')
           or (v.durum = 'tamamlandi' and (v.teslim_bekliyor or v.kesildi_at >= ayar.kesildi_sinir)))
    union
    select t.kalem_id from (select kalem_id from tamam limit case when coalesce(p_limit, 0) > 0 then p_limit end) t
    union
    select e.id from (
      select v.kalem_id as id from istem_liste_v v
      where v.kalem_id in (select id from eslesen)
      order by v.created_at desc, v.kalem_id
      limit least(greatest(coalesce(nullif(p_limit, 0), 300), 1), 1000)
    ) e
  ), satir as (
    select v.* from istem_liste_v v where v.kalem_id in (select kalem_id from secilen)
  )
  select jsonb_build_object(
    'k', array['kalem_id', 'istem_id', 'blok_no', 'test_adi', 'klon', 'kontrol', 'grup', 'test_id', 'patoloji_no', 'kons_no',
               'oncelik', 'durum', 'created_at', 'istem_created_at', 'toplu_id', 'toplu_sira', 'istem_yapan_id', 'uzman_id',
               'cihaz_id', 'tekrar_kaynagi_id', 'kesildi_at', 'kesen_id', 'blok_cikarildi_at', 'blok_cikaran_id', 'teslim_at',
               'teslim_alan_id', 'tamamlandi_at', 'teslim_takipte', 'teslim_bekliyor', 'not_sayisi', 'son_not', 'yazdirmalar',
               'duzeltmeler', 'eski_patoloji_nolar', 'kromojen', 'adet'],
    's', coalesce((
      select jsonb_agg(jsonb_build_array(
               r.kalem_id, r.istem_id, r.blok_no, r.test_adi, r.klon, r.kontrol, r.grup, r.test_id, r.patoloji_no, r.kons_no,
               r.oncelik, r.durum, r.created_at, r.istem_created_at, r.toplu_id, r.toplu_sira, r.istem_yapan_id, r.uzman_id,
               r.cihaz_id, r.tekrar_kaynagi_id, r.kesildi_at, r.kesen_id, r.blok_cikarildi_at, r.blok_cikaran_id, r.teslim_at,
               r.teslim_alan_id, r.tamamlandi_at, r.teslim_takipte, r.teslim_bekliyor, r.not_sayisi, r.son_not, r.yazdirmalar,
               r.duzeltmeler, r.eski_patoloji_nolar, r.kromojen, r.adet)
             order by r.istem_created_at desc, r.toplu_id nulls last, r.toplu_sira nulls last, r.istem_id, r.created_at desc, r.kalem_id)
      from satir r), '[]'::jsonb),
    'daha', coalesce(p_limit, 0) > 0 and (select count(*) from tamam) > p_limit,
    'eski', case when not ayar.kimlikle and ayar.ara is null and ayar.sinir is not null then (
              select count(*) from istem_kalemleri ik
              where ik.durum = 'tamamlandi' and ik.tamamlandi_at < ayar.sinir
                and not (ik.teslim_at is null and ik.tamamlandi_at >= (
                  select coalesce((select (s.deger #>> '{}')::timestamptz from sistem_ayarlari s where s.anahtar = 'teslim_takip_baslangic'),
                                  '-infinity'::timestamptz))))
            end
  )
  from ayar
$function$;

revoke all on function public.kuyruk_getir(integer, integer, integer, uuid[], uuid[], text) from public, anon;
grant execute on function public.kuyruk_getir(integer, integer, integer, uuid[], uuid[], text) to authenticated;

drop function if exists public.hizmetler_getir(integer, timestamptz, integer);
drop function if exists public.teslim_listesi(text, integer, integer);
drop function if exists public.teslim_sayilari();
drop function if exists public._teslim_pencere();

commit;

notify pgrst, 'reload schema';

select 'kuyruk_getir' as bilgi, pg_get_function_identity_arguments('public.kuyruk_getir'::regproc) as deger
union all select 'istem_ozellikler', public.istem_ozellikler()::text;
