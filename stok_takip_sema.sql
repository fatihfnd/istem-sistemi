-- ============================================================
-- stok_takip_sema.sql — İHK stok takibi (sade; depodaki stok, mL)
--
-- Ön koşul: katalog_stok_kromojen_sema.sql (stok / katalog_stok /
-- push_istegi), duyuru_bildirim_sema.sql (istem.duyuru_otomatik),
-- hizmet_disi_adet_sema.sql (istem_kalemleri.adet). İDEMPOTENT.
--
--  1) test_katalog: stok_takibi, test_basi_ml, stok_uyari_yuzde (20),
--     stok_ml (kalan), stok_son_giris_ml (yüzdenin tabanı), skt,
--     stok_uyari_verildi (aynı test için tekrar uyarı kilidi).
--  2) stok_hareketleri: giris / tuketim / iade / duzeltme (mL; eksik_ml =
--     stok yetmediği için düşülemeyen tüketim). Herkes okur; yazma yalnız
--     fonksiyonlarla.
--  3) Düşüm tetikleyicisi: kalem bekleyen → cihazda: adet × test_basi_ml
--     düşülür (0'ın altına inmez, eksik kaydedilir); cihazda → bekleyen ya da
--     cihazdaki kalem silinince bu kalemden düşülen geri eklenir. Takip
--     kapalıysa, test_basi_ml ya da stok girilmemişse dokunulmaz.
--  4) Eşik: kalan ≤ son giriş × yüzde → "önemli" (uyarı) duyuru + yalnız immün
--     ekibine bildirim (push-gonder stok_azaldi); genel duyuru bildirimi
--     bastırılır. Her düşüm/iadede yalnız stok_ml değiştiği için canlı yayın
--     (istemcilerde katalog yeniden okuması) o güncellemede bastırılır. Tekrar uyarı ancak yeni girişten sonra. Kalan 0 → mevcut
--     "stokta yok" akışı (kritik duyuru); stok eklenince mevcut "Geldi" akışı.
--  5) stok_ekle / stok_duzelt / stok_ayar (yönetici + immün ekibi:
--     stok_yonetebilir()), stok_ozet (herkes), stok_aylik, stok_ihtiyac_90.
-- ============================================================

begin;

-- 1) Sütunlar
alter table public.test_katalog add column if not exists stok_takibi boolean not null default false;
alter table public.test_katalog add column if not exists test_basi_ml numeric(10,4);
alter table public.test_katalog add column if not exists stok_uyari_yuzde integer not null default 20;
alter table public.test_katalog add column if not exists stok_ml numeric(12,3);
alter table public.test_katalog add column if not exists stok_son_giris_ml numeric(12,3);
alter table public.test_katalog add column if not exists skt date;
alter table public.test_katalog add column if not exists stok_uyari_verildi boolean not null default false;
alter table public.test_katalog drop constraint if exists test_katalog_stok_takip_chk;
alter table public.test_katalog add constraint test_katalog_stok_takip_chk check (
  (test_basi_ml is null or test_basi_ml > 0) and stok_uyari_yuzde between 1 and 90 and (stok_ml is null or stok_ml >= 0));

-- 2) Hareketler
create table if not exists public.stok_hareketleri (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  test_id    uuid not null references public.test_katalog(id) on delete cascade,
  tur        text not null check (tur in ('giris', 'tuketim', 'iade', 'duzeltme')),
  ml         numeric(12,3) not null,          -- stoka etkisi (giriş +, tüketim −, iade +, düzeltme ±)
  eksik_ml   numeric(12,3) not null default 0, -- düşülemeyen tüketim (stok yetmedi)
  kalan_ml   numeric(12,3),                    -- hareketten sonra kalan
  kalem_id   uuid,                             -- tüketim / iade: hangi kalem (FK yok: kalem silinse de iz kalır)
  adet       integer,                          -- tüketim / iade: test (lam) sayısı
  yapan_id   uuid references public.kullanicilar(id) on delete set null,
  skt        date,
  notu       text check (notu is null or length(notu) <= 300)
);
alter table public.stok_hareketleri add column if not exists adet integer;
create index if not exists stok_hareketleri_test_idx on public.stok_hareketleri (test_id, created_at desc);
create index if not exists stok_hareketleri_kalem_idx on public.stok_hareketleri (kalem_id) where kalem_id is not null;
create index if not exists stok_hareketleri_zaman_idx on public.stok_hareketleri (created_at);
alter table public.stok_hareketleri enable row level security;
drop policy if exists stok_hareketleri_select on public.stok_hareketleri;
create policy stok_hareketleri_select on public.stok_hareketleri for select to authenticated using (true);
revoke insert, update, delete on public.stok_hareketleri from anon, authenticated;
grant select on public.stok_hareketleri to authenticated;

