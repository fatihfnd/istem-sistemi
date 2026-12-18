-- ============================================================
-- bildirim_kayit_sema.sql — bildirim teşhisi
--
-- Ön koşul: push_sema.sql, duyuru_bildirim_sema.sql,
-- katalog_stok_kromojen_sema.sql (push_istegi), yedek_parca_sema.sql. İDEMPOTENT.
--
--  1) push_gonderim_kayitlari: push-gonder HER cihaza gönderimin sonucunu
--     yazar (gonderildi / reddedildi / suresi_doldu / hata, HTTP kodu).
--     30 gün saklanır (günlük cron). Kişi kendi kayıtlarını, yönetici hepsini okur.
--  2) bildirim_ayarlari: kişisel ayarlar. tamamlandi = "istemim tamamlanınca
--     bildir"; kayıt yoksa uzman / asistanda AÇIK, diğerlerinde kapalı.
--  3) "İstem tamamlandı" bildirimi: bir istemin SON açık kalemi tamamlanınca
--     (istem başına bir kez) isteyene ve adına istenen uzmana — tamamlayan
--     kişi hariç, ayarı açık olanlara (push-gonder: tamamlandi_istem).
--     istem.push_sessiz = 'on' iken gönderilmez.
--  4) push_kullanici_ozet() (yönetici): kullanıcı başına cihaz, son başarılı
--     gönderim, son hata. benim_push_durumum(): kendi cihaz sayım ve süresi
--     dolduğu için silinen son aboneliğimin zamanı ("bildirimler kapandı" şeridi).
--  5) yedek_parca_sema.sql yardımcılarına sabit search_path (advisor).
-- ============================================================

begin;

-- 5) Advisor: sabit search_path
alter function public._xlsx_kacis(text) set search_path = public;
alter function public._xlsx_satir(integer, text[]) set search_path = public;
alter function public._tr(timestamptz) set search_path = public;

-- 1) Gönderim kayıtları
create table if not exists public.push_gonderim_kayitlari (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  kullanici_id uuid references public.kullanicilar(id) on delete cascade,
  abonelik_id  uuid,                 -- abonelik silinse de kayıt kalır
  cihaz        text,                 -- push servisinin alan adı (fcm.googleapis.com, web.push.apple.com …)
  olay         text not null,        -- istem / toplu / duyuru / talep / test / tamamlandi / yedek_hata
  durum        text not null check (durum in ('gonderildi', 'reddedildi', 'suresi_doldu', 'hata')),
  http_kod     integer,
  hata         text
);
create index if not exists push_gonderim_kayitlari_kisi_idx on public.push_gonderim_kayitlari (kullanici_id, created_at desc);
create index if not exists push_gonderim_kayitlari_zaman_idx on public.push_gonderim_kayitlari (created_at);
alter table public.push_gonderim_kayitlari enable row level security;
drop policy if exists push_gonderim_kayitlari_select on public.push_gonderim_kayitlari;
create policy push_gonderim_kayitlari_select on public.push_gonderim_kayitlari for select to authenticated
  using (kullanici_id = (select public.current_kullanici_id()) or (select public.is_admin()));
revoke insert, update, delete on public.push_gonderim_kayitlari from anon, authenticated;
grant select on public.push_gonderim_kayitlari to authenticated;

select cron.schedule('push-kayit-temizle', '17 3 * * *',
  $c$ delete from public.push_gonderim_kayitlari where created_at < now() - interval '30 days'; $c$);

-- 2) Kişisel bildirim ayarları
create table if not exists public.bildirim_ayarlari (
  kullanici_id uuid primary key references public.kullanicilar(id) on delete cascade,
  tamamlandi   boolean not null,
  updated_at   timestamptz not null default now()
);
alter table public.bildirim_ayarlari enable row level security;
drop policy if exists bildirim_ayarlari_kendi on public.bildirim_ayarlari;
create policy bildirim_ayarlari_kendi on public.bildirim_ayarlari for all to authenticated
  using (kullanici_id = (select public.current_kullanici_id()))
  with check (kullanici_id = (select public.current_kullanici_id()));
