-- Checks who can see and change what. Stops at the first failure.
\set ON_ERROR_STOP on
create function pg_temp.sees(sql text, want bigint) returns void language plpgsql as $$
declare n bigint; begin execute 'select count(*) from ' || sql into n;
  if n <> want then raise exception 'FAIL % sees % rows in %, wanted %', current_setting('request.who'), n, sql, want; end if; end $$;
create function pg_temp.blocked(sql text) returns void language plpgsql as $$
declare n bigint; begin
  begin execute sql; get diagnostics n = row_count;
  exception when insufficient_privilege or check_violation then return; end;
  if n > 0 then raise exception 'FAIL % could run: %', current_setting('request.who'), sql; end if; end $$;
create function pg_temp.works(sql text) returns void language plpgsql as $$
declare n bigint; begin execute sql; get diagnostics n = row_count;
  if n = 0 then raise exception 'FAIL % changed nothing: %', current_setting('request.who'), sql; end if; end $$;
create function pg_temp.be(who text) returns void language plpgsql as $$ begin
  perform set_config('request.who', who, false);
  perform set_config('request.uid', coalesce((select id::text from auth.users where email = who || '@x.gy'), ''), false); end $$;
do $$ begin execute format('grant usage on schema %I to anon, authenticated', (select nspname from pg_namespace where oid = pg_my_temp_schema())); end $$;

insert into auth.users (email, email_confirmed_at) select e || '@x.gy', now() from unnest(array['admin','us','gy','ann','bob','pat']) e;
insert into auth.users (email) values ('unconfirmed@x.gy');
insert into inquiries (name,company,email) values ('n','c','first@x.gy');
insert into staff_invites values ('admin@x.gy', 'exec_admin'), ('unconfirmed@x.gy', 'exec_admin');

select pg_temp.be('admin'); set role authenticated;
select claim_staff_profile();
select pg_temp.works($$insert into staff_invites values ('us@x.gy','us_procurement'),('gy@x.gy','gy_customs')$$);
reset role; select pg_temp.be('us'); set role authenticated; select claim_staff_profile();
reset role; select pg_temp.be('gy'); set role authenticated; select claim_staff_profile();
reset role; select pg_temp.be('unconfirmed'); set role authenticated; select claim_staff_profile(); select pg_temp.sees('profiles', 0);
reset role; select pg_temp.be('ann'); set role authenticated;
select claim_staff_profile(); select apply_as_partner('Ann Co','','','','Ann','');
select pg_temp.sees('partners where status = ''pending''', 1); select pg_temp.sees('pipelines', 0);
select pg_temp.blocked($$update partners set status = 'approved'$$);
reset role; select pg_temp.be('bob'); set role authenticated; select apply_as_partner('Bob Co','','','','Bob','');
reset role; select pg_temp.be('pat'); set role authenticated; select apply_as_partner('Pat Co','','','','Pat','');
select pg_temp.blocked($$insert into requests (partner_id,pillar,manufacturer,specs) select id,'Global Supply Chain','m','s' from partners$$);

reset role; select pg_temp.be('us'); set role authenticated;
select pg_temp.blocked($$update partners set status = 'approved'$$);
select pg_temp.blocked($$insert into staff_invites values ('evil@x.gy','exec_admin')$$);
reset role; select pg_temp.be('admin'); set role authenticated;
select pg_temp.works($$update partners set status = 'approved' where company in ('Ann Co','Bob Co')$$);
select pg_temp.works($$insert into shipments (partner_id,division,title,origin,steps) select id,'d',company,'o','[{"title":"a"},{"title":"b"}]' from partners where status='approved'$$);
select pg_temp.works($$insert into invoices (partner_id,billed_to_name,vendor,exchange_rate,items) select id,company,'v',220,'[{"qty":1}]' from partners where status='approved'$$);
select pg_temp.works($$insert into documents (partner_id,consignment_ref,category,status) select id,'SEL-1','CO','Action Required' from partners where status='approved'$$);
select pg_temp.works($$insert into storage.objects (bucket_id,name) select 'documents', id || '/f.pdf' from partners where status='approved'$$);

select pg_temp.works($$insert into requests (partner_id,pillar,manufacturer,specs) select id,'Global Supply Chain','m',company from partners where status='approved'$$);
select pg_temp.works($$insert into projects (name,client,category,milestone) values ('a','b','c','d')$$);

