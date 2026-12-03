/**
 * Fidan Berber Salonu - Randevu API (Cloudflare Pages Functions)
 * Uç noktalar:
 *   GET    /api/appointments?code=FDN-XXXX&phone=5XXXXXXXXX  (Takip kodu ile sorgulama)
 *   GET    /api/appointments?date=YYYY-MM-DD[&barber_id=...] (KVKK uyumlu dolu/kapalı slot listesi)
 *   POST   /api/appointments                                  (Yeni randevu oluşturma + çakışma kontrolü)
 *   DELETE /api/appointments                                  (Takip kodu + telefon ile randevu iptali)
 */

const SLOT_BLOCK_MINUTES = 30;
const TRACKING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function getCorsHeaders(env) {
  const origin = env && env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN : "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  };
}

function jsonResponse(payload, status = 200, env = null) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: getCorsHeaders(env),
  });
}

function dbMissingResponse(env) {
  return jsonResponse(
    {
      ok: false,
      fallback: true,
      error: "D1 veritabanı henüz bağlanmadı",
    },
    503,
    env
  );
}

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

function parseServices(rawServices) {
  if (Array.isArray(rawServices)) {
    return rawServices;
  }
  if (typeof rawServices === "string") {
    try {
      const parsed = JSON.parse(rawServices);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function formatAppointmentRow(row) {
  if (!row) return null;
  let services = [];
  try {
    services = JSON.parse(row.services_json || "[]");
  } catch {
    services = [];
  }
  return {
    id: row.id,
    tracking_code: row.tracking_code,
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    barber_id: row.barber_id,
    barber_name: row.barber_name,
    services,
    services_json: row.services_json,
    total_duration: row.total_duration,
    total_price_text: row.total_price_text,
    appointment_date: row.appointment_date,
    appointment_time: row.appointment_time,
    notes: row.notes || "",
    status: row.status,
    created_at: row.created_at,
  };
}

function generateTrackingCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += TRACKING_ALPHABET[bytes[i] % TRACKING_ALPHABET.length];
  }
  return `FDN-${suffix}`;
}

export async function onRequestOptions({ env }) {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(env),
  });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) {
    return dbMissingResponse(env);
  }

  try {
    const url = new URL(request.url);
    const codeParam = url.searchParams.get("code");
    const phoneParam = url.searchParams.get("phone");
    const dateParam = url.searchParams.get("date");
    const barberIdParam = url.searchParams.get("barber_id");

    // Durum A: Takip kodu ve telefon ile randevu sorgulama
    if (codeParam !== null || phoneParam !== null) {
      const cleanCode = sanitizeText(codeParam, 32).toUpperCase();
      const normalizedPhone = normalizePhone(phoneParam);

      if (!cleanCode || !normalizedPhone) {
        return jsonResponse(
          {
            ok: false,
            error: "Geçerli bir takip kodu ve 10 haneli telefon numarası giriniz.",
          },
          400,
          env
        );
      }

      const row = await env.DB.prepare(
        `SELECT id, tracking_code, customer_name, customer_phone, barber_id, barber_name,
                services_json, total_duration, total_price_text, appointment_date,
                appointment_time, notes, status, created_at
         FROM appointments
         WHERE UPPER(tracking_code) = ? AND customer_phone = ?
         LIMIT 1`
      )
        .bind(cleanCode, normalizedPhone)
        .first();

      if (!row) {
        return jsonResponse(
          {
            ok: false,
            error: "Randevu bulunamadı veya telefon numarası eşleşmedi.",
          },
          404,
          env
        );
      }

      return jsonResponse(
        {
          ok: true,
          appointment: formatAppointmentRow(row),
        },
        200,
        env
      );
    }

    // Durum B: Tarihe göre dolu ve bloklu slotları sorgulama (KVKK uyumlu)
    if (dateParam) {
      if (!isValidDate(dateParam)) {
        return jsonResponse(
          {
            ok: false,
            error: "Geçersiz tarih formatı. YYYY-MM-DD bekleniyor.",
          },
          400,
          env
        );
      }

      const cleanBarberId = sanitizeText(barberIdParam, 64);

      const appointmentsQuery = cleanBarberId
        ? env.DB.prepare(
            `SELECT barber_id, appointment_date, appointment_time, total_duration, status
             FROM appointments
             WHERE appointment_date = ? AND barber_id = ? AND status != 'cancelled'
             ORDER BY appointment_time ASC`
          ).bind(dateParam, cleanBarberId)
        : env.DB.prepare(
            `SELECT barber_id, appointment_date, appointment_time, total_duration, status
             FROM appointments
             WHERE appointment_date = ? AND status != 'cancelled'
             ORDER BY appointment_time ASC`
          ).bind(dateParam);

      const blockedQuery = cleanBarberId
        ? env.DB.prepare(
            `SELECT barber_id, blocked_date, blocked_time, reason
             FROM blocked_slots
             WHERE blocked_date = ? AND barber_id = ?
             ORDER BY blocked_time ASC`
          ).bind(dateParam, cleanBarberId)
        : env.DB.prepare(
            `SELECT barber_id, blocked_date, blocked_time, reason
             FROM blocked_slots
             WHERE blocked_date = ?
             ORDER BY blocked_time ASC`
          ).bind(dateParam);

      const [bookedResult, blockedResult] = await Promise.all([
        appointmentsQuery.all(),
        blockedQuery.all(),
      ]);

      return jsonResponse(
        {
          ok: true,
          bookedSlots: bookedResult.results || [],
          blockedSlots: blockedResult.results || [],
        },
        200,
        env
      );
    }

    return jsonResponse(
      {
        ok: false,
        error: "Sorgu için 'date' veya 'code' + 'phone' parametreleri gereklidir.",
      },
      400,
      env
    );
  } catch (err) {
    console.error("GET /api/appointments hata:", err);
    return jsonResponse(
      {
        ok: false,
        error: "Randevu bilgileri alınırken sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) {
    return dbMissingResponse(env);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      {
        ok: false,
        error: "Geçersiz JSON gövdesi.",
      },
      400,
      env
    );
  }

  try {
    const customerName = sanitizeText(body.customer_name, 100);
    const normalizedPhone = normalizePhone(body.customer_phone);
    const barberId = sanitizeText(body.barber_id, 64);
    const barberName = sanitizeText(body.barber_name, 100);
    const servicesList = parseServices(body.services);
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
      return jsonResponse(
        {
          ok: false,
          error:
            "Lütfen tüm zorunlu alanları (ad soyad, telefon, usta, hizmet, tarih ve saat) eksiksiz doldurunuz.",
        },
        400,
        env
      );
    }

    if (!normalizedPhone) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Geçerli bir cep telefonu numarası giriniz (Örn: 05XX XXX XX XX).",
        },
        400,
        env
      );
    }

    if (!isValidDate(appointmentDate)) {
      return jsonResponse(
        {
          ok: false,
          error: "Geçersiz randevu tarihi formatı (YYYY-MM-DD).",
        },
        400,
        env
      );
    }

    if (!isValidTime(appointmentTime)) {
      return jsonResponse(
        {
          ok: false,
          error: "Geçersiz randevu saati formatı (HH:MM).",
        },
        400,
        env
      );
    }

    // Çakışma kontrolü: Yeni randevunun kapladığı [newStart, newEnd) aralığı
    // aynı ustanın aynı gündeki mevcut randevuları veya blocked_slots ile kesişmemeli.
    const newStart = timeToMinutes(appointmentTime);
    const newEnd = newStart + totalDuration;

    const [existingAppointments, existingBlocks] = await Promise.all([
      env.DB.prepare(
        `SELECT appointment_time, total_duration
         FROM appointments
         WHERE barber_id = ? AND appointment_date = ? AND status != 'cancelled'`
      )
        .bind(barberId, appointmentDate)
        .all(),
      env.DB.prepare(
        `SELECT blocked_time
         FROM blocked_slots
         WHERE barber_id = ? AND blocked_date = ?`
      )
        .bind(barberId, appointmentDate)
        .all(),
    ]);

    const hasAppointmentConflict = (existingAppointments.results || []).some((row) => {
      if (!isValidTime(row.appointment_time)) return false;
      const existStart = timeToMinutes(row.appointment_time);
      const existDuration = Math.max(SLOT_BLOCK_MINUTES, Number(row.total_duration) || SLOT_BLOCK_MINUTES);
      const existEnd = existStart + existDuration;
      return newStart < existEnd && newEnd > existStart;
    });

    const hasBlockedConflict = (existingBlocks.results || []).some((row) => {
      if (!isValidTime(row.blocked_time)) return false;
      const blockStart = timeToMinutes(row.blocked_time);
      const blockEnd = blockStart + SLOT_BLOCK_MINUTES;
      return newStart < blockEnd && newEnd > blockStart;
    });

    if (hasAppointmentConflict || hasBlockedConflict) {
      return jsonResponse(
        {
          ok: false,
          error: "Seçtiğiniz saat dilimi az önce doldu. Lütfen başka bir saat seçiniz.",
        },
        409,
        env
      );
    }

    const servicesJson = JSON.stringify(servicesList);

    // Benzersiz takip kodu üretimi ve kayıt (UNIQUE ihlalinde yeniden dene)
    let createdRow = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const trackingCode = generateTrackingCode();
      try {
        const insertResult = await env.DB.prepare(
          `INSERT INTO appointments (
            tracking_code, customer_name, customer_phone, barber_id, barber_name,
            services_json, total_duration, total_price_text,
            appointment_date, appointment_time, notes, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`
        )
          .bind(
            trackingCode,
            customerName,
            normalizedPhone,
            barberId,
            barberName,
            servicesJson,
            totalDuration,
            totalPriceText,
            appointmentDate,
            appointmentTime,
            notes
          )
          .run();

        if (insertResult && insertResult.success) {
          createdRow = await env.DB.prepare(
            `SELECT id, tracking_code, customer_name, customer_phone, barber_id, barber_name,
                    services_json, total_duration, total_price_text, appointment_date,
                    appointment_time, notes, status, created_at
             FROM appointments
             WHERE tracking_code = ?
             LIMIT 1`
          )
            .bind(trackingCode)
            .first();
          break;
        }
      } catch (insertErr) {
        const msg = String(insertErr && insertErr.message ? insertErr.message : "");
        if (msg.includes("UNIQUE") && attempt < 4) {
          continue;
        }
        throw insertErr;
      }
    }

    if (!createdRow) {
      return jsonResponse(
        {
          ok: false,
          error: "Randevu oluşturulurken benzersiz takip kodu üretilemedi. Tekrar deneyiniz.",
        },
        500,
        env
      );
    }

    return jsonResponse(
      {
        ok: true,
        appointment: formatAppointmentRow(createdRow),
      },
      201,
      env
    );
  } catch (err) {
    console.error("POST /api/appointments hata:", err);
    return jsonResponse(
      {
        ok: false,
        error: "Randevu kaydedilirken sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}

export async function onRequestDelete({ request, env }) {
  if (!env || !env.DB) {
    return dbMissingResponse(env);
  }

  try {
    const url = new URL(request.url);
    let codeParam = url.searchParams.get("code");
    let phoneParam = url.searchParams.get("phone");

    if (!codeParam || !phoneParam) {
      try {
        const body = await request.json();
        if (!codeParam && body && body.code) codeParam = body.code;
        if (!phoneParam && body && body.phone) phoneParam = body.phone;
      } catch {
        // Query parametreleri de yoksa aşağıdaki doğrulama hata döndürecektir.
      }
    }

    const cleanCode = sanitizeText(codeParam, 32).toUpperCase();
    const normalizedPhone = normalizePhone(phoneParam);

    if (!cleanCode || !normalizedPhone) {
      return jsonResponse(
        {
          ok: false,
          error: "İptal için takip kodu ve telefon numarası gereklidir.",
        },
        400,
        env
      );
    }

    const existing = await env.DB.prepare(
      `SELECT id, status
       FROM appointments
       WHERE UPPER(tracking_code) = ? AND customer_phone = ?
       LIMIT 1`
    )
      .bind(cleanCode, normalizedPhone)
      .first();

    if (!existing) {
      return jsonResponse(
        {
          ok: false,
          error: "Randevu bulunamadı veya telefon numarası eşleşmedi.",
        },
        404,
        env
      );
    }

    if (existing.status === "completed") {
      return jsonResponse(
        {
          ok: false,
          error: "Tamamlanmış bir randevu iptal edilemez.",
        },
        400,
        env
      );
    }

    await env.DB.prepare(
      `UPDATE appointments
       SET status = 'cancelled'
       WHERE id = ?`
    )
      .bind(existing.id)
      .run();

    return jsonResponse(
      {
        ok: true,
        message: "Randevunuz başarıyla iptal edildi.",
      },
      200,
      env
    );
  } catch (err) {
    console.error("DELETE /api/appointments hata:", err);
    return jsonResponse(
      {
        ok: false,
        error: "Randevu iptal edilirken sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}
