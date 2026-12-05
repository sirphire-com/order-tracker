-- =====================================================================
-- Sirphire Order Tracker - Database setup (Supabase)
-- Supabase > SQL Editor > New query > ye poori file paste karo > Run
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- TABLES ----------
create table if not exists stages (
  id serial primary key,
  name text not null,
  position int not null,
  limit_hours numeric not null default 24,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists app_users (
  id serial primary key,
  name text not null,
  phone text unique not null,
  pin_hash text not null,
  role text not null default 'member' check (role in ('admin','supervisor','member')),
  stage_id int references stages(id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token uuid primary key default gen_random_uuid(),
  user_id int not null references app_users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id serial primary key,
  order_no text unique,
  awb text unique,
  details text,
  current_stage_id int references stages(id),
  current_user_id int references app_users(id),
  stage_since timestamptz,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists batches (
  id serial primary key,
  code text unique,
  created_by int references app_users(id),
  created_at timestamptz not null default now()
);

create table if not exists batch_orders (
  batch_id int not null references batches(id) on delete cascade,
  order_id int not null references orders(id) on delete cascade,
  primary key (batch_id, order_id)
);

create table if not exists events (
  id bigserial primary key,
  order_id int not null references orders(id) on delete cascade,
  stage_id int not null references stages(id),
  user_id int not null references app_users(id),
  batch_id int references batches(id),
  undone boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists events_order_idx on events(order_id);
create index if not exists events_user_idx on events(user_id, created_at);

create table if not exists flags (
  id bigserial primary key,
  order_id int not null references orders(id) on delete cascade,
  user_id int references app_users(id),
  reason text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

-- Direct table access band. App sirf neeche wale functions se baat karega.
alter table stages enable row level security;
alter table app_users enable row level security;
alter table sessions enable row level security;
alter table orders enable row level security;
alter table batches enable row level security;
alter table batch_orders enable row level security;
alter table events enable row level security;
alter table flags enable row level security;

-- Default stages (baad me Admin screen se badal sakte ho)
insert into stages (name, position, limit_hours)
select * from (values
  ('Not shipped', 1, 4),
  ('Label printing', 2, 4),
  ('Stock nikalna', 3, 6),
  ('Models check', 4, 3),
  ('Cover printing', 5, 8),
  ('Tempered glass', 6, 3),
  ('Packing', 7, 4)
) v(name, position, limit_hours)
where not exists (select 1 from stages);

-- ---------- HELPERS ----------
create or replace function _today_ist() returns date language sql stable as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

create or replace function _auth(p_token uuid) returns app_users
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  select a.* into u from sessions s join app_users a on a.id = s.user_id
   where s.token = p_token and a.active and s.created_at > now() - interval '30 days';
  if u.id is null then raise exception 'LOGIN_REQUIRED'; end if;
  return u;
end $$;

create or replace function _require(p_token uuid, p_roles text[]) returns app_users
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _auth(p_token);
  if not (u.role = any(p_roles)) then raise exception 'Ye kaam aapke role ke liye allowed nahi hai'; end if;
  return u;
end $$;

create or replace function _user_json(p_id int) returns json
language sql security definer set search_path = public, extensions as $$
  select json_build_object('id', a.id, 'name', a.name, 'phone', a.phone, 'role', a.role,
         'stage_id', a.stage_id, 'stage_name', s.name, 'stage_position', s.position)
    from app_users a left join stages s on s.id = a.stage_id where a.id = p_id
$$;

create or replace function _last_stage_id() returns int
language sql stable security definer set search_path = public, extensions as $$
  select id from stages where active order by position desc limit 1
$$;

-- Code se order dhoondo (order ID ya AWB). Na mile to naya order bana do.
create or replace function _find_order(p_code text) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare v_id int; c text := upper(trim(p_code));
begin
  if c = '' then raise exception 'Code khali hai'; end if;
  select id into v_id from orders where upper(order_no) = c or upper(awb) = c limit 1;
  if v_id is null then
    insert into orders(order_no) values (c) returning id into v_id;
  end if;
  return v_id;
end $$;

-- Order ko user ke stage pe le aao
create or replace function _move(p_order_id int, u app_users, p_batch_id int) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  o orders; s stages; cur stages; prev_user text;
  v_status text := 'ok'; v_msg text := 'Order aapke paas aa gaya'; skipped text;
begin
  if u.stage_id is null then raise exception 'Aapko koi stage assign nahi hai. Admin se bolo.'; end if;
  select * into s from stages where id = u.stage_id;
  select * into o from orders where id = p_order_id for update;
  select * into cur from stages where id = o.current_stage_id;
  select name into prev_user from app_users where id = o.current_user_id;

  if o.current_stage_id = u.stage_id and o.current_user_id = u.id then
    return json_build_object('status', 'already', 'message', 'Ye order pehle se aapke paas hai',
      'order_id', o.id, 'order_no', coalesce(o.order_no, o.awb), 'awb', o.awb, 'details', o.details,
      'stage', s.name, 'prev_stage', cur.name, 'prev_user', prev_user, 'prev_time', o.stage_since);
  end if;

  if cur.id is not null and cur.position > s.position then
    v_status := 'warn'; v_msg := 'Ye order aage ke stage (' || cur.name || ') pe tha, wapas aapke paas aaya';
  else
    select string_agg(name, ', ' order by position) into skipped from stages
     where active and position < s.position and position > coalesce(cur.position, 0);
    if skipped is not null then
      v_status := 'warn'; v_msg := 'Ye stage skip hue: ' || skipped;
    end if;
  end if;

  insert into events(order_id, stage_id, user_id, batch_id) values (o.id, s.id, u.id, p_batch_id);
  update orders set current_stage_id = s.id, current_user_id = u.id, stage_since = now(),
         done = (s.id = _last_stage_id()) where id = o.id;

  return json_build_object('status', v_status, 'message', v_msg,
    'order_id', o.id, 'order_no', coalesce(o.order_no, o.awb), 'awb', o.awb, 'details', o.details,
    'stage', s.name, 'prev_stage', cur.name, 'prev_user', prev_user, 'prev_time', o.stage_since);
end $$;

-- ---------- PUBLIC FUNCTIONS (app inhe call karta hai) ----------

create or replace function needs_setup() returns boolean
language sql security definer set search_path = public, extensions as $$
  select not exists (select 1 from app_users)
$$;

-- Pehla master admin (sirf tab chalega jab koi user na ho)
create or replace function setup_admin(p_name text, p_phone text, p_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_id int; t uuid;
begin
  if exists (select 1 from app_users) then raise exception 'Setup pehle hi ho chuka hai'; end if;
  if length(coalesce(p_pin, '')) < 4 then raise exception 'PIN kam se kam 4 digit ka ho'; end if;
  insert into app_users(name, phone, pin_hash, role)
  values (trim(p_name), trim(p_phone), crypt(p_pin, gen_salt('bf')), 'admin') returning id into v_id;
  insert into sessions(user_id) values (v_id) returning token into t;
  return json_build_object('token', t, 'user', _user_json(v_id));
end $$;

create or replace function login(p_phone text, p_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; t uuid;
begin
  select * into u from app_users where phone = trim(p_phone) and active;
  if u.id is null or u.pin_hash <> crypt(p_pin, u.pin_hash) then
    raise exception 'Mobile number ya PIN galat hai';
  end if;
  insert into sessions(user_id) values (u.id) returning token into t;
  return json_build_object('token', t, 'user', _user_json(u.id));
end $$;

create or replace function logout(p_token uuid) returns void
language sql security definer set search_path = public, extensions as $$
  delete from sessions where token = p_token
$$;

create or replace function me(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _auth(p_token);
  return _user_json(u.id);
end $$;

-- Scan: order ID / AWB / batch code (B-...)
create or replace function scan(p_token uuid, p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  u app_users; c text := upper(trim(p_code)); b batches; r json; results json[] := '{}';
  n_ok int := 0; n_warn int := 0; n_already int := 0; rec record;
begin
  u := _auth(p_token);
  if c like 'B-%' then
    select * into b from batches where code = c;
    if b.id is null then raise exception 'Batch % nahi mila', c; end if;
    for rec in select bo.order_id from batch_orders bo where bo.batch_id = b.id loop
      r := _move(rec.order_id, u, b.id);
      results := results || r;
      if r->>'status' = 'ok' then n_ok := n_ok + 1;
      elsif r->>'status' = 'warn' then n_warn := n_warn + 1;
      else n_already := n_already + 1; end if;
    end loop;
    return json_build_object('type', 'batch', 'code', b.code, 'count', coalesce(array_length(results, 1), 0),
      'ok', n_ok, 'warn', n_warn, 'already', n_already, 'results', to_json(results));
  end if;
  r := _move(_find_order(c), u, null);
  return (r::jsonb || jsonb_build_object('type', 'order'))::json;
end $$;

-- Batch banao: diye gaye orders aapke stage pe aayenge aur ek batch code milega
create or replace function create_batch(p_token uuid, p_codes text[]) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; v_bid int; v_code text; c text; v_oid int; n int := 0;
begin
  u := _auth(p_token);
  if coalesce(array_length(p_codes, 1), 0) = 0 then raise exception 'Batch me koi order nahi hai'; end if;
  insert into batches(created_by) values (u.id) returning id into v_bid;
  v_code := 'B-' || to_char(now() at time zone 'Asia/Kolkata', 'DDMM') || '-' || v_bid;
  update batches set code = v_code where id = v_bid;
  foreach c in array p_codes loop
    if trim(c) = '' then continue; end if;
    v_oid := _find_order(c);
    insert into batch_orders(batch_id, order_id) values (v_bid, v_oid) on conflict do nothing;
    perform _move(v_oid, u, v_bid);
    n := n + 1;
  end loop;
  return json_build_object('code', v_code, 'count', n);
end $$;

-- Batch se ek order nikaalo (jaise tray me nahi mila)
create or replace function batch_remove(p_token uuid, p_batch_code text, p_order_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; v_bid int; v_oid int;
begin
  u := _auth(p_token);
  select id into v_bid from batches where code = upper(trim(p_batch_code));
  select id into v_oid from orders where upper(order_no) = upper(trim(p_order_code)) or upper(awb) = upper(trim(p_order_code));
  delete from batch_orders where batch_id = v_bid and order_id = v_oid;
  return json_build_object('removed', found);
end $$;

-- Aakhri scan wapas (10 min ke andar). Batch scan ho to poora batch scan wapas.
create or replace function undo_last(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; last_e events; e record; p events; n int := 0;
begin
  u := _auth(p_token);
  select * into last_e from events where user_id = u.id and not undone order by id desc limit 1;
  if last_e.id is null or last_e.created_at < now() - interval '10 minutes' then
    raise exception 'Undo karne ke liye koi recent scan nahi hai (10 min limit)';
  end if;
  for e in select * from events where user_id = u.id and not undone and created_at = last_e.created_at loop
    update events set undone = true where id = e.id;
    select * into p from events where order_id = e.order_id and not undone order by id desc limit 1;
    update orders set current_stage_id = p.stage_id, current_user_id = p.user_id,
           stage_since = p.created_at, done = coalesce(p.stage_id = _last_stage_id(), false)
     where id = e.order_id;
    n := n + 1;
  end loop;
  return json_build_object('undone', n);
end $$;

create or replace function flag_order(p_token uuid, p_code text, p_reason text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; v_oid int;
begin
  u := _auth(p_token);
  v_oid := _find_order(p_code);
  insert into flags(order_id, user_id, reason) values (v_oid, u.id, trim(p_reason));
  return json_build_object('ok', true);
end $$;

create or replace function resolve_flag(p_token uuid, p_flag_id bigint) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _require(p_token, array['admin','supervisor']);
  update flags set resolved = true where id = p_flag_id;
  return json_build_object('ok', true);
end $$;

-- Team member ki screen ke numbers
create or replace function my_summary(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _auth(p_token);
  return json_build_object(
    'taken_today', (select count(distinct order_id) from events where user_id = u.id and not undone
                      and (created_at at time zone 'Asia/Kolkata')::date = _today_ist()),
    'with_me', (select count(*) from orders where current_user_id = u.id and current_stage_id = u.stage_id and not done),
    'recent', coalesce((select json_agg(x) from (
        select coalesce(o.order_no, o.awb) as order_no, o.details, e.created_at, b.code as batch
          from events e join orders o on o.id = e.order_id left join batches b on b.id = e.batch_id
         where e.user_id = u.id and not e.undone order by e.id desc limit 10) x), '[]'::json));
end $$;

-- Owner / supervisor dashboard
create or replace function dashboard(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; v_last int := _last_stage_id();
begin
  u := _require(p_token, array['admin','supervisor']);
  return json_build_object(
    'in_progress', (select count(*) from orders where not done and current_stage_id is not null),
    'packed_today', (select count(distinct order_id) from events where stage_id = v_last and not undone
                       and (created_at at time zone 'Asia/Kolkata')::date = _today_ist()),
    'stuck', (select count(*) from orders o join stages s on s.id = o.current_stage_id
               where not o.done and o.stage_since < now() - make_interval(secs => s.limit_hours * 3600)),
    'stages', coalesce((select json_agg(x order by x.position) from (
        select s.id, s.name, s.position, s.limit_hours,
          (select string_agg(a.name, ', ') from app_users a where a.stage_id = s.id and a.active) as people,
          case when s.id = v_last then
            (select count(distinct order_id) from events where stage_id = s.id and not undone
               and (created_at at time zone 'Asia/Kolkata')::date = _today_ist())
          else (select count(*) from orders o where o.current_stage_id = s.id and not o.done) end as count,
          (select count(*) from orders o where o.current_stage_id = s.id and not o.done
             and o.stage_since < now() - make_interval(secs => s.limit_hours * 3600)) as stuck
        from stages s where s.active) x), '[]'::json),
    'stuck_list', coalesce((select json_agg(x) from (
        select coalesce(o.order_no, o.awb) as order_no, s.name as stage, a.name as person, o.stage_since
          from orders o join stages s on s.id = o.current_stage_id left join app_users a on a.id = o.current_user_id
         where not o.done and o.stage_since < now() - make_interval(secs => s.limit_hours * 3600)
         order by o.stage_since limit 30) x), '[]'::json),
    'flags', coalesce((select json_agg(x) from (
        select f.id, coalesce(o.order_no, o.awb) as order_no, f.reason, a.name as person, f.created_at
          from flags f join orders o on o.id = f.order_id left join app_users a on a.id = f.user_id
         where not f.resolved order by f.id desc limit 30) x), '[]'::json));
end $$;

-- Order search + poori timeline
create or replace function order_search(p_token uuid, p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; o orders; c text := upper(trim(p_code));
begin
  u := _auth(p_token);
  select * into o from orders where upper(order_no) = c or upper(awb) = c limit 1;
  if o.id is null then raise exception 'Order % nahi mila', c; end if;
  return json_build_object(
    'order_no', o.order_no, 'awb', o.awb, 'details', o.details, 'done', o.done, 'stage_since', o.stage_since,
    'current_stage', (select name from stages where id = o.current_stage_id),
    'current_user', (select name from app_users where id = o.current_user_id),
    'events', coalesce((select json_agg(x order by x.id) from (
        select e.id, s.name as stage, a.name as person, e.created_at, b.code as batch
          from events e join stages s on s.id = e.stage_id join app_users a on a.id = e.user_id
          left join batches b on b.id = e.batch_id
         where e.order_id = o.id and not e.undone) x), '[]'::json),
    'flags', coalesce((select json_agg(x) from (
        select f.id, f.reason, f.resolved, a.name as person, f.created_at
          from flags f left join app_users a on a.id = f.user_id where f.order_id = o.id order by f.id) x), '[]'::json));
end $$;

-- ---------- MASTER ADMIN ----------
create or replace function admin_data(p_token uuid) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _require(p_token, array['admin']);
  return json_build_object(
    'stages', coalesce((select json_agg(x order by x.position) from (
        select id, name, position, limit_hours, active from stages) x), '[]'::json),
    'users', coalesce((select json_agg(x order by x.active desc, x.name) from (
        select a.id, a.name, a.phone, a.role, a.stage_id, s.name as stage_name, a.active
          from app_users a left join stages s on s.id = a.stage_id) x), '[]'::json));
end $$;

create or replace function save_stage(p_token uuid, p_id int, p_name text, p_limit numeric, p_active boolean) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _require(p_token, array['admin']);
  if trim(coalesce(p_name, '')) = '' then raise exception 'Stage ka naam likho'; end if;
  if p_id is null then
    insert into stages(name, position, limit_hours)
    values (trim(p_name), coalesce((select max(position) from stages), 0) + 1, coalesce(p_limit, 24));
  else
    update stages set name = trim(p_name), limit_hours = coalesce(p_limit, limit_hours),
           active = coalesce(p_active, active) where id = p_id;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function move_stage(p_token uuid, p_id int, p_dir int) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; a stages; b stages;
begin
  u := _require(p_token, array['admin']);
  select * into a from stages where id = p_id;
  if p_dir < 0 then
    select * into b from stages where position < a.position order by position desc limit 1;
  else
    select * into b from stages where position > a.position order by position asc limit 1;
  end if;
  if b.id is not null then
    update stages set position = b.position where id = a.id;
    update stages set position = a.position where id = b.id;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function save_user(p_token uuid, p_id int, p_name text, p_phone text, p_pin text,
                                     p_role text, p_stage_id int, p_active boolean) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users;
begin
  u := _require(p_token, array['admin']);
  if trim(coalesce(p_name, '')) = '' or trim(coalesce(p_phone, '')) = '' then
    raise exception 'Naam aur mobile number dono chahiye';
  end if;
  if p_pin is not null and p_pin <> '' and length(p_pin) < 4 then raise exception 'PIN kam se kam 4 digit ka ho'; end if;
  if p_id is null then
    if coalesce(p_pin, '') = '' then raise exception 'Naye user ke liye PIN chahiye'; end if;
    if exists (select 1 from app_users where phone = trim(p_phone)) then raise exception 'Ye mobile number pehle se hai'; end if;
    insert into app_users(name, phone, pin_hash, role, stage_id)
    values (trim(p_name), trim(p_phone), crypt(p_pin, gen_salt('bf')), coalesce(p_role, 'member'), p_stage_id);
  else
    if p_id = u.id and (coalesce(p_active, true) = false or coalesce(p_role, 'admin') <> 'admin') then
      raise exception 'Aap khud ko admin se hata ya band nahi kar sakte';
    end if;
    update app_users set name = trim(p_name), phone = trim(p_phone), role = coalesce(p_role, role),
           stage_id = p_stage_id, active = coalesce(p_active, active),
           pin_hash = case when coalesce(p_pin, '') <> '' then crypt(p_pin, gen_salt('bf')) else pin_hash end
     where id = p_id;
    if coalesce(p_active, true) = false or coalesce(p_pin, '') <> '' then
      delete from sessions where user_id = p_id;
    end if;
  end if;
  return json_build_object('ok', true);
end $$;

-- Shiprocket export se orders daalo: [{"order_no":"..","awb":"..","details":".."}]
create or replace function import_orders(p_token uuid, p_rows json) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u app_users; r json; n_new int := 0; n_upd int := 0; v_id int; v_no text; v_awb text;
begin
  u := _require(p_token, array['admin','supervisor']);
  for r in select * from json_array_elements(p_rows) loop
    v_no := nullif(upper(trim(r->>'order_no')), '');
    v_awb := nullif(upper(trim(r->>'awb')), '');
    if v_no is null and v_awb is null then continue; end if;
    select id into v_id from orders where (v_no is not null and upper(order_no) = v_no)
                                     or (v_awb is not null and upper(awb) = v_awb) limit 1;
    if v_id is null then
      insert into orders(order_no, awb, details) values (v_no, v_awb, nullif(trim(r->>'details'), ''));
      n_new := n_new + 1;
    else
      update orders set order_no = coalesce(order_no, v_no), awb = coalesce(awb, v_awb),
             details = coalesce(nullif(trim(r->>'details'), ''), details) where id = v_id;
      n_upd := n_upd + 1;
    end if;
  end loop;
  return json_build_object('new', n_new, 'updated', n_upd);
end $$;

-- Sirf ye functions bahar se call ho sakte hain
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function needs_setup(), setup_admin(text,text,text), login(text,text), logout(uuid), me(uuid),
  scan(uuid,text), create_batch(uuid,text[]), batch_remove(uuid,text,text), undo_last(uuid),
  flag_order(uuid,text,text), resolve_flag(uuid,bigint), my_summary(uuid), dashboard(uuid),
  order_search(uuid,text), admin_data(uuid), save_stage(uuid,int,text,numeric,boolean),
  move_stage(uuid,int,int), save_user(uuid,int,text,text,text,text,int,boolean), import_orders(uuid,json)
to anon, authenticated;
