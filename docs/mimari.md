# Mimari

## Ortak motor

Tek ve çok oyunculu mod aynı kodu çalıştırır; fark yalnızca oturumdadır.

- `shared/room-engine.js`: sürüler, tekne hareketi, ağ ve av
- `shared/player-rules.js`: para, yakıt, ambar, yükseltmeler, siparişler ve av defteri
- `shared/captain-rules.js`: seviye, deniz bölgeleri, günlük görevler, liman ikramı ve kupa balığı
- `shared/auction-rules.js`: balık mezadı

Bütün oyunu sunucu yürütür. Tek oyunculu mod, yalnızca o oyuncunun girebildiği bir odadır ve sürekli bağlantı ister. Tarayıcı motoru yalnızca menünün arkasındaki deniz için çalıştırır.

## Kayıt

| Veri | Yeri |
|---|---|
| Oyuncu ve ilerlemesi | PostgreSQL: `players`, `player_progress` |
| Oyuncunun oyuna girdiği günler | PostgreSQL: `player_visits` |
| Ortak odadaki sürülerin yeri ve stoku, odada açılan bölgeler | PostgreSQL: `rooms` |
| Tekneler, balık hareketi, açık mezatlar, açık oturumlar, tek oyunculu deniz | Sunucunun belleği |

- İlerleme tek oyunculuda ve bütün odalarda ortaktır; onu yalnızca sunucu yazar.
- Oyuncunun tek açık oturumu olur. Başka bir denize girince önceki kapanır. Yerelde iki oyuncuyu denemek için ikincisini gizli pencerede aç.
- Sunucu yeniden başlayınca ya da oturumun süresi dolunca istemci aynı denize kendiliğinden yeniden girer; denizdeki ağ kaybolur. Oyun bu arada başka bir sekmede açıldıysa, oda silindiyse ya da dolduysa girmez, nedenini gösterir.
- Mezattaki balık ve teklif için ayrılan para oyuncunun kaydındadır; sunucu yeniden başlarsa oyuncu girince geri verilir.
- İşlemler hemen, seyir en çok üç saniyede bir, değişen odalar on saniyede bir yazılır.
- Oyuncuyu tarayıcıdaki gizli anahtar (`tekneVoliPlayerKey`) tanıtır; veritabanında yalnızca özeti durur. Hesap açılmadıysa başka cihazdan ya da tarayıcı verisi silindikten sonra ilerlemeye ulaşılamaz.
- Hesap (Ayarlar, `server/accounts.cjs`) misafir kaydını kullanıcı adı ve parolaya bağlar. Giriş, tarayıcının anahtarını `player_logins` ile hesaba yönlendirir; çıkışta cihazın kendi misafir kaydı geri gelir. Parola yalnızca HTTPS'ten ya da aynı bilgisayardan kabul edilir, sıfırlaması yoktur. Beş dakikada adres ve kullanıcı adı başına 20 deneme yapılabilir.
- Menüdeki **Devam et**, tarayıcıda saklanan son denize (tek oyunculu ya da oda) girer. Oda silindiyse nedenini gösterir ve tek oyunculuya döner.
- 30 gün boyunca kullanılmayan oda silinir; oyuncuların ilerlemesi kalır.
- Odalar bellekte olduğundan aynı anda tek sunucu çalışmalıdır.

`server/sessions.cjs` oturumları ve odaları yönetir, `server/storage.cjs` sorguları içerir, `server/database.cjs` bağlantıyı açar.

## İstekler

İstemci sunucuya sonuç değil istek gönderir:

