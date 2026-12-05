/**
 * Fidan Berber Salonu — Önyüz Uygulaması & 4 Adımlı Online Randevu Sihirbazı
 */

(function (global, doc) {
  "use strict";

  const DATA = global.FIDAN_DATA;
  const API = global.FidanAPI;

  if (!DATA || !API) {
    console.error("FIDAN_DATA veya FidanAPI yüklenemedi.");
    return;
  }

  const ANY_BARBER = {
    id: "any",
    name: "İlk Müsait Usta (Fark Etmez)",
    role: "Otomatik Atama",
    experience: "En Hızlı Seçenek",
    initials: "★",
    offDays: DATA.shop.closedDays.slice(),
    startHour: DATA.shop.openHour,
    endHour: DATA.shop.closeHour,
    saturdayEndHour: DATA.shop.saturdayCloseHour || "22:30",
    bio: "Seçtiğiniz tarih ve saatte müsait olan ilk ustamız otomatik olarak randevunuza atanır.",
  };

  const TR_DAYS_SHORT = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
  const TR_DAYS_FULL = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
  const TR_MONTHS_SHORT = [
    "Oca", "Şub", "Mar", "Nis", "May", "Haz",
    "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara",
  ];
  const TR_MONTHS_FULL = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
  ];

  // Uygulama Durumu
  const state = {
    activeCategory: "all",
    selectedServiceIds: [],
    selectedBarberId: null, // "any" veya usta ID
    selectedDate: null, // "YYYY-MM-DD"
    selectedTime: null, // "HH:MM"
    currentStep: 1,
    maxVisitedStep: 1,
    availabilityCache: {
      date: null,
      bookedSlots: [],
      blockedSlots: [],
      loading: false,
    },
    lastAppointment: null,
    isSubmitting: false,
  };

  // Sık Kullanılan DOM Referansları
  const dom = {};

  function cacheDom() {
    dom.navbar = doc.getElementById("navbar");
    dom.shopStatusBadge = doc.getElementById("shop-status-badge");
    dom.mobileMenuBtn = doc.getElementById("mobile-menu-btn");
    dom.navLinks = doc.getElementById("nav-links");

    dom.menuCategoryTabs = doc.getElementById("menu-category-tabs");
    dom.menuItemsGrid = doc.getElementById("menu-items-grid");
    dom.barbersGrid = doc.getElementById("barbers-grid");

    dom.wizardSection = doc.getElementById("randevu");
    dom.wizardSteps = doc.getElementById("wizard-steps");
    dom.wizardNav = doc.querySelector(".wizard-nav");
    dom.bookingServicesList = doc.getElementById("booking-services-list");
    dom.bookingBarbersList = doc.getElementById("booking-barbers-list");
    dom.bookingDatesList = doc.getElementById("booking-dates-list");
    dom.bookingSlotsList = doc.getElementById("booking-slots-list");
    dom.bookingForm = doc.getElementById("booking-form");
    dom.customerName = doc.getElementById("customer-name");
    dom.customerPhone = doc.getElementById("customer-phone");
    dom.customerNote = doc.getElementById("customer-note");

    dom.prevStepBtn = doc.getElementById("prev-step-btn");
    dom.nextStepBtn = doc.getElementById("next-step-btn");
    dom.submitBookingBtn = doc.getElementById("submit-booking-btn");

    dom.bookingSuccess = doc.getElementById("booking-success");
    dom.successTrackingCode = doc.getElementById("success-tracking-code");
    dom.successDetails = doc.getElementById("success-details");
    dom.whatsappShareBtn = doc.getElementById("whatsapp-share-btn");
    dom.icsDownloadBtn = doc.getElementById("ics-download-btn");
    dom.resetBookingBtn = doc.getElementById("reset-booking-btn");

    dom.summaryServices = doc.getElementById("summary-services");
    dom.summaryBarber = doc.getElementById("summary-barber");
    dom.summaryDatetime = doc.getElementById("summary-datetime");
    dom.summaryDuration = doc.getElementById("summary-duration");
    dom.summaryPrice = doc.getElementById("summary-price");

    dom.openLookupBtn = doc.getElementById("open-lookup-modal-btn");
    dom.lookupModal = doc.getElementById("lookup-modal");
    dom.closeLookupBtn = doc.getElementById("close-lookup-modal");
    dom.lookupCode = doc.getElementById("lookup-code");
    dom.lookupPhone = doc.getElementById("lookup-phone");
    dom.lookupSubmitBtn = doc.getElementById("lookup-submit-btn");
    dom.lookupResult = doc.getElementById("lookup-result");

    dom.toastContainer = doc.getElementById("toast-container");
  }

  // =========================================================================
  // Yardımcı Fonksiyonlar
  // =========================================================================

  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function timeToMinutes(timeStr) {
    const [h, m] = String(timeStr).split(":").map(Number);
    return h * 60 + m;
  }

  function minutesToTime(totalMinutes) {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  /**
   * Europe/Istanbul saat dilimine göre anlık tarih, dakika ve haftanın gününü döndürür.
   */
  function getIstanbulNow() {
    const now = new Date();
    try {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(now);

      const map = {};
      parts.forEach((p) => {
        if (p.type !== "literal") map[p.type] = p.value;
      });

      const year = Number(map.year);
      const month = Number(map.month);
      const day = Number(map.day);
      let hour = Number(map.hour);
      if (hour === 24) hour = 0;
      const minute = Number(map.minute);

      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

      return {
        dateStr,
        year,
        month,
        day,
        hour,
        minute,
        totalMinutes: hour * 60 + minute,
        dayOfWeek,
      };
    } catch {
      const dateStr = now.toISOString().slice(0, 10);
      return {
        dateStr,
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        day: now.getDate(),
        hour: now.getHours(),
        minute: now.getMinutes(),
        totalMinutes: now.getHours() * 60 + now.getMinutes(),
        dayOfWeek: now.getDay(),
      };
    }
  }

  function addDays(dateStr, offset) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + offset));
    const yy = dt.getUTCFullYear();
    const mm = dt.getUTCMonth() + 1;
    const dd = dt.getUTCDate();
    return {
      dateStr: `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`,
      year: yy,
      month: mm,
      day: dd,
      dayOfWeek: dt.getUTCDay(),
    };
  }

  function formatDateTurkish(dateStr) {
    if (!dateStr) return "";
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayName = TR_DAYS_FULL[dt.getUTCDay()];
    const monthName = TR_MONTHS_FULL[m - 1];
    return `${d} ${monthName} ${y}, ${dayName}`;
  }

  function getSelectedServices() {
    return state.selectedServiceIds
      .map((id) => DATA.services.find((s) => s.id === id))
      .filter(Boolean);
  }

  function getTotalDuration() {
    const list = getSelectedServices();
    if (list.length === 0) return 0;
    return list.reduce((sum, s) => sum + (Number(s.duration) || 30), 0);
  }

  function getBarberById(id) {
    if (!id) return null;
    if (id === "any") return ANY_BARBER;
    return DATA.barbers.find((b) => b.id === id) || null;
  }

  /**
   * Türkiye cep telefonu numarasını yazarken okunaklı `05XX XXX XX XX` biçimine yaklaştırır.
   */
  function formatPhoneInput(value) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("90") && digits.length > 10) {
      digits = "0" + digits.slice(2);
    }
    if (digits.length > 0 && digits[0] === "5") {
      digits = "0" + digits;
    }
    digits = digits.slice(0, 11);

    if (digits.length <= 4) return digits;
    if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
    if (digits.length <= 9) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
  }

  // =========================================================================
  // Toast Bildirimleri
  // =========================================================================

  function showToast(message, type = "info", action = null) {
    if (!dom.toastContainer) return;

    const toast = doc.createElement("div");
    toast.className = `toast toast-${type}`;

    const textSpan = doc.createElement("span");
    textSpan.textContent = message;
    textSpan.style.flex = "1";
    toast.appendChild(textSpan);

    if (action && action.label && typeof action.onClick === "function") {
      const actionBtn = doc.createElement("button");
      actionBtn.type = "button";
      actionBtn.textContent = action.label;
      actionBtn.style.cssText =
        "color: var(--gold-hover); font-weight: 700; font-size: 0.82rem; white-space: nowrap; text-decoration: underline; margin-left: 6px;";
      actionBtn.addEventListener("click", () => {
        action.onClick();
        toast.remove();
      });
      toast.appendChild(actionBtn);
    }

    dom.toastContainer.appendChild(toast);

    // Aynı anda en fazla 3 bildirim tut
    while (dom.toastContainer.children.length > 3) {
      dom.toastContainer.firstElementChild.remove();
    }

    setTimeout(() => {
      if (toast.parentNode) {
        toast.style.opacity = "0";
        toast.style.transform = "translateY(6px)";
        toast.style.transition = "opacity 200ms ease, transform 200ms ease";
        setTimeout(() => toast.remove(), 220);
      }
    }, 3800);
  }

  // =========================================================================
  // Canlı Dükkan Durumu & Navigasyon
  // =========================================================================

  function formatHourUntil(timeStr) {
    const [hourStr, minStr] = String(timeStr || "").split(":");
    const hour = Number(hourStr);
    const minute = Number(minStr || 0);

    if (minute !== 0) {
      const ones = minute % 10;
      if (ones === 2 || ones === 7 || minute === 20 || minute === 50) {
        return `${timeStr}'ye Kadar`;
      }
      if (ones === 6) {
        return `${timeStr}'ya Kadar`;
      }
      if (ones === 9 || minute === 10 || minute === 30 || minute === 40) {
        return `${timeStr}'a Kadar`;
      }
      return `${timeStr}'e Kadar`;
    }

    if (hour === 22 || hour === 20 || hour === 12 || hour === 2) {
      return `${timeStr}'ye Kadar`;
    }
    if (hour === 19 || hour === 10 || hour === 9) {
      return `${timeStr}'a Kadar`;
    }
    if (hour === 16 || hour === 6) {
      return `${timeStr}'ya Kadar`;
    }
    return `${timeStr}'e Kadar`;
  }

  function updateShopStatusBadge() {
    if (!dom.shopStatusBadge) return;
    const ist = getIstanbulNow();
    const closeHour = DATA.getCloseHourForDay
      ? DATA.getCloseHourForDay(ist.dayOfWeek)
      : (ist.dayOfWeek === 6 ? (DATA.shop.saturdayCloseHour || DATA.shop.closeHour) : DATA.shop.closeHour);
    const openMin = timeToMinutes(DATA.shop.openHour);
    const closeMin = timeToMinutes(closeHour);
    const isClosedDay = DATA.shop.closedDays.includes(ist.dayOfWeek);

    if (!isClosedDay && ist.totalMinutes >= openMin && ist.totalMinutes < closeMin) {
      dom.shopStatusBadge.classList.add("is-open");
      dom.shopStatusBadge.classList.remove("is-closed");
      dom.shopStatusBadge.textContent = `Şu An Açık • ${formatHourUntil(closeHour)}`;
      return;
    }

    dom.shopStatusBadge.classList.add("is-closed");
    dom.shopStatusBadge.classList.remove("is-open");

    if (!isClosedDay && ist.totalMinutes < openMin) {
      dom.shopStatusBadge.textContent = `Şu An Kapalı • Bugün ${DATA.shop.openHour}`;
      return;
    }

    // Yarın açık mı yoksa sonraki iş günü mü?
    const tomorrowDay = (ist.dayOfWeek + 1) % 7;
    if (!DATA.shop.closedDays.includes(tomorrowDay)) {
      dom.shopStatusBadge.textContent = `Şu An Kapalı • Yarın ${DATA.shop.openHour}`;
    } else {
      let nextOpenLabel = "Pazartesi";
      for (let i = 2; i <= 7; i++) {
        const candidateDay = (ist.dayOfWeek + i) % 7;
        if (!DATA.shop.closedDays.includes(candidateDay)) {
          nextOpenLabel = TR_DAYS_FULL[candidateDay];
          break;
        }
      }
      dom.shopStatusBadge.textContent = `Şu An Kapalı • ${nextOpenLabel} ${DATA.shop.openHour}`;
    }
  }

  function setupNavigation() {
    if (dom.mobileMenuBtn && dom.navLinks) {
      dom.mobileMenuBtn.addEventListener("click", () => {
        const isOpen = dom.navLinks.classList.toggle("open");
        dom.mobileMenuBtn.classList.toggle("active", isOpen);
        dom.mobileMenuBtn.setAttribute("aria-expanded", String(isOpen));
      });

      dom.navLinks.querySelectorAll(".nav-link").forEach((link) => {
        link.addEventListener("click", () => {
          dom.navLinks.classList.remove("open");
          dom.mobileMenuBtn.classList.remove("active");
          dom.mobileMenuBtn.setAttribute("aria-expanded", "false");
        });
      });
    }

    const handleScroll = () => {
      if (!dom.navbar) return;
      dom.navbar.classList.toggle("scrolled", global.scrollY > 24);
    };
    global.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
  }

  // =========================================================================
  // Hizmet & Fiyat Tarifesi (#hizmetler)
  // =========================================================================

  function renderCategoryTabs() {
    if (!dom.menuCategoryTabs) return;
    dom.menuCategoryTabs.innerHTML = DATA.categories
      .map((cat) => {
        const isActive = cat.id === state.activeCategory;
        return `
          <button
            type="button"
            class="category-tab ${isActive ? "active" : ""}"
            data-category="${escapeHtml(cat.id)}"
            role="tab"
            aria-selected="${isActive ? "true" : "false"}"
          >
            ${escapeHtml(cat.label)}
          </button>
        `;
      })
      .join("");
  }

  function renderMenuGrid() {
    if (!dom.menuItemsGrid) return;
    const filtered =
      state.activeCategory === "all"
        ? DATA.services
        : DATA.services.filter((s) => s.category === state.activeCategory);

    dom.menuItemsGrid.innerHTML = filtered
      .map((service) => {
        const isSelected = state.selectedServiceIds.includes(service.id);
        const priceText = DATA.formatServicePrice(service);
        return `
          <article class="menu-item-card ${isSelected ? "selected" : ""}" data-service-id="${escapeHtml(service.id)}">
            <div class="menu-item-header">
              <h3 class="menu-item-title">${escapeHtml(service.name)}</h3>
              <span class="menu-item-dots" aria-hidden="true"></span>
              <span class="menu-item-price">${escapeHtml(priceText)}</span>
            </div>
            <p class="menu-item-desc">${escapeHtml(service.desc)}</p>
            <div class="menu-item-footer">
              <span class="menu-item-duration">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                ${Number(service.duration)} dk
              </span>
              <button
                type="button"
                class="menu-select-btn ${isSelected ? "selected" : ""}"
                data-action="toggle-service"
                data-service-id="${escapeHtml(service.id)}"
              >
                ${isSelected ? "✓ Seçildi" : "+ Randevuya Ekle"}
              </button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Ustalarımız (#ustalar)
  // =========================================================================

  function renderBarbersGrid() {
    if (!dom.barbersGrid) return;
    dom.barbersGrid.innerHTML = DATA.barbers
      .map((barber) => {
        const isSelected = state.selectedBarberId === barber.id;
        const tagsHtml = barber.specialties
          .map((tag) => `<span class="barber-tag">${escapeHtml(tag)}</span>`)
          .join("");

        return `
          <article class="barber-card ${isSelected ? "selected" : ""}" data-barber-id="${escapeHtml(barber.id)}">
            <div class="barber-header">
              <div class="barber-avatar" aria-hidden="true">${escapeHtml(barber.initials)}</div>
              <div>
                <h3 class="barber-name">${escapeHtml(barber.name)}</h3>
                <span class="barber-role">${escapeHtml(barber.role)}</span>
                <span class="barber-exp-badge">${escapeHtml(barber.experience)}</span>
              </div>
            </div>
            <p class="barber-bio">${escapeHtml(barber.bio)}</p>
            <div class="barber-tags">${tagsHtml}</div>
            <div class="barber-hours">
              <span>Çalışma Takvimi</span>
              <strong>${escapeHtml(barber.workHours)}</strong>
            </div>
            <button
              type="button"
              class="barber-book-btn"
              data-action="book-barber"
              data-barber-id="${escapeHtml(barber.id)}"
            >
              ${isSelected ? "✓ Seçili Usta • Randevuya Git" : "Bu Ustadan Randevu Al"}
            </button>
          </article>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Hizmet & Usta Seçim Senkronizasyonu
  // =========================================================================

  function toggleServiceSelection(serviceId, fromMenu = false) {
    const service = DATA.services.find((s) => s.id === serviceId);
    if (!service) return;

    const idx = state.selectedServiceIds.indexOf(serviceId);
    let added = false;
    if (idx === -1) {
      state.selectedServiceIds.push(serviceId);
      added = true;
    } else {
      state.selectedServiceIds.splice(idx, 1);
    }

    // Hizmet değişince önceki başarı ekranı açıksa sihirbazı tekrar göster
    if (!dom.bookingSuccess.classList.contains("hidden")) {
      resetWizardViewOnly();
    }

    renderMenuGrid();
    renderWizardServices();
    updateSummary();

    // Eğer Adım 3'teysek toplam süre değişmiş olabileceği için slotları yeniden hesapla
    if (state.currentStep === 3 && state.selectedDate) {
      renderSlots();
    }

    if (fromMenu) {
      if (added) {
        showToast(`${service.name} eklendi`, "success", {
          label: "Randevuya Git →",
          onClick: () => scrollToBooking(1),
        });
      } else {
        showToast(`${service.name} çıkarıldı`, "info");
      }
    }
  }

  function selectBarber(barberId, shouldNavigate = false) {
    const barber = getBarberById(barberId);
    if (!barber) return;

    const changed = state.selectedBarberId !== barberId;
    state.selectedBarberId = barberId;

    if (changed) {
      state.selectedTime = null;
      // Yeni ustanın izin gününe denk geliyorsa seçili tarihi sıfırla
      if (state.selectedDate) {
        const [y, m, d] = state.selectedDate.split("-").map(Number);
        const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        const dateCheck = isDateDisabledForBarber(dayOfWeek, barberId);
        if (dateCheck && dateCheck.disabled) {
          state.selectedDate = null;
        }
      }
    }

    if (!dom.bookingSuccess.classList.contains("hidden")) {
      resetWizardViewOnly();
    }

    renderBarbersGrid();
    renderWizardBarbers();
    updateSummary();

    if (shouldNavigate) {
      const targetStep = state.selectedServiceIds.length > 0 ? 3 : 1;
      scrollToBooking(targetStep);
      if (state.selectedServiceIds.length > 0) {
        showToast(`${barber.name} seçildi. Tarih ve saat seçebilirsiniz.`, "success");
      } else {
        showToast(`${barber.name} seçildi. Şimdi almak istediğiniz hizmeti seçin.`, "info");
      }
    } else if (state.currentStep === 3) {
      renderDatesStrip();
      loadAvailabilityAndRenderSlots();
    }
  }

  function scrollToBooking(stepNumber) {
    if (stepNumber) {
      goToStep(stepNumber);
    }
    if (dom.wizardSection) {
      dom.wizardSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // =========================================================================
  // 4 Adımlı Randevu Sihirbazı
  // =========================================================================

  function renderWizardServices() {
    if (!dom.bookingServicesList) return;

    dom.bookingServicesList.innerHTML = DATA.services
      .map((service) => {
        const isSelected = state.selectedServiceIds.includes(service.id);
        const priceText = DATA.formatServicePrice(service);
        return `
          <button
            type="button"
            class="booking-service-card ${isSelected ? "selected" : ""}"
            data-service-id="${escapeHtml(service.id)}"
            aria-pressed="${isSelected ? "true" : "false"}"
          >
            <div>
              <div style="font-weight: 600; color: var(--text-primary); font-size: 0.96rem; margin-bottom: 3px;">
                ${escapeHtml(service.name)}
              </div>
              <div style="font-size: 0.82rem; color: var(--text-secondary);">
                ${Number(service.duration)} dk • <span style="color: var(--gold-hover); font-weight: 600;">${escapeHtml(priceText)}</span>
              </div>
            </div>
            <span
              style="
                width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0;
                display: inline-flex; align-items: center; justify-content: center;
                font-size: 0.85rem; font-weight: 700;
                border: 1px solid ${isSelected ? "var(--gold)" : "var(--border-medium)"};
                background: ${isSelected ? "var(--gold)" : "transparent"};
                color: ${isSelected ? "var(--bg-primary)" : "var(--text-muted)"};
              "
              aria-hidden="true"
            >
              ${isSelected ? "✓" : "+"}
            </span>
          </button>
        `;
      })
      .join("");
  }

  function renderWizardBarbers() {
    if (!dom.bookingBarbersList) return;
    const allOptions = [ANY_BARBER].concat(DATA.barbers);

    dom.bookingBarbersList.innerHTML = allOptions
      .map((barber) => {
        const isSelected = state.selectedBarberId === barber.id;
        return `
          <button
            type="button"
            class="booking-barber-card ${isSelected ? "selected" : ""}"
            data-barber-id="${escapeHtml(barber.id)}"
            aria-pressed="${isSelected ? "true" : "false"}"
          >
            <div class="barber-avatar" style="width: 54px; height: 54px; font-size: 1.15rem;" aria-hidden="true">
              ${escapeHtml(barber.initials)}
            </div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-weight: 700; color: var(--text-primary); font-size: 0.98rem;">
                ${escapeHtml(barber.name)}
              </div>
              <div style="font-size: 0.82rem; color: var(--gold); font-weight: 600; margin-bottom: 2px;">
                ${escapeHtml(barber.role)}
              </div>
              <div style="font-size: 0.78rem; color: var(--text-secondary);">
                ${escapeHtml(barber.workHours || barber.experience)}
              </div>
            </div>
          </button>
        `;
      })
      .join("");
  }

  function isDateDisabledForBarber(dayOfWeek, barberId) {
    if (DATA.shop.closedDays.includes(dayOfWeek)) {
      return { disabled: true, reason: "Kapalı" };
    }
    if (!barberId || barberId === "any") {
      const allOff = DATA.barbers.every((b) => b.offDays.includes(dayOfWeek));
      return allOff ? { disabled: true, reason: "Kapalı" } : { disabled: false, reason: "" };
    }
    const barber = getBarberById(barberId);
    if (barber && barber.offDays.includes(dayOfWeek)) {
      return { disabled: true, reason: "İzinli" };
    }
    return { disabled: false, reason: "" };
  }

  function renderDatesStrip() {
    if (!dom.bookingDatesList) return;
    const ist = getIstanbulNow();
    const days = [];
    for (let i = 0; i < 14; i++) {
      const info = addDays(ist.dateStr, i);
      const status = isDateDisabledForBarber(info.dayOfWeek, state.selectedBarberId);
      days.push(Object.assign(info, status, { isToday: i === 0 }));
    }

    // Seçili tarih yoksa veya yeni ustaya kapalıysa ilk müsait günü otomatik seç
    const currentValid = days.find((d) => d.dateStr === state.selectedDate && !d.disabled);
    if (!currentValid) {
      const firstOpen = days.find((d) => !d.disabled);
      state.selectedDate = firstOpen ? firstOpen.dateStr : null;
      state.selectedTime = null;
    }

    dom.bookingDatesList.innerHTML = days
      .map((d) => {
        const isSelected = d.dateStr === state.selectedDate && !d.disabled;
        const dayLabel = d.isToday ? "Bugün" : TR_DAYS_SHORT[d.dayOfWeek];
        const dateLabel = `${d.day} ${TR_MONTHS_SHORT[d.month - 1]}`;
        return `
          <button
            type="button"
            class="date-card ${isSelected ? "selected" : ""}"
            data-date="${escapeHtml(d.dateStr)}"
            ${d.disabled ? "disabled" : ""}
            style="${d.disabled ? "opacity: 0.42; cursor: not-allowed;" : ""}"
          >
            <span style="font-size: 0.76rem; color: ${isSelected ? "var(--gold-hover)" : "var(--text-secondary)"}; font-weight: 600;">
              ${escapeHtml(dayLabel)}
            </span>
            <strong style="font-size: 0.96rem; color: var(--text-primary);">
              ${escapeHtml(dateLabel)}
            </strong>
            ${
              d.disabled
                ? `<span style="font-size: 0.7rem; color: var(--danger); font-weight: 600;">${escapeHtml(d.reason)}</span>`
                : `<span style="font-size: 0.7rem; color: var(--text-muted);">${escapeHtml(TR_DAYS_SHORT[d.dayOfWeek])}</span>`
            }
          </button>
        `;
      })
      .join("");
  }

  function isSlotAvailableForBarber(barber, dateStr, slotStartMin, totalDuration, bookedSlots, blockedSlots, ist) {
    if (!barber || !dateStr) return false;

    const [y, m, d] = dateStr.split("-").map(Number);
    const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

    if (DATA.shop.closedDays.includes(dayOfWeek) || barber.offDays.includes(dayOfWeek)) {
      return false;
    }

    const shopCloseHour = DATA.getCloseHourForDay
      ? DATA.getCloseHourForDay(dayOfWeek)
      : (dayOfWeek === 6 ? (DATA.shop.saturdayCloseHour || DATA.shop.closeHour) : DATA.shop.closeHour);
    const barberEndHour =
      dayOfWeek === 6
        ? (barber.saturdayEndHour || shopCloseHour)
        : (barber.endHour || shopCloseHour);

    const barberStartMin = timeToMinutes(barber.startHour || DATA.shop.openHour);
    const barberEndMin = Math.min(
      timeToMinutes(barberEndHour),
      timeToMinutes(shopCloseHour)
    );

    const slotEndMin = slotStartMin + totalDuration;
    if (slotStartMin < barberStartMin || slotEndMin > barberEndMin) {
      return false;
    }

    // Bugün seçiliyse geçmiş saatleri kapat
    if (dateStr === ist.dateStr && slotStartMin <= ist.totalMinutes) {
      return false;
    }

    const interval = DATA.shop.slotIntervalMinutes || 30;

    // Randevu çakışma kontrolü
    const hasBookedConflict = bookedSlots.some((row) => {
      if (row.barber_id !== barber.id) return false;
      if (row.status === "cancelled") return false;
      const existStart = timeToMinutes(row.appointment_time);
      const existDur = Math.max(interval, Number(row.total_duration) || interval);
      const existEnd = existStart + existDur;
      return slotStartMin < existEnd && slotEndMin > existStart;
    });
    if (hasBookedConflict) return false;

    // Admin tarafından kapatılan saat kontrolü
    const hasBlockedConflict = blockedSlots.some((row) => {
      if (row.barber_id !== barber.id) return false;
      const blockStart = timeToMinutes(row.blocked_time);
      const blockEnd = blockStart + interval;
      return slotStartMin < blockEnd && slotEndMin > blockStart;
    });
    if (hasBlockedConflict) return false;

    return true;
  }

  function getAvailableBarbersForSlot(dateStr, slotTime, totalDuration, bookedSlots, blockedSlots) {
    const ist = getIstanbulNow();
    const slotStartMin = timeToMinutes(slotTime);
    return DATA.barbers.filter((barber) =>
      isSlotAvailableForBarber(
        barber,
        dateStr,
        slotStartMin,
        totalDuration,
        bookedSlots,
        blockedSlots,
        ist
      )
    );
  }

  async function loadAvailabilityAndRenderSlots() {
    if (!dom.bookingSlotsList) return;
    if (!state.selectedDate) {
      dom.bookingSlotsList.innerHTML =
        `<p style="grid-column: 1 / -1; color: var(--text-secondary); font-size: 0.9rem;">Uygun tarih bulunamadı.</p>`;
      return;
    }

    const requestDate = state.selectedDate;
    const requestBarber = state.selectedBarberId;
    state.availabilityCache.loading = true;
    dom.bookingSlotsList.innerHTML =
      `<p style="grid-column: 1 / -1; color: var(--text-secondary); font-size: 0.9rem;">Müsait saatler kontrol ediliyor...</p>`;

    const barberParam = requestBarber && requestBarber !== "any" ? requestBarber : "";
    const res = await API.getAvailability(requestDate, barberParam);

    // Kullanıcı tarih veya ustayı değiştirmişse eski yanıtı yoksay
    if (state.selectedDate !== requestDate || state.selectedBarberId !== requestBarber) {
      return;
    }

    state.availabilityCache = {
      date: requestDate,
      bookedSlots: res && res.ok ? res.bookedSlots || [] : [],
      blockedSlots: res && res.ok ? res.blockedSlots || [] : [],
      loading: false,
    };

    renderSlots();
  }

  function renderSlots() {
    if (!dom.bookingSlotsList) return;
    if (state.availabilityCache.loading) return;

    const dateStr = state.selectedDate;
    if (!dateStr) return;

    const ist = getIstanbulNow();
    const [dateY, dateM, dateD] = dateStr.split("-").map(Number);
    const selectedDayOfWeek = new Date(Date.UTC(dateY, dateM - 1, dateD)).getUTCDay();
    const dayCloseHour = DATA.getCloseHourForDay
      ? DATA.getCloseHourForDay(selectedDayOfWeek)
      : (selectedDayOfWeek === 6 ? (DATA.shop.saturdayCloseHour || DATA.shop.closeHour) : DATA.shop.closeHour);
    const openMin = timeToMinutes(DATA.shop.openHour);
    const closeMin = timeToMinutes(dayCloseHour);
    const interval = DATA.shop.slotIntervalMinutes || 30;
    const totalDuration = Math.max(interval, getTotalDuration());
    const { bookedSlots, blockedSlots } = state.availabilityCache;
    const selectedBarberId = state.selectedBarberId || "any";

    const slotsHtml = [];
    let anySlotOpen = false;
    let selectedTimeStillValid = false;

    for (let m = openMin; m < closeMin; m += interval) {
      const timeStr = minutesToTime(m);
      let available = false;

      if (selectedBarberId === "any") {
        available = DATA.barbers.some((b) =>
          isSlotAvailableForBarber(b, dateStr, m, totalDuration, bookedSlots, blockedSlots, ist)
        );
      } else {
        const barber = getBarberById(selectedBarberId);
        available = isSlotAvailableForBarber(
          barber,
          dateStr,
          m,
          totalDuration,
          bookedSlots,
          blockedSlots,
          ist
        );
      }

      if (available) anySlotOpen = true;
      const isSelected = available && state.selectedTime === timeStr;
      if (isSelected) selectedTimeStillValid = true;

      slotsHtml.push(`
        <button
          type="button"
          class="slot-btn ${isSelected ? "selected slot-selected" : ""} ${!available ? "slot-booked" : ""}"
          data-time="${escapeHtml(timeStr)}"
          ${!available ? "disabled aria-disabled=\"true\"" : ""}
          title="${available ? `${timeStr} — Müsait` : `${timeStr} — Dolu veya Süre Yetersiz`}"
        >
          ${escapeHtml(timeStr)}
        </button>
      `);
    }

    if (state.selectedTime && !selectedTimeStillValid) {
      state.selectedTime = null;
      updateSummary();
    }

    if (!anySlotOpen) {
      slotsHtml.push(
        `<p style="grid-column: 1 / -1; color: var(--text-secondary); font-size: 0.88rem; margin-top: 6px;">
          Bu tarihte seçili hizmet süresi (${totalDuration} dk) için müsait saat bulunmamaktadır. Lütfen başka bir tarih veya usta seçiniz.
        </p>`
      );
    }

    dom.bookingSlotsList.innerHTML = slotsHtml.join("");
  }

  function goToStep(stepNumber) {
    const target = Math.max(1, Math.min(4, Number(stepNumber)));
    state.currentStep = target;
    if (target > state.maxVisitedStep) {
      state.maxVisitedStep = target;
    }

    // Adım göstergelerini güncelle
    if (dom.wizardSteps) {
      dom.wizardSteps.querySelectorAll(".wizard-step").forEach((el) => {
        const s = Number(el.getAttribute("data-step"));
        el.classList.toggle("active", s === target);
        el.classList.toggle("completed", s < target);
      });
    }

    // Panelleri güncelle
    for (let i = 1; i <= 4; i++) {
      const panel = doc.getElementById(`step-${i}`);
      if (panel) {
        panel.classList.toggle("active", i === target);
      }
    }

    // Alt navigasyon butonları
    if (dom.prevStepBtn) {
      dom.prevStepBtn.classList.toggle("hidden", target === 1);
    }
    if (dom.nextStepBtn) {
      dom.nextStepBtn.classList.toggle("hidden", target === 4);
    }
    if (dom.submitBookingBtn) {
      dom.submitBookingBtn.classList.toggle("hidden", target !== 4);
    }

    if (target === 3) {
      renderDatesStrip();
      loadAvailabilityAndRenderSlots();
    }
  }

  function validateStep(stepNumber) {
    if (stepNumber === 1) {
      if (state.selectedServiceIds.length === 0) {
        showToast("Lütfen devam etmek için en az 1 hizmet seçiniz.", "warning");
        return false;
      }
      return true;
    }

    if (stepNumber === 2) {
      if (!state.selectedBarberId) {
        showToast("Lütfen bir usta veya 'İlk Müsait Usta' seçiniz.", "warning");
        return false;
      }
      return true;
    }

    if (stepNumber === 3) {
      if (!state.selectedDate || !state.selectedTime) {
        showToast("Lütfen randevu tarihi ve saat dilimi seçiniz.", "warning");
        return false;
      }
      return true;
    }

    return true;
  }

  function updateSummary() {
    const selectedServices = getSelectedServices();
    const totalDuration = getTotalDuration();
    const totalPriceText = DATA.formatTotalPrice(selectedServices);
    const barber = getBarberById(state.selectedBarberId);

    if (dom.summaryServices) {
      if (selectedServices.length === 0) {
        dom.summaryServices.innerHTML = `<span class="summary-empty">Henüz hizmet seçilmedi</span>`;
      } else {
        dom.summaryServices.innerHTML = selectedServices
          .map((srv) => {
            const pText = DATA.formatServicePrice(srv);
            return `
              <div style="display: flex; justify-content: space-between; gap: 10px; font-size: 0.88rem;">
                <span>• ${escapeHtml(srv.name)} <small style="color: var(--text-muted);">(${srv.duration} dk)</small></span>
                <span style="color: var(--gold-hover); font-weight: 600; white-space: nowrap;">${escapeHtml(pText)}</span>
              </div>
            `;
          })
          .join("");
      }
    }

    if (dom.summaryBarber) {
      if (barber) {
        dom.summaryBarber.textContent = barber.name;
      } else {
        dom.summaryBarber.innerHTML = `<span class="summary-empty">Henüz seçilmedi</span>`;
      }
    }

    if (dom.summaryDatetime) {
      if (state.selectedDate && state.selectedTime) {
        dom.summaryDatetime.textContent = `${formatDateTurkish(state.selectedDate)} • ${state.selectedTime}`;
      } else if (state.selectedDate) {
        dom.summaryDatetime.textContent = `${formatDateTurkish(state.selectedDate)} • Saat seçilmedi`;
      } else {
        dom.summaryDatetime.innerHTML = `<span class="summary-empty">Henüz seçilmedi</span>`;
      }
    }

    if (dom.summaryDuration) {
      dom.summaryDuration.textContent = `${totalDuration} dk`;
    }

    if (dom.summaryPrice) {
      dom.summaryPrice.textContent = totalPriceText;
    }
  }

  // =========================================================================
  // Randevu Oluşturma, Başarı Ekranı, WhatsApp & ICS Takvim
  // =========================================================================

  async function handleBookingSubmit() {
    if (state.isSubmitting) return;
    if (!validateStep(1) || !validateStep(2) || !validateStep(3)) return;

    const customerName = dom.customerName ? dom.customerName.value.trim() : "";
    const customerPhoneRaw = dom.customerPhone ? dom.customerPhone.value.trim() : "";
    const customerNote = dom.customerNote ? dom.customerNote.value.trim() : "";

    if (customerName.length < 3) {
      showToast("Lütfen ad soyad bilginizi eksiksiz giriniz (en az 3 karakter).", "error");
      if (dom.customerName) dom.customerName.focus();
      return;
    }

    const normalizedPhone = API.normalizePhone(customerPhoneRaw);
    if (!normalizedPhone) {
      showToast("Geçerli bir Türkiye cep telefonu giriniz (Örn: 05XX XXX XX XX).", "error");
      if (dom.customerPhone) dom.customerPhone.focus();
      return;
    }

    const selectedServices = getSelectedServices();
    const totalDuration = Math.max(DATA.shop.slotIntervalMinutes || 30, getTotalDuration());
    const totalPriceText = DATA.formatTotalPrice(selectedServices);
    const servicesPayload = selectedServices.map((s) => ({
      id: s.id,
      name: s.name,
      duration: s.duration,
      priceText: DATA.formatServicePrice(s),
    }));

    state.isSubmitting = true;
    const originalBtnText = dom.submitBookingBtn ? dom.submitBookingBtn.textContent : "Randevuyu Onayla";
    if (dom.submitBookingBtn) {
      dom.submitBookingBtn.disabled = true;
      dom.submitBookingBtn.textContent = "Randevu Kaydediliyor...";
    }

    try {
      let candidateBarbers = [];
      if (state.selectedBarberId === "any") {
        // En güncel doluluğu çek ve müsait ustaları belirle
        const freshAvail = await API.getAvailability(state.selectedDate, "");
        const booked = freshAvail && freshAvail.ok ? freshAvail.bookedSlots || [] : [];
        const blocked = freshAvail && freshAvail.ok ? freshAvail.blockedSlots || [] : [];
        candidateBarbers = getAvailableBarbersForSlot(
          state.selectedDate,
          state.selectedTime,
          totalDuration,
          booked,
          blocked
        );
        if (candidateBarbers.length === 0) {
          showToast("Seçtiğiniz saat dilimi az önce doldu. Lütfen başka bir saat seçiniz.", "error");
          goToStep(3);
          return;
        }
      } else {
        const chosen = getBarberById(state.selectedBarberId);
        if (chosen) candidateBarbers = [chosen];
      }

      let result = null;
      for (let i = 0; i < candidateBarbers.length; i++) {
        const barber = candidateBarbers[i];
        result = await API.createAppointment({
          customer_name: customerName,
          customer_phone: normalizedPhone,
          barber_id: barber.id,
          barber_name: barber.name,
          services: servicesPayload,
          total_duration: totalDuration,
          total_price_text: totalPriceText,
          appointment_date: state.selectedDate,
          appointment_time: state.selectedTime,
          notes: customerNote,
        });

        if (result && result.ok) {
          break;
        }
        // "any" modunda 409 çakışması yaşanırsa sıradaki müsait ustayı dene
        if (state.selectedBarberId === "any" && result && result.status === 409) {
          continue;
        }
        break;
      }

      if (!result || !result.ok) {
        const errMsg = (result && result.error) || "Randevu oluşturulamadı. Lütfen tekrar deneyiniz.";
        showToast(errMsg, "error");
        if (result && result.status === 409) {
          goToStep(3);
        }
        return;
      }

      state.lastAppointment = result.appointment;
      showBookingSuccess(result.appointment);
      showToast("Randevunuz başarıyla onaylandı!", "success");
    } finally {
      state.isSubmitting = false;
      if (dom.submitBookingBtn) {
        dom.submitBookingBtn.disabled = false;
        dom.submitBookingBtn.textContent = originalBtnText;
      }
    }
  }

  function showBookingSuccess(appointment) {
    if (!dom.bookingSuccess) return;

    // Adım panellerini ve alt navigasyonu gizle
    for (let i = 1; i <= 4; i++) {
      const panel = doc.getElementById(`step-${i}`);
      if (panel) panel.classList.remove("active");
    }
    if (dom.wizardNav) dom.wizardNav.classList.add("hidden");
    if (dom.wizardSteps) {
      dom.wizardSteps.querySelectorAll(".wizard-step").forEach((el) => {
        el.classList.remove("active");
        el.classList.add("completed");
      });
    }

    if (dom.successTrackingCode) {
      dom.successTrackingCode.textContent = appointment.tracking_code || "FDN-0000";
    }

    const serviceNames = (appointment.services || []).map((s) => s.name).join(", ");
    if (dom.successDetails) {
      dom.successDetails.innerHTML = `
        <div style="display: grid; gap: 8px;">
          <div><strong>Müşteri:</strong> ${escapeHtml(appointment.customer_name)}</div>
          <div><strong>Telefon:</strong> ${escapeHtml(API.formatPhoneDisplay(appointment.customer_phone))}</div>
          <div><strong>Usta:</strong> ${escapeHtml(appointment.barber_name)}</div>
          <div><strong>Tarih &amp; Saat:</strong> ${escapeHtml(formatDateTurkish(appointment.appointment_date))} • ${escapeHtml(appointment.appointment_time)}</div>
          <div><strong>Hizmetler:</strong> ${escapeHtml(serviceNames)} (${Number(appointment.total_duration)} dk)</div>
          <div><strong>Tutar:</strong> ${escapeHtml(appointment.total_price_text)}</div>
          ${appointment.notes ? `<div><strong>Not:</strong> ${escapeHtml(appointment.notes)}</div>` : ""}
        </div>
      `;
    }

    dom.bookingSuccess.classList.remove("hidden");
  }

  function resetWizardViewOnly() {
    if (dom.bookingSuccess) dom.bookingSuccess.classList.add("hidden");
    if (dom.wizardNav) dom.wizardNav.classList.remove("hidden");
    goToStep(state.currentStep || 1);
  }

  function resetFullBooking() {
    state.selectedServiceIds = [];
    state.selectedBarberId = null;
    state.selectedDate = null;
    state.selectedTime = null;
    state.lastAppointment = null;
    state.maxVisitedStep = 1;

    if (dom.bookingForm) dom.bookingForm.reset();
    if (dom.bookingSuccess) dom.bookingSuccess.classList.add("hidden");
    if (dom.wizardNav) dom.wizardNav.classList.remove("hidden");

    renderMenuGrid();
    renderBarbersGrid();
    renderWizardServices();
    renderWizardBarbers();
    updateSummary();
    goToStep(1);
    scrollToBooking(1);
  }

  function handleWhatsappShare() {
    const appt = state.lastAppointment;
    if (!appt) return;

    const servicesText = (appt.services || []).map((s) => s.name).join(", ");
    const msg = [
      `Merhaba ${DATA.shop.name}, online randevu oluşturdum:`,
      `• Takip Kodu: ${appt.tracking_code}`,
      `• Ad Soyad: ${appt.customer_name}`,
      `• Usta: ${appt.barber_name}`,
      `• Tarih / Saat: ${formatDateTurkish(appt.appointment_date)} - ${appt.appointment_time}`,
      `• Hizmetler: ${servicesText} (${appt.total_duration} dk)`,
      `• Tutar: ${appt.total_price_text}`,
    ].join("\n");

    const url = `https://wa.me/${DATA.shop.phoneRaw}?text=${encodeURIComponent(msg)}`;
    global.open(url, "_blank", "noopener,noreferrer");
  }

  function formatIcsUtcTimestamp(dateStr, timeStr, addMinutes = 0) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const [hh, mm] = timeStr.split(":").map(Number);
    // Türkiye kalıcı olarak UTC+3 kullanır -> UTC için 3 saat çıkar
    const utcMs = Date.UTC(y, m - 1, d, hh - 3, mm + addMinutes, 0);
    const dt = new Date(utcMs);
    const pad = (n) => String(n).padStart(2, "0");
    return (
      `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}` +
      `T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`
    );
  }

  function escapeIcsText(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n");
  }

  function handleIcsDownload() {
    const appt = state.lastAppointment;
    if (!appt) return;

    const duration = Number(appt.total_duration) || 30;
    const dtStart = formatIcsUtcTimestamp(appt.appointment_date, appt.appointment_time, 0);
    const dtEnd = formatIcsUtcTimestamp(appt.appointment_date, appt.appointment_time, duration);
    const dtStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const servicesText = (appt.services || []).map((s) => s.name).join(", ");

    const icsContent = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Fidan Berber Salonu//Online Randevu//TR",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:${appt.tracking_code}@fidanberbersalonu`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${escapeIcsText(`${DATA.shop.name} Randevu (${appt.barber_name})`)}`,
      `DESCRIPTION:${escapeIcsText(`Takip Kodu: ${appt.tracking_code}\nHizmetler: ${servicesText}\nUsta: ${appt.barber_name}\nTutar: ${appt.total_price_text}`)}`,
      `LOCATION:${escapeIcsText(DATA.shop.address)}`,
      "STATUS:CONFIRMED",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement("a");
    a.href = url;
    a.download = `fidan-randevu-${appt.tracking_code}.ics`;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // =========================================================================
  // Randevu Sorgulama & İptal Modalı (#lookup-modal)
  // =========================================================================

  function openLookupModal() {
    if (!dom.lookupModal) return;
    dom.lookupModal.classList.remove("hidden");
    if (dom.lookupResult) dom.lookupResult.innerHTML = "";
    if (dom.lookupCode) dom.lookupCode.focus();
  }

  function closeLookupModal() {
    if (!dom.lookupModal) return;
    dom.lookupModal.classList.add("hidden");
  }

  function getStatusMeta(status) {
    if (status === "completed") {
      return { label: "Tamamlandı", color: "#3498DB", bg: "rgba(52, 152, 219, 0.14)" };
    }
    if (status === "cancelled") {
      return { label: "İptal Edildi", color: "var(--danger)", bg: "var(--danger-soft)" };
    }
    return { label: "Onaylı", color: "var(--success)", bg: "var(--success-soft)" };
  }

  function renderLookupAppointment(appt, queriedPhone) {
    if (!dom.lookupResult) return;
    const statusMeta = getStatusMeta(appt.status);
    const servicesText = (appt.services || []).map((s) => s.name).join(", ");
    const canCancel = appt.status === "confirmed";

    dom.lookupResult.innerHTML = `
      <div class="lookup-detail-card">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border-subtle);">
          <strong style="font-family: var(--font-display); font-size: 1.15rem; color: var(--gold-hover); letter-spacing: 0.08em;">
            ${escapeHtml(appt.tracking_code)}
          </strong>
          <span style="padding: 4px 10px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; color: ${statusMeta.color}; background: ${statusMeta.bg};">
            ${escapeHtml(statusMeta.label)}
          </span>
        </div>
        <div style="display: grid; gap: 6px; color: var(--text-secondary);">
          <div><strong style="color: var(--text-primary);">Müşteri:</strong> ${escapeHtml(appt.customer_name)}</div>
          <div><strong style="color: var(--text-primary);">Usta:</strong> ${escapeHtml(appt.barber_name)}</div>
          <div><strong style="color: var(--text-primary);">Tarih &amp; Saat:</strong> ${escapeHtml(formatDateTurkish(appt.appointment_date))} • ${escapeHtml(appt.appointment_time)}</div>
          <div><strong style="color: var(--text-primary);">Hizmetler:</strong> ${escapeHtml(servicesText)} (${Number(appt.total_duration)} dk)</div>
          <div><strong style="color: var(--text-primary);">Tutar:</strong> ${escapeHtml(appt.total_price_text)}</div>
        </div>
        ${
          canCancel
            ? `<div style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border-subtle); display: flex; justify-content: flex-end;">
                 <button type="button" id="lookup-cancel-btn" class="btn btn-danger btn-sm">Randevuyu İptal Et</button>
               </div>`
            : ""
        }
      </div>
    `;

    const cancelBtn = doc.getElementById("lookup-cancel-btn");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", async () => {
        if (!global.confirm(`${appt.tracking_code} kodlu randevunuzu iptal etmek istediğinize emin misiniz?`)) {
          return;
        }
        cancelBtn.disabled = true;
        cancelBtn.textContent = "İptal Ediliyor...";
        const res = await API.cancelAppointment(appt.tracking_code, queriedPhone);
        if (res && res.ok) {
          showToast(res.message || "Randevunuz iptal edildi.", "success");
          appt.status = "cancelled";
          renderLookupAppointment(appt, queriedPhone);
          if (state.currentStep === 3 && state.selectedDate === appt.appointment_date) {
            loadAvailabilityAndRenderSlots();
          }
        } else {
          showToast((res && res.error) || "Randevu iptal edilemedi.", "error");
          cancelBtn.disabled = false;
          cancelBtn.textContent = "Randevuyu İptal Et";
        }
      });
    }
  }

  async function handleLookupSubmit() {
    if (!dom.lookupCode || !dom.lookupPhone || !dom.lookupResult) return;

    const code = dom.lookupCode.value.trim().toUpperCase();
    const phoneRaw = dom.lookupPhone.value.trim();
    const normalizedPhone = API.normalizePhone(phoneRaw);

    if (!code) {
      showToast("Lütfen randevu takip kodunuzu giriniz.", "warning");
      dom.lookupCode.focus();
      return;
    }
    if (!normalizedPhone) {
      showToast("Lütfen geçerli bir 10 haneli telefon numarası giriniz.", "warning");
      dom.lookupPhone.focus();
      return;
    }

    dom.lookupSubmitBtn.disabled = true;
    dom.lookupSubmitBtn.textContent = "Sorgulanıyor...";
    dom.lookupResult.innerHTML = "";

    try {
      const res = await API.lookupAppointment(code, normalizedPhone);
      if (!res || !res.ok || !res.appointment) {
        const msg = (res && res.error) || "Randevu bulunamadı.";
        dom.lookupResult.innerHTML = `
          <div class="lookup-detail-card" style="border-color: rgba(231, 76, 60, 0.4); color: var(--danger);">
            ${escapeHtml(msg)}
          </div>
        `;
        return;
      }

      renderLookupAppointment(res.appointment, normalizedPhone);
    } finally {
      dom.lookupSubmitBtn.disabled = false;
      dom.lookupSubmitBtn.textContent = "Randevuyu Sorgula";
    }
  }

  // =========================================================================
  // Olay Dinleyicileri (Event Delegation)
  // =========================================================================

  function bindEvents() {
    // Menü kategori sekmeleri
    if (dom.menuCategoryTabs) {
      dom.menuCategoryTabs.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-category]");
        if (!btn) return;
        state.activeCategory = btn.getAttribute("data-category");
        renderCategoryTabs();
        renderMenuGrid();
      });
    }

    // Menü kartlarından hizmet ekle/çıkar
    if (dom.menuItemsGrid) {
      dom.menuItemsGrid.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-action='toggle-service']");
        if (!btn) return;
        toggleServiceSelection(btn.getAttribute("data-service-id"), true);
      });
    }

    // Ustalarımız kartlarından usta seçimi
    if (dom.barbersGrid) {
      dom.barbersGrid.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-action='book-barber']");
        if (!btn) return;
        selectBarber(btn.getAttribute("data-barber-id"), true);
      });
    }

    // Sihirbaz adım başlıklarına tıklama (yalnızca geri veya daha önce geçilmiş adımlara)
    if (dom.wizardSteps) {
      dom.wizardSteps.addEventListener("click", (e) => {
        const stepEl = e.target.closest(".wizard-step[data-step]");
        if (!stepEl || !dom.bookingSuccess.classList.contains("hidden")) return;
        const targetStep = Number(stepEl.getAttribute("data-step"));
        if (targetStep < state.currentStep) {
          goToStep(targetStep);
        } else if (targetStep > state.currentStep && targetStep <= state.maxVisitedStep) {
          for (let s = state.currentStep; s < targetStep; s++) {
            if (!validateStep(s)) return;
          }
          goToStep(targetStep);
        }
      });
    }

    // Adım 1: Sihirbaz içi hizmet seçimi
    if (dom.bookingServicesList) {
      dom.bookingServicesList.addEventListener("click", (e) => {
        const card = e.target.closest("[data-service-id]");
        if (!card) return;
        toggleServiceSelection(card.getAttribute("data-service-id"), false);
      });
    }

    // Adım 2: Sihirbaz içi usta seçimi
    if (dom.bookingBarbersList) {
      dom.bookingBarbersList.addEventListener("click", (e) => {
        const card = e.target.closest("[data-barber-id]");
        if (!card) return;
        selectBarber(card.getAttribute("data-barber-id"), false);
      });
    }

    // Adım 3: Tarih seçimi
    if (dom.bookingDatesList) {
      dom.bookingDatesList.addEventListener("click", (e) => {
        const btn = e.target.closest(".date-card[data-date]");
        if (!btn || btn.disabled) return;
        const dateStr = btn.getAttribute("data-date");
        if (dateStr === state.selectedDate) return;
        state.selectedDate = dateStr;
        state.selectedTime = null;
        renderDatesStrip();
        updateSummary();
        loadAvailabilityAndRenderSlots();
      });
    }

    // Adım 3: Saat seçimi
    if (dom.bookingSlotsList) {
      dom.bookingSlotsList.addEventListener("click", (e) => {
        const btn = e.target.closest(".slot-btn[data-time]");
        if (!btn || btn.disabled || btn.classList.contains("slot-booked")) return;
        state.selectedTime = btn.getAttribute("data-time");
        renderSlots();
        updateSummary();
      });
    }

    // Adım 4: Telefon otomatik formatlama
    if (dom.customerPhone) {
      dom.customerPhone.addEventListener("input", () => {
        dom.customerPhone.value = formatPhoneInput(dom.customerPhone.value);
      });
    }

    if (dom.bookingForm) {
      dom.bookingForm.addEventListener("submit", (e) => {
        e.preventDefault();
        handleBookingSubmit();
      });
    }

    // Sihirbaz butonları
    if (dom.prevStepBtn) {
      dom.prevStepBtn.addEventListener("click", () => {
        if (state.currentStep > 1) {
          goToStep(state.currentStep - 1);
        }
      });
    }

    if (dom.nextStepBtn) {
      dom.nextStepBtn.addEventListener("click", () => {
        if (!validateStep(state.currentStep)) return;
        if (state.currentStep < 4) {
          goToStep(state.currentStep + 1);
        }
      });
    }

    if (dom.submitBookingBtn) {
      dom.submitBookingBtn.addEventListener("click", handleBookingSubmit);
    }

    // Başarı ekranı butonları
    if (dom.whatsappShareBtn) {
      dom.whatsappShareBtn.addEventListener("click", handleWhatsappShare);
    }
    if (dom.icsDownloadBtn) {
      dom.icsDownloadBtn.addEventListener("click", handleIcsDownload);
    }
    if (dom.resetBookingBtn) {
      dom.resetBookingBtn.addEventListener("click", resetFullBooking);
    }

    // Randevu sorgulama modalı
    if (dom.openLookupBtn) {
      dom.openLookupBtn.addEventListener("click", openLookupModal);
    }
    if (dom.closeLookupBtn) {
      dom.closeLookupBtn.addEventListener("click", closeLookupModal);
    }
    if (dom.lookupModal) {
      dom.lookupModal.addEventListener("click", (e) => {
        if (e.target === dom.lookupModal) {
          closeLookupModal();
        }
      });
    }
    doc.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && dom.lookupModal && !dom.lookupModal.classList.contains("hidden")) {
        closeLookupModal();
      }
    });
    if (dom.lookupPhone) {
      dom.lookupPhone.addEventListener("input", () => {
        dom.lookupPhone.value = formatPhoneInput(dom.lookupPhone.value);
      });
      dom.lookupPhone.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleLookupSubmit();
        }
      });
    }
    if (dom.lookupCode) {
      dom.lookupCode.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleLookupSubmit();
        }
      });
    }
    if (dom.lookupSubmitBtn) {
      dom.lookupSubmitBtn.addEventListener("click", handleLookupSubmit);
    }
  }

  // =========================================================================
  // Başlatma
  // =========================================================================

  function syncShopContactInfo() {
    const addrEl = doc.getElementById("contact-address");
    const phoneEl = doc.getElementById("contact-phone");
    const dirBtn = doc.getElementById("directions-btn");
    const waBtn = doc.getElementById("contact-whatsapp");
    const igBtn = doc.getElementById("contact-instagram");

    if (addrEl && DATA.shop.address) {
      addrEl.textContent = DATA.shop.address;
    }
    if (phoneEl && DATA.shop.phoneDisplay) {
      phoneEl.innerHTML = `<a href="tel:+${escapeHtml(DATA.shop.phoneRaw)}" style="color: inherit; text-decoration: none;">${escapeHtml(DATA.shop.phoneDisplay)}</a>`;
    }
    if (dirBtn && DATA.shop.mapsUrl) {
      dirBtn.href = DATA.shop.mapsUrl;
    }
    if (waBtn && DATA.shop.phoneRaw) {
      waBtn.href = `https://wa.me/${encodeURIComponent(DATA.shop.phoneRaw)}?text=${encodeURIComponent(`Merhaba ${DATA.shop.name}, bilgi ve randevu almak istiyorum.`)}`;
    }
    if (igBtn && DATA.shop.instagramUrl) {
      igBtn.href = DATA.shop.instagramUrl;
    }

    // Bugünün çalışma saati satırını vurgula
    const hoursContainer = doc.getElementById("working-hours-list");
    if (hoursContainer) {
      const ist = getIstanbulNow();
      // HTML'de satırlar Pazartesi(0. index) -> Pazar(6. index) sırasındadır
      const rowIndex = ist.dayOfWeek === 0 ? 6 : ist.dayOfWeek - 1;
      const rows = hoursContainer.querySelectorAll(".working-hour-row");
      if (rows[rowIndex]) {
        rows[rowIndex].style.color = "var(--gold-hover)";
        rows[rowIndex].style.fontWeight = "700";
      }
    }
  }

  function init() {
    cacheDom();
    syncShopContactInfo();
    setupNavigation();
    updateShopStatusBadge();
    setInterval(updateShopStatusBadge, 60000);

    renderCategoryTabs();
    renderMenuGrid();
    renderBarbersGrid();
    renderWizardServices();
    renderWizardBarbers();
    updateSummary();
    goToStep(1);
    bindEvents();
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window, document);
