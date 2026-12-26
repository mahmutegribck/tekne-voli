# Tekne Voli çalışma kuralları

Projenin tanıtımı [README.md](README.md), ayrıntılar `docs/` içindedir. Yalnızca işle ilgili belgeyi oku:

- Oturum, sunucu istekleri veya modül yapısı: `docs/mimari.md`
- Bir oyun kuralı veya kuralın yeri: `docs/oyun-kurallari.md`
- Yerel veritabanı, CSS, testler veya harita verisi: `docs/gelistirme.md`
- GitHub Actions, Render veya Neon kurulumu: `docs/dagitim.md`

## Dal ve yerel çalışma

- Geliştirme ve yerel testler için doğrudan `preprod` dalını kullan.
- `preprod` dalına yapılan push, testler geçerse Render'daki test sunucusunu günceller. Kullanıcı açıkça istemedikçe push yapma.
- Uygulamayı yerel olarak test ederken proje dizininde `node server.cjs` komutuyla sunucuyu başlat ve uygulamayı `http://localhost:3000` adresinden aç.

## Kod

- Oyun kuralları yalnızca `shared/` içinde durur; sunucu ve tarayıcı aynı dosyaları çalıştırır. Kuralın ikinci bir kopyasını yazma.
- `client/assets/css/app.css` dosyasını elle düzenleme; yeni Tailwind sınıfından sonra `npm run build:css` çalıştır.
- Harita, liman, resif veya yasak alan değişirse verileri `docs/gelistirme.md` içindeki sırayla yeniden üret.

## Test

- Yalnızca değişen kodla ilgili dosyayı çalıştır: `node --test --test-reporter=dot tests/<ad>.test.cjs`.
- Birden çok alanı etkileyen değişikliklerde iş bitince bir kez `npm test` çalıştır.
- Belge, stil ve metin değişikliklerinde test gerekmez.
- İstemci modüllerinin import veya export satırları değiştiyse `npm run build` ile denetle.
- Yeni testi yalnızca mevcut testlerin yakalamadığı gerçek bir hata riski için ekle; sabit değerleri veya tek satırlık formülleri tekrar eden test yazma.

## Belgeler

- Davranış değişirse ilgili `docs/` dosyasını güncelle. README'ye ayrıntı ekleme.
- Aynı bilgiyi iki belgeye yazma; bağlantı ver.