grant select, insert, update, delete on public.bildirim_ayarlari to authenticated;

-- Etkin değer (kayıt yoksa role göre varsayılan)
create or replace function public.tamamlandi_bildirimi_acik(p_kullanici uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select a.tamamlandi from bildirim_ayarlari a where a.kullanici_id = p_kullanici),
                  (select u.rol in ('uzman', 'asistan') from kullanicilar u where u.id = p_kullanici), false)
$$;
revoke all on function public.tamamlandi_bildirimi_acik(uuid) from public, anon;
grant execute on function public.tamamlandi_bildirimi_acik(uuid) to authenticated;

-- 3) İstem tamamlandı bildirimi — istem başına bir kez
create table if not exists public.istem_tamamlandi_bildirim (
  istem_id   uuid primary key references public.istemler(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.istem_tamamlandi_bildirim enable row level security;
revoke all on public.istem_tamamlandi_bildirim from anon, authenticated;

create or replace function public.istem_tamamlandi_tetikle() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('istem.push_sessiz', true), '') = 'on' then return null; end if;
  if new.durum <> 'tamamlandi' or old.durum = 'tamamlandi' then return null; end if;
  if exists (select 1 from istem_kalemleri k where k.istem_id = new.istem_id and k.durum in ('bekleyen', 'cihazda')) then return null; end if;
  insert into istem_tamamlandi_bildirim (istem_id) values (new.istem_id) on conflict do nothing;
  if found then
    perform public.push_istegi(jsonb_build_object('tamamlandi_istem', new.istem_id, 'yapan', public.current_kullanici_id()));
  end if;
  return null;
end $$;
revoke all on function public.istem_tamamlandi_tetikle() from public, anon, authenticated;
drop trigger if exists istem_kalemleri_tamamlandi_bildir on public.istem_kalemleri;
create trigger istem_kalemleri_tamamlandi_bildir after update of durum on public.istem_kalemleri
  for each row execute function public.istem_tamamlandi_tetikle();

-- 4) Özetler
create or replace function public.push_kullanici_ozet()
returns table (kullanici_id uuid, cihaz int, son_basarili timestamptz, son_hata_zaman timestamptz, son_hata text)
language sql stable security definer set search_path = public as $$
  select u.id,
         (select count(*)::int from push_abonelikleri a where a.kullanici_id = u.id),
         (select max(k.created_at) from push_gonderim_kayitlari k where k.kullanici_id = u.id and k.durum = 'gonderildi'),
         h.created_at, h.metin
  from kullanicilar u
  left join lateral (select k.created_at, k.durum || coalesce(' (' || k.http_kod || ')', '') || coalesce(': ' || k.hata, '') || ' · ' || coalesce(k.cihaz, '') as metin
                     from push_gonderim_kayitlari k where k.kullanici_id = u.id and k.durum <> 'gonderildi'
                     order by k.created_at desc limit 1) h on true
  where public.is_admin()
$$;
revoke all on function public.push_kullanici_ozet() from public, anon;
grant execute on function public.push_kullanici_ozet() to authenticated;

create or replace function public.benim_push_durumum() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cihaz', (select count(*) from push_abonelikleri a where a.kullanici_id = public.current_kullanici_id()),
    'son_suresi_dolan', (select max(k.created_at) from push_gonderim_kayitlari k
                         where k.kullanici_id = public.current_kullanici_id() and k.durum = 'suresi_doldu'))
$$;
revoke all on function public.benim_push_durumum() from public, anon;
grant execute on function public.benim_push_durumum() to authenticated;

commit;

notify pgrst, 'reload schema';

-- Doğrulama:
--   select jobname, schedule from cron.job where jobname = 'push-kayit-temizle';
--   select * from public.push_kullanici_ozet();   -- yönetici oturumuyla
