-- ============================================================
-- hizmet_disi_adet_sema.sql — hizmet/faturalama dışı test + kalem adedi
--
-- Ön koşul: katalog_stok_kromojen_sema.sql, katalog_yeni_sema.sql. İDEMPOTENT.
--
--  1) test_katalog.hizmet_disi (varsayılan false): bu testin kalemleri
--     Hizmetler'de görünmez / sayılmaz (iş akışında normal test).
--     test_katalog.adet_sorulur (varsayılan false): İstek Ver'de adet kutusu.
--  2) istem_kalemleri.adet (1–20, varsayılan 1). Kalem sayısı değişmez; lam
--     sayısı = adet toplamı. "Tekrar İste" kaynağın adetini taşır.
--  3) "Polilizinli boş kesit" (Yeni Kesit, hizmet dışı, adet sorulur) — benzer
--     ad / eş adlı test varsa eklenmez, sonuç tablosunda gösterilir.
--  4) Görünümler, kuyruk RPC'si, toplu istem: adet (sona eklenir).
--     İstatistik özeti: "lam" (adet toplamı). Katalog izi: iki yeni alan.
-- ============================================================

begin;

do $on$
begin
  if to_regclass('public.test_katalog') is null or to_regprocedure('public.test_anahtar(text)') is null then
    raise exception 'test_katalog / test_anahtar yok — önce yetki_katalog_sema.sql';
  end if;
end $on$;

-- 1) Sütunlar ---------------------------------------------------------------
alter table public.test_katalog add column if not exists hizmet_disi boolean not null default false;
alter table public.test_katalog add column if not exists adet_sorulur boolean not null default false;
alter table public.istem_kalemleri add column if not exists adet integer not null default 1;
alter table public.istem_kalemleri drop constraint if exists istem_kalemleri_adet_chk;
alter table public.istem_kalemleri add constraint istem_kalemleri_adet_chk check (adet between 1 and 20);

-- 2) "Tekrar İste" kaynağın adetini taşır --------------------------------------
create or replace function public.istem_kalemleri_adet_tekrar() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.tekrar_kaynagi_id is not null and new.adet = 1 then
    select coalesce(k.adet, 1) into new.adet from istem_kalemleri k where k.id = new.tekrar_kaynagi_id;
    new.adet := coalesce(new.adet, 1);
  end if;
  return new;
end $$;
drop trigger if exists istem_kalemleri_adet_tekrar on public.istem_kalemleri;
create trigger istem_kalemleri_adet_tekrar before insert on public.istem_kalemleri
  for each row execute function public.istem_kalemleri_adet_tekrar();
revoke all on function public.istem_kalemleri_adet_tekrar() from public, anon, authenticated;

-- 3) Katalog izi: hizmet dışı / adet sorulur değişiklikleri de yazılır -------------
create or replace function public.test_katalog_iz() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ben uuid := public.current_kullanici_id();
begin
  if tg_op = 'INSERT' then
    insert into test_katalog_log (test_id, alan, eski, yeni, degistiren_id) values (new.id, 'eklendi', null, new.ad, ben);
    return null;
  end if;
  insert into test_katalog_log (test_id, alan, eski, yeni, degistiren_id)
  select new.id, x.alan, x.eski, x.yeni, ben
  from (values
    ('ad', old.ad, new.ad),
    ('klon', old.klon, new.klon),
    ('kontrol', old.kontrol, new.kontrol),
    ('aciklama', old.aciklama, new.aciklama),
    ('es_adlar', nullif(array_to_string(old.es_adlar, ', '), ''), nullif(array_to_string(new.es_adlar, ', '), '')),
    ('aktif', case when old.aktif then 'Aktif' else 'Gizli' end, case when new.aktif then 'Aktif' else 'Gizli' end),
    ('grup', old.grup, new.grup),
    ('stok', case when old.stok = 'yok' then 'Stokta yok' else 'Var' end || coalesce(' — ' || old.stok_aciklama, ''),
             case when new.stok = 'yok' then 'Stokta yok' else 'Var' end || coalesce(' — ' || new.stok_aciklama, '')),
    ('hizmet_disi', case when old.hizmet_disi then 'Hizmet dışı' else 'Faturalanır' end, case when new.hizmet_disi then 'Hizmet dışı' else 'Faturalanır' end),
    ('adet_sorulur', case when old.adet_sorulur then 'Adet sorulur' else 'Adet sorulmaz' end, case when new.adet_sorulur then 'Adet sorulur' else 'Adet sorulmaz' end)
  ) as x(alan, eski, yeni)
  where x.eski is distinct from x.yeni;
  return null;
end $$;

-- 4) Görünümler, kuyruk RPC'si, toplu istem, istatistik özeti: adet ------------------
do $gor$
declare
  v text;
  tanim text;
begin
  foreach v in array array['istem_kuyruk_v', 'istem_liste_v'] loop
    if to_regclass('public.' || v) is null then continue; end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = v and column_name = 'adet') then
      continue;
    end if;
    tanim := pg_get_viewdef(('public.' || v)::regclass);
    if (select count(*) from regexp_matches(tanim, E'\n   FROM ', 'g')) <> 1 then
      raise exception '% görünümünün tanımı beklenen biçimde değil — adet eklenemedi', v;
    end if;
    tanim := regexp_replace(tanim, E'\n   FROM ', E',\n    ik.adet\n   FROM ');
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v, rtrim(tanim, ';'));
  end loop;
