-- ============================================================
-- stok_ice_aktar_sema.sql — İHK stok: Excel'den toplu kurulum ("ilk sayım")
--
-- Ön koşul: stok_takip_sema.sql. İDEMPOTENT.
--
-- stok_ice_aktar(p_satirlar jsonb): [{test_id, test_basi_ml, stok_ml, skt,
-- uyari_yuzde}] — her test için stok_takibi açılır, test başı / eşik / SKT
-- yazılır, kalan = son giriş = sayılan miktar. Hareket: stoku hiç girilmemiş
-- testte "giris" (not: ilk sayım), stoku olan testte sayım farkı "duzeltme".
-- HİÇBİR uyarı / duyuru / bildirim üretmez (eşik denetimi çağrılmaz; uyarı
-- kilidi açılır, yüzde tabanı = sayım olduğundan sonraki tüketimde eşik
-- normal çalışır). Katalogdaki "Stokta yok" durumuna dokunmaz.
-- Tek işlem: bir satır hatalıysa hiçbiri yazılmaz.
-- Yetki: yönetici + immün ekibi (stok_yonetebilir()).
-- ============================================================

begin;

create or replace function public.stok_ice_aktar(p_satirlar jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ben uuid := public.current_kullanici_id();
  s jsonb; k test_katalog%rowtype;
  v_tb numeric; v_ml numeric; v_yz int; v_skt date;
  n_giris int := 0; n_duz int := 0; i int := 0;
begin
  if not public.stok_yonetebilir() then raise exception 'Stok yönetme yetkiniz yok' using errcode = '42501'; end if;
  if jsonb_typeof(p_satirlar) <> 'array' or jsonb_array_length(p_satirlar) = 0 then
    raise exception 'İçe aktarılacak satır yok' using errcode = '22023';
  end if;
  if jsonb_array_length(p_satirlar) > 2000 then raise exception 'En fazla 2000 satır' using errcode = '22023'; end if;
  for s in select * from jsonb_array_elements(p_satirlar) loop
    i := i + 1;
    select * into k from test_katalog where id = (s->>'test_id')::uuid for update;
    if k.id is null then raise exception 'Satır %: test bulunamadı', i using errcode = 'P0002'; end if;
    v_tb := nullif(s->>'test_basi_ml', '')::numeric;
    v_ml := nullif(s->>'stok_ml', '')::numeric;
    v_yz := coalesce(nullif(s->>'uyari_yuzde', '')::int, k.stok_uyari_yuzde, 20);
    v_skt := nullif(s->>'skt', '')::date;
    if v_tb is null or v_tb <= 0 then raise exception 'Satır % (%): test başı mL > 0 olmalı', i, k.ad using errcode = '22023'; end if;
    if v_ml is null or v_ml < 0 then raise exception 'Satır % (%): stok mL ≥ 0 olmalı', i, k.ad using errcode = '22023'; end if;
    if v_yz not between 1 and 90 then raise exception 'Satır % (%): uyarı yüzdesi 1–90', i, k.ad using errcode = '22023'; end if;
    update test_katalog set stok_takibi = true, test_basi_ml = v_tb, stok_uyari_yuzde = v_yz,
           stok_ml = v_ml, stok_son_giris_ml = nullif(v_ml, 0), skt = v_skt, stok_uyari_verildi = false
     where id = k.id;
    if k.stok_ml is null then
      insert into stok_hareketleri (test_id, tur, ml, kalan_ml, yapan_id, skt, notu)
      values (k.id, 'giris', v_ml, v_ml, ben, v_skt, 'ilk sayım (Excel içe aktarma)');
      n_giris := n_giris + 1;
    else
      insert into stok_hareketleri (test_id, tur, ml, kalan_ml, yapan_id, skt, notu)
      values (k.id, 'duzeltme', v_ml - k.stok_ml, v_ml, ben, v_skt, 'sayım (Excel içe aktarma)');
      n_duz := n_duz + 1;
    end if;
  end loop;
  return jsonb_build_object('giris', n_giris, 'duzeltme', n_duz);
end $$;
revoke all on function public.stok_ice_aktar(jsonb) from public, anon;
grant execute on function public.stok_ice_aktar(jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';
