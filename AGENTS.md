# Tekne Voli geliştirme akışı

- Geliştirme ve yerel testler için doğrudan `preprod` dalını kullan.
- Uygulamayı yerel olarak test ederken proje dizininde `node server.cjs` komutuyla sunucuyu başlat ve uygulamayı `http://localhost:3000` adresinden aç.
- `preprod` dalına yapılan push, GitHub Actions dağıtımını tetikler.
- Kullanıcı açıkça istemedikçe `preprod` dalına push yapma.
