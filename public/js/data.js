/**
 * Fidan Berber Salonu — Merkezi Konfigürasyon, Hizmetler, Fiyat Tarifesi & Ustalar
 *
 * FİYAT GÜNCELLEME REHBERİ:
 * Aşağıdaki `services` dizisindeki her hizmetin `price` alanını `null` yerine
 * sayı (örneğin `price: 350`) olarak güncellemeniz yeterlidir.
 * `price: null` olan hizmetler sitede otomatik olarak "Fiyat Belirlenecek" şeklinde görünür.
 */

(function (global) {
  "use strict";

  const PRICE_OVERRIDES_KEY = "fidan_price_overrides_v1";

  const shop = {
    name: "Fidan Berber Salonu",
    upperName: "FİDAN BERBER SALONU",
    phoneDisplay: "0 (555) 123 45 67",
    phoneRaw: "905551234567",
    address: "Atatürk Bulvarı, Çınar Caddesi No: 42/A, Merkez",
    mapsUrl: "https://maps.google.com/?q=Fidan+Berber+Salonu",
    instagramUrl: "https://instagram.com/",
    slotIntervalMinutes: 30,
    openHour: "09:00",
    closeHour: "21:00",
    closedDays: [0], // 0 = Pazar kapalı (0: Paz, 1: Pzt, ..., 6: Cmt)
    currency: "₺",
    pendingPriceText: "Fiyat Belirlenecek",
  };

  const categories = [
    { id: "all", label: "Tüm Hizmetler" },
    { id: "sac", label: "Saç Kesim & Tasarım" },
    { id: "sakal", label: "Sakal & Ustura" },
    { id: "bakim", label: "Cilt Bakımı & Ekstra" },
    { id: "paket", label: "VIP & Damat Paketleri" },
  ];

  const services = [
    // --- Saç Kesim & Tasarım (sac) ---
    {
      id: "klasik-sac-kesimi",
      category: "sac",
      name: "Klasik Saç Kesimi",
      desc: "Kafa ve yüz yapınıza uygun geleneksel makas-makine kesimi, yıkama ve doğal şekillendirme.",
      duration: 30,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 300)
    },
    {
      id: "modern-anatomik-fade",
      category: "sac",
      name: "Modern & Anatomik Fade Kesim",
      desc: "Skin, taper veya drop fade geçişleriyle keskin hatlı, yüz oranlarına özel modern kesim.",
      duration: 40,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 400)
    },
    {
      id: "ozel-makas-tasarim",
      category: "sac",
      name: "Özel Makas Tasarım Kesim",
      desc: "Orta ve uzun saçlar için tamamen makasla katmanlandırma, doku açma ve kişisel stil danışmanlığı.",
      duration: 45,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 450)
    },
    {
      id: "cocuk-genc-sac-kesimi",
      category: "sac",
      name: "Çocuk & Genç Saç Kesimi",
      desc: "Çocuk ve genç misafirlerimiz için konforlu, özenli ve hızlı saç kesim deneyimi.",
      duration: 30,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 250)
    },
    {
      id: "sac-yikama-tonik-fon",
      category: "sac",
      name: "Saç Yıkama, Tonik Masajı & Fön",
      desc: "Canlandırıcı saç derisi masajı, mentollü tonik uygulaması ve gün boyu kalıcı fön şekillendirme.",
      duration: 20,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 150)
    },

    // --- Sakal & Ustura (sakal) ---
    {
      id: "sakal-kesimi-hat",
      category: "sakal",
      name: "Sakal Kesimi & Hat Belirleme",
      desc: "Çene hattını belirginleştiren simetrik kısaltma, makas düzeltmesi ve jilet ile keskin kontür.",
      duration: 20,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 200)
    },
    {
      id: "sicak-havlulu-ustura",
      category: "sakal",
      name: "Geleneksel Sıcak Havlulu Ustura Tıraşı",
      desc: "Esanslı sıcak havlu kompresi, yoğun köpük, tek kullanımlık jilet ile tahrişsiz ustura ve soğuk havlu kapanışı.",
      duration: 30,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 300)
    },
    {
      id: "sac-sakal-komple",
      category: "sakal",
      name: "Saç + Sakal Komple Tasarım",
      desc: "Saç kesimi, sakal şekillendirme, sıcak havlu, yıkama ve bakım ürünleriyle eksiksiz ikili bakım.",
      duration: 50,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 550)
    },
    {
      id: "ense-favori-biyik",
      category: "sakal",
      name: "Ense, Favori & Bıyık Düzeltme",
      desc: "İki kesim arasında görünümünü tazelemek isteyenler için hızlı ense, favori ve bıyık toparlama.",
      duration: 15,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 120)
    },

    // --- Cilt Bakımı & Ekstra (bakim) ---
    {
      id: "buharli-cilt-bakimi",
      category: "bakim",
      name: "Buharlı Derinlemesine Cilt Bakımı",
      desc: "Sıcak buhar, siyah nokta temizliği, arındırıcı peeling, nemlendirici serum ve yüz masajı.",
      duration: 30,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 400)
    },
    {
      id: "siyah-altin-maske",
      category: "bakim",
      name: "Siyah / Altın Soyulabilir Maske",
      desc: "Gözenekleri sıkılaştıran, fazla yağı ve ölü deriyi arındıran aktif karbon veya altın kolajen maske.",
      duration: 15,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 180)
    },
    {
      id: "agda-kas-duzenleme",
      category: "bakim",
      name: "Yanak, Kulak, Burun Ağda & Kaş Düzenleme",
      desc: "Hassas bölgeler için hijyenik ağda uygulaması ve doğal ifadeyi bozmadan kaş form düzenlemesi.",
      duration: 15,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 150)
    },
    {
      id: "keratin-bakim",
      category: "bakim",
      name: "Keratin Bakım & Saç Güçlendirme",
      desc: "Kuru, yıpranmış veya kabaran saçları onaran, yumuşaklık ve parlaklık kazandıran profesyonel keratin kürü.",
      duration: 45,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 500)
    },
    {
      id: "beyaz-kapatma-renklendirme",
      category: "bakim",
      name: "Doğal Beyaz Kapatma & Renklendirme",
      desc: "Doğal saç tonuyla bütünleşen, yapay durmayan amonyaksız beyaz kapatma veya ton eşitleme.",
      duration: 40,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 450)
    },

    // --- VIP & Damat Paketleri (paket) ---
    {
      id: "fidan-vip-komple",
      category: "paket",
      name: "Fidan VIP Komple Bakım Paketi",
      desc: "Anatomik saç kesimi, sıcak havlulu sakal tıraşı, buharlı cilt bakımı, maske, ağda ve tonik masajı bir arada.",
      duration: 75,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 950)
    },
    {
      id: "ozel-damat-tirasi",
      category: "paket",
      name: "Özel Damat Tıraşı & Hazırlık Paketi",
      desc: "En özel gününüz için saç-sakal tasarımı, buharlı cilt bakımı, altın maske, keratin fön ve VIP salon ikramları.",
      duration: 90,
      price: null, // Fiyat belirlendiğinde null yerine sayı yazınız (Örn: 1500)
    },
  ];

  const barbers = [
    {
      id: "usta-mustafa",
      name: "Mustafa Fidan",
      role: "Kurucu & Baş Usta",
      experience: "18 Yıl Deneyim",
      initials: "MF",
      specialties: ["Anatomik Makas Kesim", "Geleneksel Ustura", "Damat Tıraşı"],
      workHours: "Pzt – Cmt • 09:00 – 21:00",
      offDays: [0], // Pazar izinli
      startHour: "09:00",
      endHour: "21:00",
      bio: "18 yıllık meslek tecrübesiyle klasik berber zanaatını modern yüz analiziyle birleştiriyor.",
    },
    {
      id: "usta-emre",
      name: "Emre Kaya",
      role: "Modern Stil & Fade Uzmanı",
      experience: "9 Yıl Deneyim",
      initials: "EK",
      specialties: ["Skin & Taper Fade", "Sakal Kontür", "Keratin Bakım"],
      workHours: "Pzt – Cmt • 09:30 – 21:00",
      offDays: [0], // Pazar izinli
      startHour: "09:30",
      endHour: "21:00",
      bio: "Modern geçişli fade kesimler, keskin sakal hatları ve genç saç trendlerinde uzman.",
    },
    {
      id: "usta-kerem",
      name: "Kerem Demir",
      role: "Sakal & Cilt Bakım Uzmanı",
      experience: "7 Yıl Deneyim",
      initials: "KD",
      specialties: ["Sıcak Havlu Ritüeli", "Buharlı Cilt Bakımı", "Klasik Kesim"],
      workHours: "Sal – Cmt • 09:00 – 21:00",
      offDays: [0, 1], // Pazar ve Pazartesi izinli
      startHour: "09:00",
      endHour: "21:00",
      bio: "Geleneksel buharlı ustura tıraşı ve derinlemesine erkek cilt bakım uygulamalarında uzman.",
    },
  ];

  /**
   * Admin panelinden kaydedilen geçici yerel fiyat önizlemelerini okur.
   */
  function getPriceOverrides() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(PRICE_OVERRIDES_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  /**
   * Admin panelinden geçici fiyat önizlemesini localStorage'a kaydeder.
   */
  function savePriceOverrides(overridesMap) {
    try {
      if (!global.localStorage) return false;
      const clean = {};
      Object.keys(overridesMap || {}).forEach((key) => {
        const val = Number(overridesMap[key]);
        if (Number.isFinite(val) && val > 0) {
          clean[key] = Math.round(val);
        }
      });
      global.localStorage.setItem(PRICE_OVERRIDES_KEY, JSON.stringify(clean));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Geçici fiyat önizlemelerini temizler.
   */
  function clearPriceOverrides() {
    try {
      if (global.localStorage) {
        global.localStorage.removeItem(PRICE_OVERRIDES_KEY);
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Bir hizmet için geçerli fiyatı (önce yerel önizleme, yoksa data.js değeri) döndürür.
   */
  function getEffectiveServicePrice(serviceOrId) {
    const service =
      typeof serviceOrId === "string"
        ? services.find((item) => item.id === serviceOrId)
        : serviceOrId;
    if (!service) return null;

    const overrides = getPriceOverrides();
    if (Object.prototype.hasOwnProperty.call(overrides, service.id)) {
      const overrideVal = Number(overrides[service.id]);
      if (Number.isFinite(overrideVal) && overrideVal > 0) {
        return overrideVal;
      }
    }

    if (service.price !== null && Number.isFinite(Number(service.price)) && Number(service.price) > 0) {
      return Number(service.price);
    }
    return null;
  }

  /**
   * Hizmet fiyatını okunabilir metne çevirir (`350 ₺` veya `Fiyat Belirlenecek`).
   */
  function formatServicePrice(service) {
    const effective = getEffectiveServicePrice(service);
    if (effective !== null && effective > 0) {
      return `${effective} ${shop.currency}`;
    }
    return shop.pendingPriceText;
  }

  /**
   * Seçili hizmet listesi için toplam tutar metnini hesaplar.
   */
  function formatTotalPrice(selectedServices) {
    if (!Array.isArray(selectedServices) || selectedServices.length === 0) {
      return `0 ${shop.currency}`;
    }

    let knownSum = 0;
    let unknownCount = 0;

    selectedServices.forEach((srv) => {
      const price = getEffectiveServicePrice(srv);
      if (price !== null && price > 0) {
        knownSum += price;
      } else {
        unknownCount += 1;
      }
    });

    if (unknownCount === 0) {
      return `${knownSum} ${shop.currency}`;
    }
    if (knownSum > 0) {
      return `${knownSum} ${shop.currency} + Belirlenecek`;
    }
    return shop.pendingPriceText;
  }

  global.formatServicePrice = formatServicePrice;
  global.FIDAN_DATA = {
    PRICE_OVERRIDES_KEY,
    shop,
    categories,
    services,
    barbers,
    getPriceOverrides,
    savePriceOverrides,
    clearPriceOverrides,
    getEffectiveServicePrice,
    formatServicePrice,
    formatTotalPrice,
  };
})(window);
