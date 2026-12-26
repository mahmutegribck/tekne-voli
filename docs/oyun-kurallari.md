# Oyun kuralları

Her kuralın nasıl işlediği ve hangi dosyada olduğu. Kurallar `shared/` içindedir; sunucu ve tarayıcı aynı dosyaları çalıştırır.

## Balıklar

### Sürülerin yeri

Her yeni oda ve tek oyunculu oyun, sürülerini `shared/shoal-spots.json` içindeki noktalara rastgele dağıtır. Tükenen bir sürü yenilenirken yeni bir noktada çıkar; azalmış sürü yerinde kalır. Resif, koruma alanı ve liman çevresindeki sürüler `shared/room-shoals.json` içindeki yerlerinde sabittir. Odadaki bütün oyuncular aynı yerleri görür. Sürü büyüklükleri her yeni denizde rastgele belirlenir. Bir türün toplam stoku başlangıcın yarısının altına düşerse o türün eksilen sürüleri yenilenir.

Yerleştirme kuralı `shared/room-rules.js` içindedir.

### Balık hareketi

Tek oyunculu kaçış, sürüye dönüş, hız sınırı ve ağdan sekme hesabı `room-rules.js` içinde ortaktır. Çok oyunculu sunucu balıkların hızını ve konumunu saklayıp 50 ms adımlarla ilerletir; istemciler sunucudan gelen hareketi yumuşatarak gösterir. İki mod açıklık ve derinlik kaybını, av kapasitesini ve yuvarlamayı aynı av servisiyle hesaplar. Odada ağ kapanınca içindeki balıklar sunucuda belirlenir ve avlanan balıklar ortak stoktan düşülür.

Balıkların görünüşünü `client/src/render/fish-schools.js` çizer: kuyruk vuruşu hıza bağlıdır, derindeki balık soluk ve bulanıktır, dönen sürü gün ışığında parlar, sığ suda dibe gölge düşer. Hareketli saatindeki ve ağda sıkışan balıklar sudan sıçrar. Çizimdeki derinlik avı etkilemez.

### Hareketli saatler

Türlerin saatleri `speciesHours` içindedir. Bu saatlerde balık tekneyi %30 daha geç fark eder ve %40 daha sığda yakalanır; suda halka bırakır, sonarda parlar. Hesap `shared/room-rules.js` içindeki `speciesActivity` işlevindedir.

### Göç mevsimi

Her türün bazı aylarda akın ettiği bölgeler vardır; bölgeler ve aylar `shared/game-config.json` içindeki `migration` alanındadır. Yer değiştiren sürülerin yaklaşık yarısı göçmendir (`isMigratory`): ay başında türünün akın bölgesindeki en yakın noktalara tam stokla varır, akın bitince kalan balığıyla denize dağılır. Bir teknenin yakınındaki sürü, tekne uzaklaşana kadar yerinde kalır. Resif, koruma alanı ve liman çevresindeki sürüler göçmez. Akınlar göstergede, Balık rehberinde ve haritanın uzak görünümünde yazar.

Kurallar `shared/room-rules.js` içindeki `migrateShoals` ile `shared/player-rules.js` içindeki `migrationArea` işlevlerindedir.

### Yunuslar

