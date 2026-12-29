-- Send Eazy portal: tables, access rules and audit log.
-- Every table has row level security. The browser only ever uses the public
-- key, so these rules are what keeps one partner's records from another.

create schema if not exists app;
revoke all on schema app from public;

-- Tables ---------------------------------------------------------------

create sequence public.partner_code_seq start 1001;
create sequence public.request_ref_seq start 1001;
create sequence public.shipment_ref_seq start 1001;
create sequence public.document_ref_seq start 1001;
create sequence public.invoice_no_seq start 90000001;
create sequence public.project_ref_seq start 101;

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'SEL-GY-' || nextval('public.partner_code_seq'),
  company text not null check (length(company) between 1 and 200),
  industry text check (length(industry) <= 100),
  tin text check (length(tin) <= 50),
  focus text check (length(focus) <= 100),
  contact_name text not null check (length(contact_name) between 1 and 200),
  email text not null,
  phone text check (length(phone) <= 50),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role text not null check (role in ('partner', 'exec_admin', 'us_procurement', 'gy_customs')),
  partner_id uuid references public.partners (id),
  created_at timestamptz not null default now(),
  check ((role = 'partner') = (partner_id is not null))
);

-- People listed here become staff the first time they sign in.
create table public.staff_invites (
  email text primary key check (email = lower(email) and email like '%_@_%'),
  role text not null check (role in ('exec_admin', 'us_procurement', 'gy_customs')),
  created_at timestamptz not null default now()
);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default 'REQ-' || nextval('public.request_ref_seq'),
  partner_id uuid references public.partners (id),
  client_name text check (length(client_name) <= 200),
  pillar text not null check (pillar in ('Global Supply Chain', 'US B2B Wholesale', 'Innovation Asset')),
  manufacturer text not null check (length(manufacturer) <= 300),
  specs text not null check (length(specs) between 1 and 5000),
  urgency text not null default 'Standard Pipeline' check (urgency in ('Standard Pipeline', 'Priority / Critical')),
  target_date text check (length(target_date) <= 100),
  status text not null default 'New Lead'
    check (status in ('New Lead', 'Sourcing', 'Quoted', 'Ordered', 'Fulfilled', 'Closed')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (partner_id is not null or client_name is not null)
);

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default 'SEL-' || nextval('public.shipment_ref_seq'),
  partner_id uuid not null references public.partners (id),
  division text not null,
  title text not null,
  origin text not null,
  carrier text,
  eta text,
  status text not null default 'Preparing'
    check (status in ('Preparing', 'In Transit', 'Customs Clearing', 'Delivered')),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 8),
  current_step int not null default 0 check (current_step >= 0),
  created_at timestamptz not null default now(),
  check (current_step <= jsonb_array_length(steps))
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default 'DOC-' || nextval('public.document_ref_seq'),
  partner_id uuid not null references public.partners (id),
  consignment_ref text not null check (length(consignment_ref) <= 50),
  category text not null check (length(category) <= 100),
  file_name text check (length(file_name) <= 300),
  storage_path text unique,
  notes text check (length(notes) <= 1000),
  status text not null default 'Under Broker Review'
    check (status in ('Action Required', 'Under Broker Review', 'GRA Verified')),
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (storage_path is null or starts_with(storage_path, partner_id::text || '/')),
  -- Only a missing-document reminder may have no file.
  check (storage_path is not null or status = 'Action Required')
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  quote_no text not null unique default 'SEL' || nextval('public.invoice_no_seq'),
  partner_id uuid references public.partners (id),
  issued_on date not null default (now() at time zone 'America/Guyana')::date,
  billed_to_name text not null,
  billed_to_code text,
  billed_to_email text,
  vendor text not null,
  eta text,
  exchange_rate numeric(12, 4) not null check (exchange_rate > 0),
  us_shipping_usd numeric(14, 2) not null default 0 check (us_shipping_usd >= 0),
  freight_gyd numeric(14, 2) not null default 0 check (freight_gyd >= 0),
  insurance_gyd numeric(14, 2) not null default 0 check (insurance_gyd >= 0),
  arlf_gyd numeric(14, 2) not null default 0 check (arlf_gyd >= 0),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  status text not null default 'Issued / Pending Payment'
    check (status in ('Issued / Pending Payment', 'Paid / Approved', 'Void')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  origin text not null,
  cargo text not null,
  frequency text not null,
  lead_time text not null,
  status text not null default 'Operational' check (status in ('Operational', 'Allocation Open', 'Port Delay')),
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default 'PRJ-' || nextval('public.project_ref_seq'),
  name text not null,
  client text not null,
  category text not null,
  milestone text not null,
  status text not null default 'Planning' check (status in ('Planning', 'In Transit', 'Clearing', 'Deployed')),
  created_at timestamptz not null default now()
);

