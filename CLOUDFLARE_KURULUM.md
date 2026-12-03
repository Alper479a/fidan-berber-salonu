# Fidan Berber Salonu — Ücretsiz Cloudflare Pages + D1 Kurulum Rehberi

Bu rehber, **Fidan Berber Salonu** web uygulamasını ve randevu/yönetici API altyapısını **hiçbir ücret ödemeden** Cloudflare Pages ve Cloudflare D1 (SQLite) üzerinde yaklaşık 5 dakikada canlıya almanız için hazırlanmıştır.

## Neden Ücretsiz? (Cloudflare Free Plan)

Cloudflare ücretsiz katmanı küçük ve orta ölçekli işletmeler için fazlasıyla yeterlidir ve **kredi kartı gerektirmez**:

- **Cloudflare Pages + Functions:** Günlük **100.000** sunucu isteği (API çağrısı) ve sınırsız statik sayfa trafiği ücretsizdir.
- **Cloudflare D1 (SQLite):** **5 GB** veritabanı depolama alanı, günlük **5 milyon** satır okuma ve **100.000** satır yazma ücretsizdir.
- **SSL / HTTPS:** `*.pages.dev` alan adı ve özel alan adınız için otomatik SSL sertifikası ücretsizdir.

---

## Ön Hazırlık