Yunuslar 3–7’li gruplar halinde balık sürülerinin çevresinde gezer. Yaklaşık 900 birim yakınlarında ağ çevrilirse ağ toplanana kadar saldırırlar: ağı yırtar (hasarın %60'ı kadar balık kaçar ve tek av sınırı aynı oranda düşer, %100 hasarda av kaybedilir) ve halkadaki balığı yerler. Toplam zarar saldıran sayısının 0,8'inci kuvvetiyle artar; ağ kalitesi yırtılmayı azaltır.

Yırtık yalnızca o avı etkiler. Saldırı sırasında Ağı Kes düğmesi o ana kadar toplanan payı kurtarır; ağ henüz kapanmadıysa av bırakılır. Tersanedeki yunus kovucu yunusların saldırı mesafesini üç seviyede sıfıra indirir.

Hangi grubun saldırdığını, ısırıkları, hasarı ve yenen balığı sunucu belirler. Hesap `shared/dolphin-rules.js` içindedir; ayarlar `shared/game-config.json` içindeki `dolphins` alanındadır. Sunucu her yunusun sıradaki ısırığının saatini ve hedefini `attack` ile gönderir, `client/src/game/predators.js` bunu canlandırır.

Saldırı ve ağ toplama, isteklerdeki `clock` (oyunun duraklamadan geçen süresi) ile ilerler. Yırtığın ava etkisi `shared/fishing-service.js`, çizim `client/src/render/predators.js` içindedir.

Odada avcılar ortaktır. Gruplar oda kodundan seçilir, gezinti rotası sunucu saatinden hesaplanır; bu yüzden bütün oyuncular aynı avcıları aynı yerde görür. Her oyun ayında gruplar dalar ve başka bir sürünün çevresinde yüzeye çıkar. Balıklar gezinen avcılardan iki modda da aynı kuralla kaçar. Yırtıklar ve son ısırıklar da `sync` ile paylaşılır. Ağın sahibi yunusların konumlarını yalnızca öteki oyunculara gösterilsin diye `sync` ile gönderir; sunucu bir grubu aynı anda tek oyuncuya verir. Yenen balık, av kaybedilse bile ortak stoktan düşer.

Avcı grubu hesapları ile `claimPredators`, `netDamage` ve `takeShares` işlevleri `shared/room-rules.js` içindedir.

## Deniz ve hava

### Saat, gece ve fener

Bir oyun günü 10 dakika sürer (bir oyun saati 25 saniye) ve oyun ayıyla birlikte gece yarısı başlar. Hava 18.00-20.30 arasında kararır, 05.00-07.00 arasında aydınlanır. Odada saat sunucudan gelir, herkes aynı saati görür.

Fener, hava kararınca çıkan **Fener** düğmesi veya F tuşuyla açılıp kapanır. Açıkken teknenin önünü aydınlatır ama huzmeye giren balıkları kaçırır. Kapalıyken balıklar tekneyi gündüze göre daha kısa mesafeden fark eder; karanlıkta yüzen balıklar suda yakamoz bırakır. Tersanedeki fener yükseltmesi görüş menzilini uzatır, ürkütme menzili (`lampRange`) değişmez; son seviyedeki kırmızı ışık balığı %60 daha az ürkütür. Seyir, liman, şamandıra ve deniz feneri ışıkları balıkları etkilemez.

Saat, karanlık düzeyi ve kaçış hesabı `shared/room-rules.js` içindedir.

Ay sekiz oyun gününde bir döner; evre öğlen değişir ve gece boyunca aynı kalır. Dolunay geceyi aydınlatıp suya gümüş bir ışık yolu düşürür ama yakamozu zayıflatır, yeni ay tersini yapar. Bulutlu hava ay ışığının çoğunu keser. Evre oda saatinden hesaplandığı için herkes aynı ayı görür. Ay ışığı feneri kapalı tekneyi ele verir: balık açık dolunayda tekneyi gündüzkü mesafenin %75'inden, zifiri gecede %45'inden fark eder.

Hesap `shared/player-rules.js` içindeki `moonPhase` ve `moonLight` işlevlerindedir. Rehberdeki Ay takvimi sekiz gecenin evresini ve havasını gösterir. Açık havada gündüz ve dolunayda geçen bulut gölgelerini ve açık gecelerdeki yıldız kaymasını `client/src/render/night-sky.js` çizer.

Gölgeler güneş alçaldıkça uzar ve sağa yatar, gün doğumu ve batımında kara, limanlar ve tekneler ısınır; bulut ikisini de zayıflatır. Yön, boy ve renk `client/src/render/daylight.js` içindedir. Görseller sol üstten aydınlandığı için gölge sabahları da sağa düşer.

Işıkları `client/src/render/night.js` çizer, fener davranışı `client/src/game/lamp.js` içindedir.

### Köylerin ışığı

Kıyıdaki yedi köyün ışığı gece denize vurur ve balıklar aydınlık sudan açığa çekilir; hava aydınlanınca geri gelirler. Sürü kendi dolaşma alanından çıkmaz, bu yüzden alanı bütünüyle ışıkta kalan sürü yerinde kalır. Limanım'ın çevresinde köy yoktur; ona en yakın köyün ışığı, yeni oyuncunun balığı kaçmasın diye dar tutulur.

Işıkların yeri ve yarıçapı `shared/land.json` içindeki `towns` satırlarının `light` alanındadır ve `scripts/generate-land.cjs` içindeki `TOWNS` tablosundan gelir; kural `shared/room-rules.js` içindeki `leaveShoreLight` işlevidir. Karayı ve ışıkları `client/src/render/land.js` çizer.

### Hava

Takvim `shared/game-config.json` ve `shared/player-rules.js` içindedir. Sis görüşü daraltır; rüzgârlı hava ve fırtına tekneyi sürükler (`navigation.js`; otomatik seyir bunu dengeler), fırtına ayrıca yıpratır; liman çevresini etkilemezler. Bütün oyuncular oda saatine göre aynı havayı görür. Saatin altında sıradaki hava ve kalan süre, "Detaylar"da sonraki üç dilim yazar (`getForecast`). "Detaylar" yalnızca o an geçerli bilgiyi gösterir: gece ay evresi, akıntının içindeyken akıntı, takılı ağın tuttuğu türlerin hareketi ve göçü, ambardaki türler (`client/src/ui/hud.js`); fırtınaya 2 dakika ve 30 saniye kala uyarı çıkar (`client/src/game/forecast.js`).

Poyraz kuzeydoğudan, lodos güneybatıdan eser. Hangi dilimde hangisinin estiği `seasonWinds`, yönleri `winds`, şiddeti (bofor) ve sürükleme hızı `weather` alanındadır (`windAt`). Rüzgârın yönü, adı ve şiddeti hızın altında kısaca, "Detaylar"da açık yazar; ok estiği yönü gösterir, tekneyi sürüklerken yazı sararır.

Dalgalar, yağış, köpük ve bulut gölgeleri rüzgârın estiği yöne (`windAngle`) göre çizilir; bu, teknenin sürüklendiği yöndür. Hava değişince deniz yeni yöne 12 saniyede döner; duman ve şamandıra bayrağı da onunla döner (`seaWind`, `game/calendar.js`). Harita yazıları, rota ve tabelalar bulut gölgesinin üstünde kalır. Köpüklü tepeler sert rüzgârda seyrek, fırtınada sık çıkar. Şimşeğin ışığı ve gök gürültüsü aynı saatten hesaplanır (`lastLightning`); cihazda hareket azaltma açıksa ışık ve şimşek gösterilmez.

Yağmur ve kar da sis ve fırtına gibi dilimin başında 15 saniyede güçlenir, sonunda aynı sürede diner (`weatherStrength`). Karlı havada kara 100 saniyede beyazlar, hava dönünce örtü 140 saniyede erir (`snowCover`, `game/calendar.js`). Örtü yalnızca görüntüdür; `client/src/render/snow.js` çizer.

### Boğaz akıntısı

Akıntı doğudan kuzeydeki derin oluğu izler, batıdaki iki ada arasından güneye hızlanarak geçer. Yolu, genişliği ve hızı `shared/game-config.json` içindeki `current` alanındadır. Tekneyi ve atılmakta olan ağı birlikte sürükler; ağ toplanırken, liman çevresinde ve ücretli hızlı gidişte etkisizdir. Otomatik seyir yana kaymayı dengeler, yalnızca hızı ve süresi değişir.

Sunucu mazotu suya göre gidilen yoldan hesaplar: akıntıyla gidince aynı yol daha az, karşısında daha çok yakar; motoru çalıştırmadan sürüklenmek mazot harcamaz. Tekneyi iten rüzgâr da aynı kurala uyar; rüzgârın itmediği liman çevresinde ve otomatik seyirde mazotu değiştirmez (istekteki `autopilot` alanı). Hesap `shared/player-rules.js` içindeki `currentAt` ve `moveBoat` işlevlerindedir. Sudaki izleri `client/src/render/current.js` çizer.

### Kel taşlar ve mercan başları

Yerleri `shared/rocks.json` içindedir. Harita, limanlar veya resifler değişirse `node scripts/generate-rocks.cjs` ile yeniden üretilir. Çarpışma ve rota payı `client/src/game/rocks.js`, çizim `client/src/render/rocks.js` içindedir. Uzak görünümde harita işareti, sonarda kehribar rengi yankı olarak görünür; otomatik seyir ve hızlı gidiş taşların çevresinden dolaşır. Halkada kalan her taş ağı yırtar (`netRocks`, `rockSnags`); bunu sunucu hesaplar. Her kel taşın çevresinde sabit bir lüfer sürüsü gezer: `shared/room-shoals.json` sonundaki `"tas"` satırlarını aynı betik yazar.

### Martılar ve yakamoz

Yalnızca görüntüdür; yakamozu balıklar, yunuslar ve teknenin dümen suyu bırakır, parlaklığı ay ışığına bağlıdır. `client/src/render/surface-signs.js` çizer. Martılar hareketli sürülerin tamamını, durgunların yaklaşık yarısını gösterir.

## Avlanma

### Mercan resifleri ve av yasağı

Resiflerin yeri, biçimi, balık türleri ve yasak takvimi `shared/reefs.js` içindedir; görünümleri `client/src/render/reefs.js` çizer. Her resifte üçü ana, ikisi ikinci türden beş sürü yaşar.

Her oyun ayında (10 dakika) sıfır, bir ya da iki resif ava kapanır. Seçim ay numarasından üretildiği için bütün oyuncular aynı yasağı görür; Liman Resifi hiç kapanmaz.

Kapalı resifte veya koruma alanında ağ atmadan önce, ağ sudayken böyle bir alana girilince ve ağın bulunduğu yerde yasak başlayınca onay istenir; ağı toplayan ceza almaz. Aynı avda her yasak alan ayrı denetlenir. Sahil Güvenlik %70 ihtimalle yakalar ve bakiyenin %25'ini ceza keser; ambara ve tekneye dokunmaz. Yasak ağ tekneye alınana kadar geçerlidir.

Alanların sınırları `shared/fishing-reserves.json`, oranlar `shared/reserves.js` içindedir. Zarı sunucu atar ve cezayı kendi bildiği bakiyeden keser (`patrol` isteği); denetlenmemiş ya da yakalanmış av `capture` ve `catch` isteklerinde kabul edilmez. Misafir oyununda aynı motor tarayıcıda çalışır. Yeni ayda resif sürüleri en az yarısına, yasaktan çıkan resifte tamamına toparlanır.

Resif değişince yapılacaklar: [harita verisini yeniden üretme](gelistirme.md#harita-verisini-yeniden-üretme).

### Ortak ağ

Odada iki oyuncu ağlarını yan yana başlatıp teknelerini buluşturunca iki ağ tek halka olur. Halkadaki balık sırayla paylaşılır, ikisinin de tek av sınırı %50 artar ve herkes kendi payını toplar (`jointHaul`). Kapatan istek `partner` alanını taşır; ortak bunu `sync` yanıtındaki `joint` alanından öğrenir. Kural `shared/fishing-service.js` (`joinNets`, `shareFish`) ve `shared/room-engine.js` (`captureNet`) içindedir.

### Sonar

Sonar sürüleri tarama çizgisi üzerlerinden geçince gösterir; yankı bir sonraki tura kadar söner. Saldıran avcılar taramayı beklemeden görünür. Fırtına paraziti artırır. Tersanedeki her yükseltme menzili, tarama hızını ve netliği artırır; 2. seviye en yakın sürünün mesafesini, 3. seviye türünü, 5. seviye miktarını da yazar. Çizim `client/src/render/sonar.js`, seviye değerleri `client/src/game/upgrades.js` içindedir.

## Tekne ve ekonomi

### Gövde ve onarım

Açıkta fırtına, kıyıya ve taşa çarpma tekneyi yıpratır; %70'in altında tekne yavaşlamaya başlar, en kötü durumda hızının %40'ını yitirir. Yalnızca Tersane onarır, ücret teknenin fiyatıyla artar. Yıpranma her tekne için ayrı tutulur (`boatWear`). Ayarlar `shared/game-config.json` içindeki `wear` alanında, hesap `shared/player-rules.js` içindeki `wearBoat` işlevindedir. Çarpmayı istemci bulur (`client/src/game/hull.js`) ve oturum boyunca biriken hasarı `impact` alanıyla bildirir. Liman çevresinde ve otomatik seyirde çarpma hasar vermez. Tersanedeki **Kaplama** donanımı bütün hasarı seviye başına %13 azaltır. Çizikler, yamalar, duman ve yan yatma yalnızca görüntüdür (`client/src/render/boats.js`).

### Ağırlık, hızlanma ve süzülme

Tekne gaz verilince kademeli hızlanır, gaz kesilince süzülerek durur. Büyük gövde ve dolu ambar ikisini de uzatır; boş kıyı sandalı yaklaşık 2,5 saniyede tam yola çıkar. Ambardaki yük azami hızı doluluk oranında, en çok %20 düşürür ve dönüşü ağırlaştırır; ambar yükseltmesi aynı yükün etkisini azaltır. Mezada çıkan balık satılana kadar ağırlık yapar.

- Keskin dönüş yol kaybettirir, geniş kavis ettirmez. Engele dayanan tekne yol biriktirmez. Ağ kapanınca ağ tekneyi olduğu yerde tutar.
- Otomatik seyir gazı varıştan önce keser ve noktaya süzülerek yanaşır.
- Mazot sudaki hıza göre yanar. Mazotu biten tekne kalan hızıyla süzülür.

Ayarlar `shared/game-config.json` içindeki `handling` alanında, hesap `shared/player-rules.js` içindeki `loadSpeed` ve `nextSpeed` işlevlerindedir. Tekneyi `client/src/game/navigation.js` yürütür. Sunucu yükün düşürdüğü azami hızı uygular, hızlanmayı denetlemez.

### Ekonomi ayarları

Balık, ağ, tekne ve donanım fiyatları `shared/game-config.json` içindedir; sunucu ve arayüz aynı dosyayı okur. Oyun 15.000 TL ile başlar.

### Limanlar

Bütün limanların adı, tabelası, yeri, türü, bina tipi, mazot satışı ve fiyat bilgisi `shared/game-config.json` içindeki `ports` alanındadır; harita, liman rehberi ve sunucu bu listeyi okur. `shore` alanı olmayan liman yüzer istasyondur. Kayıtlar ve siparişler limanı `key` ile tanır, bu yüzden `key` değiştirilmez.

Balık alıcısının fiyatı `basePercent` ile başlar ve evden uzaklaştıkça yükselir; `specialty` türüne 12 puan eklenir. Beş dakikalık piyasa dalgası ve sırayla dönen avantajlı alım bunun üzerine biner (`marketPrices`). Mazot Limanım'da, Balıklı Ağcısı'nda ve yüzer istasyonlarda satılır.

### Sabah hali

05.00-08.00 arasında balık fiyatları %20 yükselir (`morningMarket`).

### Buz

Teknedeki balığın o anki tazeliğini korur, artırmaz. Tazelik hesabı `shared/player-rules.js` içindeki `advanceCargo` işlevindedir.

Oyun kapalıyken ya da arka plandayken ambar bekler: balık bozulmaz, buz erimez (`pauseCargo`). İstemci arka planda olduğunu isteklerdeki `away` alanıyla bildirir; 12 saniyeden uzun süre istek gelmezse de aynı kural işler. Sipariş süreleri ve mezatlar durmaz.

### Avdan satışa kısa yol

Av sonucu, yol ücreti ve mazot düşülünce en çok kazandıran alıcıyı önerir (`client/src/game/trade.js`). Düğmesi hızlı gidişi başlatır, paraya yetmezse ücretsiz rota çizer. Rota bitince teslim edilecek sipariş varsa siparişler, ambarda balık varsa alıcının satış ekranı kendiliğinden açılır (`arriveVoyage`). Satıştan sonra **Av yerine dön** son başarılı avın yerine rota çizer.

### Sıradaki hedef

Göstergenin altındaki tek satır ilk avda ne yapılacağını, sonra sıradaki alım için birikimi yazar: önce ilk ambar yükseltmesi, ardından tekneler ve istedikleri makineler. Yeni oyuncuya ve ambarı en az %90 dolana satışı hatırlatır. Yeri olan hedefe dokununca rota çizilir; bütün tekneler alınınca satır kalkar. Hedef oyuncunun durumundan bulunur, kaydedilmez (`client/src/game/goals.js`).

### Liman siparişleri

Her gün 08.00 ve 20.00'de üç teklif gelir, en çok ikisi aynı anda alınabilir. Kurallar `shared/player-rules.js` içindedir. Ödeme teslim anındaki en iyi fiyatın %30-45 üstündedir. Siparişler oyuncuya özeldir, odada paylaşılmaz.

### Balık mezadı

Oyuncu bir balık alıcısının iskelesinde, ambarındaki bir türü seçtiği miktar ve açılış fiyatıyla (piyasanın %80, %100 ya da %120'si) satışa çıkarır. Teklif odadaki herkese her yerden açıktır; üç hal tüccarı da artırır, bu yüzden mezat tek oyunculuda da çalışır. Mezat 60 saniye sürer, son 10 saniyede gelen teklif süreyi 10 saniyeye uzatır. Teklif en az %5 artar ve piyasa değerinin iki katını aşamaz.

- En yüksek teklif satışı alır, satıcıdan %5 komisyon kesilir. Alıcı oyuncunun balığı doğrudan ambarına gelir; onu siparişte, kooperatifte ya da başka bir alıcıda kullanabilir. Teklif yoksa balık satıcıya döner.
- Tüccarların sınırı piyasa değerinin %85-135'idir ve 5 dakikalık piyasa dönemi boyunca değişmez. Yüksek açılış daha çok kazandırır ama balık satılmayabilir.
- Mezattaki balığın tazeliği sabitlenir ve satılana kadar ambarda yer tutar. Öndeki teklifin parası ve ambar yeri ayrılır, geçilince geri verilir.
- Satıcı odadan çıkarsa mezat iptal olur. Öndeki oyuncu çıkarsa sıra, parası ve yeri hâlâ yeten önceki teklife geçer.
- Her oyuncunun aynı anda tek mezadı olur.

Kural `shared/auction-rules.js` içindedir; ayarlar `shared/game-config.json` içindeki `auction` alanındadır. Arayüz `client/src/ui/auction.js` içindedir.

### İmdat çağrısı

Her fırtınanın 20. saniyesinde bir tekne yardım ister. Yedeğe alıp 4 dakika içinde herhangi bir iskeleye çeken ödülü alır; çekerken hız %60'a iner, ağ atılamaz, hızlı gidiş yapılamaz. Görev siparişler gibi oyuncuya özeldir. Ayarlar ve yerler `distress` alanında, kural `distressCall` işlevinde, arayüz `client/src/game/distress.js` içindedir. Yerleri `generate-rocks.cjs` seçer. Çağrı sürerken bölge açılırsa tekne yerinde kalır (`accessBefore`).

### Kaptan seviyesi

Oyuncu avdan, sipariş ve kooperatif tesliminden, ilk kez yakaladığı türden, başarımlardan, günlük görevlerden ve kupa balığından deneyim puanı (DP) kazanır. Hareketli saatte ve gece, siste ya da fırtınada yapılan av daha çok puan verir. Her seviye para ödülü ve belirli seviyelerde unvan kazandırır; yeni [deniz bölgelerini](#deniz-bölgeleri) ve ağları açar. DP düşmez.

Balıklı Ağcısı bir ağı ancak oyuncunun kendi seviyesi yetince satar; odadaki deneyimli arkadaş ağ kilidini açmaz. Seviyeler `shared/game-config.json` içindeki `nets` alanındadır (`level`).

Seviye, görev, ikram ve kupa balığı kuralları `shared/captain-rules.js` içinde, sayılar `shared/game-config.json` içindeki `captain` alanındadır. Durum oyuncunun kaydındaki `captain` alanında tutulur; seviye kaydedilmez, DP'den hesaplanır. Ekran `client/src/ui/captain.js`, duyurular `client/src/game/captain.js` içindedir.

### Deniz bölgeleri

Deniz altı bölgeye ayrılır; Limanım'ın çevresi baştan, ötekiler seviyeyle açılır. Bölgelerin sınırı, adı ve seviyesi `shared/game-config.json` içindeki `regions` alanındadır.

- Tekne kapalı bölgeye giremez ve sınırda durur, ceza kesilmez. Rota ve hızlı gidiş kapalı bölgeden geçmez; akıntı ve rüzgâr da tekneyi içeri sürüklemez. Sunucu sınırı aşan hareketi kabul etmez (`canSail`).
- Kapalı bölgedeki limandan sipariş gelmez, fiyatı ödemelere katılmaz; imdat çağrısı ve yardımcı da açık bölgelerdedir.
- Odada bölgeleri en yüksek seviyeli oyuncu herkese açar (`updateAccess`). Siparişler yine oyuncunun kendi seviyesine göre gelir. O oyuncu çıksa da açılan bölge oda boşalana kadar açık kalır; sunucunun yeniden başlaması bunu değiştirmez. Kaydı kapalı bölgede kalan tekne sonraki girişte Limanım'dan başlar.
- Balık yenilenmesi yalnızca açık bölgelerin stokuna bakar. Açık denizde bir türün hareketli sürüleri `minOpenShoals` sayısının altındaysa kapalı bölgeden sürü taşınır (`fillOpenSea`).

Haritadaki pus yalnızca denizi örter, karalar açık kalır; pus ve sınır şamandıraları `client/src/render/regions.js`, sınırda durma ve duyurular `client/src/game/regions.js` içindedir.

### Günlük görevler ve liman ikramı

Her gün av, denizcilik ve ticaret gruplarından birer görev gelir. Gün Türkiye saatine göre döner ve görevler herkese aynıdır; kiloyla ölçülen hedefler oyuncunun ağına ve en büyük avına göre belirlenir. Biten görev hemen ödenir, üçü de bitince bir ödül daha verilir.

Oyuna girilen her gün bir ikram alınır (`claimGift`). Yedi ikram sırayla döner; atlanan gün sırayı sıfırlamaz. İkram hazırsa Kaptan ekranı günde bir kez kendiliğinden açılır, yeni oyuncuda ilk avdan sonra başlar.

### Kupa balığı

Her avda yakalanan her türün en iri balığı tartılır ve rekoru saklanır. Büyük avda iri balık daha olasıdır; türünün en irilerinden biri kupa balığı sayılır ve ödül kazandırır. Ağırlığı sunucu belirler (`weighFish`).

### Odada ekip

**Ekip** paneli davet bağlantısını, hazır işaretleri ve o girişte tutulan balığa göre sıralamayı gösterir. `?oda=KOD` bağlantısı katılma formunu kodla açar. İşaretler `shared/game-config.json` içindeki `signals` listesindendir; serbest metin gönderilemez ve iki işaret arasında 3 saniye beklenir. Panel `client/src/ui/crew.js`, gelen işaretler `client/src/game/signals.js` içindedir.

### Av defteri

Kayıtlar ve başarım ödülleri `shared/player-rules.js` içindedir. Siparişler ve defter oyuncunun kaydında tutulur.

## Ses ve performans

### Motor sesi

Her makinenin silindir sayısı, devir aralığı, takırtısı ve turbosu ayrıdır (`client/src/engine-sound.js`). Devir ve ses düzeyi gazı ve teknenin hızını birlikte izler: kalkışta yükselir, süzülürken düşer; joystick ile otomatik seyir aynı sesi verir. Tekne dururken, mazot bitince, oyun duraklayınca, 3× seyirde ve ücretli hızlı gidişte motor susar.

### Düdük

**📯** düğmesi veya H tuşu düdüğü çalar. Her tekne boyunun düdüğü ayrıdır: küçük tekneninki tiz ve kısa, büyüğünki pes ve uzundur (`client/src/boat-horn.js`). Odadakiler düdüğü uzaklığa göre kısılmış ve geldiği yönden duyar. Menzil ve bekleme süresi `shared/game-config.json` içindeki `horn` alanındadır. Düdük balıkları ürkütmez.

### Irgat ve telsiz

Ağ toplanırken ırgat çalışır; av ağırlaştıkça yavaşlar ve pesleşir (`client/src/winch-sound.js`). Fırtına uyarısı, imdat çağrısı ve odadaki işaretler telsiz sesiyle gelir.

### Hız göstergesi

Üst paneldeki hız, teknenin sudaki hızıdır ve Tersane'deki azami hızla aynı knot ölçeğini kullanır (1 knot = saatte 1 deniz mili). Ambardaki yükün azami hızı düşürme oranı hızın altında, akıntı "Detaylar"da yazar. 3× seyir ve hızlı gidiş zamanı hızlandırdığından gösterge teknenin kendi seyir hızında kalır.

### Ortam sesleri

Dalga, yağmur, rüzgâr, martı, gök gürültüsü ve limanlara yaklaşınca duyulan uğultu `client/src/audio.js` içinde üretilir, ses dosyası yoktur. Motor, ortam ve efekt düzeyleri Ayarlar'dan ayrı ayrı değiştirilir.

### Pil kullanımı

Kare hızı 60 FPS ile sınırlıdır, Ayarlar'daki pil tasarrufu bunu 30'a indirir (`client/src/core/frame-rate.js`). Sahne çözünürlüğü kare süresine göre 1,25x–2x arasında kendiliğinden ayarlanır, ekranın kendi yoğunluğunu aşmaz (`client/src/core/render-scale.js`). Ana menü, liman ekranları ve balık rehberi açıkken sahne çizilmez (`main.js`). Ses kapalıyken ve sekme arka plandayken AudioContext askıya alınır.