-- Yetki: yönetici + immün ekibi
create or replace function public.stok_yonetebilir() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select u.is_admin or coalesce(u.ekip = 'immun', false)
                   from kullanicilar u where u.auth_user_id = auth.uid() and u.aktif limit 1), false)
$$;
revoke all on function public.stok_yonetebilir() from public, anon;
grant execute on function public.stok_yonetebilir() to authenticated;

-- Eşik / tükenme denetimi (tüketim ve düzeltmeden sonra)
create or replace function public._stok_kontrol(p_test uuid, p_ben uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k test_katalog%rowtype;
  v uuid;
  n int;
begin
  select * into k from test_katalog where id = p_test for update;
  if k.id is null or not k.stok_takibi or k.stok_ml is null then return; end if;
  if k.stok_ml <= 0 then
    if k.stok <> 'yok' then -- mevcut "stokta yok" akışı (kritik duyuru → herkese bildirim)
      insert into duyurular (baslik, metin, onem, test_id, yazan_id)
      values (left(format('⚠ %s tükendi — stok takibi', k.ad), 200), 'Stok takibine göre kalan 0 mL. Test geçici olarak temin edilemiyor.', 'kritik', k.id, p_ben)
      returning id into v;
      update test_katalog set stok = 'yok', stok_yok_baslangic = now(), stok_aciklama = 'Stok bitti (takip)', stok_duyuru_id = v,
                              stok_uyari_verildi = true where id = k.id;
    end if;
    return;
  end if;
  if coalesce(k.stok_son_giris_ml, 0) > 0 and not k.stok_uyari_verildi
     and k.stok_ml <= k.stok_son_giris_ml * k.stok_uyari_yuzde / 100.0 then
    n := floor(k.stok_ml / nullif(k.test_basi_ml, 0));
    perform set_config('istem.duyuru_otomatik', 'on', true);   -- genel duyuru bildirimi yerine immün ekibine özel
    insert into duyurular (baslik, metin, onem, test_id, yazan_id, bitis_at)
    values (left(format('%s stoku azalıyor (≈ %s test kaldı)', k.ad, coalesce(n::text, '?')), 200),
            format('Kalan %s mL — son girişin %%%s''i. Sipariş / yeni lot planlayın.', round(k.stok_ml, 1),
                   round(100.0 * k.stok_ml / k.stok_son_giris_ml)), 'uyari', k.id, p_ben, now() + interval '14 days')
    returning id into v;
    perform set_config('istem.duyuru_otomatik', '', true);
    update test_katalog set stok_uyari_verildi = true where id = k.id;
    perform public.push_istegi(jsonb_build_object('stok_azaldi', k.id, 'duyuru_id', v));
  end if;
end $$;
revoke all on function public._stok_kontrol(uuid, uuid) from public, anon, authenticated;

-- 3) Düşüm / iade
create or replace function public.stok_kalem_tetik() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ben uuid := public.current_kullanici_id();
  k record;
  miktar numeric; dus numeric; net numeric; tid uuid; nadet int;
  sessiz text := coalesce(current_setting('istem.canli_sessiz', true), '');
