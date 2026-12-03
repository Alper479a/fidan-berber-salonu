/**
 * Fidan Berber Salonu - Yönetici (Admin) API (Cloudflare Pages Functions)
 * Uç noktalar (tümü `X-Admin-Pin` başlığı gerektirir):
 *   GET   /api/admin[?date=YYYY-MM-DD&barber_id=...]  (Randevular + bloklu saatler)
 *   PATCH /api/admin                                  (Randevu durum güncelleme)
 *   POST  /api/admin                                  (Slot kapatma / açma: block | unblock)
 */

const VALID_STATUSES = new Set(["confirmed", "completed", "cancelled"]);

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
 * Zamanlama saldırılarına karşı sabit süreli PIN karşılaştırması.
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

function isAuthorizedAdmin(request, env) {
  const expectedPin = env && env.ADMIN_PIN ? String(env.ADMIN_PIN) : "1453";
  const providedPin = request.headers.get("X-Admin-Pin");
  if (!providedPin) return false;
  return timingSafeEqualString(providedPin.trim(), expectedPin.trim());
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

function sanitizeText(value, maxLength = 200) {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, maxLength);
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
  if (!isAuthorizedAdmin(request, env)) {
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

    const [appointmentsResult, blocksResult] = await Promise.all([
      appointmentsStmt.all(),
      blocksStmt.all(),
    ]);

    const appointments = (appointmentsResult.results || []).map(formatAppointmentRow);
    const blockedSlots = blocksResult.results || [];

    return jsonResponse(
      {
        ok: true,
        appointments,
        blockedSlots,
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
  if (!isAuthorizedAdmin(request, env)) {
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
  if (!isAuthorizedAdmin(request, env)) {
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
    const action = sanitizeText(body.action, 16).toLowerCase();
    const barberId = sanitizeText(body.barber_id, 64);
    const blockedDate = sanitizeText(body.blocked_date || body.date, 10);
    const blockedTime = sanitizeText(body.blocked_time || body.time, 5);
    const reason = sanitizeText(body.reason, 200);
    const slotId = body.id !== undefined && body.id !== null ? Number(body.id) : null;

    if (action !== "block" && action !== "unblock") {
      return jsonResponse(
        {
          ok: false,
          error: "Geçersiz işlem. 'action' değeri 'block' veya 'unblock' olmalıdır.",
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
        error: "Kapalı saat işlemi sırasında sunucu hatası oluştu.",
      },
      500,
      env
    );
  }
}
