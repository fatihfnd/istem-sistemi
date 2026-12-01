-- ============================================================
-- fatura_girilemedi_sema.sql — Hizmetler: "Girilemedi" fatura durumu
--
-- Ön koşul: hizmetler_sema.sql, arsiv_yazdirma_sema.sql (fatura_gecmisi),
-- hizmet_disi_adet_sema.sql (istatistik için). İDEMPOTENT.
--
--  1) istemler.fatura_durumu: 'bekliyor' | 'girildi' | 'girilemedi'
--     (fatura_girildi'den doldurulur) + fatura_girilemedi_sebep.
--  2) Senkron: fatura_girildi geriye uyumluluk için KALIR. Eski kod
--     fatura_girildi'yi değiştirirse durum ona uyar; yeni kod durumu
--     değiştirirse fatura_girildi uyar (girildi → true, diğerleri → false).
--     Geçişler: bekliyor → girilemedi, girilemedi → bekliyor (geri al:
--     işaretleyen ya da yönetici). Girilmiş istem doğrudan "girilemedi"
--     yapılamaz (önce Gir geri alınır).
--  3) fatura_gecmisi: 'girilemedi' / 'girilemedi_geri_alindi' + sebep (kim, ne zaman).
--  4) istatistik_fatura(bas, bit): aralıkta açılan faturalanacak istemlerde
--     girildi / girilemedi / bekliyor ve girilemedi oranı (hizmet dışı
--     testlerden oluşan istemler sayılmaz).
-- ============================================================

begin;

do $on$
begin
  if to_regclass('public.fatura_gecmisi') is null then
    raise exception 'fatura_gecmisi yok — önce arsiv_yazdirma_sema.sql';
  end if;
end $on$;

-- 1) Sütunlar + doldurma (satır başı canlı yayın kapalı, sonda tek tam senkron) ----
alter table public.istemler add column if not exists fatura_durumu text;
alter table public.istemler add column if not exists fatura_girilemedi_sebep text;
do $d$
begin
  if exists (select 1 from public.istemler where fatura_durumu is null) then
    perform set_config('istem.canli_sessiz', 'on', true);
    update public.istemler set fatura_durumu = case when fatura_girildi then 'girildi' else 'bekliyor' end
     where fatura_durumu is null;
    perform set_config('istem.canli_sessiz', '', true);
    if to_regprocedure('public.canli_tam_senkron()') is not null then perform public.canli_tam_senkron(); end if;
  end if;
end $d$;
alter table public.istemler alter column fatura_durumu set default 'bekliyor';
alter table public.istemler alter column fatura_durumu set not null;
alter table public.istemler drop constraint if exists istemler_fatura_durumu_chk;
alter table public.istemler add constraint istemler_fatura_durumu_chk check (fatura_durumu in ('bekliyor', 'girildi', 'girilemedi'));
alter table public.istemler drop constraint if exists istemler_fatura_sebep_chk;
alter table public.istemler add constraint istemler_fatura_sebep_chk
  check (fatura_girilemedi_sebep is null or char_length(fatura_girilemedi_sebep) <= 200);
create index if not exists istemler_fatura_durumu_idx on public.istemler (fatura_durumu);
-- Güncelleme izni sütun bazında (yetki_sema.sql: yalnız fatura sütunları) — yeni iki sütun eklenir.
grant update (fatura_durumu, fatura_girilemedi_sebep) on public.istemler to authenticated;

-- 2) fatura_gecmisi: yeni işlemler + sebep ---------------------------------------------
alter table public.fatura_gecmisi add column if not exists sebep text;
alter table public.fatura_gecmisi drop constraint if exists fatura_gecmisi_islem_check;
alter table public.fatura_gecmisi add constraint fatura_gecmisi_islem_check
  check (islem in ('girildi', 'geri_alindi', 'girilemedi', 'girilemedi_geri_alindi'));
create index if not exists fatura_gecmisi_istem_idx on public.fatura_gecmisi (istem_id, created_at desc);

