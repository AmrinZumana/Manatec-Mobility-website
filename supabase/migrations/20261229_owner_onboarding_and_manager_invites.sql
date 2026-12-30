-- ============================================================================
-- Manatec Mobility FMS — Secure Hashed-Token Manager Invitations & Onboarding
-- Target: Supabase PostgreSQL (apply in Supabase SQL Editor)
-- Roles preserved: owner (3) > manager (2) > employee (1)
-- Safe & non-destructive: preserves existing data, tables, and RLS policies.
-- ============================================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- 1. Ensure role_invites has token_hash (SHA-256 hex) and revoked_at (no plaintext storage)
alter table public.role_invites
  add column if not exists token_hash text,
  add column if not exists revoked_at timestamptz;

-- Backfill any legacy plaintext `code` rows into SHA-256 `token_hash` before dropping `code`
do $$
declare
  v_dup_count int;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'role_invites'
      and column_name = 'code'
  ) then
    update public.role_invites
    set token_hash = encode(extensions.digest(code, 'sha256'), 'hex')
    where token_hash is null and code is not null;

    -- Fail loudly instead of silently inventing/discarding rows if unexpected nulls remain
    if exists (select 1 from public.role_invites where token_hash is null) then
      raise exception 'Migration aborted: role_invites contains rows with both code and token_hash NULL. Inspect before proceeding.';
    end if;

    -- Check for duplicate token_hash values before adding UNIQUE constraint
    select count(*) into v_dup_count
    from (
      select token_hash
      from public.role_invites
      group by token_hash
      having count(*) > 1
    ) d;

    if v_dup_count > 0 then
      raise exception 'Migration aborted: % duplicate token_hash value(s) detected in role_invites. Resolve duplicates before adding unique constraint.', v_dup_count;
    end if;

    drop index if exists public.idx_role_invites_code;
    alter table public.role_invites drop column code;
  else
    if exists (select 1 from public.role_invites where token_hash is null) then
      raise exception 'Migration aborted: role_invites contains rows with NULL token_hash. Inspect before proceeding.';
    end if;

    select count(*) into v_dup_count
    from (
      select token_hash
      from public.role_invites
      group by token_hash
      having count(*) > 1
    ) d;

    if v_dup_count > 0 then
      raise exception 'Migration aborted: % duplicate token_hash value(s) detected in role_invites. Resolve duplicates before adding unique constraint.', v_dup_count;
    end if;
  end if;
end $$;

alter table public.role_invites
  alter column token_hash set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.role_invites'::regclass
      and conname = 'role_invites_token_hash_key'
  ) then
    alter table public.role_invites
      add constraint role_invites_token_hash_key unique (token_hash);
  end if;
end $$;

-- Safely mark already-expired unused invitations as revoked before partial unique index creation
update public.role_invites
set revoked_at = now()
where used_at is null
  and revoked_at is null
  and expires_at <= now();

-- 2. Unique indexes for duplicate prevention (fail loudly if legacy duplicates exist)
create unique index if not exists uq_manager_contacts_org_email
  on public.manager_contacts (organisation_id, lower(email));

drop index if exists public.uq_role_invites_active_org_email;
create unique index uq_role_invites_active_org_email
  on public.role_invites (organisation_id, lower(email))
  where used_at is null and revoked_at is null and email is not null;

create index if not exists idx_role_invites_token_hash
  on public.role_invites (token_hash)
  where used_at is null and revoked_at is null;

