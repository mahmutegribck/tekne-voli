# Tekne Voli

Marmara'da geçen, tarayıcıda çalışan balıkçılık oyunu. Tek başına veya bir odada en fazla sekiz kişiyle oynanır.

## Hızlı başlangıç

Node.js 22 veya üstü gerekir. Paketler bir kez kurulur; derlemeye veya ayrı bir veritabanı kurmaya gerek yoktur:

```sh
npm install
node server.cjs
```

Oyun `http://localhost:3000` adresinde açılır.

## Arkadaşlarla oyna

1. Biri **Oda aç** düğmesine basar.
2. Diğerleri aynı sunucuyu açıp ekrandaki altı karakterli kodu **Odaya katıl** alanına girer.

Aynı yerel ağdakiler `http://SUNUCU_IP:3000` adresini kullanır. İnternet üzerinden oynamak için sunucunun herkese açık bir HTTPS adresinde çalışması gerekir.

Odada tekneler, ağlar ve balık stokları ortaktır; para, yakıt, yükseltmeler ve ambar her oyuncuya özeldir. Oyuncunun ilerlemesi tek oyunculuda ve bütün odalarda ortaktır.

## Klasörler

| Klasör | İçerik |
|---|---|
| `client/` | Tarayıcıdaki oyun. Kod `client/src` modüllerinde, giriş noktası `main.js` |
| `server/` | Node sunucusu (`index.cjs`) ve PostgreSQL tabloları (`schema.sql`). Kökteki `server.cjs` yalnızca Node sunucusunu başlatır |
| `shared/` | İstemci ve sunucunun ortak kuralları, oda motoru, harita verisi ve oyun ayarları (`game-config.json`) |
| `scripts/` | Harita ve sürü verisini üreten betikler |
| `tests/` | Testler |

## Komutlar

Önce `npm install` çalıştır.

| Komut | İşlev |
|---|---|
| `node server.cjs` | Yerel sunucu; geliştirme ve testin ana yolu |
| `npm run dev` | Anında yenilenen Vite sunucusu (`http://localhost:5173`) |
| `npm run build` | `dist/` klasörünü üretir |
| `npm run build:css` | Tailwind çıktısını yeniden üretir |
| `npm run lint` | ESLint denetimi |
| `npm test` | Bütün testler, kısa çıktıyla |
| `npm run format -- <dosya>` | Dosyayı Prettier ile biçimlendirir |

## Belgeler

- [Geliştirme](docs/gelistirme.md): yerel sunucu, veritabanı, testler, CSS ve veri üretimi
- [Mimari](docs/mimari.md): oturumlar, sunucu istekleri, modüller
- [Oyun kuralları](docs/oyun-kurallari.md): balıklar, hava, avlanma, ekonomi ve ilgili dosyalar
- [Dağıtım](docs/dagitim.md): Render ve Neon'da test sunucusu, GitHub Actions
- [AGENTS.md](AGENTS.md): yapay zekâ araçları için çalışma kuralları

Planlar: [mobil mağaza ve hesap sistemi](docs/plan.md), [Google girişi](docs/google-girisi-plani.md), [seviye sistemi](docs/seviye-plani.md).
