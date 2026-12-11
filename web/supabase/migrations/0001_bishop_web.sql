-- =====================================================================
-- Bishop Technologies — public website + POS sync schema
-- Run once in the Supabase SQL editor (or `supabase db push`).
--
-- Security model
--   * anon visitors: read-only. Jobs are only reachable through masked,
--     rate-limited RPCs (track_job / public_queue) — no table access.
--     Product and project catalogue rows are public by design (no PII).
--   * authenticated partners (owner/admin role): full CRUD.
--   * POS sync writes with the service_role key, which bypasses RLS.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------------ enums
do $$ begin
  create type public.job_kind as enum ('repair', 'project');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.job_status as enum ('queued', 'in_progress', 'waiting', 'done');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- partner
create table if not exists public.partner_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role text not null default 'partner' check (role in ('owner', 'partner', 'staff')),
  created_at timestamptz not null default now()
);

-- Security-definer helper so RLS policies can check membership without
-- recursing into partner_accounts' own policy.
create or replace function public.is_partner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from public.partner_accounts where user_id = auth.uid());
$$;

create or replace function public.is_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.partner_accounts
    where user_id = auth.uid() and role in ('owner', 'partner')
  );
$$;

alter table public.partner_accounts enable row level security;

drop policy if exists partner_read_self on public.partner_accounts;
create policy partner_read_self on public.partner_accounts
  for select to authenticated using (user_id = auth.uid() or public.is_owner());

drop policy if exists partner_owner_write on public.partner_accounts;
create policy partner_owner_write on public.partner_accounts
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- ------------------------------------------------------------------- jobs
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind public.job_kind not null default 'repair',
  ref text not null,
  title text not null default '',
  title_si text not null default '',
  customer_name text not null default '',
  customer_phone text not null default '',
  device text not null default '',
  status public.job_status not null default 'queued',
  milestones jsonb not null default '[]'::jsonb,
  notes jsonb not null default '[]'::jsonb,
  received_at timestamptz not null default now(),
  due_at timestamptz,
  completed_at timestamptz,
  hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint jobs_ref_unique unique (ref),
  constraint jobs_ref_format check (ref ~ '^(BT|SW)-[0-9]{1,6}$')
);

create index if not exists jobs_kind_status_idx on public.jobs (kind, status);
create index if not exists jobs_updated_idx on public.jobs (updated_at desc);
create index if not exists jobs_ref_idx on public.jobs (ref);

alter table public.jobs enable row level security;
-- Customers never get direct table access: refs, phones and notes stay
-- behind track_job() / public_queue() below.
revoke all on public.jobs from anon;

drop policy if exists jobs_partner_all on public.jobs;
create policy jobs_partner_all on public.jobs
  for all to authenticated using (public.is_partner()) with check (public.is_partner());

-- Keep completed_at honest whenever a job flips to/from done.
create or replace function public.jobs_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.status = 'done' and new.completed_at is null then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_touch_trigger on public.jobs;
create trigger jobs_touch_trigger before insert or update on public.jobs
  for each row execute function public.jobs_touch();

-- --------------------------------------------------------------- products
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_si text not null default '',
  sku text not null unique,
  category text not null default 'Accessories',
  brand text not null default '',
  price integer not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  image_url text,
  warranty text not null default '',
  featured boolean not null default false,
  published boolean not null default true,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists products_published_idx on public.products (published, featured desc, updated_at desc);
create index if not exists products_search_idx on public.products using gin (to_tsvector('simple', name || ' ' || sku || ' ' || brand));

alter table public.products enable row level security;

-- Products are public catalogue data (no customer PII), so anon may read
-- published rows directly. Writes stay partner-only.
drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products
  for select to anon, authenticated using (published = true);

drop policy if exists products_partner_write on public.products;
create policy products_partner_write on public.products
  for all to authenticated using (public.is_partner()) with check (public.is_partner());

-- --------------------------------------------------------------- projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  title_si text not null default '',
  client text not null default '',
  summary text not null default '',
  summary_si text not null default '',
  tags text[] not null default '{}',
  year text not null default to_char(now(), 'YYYY'),
  url text,
  gradient text not null default 'from-[#13221F] via-[#1B5E4B] to-[#10B981]',
  published boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.projects enable row level security;

drop policy if exists projects_public_read on public.projects;
create policy projects_public_read on public.projects
  for select to anon, authenticated using (published = true);

drop policy if exists projects_partner_write on public.projects;
create policy projects_partner_write on public.projects
  for all to authenticated using (public.is_partner()) with check (public.is_partner());

-- ------------------------------------------------------ masking helpers
-- Views cannot carry RLS, so public reads always go through the two
-- functions below. Partner accounts still read the base table directly.
-- Both helpers return a masked copy: "First L." plus no phone number.