create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  company text not null check (length(company) between 1 and 200),
  email text not null check (length(email) between 3 and 320),
  division text check (length(division) <= 200),
  notes text check (length(notes) <= 5000),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_email text,
  actor_role text,
  action text not null
);

create index on public.requests (partner_id);
create index on public.shipments (partner_id);
create index on public.documents (partner_id);
create index on public.invoices (partner_id);

-- Who is asking? ---------------------------------------------------------

create function app.staff_role() returns text
language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = (select auth.uid()) and role <> 'partner' $$;

create function app.is_staff() returns boolean
language sql stable security definer set search_path = '' as
$$ select app.staff_role() is not null $$;

create function app.has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(app.staff_role() = any (roles), false) $$;

-- Only an approved partner gets an id here, so pending applicants see nothing.
create function app.partner_id() returns uuid
language sql stable security definer set search_path = '' as
$$
  select p.id from public.profiles pr
  join public.partners p on p.id = pr.partner_id
  where pr.id = (select auth.uid()) and p.status = 'approved'
$$;

revoke all on all functions in schema app from public;
grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

-- Access rules -------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on all sequences in schema public to authenticated;

alter table public.partners enable row level security;
alter table public.profiles enable row level security;
alter table public.staff_invites enable row level security;
alter table public.requests enable row level security;
alter table public.shipments enable row level security;
alter table public.documents enable row level security;
alter table public.invoices enable row level security;
alter table public.pipelines enable row level security;
alter table public.projects enable row level security;
alter table public.inquiries enable row level security;
alter table public.audit_log enable row level security;

grant select, update (status) on public.partners to authenticated;
create policy "own company or staff" on public.partners for select to authenticated
  using ((select app.is_staff()) or id = (select partner_id from public.profiles where id = (select auth.uid())));
create policy "admin decides applications" on public.partners for update to authenticated
  using ((select app.has_role('exec_admin'))) with check ((select app.has_role('exec_admin')));

grant select, delete on public.profiles to authenticated;
create policy "own profile or admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select app.has_role('exec_admin')));
create policy "admin removes other staff" on public.profiles for delete to authenticated
  using ((select app.has_role('exec_admin')) and role <> 'partner' and id <> (select auth.uid()));

grant select, insert, delete on public.staff_invites to authenticated;
create policy "admin manages staff" on public.staff_invites for all to authenticated
  using ((select app.has_role('exec_admin'))) with check ((select app.has_role('exec_admin')));

grant select, insert (partner_id, client_name, pillar, manufacturer, specs, urgency, target_date), update (status)
  on public.requests to authenticated;
create policy "own requests or staff" on public.requests for select to authenticated
  using ((select app.is_staff()) or partner_id = (select app.partner_id()));
create policy "submit requests" on public.requests for insert to authenticated
  with check ((select app.is_staff()) or (partner_id = (select app.partner_id()) and client_name is null));
create policy "triage requests" on public.requests for update to authenticated
  using ((select app.has_role('exec_admin', 'us_procurement')))
  with check ((select app.has_role('exec_admin', 'us_procurement')));

grant select, insert (partner_id, division, title, origin, carrier, eta, status, steps),
  update (status, current_step, eta, carrier) on public.shipments to authenticated;
create policy "own shipments or staff" on public.shipments for select to authenticated
  using ((select app.is_staff()) or partner_id = (select app.partner_id()));
create policy "staff add shipments" on public.shipments for insert to authenticated
  with check ((select app.is_staff()));
create policy "staff update shipments" on public.shipments for update to authenticated
  using ((select app.is_staff())) with check ((select app.is_staff()));

