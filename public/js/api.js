/**
 * Fidan Berber Salonu — Hibrit Veri Katmanı (Cloudflare D1 API + localStorage Yedek)
 *
 * Çalışma Prensibi:
 * 1. Önce Cloudflare Pages Functions uçlarına (`/api/appointments`, `/api/admin`) istek atar.
 * 2. Sunucu 200/201/400/401/404/409 JSON yanıtı dönerse doğrudan gerçek API yanıtını kullanır.
 * 3. Sunucu 503 (`fallback: true` — D1 henüz bağlı değil) veya statik sunucu 404/405/Ağ Hatası
 *    dönerse otomatik olarak tarayıcıdaki `localStorage` katmanını çalıştırır.
 */

(function (global) {
  "use strict";

  const STORAGE_APPOINTMENTS_KEY = "fidan_local_appointments_v1";
  const STORAGE_BLOCKS_KEY = "fidan_local_blocks_v1";
  const STORAGE_SEEDED_KEY = "fidan_local_seeded_v1";
  const STORAGE_ADMIN_PIN_KEY = "fidan_local_admin_pin_v1";
  const STORAGE_CAL_TOKEN_KEY = "fidan_local_cal_token_v1";
  const DEFAULT_LOCAL_ADMIN_PIN = "1453";
  const SLOT_BLOCK_MINUTES = 30;
  const TRACKING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const VALID_STATUSES = new Set(["confirmed", "completed", "cancelled"]);

  let lastDataSource = "api"; // "api" | "local"

  /**
   * Türkiye GSM numarasını rakamlara ayırıp son 10 haneye (5XXXXXXXXX) normalize eder.
   */
  function normalizePhone(rawPhone) {
    if (rawPhone === undefined || rawPhone === null) return null;
    const digits = String(rawPhone).replace(/\D/g, "");
    let last10 = "";

    if (digits.length === 10) {
      last10 = digits;
    } else if (digits.length === 11 && digits.startsWith("0")) {
      last10 = digits.slice(1);
    } else if (digits.length === 12 && digits.startsWith("90")) {
      last10 = digits.slice(2);
    } else {
      return null;
    }

    return /^5\d{9}$/.test(last10) ? last10 : null;
  }

  /**
   * 5XXXXXXXXX telefon numarasını okunaklı formata (`05XX XXX XX XX`) çevirir.
   */
  function formatPhoneDisplay(rawPhone) {
    const p = normalizePhone(rawPhone);
    if (!p) return String(rawPhone || "");
    return `0${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6, 8)} ${p.slice(8, 10)}`;
  }

  function isValidDate(dateStr) {
    if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return false;
    }
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }

  function isValidTime(timeStr) {
    return typeof timeStr === "string" && /^([01]\d|2[0-3]):([0-5]\d)$/.test(timeStr);
  }

  function timeToMinutes(timeStr) {
    const [h, m] = timeStr.split(":").map(Number);
    return h * 60 + m;
  }

  function sanitizeText(value, maxLength = 200) {
    if (value === undefined || value === null) return "";
    return String(value).trim().slice(0, maxLength);
  }

  function getIstanbulTodayDate() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function addDaysToDateStr(dateStr, days) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  }

  function getDayOfWeekUTC(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }

  function generateTrackingCode(existingCodesSet) {
    for (let attempt = 0; attempt < 20; attempt++) {
      let suffix = "";
      if (global.crypto && global.crypto.getRandomValues) {
        const bytes = new Uint8Array(4);
        global.crypto.getRandomValues(bytes);
        for (let i = 0; i < 4; i++) {
          suffix += TRACKING_ALPHABET[bytes[i] % TRACKING_ALPHABET.length];
        }
      } else {
        for (let i = 0; i < 4; i++) {
          suffix += TRACKING_ALPHABET[Math.floor(Math.random() * TRACKING_ALPHABET.length)];
        }
      }
      const code = `FDN-${suffix}`;
      if (!existingCodesSet || !existingCodesSet.has(code)) {
        return code;
      }
    }
    return `FDN-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  function readLocalArray(key) {
    try {
      const raw = global.localStorage && global.localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalArray(key, arr) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(key, JSON.stringify(arr));
      }
    } catch {
      // Depolama kotası veya gizli sekme kısıtı durumunda sessizce devam et
    }
  }

  const LEGACY_BARBER_MAP = {
    "usta-mustafa": { id: "usta-umit", name: "Ümit Fidan" },
    "usta-emre": { id: "usta-alper", name: "Alper Fidan" },
    "usta-kerem": { id: "usta-alper", name: "Alper Fidan" },
  };

  /**
   * Önceki sürümden tarayıcıda kalmış eski örnek demo kayıtlarını yeni ustalara geçirir.
   */
  function migrateLegacyLocalBarbers() {
    try {
      if (!global.localStorage) return;

      const appointments = readLocalArray(STORAGE_APPOINTMENTS_KEY);
      let apptChanged = false;
      appointments.forEach((appt) => {
        if (!appt || typeof appt !== "object") return;
        const mapped = LEGACY_BARBER_MAP[appt.barber_id];
        if (mapped) {
          appt.barber_id = mapped.id;
          appt.barber_name = mapped.name;
          apptChanged = true;
        } else if (appt.tracking_code === "FDN-DM01" && appt.barber_id !== "usta-umit") {
          appt.barber_id = "usta-umit";
          appt.barber_name = "Ümit Fidan";
          apptChanged = true;
        } else if (appt.tracking_code === "FDN-DM02" && appt.barber_id !== "usta-alper") {
          appt.barber_id = "usta-alper";
          appt.barber_name = "Alper Fidan";
          apptChanged = true;
        }
      });
      if (apptChanged) {
        writeLocalArray(STORAGE_APPOINTMENTS_KEY, appointments);
      }

      const blocks = readLocalArray(STORAGE_BLOCKS_KEY);
      let blockChanged = false;
      blocks.forEach((blk) => {
        if (!blk || typeof blk !== "object") return;
        const mapped = LEGACY_BARBER_MAP[blk.barber_id];
        if (mapped) {
          blk.barber_id = mapped.id;
          blockChanged = true;
        }
      });
      if (blockChanged) {
        writeLocalArray(STORAGE_BLOCKS_KEY, blocks);
      }
    } catch {
      // Yoksay
    }
  }

  /**
   * İlk yerel kullanımda takvimin gerçekçi görünmesi için yarınki açık iş gününe
   * 2 adet örnek dolu slot ekler (gerçek müşteri verisi içermez).
   */
  function ensureLocalSeeded() {
    try {
      if (!global.localStorage) return;
      migrateLegacyLocalBarbers();

      if (global.localStorage.getItem(STORAGE_SEEDED_KEY) === "1") return;

      const existing = readLocalArray(STORAGE_APPOINTMENTS_KEY);
      if (existing.length > 0) {
        global.localStorage.setItem(STORAGE_SEEDED_KEY, "1");
        return;
      }

      const today = getIstanbulTodayDate();
      let targetDate = addDaysToDateStr(today, 1);
      // Yarın Pazar (0) ise Pazartesi'ye kaydır
      if (getDayOfWeekUTC(targetDate) === 0) {
        targetDate = addDaysToDateStr(targetDate, 1);
      }

      const nowIso = new Date().toISOString();
      const seedAppointments = [
        {
          id: 1,
          tracking_code: "FDN-DM01",
          customer_name: "Örnek Kayıt 1",
          customer_phone: "5550000001",
          barber_id: "usta-umit",
          barber_name: "Ümit Fidan",
          services: [
            { id: "klasik-sac-kesimi", name: "Klasik Saç Kesimi", duration: 30, priceText: "400 ₺" },
          ],
          services_json: JSON.stringify([
            { id: "klasik-sac-kesimi", name: "Klasik Saç Kesimi", duration: 30, priceText: "400 ₺" },
          ]),
          total_duration: 30,
          total_price_text: "400 ₺",
          appointment_date: targetDate,
          appointment_time: "11:00",
          notes: "Örnek demo slot kaydı",
          status: "confirmed",
          created_at: nowIso,
        },
        {
          id: 2,
          tracking_code: "FDN-DM02",
          customer_name: "Örnek Kayıt 2",
          customer_phone: "5550000002",
          barber_id: "usta-alper",
          barber_name: "Alper Fidan",
          services: [
            { id: "sac-sakal-komple", name: "Saç + Sakal Komple Tasarım", duration: 50, priceText: "600 ₺" },
          ],
          services_json: JSON.stringify([
            { id: "sac-sakal-komple", name: "Saç + Sakal Komple Tasarım", duration: 50, priceText: "600 ₺" },
          ]),
          total_duration: 50,
          total_price_text: "600 ₺",
          appointment_date: targetDate,
          appointment_time: "14:30",
          notes: "Örnek demo slot kaydı",
          status: "confirmed",
          created_at: nowIso,
        },
      ];

      writeLocalArray(STORAGE_APPOINTMENTS_KEY, seedAppointments);
      global.localStorage.setItem(STORAGE_SEEDED_KEY, "1");
    } catch {
      // Yoksay
    }
  }

  function getLocalAppointments() {
    ensureLocalSeeded();
    return readLocalArray(STORAGE_APPOINTMENTS_KEY);
  }

  function getLocalBlocks() {
    ensureLocalSeeded();
    return readLocalArray(STORAGE_BLOCKS_KEY);
  }

  function nextLocalId(items) {
    let maxId = 0;
    items.forEach((item) => {
      const n = Number(item && item.id);
      if (Number.isFinite(n) && n > maxId) maxId = n;
    });
    return maxId + 1;
  }

  // =========================================================================
  // Yerel İş Mantığı (Cloudflare Functions ile Birebir Uyumlu)
  // =========================================================================

  function localGetAvailability(dateStr, barberId) {
    if (!isValidDate(dateStr)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz tarih formatı. YYYY-MM-DD bekleniyor.",
        source: "local",
      };
    }

    const cleanBarberId = sanitizeText(barberId, 64);
    const appointments = getLocalAppointments();
    const blocks = getLocalBlocks();

    const bookedSlots = appointments
      .filter((a) => {
        if (a.appointment_date !== dateStr || a.status === "cancelled") return false;
        if (cleanBarberId && a.barber_id !== cleanBarberId) return false;
        return true;
      })
      .sort((a, b) => String(a.appointment_time).localeCompare(String(b.appointment_time)))
      .map((a) => ({
        barber_id: a.barber_id,
        appointment_date: a.appointment_date,
        appointment_time: a.appointment_time,
        total_duration: a.total_duration,
        status: a.status,
      }));

    const blockedSlots = blocks
      .filter((b) => {
        if (b.blocked_date !== dateStr) return false;
        if (cleanBarberId && b.barber_id !== cleanBarberId) return false;
        return true;
      })
      .sort((a, b) => String(a.blocked_time).localeCompare(String(b.blocked_time)))
      .map((b) => ({
        barber_id: b.barber_id,
        blocked_date: b.blocked_date,
        blocked_time: b.blocked_time,
        reason: b.reason || "",
      }));

    return {
      ok: true,
      status: 200,
      bookedSlots,
      blockedSlots,
      source: "local",
    };
  }

  function localLookupAppointment(code, phone) {
    const cleanCode = sanitizeText(code, 32).toUpperCase();
    const normalizedPhone = normalizePhone(phone);

    if (!cleanCode || !normalizedPhone) {
      return {
        ok: false,
        status: 400,
        error: "Geçerli bir takip kodu ve 10 haneli telefon numarası giriniz.",
        source: "local",
      };
    }

    const appointments = getLocalAppointments();
    const match = appointments.find(
      (a) =>
        String(a.tracking_code || "").toUpperCase() === cleanCode &&
        a.customer_phone === normalizedPhone
    );

    if (!match) {
      return {
        ok: false,
        status: 404,
        error: "Randevu bulunamadı veya telefon numarası eşleşmedi.",
        source: "local",
      };
    }

    return {
      ok: true,
      status: 200,
      appointment: match,
      source: "local",
    };
  }

  function localCreateAppointment(body) {
    const customerName = sanitizeText(body.customer_name, 100);
    const normalizedPhone = normalizePhone(body.customer_phone);
    const barberId = sanitizeText(body.barber_id, 64);
    const barberName = sanitizeText(body.barber_name, 100);
    const servicesList = Array.isArray(body.services) ? body.services : [];
    const appointmentDate = sanitizeText(body.appointment_date, 10);
    const appointmentTime = sanitizeText(body.appointment_time, 5);
    const notes = sanitizeText(body.notes, 500);

    const parsedDuration = Number(body.total_duration);
    const totalDuration =
      Number.isFinite(parsedDuration) && parsedDuration >= 15 && parsedDuration <= 480
        ? Math.round(parsedDuration)
        : 30;
    const totalPriceText = sanitizeText(body.total_price_text, 64) || "Belirtilmedi";

    if (
      !customerName ||
      !body.customer_phone ||
      !barberId ||
      !barberName ||
      servicesList.length === 0 ||
      !appointmentDate ||
      !appointmentTime
    ) {
      return {
        ok: false,
        status: 400,
        error:
          "Lütfen tüm zorunlu alanları (ad soyad, telefon, usta, hizmet, tarih ve saat) eksiksiz doldurunuz.",
        source: "local",
      };
    }

    if (!normalizedPhone) {
      return {
        ok: false,
        status: 400,
        error: "Geçerli bir cep telefonu numarası giriniz (Örn: 05XX XXX XX XX).",
        source: "local",
      };
    }

    if (!isValidDate(appointmentDate)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz randevu tarihi formatı (YYYY-MM-DD).",
        source: "local",
      };
    }

    if (!isValidTime(appointmentTime)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz randevu saati formatı (HH:MM).",
        source: "local",
      };
    }

    const appointments = getLocalAppointments();
    const blocks = getLocalBlocks();

    const newStart = timeToMinutes(appointmentTime);
    const newEnd = newStart + totalDuration;

    const hasAppointmentConflict = appointments.some((row) => {
      if (row.barber_id !== barberId || row.appointment_date !== appointmentDate) return false;
      if (row.status === "cancelled") return false;
      if (!isValidTime(row.appointment_time)) return false;
      const existStart = timeToMinutes(row.appointment_time);
      const existDuration = Math.max(
        SLOT_BLOCK_MINUTES,
        Number(row.total_duration) || SLOT_BLOCK_MINUTES
      );
      const existEnd = existStart + existDuration;
      return newStart < existEnd && newEnd > existStart;
    });

    const hasBlockedConflict = blocks.some((row) => {
      if (row.barber_id !== barberId || row.blocked_date !== appointmentDate) return false;
      if (!isValidTime(row.blocked_time)) return false;
      const blockStart = timeToMinutes(row.blocked_time);
      const blockEnd = blockStart + SLOT_BLOCK_MINUTES;
      return newStart < blockEnd && newEnd > blockStart;
    });

    if (hasAppointmentConflict || hasBlockedConflict) {
      return {
        ok: false,
        status: 409,
        error: "Seçtiğiniz saat dilimi az önce doldu. Lütfen başka bir saat seçiniz.",
        source: "local",
      };
    }

    const existingCodes = new Set(
      appointments.map((a) => String(a.tracking_code || "").toUpperCase())
    );
    const trackingCode = generateTrackingCode(existingCodes);

    const newAppointment = {
      id: nextLocalId(appointments),
      tracking_code: trackingCode,
      customer_name: customerName,
      customer_phone: normalizedPhone,
      barber_id: barberId,
      barber_name: barberName,
      services: servicesList,
      services_json: JSON.stringify(servicesList),
      total_duration: totalDuration,
      total_price_text: totalPriceText,
      appointment_date: appointmentDate,
      appointment_time: appointmentTime,
      notes,
      status: "confirmed",
      created_at: new Date().toISOString(),
    };

    appointments.push(newAppointment);
    writeLocalArray(STORAGE_APPOINTMENTS_KEY, appointments);

    return {
      ok: true,
      status: 201,
      appointment: newAppointment,
      source: "local",
    };
  }

  function localCancelAppointment(code, phone) {
    const cleanCode = sanitizeText(code, 32).toUpperCase();
    const normalizedPhone = normalizePhone(phone);

    if (!cleanCode || !normalizedPhone) {
      return {
        ok: false,
        status: 400,
        error: "İptal için takip kodu ve telefon numarası gereklidir.",
        source: "local",
      };
    }

    const appointments = getLocalAppointments();
    const index = appointments.findIndex(
      (a) =>
        String(a.tracking_code || "").toUpperCase() === cleanCode &&
        a.customer_phone === normalizedPhone
    );

    if (index === -1) {
      return {
        ok: false,
        status: 404,
        error: "Randevu bulunamadı veya telefon numarası eşleşmedi.",
        source: "local",
      };
    }

    if (appointments[index].status === "completed") {
      return {
        ok: false,
        status: 400,
        error: "Tamamlanmış bir randevu iptal edilemez.",
        source: "local",
      };
    }

    appointments[index].status = "cancelled";
    writeLocalArray(STORAGE_APPOINTMENTS_KEY, appointments);

    return {
      ok: true,
      status: 200,
      message: "Randevunuz başarıyla iptal edildi.",
      source: "local",
    };
  }

  function getEffectiveLocalAdminPin() {
    try {
      const saved = global.localStorage && global.localStorage.getItem(STORAGE_ADMIN_PIN_KEY);
      if (saved && saved.trim().length > 0) {
        return saved.trim();
      }
    } catch {
      // Yoksay
    }
    return DEFAULT_LOCAL_ADMIN_PIN;
  }

  function hasLocalCustomPin() {
    try {
      const saved = global.localStorage && global.localStorage.getItem(STORAGE_ADMIN_PIN_KEY);
      return Boolean(saved && saved.trim().length > 0);
    } catch {
      return false;
    }
  }

  function getOrCreateLocalCalendarToken() {
    try {
      if (global.localStorage) {
        const existing = global.localStorage.getItem(STORAGE_CAL_TOKEN_KEY);
        if (existing && existing.trim().length >= 8) {
          return existing.trim();
        }
        const token = `fdn-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
        global.localStorage.setItem(STORAGE_CAL_TOKEN_KEY, token);
        return token;
      }
    } catch {
      // Yoksay
    }
    return "fdn-local-calendar";
  }

  function verifyLocalAdminPin(pin) {
    return String(pin || "").trim() === getEffectiveLocalAdminPin();
  }

  function encodeAdminPinHeader(pin) {
    return encodeURIComponent(String(pin || "").trim());
  }

  function localAdminGetData(pin, { date, barberId, all } = {}) {
    if (!verifyLocalAdminPin(pin)) {
      return {
        ok: false,
        status: 401,
        error: "Yetkisiz erişim. Yönetici PIN kodu hatalı veya eksik.",
        source: "local",
      };
    }

    if (date && !isValidDate(date)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz tarih formatı. YYYY-MM-DD bekleniyor.",
        source: "local",
      };
    }

    const cleanBarberId = sanitizeText(barberId, 64);
    const today = getIstanbulTodayDate();

    let appointments = getLocalAppointments().slice();
    let blockedSlots = getLocalBlocks().slice();

    if (date) {
      appointments = appointments.filter((a) => a.appointment_date === date);
      blockedSlots = blockedSlots.filter((b) => b.blocked_date === date);
    } else if (!all) {
      appointments = appointments.filter((a) => a.appointment_date >= today);
      blockedSlots = blockedSlots.filter((b) => b.blocked_date >= today);
    }

    if (cleanBarberId) {
      appointments = appointments.filter((a) => a.barber_id === cleanBarberId);
      blockedSlots = blockedSlots.filter((b) => b.barber_id === cleanBarberId);
    }

    appointments.sort((a, b) => {
      const dCmp = String(a.appointment_date).localeCompare(String(b.appointment_date));
      if (dCmp !== 0) return dCmp;
      const tCmp = String(a.appointment_time).localeCompare(String(b.appointment_time));
      if (tCmp !== 0) return tCmp;
      return Number(a.id) - Number(b.id);
    });

    blockedSlots.sort((a, b) => {
      const dCmp = String(a.blocked_date).localeCompare(String(b.blocked_date));
      if (dCmp !== 0) return dCmp;
      const tCmp = String(a.blocked_time).localeCompare(String(b.blocked_time));
      if (tCmp !== 0) return tCmp;
      return Number(a.id) - Number(b.id);
    });

    return {
      ok: true,
      status: 200,
      appointments,
      blockedSlots,
      calendarToken: getOrCreateLocalCalendarToken(),
      hasCustomPin: hasLocalCustomPin(),
      source: "local",
    };
  }

  function localAdminCreateAppointment(pin, body) {
    if (!verifyLocalAdminPin(pin)) {
      return {
        ok: false,
        status: 401,
        error: "Yetkisiz erişim. Yönetici şifresi hatalı veya eksik.",
        source: "local",
      };
    }

    const customerName = sanitizeText(body.customer_name, 100);
    const normalizedPhone = normalizePhone(body.customer_phone) || "0000000000";
    const barberId = sanitizeText(body.barber_id, 64);
    const barberName = sanitizeText(body.barber_name, 100) || barberId;
    const servicesList = Array.isArray(body.services) ? body.services : [];
    const appointmentDate = sanitizeText(body.appointment_date, 10);
    const appointmentTime = sanitizeText(body.appointment_time, 5);
    const notes = sanitizeText(body.notes, 500);

    const parsedDuration = Number(body.total_duration);
    const totalDuration =
      Number.isFinite(parsedDuration) && parsedDuration >= 15 && parsedDuration <= 480
        ? Math.round(parsedDuration)
        : 30;
    const totalPriceText = sanitizeText(body.total_price_text, 64) || "Belirtilmedi";

    if (
      !customerName ||
      !barberId ||
      servicesList.length === 0 ||
      !appointmentDate ||
      !appointmentTime
    ) {
      return {
        ok: false,
        status: 400,
        error: "Lütfen müşteri adı, usta, en az 1 hizmet, tarih ve saat alanlarını doldurunuz.",
        source: "local",
      };
    }

    if (!isValidDate(appointmentDate)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz randevu tarihi formatı (YYYY-MM-DD).",
        source: "local",
      };
    }

    if (!isValidTime(appointmentTime)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz randevu saati formatı (HH:MM).",
        source: "local",
      };
    }

    const appointments = getLocalAppointments();
    const blocks = getLocalBlocks();
    const newStart = timeToMinutes(appointmentTime);
    const newEnd = newStart + totalDuration;

    const hasAppointmentConflict = appointments.some((row) => {
      if (row.barber_id !== barberId || row.appointment_date !== appointmentDate) return false;
      if (row.status === "cancelled") return false;
      if (!isValidTime(row.appointment_time)) return false;
      const existStart = timeToMinutes(row.appointment_time);
      const existDuration = Math.max(
        SLOT_BLOCK_MINUTES,
        Number(row.total_duration) || SLOT_BLOCK_MINUTES
      );
      const existEnd = existStart + existDuration;
      return newStart < existEnd && newEnd > existStart;
    });

    const hasBlockedConflict = blocks.some((row) => {
      if (row.barber_id !== barberId || row.blocked_date !== appointmentDate) return false;
      if (!isValidTime(row.blocked_time)) return false;
      const blockStart = timeToMinutes(row.blocked_time);
      const blockEnd = blockStart + SLOT_BLOCK_MINUTES;
      return newStart < blockEnd && newEnd > blockStart;
    });

    if (hasAppointmentConflict || hasBlockedConflict) {
      return {
        ok: false,
        status: 409,
        error: "Seçilen ustanın bu saat dilimi dolu veya kapalı.",
        source: "local",
      };
    }

    const existingCodes = new Set(
      appointments.map((a) => String(a.tracking_code || "").toUpperCase())
    );
    const trackingCode = generateTrackingCode(existingCodes);

    const newAppointment = {
      id: nextLocalId(appointments),
      tracking_code: trackingCode,
      customer_name: customerName,
      customer_phone: normalizedPhone,
      barber_id: barberId,
      barber_name: barberName,
      services: servicesList,
      services_json: JSON.stringify(servicesList),
      total_duration: totalDuration,
      total_price_text: totalPriceText,
      appointment_date: appointmentDate,
      appointment_time: appointmentTime,
      notes,
      status: "confirmed",
      created_at: new Date().toISOString(),
    };

    appointments.push(newAppointment);
    writeLocalArray(STORAGE_APPOINTMENTS_KEY, appointments);

    return {
      ok: true,
      status: 201,
      appointment: newAppointment,
      source: "local",
    };
  }

  function localAdminChangePin(currentPin, body) {
    if (!verifyLocalAdminPin(currentPin)) {
      return {
        ok: false,
        status: 401,
        error: "Mevcut yönetici şifresi hatalı.",
        source: "local",
      };
    }

    const nextPin = sanitizeText(body && body.new_pin, 64);
    if (!nextPin || nextPin.length < 4) {
      return {
        ok: false,
        status: 400,
        error: "Yeni şifre en az 4 karakter olmalıdır.",
        source: "local",
      };
    }

    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_ADMIN_PIN_KEY, nextPin);
      }
    } catch {
      return {
        ok: false,
        status: 500,
        error: "Yeni şifre tarayıcıya kaydedilemedi.",
        source: "local",
      };
    }

    return {
      ok: true,
      status: 200,
      message: "Yönetici şifresi başarıyla güncellendi.",
      source: "local",
    };
  }

  function localAdminUpdateStatus(pin, { id, tracking_code, status }) {
    if (!verifyLocalAdminPin(pin)) {
      return {
        ok: false,
        status: 401,
        error: "Yetkisiz erişim. Yönetici PIN kodu hatalı veya eksik.",
        source: "local",
      };
    }

    const cleanStatus = sanitizeText(status, 32).toLowerCase();
    const idParam = id !== undefined && id !== null ? Number(id) : null;
    const trackingCode = sanitizeText(tracking_code, 32).toUpperCase();

    if (!VALID_STATUSES.has(cleanStatus)) {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz durum değeri. İzin verilenler: confirmed, completed, cancelled.",
        source: "local",
      };
    }

    const appointments = getLocalAppointments();
    const idx = appointments.findIndex((a) =>
      Number.isInteger(idParam) && idParam > 0
        ? Number(a.id) === idParam
        : String(a.tracking_code || "").toUpperCase() === trackingCode
    );

    if (idx === -1) {
      return {
        ok: false,
        status: 404,
        error: "Randevu bulunamadı.",
        source: "local",
      };
    }

    appointments[idx].status = cleanStatus;
    writeLocalArray(STORAGE_APPOINTMENTS_KEY, appointments);

    return {
      ok: true,
      status: 200,
      message: "Randevu durumu güncellendi.",
      appointment: appointments[idx],
      source: "local",
    };
  }

  function localAdminToggleBlock(pin, body) {
    if (!verifyLocalAdminPin(pin)) {
      return {
        ok: false,
        status: 401,
        error: "Yetkisiz erişim. Yönetici PIN kodu hatalı veya eksik.",
        source: "local",
      };
    }

    const action = sanitizeText(body.action, 16).toLowerCase();
    const barberId = sanitizeText(body.barber_id, 64);
    const blockedDate = sanitizeText(body.blocked_date || body.date, 10);
    const blockedTime = sanitizeText(body.blocked_time || body.time, 5);
    const reason = sanitizeText(body.reason, 200);
    const slotId = body.id !== undefined && body.id !== null ? Number(body.id) : null;

    if (action !== "block" && action !== "unblock") {
      return {
        ok: false,
        status: 400,
        error: "Geçersiz işlem. 'action' değeri 'block' veya 'unblock' olmalıdır.",
        source: "local",
      };
    }

    const blocks = getLocalBlocks();

    if (action === "block") {
      if (!barberId || !isValidDate(blockedDate) || !isValidTime(blockedTime)) {
        return {
          ok: false,
          status: 400,
          error:
            "Saat kapatmak için geçerli 'barber_id', 'blocked_date' (YYYY-MM-DD) ve 'blocked_time' (HH:MM) gereklidir.",
          source: "local",
        };
      }

      const existingIdx = blocks.findIndex(
        (b) =>
          b.barber_id === barberId &&
          b.blocked_date === blockedDate &&
          b.blocked_time === blockedTime
      );

      let savedSlot;
      if (existingIdx !== -1) {
        blocks[existingIdx].reason = reason;
        savedSlot = blocks[existingIdx];
      } else {
        savedSlot = {
          id: nextLocalId(blocks),
          barber_id: barberId,
          blocked_date: blockedDate,
          blocked_time: blockedTime,
          reason,
        };
        blocks.push(savedSlot);
      }

      writeLocalArray(STORAGE_BLOCKS_KEY, blocks);
      return {
        ok: true,
        status: 200,
        message: "Saat dilimi başarıyla kapatıldı.",
        blockedSlot: savedSlot,
        source: "local",
      };
    }

    // action === "unblock"
    let filtered;
    if (Number.isInteger(slotId) && slotId > 0) {
      filtered = blocks.filter((b) => Number(b.id) !== slotId);
    } else if (barberId && isValidDate(blockedDate) && isValidTime(blockedTime)) {
      filtered = blocks.filter(
        (b) =>
          !(
            b.barber_id === barberId &&
            b.blocked_date === blockedDate &&
            b.blocked_time === blockedTime
          )
      );
    } else {
      return {
        ok: false,
        status: 400,
        error: "Saati açmak için 'id' veya ('barber_id', 'blocked_date', 'blocked_time') bilgileri gereklidir.",
        source: "local",
      };
    }

    if (filtered.length === blocks.length) {
      return {
        ok: false,
        status: 404,
        error: "Kaldırılacak kapalı saat kaydı bulunamadı.",
        source: "local",
      };
    }

    writeLocalArray(STORAGE_BLOCKS_KEY, filtered);
    return {
      ok: true,
      status: 200,
      message: "Kapalı saat dilimi tekrar randevuya açıldı.",
      source: "local",
    };
  }

  // =========================================================================
  // Hibrit İstek Yöneticisi (Gerçek API -> 503/404/405/Ağ Hatasında Local Fallback)
  // =========================================================================

  async function requestWithFallback(url, options, localHandler) {
    try {
      const response = await global.fetch(url, options);
      const rawText = await response.text();
      let json = null;

      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        json = null;
      }

      // Cloudflare D1 henüz bağlı değil (503 fallback: true) veya statik sunucu 404/405/HTML yanıtı
      if (
        (response.status === 503 && json && json.fallback === true) ||
        response.status === 405 ||
        !json ||
        typeof json !== "object"
      ) {
        lastDataSource = "local";
        return localHandler();
      }

      // Gerçek API'den dönen 200/201/400/401/404(JSON)/409 yanıtları
      const handledStatuses = new Set([200, 201, 400, 401, 404, 409]);
      if (handledStatuses.has(response.status) && typeof json.ok === "boolean") {
        lastDataSource = "api";
        return Object.assign({}, json, {
          status: response.status,
          source: "api",
        });
      }

      // Beklenmeyen 5xx sunucu hatası
      if (response.status >= 500) {
        lastDataSource = "local";
        return localHandler();
      }

      lastDataSource = "api";
      return Object.assign({}, json, {
        status: response.status,
        source: "api",
      });
    } catch {
      // Ağ hatası veya file:// / offline açılışta yerel yedek katmanı devreye girer
      lastDataSource = "local";
      return localHandler();
    }
  }

  // =========================================================================
  // Dışa Açık API Metotları
  // =========================================================================

  function getAvailability(dateStr, barberId) {
    const params = new URLSearchParams({ date: dateStr });
    if (barberId) params.set("barber_id", barberId);
    return requestWithFallback(
      `/api/appointments?${params.toString()}`,
      { method: "GET", headers: { Accept: "application/json" } },
      () => localGetAvailability(dateStr, barberId)
    );
  }

  function createAppointment(payload) {
    return requestWithFallback(
      "/api/appointments",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      },
      () => localCreateAppointment(payload)
    );
  }

  function lookupAppointment(code, phone) {
    const params = new URLSearchParams({
      code: String(code || "").trim(),
      phone: String(phone || "").trim(),
    });
    return requestWithFallback(
      `/api/appointments?${params.toString()}`,
      { method: "GET", headers: { Accept: "application/json" } },
      () => localLookupAppointment(code, phone)
    );
  }

  function cancelAppointment(code, phone) {
    return requestWithFallback(
      "/api/appointments",
      {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ code, phone }),
      },
      () => localCancelAppointment(code, phone)
    );
  }

  function adminGetData(pin, { date, barberId, all } = {}) {
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    if (barberId) params.set("barber_id", barberId);
    if (all) params.set("all", "1");

    const qs = params.toString();
    const url = qs ? `/api/admin?${qs}` : "/api/admin";

    return requestWithFallback(
      url,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-Admin-Pin": encodeAdminPinHeader(pin),
        },
      },
      () => localAdminGetData(pin, { date, barberId, all })
    );
  }

  function adminUpdateStatus(pin, { id, tracking_code, status }) {
    return requestWithFallback(
      "/api/admin",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Admin-Pin": encodeAdminPinHeader(pin),
        },
        body: JSON.stringify({ id, tracking_code, status }),
      },
      () => localAdminUpdateStatus(pin, { id, tracking_code, status })
    );
  }

  function adminToggleBlock(pin, payload) {
    return requestWithFallback(
      "/api/admin",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Admin-Pin": encodeAdminPinHeader(pin),
        },
        body: JSON.stringify(payload),
      },
      () => localAdminToggleBlock(pin, payload)
    );
  }

  function adminCreateAppointment(pin, payload) {
    const body = Object.assign({}, payload, { action: "create_appointment" });
    return requestWithFallback(
      "/api/admin",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Admin-Pin": encodeAdminPinHeader(pin),
        },
        body: JSON.stringify(body),
      },
      () => localAdminCreateAppointment(pin, body)
    );
  }

  function adminChangePin(currentPin, newPin) {
    const body = { action: "change_pin", new_pin: String(newPin || "").trim() };
    return requestWithFallback(
      "/api/admin",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Admin-Pin": encodeAdminPinHeader(currentPin),
        },
        body: JSON.stringify(body),
      },
      () => localAdminChangePin(currentPin, body)
    );
  }

  function getLastDataSource() {
    return lastDataSource;
  }

  global.FidanAPI = {
    STORAGE_APPOINTMENTS_KEY,
    STORAGE_BLOCKS_KEY,
    STORAGE_ADMIN_PIN_KEY,
    STORAGE_CAL_TOKEN_KEY,
    DEFAULT_LOCAL_ADMIN_PIN,
    normalizePhone,
    formatPhoneDisplay,
    getIstanbulTodayDate,
    getLastDataSource,
    getAvailability,
    createAppointment,
    lookupAppointment,
    cancelAppointment,
    adminGetData,
    adminUpdateStatus,
    adminToggleBlock,
    adminCreateAppointment,
    adminChangePin,
  };
})(window);
