-- Manatec Mobility FMS — Complete Supabase PostgreSQL Schema, Indexes, RPCs & RLS
-- Hierarchy strictly enforced in DB: Owner (3) -> Manager (2) -> Employee (1)
-- Safe to run in Supabase SQL Editor on a fresh project.

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type public.app_role as enum ('owner', 'manager', 'employee');
  end if;
end $$;

-- 1. Core tables
create table if not exists public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 2),
  slug text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  role public.app_role not null,
  full_name text not null check (char_length(trim(full_name)) >= 2),
  phone text,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, organisation_id)
);

create table if not exists public.role_invites (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  code text not null unique default encode(gen_random_bytes(8), 'hex'),
  role public.app_role not null check (role <> 'owner'),
  email text,
  created_by uuid not null references auth.users(id) on delete cascade,
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  registration_number text not null unique,
  vehicle_type text,
  assigned_employee_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tyre_readings (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  position text not null,
  pressure_psi numeric(6, 2) not null check (pressure_psi >= 0 and pressure_psi <= 300),
  temperature_c numeric(5, 2) not null check (temperature_c >= -40 and temperature_c <= 200),
  recorded_at timestamptz not null default now()
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  severity text not null check (severity in ('OK', 'WARN', 'BAD')),
  message text not null,
  acknowledged boolean not null default false,
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.geofences (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  boundary_geojson jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.manager_contacts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text not null,
  email text not null check (position('@' in email) > 1),
  send_notification boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.contact_inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 2),
  email text not null check (position('@' in email) > 1),
  subject text,
  message text not null check (char_length(trim(message)) >= 4),
  created_at timestamptz not null default now()
);

create table if not exists public.demo_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 2),
  company text,
  email text not null check (position('@' in email) > 1),
  phone text not null check (char_length(trim(phone)) >= 6),
  fleet_size text not null default '10–50 vehicles',
  preferred_date date,
  message text,
  status text not null default 'new' check (status in ('new', 'contacted', 'scheduled', 'closed')),
  created_at timestamptz not null default now()
);

-- 2. Indexes for performance
create index if not exists idx_memberships_user on public.memberships(user_id);
create index if not exists idx_memberships_org on public.memberships(organisation_id);
create index if not exists idx_role_invites_code on public.role_invites(code);
create index if not exists idx_vehicles_org on public.vehicles(organisation_id);
create index if not exists idx_tyre_readings_vehicle_time on public.tyre_readings(vehicle_id, recorded_at desc);
create index if not exists idx_alerts_vehicle_time on public.alerts(vehicle_id, created_at desc);
create index if not exists idx_manager_contacts_org on public.manager_contacts(organisation_id);
create index if not exists idx_contact_inquiries_created on public.contact_inquiries(created_at desc);
create index if not exists idx_demo_requests_created on public.demo_requests(created_at desc);

-- 3. updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_orgs_updated_at on public.organisations;
create trigger trg_orgs_updated_at before update on public.organisations
  for each row execute function public.set_updated_at();

drop trigger if exists trg_memberships_updated_at on public.memberships;
create trigger trg_memberships_updated_at before update on public.memberships
  for each row execute function public.set_updated_at();

drop trigger if exists trg_vehicles_updated_at on public.vehicles;
create trigger trg_vehicles_updated_at before update on public.vehicles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_geofences_updated_at on public.geofences;
create trigger trg_geofences_updated_at before update on public.geofences
  for each row execute function public.set_updated_at();

-- 4. Role rank helpers (Owner=3 > Manager=2 > Employee=1)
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

-- 5. Secure RPCs for onboarding (prevents client-side role self-escalation)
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

-- 6. Enable Row Level Security on EVERY table
alter table public.organisations enable row level security;
alter table public.memberships enable row level security;
alter table public.role_invites enable row level security;
alter table public.vehicles enable row level security;
alter table public.tyre_readings enable row level security;
alter table public.alerts enable row level security;
alter table public.geofences enable row level security;
alter table public.manager_contacts enable row level security;
alter table public.contact_inquiries enable row level security;
alter table public.demo_requests enable row level security;

-- Drop & recreate policies idempotently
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

-- Public lead forms: anonymous INSERT allowed; only Owner can SELECT
drop policy if exists contact_inquiries_insert on public.contact_inquiries;
drop policy if exists contact_inquiries_owner_read on public.contact_inquiries;
create policy contact_inquiries_insert on public.contact_inquiries for insert with check (true);
create policy contact_inquiries_owner_read on public.contact_inquiries for select using (
  exists (select 1 from public.memberships where user_id = auth.uid() and role = 'owner')
);

drop policy if exists demo_requests_insert on public.demo_requests;
drop policy if exists demo_requests_owner_read on public.demo_requests;
create policy demo_requests_insert on public.demo_requests for insert with check (true);
create policy demo_requests_owner_read on public.demo_requests for select using (
  exists (select 1 from public.memberships where user_id = auth.uid() and role = 'owner')
);
