# Dağıtım

Test sunucusu: oyun [Render](https://render.com)'da, veritabanı [Neon](https://neon.tech)'da çalışır. İkisinin de ücretsiz planı yeterlidir.

`preprod` dalına push gelince GitHub Actions lint, derleme ve testleri çalıştırır (`.github/workflows/test.yml`). Hepsi geçerse Render yeni sürümü kendisi yayınlar (`render.yaml`).

## İlk kurulum

Durum (25 Aralık 2026): Ayar dosyaları hazır, hesaplar henüz açılmadı. Yapılacaklar:

- [ ] Neon'da `tekne-voli-test` projesini aç, bağlantı adresini kopyala ([adım 1](#1-neon-veritabanı))
- [ ] Yerel klasörü GitHub deposuna bağla; şu an git deposu değil
- [ ] Kodu `preprod` dalına gönder, **Actions** sayfasında testlerin geçtiğini gör ([adım 2](#2-github-kodu-gönder))
- [ ] Render'da **New → Blueprint** ile sunucuyu kur, `DATABASE_URL` alanına Neon adresini gir ([adım 3](#3-render-oyun-sunucusu))
- [ ] `https://….onrender.com` adresini telefondan ve bilgisayardan dene ([adım 4](#4-denetle))

Sırayı değiştirme: Render, kurulurken Neon'un bağlantı adresini ister.

### 1. Neon: veritabanı

1. [neon.tech](https://neon.tech) adresinde hesap aç ve yeni proje oluştur.
2. Ad: `tekne-voli-test`. Bölge: **Frankfurt** (AWS `eu-central-1`); oyun sunucusuyla aynı şehirde olmalıdır. PostgreSQL sürümünü olduğu gibi bırak.
3. Projede **Connect** düğmesine bas ve `postgresql://` ile başlayan adresi kopyala.

Bu adres parolayı içerir. Yalnızca Render'a gir; sohbete, koda veya Git'e yazma. Yanlışlıkla paylaşırsan Neon'da parolayı sıfırla.

### 2. GitHub: kodu gönder

`render.yaml` dosyası `preprod` dalında olmalıdır. Push sonrasında **Actions** sekmesinde **Lint ve testler** çalışmasının geçtiğini denetle.

### 3. Render: oyun sunucusu

1. [render.com](https://render.com) adresinde GitHub hesabınla giriş yap.
2. **New → Blueprint** seç ve bu depoya erişim ver.
3. Dal olarak `preprod` seç. Render, `render.yaml` dosyasından `tekne-voli-test` sunucusunu bulur.
4. `DATABASE_URL` alanına Neon'dan kopyaladığın adresi yapıştır ve onayla.
5. Kurulum bitince sunucu sayfasındaki `https://….onrender.com` adresini aç. Tablolar ilk açılışta oluşur.

### 4. Denetle

1. Tek oyunculuda bir şey satın al, çıkıp yeniden gir: para aynı kalmalı.
2. Telefondan oda koduyla katıl.
3. Render'da **Manual Deploy → Restart service** ile yeniden başlat, aynı odaya gir: ilerleme durmalı.

## Bilinmesi gerekenler

- **Uyku:** Ücretsiz sunucu yaklaşık 15 dakika boş kalınca durur; sonraki ilk açılış bir dakikayı bulabilir. Kayıtlar korunur.
- **Yeni sürüm:** Yayın sırasında bağlantı kısa süre kopar; açık oyunlar kendiliğinden yeniden bağlanır.
- **Tek sunucu:** Odalar bellekte olduğundan sunucu sayısı artırılmamalıdır.
- **Tablolar:** `server/schema.sql` yalnızca eksik tabloları oluşturur. Var olan tablonun sütununu değiştirmek için Neon'un **SQL Editor** sayfasında elle `ALTER TABLE` çalıştır.
- **Bütün kayıtları silmek:** Neon'da `TRUNCATE players, rooms CASCADE;` çalıştır ve Render'da sunucuyu yeniden başlat.

## Geri dönüş oranı

Sunucu her oyuncunun oyuna girdiği günleri `player_visits` tablosuna yazar. Neon'un **SQL Editor** sayfasında bu sorgu, ilk kez oynanan güne göre ertesi gün ve ilk yedi gün içinde dönenleri verir:

```sql
WITH first_days AS (SELECT player_id, min(day) AS first_day FROM player_visits GROUP BY player_id)
SELECT first_day AS ilk_gun, count(DISTINCT player_id) AS oyuncu,
    count(DISTINCT player_id) FILTER (WHERE day = first_day + 1) AS ertesi_gun,
    count(DISTINCT player_id) FILTER (WHERE day BETWEEN first_day + 1 AND first_day + 7) AS yedi_gun_icinde
FROM first_days JOIN player_visits USING (player_id)
GROUP BY first_day ORDER BY first_day DESC;
```

Oyuncu silinince günleri de silinir.

## Sorun giderme

Render'daki **Logs** sayfasına bak:

| İleti | Çözüm |
|---|---|
| `DATABASE_URL tanımlı değil` | **Environment** sayfasında adresi ekle |
| `password authentication failed` | Adresi Neon'dan yeniden kopyala |
| `Cannot find module` | Paket `package.json` içinde `dependencies` altında olmalı; sunucu `devDependencies` kurmaz |

Yeni sürüm yayınlanmıyorsa GitHub **Actions** sayfasında testlerin geçtiğini denetle.

## Eski sunucu

`oyun2` adresinde Node'a geçişten önce yüklenen son sürüm durur; kodu projeden kaldırıldı ve artık güncellenmez. GitHub'daki `FTP_PASSWORD`, `FTP_SERVER` ve `FTP_USERNAME` ayarları silinebilir.
