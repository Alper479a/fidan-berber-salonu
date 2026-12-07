/**
 * Fidan Berber Salonu - Yönetici (Admin) API (Cloudflare Pages Functions)
 * Uç noktalar (tümü `X-Admin-Pin` başlığı gerektirir):
 *   GET   /api/admin[?date=YYYY-MM-DD&barber_id=...]  (Randevular, bloklu saatler, takvim anahtarı)
 *   PATCH /api/admin                                  (Randevu durum güncelleme)
 *   POST  /api/admin                                  (block | unblock | create_appointment | change_pin)
 */

const VALID_STATUSES = new Set(["confirmed", "completed", "cancelled"]);
const SLOT_BLOCK_MINUTES = 30;
const TRACKING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CALENDAR_TOKEN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const PIN_HASH_SALT = "fidan_admin_salt_v1:";

function getCorsHeaders(env) {
  const origin = env && env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN : "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Pin",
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
 * Zamanlama saldırılarına karşı sabit süreli string karşılaştırması.
 */
function timingSafeEqualString(a, b) {
  const strA = String(a);
  const strB = String(b);
  const len = Math.max(strA.length, strB.length);
  let mismatch = strA.length ^ strB.length;
  for (let i = 0; i < len; i++) {
    const charA = i < strA.length ? strA.charCodeAt(i) : 0;
    const charB = i < strB.length ? strB.charCodeAt(i) : 0;
    mismatch |= charA ^ charB;
  }
  return mismatch === 0;
}

/**
 * Web Crypto API kullanarak yönetici şifresinin tuzlu SHA-256 hex özetini üretir.
 */
async function hashPin(pin) {
  const normalized = PIN_HASH_SALT + String(pin || "").trim();
  const data = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashBytes = new Uint8Array(hashBuffer);
  return Array.from(hashBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Eski kurulumlarda admin_settings tablosu yoksa otomatik oluşturur.
 */
async function ensureAdminSettingsTable(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS admin_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`
    )
    .run();
}

function decodeProvidedPin(rawHeader) {
  if (!rawHeader) return "";
  let pin = String(rawHeader);
  try {
    pin = decodeURIComponent(pin);
  } catch {
    // Geçersiz yüzde kodlaması varsa ham değeri kullan
  }
  return pin.trim();
}

/**
 * Yönetici PIN doğrulaması (önce D1 `admin_pin_hash`, yoksa `env.ADMIN_PIN || "1453"`).
 */
async function verifyAdminAuth(request, env) {
  const providedPin = decodeProvidedPin(request.headers.get("X-Admin-Pin"));
  if (!providedPin) {
    return { authorized: false, hasCustomPin: false };
  }

  let customHashRow = null;
  if (env && env.DB) {
    try {
      customHashRow = await env.DB.prepare(
        `SELECT setting_value FROM admin_settings WHERE setting_key = 'admin_pin_hash' LIMIT 1`
      ).first();
    } catch {
      try {
        await ensureAdminSettingsTable(env.DB);
        customHashRow = await env.DB.prepare(
          `SELECT setting_value FROM admin_settings WHERE setting_key = 'admin_pin_hash' LIMIT 1`
        ).first();
      } catch (innerErr) {
        console.error("admin_settings okuma hatası:", innerErr);
      }
    }
  }

  if (customHashRow && customHashRow.setting_value) {
    const providedHash = await hashPin(providedPin);
    return {
      authorized: timingSafeEqualString(providedHash, customHashRow.setting_value),
      hasCustomPin: true,
    };
  }

  const expectedPin = env && env.ADMIN_PIN ? String(env.ADMIN_PIN) : "1453";
  return {
    authorized: timingSafeEqualString(providedPin, expectedPin.trim()),
    hasCustomPin: false,
  };
}

async function isAuthorizedAdmin(request, env) {
  const res = await verifyAdminAuth(request, env);
  return res.authorized;
}

function unauthorizedResponse(env) {
  return jsonResponse(
    {
      ok: false,
      error: "Yetkisiz erişim. Yönetici PIN kodu hatalı veya eksik.",
    },
    401,
    env
  );
}

function generateRandomToken(length, alphabet) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generateTrackingCode() {
  return `FDN-${generateRandomToken(4, TRACKING_ALPHABET)}`;
}

async function getOrCreateCalendarToken(db) {
  await ensureAdminSettingsTable(db);

  const existing = await db
    .prepare(
      `SELECT setting_value FROM admin_settings WHERE setting_key = 'calendar_token' LIMIT 1`
    )
    .first();

  if (existing && existing.setting_value) {
    return existing.setting_value;
  }

  const newToken = generateRandomToken(24, CALENDAR_TOKEN_ALPHABET);
  await db
    .prepare(
      `INSERT INTO admin_settings (setting_key, setting_value, updated_at)
       VALUES ('calendar_token', ?, datetime('now'))
       ON CONFLICT(setting_key) DO NOTHING`
    )
    .bind(newToken)
    .run();

  const finalRow = await db
    .prepare(
      `SELECT setting_value FROM admin_settings WHERE setting_key = 'calendar_token' LIMIT 1`
    )
    .first();

  return finalRow && finalRow.setting_value ? finalRow.setting_value : newToken;
}

function sanitizeText(value, maxLength = 200) {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, maxLength);
}

function normalizeFlexibleAdminPhone(rawPhone) {
  if (rawPhone === undefined || rawPhone === null) return "0000000000";
  const trimmed = String(rawPhone).trim();
  if (!trimmed) return "0000000000";

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "0000000000";

  if (digits.length === 10 && digits.startsWith("5")) return digits;
  if (digits.length === 11 && digits.startsWith("05")) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith("905")) return digits.slice(2);
  return digits.slice(0, 20);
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

function formatAppointmentRow(row) {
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

export async function onRequestOptions({ env }) {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(env),
  });
}

export async function onRequestGet({ request, env }) {
  const auth = await verifyAdminAuth(request, env);
  if (!auth.authorized) {
    return unauthorizedResponse(env);
  }
  if (!env || !env.DB) {
    return dbMissingResponse(env);
  }

  try {
    const url = new URL(request.url);
    const dateParam = url.searchParams.get("date");
    const barberIdParam = sanitizeText(url.searchParams.get("barber_id"), 64);
    const showAll = url.searchParams.get("all") === "1";

    if (dateParam && !isValidDate(dateParam)) {
      return jsonResponse(
        {
          ok: false,
          error: "Geçersiz tarih formatı. YYYY-MM-DD bekleniyor.",
        },
        400,
        env
      );
    }

    const appConditions = [];
    const appBinds = [];
    const blockConditions = [];
    const blockBinds = [];

    if (dateParam) {
      appConditions.push("appointment_date = ?");
      appBinds.push(dateParam);
      blockConditions.push("blocked_date = ?");
      blockBinds.push(dateParam);
    } else if (!showAll) {
      const today = getIstanbulTodayDate();
      appConditions.push("appointment_date >= ?");
      appBinds.push(today);
      blockConditions.push("blocked_date >= ?");
      blockBinds.push(today);
    }

    if (barberIdParam) {
      appConditions.push("barber_id = ?");
      appBinds.push(barberIdParam);
      blockConditions.push("barber_id = ?");
      blockBinds.push(barberIdParam);
    }

    const appWhere = appConditions.length ? `WHERE ${appConditions.join(" AND ")}` : "";
    const blockWhere = blockConditions.length ? `WHERE ${blockConditions.join(" AND ")}` : "";

    const appointmentsStmt = env.DB.prepare(
      `SELECT id, tracking_code, customer_name, customer_phone, barber_id, barber_name,
              services_json, total_duration, total_price_text, appointment_date,
              appointment_time, notes, status, created_at
       FROM appointments
       ${appWhere}
       ORDER BY appointment_date ASC, appointment_time ASC, id ASC`
    ).bind(...appBinds);

    const blocksStmt = env.DB.prepare(
      `SELECT id, barber_id, blocked_date, blocked_time, reason
       FROM blocked_slots
       ${blockWhere}
       ORDER BY blocked_date ASC, blocked_time ASC, id ASC`
    ).bind(...blockBinds);

    const [appointmentsResult, blocksResult, calendarToken] = await Promise.all([
      appointmentsStmt.all(),
      blocksStmt.all(),
      getOrCreateCalendarToken(env.DB),
    ]);

    const appointments = (appointmentsResult.results || []).map(formatAppointmentRow);
    const blockedSlots = blocksResult.results || [];

    return jsonResponse(
      {
        ok: true,
        appointments,
        blockedSlots,
        calendarToken,
        hasCustomPin: Boolean(auth.hasCustomPin),
      },
      200,
      env
    );
  } catch (err) {
    console.error("GET /api/admin hata:", err);
    return jsonResponse(
      {
        ok: false,
        error: "Yönetici verileri alınırken sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}

export async function onRequestPatch({ request, env }) {
  if (!(await isAuthorizedAdmin(request, env))) {
    return unauthorizedResponse(env);
  }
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
    const status = sanitizeText(body.status, 32).toLowerCase();
    const idParam = body.id !== undefined && body.id !== null ? Number(body.id) : null;
    const trackingCode = sanitizeText(body.tracking_code || body.code, 32).toUpperCase();

    if (!VALID_STATUSES.has(status)) {
      return jsonResponse(
        {
          ok: false,
          error: "Geçersiz durum değeri. İzin verilenler: confirmed, completed, cancelled.",
        },
        400,
        env
      );
    }

    if ((!Number.isInteger(idParam) || idParam <= 0) && !trackingCode) {
      return jsonResponse(
        {
          ok: false,
          error: "Güncellenecek randevu için 'id' veya 'tracking_code' gereklidir.",
        },
        400,
        env
      );
    }

    const existing = Number.isInteger(idParam) && idParam > 0
      ? await env.DB.prepare(
          `SELECT id FROM appointments WHERE id = ? LIMIT 1`
        )
          .bind(idParam)
          .first()
      : await env.DB.prepare(
          `SELECT id FROM appointments WHERE UPPER(tracking_code) = ? LIMIT 1`
        )
          .bind(trackingCode)
          .first();

    if (!existing) {
      return jsonResponse(
        {
          ok: false,
          error: "Randevu bulunamadı.",
        },
        404,
        env
      );
    }

    await env.DB.prepare(
      `UPDATE appointments SET status = ? WHERE id = ?`
    )
      .bind(status, existing.id)
      .run();

    const updatedRow = await env.DB.prepare(
      `SELECT id, tracking_code, customer_name, customer_phone, barber_id, barber_name,
              services_json, total_duration, total_price_text, appointment_date,
              appointment_time, notes, status, created_at
       FROM appointments
       WHERE id = ?
       LIMIT 1`
    )
      .bind(existing.id)
      .first();

    return jsonResponse(
      {
        ok: true,
        message: "Randevu durumu güncellendi.",
        appointment: formatAppointmentRow(updatedRow),
      },
      200,
      env
    );
  } catch (err) {
    console.error("PATCH /api/admin hata:", err);
    return jsonResponse(
      {
        ok: false,
        error: "Randevu durumu güncellenirken sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}

export async function onRequestPost({ request, env }) {
  if (!(await isAuthorizedAdmin(request, env))) {
    return unauthorizedResponse(env);
  }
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
    const action = sanitizeText(body.action, 32).toLowerCase();

    if (action === "change_pin") {
      const newPin =
        body.new_pin !== undefined && body.new_pin !== null
          ? String(body.new_pin).trim()
          : "";

      if (newPin.length < 4 || newPin.length > 64) {
        return jsonResponse(
          {
            ok: false,
            error: "Yeni yönetici şifresi en az 4, en fazla 64 karakter olmalıdır.",
          },
          400,
          env
        );
      }

      await ensureAdminSettingsTable(env.DB);
      const pinHash = await hashPin(newPin);

      await env.DB.prepare(
        `INSERT INTO admin_settings (setting_key, setting_value, updated_at)
         VALUES ('admin_pin_hash', ?, datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET
           setting_value = excluded.setting_value,
           updated_at = datetime('now')`
      )
        .bind(pinHash)
        .run();

      return jsonResponse(
        {
          ok: true,
          message: "Yönetici şifresi başarıyla güncellendi.",
        },
        200,
        env
      );
    }

    if (action === "create_appointment") {
      const customerName = sanitizeText(body.customer_name, 100);
      const normalizedPhone = normalizeFlexibleAdminPhone(body.customer_phone);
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
              "Lütfen müşteri adı, usta, hizmetler, randevu tarihi ve saatini eksiksiz doldurunuz.",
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
        const existDuration = Math.max(
          SLOT_BLOCK_MINUTES,
          Number(row.total_duration) || SLOT_BLOCK_MINUTES
        );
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
            error:
              "Seçtiğiniz saat diliminde bu ustanın başka bir randevusu veya kapalı saati bulunuyor.",
          },
          409,
          env
        );
      }

      const servicesJson = JSON.stringify(servicesList);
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
            error: "Randevu oluşturulurken benzersiz takip kodu üretilemedi.",
          },
          500,
          env
        );
      }

      return jsonResponse(
        {
          ok: true,
          message: "Randevu usta takvimine eklendi.",
          appointment: formatAppointmentRow(createdRow),
        },
        201,
        env
      );
    }

    const barberId = sanitizeText(body.barber_id, 64);
    const blockedDate = sanitizeText(body.blocked_date || body.date, 10);
    const blockedTime = sanitizeText(body.blocked_time || body.time, 5);
    const reason = sanitizeText(body.reason, 200);
    const slotId = body.id !== undefined && body.id !== null ? Number(body.id) : null;

    if (action !== "block" && action !== "unblock") {
      return jsonResponse(
        {
          ok: false,
          error:
            "Geçersiz işlem. 'action' değeri 'block', 'unblock', 'create_appointment' veya 'change_pin' olmalıdır.",
        },
        400,
        env
      );
    }

    if (action === "block") {
      if (!barberId || !isValidDate(blockedDate) || !isValidTime(blockedTime)) {
        return jsonResponse(
          {
            ok: false,
            error:
              "Saat kapatmak için geçerli 'barber_id', 'blocked_date' (YYYY-MM-DD) ve 'blocked_time' (HH:MM) gereklidir.",
          },
          400,
          env
        );
      }

      await env.DB.prepare(
        `INSERT INTO blocked_slots (barber_id, blocked_date, blocked_time, reason)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(barber_id, blocked_date, blocked_time)
         DO UPDATE SET reason = excluded.reason`
      )
        .bind(barberId, blockedDate, blockedTime, reason)
        .run();

      const blockedSlot = await env.DB.prepare(
        `SELECT id, barber_id, blocked_date, blocked_time, reason
         FROM blocked_slots
         WHERE barber_id = ? AND blocked_date = ? AND blocked_time = ?
         LIMIT 1`
      )
        .bind(barberId, blockedDate, blockedTime)
        .first();

      return jsonResponse(
        {
          ok: true,
          message: "Saat dilimi başarıyla kapatıldı.",
          blockedSlot,
        },
        200,
        env
      );
    }

    // action === "unblock"
    if (Number.isInteger(slotId) && slotId > 0) {
      const delResult = await env.DB.prepare(
        `DELETE FROM blocked_slots WHERE id = ?`
      )
        .bind(slotId)
        .run();

      if (!delResult.meta || delResult.meta.changes === 0) {
        return jsonResponse(
          {
            ok: false,
            error: "Kaldırılacak kapalı saat kaydı bulunamadı.",
          },
          404,
          env
        );
      }

      return jsonResponse(
        {
          ok: true,
          message: "Kapalı saat dilimi tekrar randevuya açıldı.",
        },
        200,
        env
      );
    }

    if (!barberId || !isValidDate(blockedDate) || !isValidTime(blockedTime)) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Saati açmak için 'id' veya ('barber_id', 'blocked_date', 'blocked_time') bilgileri gereklidir.",
        },
        400,
        env
      );
    }

    const delResult = await env.DB.prepare(
      `DELETE FROM blocked_slots
       WHERE barber_id = ? AND blocked_date = ? AND blocked_time = ?`
    )
      .bind(barberId, blockedDate, blockedTime)
      .run();

    if (!delResult.meta || delResult.meta.changes === 0) {
      return jsonResponse(
        {
          ok: false,
          error: "Belirtilen saat için kapalı kayıt bulunamadı.",
        },
        404,
        env
      );
    }

    return jsonResponse(
      {
        ok: true,
        message: "Kapalı saat dilimi tekrar randevuya açıldı.",
      },
      200,
      env
    );
  } catch (err) {
    console.error("POST /api/admin hata:", err);
    return jsonResponse(
      {
        ok: false,
        error: "Yönetici işlemi sırasında sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}
