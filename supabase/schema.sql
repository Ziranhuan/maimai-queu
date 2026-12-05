-- Temporary, no-login arcade rooms. The passcode is a UI convenience, not database authorization.
-- To tighten access later, replace these public policies with room-membership policies backed by Supabase Auth.

create table if not exists public.arcade_rooms (
  room_id text primary key,
  room_name text not null default '音游机房排卡板',
  admin_passcode text not null default '1234',
  voice_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.arcade_games (
  room_id text not null default 'default',
  id text not null,
  name text not null,
  short_name text not null,
  subtitle text not null default '',
  icon_type text not null default 'generic',
  accent_color text not null default '#0E7AE6',
  cabinet_count int not null default 1,
  supports_duo boolean not null default false,
  require_solo_remark boolean not null default false,
  sort_order int not null default 1,
  primary key (room_id, id)
);

create table if not exists public.arcade_cabinets (
  room_id text not null default 'default',
  id text not null,
  game_id text not null,
  cabinet_number int not null,
  label text not null,
  status text not null default 'idle',
  current_entry_id text,
  current_players jsonb not null default '[]'::jsonb,
  current_play_mode text,
  current_remark text not null default '',
  started_at timestamptz,
  primary key (room_id, id)
);

create table if not exists public.arcade_queue (
  id text primary key,
  room_id text not null default 'default',
  game_id text not null,
  players jsonb not null default '[]'::jsonb,
  play_mode text not null default 'solo',
  seeking_pair boolean not null default false,
  remark text not null default '',
  position bigint not null,
  deferred_count int not null default 0,
  client_token text not null default '',
  created_at timestamptz not null default now()
);

alter table public.arcade_queue
  add column if not exists seeking_pair boolean not null default false;

create table if not exists public.arcade_announcements (
  id text primary key,
  room_id text not null default 'default',
  game_id text not null,
  game_name text not null,
  cabinet_label text not null,
  players jsonb not null default '[]'::jsonb,
  play_mode text not null default 'solo',
  remark text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists arcade_queue_room_game_position_idx
  on public.arcade_queue (room_id, game_id, position);
create index if not exists arcade_announcements_room_created_idx
  on public.arcade_announcements (room_id, created_at desc);

-- Re-running this script deliberately replaces policies on these application-owned tables.
do $$
declare
  table_name text;
  policy_row record;
begin
  foreach table_name in array array['arcade_rooms', 'arcade_games', 'arcade_cabinets', 'arcade_queue', 'arcade_announcements'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('alter table public.%I replica identity full', table_name);
    for policy_row in
      select policyname from pg_policies where schemaname = 'public' and tablename = table_name
    loop
      execute format('drop policy %I on public.%I', policy_row.policyname, table_name);
    end loop;
    execute format('create policy arcade_public_access on public.%I for all to anon, authenticated using (true) with check (true)', table_name);
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated', table_name);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;

-- Apply only changed rows, atomically. An optimistic before-image prevents stale clients
-- from taking the same cabinet or overwriting another edit. Different games retain their rows.
create or replace function public.arcade_apply_changes(p_room_id text, p_changes jsonb)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  change_row jsonb;
  table_name text;
  operation_name text;
  before_row jsonb;
  after_row jsonb;
  current_row jsonb;
  canonical_before jsonb;
  canonical_after jsonb;
  row_key text;
  key_column text;
  assignments text;
begin
  if p_room_id is null or btrim(p_room_id) = '' or jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Invalid arcade mutation' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rhythm-queue:' || p_room_id, 0));
  for change_row in select value from jsonb_array_elements(p_changes) loop
    table_name := change_row->>'table';
    operation_name := change_row->>'operation';
    before_row := nullif(change_row->'before', 'null'::jsonb);
    after_row := nullif(change_row->'after', 'null'::jsonb);
    if table_name is null or table_name <> all(array['arcade_rooms', 'arcade_games', 'arcade_cabinets', 'arcade_queue', 'arcade_announcements'])
       or operation_name is null or operation_name <> all(array['insert', 'update', 'delete']) then
      raise exception 'Invalid arcade mutation target' using errcode = '22023';
    end if;
    if (operation_name = 'insert' and (before_row is not null or after_row is null))
       or (operation_name = 'update' and (before_row is null or after_row is null))
       or (operation_name = 'delete' and (before_row is null or after_row is not null)) then
      raise exception 'Invalid arcade mutation images' using errcode = '22023';
    end if;
    key_column := case when table_name = 'arcade_rooms' then 'room_id' else 'id' end;
    row_key := coalesce(after_row->>key_column, before_row->>key_column);
    if row_key is null or row_key = ''
       or (before_row is not null and (before_row->>'room_id') is distinct from p_room_id)
       or (after_row is not null and (after_row->>'room_id') is distinct from p_room_id)
       or (before_row is not null and after_row is not null and (before_row->>key_column) is distinct from (after_row->>key_column)) then
      raise exception 'Invalid arcade room or row key' using errcode = '22023';
    end if;
    current_row := null;
    canonical_before := null;
    canonical_after := null;
    execute format('select to_jsonb(t) from public.%I t where t.room_id = $1 and t.%I = $2 for update', table_name, key_column)
      into current_row using p_room_id, row_key;
    if before_row is not null then
      execute format('select to_jsonb(jsonb_populate_record(null::public.%I, $1))', table_name)
        into canonical_before using before_row;
    end if;
    if after_row is not null then
      execute format('select to_jsonb(jsonb_populate_record(null::public.%I, $1))', table_name)
        into canonical_after using after_row;
    end if;
    -- A retry after a lost HTTP response is harmless when its desired row already exists.
    if current_row is not distinct from canonical_after then
      continue;
    end if;
    if current_row is distinct from canonical_before then
      raise exception 'ARCADE_CONFLICT: queue changed; refresh and try again' using errcode = '40001';
    end if;
    if operation_name = 'delete' then
      execute format('delete from public.%I where room_id = $1 and %I = $2', table_name, key_column)
        using p_room_id, row_key;
    elsif operation_name = 'insert' then
      execute format('insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).*', table_name, table_name)
        using after_row;
    else
      select string_agg(format('%I = n.%I', a.attname, a.attname), ', ' order by a.attnum)
        into assignments
        from pg_attribute a
        where a.attrelid = format('public.%I', table_name)::regclass
          and a.attnum > 0 and not a.attisdropped
          and a.attname <> 'room_id' and a.attname <> key_column
          and (canonical_before->a.attname) is distinct from (canonical_after->a.attname);
      if assignments is not null then
        execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) n where t.room_id = $2 and t.%I = $3', table_name, assignments, table_name, key_column)
          using after_row, p_room_id, row_key;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.arcade_apply_changes(text, jsonb) from public;
