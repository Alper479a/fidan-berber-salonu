-- ============================================================================
-- Fidan Berber Salonu - Cloudflare D1 (SQLite) Veritabanı Şeması
-- ============================================================================
-- Uygulamak için:
--   npx wrangler d1 execute fidan-berber-db --remote --file=./schema.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tracking_code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  barber_id TEXT NOT NULL,
  barber_name TEXT NOT NULL,
  services_json TEXT NOT NULL,
  total_duration INTEGER NOT NULL DEFAULT 30,
  total_price_text TEXT NOT NULL,
  appointment_date TEXT NOT NULL,
  appointment_time TEXT NOT NULL,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'completed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Ustaların izin, mola veya özel kapalı saatlerini tutan tablo
CREATE TABLE IF NOT EXISTS blocked_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id TEXT NOT NULL,
  blocked_date TEXT NOT NULL,
  blocked_time TEXT NOT NULL,
  reason TEXT DEFAULT '',
  UNIQUE (barber_id, blocked_date, blocked_time)
);

-- Performans indeksleri
CREATE INDEX IF NOT EXISTS idx_appointments_date_barber
  ON appointments (appointment_date, barber_id, status);

CREATE INDEX IF NOT EXISTS idx_appointments_tracking
  ON appointments (tracking_code);

CREATE INDEX IF NOT EXISTS idx_blocked_slots_date_barber
  ON blocked_slots (blocked_date, barber_id);

-- Yönetici ayarları (özel şifre özeti ve takvim abonelik anahtarı)
CREATE TABLE IF NOT EXISTS admin_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
