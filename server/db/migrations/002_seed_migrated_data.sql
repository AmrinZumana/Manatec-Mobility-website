-- =============================================================================
-- Migration 002: Seed migrated data from Supabase
--
-- Preserves original UUIDs and timestamps from Supabase export.
-- If the records already exist (by UUID), INSERT is a no-op.
-- Run ONLY AFTER exporting actual values from Supabase SQL Editor:
--   SELECT id, name, email, subject, message, created_at FROM contact_inquiries;
--   SELECT id, name, company, email, phone, fleet_size, preferred_date,
--          message, status, created_at FROM demo_requests;
--
-- Replace the placeholder values below with the actual exported rows.
-- =============================================================================

-- Contact inquiry (1 record from Supabase — replace with actual export values)
INSERT INTO contact_inquiries (id, name, email, subject, message, created_at)
VALUES (
  '00000000-0000-0000-0000-000000000001',  -- REPLACE: actual UUID from Supabase
  'PLACEHOLDER_NAME',                       -- REPLACE: actual name
  'PLACEHOLDER@EMAIL.COM',                  -- REPLACE: actual email
  NULL,                                     -- REPLACE: actual subject or NULL
  'PLACEHOLDER_MESSAGE',                    -- REPLACE: actual message
  '2024-01-01T00:00:00Z'                   -- REPLACE: actual created_at timestamp
)
ON CONFLICT (id) DO NOTHING;

-- Demo request (1 record from Supabase — replace with actual export values)
INSERT INTO demo_requests (id, name, company, email, phone, fleet_size,
                           preferred_date, message, status, created_at)
VALUES (
  '00000000-0000-0000-0000-000000000002',  -- REPLACE: actual UUID from Supabase
  'PLACEHOLDER_NAME',                       -- REPLACE: actual name
  NULL,                                     -- REPLACE: actual company or NULL
  'PLACEHOLDER@EMAIL.COM',                  -- REPLACE: actual email
  'PLACEHOLDER_PHONE',                      -- REPLACE: actual phone
  '10–50 vehicles',                         -- REPLACE: actual fleet_size
  NULL,                                     -- REPLACE: actual preferred_date or NULL
  NULL,                                     -- REPLACE: actual message or NULL
  'new',                                    -- REPLACE: actual status
  '2024-01-01T00:00:00Z'                   -- REPLACE: actual created_at timestamp
)
ON CONFLICT (id) DO NOTHING;

-- NOTE: The existing Supabase auth.users account (1 record) is NOT migrated here.
-- That account has no completed organisation membership in Supabase, so it has
-- no data to preserve. The person should register fresh via Owner signup.
-- See: POST /api/auth/signup-owner
