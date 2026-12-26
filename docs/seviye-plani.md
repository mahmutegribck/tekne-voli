# Seviye sistemi planı

Tarih: 25 Aralık 2026 · Durum: 1. aşama, 3. aşama (bölgeler) ve 5. aşamanın günlük görev ile unvanları uygulandı; geçerli kurallar [burada](oyun-kurallari.md#kaptan-seviyesi). Ağ alma kilitleri de uygulandı; tekne, donanım ve ağ kalitesi kilitleri ile uzmanlıklar uygulanmadı.

## 1. Temel fikir

- **Para** neyi *satın alabildiğini*, **seviye** neye *erişebildiğini* belirler. İkisi de gerekir.
- Deneyim puanı (DP) balık tutarak, sipariş ve başarımlarla kazanılır. Para harcamak veya pahalıya satmak DP vermez.
- Her seviye bir şey kazandırır: yeni alan, tekne, ağ, donanım, sipariş hakkı ya da uzmanlık puanı.
- Seviye ve DP hiç düşmez. Ceza ve kurtarma yalnızca parayı etkiler.
- İlk sürümde 30 seviye vardır.

## 2. Deneyim puanı

| Kaynak | DP | Not |
|---|---|---|
| Av | Tekneye alınan balığın taban değeri / 1.000 | Hava, sabah hali ve tazelik etkilemez |
| Zor koşul | Hareketli saat +%10; gece, sis veya fırtına +%25 | Toplam en çok +%50 |
| Liman siparişi | Balığın taban değeri / 2.000 | Avdan gelen DP'ye eklenir |
| Kooperatif | Balığın taban değeri / 2.000 | Tür başına günde bir |
| Türü ilk kez yakalama | 50 | 5 tür |
| Başarım | 20-300 | Para ödülünün yanında |
| Günlük hedef | 3 hedef, her biri o seviyenin yaklaşık %5'i | 5. aşamada eklenir |

Örnek: sardalya ağıyla ortalama av 26.000 TL eder, yani 26 DP verir.

### Seviye eğrisi

`toplam DP = 80 × (seviye − 1)^1,88`

| Seviye | 2 | 3 | 5 | 7 | 10 | 15 | 20 | 25 | 30 |
|---|---|---|---|---|---|---|---|---|---|
| Toplam DP | 80 | 294 | 1.084 | 2.323 | 4.978 | 11.424 | 20.284 | 31.469 | 44.916 |

Eğri paraya göre kuruldu. Bütün tekneler 29,8 milyon TL tutar; ağ ve donanımla birlikte yaklaşık 45 milyon TL varsaydım. 1 DP yaklaşık 1.000 TL'lik ava karşılık geldiği için tekneye yetecek para ile gereken seviye birbirine yakın zamanda gelir. 3. seviye, başlangıç ağıyla yaklaşık 11 av demektir.

## 3. Haritadaki alanlar

Alanlar gerçek harita verisiyle ölçüldü. Sürü sayıları `room-shoals.json` başlangıç satırlarıdır; oyunda sürülerin çoğu rastgele noktalara dağılır.

| Seviye | Alan | Denizin payı | Limanlar | Resif | Öne çıkan balık |
|---|---|---|---|---|---|
| 1 | Liman Denizi | %22 | Limanım, Tersane, Buz, Balık Hali, Doğu Toptancısı, Balıklı Ağcısı | Liman, Sarmal | Sardalya, hamsi |
| 3 | Hilal Denizi | %6 | Hilal İstasyonu | Hilal Atol | Palamut, lüfer, torik |
| 6 | Güneybatı | %15 | Kooperatif, Güneybatı İstasyonu | Parçalı Atol | Sardalya, hamsi |
| 10 | Adalar ve Batı | %9 | Paşalimanı Alım Yeri | Batı Sığlığı | Palamut, lüfer |
| 14 | Kuzeydoğu | %27 | Kuzeydoğu İstasyonu | İkiz Halka | Palamut, lüfer, torik |
| 19 | Kuzeybatı ve derin sular | %21 | Koyun Adası İstasyonu | Yıldız Atol | Palamut, lüfer |

**Kapalı alanın davranışı**
- Haritada sisli görünür; adı ve açılacağı seviye yazar. Denizdeki sınırı şamandıralar gösterir.
- Tekne sınırda durur, ceza kesilmez. Otomatik seyir ve hızlı gidiş kapalı alandan rota çizmez.
- Kapalı alandaki limandan sipariş gelmez; o limanın fiyatı ödemeye katılmaz.
- Alan açılınca harita oraya kayar ve sis dağılır.

**Dikkat edilecekler**
- Başlangıç alanı daha dar tutulamaz: yalnızca güneydoğu açılırsa Balıklı Ağcısı'na denizden ulaşılamıyor.
- Tükenen sürü haritanın herhangi bir yerinde yeniden doğabilir. Oyuncunun açık alanlarında her hedef türden yeterli sürü kaldığı güvenceye alınmalıdır.

## 4. Seviye tablosu

| Sv. | Açılan |
|---|---|
| 1 | Liman Denizi, Sardalya Ağı, 8 m tekne, satış, buz, mazot |
| 2 | Liman siparişleri (1 sipariş, küçük boy), sonar 2, depo ve ambar yükseltmeleri |
| 3 | **Hilal Denizi**, Palamut Ağı, 9 m tekne |
| 4 | Lüfer Ağı, fener yükseltmeleri, pervane |
| 5 | 10 m tekne, orta boy sipariş, **uzmanlık puanı** |
| 6 | **Güneybatı**, kooperatif, 2. sipariş hakkı, personel |
| 7 | 11 m tekne, sonar 3 |
| 8 | Fanyalı Ağ, yunus kovucu |
| 9 | 12 m tekne |
| 10 | **Adalar ve Batı**, büyük boy sipariş, **uzmanlık puanı** |
| 11 | Sonar 4, ağ kalitesi 4 |
| 12 | 13 m tekne |
| 13 | Sıkma Ağı |
| 14 | **Kuzeydoğu** |
| 15 | 14 m tekne, en büyük siparişler, **uzmanlık puanı** |
| 16 | Sonar 5, ağ kalitesi 5 |
| 17 | 3. sipariş hakkı |
| 18 | 15 m tekne |
| 19 | **Kuzeybatı ve derin sular** |
| 20 | Usta siparişleri (birden çok tür), **uzmanlık puanı** |
| 21 | Ambar 9-10 |
| 22 | 16 m tekne |
| 23 | Pervane ve personel 5 |
| 24 | Özel boyalar |
| 25 | 17 m tekne, **uzmanlık puanı** |
| 26-28 | Özel bayrak, düdük sesi ve isim levhası |
| 29 | 18 m tekne |
| 30 | "Marmara Kaptanı" unvanı, altın boya, **uzmanlık puanı** |

Her seviyede ayrıca `seviye × 2.000 TL` ödül verilir. Toplamı 928.000 TL'dir ve ekonominin yaklaşık %2'sidir.

Makineler ayrıca kilitlenmez; bugünkü gibi tekne boyuna bağlı kalır. Ağın boy ve derinlik sınırı da tekneden gelir.

### Unvanlar

1 Miço · 5 Tayfa · 10 Gemici · 15 Kaptan · 20 Usta Kaptan · 25 Baş Kaptan · 30 Marmara Kaptanı

### Uzmanlıklar

Toplam 6 puan, dal başına en çok 3. Oyuncu her şeyi alamaz, bir tarz seçer.

| Dal | Puan başına | Üç puanda |
|---|---|---|
| Avcı | Ağdan kaçan balık −%5 | Avcı saldırılarının ağ hasarı −%20 |
| Tüccar | Satış ve sipariş +%2 | Teklifleri bir kez yenileme hakkı |
| Denizci | Mazot tüketimi −%5 | Kurtarma ve hızlı gidiş yarı fiyat |

## 5. Bütün süreçlerin seviyeyle ilişkisi

| Süreç | Bugün | Seviye sistemiyle |
|---|---|---|
| Başlangıç | 15.000 TL, ücretsiz sardalya ağı | Aynı; ilk üç seviye kısa hedeflerle oyunu öğretir |
| Seyir, hızlı gidiş | Bütün harita açık | Yalnızca açık alanlar |
| Avlanma | Ağ ve tekne belirler | Aynı; DP'nin ana kaynağı |
| Ağ alma | Para yeterli | Para + seviye 3, 4, 8, 13 |
| Ağ yükseltme | Para ve tekne sınırı | Üst kalite seviyeleri 11 ve 16'da |
| Tekne | Para, sıra ve makine | Bunlara seviye eklenir |
| Donanım | Para | İlk alım ve üst kademeler seviyeyle |
| Balık satışı | Her liman | Açık alanlardaki limanlar |
| Fiyat, hava, sabah hali | Herkese aynı | Değişmez |
| Liman siparişi | 2 sipariş, boyu ağa göre | Seviye 2'de başlar; hak ve boy artar |
| Kooperatif | Baştan açık | Seviye 6 |
| Buz, tazelik | Buz tazeliği korur | Değişmez, baştan açık |
| Mazot | 80 TL/L | Değişmez; Denizci indirimi |
| Kurtarma | En çok 50.000 TL | Seviye 1-3'te yarı fiyat |
| Yasak av cezası | Bakiyenin %25'i | Değişmez, DP düşürmez |
| Tehlikeli türler | Başlangıç limanı dışında her yerde | Değişmez; kovucu seviye 8 |
| Gece ve fırtına | Baştan açık | Kilitlenmez, fazladan DP verir |
| Başarımlar | Para ödülü | Para + DP |
| Boya, ad | Para | Temel boyalar açık, özeller seviyeyle |

## 6. Ekranlar

- Üst çubukta seviye ve ilerleme çubuğu; ava göre `+26 DP` yazısı.
- Seviye atlama penceresi: açılanlar, ödül ve sıradaki seviye. Ağ sudayken açılmaz, av bitince gösterilir.
- **Kaptan** ekranı: seviye yolu, uzmanlıklar ve sıradaki üç kazanım. Av defterinin yanında durur.
- Kilitli ürün gizlenmez; "Seviye 8'de açılır" yazar.

## 7. Çok oyunculu

Seviye ve ilerleme tek oyunculuda ve bütün odalarda ortaktır ([kayıtlar](mimari.md)). Farklı seviyedeki arkadaşların aynı yerde avlanabilmesi için odada alanları en yüksek seviyeli oyuncu açar; ağ kilitleri oyuncunun kendi seviyesine bağlıdır. Geçerli kural [burada](oyun-kurallari.md#kaptan-seviyesi).

## 8. Teknik yapı

- Kurallar tek dosyada durur: `shared/level-rules.js`. DP hesabı, eğri, kilitler, alanlar ve uzmanlıklar buradadır; tarayıcı ve Node aynı dosyayı kullanır.
- Kayda yalnızca `xp` ve `perks` eklenir. Seviye DP'den hesaplanır, böylece ikisi çelişmez.
- Bütün kilitler tek işlevden sorulur: `isUnlocked(tür, anahtar, seviye)`.
- Para, satış ve sipariş denetimleri sunucuya taşınıyor. DP de aynı yerde hesaplanmalıdır; yoksa seviye tarayıcıdan değiştirilebilir. Bu yüzden önce o taşıma bitmelidir.

## 9. Aşamalar

1. **Çekirdek:** kurallar, DP, kayıt, testler. Oyunda yalnızca seviye çubuğu görünür.
2. **Kilitler:** tekne, ağ, donanım, sipariş ve kooperatif; seviye atlama penceresi.
3. **Alanlar:** sınır, sis, rota, sipariş limanları ve sürü güvencesi.
4. **Uzmanlıklar ve Kaptan ekranı.**
5. **Günlük hedefler, unvanlar ve özel boyalar.**
6. **Denge:** oynanan sürelerin ölçülmesi, eğri ve ödül ayarı.

Her aşama tek başına yayınlanabilir. Otomatik testler şunları sınar: her seviye bir şey açar; açık alanlar birbirine denizden bağlıdır; açılan ağın balığı açık alanda vardır; tekne seviyesi ile fiyatı birlikte artar.

## 10. Kararlar

Verilenler:

- **Kapalı alan:** tekne hiç giremez.
- **Odalar:** alanlar odadaki en yüksek seviyeye göre açılır ve oda boşalana kadar açık kalır.

Bekleyenler:

1. **Hız:** ikinci alan yaklaşık 11 avda açılıyor. Uygun mu, daha hızlı mı olmalı?
2. **Uzmanlık:** seçim kalıcı mı olsun, yoksa ücretle değiştirilebilsin mi (önerim)?
