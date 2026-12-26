# Tekne Voli — Mobil Mağaza, Çok Oyunculu ve Hesap Sistemi Planı

Tarih: 22 Aralık 2026 (mevcut durum 25 Aralık 2026'da güncellendi)
Kapsam: Oyunu App Store ve Google Play'de yayınlamak; Google/Apple ile girişi, sunucuda saklanan kullanıcı ilerlemesini ve gerçek zamanlı ortak oyunu eklemek.

---

## 1. Mevcut durum

| Alan | Bugün | Sorun |
|---|---|---|
| İstemci | `client/src` altında ES modülleri, iskelet `client/index.html` (~450 satır), canvas tabanlı; Vite ile derlenir | Mobil paket yok. `shared/` altındaki ortak betikler hâlâ global script olarak yükleniyor |
| Varlıklar | WebP görseller ve yerel Inter fontu (toplam ~2,2 MB) | Uygulama ikonu ve açılış ekranı yok |
| Çok oyunculu | Tek oyunculu ve odalar `client/src/net/multiplayer.js` → `server/index.cjs` HTTP polling (220–350 ms; arka planda seyrekleşir) | Mobil ağda gecikme ve pil tüketimi. |
| İlerleme | Sunucuda, PostgreSQL'de; tek oyunculuda ve bütün odalarda ortak | İnternetsiz oynanamıyor |
| Kimlik | Tarayıcıdaki gizli anahtarla misafir oyuncu; isteğe bağlı kullanıcı adı ve parola | Google/Apple girişi ve hesap silme yok; misafir, tarayıcı verisi silinince kaydına ulaşamaz |
| Dağıtım | GitHub Actions testleri → Render test sunucusu, Neon PostgreSQL ([kurulum](dagitim.md)) | Ücretsiz sunucu boş kalınca uyur; canlı için ücretli plan gerekir |

---

## 2. Hedef mimari

```
┌──────────────────────────────────────────────┐
│ Mobil uygulama (Capacitor: iOS + Android)    │
│  └─ Vite ile derlenmiş web oyunu (ES modül)  │
│     ├─ Firebase Auth (Google, Apple, misafir)│
│     ├─ Yerel önbellek (çevrimdışı tek oyunc.)│
│     └─ WebSocket istemcisi (wss://)          │
└───────────────┬──────────────────────────────┘
                │  ID token ile bağlantı
                ▼
┌──────────────────────────────────────────────┐
│ Oyun sunucusu (Node.js 22, ws veya Colyseus) │
│  ├─ Token doğrulama (firebase-admin)         │
│  ├─ Oda yönetimi, balık hareketi (50 ms tick)│
│  ├─ Av hesabı, ekonomi (sunucu otoritesi)    │
│  └─ REST: /me, /progress, /account (silme)   │
└───────────────┬──────────────────────────────┘
                ▼
┌──────────────────────────────────────────────┐
│ PostgreSQL (Supabase / Neon / kendi sunucu)  │
│  users, progress, inventory, stats, audit    │
└──────────────────────────────────────────────┘
```

### Teknoloji seçimleri ve gerekçeleri

- **Capacitor:** Mevcut HTML/canvas kodu yeniden yazılmadan iOS ve Android'e paketlenir. Unity/Flutter oyunu sıfırdan yazmayı gerektirir.
- **Vite:** Modül paketleme, varlık optimizasyonu, ortam değişkenleri (`.env`) ve hızlı geliştirme sunucusu.
- **Firebase Authentication:** Google ve Apple girişi hazır gelir, ücretsizdir. `@capacitor-firebase/authentication` eklentisi yerel (native) giriş ekranını açar.
  - Apple App Store Kuralı 4.8: Google ile giriş sunan uygulama **Apple ile girişi de sunmak zorundadır**.
- **WebSocket + Node:** Gerçek zamanlı ortak oyun için gerekli. Mevcut `server/index.cjs`, `shared/room-engine.js` ve `shared/room-rules.js` temel alınır.
  - Seçenek A: `ws` kütüphanesiyle mevcut koda yakın, hafif çözüm.
  - Seçenek B: **Colyseus**: oda yaşam döngüsü, durum senkronizasyonu, yeniden bağlanma ve eşleşme hazır gelir. Önerilen seçenek budur.
- **PostgreSQL:** Kullanıcı ve ilerleme verisi ilişkiseldir; ekonomi işlemleri transaction ister.
- **Barındırma:** Kalıcı süreç çalıştırabilen bir ortam gerekir: Fly.io, Railway, Render veya VPS (Hetzner vb.). Türkiye'ye yakın bölge (Frankfurt/İstanbul) seçilmelidir.

---

## 3. Aşamalar

### Aşama 0 — Hazırlık (1–2 gün)

- [ ] Git deposunu yerelde düzenle; `preprod` dalında çalış (AGENTS.md).
- [ ] Apple Developer hesabı (yıllık 99 $) ve Google Play Console hesabı (tek seferlik 25 $) aç. Mümkünse kişisel yerine **kurumsal hesap** aç (D-U-N-S numarası gerekir). Kurumsal hesapta Google'ın 12 testçi şartı yoktur.
- [ ] Paket kimliğini belirle, örneğin `com.<sirket>.teknevoli`.
- [ ] Firebase projesini oluştur (iOS ve Android uygulamalarını kaydet).
- [ ] Sunucu barındırma ve veritabanı sağlayıcısını seç.
- [ ] iOS derlemesi için Mac + Xcode veya bulut derleme (Codemagic, Ionic Appflow) ayarla.

### Aşama 1 — Kod tabanını modülerleştirme (tamamlandı)

Hedef: Davranışı değiştirmeden derlenebilir, modüler bir yapıya geçmek.

Bugünkü klasör yapısı:

```
/client
  index.html                 # iskelet HTML
  /src
    main.js                  # giriş noktası ve oyun döngüsü
    audio.js, progress.js, storage.js
    /core       state.js, input.js, camera.js, frame-rate.js, render-scale.js ...
    /game       economy.js, fishing.js, fuel.js, navigation.js, upgrades.js ...
    /net        session.js, local-session.js, multiplayer.js, room.js
    /render     scene.js, sea.js, boats.js, fish.js, sonar.js ...
    /ui         menu.js, hud.js, market.js, account.js, settings.js ...
    /yard       yard-ui.js, yard-models.js
  /styles                    # game.css ve Tailwind kaynağı
  /assets                    # css, fonts, images (WebP)
/server
  index.cjs, sessions.cjs, accounts.cjs, storage.cjs   # Node sunucusu
/shared
  room-engine.js, room-rules.js, fishing-service.js, reefs.js, harita ve sürü verileri
/scripts                     # veri üretme betikleri
/tests
```

Sonraki aşamalarda eklenecekler: `client/src/net` altında WebSocket istemcisi, Google/Apple giriş modülü, çoklu dil desteği (karar verilirse) ve sunucuda `rooms/`, `auth/`, `db/`, `routes/`.

Adımlar:
- [x] `package.json`, Vite, ESLint ve Prettier ekle.
- [x] `index.html` içindeki `<script>` bloklarını alan bazında modüllere taşı. Her taşımadan sonra oyunun açıldığını ve testlerin geçtiğini kontrol et.
- [x] Global değişkenleri, açıkça tanımlanmış durum nesnelerine (`gameState`, `playerState`) dönüştür.
- [x] CDN'den gelen bağımlılıkları (Tailwind, fontlar vb.) yerel pakete al. Uygulama çevrimdışı açılabilmeli ve Apple uzaktan kod yüklenmesine karşı hassas.
- [x] Ortak kurallar (`room-rules.js`, `fishing-service.js`) `/shared` altında hem istemci hem sunucu tarafından kullanılsın.
- [x] Görselleri WebP'ye çevir ve boyutlandır (hedef: toplam varlık < 4 MB; bugün ~2,2 MB).
- [x] Mevcut testleri (`tests/*.test.cjs`) yeni yapıya uyarla; Vitest'e geçmeyi değerlendir.

Kabul ölçütü: `npm run build` ile `dist/` oluşur; tek oyunculu oyun eskisiyle aynı davranır.

### Aşama 2 — Mobil paketleme: Capacitor (1 hafta)

- [ ] `npm i @capacitor/core @capacitor/cli` → `npx cap init` → `npx cap add ios android`.
- [ ] Eklentiler: `@capacitor/app`, `@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/haptics`, `@capacitor/preferences`, `@capacitor/network`, `@capacitor/screen-orientation`.
- [ ] Ekran yönünü yerel uygulamada yatay kilitle. Web sürümünde bu işi `ui/orientation.js` yapıyor.
- [ ] Güvenli alanları (notch, alt çubuk) gerçek cihazlarda doğrula. `env(safe-area-inset-*)` HUD, kontroller ve menüde kullanılıyor.
- [ ] Dokunmatik kontroller: sanal joystick ve düğmeler var; çoklu dokunmayı gerçek cihazda dene, gerekiyorsa uzun basma ekle. Klavye kontrolleri masaüstü/web için kalsın.
- [x] Performans: sahne çözünürlüğü en fazla 2x ve kare süresine göre ayarlanıyor, 60/30 FPS seçilebiliyor, arka planda ses duruyor.
- [ ] Uygulama arka plana alınınca oyun döngüsünün ve sesin durduğunu yerel uygulamada doğrula; gerekirse `App.addListener('appStateChange')` kullan.
- [ ] Ses: AudioContext ilk dokunuşta başlatılıyor (`resume`); iOS cihazda doğrula.
- [ ] `localStorage` yerine `@capacitor/preferences` kullan; iOS WebView depolaması sistem tarafından silinebilir.
- [ ] Uygulama ikonu ve açılış ekranı (`@capacitor/assets` ile otomatik üretim).
- [ ] Android geri tuşu davranışı: menüye dön veya çıkış onayı.
- [ ] Gerçek cihazlarda test: en az bir düşük seviye Android ve bir eski iPhone.

### Aşama 3 — Kimlik doğrulama (1 hafta)

Firebase kurulumu, misafir ve Google girişinin ayrıntılı adımları: [Google girişi planı](google-girisi-plani.md).

- [ ] Firebase Console'da Google ve Apple sağlayıcılarını etkinleştir.
- [ ] Apple: Developer hesabında "Sign in with Apple" yetkisini aç, Service ID ve anahtar oluştur.
- [ ] Android: SHA-1/SHA-256 parmak izlerini Firebase'e ekle (debug, release ve Play App Signing anahtarları).
- [ ] İstemci: `@capacitor-firebase/authentication` ile yerel giriş; web için Firebase JS SDK popup.
- [ ] Giriş ekranında "Google ile devam et", "Apple ile devam et" ve "Misafir olarak oyna" seçenekleri olsun. Misafir hesap anonim auth ile açılır ve daha sonra Google/Apple hesabına bağlanabilir (`linkWithCredential`). İlerleme bu sırada kaybolmaz.
- [ ] Sunucu: her REST isteğinde ve WebSocket bağlantısında ID token'ı `firebase-admin` ile doğrula; `uid` üzerinden kullanıcıyı bul veya oluştur.
- [ ] Görünen ad: ilk girişte kullanıcıdan takma ad al, uygunsuz kelime filtresi uygula, benzersizlik kontrolü yap.
- [ ] **Hesap silme** (Apple ve Google için zorunlu): uygulama içinde "Hesabımı sil" seçeneği ve web üzerinden silme sayfası. Firebase kullanıcısı ve veritabanı kayıtları silinir; Apple için token iptali (revoke) yapılır.
- [ ] Çıkış yap ve oturum yenileme (token süresi dolduğunda yeniden bağlanma).

### Aşama 4 — Sunucuda ilerleme saklama (büyük ölçüde tamamlandı)

Tablolar `server/schema.sql` dosyasında, kayıt düzeni [mimari belgesindedir](mimari.md#kayıt).

- [ ] Migration aracı ekle (ör. `node-pg-migrate` veya Drizzle).
- [x] **Sunucu otoritesi:** İstemci "paramı 5000 yap" demez, "ambarı sat" komutu gönderir; fiyatı ve sonucu sunucu hesaplar.
- [ ] Çevrimdışı tek oyunculu mod: işlemleri yerel kuyrukta tut, bağlanınca sırayla gönder; sunucu doğrular.
- [x] Tek oyunculu ve çok oyunculu ilerleme ortak.

### Aşama 5 — Gerçek zamanlı çok oyunculu (2–3 hafta)

- [ ] `server/index.cjs` ve `shared/room-engine.js` içindeki oda mantığını WebSocket tabanlı yapıya taşı (Colyseus önerilir).
- [ ] Bağlantı: `wss://api.<alanadi>/` ve ilk mesajda Firebase ID token.
- [ ] Mesaj protokolü (sürümlü, kompakt JSON veya MessagePack):
  - İstemci → sunucu: `input` (yön, gaz, 10–20 Hz), `castNet`, `haulNet`, `sell`, `chat`/`emote`
  - Sunucu → istemci: `snapshot` (tekneler + sürüler, 10–20 Hz), `catchResult`, `stockUpdate`, `playerJoined`/`Left`, `error`
- [ ] Simülasyon sunucuda 50 ms tick ile çalışır (mevcut `shared/room-engine.js`). İstemci, kendi teknesi için tahmin (client-side prediction) ve diğerleri için interpolasyon kullanır.
- [ ] Oda türleri:
  - Özel oda: 6 karakterli kod (mevcut akış korunur) ve paylaşım bağlantısı (deep link `teknevoli://join/ABC123`)
  - Hızlı oyun: dolu olmayan bir herkese açık odaya otomatik yerleştirme
  - Oda başına en fazla 8 oyuncu (mevcut kural)
- [ ] Kopma ve yeniden bağlanma: 30 saniye içinde aynı tekneye geri dönme.
- [ ] Hile ve kötüye kullanım önlemleri: hız ve konum doğrulama, mesaj sıklığı sınırı (rate limit), sohbet varsa filtre ve şikâyet/engelleme. Apple, kullanıcı içeriği barındıran uygulamalarda raporlama ve engelleme ister.
- [ ] Ölçeklenme: başlangıçta tek sunucu yeterli; büyürse Colyseus + Redis ile çoklu süreç.
- [x] PHP API'sini kaldır; hesaplar `server/accounts.cjs` içine taşındı.

### Aşama 6 — Altyapı, güvenlik ve izleme (paralel, ~1 hafta)

- [ ] Sunucu için Dockerfile; GitHub Actions ile `preprod` → test ortamı, `main` → canlı dağıtım.
- [ ] Ortamlar: `dev` (yerel), `preprod` (test) ve `prod`. Her biri ayrı Firebase projesi ve ayrı veritabanı kullanır.
- [ ] Gizli bilgiler GitHub Secrets ve barındırma sağlayıcısının secret yönetiminde tutulur; repoya yazılmaz.
- [ ] HTTPS/WSS (Let's Encrypt veya sağlayıcı sertifikası), CORS yalnızca uygulama kökenleri için açık.
- [ ] Hata izleme: Sentry (istemci + sunucu). Analitik: Firebase Analytics. Çökme raporu: Crashlytics.
- [ ] Sağlık kontrolü (`/health`), yapılandırılmış loglar, günlük veritabanı yedeği.
- [ ] Yük testi: 50 eşzamanlı oda × 8 oyuncu senaryosu (k6 veya Artillery).

### Aşama 7 — Mağaza hazırlığı ve yayın (2–3 hafta, Google kapalı test süresi dahil)

**Ortak gereksinimler**
- [ ] Gizlilik politikası ve kullanım koşulları (web URL'si), KVKK aydınlatma metni ve açık rıza.
- [ ] Hesap silme sayfası (web URL).
- [ ] Mağaza görselleri: ekran görüntüleri (iPhone 6.7"/6.5", iPad gerekiyorsa, Android telefon/tablet), tanıtım metni (TR + EN), ikon 1024×1024.
- [ ] Yaş derecelendirmesi anketleri (Apple Age Rating, Google IARC).
- [ ] Sürüm numaralandırma ve imzalama anahtarlarının güvenli saklanması.

**Apple App Store**
- [ ] App Store Connect'te uygulama kaydı, Bundle ID, Sign in with Apple yetkisi.
- [ ] Gizlilik beyanı ("App Privacy" etiketleri) ve `PrivacyInfo.xcprivacy` dosyası.
- [ ] TestFlight ile iç ve dış test.
- [ ] İnceleme notları: test hesabı bilgisi ve çok oyunculu özelliğin nasıl deneneceği.
- [ ] Sık red nedenleri: Kural 4.2 (minimum işlevsellik / basit web sarmalayıcı), 4.8 (Apple ile giriş), 5.1.1(v) (hesap silme), kullanıcı içeriğinde moderasyon eksikliği.

**Google Play**
- [ ] Play App Signing, AAB derlemesi, hedef API seviyesi (yeni uygulamalar için güncel şart: Android 16 / API 36+; Ağustos 2027’de API 37 bekleniyor).
- [ ] Veri Güvenliği (Data Safety) formu.
- [ ] Kişisel geliştirici hesabıysa: **en az 12 testçi ile 14 gün kapalı test**, sonra üretim erişimi başvurusu.
- [ ] İç test → kapalı test → aşamalı üretim yayını (%10 → %50 → %100).

### Aşama 8 — Yayın sonrası (sürekli)

- [ ] Canlı izleme: çökme oranı, sunucu gecikmesi, eşzamanlı kullanıcı sayısı.
- [ ] Zorunlu güncelleme mekanizması: sunucu, desteklenen en düşük istemci sürümünü bildirir.
- [ ] İsteğe bağlı gelir modeli: uygulama içi satın alma (RevenueCat önerilir) veya ödüllü reklam (AdMob). Satın almalar sunucuda doğrulanmalı.
- [ ] Liderlik tabloları, günlük görevler, arkadaş listesi, bildirimler (FCM/APNs).

---

## 4. Tahmini takvim (tek geliştirici)

| Aşama | Süre | Bağımlılık |
|---|---|---|
| 0 Hazırlık | 1–2 gün | — |
| 1 Modülerleştirme | Tamamlandı | — |
| 2 Capacitor | 1 hafta | 0 |
| 3 Kimlik | 1 hafta | 2 |
| 4 İlerleme | 1 hafta | 3 |
| 5 Çok oyunculu | 2–3 hafta | 3 (4 ile paralel olabilir) |
| 6 Altyapı | ~1 hafta | 4–5 ile paralel |
| 7 Mağaza | 2–3 hafta | 2–6 |
| **Kalan toplam** | **~8–11 hafta** | |

## 5. Tahmini maliyetler (aylık, başlangıç ölçeği)

| Kalem | Maliyet |
|---|---|
| Apple Developer | 99 $/yıl |
| Google Play | 25 $ (tek sefer) |
| Firebase Auth | Ücretsiz (aylık 50 bin aktif kullanıcıya kadar) |
| Oyun sunucusu (Fly.io/Hetzner) | 5–20 $ |
| PostgreSQL (Supabase/Neon) | 0–25 $ |
| Sentry | Ücretsiz katman |
| Bulut iOS derleme (Mac yoksa) | 0–45 $ |

## 5.1 Ücretsiz test ortamı

Geliştirme süresince mağaza hesabı almadan, ücretsiz olarak test etmek mümkündür.

### Android (tamamen ücretsiz)
- **USB ile doğrudan kurulum:** Android Studio veya `npx cap run android`. Play hesabı gerekmez.
- **APK paylaşımı:** Testçiler "bilinmeyen kaynaklara izin ver" seçeneğini açıp kurar.
- **Firebase App Distribution (önerilen):** Ücretsiz; testçilere e-postayla davet gider, güncellemeleri otomatik alırlar. Giriş için Firebase zaten kullanılacağından ek kurulum gerektirmez.
- Play Console dahili test için 25 $ (tek seferlik) gerekir.

### iOS (ücretsiz ama sınırlı)
- Ücretsiz Apple ID + Xcode (Mac gerekir) ile **yalnızca kendi cihazınıza** kurulum yapılabilir.
- Sınırlar: uygulama 7 günde bir yeniden yüklenmeli, aynı anda en fazla 3 uygulama kurulabilir, başkalarına dağıtılamaz (TestFlight ücretli hesap ister).
- **Önemli:** Ücretsiz hesapta **Apple ile giriş ve bildirimler çalışmaz.** Bunları test etmek için yıllık 99 $'lık hesap gerekir.

### Web / tarayıcı (en hızlı yol)
- Geliştirmenin çoğu `http://localhost:3000` ve Chrome'un mobil cihaz görünümüyle yapılabilir.
- Mevcut `oyun2` adresi web üzerinden arkadaşlarla test için kullanılmaya devam edebilir.
- Telefondan yerel sunucuya erişim için ücretsiz **Cloudflare Tunnel** veya **ngrok** ile geçici bir HTTPS adresi açılabilir.
- Capacitor canlı yeniden yükleme: `npx cap run android --livereload --external`. Koddaki değişiklik telefonda anında görünür.

### Sunucu ve veritabanı (ücretsiz katmanlar)
| Hizmet | Ücretsiz seçenek | Not |
|---|---|---|
| Kimlik | Firebase Auth (Spark planı) | Yeterli |
| Veritabanı | Supabase veya Neon PostgreSQL | Supabase projesi 1 hafta kullanılmazsa duraklatılır |
| Oyun sunucusu | Render ücretsiz plan (WebSocket destekli) | 15 dk boşta kalınca uyur; ilk bağlantı 30–60 sn gecikir. Test için yeterli, canlı kullanım için değil |
| Alternatif sunucu | Oracle Cloud sürekli ücretsiz VM | Kalıcı çalışır, kurulumu daha zahmetli |
| Hata izleme | Sentry ücretsiz katman | Yeterli |

### Önerilen yaklaşım
1. Geliştirmeye tamamen ücretsiz başlayın: web + Android + Firebase App Distribution + Render + Supabase.
2. **Google Play hesabını (25 $) Aşama 2 civarında alın.** Kişisel hesaptaki 14 günlük kapalı test süresi erken başlar.
3. **Apple hesabını (99 $) Aşama 3'te (Apple ile giriş geliştirilirken) alın.**

## 6. Karar bekleyen konular

1. Oyun sunucusu hangi platformda barındırılacak (Fly.io, Railway, VPS)?
2. iOS derlemesi için Mac var mı, yoksa bulut derleme mi kullanılacak?
3. Geliştirici hesapları kişisel mi, kurumsal mı açılacak?
4. ~~Tek oyunculu ve çok oyunculu ilerleme ortak mı, ayrı mı olacak?~~ Ortak (25 Aralık 2026).
5. Mağaza sürümünde misafir oyun kalacak mı? (Bugün hesapsız oynanabiliyor.)
6. Oyunda sohbet olacak mı? (Varsa moderasyon zorunlu.)
7. Gelir modeli (ücretsiz, reklam, uygulama içi satın alma) en baştan belirlenecek mi?
8. Desteklenecek diller (yalnızca TR mi, TR + EN mi)?
9. Web sürümü (oyun2) yayında kalacak mı?

## 7. Riskler

| Risk | Etki | Önlem |
|---|---|---|
| Apple 4.2 reddi ("web sarmalayıcı") | Yayın gecikmesi | Yerel giriş, haptik, çevrimdışı mod, akıcı dokunmatik deneyim |
| Mobilde canvas performansı | Kötü kullanıcı yorumları | DPR sınırı, varlık optimizasyonu, düşük cihazlarda test |
| Yeni sunucuya ve yerel uygulamaya geçişte regresyon | Oyun davranışı bozulur | Küçük adımlarla taşıma, mevcut testler, elle duman testi |
| Sunucu maliyetinin artması | Bütçe | Boş odaları kapatma, tick oranını ayarlama, izleme |
| Hile | Ekonomi bozulur | Sunucu otoritesi, economy_log, anomali kontrolü |