begin
  -- Yalnız kalan mL değişir: canlı yayın (tüm istemcilerde katalog yeniden
  -- okuması) bu güncelleme için bastırılır, sonra eski değer geri konur. Durum
  -- değişikliği (eşik / stokta yok) _stok_kontrol'de normal yayınlanır.
  if tg_op = 'UPDATE' and old.durum = 'bekleyen' and new.durum = 'cihazda' and new.test_id is not null then
    select id, stok_takibi, test_basi_ml, stok_ml into k from test_katalog where id = new.test_id for update;
    if k.id is null or not k.stok_takibi or k.test_basi_ml is null or k.stok_ml is null then return null; end if;
    miktar := coalesce(new.adet, 1) * k.test_basi_ml;
    dus := least(miktar, greatest(k.stok_ml, 0));
    perform set_config('istem.canli_sessiz', 'on', true);
    update test_katalog set stok_ml = stok_ml - dus where id = k.id;
    perform set_config('istem.canli_sessiz', sessiz, true);
    insert into stok_hareketleri (test_id, tur, ml, eksik_ml, kalan_ml, kalem_id, adet, yapan_id)
    values (k.id, 'tuketim', -dus, miktar - dus, k.stok_ml - dus, new.id, coalesce(new.adet, 1), ben);
    perform public._stok_kontrol(k.id, ben);
  elsif (tg_op = 'UPDATE' and old.durum = 'cihazda' and new.durum = 'bekleyen') or (tg_op = 'DELETE' and old.durum = 'cihazda') then
    select -sum(h.ml), max(h.test_id::text)::uuid,
           sum(case when h.tur = 'tuketim' then coalesce(h.adet, 1) else -coalesce(h.adet, 1) end)::int into net, tid, nadet
      from stok_hareketleri h where h.kalem_id = old.id and h.tur in ('tuketim', 'iade');
    if coalesce(net, 0) > 0 then
      perform set_config('istem.canli_sessiz', 'on', true);
      update test_katalog set stok_ml = coalesce(stok_ml, 0) + net where id = tid;
      perform set_config('istem.canli_sessiz', sessiz, true);
      insert into stok_hareketleri (test_id, tur, ml, kalan_ml, kalem_id, adet, yapan_id, notu)
      values (tid, 'iade', net, (select t.stok_ml from test_katalog t where t.id = tid), old.id, greatest(nadet, 0), ben,
              case when tg_op = 'DELETE' then 'kalem silindi' else 'İşlemde → Bekleyen' end);
    end if;
  end if;
  return null;
end $$;
revoke all on function public.stok_kalem_tetik() from public, anon, authenticated;
drop trigger if exists istem_kalemleri_stok on public.istem_kalemleri;
create trigger istem_kalemleri_stok after update of durum on public.istem_kalemleri
  for each row execute function public.stok_kalem_tetik();
drop trigger if exists istem_kalemleri_stok_sil on public.istem_kalemleri;
create trigger istem_kalemleri_stok_sil after delete on public.istem_kalemleri
  for each row execute function public.stok_kalem_tetik();

