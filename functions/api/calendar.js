/**
 * Fidan Berber Salonu - iCalendar (.ics) Takvim Akışı API (Cloudflare Pages Functions)
 * Uç nokta:
 *   GET /api/calendar?barber_id=usta-umit&token=XXXX[&download=1]
 *   GET /api/calendar?barber_id=all&token=XXXX[&download=1]
 */

const SALON_LOCATION =
  "Fidan Berber Salonu, 2. Gündoğan Mahallesi, Ergüven Caddesi No: 66/B, Merkez / Balıkesir";

function getCorsHeaders(env) {
  const origin = env && env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN : "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-cache, no-store, must-revalidate",
  };
}

function jsonError(message, status, env) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: {
      ...getCorsHeaders(env),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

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

function sanitizeText(value, maxLength = 200) {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, maxLength);
}

function sanitizeFilenamePart(value) {
  const cleaned = String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || "tum";
}

function escapeIcsText(text) {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * RFC 5545 uyarınca 75 UTF-8 okteti aşan satırları CRLF + boşluk ile katlar.
 */
function foldIcsLine(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const chunks = [];
  let current = "";
  let currentBytes = 0;
  const maxFirstBytes = 75;
  const maxContBytes = 74; // Devam satırındaki öndeki boşluk 1 byte kaplar

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    const limit = chunks.length === 0 ? maxFirstBytes : maxContBytes;
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join("\r\n ");
}

function formatUtcIcsTimestamp(ms) {
  const dt = new Date(ms);
  const pad2 = (n) => String(n).padStart(2, "0");
  return (
    String(dt.getUTCFullYear()) +
    pad2(dt.getUTCMonth() + 1) +
    pad2(dt.getUTCDate()) +
    "T" +
    pad2(dt.getUTCHours()) +
    pad2(dt.getUTCMinutes()) +
    pad2(dt.getUTCSeconds()) +
    "Z"
  );
}

/**
 * Türkiye (UTC+3) randevu tarih/saatini UTC milisaniyesine çevirir.
 */
function trDateTimeToUtcMs(dateStr, timeStr) {
  if (
    typeof dateStr !== "string" ||
    typeof timeStr !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ||
    !/^([01]\d|2[0-3]):([0-5]\d)$/.test(timeStr)
  ) {
    return null;
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const trOffsetMs = 3 * 60 * 60 * 1000;
  return Date.UTC(y, m - 1, d, hh, mm, 0) - trOffsetMs;
}

function parseSqliteUtcToMs(createdAt) {
  if (typeof createdAt === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(createdAt)) {
    const iso = createdAt.slice(0, 19).replace(" ", "T") + "Z";
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function extractServiceNames(servicesJson) {
  try {
    const parsed = JSON.parse(servicesJson || "[]");
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return "Berber Hizmeti";
    }
    const names = parsed
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") {
          return String(item.name || item.title || item.label || "").trim();
        }
        return "";
      })
      .filter(Boolean);
    return names.length > 0 ? names.join(", ") : "Berber Hizmeti";
  } catch {
    return "Berber Hizmeti";
  }
}

function formatDisplayPhone(rawPhone) {
  const str = String(rawPhone || "").trim();
  if (!str || str === "0000000000") return "Belirtilmedi";
  if (/^5\d{9}$/.test(str)) {
    return `0${str.slice(0, 3)} ${str.slice(3, 6)} ${str.slice(6, 8)} ${str.slice(8, 10)}`;
  }
  return str;
}