-- Each partner sees only their own records and cannot alter them.
reset role; create temp table ids as select id, company from partners; grant select on ids to authenticated;
select pg_temp.be('ann'); set role authenticated;
select pg_temp.sees('partners', 1); select pg_temp.sees('profiles', 1); select pg_temp.sees('shipments', 1); select pg_temp.sees('shipments where title = ''Ann Co''', 1);
select pg_temp.sees('requests', 1); select pg_temp.sees('invoices', 1); select pg_temp.sees('documents', 1); select pg_temp.sees('storage.objects', 1); select pg_temp.sees('pipelines', 5);
select pg_temp.sees('projects', 0); select pg_temp.sees('audit_log', 0); select pg_temp.sees('staff_invites', 0); select pg_temp.sees('inquiries', 0);
select pg_temp.works($$insert into requests (partner_id,pillar,manufacturer,specs) select id,'Global Supply Chain','m','s' from partners$$);
select pg_temp.blocked($$insert into requests (partner_id,pillar,manufacturer,specs) select id,'Global Supply Chain','m','s' from ids where company='Bob Co'$$);
select pg_temp.works($$insert into documents (partner_id,consignment_ref,category,storage_path) select id,'SEL-1','CO',id||'/f.pdf' from partners$$);
select pg_temp.sees('documents where status = ''Action Required''', 0); select pg_temp.sees('documents', 1);
select pg_temp.blocked($$insert into documents (partner_id,consignment_ref,category,storage_path) select id,'SEL-1','CO',id||'/g.pdf' from ids where company='Bob Co'$$);
select pg_temp.blocked($$insert into documents (partner_id,consignment_ref,category,storage_path) select a.id,'SEL-1','CO',b.id||'/f.pdf' from ids a, ids b where a.company='Ann Co' and b.company='Bob Co'$$);
select pg_temp.blocked($$insert into documents (partner_id,consignment_ref,category,storage_path,status) select id,'SEL-1','X',id||'/h.pdf','GRA Verified' from partners$$);
select pg_temp.blocked($$insert into storage.objects (bucket_id,name) select 'documents', id||'/x.pdf' from ids where company='Bob Co'$$);
select pg_temp.blocked($$update documents set status='GRA Verified'$$); select pg_temp.blocked($$update invoices set status='Paid / Approved'$$);
select pg_temp.blocked($$update shipments set current_step=2$$); select pg_temp.blocked($$update requests set status='Closed'$$);
select pg_temp.blocked($$insert into shipments (partner_id,division,title,origin,steps) select id,'d','t','o','[{}]' from partners$$);
select pg_temp.blocked($$delete from profiles where id=auth.uid()$$); select pg_temp.blocked($$update profiles set role='exec_admin'$$); select pg_temp.blocked($$delete from documents$$); select pg_temp.blocked($$delete from audit_log$$);
select pg_temp.blocked($$insert into profiles (id,email,role) values (auth.uid(),'a','exec_admin')$$);
reset role; select pg_temp.be('pat'); set role authenticated; select pg_temp.sees('shipments', 0); select pg_temp.sees('pipelines', 0); select pg_temp.sees('partners', 1);

-- Staff roles.
reset role; select pg_temp.be('us'); set role authenticated;
select pg_temp.sees('shipments', 2); select pg_temp.works($$update requests set status='Quoted'$$);
select pg_temp.blocked($$update invoices set status='Paid / Approved'$$); select pg_temp.blocked($$update documents set status='GRA Verified' where storage_path is not null$$);
select pg_temp.blocked($$insert into pipelines (origin,cargo,frequency,lead_time) values ('a','b','c','d')$$);
select pg_temp.blocked($$update pipelines set status='Port Delay'$$); select pg_temp.blocked($$delete from pipelines$$);
select pg_temp.blocked($$insert into projects (name,client,category,milestone) values ('a','b','c','d')$$); select pg_temp.blocked($$update projects set status='Deployed'$$);
select pg_temp.blocked($$delete from profiles where email='gy@x.gy'$$); select pg_temp.sees('inquiries', 1);
reset role; select pg_temp.be('gy'); set role authenticated;
select pg_temp.works($$update documents set status='GRA Verified' where storage_path is not null$$); select pg_temp.works($$update invoices set status='Paid / Approved'$$);
select pg_temp.blocked($$update invoices set exchange_rate=1$$); select pg_temp.blocked($$update requests set status='Closed'$$);
select pg_temp.blocked($$insert into invoices (billed_to_name,vendor,exchange_rate,items) values ('a','b',1,'[{}]')$$);
select pg_temp.blocked($$update audit_log set action='x'$$);
select pg_temp.sees('audit_log where actor_email = ''gy@x.gy'' and action like ''Updated invoice%Paid / Approved''', 2);

-- Visitors who are not signed in.
reset role; select pg_temp.be('visitor'); set role anon;
select pg_temp.works($$insert into inquiries (name,company,email) values ('n','c','e@x.gy')$$);
select pg_temp.blocked('select * from inquiries'); select pg_temp.blocked('select * from partners'); select pg_temp.blocked('select * from invoices');
select pg_temp.blocked('select claim_staff_profile()');

-- Removing a staff member ends their access at once.
reset role; select pg_temp.be('admin'); set role authenticated; select pg_temp.blocked($$delete from profiles where email='admin@x.gy'$$); select pg_temp.works($$delete from profiles where email='us@x.gy'$$);
reset role; select pg_temp.be('us'); set role authenticated; select pg_temp.sees('shipments', 0);
reset role;
\echo ALL ACCESS CHECKS PASSED
