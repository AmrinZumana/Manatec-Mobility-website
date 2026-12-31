-- =============================================================================
-- Manatec Mobility FMS — Email Login OTPs & Dashboard Enhancements
-- Migration: 003_otp_and_dashboard.sql
-- SAFE & BACKWARD-COMPATIBLE: additive only, preserves all existing data.
-- =============================================================================

-- 1. Login OTP tokens (required for 2-step email OTP on every Owner/Manager login)
CREATE TABLE IF NOT EXISTS login_otp_tokens (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_hash TEXT        NOT NULL UNIQUE,
  otp_hash       TEXT        NOT NULL,
  attempts       INT         NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts   INT         NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  resend_count   INT         NOT NULL DEFAULT 0 CHECK (resend_count >= 0),
  last_sent_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '5 minutes'),
  used_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_otp_user
  ON login_otp_tokens(user_id);

CREATE INDEX IF NOT EXISTS idx_login_otp_expires
  ON login_otp_tokens(expires_at)
  WHERE used_at IS NULL;

-- 2. Vehicle alert threshold settings
CREATE TABLE IF NOT EXISTS vehicle_alert_settings (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id  UUID         NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id       UUID         NOT NULL UNIQUE REFERENCES vehicles(id) ON DELETE CASCADE,
  min_pressure_psi NUMERIC(6,2) CHECK (min_pressure_psi IS NULL OR (min_pressure_psi >= 0 AND min_pressure_psi <= 300)),
  max_pressure_psi NUMERIC(6,2) CHECK (max_pressure_psi IS NULL OR (max_pressure_psi >= 0 AND max_pressure_psi <= 300)),
  max_temperature_c NUMERIC(5,2) CHECK (max_temperature_c IS NULL OR (max_temperature_c >= -40 AND max_temperature_c <= 200)),
  min_battery_pct  NUMERIC(5,2) CHECK (min_battery_pct IS NULL OR (min_battery_pct >= 0 AND min_battery_pct <= 100)),
  max_speed_kmh    NUMERIC(6,2) CHECK (max_speed_kmh IS NULL OR (max_speed_kmh >= 0 AND max_speed_kmh <= 300)),
  enabled          BOOLEAN      NOT NULL DEFAULT TRUE,
  updated_by       UUID         REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_alert_settings_org
  ON vehicle_alert_settings(organisation_id);

DROP TRIGGER IF EXISTS trg_vehicle_alert_settings_updated_at ON vehicle_alert_settings;
CREATE TRIGGER trg_vehicle_alert_settings_updated_at
  BEFORE UPDATE ON vehicle_alert_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. Additive optional columns on existing tables (zero breaking changes)
ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS make   TEXT,
  ADD COLUMN IF NOT EXISTS model  TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'vehicles'::regclass
      AND conname = 'vehicles_status_check'
  ) THEN
    ALTER TABLE vehicles
      ADD CONSTRAINT vehicles_status_check
      CHECK (status IN ('active', 'inactive', 'maintenance'));
  END IF;
END $$;

ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS employee_code    TEXT,
  ADD COLUMN IF NOT EXISTS designation      TEXT,
  ADD COLUMN IF NOT EXISTS experience_years NUMERIC(4,1),
  ADD COLUMN IF NOT EXISTS license_number   TEXT;

ALTER TABLE alerts
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general';