grant execute on function public.arcade_apply_changes(text, jsonb) to anon, authenticated;

do $$ begin
  alter publication supabase_realtime add table public.arcade_rooms;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.arcade_games;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.arcade_cabinets;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.arcade_queue;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.arcade_announcements;
exception when duplicate_object then null;
end $$;

insert into public.arcade_rooms (room_id) values ('default') on conflict do nothing;
insert into public.arcade_games
  (room_id, id, name, short_name, subtitle, icon_type, accent_color, cabinet_count, supports_duo, require_solo_remark, sort_order)
values
  ('default', 'maimai', '舞萌 maimai DX', 'MAIMAI DX', '双台合并队列 · 支持双人拼机 / 单人备注', 'maimai', '#0B67C2', 2, true, true, 1),
  ('default', 'chunithm', '中二节奏 CHUNITHM', 'CHUNITHM', '单人排卡 · 1台机位', 'chunithm', '#965900', 1, false, false, 2),
  ('default', 'ongeki', '音击 O.N.G.E.K.I.', 'O.N.G.E.K.I.', '单人排卡 · 1台机位', 'ongeki', '#C41E4C', 1, false, false, 3),
  ('default', 'sdvx', 'SOUND VOLTEX', 'SDVX', '单人排卡 · 1台机位', 'sdvx', '#5632D6', 1, false, false, 4)
on conflict do nothing;
insert into public.arcade_cabinets (room_id, id, game_id, cabinet_number, label)
values
  ('default', 'maimai-cabinet-1', 'maimai', 1, '1号机'),
  ('default', 'maimai-cabinet-2', 'maimai', 2, '2号机'),
  ('default', 'chunithm-cabinet-1', 'chunithm', 1, '1号机'),
  ('default', 'ongeki-cabinet-1', 'ongeki', 1, '1号机'),
  ('default', 'sdvx-cabinet-1', 'sdvx', 1, '1号机')
on conflict do nothing;