grant select, insert (partner_id, consignment_ref, category, file_name, storage_path, notes, status), update (status)
  on public.documents to authenticated;
create policy "own documents or staff" on public.documents for select to authenticated
  using ((select app.is_staff()) or partner_id = (select app.partner_id()));
create policy "partners add documents for review" on public.documents for insert to authenticated
  with check (partner_id = (select app.partner_id()) and status = 'Under Broker Review');
create policy "staff add documents" on public.documents for insert to authenticated
  with check ((select app.is_staff()) and status <> 'GRA Verified');
create policy "customs verifies documents" on public.documents for update to authenticated
  using ((select app.has_role('exec_admin', 'gy_customs')))
  with check ((select app.has_role('exec_admin', 'gy_customs')));

grant select, insert (partner_id, billed_to_name, billed_to_code, billed_to_email, vendor, eta, exchange_rate,
  us_shipping_usd, freight_gyd, insurance_gyd, arlf_gyd, items), update (status) on public.invoices to authenticated;
create policy "own invoices or staff" on public.invoices for select to authenticated
  using ((select app.is_staff()) or partner_id = (select app.partner_id()));
create policy "issue invoices" on public.invoices for insert to authenticated
  with check ((select app.has_role('exec_admin', 'us_procurement')));
create policy "approve payments" on public.invoices for update to authenticated
  using ((select app.has_role('exec_admin', 'gy_customs')))
  with check ((select app.has_role('exec_admin', 'gy_customs')));

grant select, insert (origin, cargo, frequency, lead_time), update (status), delete on public.pipelines to authenticated;
create policy "partners and staff see corridors" on public.pipelines for select to authenticated
  using ((select app.is_staff()) or (select app.partner_id()) is not null);
create policy "admin adds corridors" on public.pipelines for insert to authenticated
  with check ((select app.has_role('exec_admin')));
create policy "admin updates corridors" on public.pipelines for update to authenticated
  using ((select app.has_role('exec_admin'))) with check ((select app.has_role('exec_admin')));
create policy "admin removes corridors" on public.pipelines for delete to authenticated
  using ((select app.has_role('exec_admin')));

grant select, insert (name, client, category, milestone), update (status) on public.projects to authenticated;
create policy "staff see projects" on public.projects for select to authenticated using ((select app.is_staff()));
create policy "add projects" on public.projects for insert to authenticated
  with check ((select app.has_role('exec_admin', 'gy_customs')));
create policy "update projects" on public.projects for update to authenticated
  using ((select app.has_role('exec_admin', 'gy_customs')))
  with check ((select app.has_role('exec_admin', 'gy_customs')));

-- The website form can add an enquiry but nobody outside staff can read them.
grant insert (name, company, email, division, notes) on public.inquiries to anon;
create policy "website form" on public.inquiries for insert to anon with check (true);
grant select on public.inquiries to authenticated;
create policy "staff read enquiries" on public.inquiries for select to authenticated using ((select app.is_staff()));

grant select on public.audit_log to authenticated;
create policy "staff read audit log" on public.audit_log for select to authenticated using ((select app.is_staff()));

-- Signing in and applying ----------------------------------------------------

-- Turns an invited staff member's first sign-in into a staff profile.
create function public.claim_staff_profile() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_role text;
begin
  select lower(email) into v_email from auth.users
    where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return; end if;
  select role into v_role from public.staff_invites where email = v_email;
  if v_role is null then return; end if;
  insert into public.profiles (id, email, role) values (auth.uid(), v_email, v_role)
    on conflict (id) do nothing;
  delete from public.staff_invites where email = v_email;
end $$;

