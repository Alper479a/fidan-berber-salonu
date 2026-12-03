# Fidan Berber Salonu — Online Randevu & Kurumsal Web Sitesi

**Fidan Berber Salonu** için geliştirilmiş; kategorili hizmet & fiyat tarifesi menüsü, usta tanıtım vitrini, 4 adımlı online randevu sihirbazı, takip kodlu randevu sorgulama/iptal ekranı ve PIN korumalı yönetici paneli içeren modern web uygulaması. Tamamen **ücretsiz Cloudflare Pages + Cloudflare D1 (SQLite)** altyapısında çalışacak şekilde tasarlanmıştır.

## Öne Çıkan Özellikler

- **Özel Marka Kimliği & Logo:** Fidan filizi, makas ve ustura motifli vektörel SVG amblem (`logo-mark.svg`) ve kurumsal arma logosu (`fidan-logo.png`).
- **Hizmet & Fiyat Tarifesi Menüsü:** 4 ana kategori altında 16 berber hizmeti (`public/js/data.js` üzerinden tek satırda fiyat güncelleme desteği).
- **Ustalarımız Vitrini:** Deneyim yılı, uzmanlık etiketleri, çalışma saatleri ve doğrudan seçili ustadan randevu alma akışı.
- **4 Adımlı Online Randevu Sistemi:**
  1. Çoklu hizmet seçimi ve otomatik süre/tutar hesaplama
  2. Usta seçimi veya *"İlk Müsait Usta"* otomatik atama modu
  3. 14 günlük takvim ve çakışma korumalı anlık saat dilimleri
  4. `FDN-XXXX` takip kodu üretimi, WhatsApp onay mesajı ve `.ics` takvim kaydı
- **Randevu Sorgulama & İptal:** Müşteriler takip kodu + telefon numarası ile randevularını sorgulayıp iptal edebilir.
- **Usta / Yönetici Paneli (`admin.html`):** Günlük randevu takibi, durum güncelleme, mola/izin saati kapatma ve hızlı fiyat önizleme aracı.
- **Hibrit Veri Katmanı:** Cloudflare D1 veritabanı bağlıyken bulut üzerinde, yerel önizlemede ise otomatik `localStorage` yedek modunda kesintisiz çalışır.

## Proje Yapısı

```text
├── public/
│   ├── index.html              # Ana kurumsal sayfa ve randevu sihirbazı
│   ├── admin.html              # Usta & salon yönetim paneli (Varsayılan test PIN: 1453)
│   ├── css/style.css           # Koyu antrasit & fırçalanmış altın tasarım sistemi
│   ├── js/
│   │   ├── data.js             # Merkezi hizmet menüsü, fiyatlar, ustalar ve adres bilgileri
│   │   ├── api.js              # Cloudflare API + localStorage hibrit veri köprüsü
│   │   └── app.js              # Önyüz etkileşimleri ve randevu motoru
│   └── assets/img/             # Kurumsal logo, SVG amblem ve salon görselleri
├── functions/api/
│   ├── appointments.js         # Cloudflare Pages Functions randevu API uçları
│   └── admin.js                # PIN korumalı yönetici API uçları
├── schema.sql                  # Cloudflare D1 SQLite veritabanı şeması
├── wrangler.toml               # Cloudflare Pages & D1 yapılandırması
├── CLOUDFLARE_KURULUM.md       # Ücretsiz Cloudflare yayına alma rehberi
└── dev-server.ps1              # Yerel önizleme sunucusu (http://localhost:8788)
```

## Fiyatları ve Salon Bilgilerini Güncelleme

Tüm hizmet fiyatları, usta profilleri ve salon iletişim bilgileri tek bir dosyada toplanmıştır:
- `public/js/data.js` dosyasını açıp `services` dizisindeki `price: null` alanlarını sayısal değerlerle (ör. `price: 400`) değiştirdiğinizde hem tarife menüsü hem de randevu hesaplayıcısı otomatik güncellenir.

## Ücretsiz Cloudflare Kurulumu

Adım adım ücretsiz kurulum talimatları için [CLOUDFLARE_KURULUM.md](CLOUDFLARE_KURULUM.md) dosyasına göz atabilirsiniz.
