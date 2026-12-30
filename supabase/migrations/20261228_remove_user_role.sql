-- ============================================================================
-- Manatec Mobility FMS — Safe Migration: Remove 'user' from public.app_role
-- Target roles: owner (3) > manager (2) > employee (1)
--
-- SAFETY GUARANTEES:
--   • Does NOT drop any tables
--   • Does NOT delete any records
--   • Migrates any existing 'user' rows in memberships & role_invites to 'employee'
--   • Preserves all foreign keys, indexes, triggers, and table relationships
--   • Runs inside a single transaction (rolls back cleanly if any error occurs)
--
-- Run the PRE-FLIGHT INSPECTION queries below first in Supabase SQL Editor!
-- ============================================================================

-- ----------------------------------------------------------------------------
-- OPTIONAL PRE-FLIGHT INSPECTION (run separately before the transaction)
-- ----------------------------------------------------------------------------
-- SELECT enumlabel, enumsortorder
-- FROM pg_enum e
-- JOIN pg_type t ON t.oid = e.enumtypid
-- JOIN pg_namespace n ON n.oid = t.typnamespace
-- WHERE n.nspname = 'public' AND t.typname = 'app_role'
-- ORDER BY enumsortorder;
--
-- SELECT role, count(*) FROM public.memberships GROUP BY role ORDER BY role;
-- SELECT role, count(*) FROM public.role_invites GROUP BY role ORDER BY role;
-- ----------------------------------------------------------------------------

begin;

do $$
declare
  v_has_user_enum boolean;
  v_migrated_memberships int := 0;
  v_migrated_invites int := 0;
  v_constraint_name text;
begin
  -- Check whether public.app_role currently contains 'user'
  select exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'app_role'
      and e.enumlabel = 'user'
  ) into v_has_user_enum;

  if not v_has_user_enum then
    raise notice 'public.app_role does not contain ''user''; skipping enum replacement and refreshing functions/policies.';
  else
    -- 1. Migrate any existing 'user' records to 'employee' (no rows deleted)
    update public.memberships
    set role = 'employee'
    where role::text = 'user';
    get diagnostics v_migrated_memberships = row_count;

    update public.role_invites
    set role = 'employee'
    where role::text = 'user';
    get diagnostics v_migrated_invites = row_count;

    raise notice 'Migrated % membership row(s) and % role_invite row(s) from ''user'' to ''employee''.',
      v_migrated_memberships, v_migrated_invites;

    -- 2. Drop RLS policies that reference app_role columns or role helper functions
    drop policy if exists orgs_select on public.organisations;
    drop policy if exists orgs_owner_write on public.organisations;
    drop policy if exists orgs_owner_delete on public.organisations;

    drop policy if exists memberships_select on public.memberships;
    drop policy if exists memberships_insert on public.memberships;
    drop policy if exists memberships_update on public.memberships;
    drop policy if exists memberships_delete on public.memberships;

    drop policy if exists role_invites_select on public.role_invites;
    drop policy if exists role_invites_insert on public.role_invites;
    drop policy if exists role_invites_delete on public.role_invites;

    drop policy if exists vehicles_select on public.vehicles;
    drop policy if exists vehicles_manage on public.vehicles;

    drop policy if exists tyre_readings_select on public.tyre_readings;

    drop policy if exists alerts_select on public.alerts;
    drop policy if exists alerts_ack on public.alerts;

    drop policy if exists geofences_select on public.geofences;
    drop policy if exists geofences_manage on public.geofences;

    drop policy if exists manager_contacts_owner_only on public.manager_contacts;

    drop policy if exists contact_inquiries_owner_read on public.contact_inquiries;
    drop policy if exists demo_requests_owner_read on public.demo_requests;

    -- 3. Drop role helper functions that depend on old public.app_role
    drop function if exists public.has_min_role(uuid, public.app_role);
    drop function if exists public.my_org_role(uuid);
    drop function if exists public.role_rank(public.app_role);

    -- 4. Drop CHECK constraint(s) on public.role_invites.role before altering column type
    for v_constraint_name in
      select c.conname
      from pg_constraint c
      join pg_class r on r.oid = c.conrelid
      join pg_namespace n on n.oid = r.relnamespace
      where n.nspname = 'public'
        and r.relname = 'role_invites'
        and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%role%'
    loop
      execute format('alter table public.role_invites drop constraint %I', v_constraint_name);
    end loop;

    -- 5. Replace public.app_role enum with exactly 3 values: owner, manager, employee
    create type public.app_role_new as enum ('owner', 'manager', 'employee');

    alter table public.memberships
      alter column role type public.app_role_new
      using (role::text::public.app_role_new);

    alter table public.role_invites
      alter column role type public.app_role_new
      using (role::text::public.app_role_new);

    drop type public.app_role;
    alter type public.app_role_new rename to app_role;

    -- 6. Restore CHECK constraint preventing owner invite creation
    alter table public.role_invites
      add constraint role_invites_no_owner_check check (role <> 'owner');
  end if;
