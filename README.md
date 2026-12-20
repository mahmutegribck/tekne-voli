# Tekne Voli

## Sunucuya otomatik dağıtım

`.github/workflows/deploy-preprod.yml`, `preprod` dalına her push sonrasında oyun dosyalarını FTPS üzerinden yalnızca `/httpdocs/oyun2` dizinine yükler. Geliştirme ve yerel testler doğrudan `preprod` dalında yapılır.

GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yolundan `FTP_PASSWORD` adlı secret oluşturup FTP parolasını değer olarak girin. Parolayı kod veya commit içine yazmayın. `preprod` dalına push yaptıktan sonra **Actions** sekmesindeki **Deploy preprod to oyun2** çalışmasını kontrol edin.

Dağıtım yalnızca `index.html`, `marmara_map_data.js`, `marmara_vector_data.js` ve `Sea_of_Marmara_map.png` dosyalarını yükler. Yeni oyun dosyası eklenirse iş akışındaki `files` listesine ekleyin.