export async function onRequestOptions({ env }) {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(env),
  });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) {
    return jsonError("D1 veritabanı henüz bağlanmadı.", 503, env);
  }

  try {
    const url = new URL(request.url);
    const providedToken = sanitizeText(url.searchParams.get("token"), 128);
    const rawBarberId = sanitizeText(url.searchParams.get("barber_id"), 64);
    const cleanBarberId = rawBarberId || "all";
    const isDownload = url.searchParams.get("download") === "1";

    await ensureAdminSettingsTable(env.DB);
    const tokenRow = await env.DB.prepare(
      `SELECT setting_value FROM admin_settings WHERE setting_key = 'calendar_token' LIMIT 1`
    ).first();

    if (
      !tokenRow ||
      !tokenRow.setting_value ||
      !providedToken ||
      !timingSafeEqualString(providedToken, tokenRow.setting_value)
    ) {
      return jsonError("Yetkisiz erişim. Takvim abonelik anahtarı geçersiz veya eksik.", 401, env);
    }

    const isAllBarbers = cleanBarberId.toLowerCase() === "all";
    const stmt = isAllBarbers
      ? env.DB.prepare(
          `SELECT id, tracking_code, customer_name, customer_phone, barber_id, barber_name,
                  services_json, total_duration, total_price_text, appointment_date,
                  appointment_time, notes, status, created_at
           FROM appointments
           WHERE status != 'cancelled'
           ORDER BY appointment_date ASC, appointment_time ASC, id ASC`
        )
      : env.DB.prepare(
          `SELECT id, tracking_code, customer_name, customer_phone, barber_id, barber_name,
                  services_json, total_duration, total_price_text, appointment_date,
                  appointment_time, notes, status, created_at
           FROM appointments
           WHERE barber_id = ? AND status != 'cancelled'
           ORDER BY appointment_date ASC, appointment_time ASC, id ASC`
        ).bind(cleanBarberId);

    const result = await stmt.all();
    const rows = result.results || [];

    let calTitle = "Fidan Berber Salonu - Tüm Ustalar";
    if (!isAllBarbers) {
      const firstBarberName = rows.length > 0 && rows[0].barber_name ? rows[0].barber_name : cleanBarberId;
      calTitle = `Fidan Berber - ${firstBarberName}`;
    }

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Fidan Berber Salonu//Randevu Takvimi//TR",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${escapeIcsText(calTitle)}`,
      "X-WR-TIMEZONE:Europe/Istanbul",
      "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
      "X-PUBLISHED-TTL:PT15M",
    ];

    for (const row of rows) {
      const startMs = trDateTimeToUtcMs(row.appointment_date, row.appointment_time);
      if (startMs === null) continue;

      const durationMinutes = Math.max(15, Number(row.total_duration) || 30);
      const endMs = startMs + durationMinutes * 60 * 1000;
      const dtStampMs = parseSqliteUtcToMs(row.created_at);

      const serviceNames = extractServiceNames(row.services_json);
      const barberPrefix = isAllBarbers && row.barber_name ? `[${row.barber_name}] ` : "";
      const summary = `${barberPrefix}✂️ ${row.customer_name} — ${serviceNames}`;

      const description = [
        `Usta: ${row.barber_name || row.barber_id}`,
        `Telefon: ${formatDisplayPhone(row.customer_phone)}`,
        `Hizmetler: ${serviceNames} (${durationMinutes} dk)`,
        `Tutar: ${row.total_price_text || "Belirtilmedi"}`,
        `Takip Kodu: ${row.tracking_code}`,
        `Not: ${row.notes ? row.notes : "-"}`,
      ].join("\n");

      lines.push("BEGIN:VEVENT");
      lines.push(`UID:apt-${row.id}-${row.tracking_code}@fidanberber.local`);
      lines.push(`DTSTAMP:${formatUtcIcsTimestamp(dtStampMs)}`);
      lines.push(`DTSTART:${formatUtcIcsTimestamp(startMs)}`);
      lines.push(`DTEND:${formatUtcIcsTimestamp(endMs)}`);
      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
      lines.push(`LOCATION:${escapeIcsText(SALON_LOCATION)}`);
      lines.push("STATUS:CONFIRMED");
      lines.push("END:VEVENT");
    }

    lines.push("END:VCALENDAR");

    const icsBody = lines.map(foldIcsLine).join("\r\n") + "\r\n";
    const fileSlug = isAllBarbers ? "tum" : sanitizeFilenamePart(cleanBarberId);
    const disposition = isDownload
      ? `attachment; filename="fidan-takvim-${fileSlug}.ics"`
      : `inline; filename="fidan-takvim-${fileSlug}.ics"`;

    return new Response(icsBody, {
      status: 200,
      headers: {
        ...getCorsHeaders(env),
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": disposition,
      },
    });
  } catch (err) {
    console.error("GET /api/calendar hata:", err);
    return jsonError("Takvim akışı oluşturulurken sunucu hatası oluştu.", 500, env);
  }
}