-- 3. Idempotent, concurrency-safe Owner onboarding (requires confirmed email)
create or replace function public.onboard_owner_org(
  p_org_name text,
  p_full_name text,
  p_phone text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email_confirmed_at timestamptz;
  v_existing_org uuid;
  v_existing_role public.app_role;
  v_org_id uuid;
  v_slug text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Serialize concurrent onboarding requests for the same user within this transaction
  perform pg_advisory_xact_lock(hashtextextended('onboard_owner:' || v_uid::text, 0));

  select email_confirmed_at into v_email_confirmed_at
  from auth.users
  where id = v_uid;

  if v_email_confirmed_at is null then
    raise exception 'Email confirmation required before creating an organisation';
  end if;

  select organisation_id, role
    into v_existing_org, v_existing_role
  from public.memberships
  where user_id = v_uid
  limit 1;

  if found then
    if v_existing_role = 'owner' then
      return v_existing_org;
    end if;
    raise exception 'User already belongs to an organisation';
  end if;

  if char_length(trim(coalesce(p_org_name, ''))) < 2 then
    raise exception 'Organisation name must be at least 2 characters';
  end if;

  if char_length(trim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Full name must be at least 2 characters';
  end if;

  v_slug := regexp_replace(lower(trim(p_org_name)), '[^a-z0-9]+', '-', 'g')
            || '-' || substr(gen_random_uuid()::text, 1, 6);

  insert into public.organisations (name, slug, created_by)
  values (trim(p_org_name), v_slug, v_uid)
  returning id into v_org_id;

  insert into public.memberships (user_id, organisation_id, role, full_name, phone)
  values (v_uid, v_org_id, 'owner', trim(p_full_name), nullif(trim(coalesce(p_phone, '')), ''));

  return v_org_id;
end;
$$;

-- 4. Concurrency-safe, Owner-only Manager invitation creation
--    Reuses an existing valid invite unless p_rotate = true.
--    Stores ONLY the SHA-256 hash of a 32-byte random token.
drop function if exists public.create_manager_invite(uuid, text);
create or replace function public.create_manager_invite(
  p_organisation_id uuid,
  p_email text,
  p_rotate boolean default false
)
returns table (
  invite_id uuid,
  token text,
  expires_at timestamptz,
  already_exists boolean
)
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email_confirmed_at timestamptz;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_existing record;
  v_raw_token text;
  v_hash text;
  v_expires timestamptz := now() + interval '7 days';
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select email_confirmed_at into v_email_confirmed_at
  from auth.users
  where id = v_uid;

  if v_email_confirmed_at is null then
    raise exception 'Email confirmation required before inviting Managers';
  end if;

  if not public.has_min_role(p_organisation_id, 'owner') then
    raise exception 'Only the organisation Owner may invite Managers';
  end if;

  if position('@' in v_email) <= 1 then
    raise exception 'Valid manager email is required';
  end if;

  -- Serialize concurrent invite creation for the same org + email
  perform pg_advisory_xact_lock(
    hashtextextended('manager_invite:' || p_organisation_id::text || ':' || v_email, 0)
  );

  -- Revoke any already-expired unused invite so partial unique index stays clean
  update public.role_invites
  set revoked_at = now()
  where organisation_id = p_organisation_id
    and lower(email) = v_email
    and used_at is null
    and revoked_at is null
    and expires_at <= now();

  -- Reuse existing valid unexpired invitation unless caller explicitly requests rotation
  select i.id, i.expires_at
    into v_existing
  from public.role_invites i
  where i.organisation_id = p_organisation_id
    and lower(i.email) = v_email
    and i.role = 'manager'
    and i.used_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  limit 1;

  if found and not coalesce(p_rotate, false) then
    -- Plaintext token cannot be recovered because only SHA-256 hash is stored
    return query select v_existing.id, null::text, v_existing.expires_at, true;
    return;
  end if;

  -- Deliberate rotation / explicit resend: atomically revoke all previous active tokens for this org + email
  if found and coalesce(p_rotate, false) then
    update public.role_invites
    set revoked_at = now()
    where organisation_id = p_organisation_id
      and lower(email) = v_email
      and role = 'manager'
      and used_at is null
      and revoked_at is null;
  end if;

  -- Generate cryptographically secure 32-byte random token; store ONLY SHA-256 hash
  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');

  insert into public.role_invites (organisation_id, token_hash, role, email, created_by, expires_at)
  values (p_organisation_id, v_hash, 'manager', v_email, v_uid, v_expires)
  returning id into v_id;

  return query select v_id, v_raw_token, v_expires, false;
end;
$$;

-- 5. Read-only invitation verification (requires confirmed email, never exposes token_hash)
create or replace function public.verify_role_invite(
  p_token text
)
returns table (
  valid boolean,
  organisation_name text,
  role public.app_role,
  expires_at timestamptz
)
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email_confirmed_at timestamptz;
  v_hash text := encode(extensions.digest(trim(coalesce(p_token, '')), 'sha256'), 'hex');
  v_user_email text;
  v_row record;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select lower(email), email_confirmed_at
    into v_user_email, v_email_confirmed_at
  from auth.users
  where id = v_uid;

  if v_email_confirmed_at is null then
    return query select false, null::text, null::public.app_role, null::timestamptz;
    return;
  end if;

  select i.role, i.email, i.expires_at, o.name as org_name
    into v_row
  from public.role_invites i
  join public.organisations o on o.id = i.organisation_id
  where i.token_hash = v_hash
    and i.used_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  limit 1;

  if not found then
    return query select false, null::text, null::public.app_role, null::timestamptz;
    return;
  end if;

  if v_row.email is not null and lower(v_row.email) <> coalesce(v_user_email, '') then
    return query select false, null::text, null::public.app_role, null::timestamptz;
    return;
  end if;

  return query select true, v_row.org_name, v_row.role, v_row.expires_at;
end;
$$;

-- 6. Concurrency-safe, single-use, email-matched invite redemption
drop function if exists public.accept_role_invite(text, text, text);
create or replace function public.accept_role_invite(
  p_token text,
  p_full_name text,
  p_phone text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email_confirmed_at timestamptz;
  v_user_email text;
  v_hash text := encode(extensions.digest(trim(coalesce(p_token, '')), 'sha256'), 'hex');
  v_invite public.role_invites%rowtype;
  v_existing_role public.app_role;
  v_full_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select lower(email), email_confirmed_at
    into v_user_email, v_email_confirmed_at
  from auth.users
  where id = v_uid;

  if v_email_confirmed_at is null then
    raise exception 'Email confirmation required before accepting an invitation';
  end if;

  -- Lock the invitation row by token_hash to prevent concurrent redemption races
  select * into v_invite
  from public.role_invites
  where token_hash = v_hash
  for update;

  if not found then
    raise exception 'Invalid invitation token';
  end if;

  if v_invite.revoked_at is not null then
    raise exception 'This invitation has been revoked';
  end if;

  if v_invite.email is not null and lower(v_invite.email) <> coalesce(v_user_email, '') then
    raise exception 'This invitation was issued for a different email address';
  end if;

  -- Check for an existing membership in the same organisation
  select role into v_existing_role
  from public.memberships
  where user_id = v_uid
    and organisation_id = v_invite.organisation_id
  limit 1;

  -- Truly idempotent retry for the exact same user who already redeemed this token
  if v_invite.used_at is not null then
    if v_invite.used_by = v_uid and found and v_existing_role = v_invite.role then
      return v_invite.organisation_id;
    end if;
    raise exception 'This invitation has already been used';
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'This invitation has expired';
  end if;

  if found then
    if v_existing_role <> v_invite.role then
      -- Reject without consuming the invitation
      raise exception 'User already belongs to this organisation with a different role';
    end if;
    -- Same role: safe idempotent completion; mark invitation used
    update public.role_invites
    set used_by = v_uid, used_at = now()
    where id = v_invite.id;

    return v_invite.organisation_id;
  end if;

  -- Create membership first; only mark invite used after insert succeeds
  v_full_name := coalesce(nullif(trim(p_full_name), ''), v_user_email);
  if char_length(coalesce(v_full_name, '')) < 2 then
    raise exception 'Full name must be at least 2 characters';
  end if;

  insert into public.memberships (user_id, organisation_id, role, full_name, phone, invited_by)
  values (
    v_uid,
    v_invite.organisation_id,
    v_invite.role,
    v_full_name,
    nullif(trim(coalesce(p_phone, '')), ''),
    v_invite.created_by
  );

  update public.role_invites
  set used_by = v_uid, used_at = now()
  where id = v_invite.id;

  return v_invite.organisation_id;
end;
$$;

-- 7. Strict function execution privileges (revoke PUBLIC & anon; grant authenticated only)
revoke all on function public.onboard_owner_org(text, text, text) from public, anon;
revoke all on function public.create_manager_invite(uuid, text, boolean) from public, anon;
revoke all on function public.verify_role_invite(text) from public, anon;
revoke all on function public.accept_role_invite(text, text, text) from public, anon;

grant execute on function public.onboard_owner_org(text, text, text) to authenticated;
grant execute on function public.create_manager_invite(uuid, text, boolean) to authenticated;
grant execute on function public.verify_role_invite(text) to authenticated;
grant execute on function public.accept_role_invite(text, text, text) to authenticated;

commit;
