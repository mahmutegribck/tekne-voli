# Tekne Voli

## Arkadaşlarla oyna

Node.js 22 veya üstüyle proje dizininde `node server.cjs` çalıştır. Oyunu
`http://localhost:3000` adresinden aç ve **Oda aç** düğmesine bas. Arkadaşların
aynı sunucuyu açıp ekrandaki altı karakterli kodu **Odaya katıl** alanına girer.
Bir odada en fazla sekiz oyuncu olabilir.

Aynı yerel ağda arkadaşların `http://SUNUCU_IP:3000` adresini kullanabilir.
İnternet üzerinden oynamak için Node.js sunucusunu herkese erişilebilir bir
HTTPS adresinde çalıştır. Barındırma ortamı gerekirse `PORT` ve `HOST` değerlerini
belirleyebilir.

Tekneler, ağlar ve sürü stokları oda içinde paylaşılır. Tükenen bir sürü
90 saniye sonra yenilenir. Para, yakıt, yükseltmeler ve ambar tarayıcıya kaydedilir.
Tek oyunculu ve çok oyunculu kayıtlar ayrıdır. Oda ve balık stokları sunucu
yeniden başlatıldığında sıfırlanır. Boş odalar yaklaşık 10 dakika sonra kapanır.
