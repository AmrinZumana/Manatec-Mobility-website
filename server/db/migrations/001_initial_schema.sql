-- =============================================================================
-- Manatec Mobility FMS — Initial Schema for DB_FMS
-- Migration: 001_initial_schema.sql
-- Target: PostgreSQL 13+ (tested against 18.6)
-- Application roles: owner | manager  (employees are business records only)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS citext;
-- pgcrypto not needed: SHA-256 is done in Node.js via crypto.createHash

-- ---------------------------------------------------------------------------
-- Enum types
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE app_role AS ENUM ('owner', 'manager');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'alert_severity') THEN
    CREATE TYPE alert_severity AS ENUM ('OK', 'WARN', 'BAD');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'demo_request_status') THEN
    CREATE TYPE demo_request_status AS ENUM ('new', 'contacted', 'scheduled', 'closed');
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- updated_at trigger function (defined before tables that use it)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. AUTHENTICATION TABLES
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email             CITEXT      NOT NULL UNIQUE
                                CHECK (position('@' IN email::TEXT) > 1),
  password_hash     TEXT        NOT NULL,
  full_name         TEXT        NOT NULL
                                CHECK (char_length(trim(full_name)) >= 2),
  phone             TEXT
                                CHECK (phone IS NULL
                                  OR char_length(trim(phone)) >= 6),
  is_active         BOOLEAN     NOT NULL DEFAULT FALSE,
  email_verified_at TIMESTAMPTZ,
  last_login_at     TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL
                            REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT        NOT NULL UNIQUE,
  active_org_id UUID,       -- FK added after organisations table is created
  expires_at    TIMESTAMPTZ NOT NULL
                            DEFAULT (now() + INTERVAL '30 days'),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL
                         REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT        NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL
                         DEFAULT (now() + INTERVAL '24 hours'),
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL
                         REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT        NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL
                         DEFAULT (now() + INTERVAL '1 hour'),
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 2. ORGANISATION TABLES
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS organisations (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT        NOT NULL
                         CHECK (char_length(trim(name)) >= 2),
  slug       TEXT        NOT NULL UNIQUE
                         CHECK (char_length(trim(slug)) >= 2),
  created_by UUID        REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Now that organisations exists, add the FK on sessions
ALTER TABLE sessions
  ADD CONSTRAINT sessions_active_org_id_fkey
  FOREIGN KEY (active_org_id) REFERENCES organisations(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS memberships (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL
                              REFERENCES users(id) ON DELETE CASCADE,
  organisation_id UUID        NOT NULL
                              REFERENCES organisations(id) ON DELETE CASCADE,
  role            app_role    NOT NULL,
  full_name       TEXT        NOT NULL
                              CHECK (char_length(trim(full_name)) >= 2),
  phone           TEXT,
  invited_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, organisation_id)
);

-- Enforce session active_org actually belongs to the session user.
-- Done as a trigger because a CHECK constraint cannot span tables.
CREATE OR REPLACE FUNCTION check_session_org_membership()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.active_org_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM memberships
      WHERE user_id = NEW.user_id
        AND organisation_id = NEW.active_org_id
    ) THEN
      RAISE EXCEPTION
        'User % is not a member of organisation %',
        NEW.user_id, NEW.active_org_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_session_org_check
BEFORE INSERT OR UPDATE OF active_org_id ON sessions
FOR EACH ROW EXECUTE FUNCTION check_session_org_membership();

-- Role invites (manager-only; owners register directly)
CREATE TABLE IF NOT EXISTS role_invites (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID        NOT NULL
                              REFERENCES organisations(id) ON DELETE CASCADE,
  token_hash      TEXT        NOT NULL UNIQUE,
  role            app_role    NOT NULL DEFAULT 'manager'
                              CHECK (role = 'manager'),
  email           CITEXT
                              CHECK (email IS NULL
                                OR position('@' IN email::TEXT) > 1),
  created_by      UUID        NOT NULL
                              REFERENCES users(id) ON DELETE CASCADE,
  used_by         UUID        REFERENCES users(id) ON DELETE SET NULL,
  used_at         TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ NOT NULL
                              DEFAULT (now() + INTERVAL '7 days'),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT invite_expires_after_created CHECK (expires_at > created_at)
);

-- Only one active invite per (org, email)
CREATE UNIQUE INDEX IF NOT EXISTS uq_role_invites_active_org_email
  ON role_invites (organisation_id, lower(email::TEXT))
  WHERE used_at IS NULL AND revoked_at IS NULL AND email IS NOT NULL;