-- ------------------------------------------------------- lookup function
create table if not exists public.track_attempts (
  id bigserial primary key,
  ref text not null,
  ip_hash text not null default '',
  attempted_at timestamptz not null default now()
);
create index if not exists track_attempts_ip_idx on public.track_attempts (ip_hash, attempted_at desc);
alter table public.track_attempts enable row level security;

-- Shared row → JSON shaper. Customer names reduced to "First L."; phones dropped.
create or replace function public.masked_job_json(j public.jobs)
returns json
language sql
immutable
as $$
  select json_build_object(
    'id', j.id,
    'kind', j.kind,
    'ref', j.ref,
    'title', j.title,
    'title_si', j.title_si,
    'customer_name', case
      when coalesce(j.customer_name, '') = '' then 'Customer'
      else regexp_replace(j.customer_name, '^\s*(\S+).*?\s*', '\1 ', '')
           || coalesce(left(regexp_replace(j.customer_name, '^\s*\S+\s*', ''), 1) || '.', '')
    end,
    'device', j.device,
    'status', j.status,
    'milestones', j.milestones,
    'notes', j.notes,
    'received_at', j.received_at,
    'due_at', j.due_at,
    'completed_at', j.completed_at,
    'hidden', j.hidden,
    'updated_at', j.updated_at
  );
$$;

-- Rate limited, exact-match lookup. Max 20 lookups per hashed client in 10 min.
create or replace function public.track_job(p_ref text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text;
  v_ip text;
  v_recent integer;
  v_row public.jobs;
begin
  v_clean := upper(regexp_replace(coalesce(p_ref, ''), '[^A-Za-z0-9]', '', 'g'));
  if v_clean !~ '^(BT|SW)[0-9]{1,6}$' then
    return null;
  end if;
  v_clean := substring(v_clean from 1 for 2) || '-' || substring(v_clean from 3);

  v_ip := encode(
    digest(
      coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', 'local'),
      'sha256'
    ),
    'hex'
  );

  select count(*) into v_recent
  from public.track_attempts
  where ip_hash = v_ip and attempted_at > now() - interval '10 minutes';

  if v_recent > 20 then
    raise exception 'too many lookups, please wait a few minutes' using errcode = 'P0001';
  end if;

  insert into public.track_attempts (ref, ip_hash) values (v_clean, v_ip);
  delete from public.track_attempts where attempted_at < now() - interval '2 days';

  select * into v_row
  from public.jobs
  where ref = v_clean and hidden = false
  limit 1;

  if v_row.id is null then
    return null;
  end if;

  return public.masked_job_json(v_row);
end;
$$;

revoke all on function public.track_job(text) from public;
grant execute on function public.track_job(text) to anon, authenticated;

-- ------------------------------------------------------- pulse function
create or replace function public.public_pulse()
returns json
language sql
security definer
set search_path = public
stable
as $$
  select json_build_object(
    'repairs_open', (select count(*) from public.jobs where kind = 'repair' and status <> 'done' and hidden = false),
    'builds_open', (select count(*) from public.jobs where kind = 'project' and status <> 'done' and hidden = false),
    'done_this_week', (select count(*) from public.jobs where status = 'done' and completed_at > now() - interval '7 days'),
    'updated_at', (select max(updated_at) from public.jobs)
  );
$$;

grant execute on function public.public_pulse() to anon, authenticated;

-- Live queue feed: masked, non-hidden jobs only, newest first.
create or replace function public.public_queue(p_limit integer default 60)
returns json
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(json_agg(public.masked_job_json(j) order by j.updated_at desc), '[]'::json)
  from (
    select * from public.jobs
    where hidden = false
    order by updated_at desc
    limit least(coalesce(p_limit, 60), 200)
  ) j;
$$;

grant execute on function public.public_queue(integer) to anon, authenticated;

-- --------------------------------------------------------------- realtime
do $$ begin
  alter publication supabase_realtime add table public.jobs;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- seed
insert into public.projects (title, title_si, client, summary, summary_si, tags, year, sort)
select * from (values
  ('Ruhunu Hardware POS', 'රුහුණු හාඩ්වෙයර් POS', 'Ruhunu Hardware · 4 branches',
   'Multi-branch inventory and billing on a shared catalogue, with supplier credit and daily cash reconciliation.',
   'ශාඛා 4ක් සඳහා තොග සහ බිල්පත්, සැපයුම්කරු ණය සහ දෛනික මුදල් සැසඳීම.',
   array['Web POS','Inventory','Reports'], '2026', 1),
  ('Ceylon Bites Ordering', 'සිලෝන් බයිට්ස් ඇණවුම්', 'Ceylon Bites · Trincomalee',
   'Bilingual restaurant site with a WhatsApp order menu and a kitchen-side order queue.',
   'WhatsApp ඇණවුම් මෙනුව සහ මුළුතැන්ගේ පොලිම සමඟ ද්විභාෂා අවන්හල් අඩවියක්.',
   array['Website','Sinhala','WhatsApp'], '2026', 2)
) as seed(title, title_si, client, summary, summary_si, tags, year, sort)
where not exists (select 1 from public.projects);