1. [dash.cloudflare.com](https://dash.cloudflare.com) adresinden ücretsiz bir Cloudflare hesabı oluşturun.
2. Bilgisayarınızda **Node.js (v18 veya üzeri)** kurulu olduğundan emin olun.
3. Terminalde proje klasörüne (`Berber_sitesi`) geçin.

---

## Yöntem 1: `npx wrangler` ile 5 Dakikada Doğrudan Canlıya Alma (Önerilen)

### Adım 1: Cloudflare Hesabına Giriş Yapın
```bash
npx wrangler login
```
Açılan tarayıcı penceresinden **Allow** diyerek Wrangler yetkilendirmesini onaylayın.

### Adım 2: Ücretsiz D1 Veritabanını Oluşturun
```bash
npx wrangler d1 create fidan-berber-db
```
Komut tamamlandığında ekranda şöyle bir çıktı göreceksiniz:
```toml
[[d1_databases]]
binding = "DB"
database_name = "fidan-berber-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```
Buradaki `database_id` değerini kopyalayın ve proje kökündeki `wrangler.toml` dosyasında yer alan `BURAYA_D1_DATABASE_ID_GELECEK` satırının yerine yapıştırın.

### Adım 3: Veritabanı Tablolarını (`schema.sql`) Oluşturun
Canlı (uzak) D1 veritabanına tabloları ve performans indekslerini yükleyin:
```bash
npx wrangler d1 execute fidan-berber-db --remote --file=./schema.sql
```
*(İsteğe bağlı kontrol için tabloları listeleyebilirsiniz:)*
```bash
npx wrangler d1 execute fidan-berber-db --remote --command="SELECT name FROM sqlite_master WHERE type='table';"
```

### Adım 4: Pages Projesini Oluşturun ve Yönetici PIN'ini Tanımlayın
İlk kez yayınlıyorsanız Pages projesini oluşturun:
```bash
npx wrangler pages project create fidan-berber-salonu --production-branch=main
```

Ardından yönetici paneli (`/api/admin`) için özel `ADMIN_PIN` şifrenizi gizli değişken (Secret) olarak kaydedin (varsayılan PIN `1453` değerini değiştirmek için mutlaka uygulayın):
```bash
npx wrangler pages secret put ADMIN_PIN --project-name=fidan-berber-salonu
```
Komut sizden yeni PIN kodunu yazmanızı isteyecektir (ör. `482910`).

### Adım 5: Siteyi ve API Fonksiyonlarını Yayınlayın
```bash
npx wrangler pages deploy public --project-name=fidan-berber-salonu
```
Yayınlama bittiğinde size `https://fidan-berber-salonu.pages.dev` adresini verecektir. Siteniz ve API uçlarınız artık canlıdır!

---

## Yöntem 2: GitHub + Cloudflare Dashboard Üzerinden Otomatik Yayınlama

Kodunuzu GitHub'a yükleyerek her `git push` işleminde otomatik yayınlama yapmak isterseniz:

1. Projeyi kendi GitHub deponuza yükleyin.
   - **Güvenlik:** `wrangler.toml` içine gerçek `ADMIN_PIN` yazmayın.
2. [Cloudflare Dashboard](https://dash.cloudflare.com) > **Workers & Pages** > **Create** > **Pages** > **Connect to Git** yolunu izleyin.
3. Deponuzu seçin ve şu ayarları girin:
   - **Project name:** `fidan-berber-salonu`
   - **Production branch:** `main`
   - **Build command:** *(boş bırakın)*
   - **Build output directory:** `public`
4. İlk dağıtımdan sonra **Workers & Pages** > `fidan-berber-salonu` > **Settings** bölümüne girin:
   - **Bindings (Bağlantılar) > Add > D1 database:**
     - **Variable name:** `DB`
     - **D1 database:** `fidan-berber-db` *(Daha önce `npx wrangler d1 create fidan-berber-db` ile oluşturduğunuz veya Dashboard > Storage & Databases > D1 üzerinden oluşturup `schema.sql` çalıştırdığınız veritabanı)*
   - **Variables and Secrets > Add:**
     - **Type:** `Secret`
     - **Variable name:** `ADMIN_PIN`
     - **Value:** Belirlediğiniz yönetici PIN kodu
5. Ayarların etkinleşmesi için **Deployments** sekmesinden son dağıtımı **Retry deployment** ile yeniden başlatın.

---

## Yerel Bilgisayarda Test Etme (Geliştirme Modu)

Canlıya almadan önce yerel D1 veritabanı ile test etmek için:

1. Yerel SQLite D1 veritabanına şemayı yükleyin:
   ```bash
   npx wrangler d1 execute fidan-berber-db --local --file=./schema.sql
   ```
2. Yerel geliştirme sunucusunu başlatın:
   ```bash
   npx wrangler pages dev public --d1=DB
   ```
3. Tarayıcıda veya terminalde test edin:
   - Müşteri slot sorgusu: `GET http://localhost:8788/api/appointments?date=2026-12-10`
   - Yönetici sorgusu (`X-Admin-Pin` başlığı ile):
     ```bash
     curl -H "X-Admin-Pin: 1453" "http://localhost:8788/api/admin?date=2026-12-10"
     ```

---

## API Uçları Özeti

| Uç Nokta | Yöntem | Açıklama | Yetki |
| :--- | :--- | :--- | :--- |
| `/api/appointments?date=YYYY-MM-DD` | `GET` | Seçili günün dolu ve kapalı saatlerini döner (müşteri bilgisi içermez) | Herkese açık |
| `/api/appointments?code=FDN-XXXX&phone=...` | `GET` | Takip kodu ve telefon eşleşirse randevu detaylarını döner | Kod + Telefon |
| `/api/appointments` | `POST` | Yeni randevu oluşturur, süre bazlı çakışmaları engeller | Herkese açık |
| `/api/appointments` | `DELETE` | Takip kodu ve telefon ile randevuyu `cancelled` durumuna alır | Kod + Telefon |
| `/api/admin` | `GET` | Tüm randevu detaylarını ve kapalı saatleri listeler | `X-Admin-Pin` |
| `/api/admin` | `PATCH` | Randevu durumunu (`confirmed`, `completed`, `cancelled`) günceller | `X-Admin-Pin` |
| `/api/admin` | `POST` | Usta saatini kapatır (`block`) veya açar (`unblock`) | `X-Admin-Pin` |

---

## Sık Karşılaşılan Durumlar

- **`503 { ok: false, fallback: true }` yanıtı:** `DB` adlı D1 bağlantısı henüz Pages projesine bağlanmamıştır. Yöntem 1 (Adım 2-3) veya Yöntem 2 (Adım 4) adımlarını kontrol edin. Bu yanıt önyüzün otomatik olarak yerel modda çalışmaya devam etmesini sağlar.
- **`401 Unauthorized` yanıtı:** `X-Admin-Pin` başlığındaki PIN kodu, Cloudflare üzerinde tanımlı `ADMIN_PIN` değeriyle (tanımlı değilse varsayılan `1453`) eşleşmiyordur.
- **`409 Conflict` yanıtı:** Seçilen tarih/saat aralığı (hizmet süresi dahil) başka bir aktif randevu veya kapalı (`blocked_slots`) saat ile çakışmaktadır.
