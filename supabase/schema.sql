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
  current_player_remarks jsonb not null default '[]'::jsonb,
  current_player_client_tokens jsonb not null default '[]'::jsonb,
  current_play_mode text,
  current_remark text not null default '',
  started_at timestamptz,
  primary key (room_id, id)
);

-- Per-player metadata is aligned with current_players; [] means legacy fallback.
alter table public.arcade_cabinets
  add column if not exists current_player_remarks jsonb not null default '[]'::jsonb,
  add column if not exists current_player_client_tokens jsonb not null default '[]'::jsonb;

create table if not exists public.arcade_queue (
  id text primary key,
  room_id text not null default 'default',
  game_id text not null,
  players jsonb not null default '[]'::jsonb,
  player_remarks jsonb not null default '[]'::jsonb,
  player_client_tokens jsonb not null default '[]'::jsonb,
  away boolean not null default false,
  keep_together boolean not null default false,
  player_order_keys jsonb not null default '[]'::jsonb,
  play_mode text not null default 'solo',
  seeking_pair boolean not null default false,
  remark text not null default '',
  position bigint not null,
  deferred_count int not null default 0,
  client_token text not null default '',
  created_at timestamptz not null default now()
);

alter table public.arcade_queue
  add column if not exists seeking_pair boolean not null default false,
  add column if not exists player_remarks jsonb not null default '[]'::jsonb,
  add column if not exists player_client_tokens jsonb not null default '[]'::jsonb,
  add column if not exists away boolean not null default false,
  add column if not exists keep_together boolean not null default false,
  add column if not exists player_order_keys jsonb not null default '[]'::jsonb;
-- Do not backfill [] from the shared remark: the engine preserves legacy fallback,
-- while new records keep each player's actual remark and client token separately.

create table if not exists public.arcade_announcements (
  id text primary key,
  room_id text not null default 'default',
  game_id text not null,
  game_name text not null,
  cabinet_label text not null,
  phase text not null default 'playing',
  players jsonb not null default '[]'::jsonb,
  play_mode text not null default 'solo',
  remark text not null default '',
  created_at timestamptz not null default now()
);

-- Existing announcements were emitted only after seating; preserve that interpretation.
alter table public.arcade_announcements
  add column if not exists phase text not null default 'playing';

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

-- Match the engine's trim -> NFKC -> lowercase -> whitespace-collapse nickname key.
-- Use the ECMAScript whitespace set explicitly (including NBSP and BOM), not locale-dependent \s.
create or replace function public.arcade_nickname_key(value text)
returns text
language sql
immutable
strict
set search_path = public, pg_temp
as $$
  select btrim(regexp_replace(
    lower(normalize(btrim(value, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'), NFKC)),
    U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+', ' ', 'g'));
$$;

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
  touched_games text[] := array[]::text[];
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
    if table_name = any(array['arcade_queue', 'arcade_cabinets']) then
      if before_row->>'game_id' is not null then
        touched_games := array_append(touched_games, before_row->>'game_id');
      end if;
      if after_row->>'game_id' is not null then
        touched_games := array_append(touched_games, after_row->>'game_id');
      end if;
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
  -- Validate the FINAL state under the same room lock, so transfers/repacking may delete
  -- duplicates before inserting survivors. Old duplicates in untouched games do not block repair.
  -- Away players still reserve their nickname in arcade_queue: do not filter them out.
  -- A calling cabinet mirrors an entry still in arcade_queue and must not be counted twice.
  if exists (
    with reserved_players as (
      select q.game_id, public.arcade_nickname_key(player.value) as nickname_key
      from public.arcade_queue q
      cross join lateral jsonb_array_elements_text(q.players) as player(value)
      where q.room_id = p_room_id and q.game_id = any(touched_games)
      union all
      select c.game_id, public.arcade_nickname_key(player.value) as nickname_key
      from public.arcade_cabinets c
      cross join lateral jsonb_array_elements_text(c.current_players) as player(value)
      where c.room_id = p_room_id and c.game_id = any(touched_games) and c.status = 'playing'
    )
    select 1 from reserved_players
    group by game_id, nickname_key
    having count(*) > 1
  ) then
    raise exception 'ARCADE_DUPLICATE_PLAYER: nickname already queued or playing in this game' using errcode = '23505';
  end if;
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
