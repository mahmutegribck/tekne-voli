# Geliştirme

Geliştirme ve yerel testler doğrudan `preprod` dalında yapılır. Bu dala push test sunucusunu günceller; bkz. [dağıtım](dagitim.md).

## Yerel sunucu

`node server.cjs` derleme gerektirmez ve yerel testlerin ana yoludur.

| Ortam değişkeni | Varsayılan | İşlev |
|---|---|---|
| `PORT` | `3000` | Sunucunun portu |
| `HOST` | `0.0.0.0` | Dinlenen adres |
| `DATABASE_URL` | yok | PostgreSQL adresi. `NODE_ENV=production` iken zorunludur |
| `DATABASE_DIR` | `data/db` | `DATABASE_URL` yokken gömülü veritabanının klasörü; `memory://` kaydı bellekte tutar |
| `STARTING_BALANCE` | `15000` | Yeni oyuncunun parası |

- `client/src`, `client/styles`, `client/assets` ve `shared` sunucu açılırken taranır. Yeni dosya ekleyince sunucuyu yeniden başlat.
- Yeni bir dosya türünü `server/index.cjs` içindeki `contentTypes` listesine ekle.
- Pahalı içerikleri denemek için sunucuyu `STARTING_BALANCE=100000000` ile başlat ve ayarlardan kaydını sıfırla.

## Yerel veritabanı

`DATABASE_URL` verilmezse sunucu gömülü PostgreSQL (PGlite) kullanır; kurulum gerekmez.

- Kayıtlar Git'e eklenmeyen `data/db` klasöründedir ve sunucu yeniden başlayınca kalır. Sıfırlamak için sunucuyu kapatıp klasörü sil.
- Aynı klasörü iki sunucu birden açmamalıdır. İkinci sunucuya başka bir `DATABASE_DIR` ver.
- Tablolar `server/schema.sql` dosyasındadır ve sunucu açılırken oluşturulur. Var olan tablonun sütunları kendiliğinden değişmez.

## Vite

- `npm run dev`: oyun API'si için ayrı terminalde `node server.cjs` açık olmalıdır.
- `npm run build`: yollar göreli olduğundan çıktı alt dizinde de çalışır.
- Vite'ın işlemediği klasik betikler ve bağlantılar `client/index.html` içinde `vite-ignore` ile işaretlidir.
- Mevcut kod Prettier ile topluca biçimlendirilmedi; `npm run format` tek dosya içindir.

## CSS ve görseller

- **Tailwind:** HTML veya JS içinde yeni bir sınıf kullanınca `npm run build:css` çalıştır. Kaynak `client/styles/tailwind.src.css`, çıktı `client/assets/css/app.css` dosyasıdır; çıktı elle düzenlenmez.
- **Oyunun stilleri:** `client/styles/game.css` elle düzenlenir. Tailwind sınıfları bu stilleri ezebilsin diye `app.css`'ten önce yüklenmelidir; derlemede bu sırayı `vite.config.mjs` korur.
- **Font ve görseller:** Inter fontu yerelden yüklenir. Oyun `client/assets/images` içindeki `.webp` dosyalarını kullanır.

## Testler

Tek dosya: `node --test --test-reporter=dot tests/<ad>.test.cjs`. Hepsi: `npm test`.

| Test | Sınadığı |
|---|---|
| `accounts` | Hesabın kaydı taşıması, giriş, çıkış ve deneme sınırı |
| `auction` | Mezatta para ve balığın kaybolmaması, satışın iki tarafa da kaydı |
| `captain` | Görev, ikram ve seviye ödülünün bir kez ödenmesi, kupa balığı, oda işaretleri |
| `economy` | Pahalı ağın daha çok kazandırdığı, tek siparişin tekne aldırmadığı |
| `fish-motion` | Balık hareketi, saat ve karanlık |
| `goals` | Hedef satırındaki her alımın gösterilen fiyatla yapılabildiği |
| `orders-logbook` | Sipariş ve av defteri |
| `player-rules` | Rastgele oynanışta para, yakıt ve ambarın sınırda kalması, akıntı, yük ve süzülme, hızlı gidiş |
| `predators` | Yunus saldırısı ve ağ hasarı |
| `reefs`, `reserves` | Resif yasağı, toparlanma ve denetim |
| `regions` | Açık bölgelerin denizden bağlı olması, sınırın geçilememesi, odada erişim, balığın yenilenmesi |
| `room-engine` | Odadaki av kuralları, oyuncu yokken ambarın beklemesi |
| `room-integration` | İki oyuncunun ortak hareketi, sahte isteklerin reddi |
| `shoal-spots` | Sürülerin yerleşmesi ve göçü |
| `progress` | Ortak ilerleme, tek açık oturum, günlük giriş ve veritabanı kaydı |
| `static-files` | Oyunun kullandığı dosyaların sunulması |

- **Yavaş disk:** `progress` içindeki son test, veritabanını geçici klasörde sıfırdan kurar ve yaklaşık bin dosya yazar. Disk meşgulken veya virüs taraması yavaşken dakikalar sürebilir; sunucu 90 saniyede açılmazsa test hata verir. Aynı anda birden çok test koşusu başlatma.
- **Gerçek PostgreSQL:** `progress` gömülü veritabanıyla çalışır. Başka bir veritabanı için `TEST_DATABASE_URL` ver; test tablo oluşturur ve kayıt ekler.
- **Başka sunucuyu sınama:** `room-integration` kendi sunucusunu boş bir portta açar. Başka bir sunucu için `TEST_BASE_URL` ver.

## Harita verisini yeniden üretme

Harita, kıyı kayalıkları, derinlik hesabı, limanlar, resifler veya yasak alanlar değişince betikleri bu sırayla çalıştır:

| Sıra | Betik | Ürettiği |
|---|---|---|
| 1 | `node scripts/generate-depth-grid.cjs` | Sunucuların derinlik tablosu (`shared/depth-grid.bin`) |
| 2 | `node scripts/generate-fishing-reserves.cjs` | Koruma alanlarının hücreleri (`shared/fishing-reserves.json`) |
| 3 | `node scripts/generate-shoal-spots.cjs` | Sürü noktaları (`shared/shoal-spots.json`) |
| 4 | `node scripts/generate-room-roam.cjs` | Sabit sürülerin dolaşma yarıçapları (`shared/room-shoals.json`) |
| 5 | `node scripts/generate-rocks.cjs` | Taşlar (`shared/rocks.json`), taş sürüleri (`room-shoals.json` içindeki `"tas"` satırları) ve imdat yerleri (`game-config.json` içindeki `distress.spots`) |

- Harita, limanlar veya bitki örtüsü (`coastline.js`) değişirse `node scripts/generate-land.cjs` çalıştır: fenerleri, köyleri, yolları, tarlaları ve ağaçları (`shared/land.json`) yazar. Öteki betiklerden bağımsızdır.
- Deniz bölgelerinin sınırı (`game-config.json`, `regions`) elle düzenlenir; değişince `regions` testini çalıştır.
- Koruma alanlarının adı ve sınırı `shared/fishing-reserves.json` içinde elle düzenlenir.
- Bir resifin yeri veya türleri değişirse önce `shared/room-shoals.json` içindeki satırlarını elle güncelle.
- Açık odalar bozulmasın diye `room-shoals.json` içindeki mevcut satırların sırasını ve türünü değiştirme.
