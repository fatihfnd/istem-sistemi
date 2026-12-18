-- ============================================================
-- yedek_parca_sema.sql — günlük yedeğin biçimlendirmesi veritabanında
--
-- Ön koşul: yedek_kayit_sema.sql. İDEMPOTENT.
--
-- Neden (2026-12-18): Edge Function'da istek başına CPU süresi ~2 sn.
-- CSV / xlsx satırlarını JS'te biçimlendirmek (tarih, ad eşleme, XML kaçış)
-- bu sınırı aşıyordu ("CPU Time exceeded"). Artık:
--  - yedek_csv_parca(tablo, ofs, lim, baslik): tablonun bir sayfası hazır CSV
--    metni (tüm sütunlar; kullanicilar'dan PIN / kimlik / e-posta yok).
--  - yedek_xlsx_parca(sayfa, sinir, ofs, lim): okunabilir Excel sayfasının
--    bir dilimi hazır <row> XML'i (adlar, Türkiye saati, etiketler).
--  - yedek_ozet(sinir): e-posta özeti sayıları.
-- Edge Function yalnız sıkıştırır, yükler ve gönderir. Üçü de YALNIZ
-- service_role'e açık.
-- ============================================================

begin;

create or replace function public.yedek_csv_parca(p_tablo text, p_ofs integer, p_lim integer, p_baslik boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  sira text; ic text; r jsonb;
begin
  case p_tablo
    when 'istemler', 'istem_kalemleri', 'istem_log', 'istem_notlari', 'istem_duzeltmeleri', 'fatura_gecmisi',
         'yazdirma_kayitlari', 'test_katalog_log', 'stok_hareketleri' then sira := 'created_at, id';
    when 'test_katalog' then sira := 'grup, id';
    when 'test_gruplari' then sira := 'kod';
    when 'cihazlar', 'kullanicilar' then sira := 'id';
    else raise exception 'yedek_csv_parca: izin verilmeyen tablo %', p_tablo;
  end case;
  if to_regclass('public.' || p_tablo) is null then return null; end if;
  ic := case when p_tablo = 'kullanicilar'
             then 'select id, ad_soyad, kisaltma, rol, ekip, aktif, is_admin, created_at from public.kullanicilar'
             else format('select * from public.%I', p_tablo) end;
  execute format($f$
    with z as (
      select to_json(s) j, row_number() over (order by %1$s) n
      from (%2$s) s order by %1$s offset %3$s limit %4$s
    )
    select jsonb_build_object(
      'n', (select count(*) from z),
      'b', case when %5$L then (select string_agg(k, ',' order by o) from (select j from z order by n limit 1) f, json_each_text(f.j) with ordinality e(k, v, o)) end,
      's', (select string_agg(
              (select string_agg(case when e.v is null then ''
                                      when e.v ~ '[",;\r\n]' then '"' || replace(e.v, '"', '""') || '"'
                                      else e.v end, ',' order by e.o)
               from json_each_text(z.j) with ordinality e(k, v, o)), E'\r\n' order by z.n) from z))
  $f$, sira, ic, greatest(p_ofs, 0), least(greatest(p_lim, 1), 50000), p_baslik) into r;
  return r;
end $$;

-- XML yardımcıları
create or replace function public._xlsx_kacis(v text) returns text language sql immutable as $$
  select replace(replace(replace(replace(regexp_replace(v, '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;
create or replace function public._xlsx_satir(r integer, h text[]) returns text language sql immutable as $$
  select '<row r="' || r || '">' || coalesce(string_agg(
           case when x.v is null or x.v = '' then ''
                when x.v ~ '^(0|[1-9][0-9]{0,8})$' then '<c r="' || chr(64 + x.i::int) || r || '"><v>' || x.v || '</v></c>'
                else '<c r="' || chr(64 + x.i::int) || r || '" t="inlineStr"><is><t xml:space="preserve">' || public._xlsx_kacis(left(x.v, 32000)) || '</t></is></c>' end,
           '' order by x.i), '') || '</row>'
  from unnest(h) with ordinality x(v, i)
$$;
create or replace function public._tr(t timestamptz) returns text language sql stable as $$
  select to_char(t at time zone 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI')
$$;

create or replace function public.yedek_xlsx_parca(p_sayfa text, p_sinir timestamptz, p_ofs integer, p_lim integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  lim int := least(greatest(p_lim, 1), 20000);
  ofs int := greatest(p_ofs, 0);
  r jsonb;
begin
  if p_sayfa = 'istemler' then
    select jsonb_build_object('n', count(*), 's', coalesce(string_agg(public._xlsx_satir((rn + 1)::int, h), '' order by rn), '')) into r
    from (
      select row_number() over (order by i.created_at desc, i.id) rn, array[
        i.patoloji_no, i.kons_no, ui.ad_soyad, uu.ad_soyad,
        case i.oncelik when 'rutin' then 'Rutin' when 'acil' then 'Acil' when 'stat' then 'Çok Acil' else i.oncelik end,
        coalesce((select string_agg(replace(replace(n.metin, 'STAT olarak düzeltildi', 'Çok Acil olarak düzeltildi'), 'Öncelik STAT →', 'Öncelik Çok Acil →')
                                    || ' (' || coalesce(un.ad_soyad, '—') || ', ' || public._tr(n.created_at) || ')', ' | ' order by n.created_at desc)
                  from istem_notlari n left join kullanicilar un on un.id = n.yazan_id where n.istem_id = i.id), i.not_metni),
        public._tr(i.created_at),
        ks.n::text,
        case when ks.n > 0 and ks.tekrar = ks.n then 'Evet' end,
        case i.fatura_durumu when 'bekliyor' then 'Bekliyor' when 'girildi' then 'Girildi' when 'girilemedi' then 'Girilemedi' end,
        case when i.fatura_durumu = 'girilemedi' then coalesce(i.fatura_girilemedi_sebep, 'Süresi geçti') end,
        uf.ad_soyad, public._tr(i.fatura_zamani)] h
      from istemler i
      left join kullanicilar ui on ui.id = i.istem_yapan_id
      left join kullanicilar uu on uu.id = i.uzman_id
      left join kullanicilar uf on uf.id = i.fatura_giren_id
      left join lateral (select count(*) n, count(*) filter (where k.tekrar_kaynagi_id is not null) tekrar from istem_kalemleri k where k.istem_id = i.id) ks on true
      where i.created_at >= p_sinir
      order by i.created_at desc, i.id offset ofs limit lim) x;

  elsif p_sayfa = 'kalemler' then
    select jsonb_build_object('n', count(*), 's', coalesce(string_agg(public._xlsx_satir((rn + 1)::int, h), '' order by rn), '')) into r
    from (
      select row_number() over (order by k.created_at desc, k.id) rn, array[
        i.patoloji_no, i.kons_no, k.blok_no, coalesce(t.ad, k.ozel_test), t.klon,
        case k.kromojen when 'kirmizi' then 'Kırmızı' when 'dab' then 'DAB' end,
        k.adet::text, coalesce(g.ad, 'Diğer'), ui.ad_soyad, uu.ad_soyad, public._tr(k.created_at),
        case i.oncelik when 'rutin' then 'Rutin' when 'acil' then 'Acil' when 'stat' then 'Çok Acil' else i.oncelik end,
        case k.durum when 'bekleyen' then 'Bekleyen' when 'cihazda' then 'İşlemde' when 'tamamlandi' then 'Tamamlandı' when 'iptal' then 'İptal' else k.durum end,
        case when k.teslim_at is not null then coalesce(ut.ad_soyad, '(silinmiş kullanıcı)') end, public._tr(k.teslim_at),
        case when k.tekrar_kaynagi_id is not null then 'Evet' end,
        (select string_agg(n.metin || ' (' || coalesce(un.ad_soyad, '—') || ', ' || public._tr(n.created_at) || ')', ' | ' order by n.created_at desc)
           from istem_notlari n left join kullanicilar un on un.id = n.yazan_id where n.istem_id = k.istem_id),
        k.kalite_notu, c.ad,
        (select coalesce(ki.patoloji_no, '?') || ' · ' || coalesce(kk.blok_no, '—') || ' · ' || coalesce(kt.ad, kk.ozel_test, '')
           from istem_kalemleri kk left join istemler ki on ki.id = kk.istem_id left join test_katalog kt on kt.id = kk.test_id where kk.id = k.tekrar_kaynagi_id),
        public._tr(k.updated_at),
        (select string_agg(case d.alan when 'patoloji_no' then 'Patoloji no' when 'kons_no' then 'Konsültasyon no' when 'blok_no' then 'Blok'
                                       when 'test' then 'Test' when 'uzman' then 'Uzman adına' when 'oncelik' then 'Öncelik' when 'kromojen' then 'Kromojen' else d.alan end
                           || ': ' || coalesce(d.eski, '—') || ' → ' ||
                           coalesce(case d.alan when 'patoloji_no' then i.patoloji_no when 'kons_no' then i.kons_no when 'blok_no' then k.blok_no
                                                when 'test' then coalesce(t.ad, k.ozel_test) when 'uzman' then uu.ad_soyad when 'oncelik' then i.oncelik
                                                when 'kromojen' then k.kromojen end, '—'), '; ')
           from (select distinct on (x.alan) x.alan, x.eski_deger eski from istem_duzeltmeleri x
                 where x.istem_id = k.istem_id and (x.kalem_id is null or x.kalem_id = k.id) order by x.alan, x.created_at) d),
        y.n::text, public._tr(y.son)] h
      from istem_kalemleri k
      left join istemler i on i.id = k.istem_id
      left join test_katalog t on t.id = k.test_id
      left join test_gruplari g on g.kod = k.grup
      left join kullanicilar ui on ui.id = i.istem_yapan_id
      left join kullanicilar uu on uu.id = i.uzman_id
      left join kullanicilar ut on ut.id = k.teslim_alan_id
      left join cihazlar c on c.id = k.cihaz_id
      left join lateral (select count(*) n, max(yk.created_at) son from yazdirma_kayitlari yk where yk.kalem_id = k.id) y on true
      where k.created_at >= p_sinir
      order by k.created_at desc, k.id offset ofs limit lim) x;

  elsif p_sayfa = 'log' then
    select jsonb_build_object('n', count(*), 's', coalesce(string_agg(public._xlsx_satir((rn + 1)::int, h), '' order by rn), '')) into r
    from (
      select row_number() over (order by l.created_at desc, l.id) rn, array[
        public._tr(l.created_at), coalesce(i.patoloji_no, '(silinmiş kalem)'), k.blok_no, coalesce(t.ad, k.ozel_test),
        coalesce(case l.eski_durum when 'bekleyen' then 'Bekleyen' when 'cihazda' then 'İşlemde' when 'tamamlandi' then 'Tamamlandı' when 'iptal' then 'İptal'
                   when 'teslim_alindi' then 'Teslim alındı' when 'teslim_geri_alindi' then 'Teslim geri alındı' else l.eski_durum end, '—'),
        case l.yeni_durum when 'bekleyen' then 'Bekleyen' when 'cihazda' then 'İşlemde' when 'tamamlandi' then 'Tamamlandı' when 'iptal' then 'İptal'
          when 'teslim_alindi' then 'Teslim alındı' when 'teslim_geri_alindi' then 'Teslim geri alındı' else l.yeni_durum end,
        u.ad_soyad] h
      from istem_log l
      left join istem_kalemleri k on k.id = l.istem_kalem_id
      left join istemler i on i.id = k.istem_id
      left join test_katalog t on t.id = k.test_id
      left join kullanicilar u on u.id = l.degistiren_id
      where l.created_at >= p_sinir
      order by l.created_at desc, l.id offset ofs limit lim) x;

  elsif p_sayfa = 'duzeltmeler' then
    select jsonb_build_object('n', count(*), 's', coalesce(string_agg(public._xlsx_satir((rn + 1)::int, h), '' order by rn), '')) into r
    from (
      select row_number() over (order by d.created_at desc, d.id) rn, array[
        public._tr(d.created_at), coalesce(i.patoloji_no, '(silinmiş istem)'),
        case d.alan when 'patoloji_no' then 'Patoloji no' when 'kons_no' then 'Konsültasyon no' when 'blok_no' then 'Blok' when 'test' then 'Test'
                    when 'uzman' then 'Uzman adına' when 'oncelik' then 'Öncelik' when 'kromojen' then 'Kromojen' else d.alan end,
        coalesce(d.eski_deger, '—'), coalesce(d.yeni_deger, '—'),
        case when d.kalem_id is not null then coalesce(coalesce(k.blok_no, '—') || ' · ' || coalesce(t.ad, k.ozel_test, ''), '(silinmiş kalem)') end,
        u.ad_soyad] h
      from istem_duzeltmeleri d
      left join istemler i on i.id = d.istem_id
      left join istem_kalemleri k on k.id = d.kalem_id
      left join test_katalog t on t.id = k.test_id
      left join kullanicilar u on u.id = d.duzelten_id
      where d.created_at >= p_sinir
      order by d.created_at desc, d.id offset ofs limit lim) x;
  else
    raise exception 'yedek_xlsx_parca: bilinmeyen sayfa %', p_sayfa;
  end if;
  return r;
end $$;

create or replace function public.yedek_ozet(p_sinir timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'istem', (select count(*) from istemler),
    'kalem', (select count(*) from istem_kalemleri),
    'log', (select count(*) from istem_log),
    'not', (select count(*) from istem_notlari),
    'durum', (select jsonb_object_agg(durum, n) from (select durum, count(*) n from istem_kalemleri group by durum) d),
    'teslim_bekleyen', (select count(*) from istem_kalemleri where durum = 'tamamlandi' and teslim_at is null),
    'x_istem', (select count(*) from istemler where created_at >= p_sinir),
    'x_kalem', (select count(*) from istem_kalemleri where created_at >= p_sinir),
    'x_log', (select count(*) from istem_log where created_at >= p_sinir),
    'x_duzeltme', (select count(*) from istem_duzeltmeleri where created_at >= p_sinir))
$$;

revoke all on function public.yedek_csv_parca(text, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.yedek_xlsx_parca(text, timestamptz, integer, integer) from public, anon, authenticated;
revoke all on function public.yedek_ozet(timestamptz) from public, anon, authenticated;
grant execute on function public.yedek_csv_parca(text, integer, integer, boolean) to service_role;
grant execute on function public.yedek_xlsx_parca(text, timestamptz, integer, integer) to service_role;
grant execute on function public.yedek_ozet(timestamptz) to service_role;

commit;

notify pgrst, 'reload schema';
