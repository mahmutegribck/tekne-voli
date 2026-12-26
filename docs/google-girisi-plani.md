# Google Girişi Planı

Amaç: Oyuncu hiçbir şey sorulmadan misafir başlar, isterse kaydını Google hesabına bağlar ve başka cihazda aynı kayıtla sürer. Apple ile giriş ve mağaza paketi [genel plandadır](plan.md).

Durum: Ertelendi (25 Aralık 2026). Başlamak için Firebase projesi gerekir. Sunucuda ortak ilerleme, PostgreSQL ve kullanıcı adıyla hesap hazır; bkz. [mimari](mimari.md#kayıt).

## 1. Firebase projesini aç

Ücretsiz Spark planı yeterlidir, kart bilgisi gerekmez. Konsoldaki menü adları zamanla değişebilir.

### Projeyi oluştur

1. [console.firebase.google.com](https://console.firebase.google.com) adresini aç, projenin sahibi olacak Google hesabıyla gir. Oyun şirket adına yayınlanacaksa şirket hesabını kullan.
2. **Create a project** (Proje oluştur) düğmesine bas.
3. Ad olarak `tekne-voli-test` yaz. Canlı oyun için sonra ayrı bir proje açılacak; böylece deneme oyuncuları canlıya karışmaz.
4. Google Analytics'i kapat; giriş için gerekmez.
5. Projenin hazırlanmasını bekleyip **Continue** (Devam) de.

### Giriş yöntemlerini aç

1. Sol menüden **Authentication** sayfasını aç (**Build** ya da **Security** başlığının altında olabilir) ve **Get started** düğmesine bas.
2. **Sign-in method** sekmesinde **Anonymous** satırını seç, **Enable** yapıp kaydet. Misafir oyuncu bunu kullanır.
3. Aynı sekmede **Add new provider → Google** seç ve **Enable** yap.
4. **Public-facing name** alanına `Tekne Voli` yaz; oyuncu bu adı Google penceresinde görebilir. **Support email** için bir adres seçip kaydet.

**Upgrade to Identity Platform** önerilirse kabul etme; bu iş için gerekmez.

### İzinli adresleri denetle

1. **Authentication → Settings → Authorized domains** sayfasını aç.
2. Listede `localhost` yoksa **Add domain** ile ekle.
3. Test sunucusu kurulunca onun adresini de `https://` olmadan ekle, ör. `tekne-voli.onrender.com`.

Yerelde oyunu `http://localhost:3000` adresinden aç; `127.0.0.1` ayrı bir adres sayılır.

### Web uygulamasını ekle

1. Sol üstteki dişliden **Project settings → General** sayfasını aç.
2. **Your apps** bölümünde web simgesine (`</>`) bas.
3. Takma ad olarak `Tekne Voli Web` yaz. **Firebase Hosting** kutusunu işaretleme. **Register app** de.
4. Ekrandaki `firebaseConfig` bloğunu kopyala:

```js
const firebaseConfig = {
  apiKey: "...",
  authDomain: "....firebaseapp.com",
  projectId: "...",
  storageBucket: "...",
  messagingSenderId: "...",
  appId: "..."
};
```

Geliştirmeye başlamak için gereken tek şey bu bloktur. Tarayıcıya zaten gönderildiği için gizli değildir.

**Paylaşma:** **Project settings → Service accounts** sayfasındaki **Generate new private key** dosyası gizlidir. Sohbete veya Git'e konmaz. İlk aşamada gerekmez; hesap silme eklenirken yalnızca sunucunun ortam değişkenine girilir.

### Kontrol listesi

- [ ] Proje açıldı
- [ ] **Anonymous** ve **Google** etkin
- [ ] `localhost` izinli adreslerde
- [ ] `firebaseConfig` kopyalandı

## 2. Geliştirme adımları

### Adım 1: Misafir kimliği

- [ ] Tarayıcıya Firebase Auth ekle; ilk "Denize Açıl"da anonim kimlik aç.
- [ ] Sunucuya gizli anahtar (`playerKey`) yerine Firebase kimlik belirtecini gönder.
- [ ] Sunucuda belirteci doğrula ve oyuncuyu `players.auth_id = 'firebase:' + uid` ile bul. Doğrulama için yalnızca proje kimliği gerekir.
- [ ] `playerKey` kodunu kaldır. Oyun canlıda olmadığı için eski misafir kayıtları taşınmaz.
- [ ] Testler Firebase'e bağlanmasın diye doğrulamayı sunucuya dışarıdan ver.

Bitti sayılır: Misafir oyuncu çıkıp girince kaydı durur; geçersiz ve süresi dolmuş belirteç reddedilir.

### Adım 2: Google ile bağlama

- [ ] Ayarlara hesap bölümü ekle: "Misafir" ya da bağlı hesabın e-postası.
- [ ] "Google ile bağla": misafir kimliğe Google hesabını ekler. Kimlik değişmediği için ilerleme olduğu yerde kalır.
- [ ] Hesap başka bir kayda bağlıysa iki kaydın parasını ve teknesini göster, oyuncu birini seçsin. Kayıtlar birleştirilmez.
- [ ] "Çıkış yap": önce kaydın Google hesabında durduğunu söyle. Bağlanmamış misafirde bu düğmeyi gösterme; kayda bir daha ulaşılamaz.
- [ ] Bağlanmamış misafire, tarayıcı verisi silinirse kaydının kaybolacağını ayarlarda yaz.

Bitti sayılır: Aynı Google hesabıyla ikinci tarayıcıdan girince aynı para ve tekne gelir.

### Adım 3: Test sunucusu

- [ ] Neon ve Render'ı kur; bkz. [dağıtım](dagitim.md).
- [ ] Render adresini Firebase'in izinli adreslerine ekle.
- [x] GitHub Actions dağıtımını yeni sunucuya çevir.
- [x] `server/php` klasörünü kaldır.

Bitti sayılır: Telefon ve bilgisayar aynı hesapla aynı kaydı açar.

### Adım 4: Mağaza öncesi

- [ ] "Hesabımı sil": Firebase kullanıcısını ve veritabanındaki oyuncuyu siler. Google Play ayrıca web üzerinden silme sayfası ister.
- [ ] Capacitor paketinde telefonun kendi Google giriş penceresini kullan; Android parmak izlerini (SHA-1, SHA-256) Firebase'e ekle.
- [ ] iOS için Apple ile girişi ekle; ücretli Apple Developer hesabı gerekir.
- [ ] Canlı oyun için ayrı Firebase projesi ve veritabanı aç.

## 3. Karar bekleyenler

1. Firebase projesinin sahibi kişisel hesap mı, şirket hesabı mı olacak?
2. Bağlamayı oyuncuya ne zaman hatırlatalım? Öneri: ilk tekne satın alındığında bir kez.