- `sync`: teknenin yeri ve ağı. Sunucu hızı, karayı ve yakıtı denetler; kabul etmezse `corrected` ile tekneyi eski yerine döndürür.
- `command`: satış, mezat, yakıt, buz, sipariş, hızlı gidiş, tersane, ikram, işaret ve ağ atma. Fiyatı ve koşulları sunucu belirler; aynı sıra numarası ikinci kez işlenmez. Hızlı gidiş varınca ya da iptal edilince istemci `endFastTravel` gönderir; ödenen yolun kalanı silinir.
- `patrol`, `capture`, `catch`: denetim, ağın kapanması ve toplanması. İstemci av miktarı ve yunus zararı bildirmez; ağın toplanan payını (`portion`) bildirir, sunucu geçen sürenin buna yettiğini denetler.

Her yanıttaki `player`, oyuncunun sunucudaki durumudur. Arayüz bunu gösterir ve yanıtlar arasında yalnızca hareketi ve yakıtı tahmin eder.

## İstemci modülleri

| Dosya (`client/src`) | Görevi |
|---|---|
| `net/session.js` | Açık oturum ve iki oturumun ortak arayüzü. Oyun kodu yalnızca `session` kullanır, hangi modun açık olduğuna bakmaz |
| `net/session-link.js` | Bütün oturumların ortak istekleri. İşlemleri motorun `runAction` işlevi yürütür |
| `net/local-session.js` | Menünün arkasındaki deniz |
| `net/multiplayer.js` | Sunucuya bağlı oturum: tek oyunculu ve oda |
| `game/start.js` | Bütün modların başlangıcı |
| `game/update.js` | Oyun adımı |
| `game/commands.js` | Oyuncunun işlemlerini oturuma gönderir |
| `game/save.js` | Gelen durumu uygular |
| `game/shoals.js` | Oturumdan gelen sürüleri ve hareketi gösterir |
| `game/notices.js` | Kendiliğinden çıkan duyuruların sırası. Birer birer gösterilir, tehlike uyarıları öne geçer; öğretici olanlar (akıntı, gece, fenerin balığı kaçırması) tarayıcı başına üç kez gösterilip bırakılır. Oyuncunun işine verilen anlık yanıtlar `addFloatingText` ile sırasız yazılır |
| `game/goals.js`, `game/trade.js` | Sıradaki hedef satırı; en kârlı alıcı ve oraya gidiş |
| `game/captain.js`, `ui/captain.js` | Seviye ve görev duyuruları; Kaptan ekranı |
| `game/regions.js`, `render/regions.js` | Kapalı bölgelerin sınırı, duyurusu ve çizimi |
| `game/signals.js`, `ui/crew.js` | Odadaki işaretler; davet ve sıralama paneli |
| `game/navigation.js`, `game/fishing.js`, `game/reserves.js` | Tekne hareketi, ağ ve yasak alanlar |
| `render/boat-motion.js` | Teknenin gölgesi, yalpası, dönüşte yatması ve pruva serpintisi. Yalnızca görüntüdür, konumu ve kuralları etkilemez; uzak görünümde kapanır, "hareketi azalt" ayarında dalga yalpası ve duran teknelerin salınımı durur |
| `render/shore.js`, `render/surf.js` | Kıyı. `shore.js` ıslak kumu, sığ suyu ve dip çayırlarını bir kez karolara çizer, eksik karoları kare başına süre bütçesiyle üretir; `surf.js` kıyıya vuran dalgayı her karede çizer. İkisi de kıyıyı `render/shoreline.js` noktalarından okur; yalnızca görüntüdür, derinliği ve çarpışmayı etkilemez |
| `ui/orientation.js` | Dokunmatik cihazda yatay oyun: tarayıcı izin verirse yönü kilitler, dik tutulunca oyunun üstünü kapatır. Menü dik de kullanılabilir; oda bu sırada durmaz |
| `core/state.js` | Ortak durum |
| `storage.js` | Tarayıcı depolaması: tercihler, gösterilen öğretici duyurular, son girilen deniz ve oyuncu anahtarı |
| `audio.js`, `engine-sound.js`, `winch-sound.js`, `boat-horn.js` | Ses; takılı makinenin, ırgatın ve düdüğün sesi |
| `game/horn.js` | Düdüğü çalar, odadakilerin düdüğünü duyurur |