end $$;

-- 7. Recreate role helper functions with Owner (3) > Manager (2) > Employee (1)
create or replace function public.role_rank(r public.app_role)
returns int language sql immutable as $$
  select case r
    when 'owner' then 3
    when 'manager' then 2
    when 'employee' then 1
  end;
$$;

create or replace function public.my_org_role(org_id uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.memberships
  where user_id = auth.uid() and organisation_id = org_id
  limit 1;
$$;

create or replace function public.has_min_role(org_id uuid, min_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    public.role_rank(public.my_org_role(org_id)) >= public.role_rank(min_role),
    false
  );
$$;

-- 8. Refresh onboarding & invite RPCs (ensures clean compilation against new enum)
create or replace function public.onboard_owner_org(
  p_org_name text,
  p_full_name text,
  p_phone text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_org_id uuid;
  v_slug text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if exists (select 1 from public.memberships where user_id = v_uid) then
    raise exception 'User already belongs to an organisation';
  end if;

  v_slug := regexp_replace(lower(trim(p_org_name)), '[^a-z0-9]+', '-', 'g') || '-' || substr(gen_random_uuid()::text, 1, 6);

  insert into public.organisations (name, slug, created_by)
  values (trim(p_org_name), v_slug, v_uid)
  returning id into v_org_id;

  insert into public.memberships (user_id, organisation_id, role, full_name, phone)
  values (v_uid, v_org_id, 'owner', trim(p_full_name), nullif(trim(coalesce(p_phone, '')), ''));

  return v_org_id;
end;
$$;

create or replace function public.accept_role_invite(
  p_code text,
  p_full_name text,
  p_phone text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.role_invites%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_invite
  from public.role_invites
  where code = trim(p_code)
    and used_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invalid or expired invite code';
  end if;

  insert into public.memberships (user_id, organisation_id, role, full_name, phone, invited_by)
  values (v_uid, v_invite.organisation_id, v_invite.role, trim(p_full_name), nullif(trim(coalesce(p_phone, '')), ''), v_invite.created_by)
  on conflict (user_id, organisation_id) do nothing;

  update public.role_invites
  set used_by = v_uid, used_at = now()
  where id = v_invite.id;

  return v_invite.organisation_id;
end;
$$;

-- 9. Recreate all RLS policies strictly enforcing Owner > Manager > Employee
drop policy if exists orgs_select on public.organisations;
drop policy if exists orgs_owner_write on public.organisations;
drop policy if exists orgs_owner_delete on public.organisations;
create policy orgs_select on public.organisations for select using (public.has_min_role(id, 'employee'));
create policy orgs_owner_write on public.organisations for update using (public.has_min_role(id, 'owner'));
create policy orgs_owner_delete on public.organisations for delete using (public.has_min_role(id, 'owner'));

drop policy if exists memberships_select on public.memberships;
drop policy if exists memberships_insert on public.memberships;
drop policy if exists memberships_update on public.memberships;
drop policy if exists memberships_delete on public.memberships;
create policy memberships_select on public.memberships for select using (
  user_id = auth.uid()
  or public.role_rank(public.my_org_role(organisation_id)) >= public.role_rank(role)
);
create policy memberships_insert on public.memberships for insert with check (
  public.role_rank(public.my_org_role(organisation_id)) > public.role_rank(role)
);
create policy memberships_update on public.memberships for update using (
  public.role_rank(public.my_org_role(organisation_id)) > public.role_rank(role)
);
create policy memberships_delete on public.memberships for delete using (
  public.role_rank(public.my_org_role(organisation_id)) > public.role_rank(role)
);

drop policy if exists role_invites_select on public.role_invites;
drop policy if exists role_invites_insert on public.role_invites;
drop policy if exists role_invites_delete on public.role_invites;
create policy role_invites_select on public.role_invites for select using (
  public.role_rank(public.my_org_role(organisation_id)) > public.role_rank(role)
);
create policy role_invites_insert on public.role_invites for insert with check (
  public.role_rank(public.my_org_role(organisation_id)) > public.role_rank(role)
  and created_by = auth.uid()
);
create policy role_invites_delete on public.role_invites for delete using (
  public.role_rank(public.my_org_role(organisation_id)) > public.role_rank(role)
);

drop policy if exists vehicles_select on public.vehicles;
drop policy if exists vehicles_manage on public.vehicles;
create policy vehicles_select on public.vehicles for select using (
  public.has_min_role(organisation_id, 'manager')
  or assigned_employee_id = auth.uid()
  or public.has_min_role(organisation_id, 'employee')
);
create policy vehicles_manage on public.vehicles for all
  using (public.has_min_role(organisation_id, 'manager'))
  with check (public.has_min_role(organisation_id, 'manager'));

drop policy if exists tyre_readings_select on public.tyre_readings;
create policy tyre_readings_select on public.tyre_readings for select using (
  exists (
    select 1 from public.vehicles v
    where v.id = tyre_readings.vehicle_id and public.has_min_role(v.organisation_id, 'employee')
  )
);

drop policy if exists alerts_select on public.alerts;
drop policy if exists alerts_ack on public.alerts;
create policy alerts_select on public.alerts for select using (
  exists (
    select 1 from public.vehicles v
    where v.id = alerts.vehicle_id and public.has_min_role(v.organisation_id, 'employee')
  )
);
create policy alerts_ack on public.alerts for update using (
  exists (
    select 1 from public.vehicles v
    where v.id = alerts.vehicle_id and public.has_min_role(v.organisation_id, 'employee')
  )
);

drop policy if exists geofences_select on public.geofences;
drop policy if exists geofences_manage on public.geofences;
create policy geofences_select on public.geofences for select using (public.has_min_role(organisation_id, 'employee'));
create policy geofences_manage on public.geofences for all
  using (public.has_min_role(organisation_id, 'manager'))
  with check (public.has_min_role(organisation_id, 'manager'));

drop policy if exists manager_contacts_owner_only on public.manager_contacts;
create policy manager_contacts_owner_only on public.manager_contacts for all
  using (public.has_min_role(organisation_id, 'owner'))
  with check (public.has_min_role(organisation_id, 'owner'));

drop policy if exists contact_inquiries_owner_read on public.contact_inquiries;
create policy contact_inquiries_owner_read on public.contact_inquiries for select using (
  exists (select 1 from public.memberships where user_id = auth.uid() and role = 'owner')
);

drop policy if exists demo_requests_owner_read on public.demo_requests;
create policy demo_requests_owner_read on public.demo_requests for select using (
  exists (select 1 from public.memberships where user_id = auth.uid() and role = 'owner')
);

commit;

-- ----------------------------------------------------------------------------
-- POST-MIGRATION VERIFICATION (run after commit)
-- ----------------------------------------------------------------------------
-- SELECT enumlabel, enumsortorder
-- FROM pg_enum e
-- JOIN pg_type t ON t.oid = e.enumtypid
-- JOIN pg_namespace n ON n.oid = t.typnamespace
-- WHERE n.nspname = 'public' AND t.typname = 'app_role'
-- ORDER BY enumsortorder;
--
-- SELECT role, public.role_rank(role) AS rank
-- FROM unnest(enum_range(NULL::public.app_role)) AS role;
-- ----------------------------------------------------------------------------