create function public.apply_as_partner(
  company text, industry text, tin text, focus text, contact_name text, phone text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_partner uuid;
begin
  select lower(u.email) into v_email from auth.users u
    where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'Please sign in first.'; end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'This account already has an application.';
  end if;
  insert into public.partners (company, industry, tin, focus, contact_name, email, phone)
    values (btrim(apply_as_partner.company), apply_as_partner.industry, nullif(btrim(apply_as_partner.tin), ''),
            apply_as_partner.focus, btrim(apply_as_partner.contact_name), v_email, apply_as_partner.phone)
    returning id into v_partner;
  insert into public.profiles (id, email, role, partner_id) values (auth.uid(), v_email, 'partner', v_partner);
end $$;

revoke all on function public.claim_staff_profile() from public, anon;
revoke all on function public.apply_as_partner(text, text, text, text, text, text) from public, anon;
grant execute on function public.claim_staff_profile() to authenticated;
grant execute on function public.apply_as_partner(text, text, text, text, text, text) to authenticated;

-- A new upload clears the matching "Action Required" reminder.
create function app.clear_document_reminder() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.storage_path is not null then
    delete from public.documents d
      where d.partner_id = new.partner_id and d.consignment_ref = new.consignment_ref
        and d.category = new.category and d.status = 'Action Required' and d.storage_path is null;
  end if;
  return null;
end $$;
create trigger clear_reminder after insert on public.documents
  for each row execute function app.clear_document_reminder();

-- Audit log: written by the database, so the pages cannot skip or edit it. -----

create function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  label text := coalesce(r ->> 'ref', r ->> 'quote_no', r ->> 'code', r ->> 'origin', r ->> 'email');
  what text := case tg_op when 'INSERT' then 'Added ' when 'DELETE' then 'Removed ' else 'Updated ' end
    || tg_argv[0] || ' ' || label;
begin
  if tg_op = 'UPDATE' and r ->> 'status' is distinct from o ->> 'status' then
    what := what || ': ' || (o ->> 'status') || ' to ' || (r ->> 'status');
  elsif tg_op = 'UPDATE' and r ->> 'current_step' is distinct from o ->> 'current_step' then
    what := what || ': step ' || (r ->> 'current_step') || ' complete';
  elsif r ? 'role' then
    what := what || ' (' || (r ->> 'role') || ')';
  end if;
  insert into public.audit_log (actor, actor_email, actor_role, action)
    select auth.uid(), p.email, p.role, what
    from (select 1) one left join public.profiles p on p.id = auth.uid();
  return null;
end $$;

create trigger audit after insert or update or delete on public.partners for each row execute function app.audit('partner');
create trigger audit after insert or delete on public.profiles for each row execute function app.audit('account');
create trigger audit after insert or delete on public.staff_invites for each row execute function app.audit('staff invite');
create trigger audit after insert or update or delete on public.requests for each row execute function app.audit('request');
create trigger audit after insert or update or delete on public.shipments for each row execute function app.audit('consignment');
create trigger audit after insert or update or delete on public.documents for each row execute function app.audit('document');
create trigger audit after insert or update or delete on public.invoices for each row execute function app.audit('invoice');
create trigger audit after insert or update or delete on public.pipelines for each row execute function app.audit('corridor');
create trigger audit after insert or update or delete on public.projects for each row execute function app.audit('project');
revoke all on function app.audit() from public, authenticated;
revoke all on function app.clear_document_reminder() from public, authenticated;

-- Private file storage: files live under the partner's id. ----------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520, array[
  'application/pdf', 'image/png', 'image/jpeg', 'application/msword', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

create policy "read own files or staff" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((select app.is_staff())
    or (storage.foldername(name))[1] = (select app.partner_id())::text));
create policy "upload own files or staff" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and ((select app.is_staff())
    or (storage.foldername(name))[1] = (select app.partner_id())::text));

-- The five corridors already described on the website.
insert into public.pipelines (origin, cargo, frequency, lead_time, status) values
  ('China (Shenzhen / Ningbo)', 'Industrial machinery, prefab structures, epoxy systems, solar', 'Weekly FCL / LCL', '38 – 45 Days', 'Operational'),
  ('United States (Miami / NY)', 'Direct B2B wholesale equipment, commercial tech, MRO parts', 'Twice Weekly Air / Sea', '3 – 14 Days', 'Operational'),
  ('South Korea (Busan)', 'Agri-tech robotics, high-spec electronics, commercial vehicles', 'Bi-Weekly', '35 – 42 Days', 'Operational'),
  ('Turkey (Istanbul / Mersin)', 'Architectural finishes, steel fabrication, commercial textiles', 'Bi-Weekly', '28 – 34 Days', 'Operational'),
  ('Pakistan (Karachi / Sialkot)', 'Industrial safety gear, medical consumables, technical textiles', 'Monthly / On-Demand', '40 – 48 Days', 'Allocation Open');
