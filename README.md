# Tekne Voli

## Sunucuya otomatik dağıtım

`.github/workflows/deploy-preprod.yml`, `preprod` dalına her push sonrasında oyun dosyalarını FTPS üzerinden yalnızca `/httpdocs/oyun2` dizinine yükler. İş akışı `dev` dalında hazırlanır; kullanıcı `dev` dalını `preprod` dalına birleştirdiğinde etkinleşir.

GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yolundan `FTP_PASSWORD` adlı secret oluşturup FTP parolasını değer olarak girin. Parolayı kod veya commit içine yazmayın. Ardından `dev` değişikliklerini `preprod` dalına birleştirin ve **Actions** sekmesindeki **Deploy preprod to oyun2** çalışmasını kontrol edin.

Dağıtım yalnızca `index.html`, `marmara_map_data.js`, `marmara_vector_data.js` ve `Sea_of_Marmara_map.png` dosyalarını yükler. Yeni oyun dosyası eklenirse iş akışındaki `files` listesine ekleyin.