-- 3) Senkron + geçiş kuralları + kayıt --------------------------------------------------
-- (istemler_fatura_kaydi'ndan ÖNCE çalışır — ad sırası; o tetikleyici "girildi /
-- geri alındı" kaydını ve Gir geri alma yetkisini yönetmeye devam eder.)
create or replace function public.istemler_fatura_durum() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ben uuid := public.current_kullanici_id();
  isaretleyen uuid;
begin
  if tg_op = 'INSERT' then
    new.fatura_durumu := case when coalesce(new.fatura_girildi, false) then 'girildi'
                              when new.fatura_durumu = 'girilemedi' then 'girilemedi' else 'bekliyor' end;
    if new.fatura_durumu <> 'girilemedi' then new.fatura_girilemedi_sebep := null; end if;
    return new;
  end if;
  if new.fatura_durumu is distinct from old.fatura_durumu and new.fatura_girildi is not distinct from old.fatura_girildi then
    new.fatura_girildi := new.fatura_durumu = 'girildi';               -- yeni kod durumu değiştirdi
  elsif new.fatura_girildi is distinct from old.fatura_girildi then
    new.fatura_durumu := case when new.fatura_girildi then 'girildi' else 'bekliyor' end;  -- eski kod
  end if;
  if new.fatura_durumu is not distinct from old.fatura_durumu then
    if new.fatura_durumu = 'girilemedi' then
      new.fatura_girilemedi_sebep := coalesce(nullif(btrim(coalesce(new.fatura_girilemedi_sebep, '')), ''), old.fatura_girilemedi_sebep);
    end if;
    return new;
  end if;
  if old.fatura_durumu = 'girildi' and new.fatura_durumu = 'girilemedi' then
    raise exception 'Faturası girilmiş istem "girilemedi" yapılamaz — önce girişi geri alın' using errcode = '22023';
  end if;
  if new.fatura_durumu = 'girilemedi' then
    new.fatura_girilemedi_sebep := left(coalesce(nullif(btrim(coalesce(new.fatura_girilemedi_sebep, '')), ''), 'Süresi geçti'), 200);
    insert into fatura_gecmisi (istem_id, islem, kullanici_id, sebep) values (new.id, 'girilemedi', ben, new.fatura_girilemedi_sebep);
  elsif old.fatura_durumu = 'girilemedi' then
    if new.fatura_durumu = 'bekliyor' then
      select g.kullanici_id into isaretleyen from fatura_gecmisi g
       where g.istem_id = new.id and g.islem = 'girilemedi' order by g.created_at desc limit 1;
      if auth.uid() is not null and not (public.is_admin() or isaretleyen is not distinct from ben) then
        raise exception 'Bu işareti yalnız işaretleyen kişi ya da yönetici geri alabilir' using errcode = '42501';
      end if;
      insert into fatura_gecmisi (istem_id, islem, kullanici_id, sebep) values (new.id, 'girilemedi_geri_alindi', ben, old.fatura_girilemedi_sebep);
    end if;
    new.fatura_girilemedi_sebep := null;
  end if;
  return new;
end $$;
drop trigger if exists istemler_fatura_durum on public.istemler;
create trigger istemler_fatura_durum before insert or update of fatura_girildi, fatura_durumu, fatura_girilemedi_sebep on public.istemler
  for each row execute function public.istemler_fatura_durum();
revoke all on function public.istemler_fatura_durum() from public, anon, authenticated;

-- 4) İstatistik ------------------------------------------------------------------------------
create or replace function public.istatistik_fatura(p_bas date, p_bit date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb;
begin
  if to_regprocedure('public.istatistik_yetkili()') is not null and not public.istatistik_yetkili() then
    raise exception 'İstatistik yetkiniz yok' using errcode = '42501';
  end if;
  with i as (
    select x.id, x.fatura_durumu, x.fatura_girilemedi_sebep
    from istemler x
    where x.created_at >= p_bas::timestamptz and x.created_at < (p_bit + 1)::timestamptz
      and exists (select 1 from istem_kalemleri k left join test_katalog t on t.id = k.test_id
                  where k.istem_id = x.id and not coalesce(t.hizmet_disi, false))
  )
  select jsonb_build_object(
    'toplam', count(*),
    'girildi', count(*) filter (where fatura_durumu = 'girildi'),
    'girilemedi', count(*) filter (where fatura_durumu = 'girilemedi'),
    'bekliyor', count(*) filter (where fatura_durumu = 'bekliyor'),
    'oran', case when count(*) > 0 then round(100.0 * count(*) filter (where fatura_durumu = 'girilemedi') / count(*), 1) end,
    'sebepler', coalesce((select jsonb_agg(jsonb_build_object('sebep', s.sebep, 'n', s.n) order by s.n desc)
                          from (select fatura_girilemedi_sebep as sebep, count(*) as n from i where fatura_durumu = 'girilemedi'
                                group by 1) s), '[]'::jsonb))
    into r from i;
  return r;
end $$;
revoke all on function public.istatistik_fatura(date, date) from public, anon;
grant execute on function public.istatistik_fatura(date, date) to authenticated;

commit;

notify pgrst, 'reload schema';

select fatura_durumu as "fatura durumu", count(*) as istem from public.istemler group by 1 order by 1;
