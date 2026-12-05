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
    phoneDisplay: "0552 740 07 22",
    phoneRaw: "905527400722",
    address: "2. Gündoğan Mahallesi, Ergüven Caddesi No: 66/B, Merkez / Balıkesir",
    mapsUrl: "https://www.google.com/maps/dir/?api=1&destination=39.640619,27.911824",
    lat: 39.640619,
    lng: 27.911824,
    instagramUrl: "https://instagram.com/",
    slotIntervalMinutes: 30,
    openHour: "08:30",
    closeHour: "21:00",
    saturdayCloseHour: "22:00",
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
      price: 400,
    },
    {
      id: "modern-anatomik-fade",
      category: "sac",
      name: "Modern & Anatomik Fade Kesim",
      desc: "Skin, taper veya drop fade geçişleriyle keskin hatlı, yüz oranlarına özel modern kesim.",
      duration: 40,
      price: 600,
    },
    {
      id: "ozel-makas-tasarim",
      category: "sac",
      name: "Özel Makas Tasarım Kesim",
      desc: "Orta ve uzun saçlar için tamamen makasla katmanlandırma, doku açma ve kişisel stil danışmanlığı.",
      duration: 45,
      price: 600,
    },
    {
      id: "cocuk-genc-sac-kesimi",
      category: "sac",
      name: "Çocuk & Genç Saç Kesimi",
      desc: "Çocuk ve genç misafirlerimiz için konforlu, özenli ve hızlı saç kesim deneyimi.",
      duration: 30,
      price: 400,
    },
    {
      id: "sac-yikama-tonik-fon",
      category: "sac",
      name: "Saç Yıkama, Tonik Masajı & Fön",
      desc: "Canlandırıcı saç derisi masajı, mentollü tonik uygulaması ve gün boyu kalıcı fön şekillendirme.",
      duration: 20,
      price: 200,
    },

    // --- Sakal & Ustura (sakal) ---
    {
      id: "sakal-kesimi-hat",
      category: "sakal",
      name: "Sakal Kesimi & Hat Belirleme",
      desc: "Çene hattını belirginleştiren simetrik kısaltma, makas düzeltmesi ve jilet ile keskin kontür.",
      duration: 20,
      price: 200,
    },
    {
      id: "sicak-havlulu-ustura",
      category: "sakal",
      name: "Geleneksel Sıcak Havlulu Ustura Tıraşı",
      desc: "Esanslı sıcak havlu kompresi, yoğun köpük, tek kullanımlık jilet ile tahrişsiz ustura ve soğuk havlu kapanışı.",
      duration: 30,
      price: 400,
    },
    {
      id: "sac-sakal-komple",
      category: "sakal",
      name: "Saç + Sakal Komple Tasarım",
      desc: "Saç kesimi, sakal şekillendirme, sıcak havlu, yıkama ve bakım ürünleriyle eksiksiz ikili bakım.",
      duration: 50,
      price: 600,
    },
    {
      id: "ense-favori-biyik",
      category: "sakal",
      name: "Ense, Favori & Bıyık Düzeltme",
      desc: "İki kesim arasında görünümünü tazelemek isteyenler için hızlı ense, favori ve bıyık toparlama.",
      duration: 15,
      price: 300,
    },

    // --- Cilt Bakımı & Ekstra (bakim) ---
    {
      id: "buharli-cilt-bakimi",
      category: "bakim",
      name: "Buharlı Derinlemesine Cilt Bakımı",
      desc: "Sıcak buhar, siyah nokta temizliği, arındırıcı peeling, nemlendirici serum ve yüz masajı.",
      duration: 30,
      price: 700,
    },
    {
      id: "siyah-altin-maske",
      category: "bakim",
      name: "Siyah / Altın Soyulabilir Maske",
      desc: "Gözenekleri sıkılaştıran, fazla yağı ve ölü deriyi arındıran aktif karbon veya altın kolajen maske.",
      duration: 15,
      price: 350,
    },
    {
      id: "agda-kas-duzenleme",
      category: "bakim",
      name: "Yanak, Kulak, Burun Ağda & Kaş Düzenleme",
      desc: "Hassas bölgeler için hijyenik ağda uygulaması ve doğal ifadeyi bozmadan kaş form düzenlemesi.",
      duration: 15,
      price: 400,
    },
    {
      id: "keratin-bakim",
      category: "bakim",
      name: "Keratin Bakım & Saç Güçlendirme",
      desc: "Kuru, yıpranmış veya kabaran saçları onaran, yumuşaklık ve parlaklık kazandıran profesyonel keratin kürü.",
      duration: 45,
      price: 1000,
    },
    {
      id: "beyaz-kapatma-renklendirme",
      category: "bakim",
      name: "Doğal Beyaz Kapatma & Renklendirme",
      desc: "Doğal saç tonuyla bütünleşen, yapay durmayan amonyaksız beyaz kapatma veya ton eşitleme.",
      duration: 40,
      price: 1000,
    },

    // --- VIP & Damat Paketleri (paket) ---
    {
      id: "fidan-vip-komple",
      category: "paket",
      name: "Fidan VIP Komple Bakım Paketi",
      desc: "Anatomik saç kesimi, sıcak havlulu sakal tıraşı, buharlı cilt bakımı, maske, ağda ve tonik masajı bir arada.",
      duration: 75,
      price: 5000,
    },
    {
      id: "ozel-damat-tirasi",
      category: "paket",
      name: "Özel Damat Tıraşı & Hazırlık Paketi",
      desc: "En özel gününüz için saç-sakal tasarımı, buharlı cilt bakımı, altın maske, keratin fön ve VIP salon ikramları.",
      duration: 90,
      price: 7000,
    },
  ];

  const barbers = [
    {
      id: "usta-umit",
      name: "Ümit Fidan",
      role: "Kurucu & Baş Usta",
      experience: "Kurucu & Baş Usta",
      initials: "ÜF",
      specialties: ["Anatomik Makas Kesim", "Geleneksel Sıcak Havlu & Ustura", "Özel Damat Tıraşı"],
      workHours: "Pzt–Cum 08:30–21:00 • Cmt 22:00",
      offDays: [0], // Pazar izinli
      startHour: "08:30",
      endHour: "21:00",
      saturdayEndHour: "22:00",
      bio: "Yılların meslek tecrübesiyle geleneksel berber zanaatını yüz hatlarına özel kesim ve kusursuz ustura ustalığıyla buluşturuyor.",
    },
    {
      id: "usta-alper",
      name: "Alper Fidan",
      role: "Modern Stil & Fade Uzmanı",
      experience: "Modern Stil & Tasarım",
      initials: "AF",
      specialties: ["Skin & Taper Fade", "Sakal Kontür & Tasarım", "Cilt & Keratin Bakımı"],
      workHours: "Pzt–Cum 08:30–21:00 • Cmt 22:00",
      offDays: [0], // Pazar izinli
      startHour: "08:30",
      endHour: "21:00",
      saturdayEndHour: "22:00",
      bio: "Modern geçişli anatomik fade kesimler, keskin sakal hatları ve güncel erkek saç-cilt bakım trendlerinde uzman.",
    },
    {
      id: "usta-burak",
      name: "Burak Demir",
      role: "Cilt Bakımı & Keratin Uzmanı",
      experience: "Bakım & Bakım Kürleri",
      initials: "BD",
      specialties: ["Buharlı Cilt Bakımı", "Keratin & Saç Güçlendirme", "Doğal Beyaz Kapatma"],
      workHours: "Pzt–Cum 08:30–21:00 • Cmt 22:00",
      offDays: [0], // Pazar izinli
      startHour: "08:30",
      endHour: "21:00",
      saturdayEndHour: "22:00",
      bio: "Derinlemesine buharlı erkek cilt bakımı, onarıcı keratin kürleri ve doğal görünümlü renklendirme uygulamalarında uzman.",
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
   * Sayıyı Türkçe binlik ayracıyla (`1.000`) biçimlendirir.
   */
  function formatCurrencyAmount(amount) {
    try {
      return `${Number(amount).toLocaleString("tr-TR")} ${shop.currency}`;
    } catch {
      return `${amount} ${shop.currency}`;
    }
  }

  /**
   * Hizmet fiyatını okunabilir metne çevirir (`1.000 ₺` veya `Fiyat Belirlenecek`).
   */
  function formatServicePrice(service) {
    const effective = getEffectiveServicePrice(service);
    if (effective !== null && effective > 0) {
      return formatCurrencyAmount(effective);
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
      return formatCurrencyAmount(knownSum);
    }
    if (knownSum > 0) {
      return `${formatCurrencyAmount(knownSum)} + Belirlenecek`;
    }
    return shop.pendingPriceText;
  }

  /**
   * Haftanın gününe göre (0: Pazar, 6: Cumartesi) salon kapanış saatini döndürür.
   */
  function getCloseHourForDay(dayOfWeek) {
    if (dayOfWeek === 6 && shop.saturdayCloseHour) {
      return shop.saturdayCloseHour;
    }
    return shop.closeHour;
  }

  global.formatServicePrice = formatServicePrice;
  global.FIDAN_DATA = {
    PRICE_OVERRIDES_KEY,
    shop,
    categories,
    services,
    barbers,
    getCloseHourForDay,
    getPriceOverrides,
    savePriceOverrides,
    clearPriceOverrides,
    getEffectiveServicePrice,
    formatServicePrice,
    formatTotalPrice,
  };
})(window);
