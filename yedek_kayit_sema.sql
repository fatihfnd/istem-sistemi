-- ============================================================
-- yedek_kayit_sema.sql — günlük yedeğin her çalışmasının kaydı + bekçi
--
-- Ön koşul: yedekler_sema.sql, yedek_eposta_sema.sql, push_sema.sql
-- (Vault: istem_service_role_key). İDEMPOTENT.
--
-- Neden: cron "succeeded" yalnız isteğin KUYRUĞA atıldığını gösteriyordu;
-- daily-backup 2026-11-04'ten sonra bellek sınırında yarıda kalıyor, kimse
-- fark etmiyordu (44 gece yedek yok).
--  1) yedek_kayitlari: daily-backup her çalışmada "basladi" yazar, bitince
--     basarili / kismi (Storage ya da e-posta biri başarısız) / hata.
--     Yalnız yöneticiler okur; yazma yalnız service_role (Edge Function).
--  2) yedek_bekci(): 23:30 ve 07:00 UTC'de
--     a) 20 dk'dan uzun "basladi"da kalanları "hata (yarıda kaldı)" yapar,
--     b) son 26 saatte başarılı/kısmi yedek yoksa (fonksiyon hiç
--        tetiklenmemişse de) "bekci" hata kaydı açar,
--     c) bildirilmemiş hata/kısmi kayıtları push-gonder ile YÖNETİCİLERE
--        bildirir (uygulamada da yöneticiye kırmızı şerit çıkar).
--     d) 400 günden eski kayıtları siler.
-- ============================================================

begin;

create table if not exists public.yedek_kayitlari (
  id            bigint generated always as identity primary key,
  tur           text not null default 'gunluk' check (tur in ('gunluk', 'bekci')),
  tetik         text not null default 'cron' check (tetik in ('cron', 'elle', 'bekci')),
  tetikleyen_id uuid references public.kullanicilar(id) on delete set null,
  baslangic     timestamptz not null default now(),
  bitis         timestamptz,
  durum         text not null default 'basladi' check (durum in ('basladi', 'basarili', 'kismi', 'hata')),
  sure_ms       integer,
  dosyalar      jsonb,          -- [{ad, bayt, satir}]
  toplam_bayt   bigint,
  ek_bayt       bigint,         -- e-postaya eklenen toplam
  depolama      text,           -- 'ok' ya da hata
  eposta        text,           -- 'ok' ya da hata
  eposta_yanit  text,           -- Resend yanıtı (gönderim kimliği)
  silinen       jsonb,          -- saklama politikasıyla silinen dosyalar
  bellek_mb     integer,        -- çalışma boyunca en yüksek RSS
  hata          text,
  bildirildi_at timestamptz     -- yöneticiye push gönderildi
);
create index if not exists yedek_kayitlari_baslangic_idx on public.yedek_kayitlari (baslangic desc);
create index if not exists yedek_kayitlari_tetikleyen_idx on public.yedek_kayitlari (tetikleyen_id);

alter table public.yedek_kayitlari enable row level security;
drop policy if exists yedek_kayitlari_select on public.yedek_kayitlari;
create policy yedek_kayitlari_select on public.yedek_kayitlari
  for select to authenticated using ((select public.is_admin()));
revoke insert, update, delete on public.yedek_kayitlari from anon, authenticated;
grant select on public.yedek_kayitlari to authenticated;

create or replace function public.yedek_bekci() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  yarida int := 0; eksik boolean := false; ids bigint[];
begin
  -- a) yarıda kalanlar
  update yedek_kayitlari
     set durum = 'hata', bitis = coalesce(bitis, now()),
         hata = concat_ws(' · ', hata, 'Yarıda kaldı: fonksiyon sonuç yazamadan durdu (bellek / zaman sınırı olabilir)')
   where durum = 'basladi' and baslangic < now() - interval '20 minutes';
  get diagnostics yarida = row_count;

  -- b) son 26 saatte başarılı (ya da kısmi) yedek yok — tetiklenmemişse de
  if not exists (select 1 from yedek_kayitlari where tur = 'gunluk' and durum in ('basarili', 'kismi') and baslangic > now() - interval '26 hours')
     and not exists (select 1 from yedek_kayitlari where tur = 'bekci' and baslangic > now() - interval '20 hours') then
    insert into yedek_kayitlari (tur, tetik, durum, bitis, hata)
    values ('bekci', 'bekci', 'hata', now(), 'Son 26 saatte başarılı günlük yedek yok (yedek hiç çalışmamış ya da hep başarısız)');
    eksik := true;
  end if;

  -- c) bildirilmemiş hata / kısmi kayıtlar → yöneticilere push
  select array_agg(id order by id) into ids from yedek_kayitlari
   where durum in ('hata', 'kismi') and bildirildi_at is null and baslangic > now() - interval '3 days';
  if ids is not null then
    perform net.http_post(
      url := 'https://mwuvfvjyurokhzttbxyi.supabase.co/functions/v1/push-gonder',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' ||
        (select decrypted_secret from vault.decrypted_secrets where name = 'istem_service_role_key')),
      body := jsonb_build_object('yedek_hata', to_jsonb(ids)),
      timeout_milliseconds := 30000);
    update yedek_kayitlari set bildirildi_at = now() where id = any (ids);
  end if;

  -- d) eski kayıtlar
  delete from yedek_kayitlari where baslangic < now() - interval '400 days';

  return jsonb_build_object('yarida_kalan', yarida, 'son26saat_eksik', eksik, 'bildirilen', coalesce(cardinality(ids), 0));
end $$;
revoke all on function public.yedek_bekci() from public, anon, authenticated;

select cron.schedule('yedek-bekci-gece', '30 23 * * *', $$ select public.yedek_bekci(); $$);
select cron.schedule('yedek-bekci-sabah', '0 7 * * *', $$ select public.yedek_bekci(); $$);

commit;

notify pgrst, 'reload schema';

-- Doğrulama:
--   select jobname, schedule from cron.job where jobname like 'yedek-bekci%';
--   select * from public.yedek_kayitlari order by baslangic desc limit 5;