-- 5) Yönetim fonksiyonları
create or replace function public.stok_ayar(p_test uuid, p_takip boolean, p_test_basi_ml numeric, p_uyari_yuzde integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.stok_yonetebilir() then raise exception 'Stok yönetme yetkiniz yok' using errcode = '42501'; end if;
  update test_katalog set stok_takibi = coalesce(p_takip, stok_takibi), test_basi_ml = p_test_basi_ml,
                          stok_uyari_yuzde = coalesce(p_uyari_yuzde, stok_uyari_yuzde)
   where id = p_test;
  if not found then raise exception 'Test bulunamadı' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.stok_ekle(p_test uuid, p_ml numeric, p_skt date default null, p_not text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ben uuid := public.current_kullanici_id();
  k test_katalog%rowtype;
  yeni numeric;
  v uuid;
begin
  if not public.stok_yonetebilir() then raise exception 'Stok yönetme yetkiniz yok' using errcode = '42501'; end if;
  if p_ml is null or p_ml <= 0 then raise exception 'Miktar (mL) sıfırdan büyük olmalı' using errcode = '22023'; end if;
  select * into k from test_katalog where id = p_test for update;
  if k.id is null then raise exception 'Test bulunamadı' using errcode = 'P0002'; end if;
  yeni := coalesce(k.stok_ml, 0) + p_ml;
  update test_katalog set stok_takibi = true, stok_ml = yeni, stok_son_giris_ml = yeni, stok_uyari_verildi = false,
         skt = case when coalesce(k.stok_ml, 0) <= 0 or k.skt is null then coalesce(p_skt, k.skt)
                    when p_skt is null then k.skt else least(k.skt, p_skt) end
   where id = k.id;
  insert into stok_hareketleri (test_id, tur, ml, kalan_ml, yapan_id, skt, notu)
  values (k.id, 'giris', p_ml, yeni, ben, p_skt, nullif(btrim(coalesce(p_not, '')), ''));
  if k.stok = 'yok' then -- mevcut "Geldi" akışı (katalog_stok ile aynı)
    perform set_config('istem.push_sessiz', 'on', true);
    update duyurular set cozuldu_at = now(), cozen_id = ben
     where cozuldu_at is null and (id = k.stok_duyuru_id or (test_id = k.id and onem = 'kritik'));
    insert into duyurular (baslik, metin, onem, test_id, yazan_id, bitis_at)
    values (left(format('✓ %s tekrar mevcut', k.ad), 200), 'Test yeniden istenebilir.', 'bilgi', k.id, ben, now() + interval '7 days')
    returning id into v;
    perform set_config('istem.push_sessiz', '', true);
    update test_katalog set stok = 'var', stok_yok_baslangic = null, stok_aciklama = null, stok_duyuru_id = null where id = k.id;
    perform public.push_istegi(jsonb_build_object('duyuru_id', v, 'olay', 'stok_geldi'));
  end if;
  -- Açık "azalıyor" duyurusu varsa çözülür (yeni giriş)
  perform set_config('istem.push_sessiz', 'on', true);
  update duyurular set cozuldu_at = now(), cozen_id = ben
   where cozuldu_at is null and test_id = k.id and onem = 'uyari' and baslik like '%stoku azalıyor%';
  perform set_config('istem.push_sessiz', '', true);
  return jsonb_build_object('stok_ml', yeni, 'geldi', k.stok = 'yok');
end $$;

create or replace function public.stok_duzelt(p_test uuid, p_sayim_ml numeric, p_gerekce text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ben uuid := public.current_kullanici_id();
  k test_katalog%rowtype;
  fark numeric;
begin
  if not public.stok_yonetebilir() then raise exception 'Stok yönetme yetkiniz yok' using errcode = '42501'; end if;
  if p_sayim_ml is null or p_sayim_ml < 0 then raise exception 'Sayım (mL) 0 ya da daha büyük olmalı' using errcode = '22023'; end if;
  if nullif(btrim(coalesce(p_gerekce, '')), '') is null then raise exception 'Gerekçe gerekli' using errcode = '22023'; end if;
  select * into k from test_katalog where id = p_test for update;
  if k.id is null then raise exception 'Test bulunamadı' using errcode = 'P0002'; end if;
  fark := p_sayim_ml - coalesce(k.stok_ml, 0);
  update test_katalog set stok_takibi = true, stok_ml = p_sayim_ml,
         stok_son_giris_ml = coalesce(stok_son_giris_ml, nullif(p_sayim_ml, 0)) where id = k.id;
  insert into stok_hareketleri (test_id, tur, ml, kalan_ml, yapan_id, notu) values (k.id, 'duzeltme', fark, p_sayim_ml, ben, left(btrim(p_gerekce), 300));
  perform public._stok_kontrol(k.id, ben);
  return jsonb_build_object('stok_ml', p_sayim_ml, 'fark', fark);
end $$;

revoke all on function public.stok_ayar(uuid, boolean, numeric, integer) from public, anon;
revoke all on function public.stok_ekle(uuid, numeric, date, text) from public, anon;
revoke all on function public.stok_duzelt(uuid, numeric, text) from public, anon;
grant execute on function public.stok_ayar(uuid, boolean, numeric, integer) to authenticated;
grant execute on function public.stok_ekle(uuid, numeric, date, text) to authenticated;
grant execute on function public.stok_duzelt(uuid, numeric, text) to authenticated;

-- Özet (herkes görür): İHK grubu ve takipteki tüm testler
create or replace function public.stok_ozet()
returns table (test_id uuid, ad text, grup text, takip boolean, test_basi_ml numeric, stok_ml numeric, son_giris_ml numeric,
               uyari_yuzde int, yuzde numeric, test_sayisi int, tuketim30_ml numeric, bitis_gun int, skt date, stok text, durum text)
language sql stable security definer set search_path = public as $$
  select t.id, t.ad, t.grup, t.stok_takibi, t.test_basi_ml, t.stok_ml, t.stok_son_giris_ml, t.stok_uyari_yuzde,
         case when t.stok_son_giris_ml > 0 then least(round(100.0 * t.stok_ml / t.stok_son_giris_ml, 1), 100) end,
         floor(t.stok_ml / nullif(t.test_basi_ml, 0))::int,
         c.ml,
         case when c.ml > 0 then floor(t.stok_ml / (c.ml / 30.0))::int end,
         t.skt, t.stok,
         case when not t.stok_takibi then 'kapali'
              when t.stok_ml is null then 'girilmedi'
              when t.stok = 'yok' or t.stok_ml <= 0 then 'kirmizi'
              when t.stok_son_giris_ml > 0 and t.stok_ml <= t.stok_son_giris_ml * t.stok_uyari_yuzde / 100.0 then 'sari'
              else 'yesil' end
  from test_katalog t
  left join lateral (select coalesce(-sum(h.ml), 0) ml from stok_hareketleri h
                     where h.test_id = t.id and h.tur in ('tuketim', 'iade') and h.created_at >= now() - interval '30 days') c on true
  where t.aktif and t.birlesti_id is null and (t.grup = 'ihc' or t.stok_takibi)
$$;
revoke all on function public.stok_ozet() from public, anon;
grant execute on function public.stok_ozet() to authenticated;

-- Aylık tüketim (net: tüketim − iade), mL ve test
create or replace function public.stok_aylik(p_bas date, p_bit date)
returns table (ay text, test_id uuid, ad text, ml numeric, test int)
language sql stable security definer set search_path = public as $$
  select to_char(date_trunc('month', h.created_at at time zone 'Europe/Istanbul'), 'YYYY-MM'), t.id, t.ad,
         round(-sum(h.ml), 2),
         sum(case when h.tur = 'tuketim' then coalesce(h.adet, 1) else -coalesce(h.adet, 1) end)::int
  from stok_hareketleri h join test_katalog t on t.id = h.test_id
  where h.tur in ('tuketim', 'iade') and h.created_at >= p_bas::timestamptz and h.created_at < (p_bit + 1)::timestamptz
  group by 1, 2, 3 order by 1, 3
$$;
revoke all on function public.stok_aylik(date, date) from public, anon;
grant execute on function public.stok_aylik(date, date) to authenticated;

-- Önümüzdeki 90 gün ihtiyacı: son 90 günün net tüketim hızıyla
create or replace function public.stok_ihtiyac_90()
returns table (test_id uuid, ad text, test_basi_ml numeric, son90_ml numeric, son90_test int, ihtiyac90_ml numeric,
               kalan_ml numeric, eksik_ml numeric, eksik_test int, skt date)
language sql stable security definer set search_path = public as $$
  select t.id, t.ad, t.test_basi_ml, c.ml, c.n, c.ml, t.stok_ml,
         greatest(c.ml - coalesce(t.stok_ml, 0), 0),
         ceil(greatest(c.ml - coalesce(t.stok_ml, 0), 0) / nullif(t.test_basi_ml, 0))::int, t.skt
  from test_katalog t
  cross join lateral (select coalesce(-sum(h.ml), 0) ml,
                             coalesce(sum(case when h.tur = 'tuketim' then coalesce(h.adet, 1) else -coalesce(h.adet, 1) end), 0)::int n
                      from stok_hareketleri h where h.test_id = t.id and h.tur in ('tuketim', 'iade')
                        and h.created_at >= now() - interval '90 days') c
  where t.stok_takibi and t.aktif and t.birlesti_id is null
  order by t.ad
$$;
revoke all on function public.stok_ihtiyac_90() from public, anon;
grant execute on function public.stok_ihtiyac_90() to authenticated;

commit;

notify pgrst, 'reload schema';