-- Manager contacts entered by Owner during onboarding
-- Deleting a contact does NOT affect users or memberships (no FK to users on contact email)
CREATE TABLE IF NOT EXISTS manager_contacts (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id   UUID        NOT NULL
                                REFERENCES organisations(id) ON DELETE CASCADE,
  owner_user_id     UUID        NOT NULL
                                REFERENCES users(id) ON DELETE CASCADE,
  name              TEXT        NOT NULL
                                CHECK (char_length(trim(name)) >= 2),
  phone             TEXT        NOT NULL
                                CHECK (char_length(trim(phone)) >= 6),
  email             CITEXT      NOT NULL
                                CHECK (position('@' IN email::TEXT) > 1),
  send_notification BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- CITEXT equality is case-insensitive, so this constraint enforces the
  -- intended per-organisation unique email without an expression element.
  UNIQUE (organisation_id, email)
);

-- ---------------------------------------------------------------------------
-- 3. FLEET TABLES
-- ---------------------------------------------------------------------------

-- Employees: business records only. No auth. No FK to users.
CREATE TABLE IF NOT EXISTS employees (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID        NOT NULL
                              REFERENCES organisations(id) ON DELETE CASCADE,
  full_name       TEXT        NOT NULL
                              CHECK (char_length(trim(full_name)) >= 2),
  phone           TEXT,
  email           CITEXT
                              CHECK (email IS NULL
                                OR position('@' IN email::TEXT) > 1),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- assigned_employee_id references employees (not users)
CREATE TABLE IF NOT EXISTS vehicles (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id      UUID        NOT NULL
                                   REFERENCES organisations(id) ON DELETE CASCADE,
  registration_number  TEXT        NOT NULL UNIQUE
                                   CHECK (char_length(trim(registration_number)) >= 2),
  vehicle_type         TEXT,
  assigned_employee_id UUID        REFERENCES employees(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enforce that assigned employee belongs to the same organisation as the vehicle
CREATE OR REPLACE FUNCTION check_vehicle_employee_org()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.assigned_employee_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM employees
      WHERE id = NEW.assigned_employee_id
        AND organisation_id = NEW.organisation_id
    ) THEN
      RAISE EXCEPTION
        'Employee % does not belong to organisation %',
        NEW.assigned_employee_id, NEW.organisation_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_vehicles_employee_org_check
BEFORE INSERT OR UPDATE ON vehicles
FOR EACH ROW EXECUTE FUNCTION check_vehicle_employee_org();

-- Also check in the reverse direction: prevent employee org change if assigned to vehicle
CREATE OR REPLACE FUNCTION check_employee_no_cross_org_vehicle()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM vehicles
    WHERE assigned_employee_id = NEW.id
      AND organisation_id <> NEW.organisation_id
  ) THEN
    RAISE EXCEPTION
      'Cannot change employee % organisation: assigned to a vehicle in another org',
      NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_employees_org_check
BEFORE UPDATE OF organisation_id ON employees
FOR EACH ROW EXECUTE FUNCTION check_employee_no_cross_org_vehicle();

CREATE TABLE IF NOT EXISTS tyre_readings (
  id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id    UUID         NOT NULL
                             REFERENCES vehicles(id) ON DELETE CASCADE,
  position      TEXT         NOT NULL
                             CHECK (char_length(trim(position)) >= 1),
  pressure_psi  NUMERIC(6,2) NOT NULL
                             CHECK (pressure_psi >= 0 AND pressure_psi <= 300),
  temperature_c NUMERIC(5,2) NOT NULL
                             CHECK (temperature_c >= -40 AND temperature_c <= 200),
  recorded_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alerts (
  id               UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id       UUID           NOT NULL
                                  REFERENCES vehicles(id) ON DELETE CASCADE,
  severity         alert_severity NOT NULL,
  message          TEXT           NOT NULL
                                  CHECK (char_length(trim(message)) >= 2),
  acknowledged     BOOLEAN        NOT NULL DEFAULT FALSE,
  acknowledged_by  UUID           REFERENCES users(id) ON DELETE SET NULL,
  acknowledged_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  CONSTRAINT alerts_ack_consistency CHECK (
    (acknowledged = FALSE AND acknowledged_at IS NULL)
    OR acknowledged = TRUE
  )
);

CREATE TABLE IF NOT EXISTS geofences (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id  UUID        NOT NULL
                               REFERENCES organisations(id) ON DELETE CASCADE,
  name             TEXT        NOT NULL
                               CHECK (char_length(trim(name)) >= 2),
  boundary_geojson JSONB       NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 4. PUBLIC WEBSITE TABLES
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS contact_inquiries (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT        NOT NULL
                         CHECK (char_length(trim(name)) >= 2),
  email      CITEXT      NOT NULL
                         CHECK (position('@' IN email::TEXT) > 1),
  subject    TEXT,
  message    TEXT        NOT NULL
                         CHECK (char_length(trim(message)) >= 4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS demo_requests (
  id             UUID                PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT                NOT NULL
                                     CHECK (char_length(trim(name)) >= 2),
  company        TEXT,
  email          CITEXT              NOT NULL
                                     CHECK (position('@' IN email::TEXT) > 1),
  phone          TEXT                NOT NULL
                                     CHECK (char_length(trim(phone)) >= 6),
  fleet_size     TEXT                NOT NULL DEFAULT '10–50 vehicles'
                                     CHECK (fleet_size IN (
                                       '1–10 vehicles',
                                       '10–50 vehicles',
                                       '50–200 vehicles',
                                       '200+ vehicles'
                                     )),
  preferred_date DATE,
  message        TEXT,
  status         demo_request_status NOT NULL DEFAULT 'new',
  created_at     TIMESTAMPTZ         NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 5. DEVICE API KEYS (for IoT TPMS device ingestion)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS device_api_keys (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID        NOT NULL
                              REFERENCES organisations(id) ON DELETE CASCADE,
  key_hash        TEXT        NOT NULL UNIQUE,
  label           TEXT        NOT NULL
                              CHECK (char_length(trim(label)) >= 2),
  is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
  last_used_at    TIMESTAMPTZ,
  created_by      UUID        NOT NULL
                              REFERENCES users(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 6. INDEXES
-- ---------------------------------------------------------------------------

-- users
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- sessions (corrected: no used_at column; plain btree on expires_at)
CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- email verification
CREATE INDEX IF NOT EXISTS idx_evtokens_user    ON email_verification_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_evtokens_expires ON email_verification_tokens(expires_at)
  WHERE used_at IS NULL;

-- password reset
CREATE INDEX IF NOT EXISTS idx_pwreset_user    ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_pwreset_expires ON password_reset_tokens(expires_at)
  WHERE used_at IS NULL;

-- device keys
CREATE INDEX IF NOT EXISTS idx_device_keys_org ON device_api_keys(organisation_id);

-- memberships
CREATE INDEX IF NOT EXISTS idx_memberships_user     ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org      ON memberships(organisation_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org_role ON memberships(organisation_id, role);

-- role_invites (hash lookup for fast token verification)
CREATE INDEX IF NOT EXISTS idx_role_invites_org  ON role_invites(organisation_id);
CREATE INDEX IF NOT EXISTS idx_role_invites_hash ON role_invites(token_hash)
  WHERE used_at IS NULL AND revoked_at IS NULL;

-- manager_contacts
CREATE INDEX IF NOT EXISTS idx_manager_contacts_org   ON manager_contacts(organisation_id);
CREATE INDEX IF NOT EXISTS idx_manager_contacts_owner ON manager_contacts(owner_user_id);

-- fleet
CREATE INDEX IF NOT EXISTS idx_employees_org     ON employees(organisation_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_org      ON vehicles(organisation_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_employee ON vehicles(assigned_employee_id)
  WHERE assigned_employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tyre_readings_vt  ON tyre_readings(vehicle_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_vt         ON alerts(vehicle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_unack      ON alerts(vehicle_id, created_at DESC)
  WHERE acknowledged = FALSE;
CREATE INDEX IF NOT EXISTS idx_geofences_org     ON geofences(organisation_id);
CREATE INDEX IF NOT EXISTS idx_geofences_geojson ON geofences USING GIN(boundary_geojson);

-- public
CREATE INDEX IF NOT EXISTS idx_contact_inquiries_created ON contact_inquiries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_demo_requests_created     ON demo_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_demo_requests_status      ON demo_requests(status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. UPDATED_AT TRIGGERS
-- ---------------------------------------------------------------------------
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['users','organisations','memberships','manager_contacts',
                             'employees','vehicles','geofences'] LOOP
    -- Separate EXECUTE statements: EXECUTE cannot run multiple commands at once.
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at
       BEFORE UPDATE ON %I
       FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t, t
    );
  END LOOP;
END $$;