end $gor$;

do $yama$
declare
  f regprocedure;
  src text;
begin
  f := to_regprocedure('public.kuyruk_getir(integer,integer,integer,uuid[],uuid[],text)');
  if f is not null then
    src := pg_get_functiondef(f);
    if position('''adet''' in src) = 0 then
      src := replace(src, '''eski_patoloji_nolar'', ''kromojen''],', '''eski_patoloji_nolar'', ''kromojen'', ''adet''],');
      src := replace(src, 'r.eski_patoloji_nolar, r.kromojen)', 'r.eski_patoloji_nolar, r.kromojen, r.adet)');
      if position('''adet''' in src) = 0 or position('r.adet)' in src) = 0 then
        raise exception 'kuyruk_getir beklenen biçimde değil — adet eklenemedi';
      end if;
      execute src;
    end if;
  end if;

  f := to_regprocedure('public.toplu_istem_olustur(jsonb)');
  if f is not null then
    src := pg_get_functiondef(f);
    if position('adet' in src) = 0 then
      src := replace(src, 'insert into istem_kalemleri (istem_id, blok_no, test_id, ozel_test, grup, kromojen)',
                          'insert into istem_kalemleri (istem_id, blok_no, test_id, ozel_test, grup, kromojen, adet)');
      src := replace(src, 'coalesce(nullif(t.value->>''kromojen'', ''''), ''dab'')',
                          'coalesce(nullif(t.value->>''kromojen'', ''''), ''dab''), greatest(1, least(20, coalesce(nullif(t.value->>''adet'', '''')::int, 1)))');
      if (select count(*) from regexp_matches(src, 'adet', 'g')) < 2 then
        raise exception 'toplu_istem_olustur beklenen biçimde değil — adet eklenemedi';
      end if;
      execute src;
    end if;
  end if;

  f := to_regprocedure('public._ist_ozet(timestamptz,timestamptz)');
  if f is not null then
    src := pg_get_functiondef(f);
    if position('''lam''' in src) = 0 then
      src := replace(src, '''kirmizi'', (select count(*) from k where k.kromojen = ''kirmizi''),',
                          '''kirmizi'', (select count(*) from k where k.kromojen = ''kirmizi''),' || chr(10)
                          || '    ''lam'', (select coalesce(sum(ik.adet), 0) from istem_kalemleri ik where ik.id in (select k.id from k)),');
      if position('''lam''' in src) = 0 then
        raise exception '_ist_ozet beklenen biçimde değil — lam eklenemedi';
      end if;
      execute src;
    end if;
  end if;
end $yama$;

-- 5) Polilizinli boş kesit ------------------------------------------------------------------
create temp table if not exists _hizmet_disi_sonuc (bilgi text, deger text);
do $pl$
declare
  adlar text[] := array['Polilizinli boş kesit', 'Lizinli boş kesit', 'Poli-L-lizinli lam', 'Boş lam'];
  benzer text;
begin
  select string_agg(format('%s (%s%s)', t.ad, t.grup, case when t.aktif then '' else ', gizli' end), '; ')
    into benzer
  from test_katalog t
  where t.birlesti_id is null
    and exists (select 1 from unnest(array[t.ad] || t.es_adlar) x, unnest(adlar) a
                where public.test_anahtar(x) = public.test_anahtar(a));
  if exists (select 1 from test_katalog where ad = adlar[1] and grup = 'kesit' and hizmet_disi) then
    insert into _hizmet_disi_sonuc values ('Polilizinli boş kesit', 'zaten var');
    return;
  end if;
  if benzer is not null then
    insert into _hizmet_disi_sonuc values ('Polilizinli boş kesit', 'EKLENMEDİ — benzer test var: ' || benzer);
    return;
  end if;
  if not exists (select 1 from test_gruplari where kod = 'kesit') then
    insert into _hizmet_disi_sonuc values ('Polilizinli boş kesit', 'EKLENMEDİ — "kesit" grubu yok');
    return;
  end if;
  insert into test_katalog (grup, ad, es_adlar, sira, hizmet_disi, adet_sorulur)
  values ('kesit', adlar[1], adlar[2:4], coalesce((select max(sira) from test_katalog where grup = 'kesit'), 0) + 10, true, true);
  insert into _hizmet_disi_sonuc values ('Polilizinli boş kesit', 'eklendi (Yeni Kesit, hizmet dışı, adet sorulur)');
end $pl$;

commit;

notify pgrst, 'reload schema';

select bilgi, deger from _hizmet_disi_sonuc
union all select 'Hizmet dışı testler', coalesce(string_agg(ad, ', '), '—') from public.test_katalog where hizmet_disi
union all select 'Adet sorulan testler', coalesce(string_agg(ad, ', '), '—') from public.test_katalog where adet_sorulur
union all select 'Görünümlerde adet', string_agg(table_name, ', ') from information_schema.columns
  where table_schema = 'public' and table_name in ('istem_kuyruk_v', 'istem_liste_v') and column_name = 'adet';
