import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createId, createInitialSnapshot } from './defaults';
import { sanitizeDuplicatePlayers } from './queueEngine';
import type { AnnouncementEvent, ArcadeSnapshot, QueueEntry, SupabaseCredentials, SyncStatus } from '../types/queue';

export const STORAGE_KEYS = {
  snapshot: 'rhythm_queue_snapshot_v1',
  credentials: 'rhythm_queue_supabase_creds_v1',
  clientToken: 'rhythm_queue_client_token_v1',
  nickname: 'rhythm_queue_nickname_v1',
} as const;
const CHANNEL_NAME = 'rhythm-queue-sync-v1';
const TABLES = ['arcade_rooms', 'arcade_games', 'arcade_cabinets', 'arcade_queue', 'arcade_announcements'] as const;
type TableName = typeof TABLES[number];
type DbValue = string | number | boolean | null | string[];
type DbRow = Record<string, DbValue>;
type Rows = Record<TableName, DbRow[]>;
type Change = { table: TableName; operation: 'insert' | 'update' | 'delete'; before: DbRow | null; after: DbRow | null };

export interface SnapshotView {
  games: Array<{
    id: string; name: string; shortName: string; subtitle: string; iconType: string;
    accentColor: string; cabinetCount: number; supportsDuo: boolean; requireSoloRemark: boolean; sortOrder: number;
  }>;
  cabinets: Array<{
    id: string; gameId: string; cabinetNumber: number; label: string; status: string;
    currentEntryId: string | null; currentPlayers: string[]; currentPlayMode: string | null;
    currentRemark: string; currentPlayerRemarks?: string[]; currentPlayerClientTokens?: string[]; startedAt: string | null;
  }>;
  queue: Array<{
    id: string; gameId: string; players: string[]; playMode: string; seekingPair?: boolean; remark: string;
    position: number; deferredCount: number; clientToken: string; playerRemarks?: string[]; playerClientTokens?: string[];
    away?: boolean; keepTogether?: boolean; playerOrderKeys?: string[]; createdAt: string;
  }>;
  announcements: Array<{
    id: string; gameId: string; gameName: string; cabinetLabel: string; players: string[];
    phase?: 'calling' | 'playing'; playMode: string; remark: string; createdAt: string;
  }>;
  settings: { roomName: string; adminPasscode: string; voiceEnabledByDefault: boolean };
  updatedAt?: string;
  _roomUpdatedAt?: string;
}

// All camelCase/database conversion is confined to this transport boundary.
export function inspectSnapshot(snapshot: ArcadeSnapshot): SnapshotView {
  return snapshot as unknown as SnapshotView;
}

export type OperationHint = {
  type: string; announcement?: AnnouncementEvent; entry?: QueueEntry; entryId?: string; gameId?: string; cabinetId?: string;
};
export interface QueueStore {
  mode: 'local' | 'supabase';
  load(): Promise<ArcadeSnapshot>;
  subscribe(onSnapshot: (snapshot: ArcadeSnapshot) => void, onStatus: (status: SyncStatus) => void): () => void;
  commit(nextSnapshot: ArcadeSnapshot, prevSnapshot: ArcadeSnapshot, opHint?: OperationHint): Promise<ArcadeSnapshot>;
}

const memoryStorage = new Map<string, string>();
let storageUnavailable = false;
function getStored(key: string): string | null {
  try {
    if (!storageUnavailable && typeof window !== 'undefined') return window.localStorage.getItem(key) ?? memoryStorage.get(key) ?? null;
  } catch { storageUnavailable = true; }
  return memoryStorage.get(key) ?? null;
}
function setStored(key: string, value: string | null): void {
  if (value === null) memoryStorage.delete(key); else memoryStorage.set(key, value);
  try {
    if (!storageUnavailable && typeof window !== 'undefined') {
      if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value);
    }
  } catch { storageUnavailable = true; }
}
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function parseJson(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value) as unknown; } catch { return null; }
}
function syncStatus(value: 'local' | 'connecting' | 'connected' | 'error'): SyncStatus {
  if (value === 'local') {
    return { mode: 'local', state: 'idle' };
  }
  return {
    mode: 'supabase',
    state: value,
    ...(value === 'connected' ? { lastSyncedAt: new Date().toISOString() } : {}),
  };
}
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => equal(value, b[index]));
  const left = record(a);
  const right = record(b);
  if (!left || !right) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && equal(left[key], right[key]));
}
function errorCode(error: unknown): string {
  const value = record(error)?.code;
  return typeof value === 'string' ? value : '';
}
export function describeQueueError(error: unknown): string {
  const object = record(error);
  const message = error instanceof Error ? error.message : typeof object?.message === 'string' ? object.message : '';
  const code = errorCode(error);
  if (code === '40001' || /ARCADE_CONFLICT/.test(message)) return '排队状态刚刚发生变化，请刷新后重试。';
  if (/ARCADE_DUPLICATE_PLAYER/.test(message)) return '同一游戏中该昵称已在排队或正在游玩，不能重复排卡；请刷新后确认。';
  if (['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(code) || /schema cache|does not exist/i.test(message)) {
    return '数据库尚未初始化或版本较旧，请在 Supabase SQL Editor 中执行设置页提供的完整 SQL，然后重试。';
  }
  if (code === '42501' || /permission denied|row.level security/i.test(message)) return '数据库权限不足，请重新执行完整 SQL，检查 RLS 策略。';
  if (/invalid api key|invalid jwt|jwt expired|unauthorized/i.test(message) || code === 'PGRST301') return 'Supabase 密钥无效或已失效，请检查项目的 anon / publishable key。';
  if (code === '23505') return '该排卡记录已存在或已被其他玩家处理，请刷新后确认。';
  if (/fetch|network|abort|timeout|timed out|Failed to/i.test(message)) return '连接暂时中断。操作可能已经提交，请刷新确认后再试。';
  return message || '操作失败，请稍后重试。';
}

export function getOrCreateClientToken(): string {
  const saved = getStored(STORAGE_KEYS.clientToken);
  if (saved && saved.length <= 256) return saved;
  const token = createId('client');
  setStored(STORAGE_KEYS.clientToken, token);
  return token;
}
export function getSavedNickname(): string { return getStored(STORAGE_KEYS.nickname) ?? ''; }
export function saveNickname(name: string): void { setStored(STORAGE_KEYS.nickname, name.trim().slice(0, 80)); }

function normalizeCredentials(value: unknown): SupabaseCredentials | null {
  const input = record(value);
  if (!input || typeof input.url !== 'string' || typeof input.anonKey !== 'string') return null;
  try {
    const url = new URL(input.url.trim());
    const anonKey = input.anonKey.trim();
    const roomId = typeof input.roomId === 'string' ? input.roomId.trim() || 'default' : 'default';
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !anonKey || /\s/.test(anonKey)) return null;
    // Keep room IDs safe to interpolate into the Realtime filter grammar.
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(roomId)) return null;
    return { url: url.toString().replace(/\/+$/, ''), anonKey, roomId } as SupabaseCredentials;
  } catch { return null; }
}
function decodeBase64Url(value: string): unknown {
  if (value.length > 24000 || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null;
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)))) as unknown;
  } catch { return null; }
}
function encodeBase64Url(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function hashParameters(url: URL): URLSearchParams {
  const hash = url.hash.slice(1);
  return new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : hash);
}
export function readBootstrapSupabaseCreds(): SupabaseCredentials | null {
  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href);
      const candidates = [url.searchParams.get('sb'), hashParameters(url).get('sb')];
      for (const candidate of candidates) {
        if (!candidate) continue;
        const credentials = normalizeCredentials(decodeBase64Url(candidate));
        if (credentials) { saveSupabaseCreds(credentials); return credentials; }
      }
    } catch { /* Fall through to saved settings. */ }
  }
  const saved = getStored(STORAGE_KEYS.credentials);
  // The explicit null marker lets Disconnect override environment defaults across reloads.
  if (saved === 'null') return null;
  const credentials = normalizeCredentials(parseJson(saved));
  if (credentials) return credentials;
  const environment = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return normalizeCredentials({ url: environment?.VITE_SUPABASE_URL, anonKey: environment?.VITE_SUPABASE_ANON_KEY, roomId: 'default' });
}
export function saveSupabaseCreds(creds: SupabaseCredentials | null): void {
  if (creds === null) { setStored(STORAGE_KEYS.credentials, 'null'); return; }
  const valid = normalizeCredentials(creds);
  if (!valid) throw new Error('请填写有效的 Supabase URL、密钥和房间 ID（仅限字母、数字、下划线和短横线）。');
  setStored(STORAGE_KEYS.credentials, JSON.stringify(valid));
}
export function encodeShareSyncUrl(baseUrl: string, creds: SupabaseCredentials | null): string {
  const url = new URL(baseUrl, typeof window === 'undefined' ? 'http://localhost/' : window.location.href);
  url.searchParams.delete('sb');
  const hash = url.hash.slice(1);
  const question = hash.indexOf('?');
  const params = hashParameters(url);
  if (params.has('sb')) {
    params.delete('sb');
    const tail = params.toString();
    const prefix = question >= 0 ? hash.slice(0, question) : '';
    url.hash = prefix ? `${prefix}${tail ? `?${tail}` : ''}` : tail;
  }
  if (creds) {
    const valid = normalizeCredentials(creds);
    if (!valid) throw new Error('同步设置无效，无法生成分享链接。');
    url.searchParams.set('sb', encodeBase64Url(valid));
  }
  return url.toString();
}
function makeClient(creds: SupabaseCredentials): SupabaseClient {
  return createClient(creds.url, creds.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const controller = new AbortController();
        const upstream = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : undefined);
        const abort = () => controller.abort();
        if (upstream?.aborted) controller.abort(); else upstream?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(abort, 15000);
        try { return await fetch(input, { ...init, signal: controller.signal }); }
        finally { clearTimeout(timer); upstream?.removeEventListener('abort', abort); }
      },
    },
  });
}
export async function testSupabaseConnection(creds: SupabaseCredentials): Promise<{ ok: boolean; message: string }> {
  const valid = normalizeCredentials(creds);
  if (!valid) return { ok: false, message: '请检查 Supabase URL、anon / publishable key，以及房间 ID 的格式。' };
  const client = makeClient(valid);
  try {
    const results = await Promise.all([
      client.from('arcade_rooms').select('room_id').eq('room_id', valid.roomId || 'default').limit(1),
      client.from('arcade_games').select('id').eq('room_id', valid.roomId || 'default').limit(1),
    ]);
    for (const result of results) if (result.error) throw result.error;
    return { ok: true, message: '连接成功，房间数据将自动同步。' };
  } catch (error) { return { ok: false, message: describeQueueError(error) }; }
  finally { await client.removeAllChannels(); }
}

function toRows(snapshot: ArcadeSnapshot, roomId: string): Rows {
  const data = inspectSnapshot(snapshot);
  return {
    arcade_rooms: [{ room_id: roomId, room_name: data.settings.roomName, admin_passcode: data.settings.adminPasscode, voice_enabled: data.settings.voiceEnabledByDefault, updated_at: data._roomUpdatedAt ?? data.updatedAt ?? new Date(0).toISOString() }],
    arcade_games: data.games.map((game) => ({ room_id: roomId, id: game.id, name: game.name, short_name: game.shortName, subtitle: game.subtitle ?? '', icon_type: game.iconType ?? 'generic', accent_color: game.accentColor, cabinet_count: game.cabinetCount, supports_duo: game.supportsDuo, require_solo_remark: game.requireSoloRemark, sort_order: game.sortOrder })),
    arcade_cabinets: data.cabinets.map((cabinet) => ({ room_id: roomId, id: cabinet.id, game_id: cabinet.gameId, cabinet_number: cabinet.cabinetNumber, label: cabinet.label, status: cabinet.status, current_entry_id: cabinet.currentEntryId ?? null, current_players: [...cabinet.currentPlayers], current_player_remarks: [...(cabinet.currentPlayerRemarks ?? [])], current_player_client_tokens: [...(cabinet.currentPlayerClientTokens ?? [])], current_play_mode: cabinet.currentPlayMode ?? null, current_remark: cabinet.currentRemark ?? '', started_at: cabinet.startedAt ?? null })),
    arcade_queue: data.queue.map((entry) => ({ room_id: roomId, id: entry.id, game_id: entry.gameId, players: [...entry.players], player_remarks: [...(entry.playerRemarks ?? [])], player_client_tokens: [...(entry.playerClientTokens ?? [])], away: entry.away === true, keep_together: entry.keepTogether === true, player_order_keys: [...(entry.playerOrderKeys ?? [])], play_mode: entry.playMode, seeking_pair: entry.seekingPair === true, remark: entry.remark ?? '', position: entry.position, deferred_count: entry.deferredCount ?? 0, client_token: entry.clientToken ?? '', created_at: entry.createdAt })),
    arcade_announcements: data.announcements.map((event) => ({ room_id: roomId, id: event.id, game_id: event.gameId, game_name: event.gameName, cabinet_label: event.cabinetLabel, phase: event.phase ?? 'playing', players: [...event.players], play_mode: event.playMode, remark: event.remark ?? '', created_at: event.createdAt })),
  };
}
function text(row: DbRow, key: string, fallback = ''): string { return typeof row[key] === 'string' ? row[key] as string : fallback; }
function number(row: DbRow, key: string, fallback = 0): number { const value = Number(row[key]); return Number.isFinite(value) ? value : fallback; }
function names(row: DbRow, key: string): string[] { const value = row[key]; return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; }
function date(row: DbRow, key: string): string | null { const value = text(row, key); const time = Date.parse(value); return Number.isFinite(time) ? new Date(time).toISOString() : null; }
function fromRows(rows: Rows): ArcadeSnapshot {
  const base = createInitialSnapshot();
  const defaults = inspectSnapshot(base);
  const room = rows.arcade_rooms[0];
  const roomUpdatedAt = room ? date(room, 'updated_at') ?? new Date(0).toISOString() : new Date(0).toISOString();
  const snapshot: SnapshotView = {
    games: rows.arcade_games.map((row) => ({ id: text(row, 'id'), name: text(row, 'name'), shortName: text(row, 'short_name'), subtitle: text(row, 'subtitle'), iconType: text(row, 'icon_type', 'generic'), accentColor: text(row, 'accent_color', '#0E7AE6'), cabinetCount: number(row, 'cabinet_count', 1), supportsDuo: row.supports_duo === true, requireSoloRemark: row.require_solo_remark === true, sortOrder: number(row, 'sort_order', 1) })).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
    cabinets: rows.arcade_cabinets.map((row) => ({ id: text(row, 'id'), gameId: text(row, 'game_id'), cabinetNumber: number(row, 'cabinet_number', 1), label: text(row, 'label'), status: text(row, 'status', 'idle'), currentEntryId: text(row, 'current_entry_id') || null, currentPlayers: names(row, 'current_players'), currentPlayerRemarks: names(row, 'current_player_remarks'), currentPlayerClientTokens: names(row, 'current_player_client_tokens'), currentPlayMode: text(row, 'current_play_mode') || null, currentRemark: text(row, 'current_remark'), startedAt: date(row, 'started_at') })).sort((a, b) => a.gameId.localeCompare(b.gameId) || a.cabinetNumber - b.cabinetNumber),
    queue: rows.arcade_queue.map((row) => ({ id: text(row, 'id'), gameId: text(row, 'game_id'), players: names(row, 'players'), playerRemarks: names(row, 'player_remarks'), playerClientTokens: names(row, 'player_client_tokens'), away: row.away === true, keepTogether: row.keep_together === true, playerOrderKeys: names(row, 'player_order_keys'), playMode: text(row, 'play_mode', 'solo'), seekingPair: row.seeking_pair === true, remark: text(row, 'remark'), position: number(row, 'position'), deferredCount: number(row, 'deferred_count'), clientToken: text(row, 'client_token'), createdAt: date(row, 'created_at') ?? new Date(0).toISOString() })).sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    announcements: rows.arcade_announcements.map((row) => ({ id: text(row, 'id'), gameId: text(row, 'game_id'), gameName: text(row, 'game_name'), cabinetLabel: text(row, 'cabinet_label'), phase: row.phase === 'calling' ? 'calling' as const : 'playing' as const, players: names(row, 'players'), playMode: text(row, 'play_mode', 'solo'), remark: text(row, 'remark'), createdAt: date(row, 'created_at') ?? new Date(0).toISOString() })).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    settings: room ? { ...defaults.settings, roomName: text(room, 'room_name', defaults.settings.roomName), adminPasscode: text(room, 'admin_passcode', defaults.settings.adminPasscode), voiceEnabledByDefault: room.voice_enabled === true } : defaults.settings,
    updatedAt: roomUpdatedAt,
    _roomUpdatedAt: roomUpdatedAt,
  };
  return { ...base, ...snapshot } as unknown as ArcadeSnapshot;
}
function rowKey(table: TableName, row: DbRow): string { return text(row, table === 'arcade_rooms' ? 'room_id' : 'id'); }
function buildChanges(next: ArcadeSnapshot, previous: ArcadeSnapshot, roomId: string, hint: OperationHint = { type: 'replaceAll' }, rawBefore?: Rows): Change[] {
  const before = toRows(previous, roomId);
  const after = toRows(next, roomId);
  const cabinet = inspectSnapshot(previous).cabinets.find((item) => item.id === hint.cabinetId);
  const queueEntry = inspectSnapshot(previous).queue.find((item) => item.id === hint.entryId);
  const gameId = hint.gameId ?? cabinet?.gameId ?? queueEntry?.gameId;
  const queueTables: readonly TableName[] = ['arcade_cabinets', 'arcade_queue', 'arcade_announcements'];
  const groups: Record<string, readonly TableName[]> = {
    enqueue: queueTables, removeEntry: queueTables, updateEntry: queueTables,
    leaveDuoPlayer: queueTables, joinPair: queueTables, convertSoloToSeeking: queueTables,
    defer: queueTables, resumeEntry: queueTables, finishPlayer: queueTables,
    move: queueTables, clearGame: queueTables, clearAll: queueTables,
    callNext: ['arcade_cabinets', 'arcade_queue', 'arcade_announcements'],
    seatEntry: ['arcade_cabinets', 'arcade_queue', 'arcade_announcements'],
    finish: ['arcade_cabinets', 'arcade_queue', 'arcade_announcements'],
    finishAndRequeue: ['arcade_cabinets', 'arcade_queue', 'arcade_announcements'],
    upsertGame: ['arcade_games', 'arcade_cabinets', 'arcade_queue', 'arcade_announcements'],
    deleteGame: ['arcade_games', 'arcade_cabinets', 'arcade_queue', 'arcade_announcements'],
    settings: ['arcade_rooms'], replaceAll: TABLES,
  };
  const tables = groups[hint.type];
  if (!tables) throw new Error(`不支持的排队操作：${hint.type}`);
  const changes: Change[] = [];
  for (const table of tables) {
    const oldRows = new Map(before[table].map((row) => [rowKey(table, row), row]));
    const newRows = new Map(after[table].map((row) => [rowKey(table, row), row]));
    for (const id of new Set([...oldRows.keys(), ...newRows.keys()])) {
      const oldRow = oldRows.get(id) ?? null;
      let newRow = newRows.get(id) ?? null;
      if (table === 'arcade_rooms' && oldRow && newRow) {
        const oldSettings = { ...oldRow, updated_at: null };
        const newSettings = { ...newRow, updated_at: null };
        if (equal(oldSettings, newSettings)) continue;
        newRow = { ...newRow, updated_at: new Date().toISOString() };
      }
      if (equal(oldRow, newRow)) continue;
      const operation = !oldRow ? 'insert' : !newRow ? 'delete' : 'update';
      // Personal split/resume/repacking can legitimately insert and delete multiple rows.
      // Keep the full game-scoped delta; optimistic before-images still prevent stale overwrites.
      if (hint.type !== 'replaceAll' && hint.type !== 'clearAll' && gameId && table !== 'arcade_rooms') {
        const row = newRow ?? oldRow;
        if (!row || (table === 'arcade_games' ? row.id : row.game_id) !== gameId) continue;
      }
      // Calling mirrors on any cabinet in this game can change during FIFO repacking.
      // Normal queue operations append events; never rewrite or prune prior announcements.
      if (table === 'arcade_announcements' && !['replaceAll', 'deleteGame'].includes(hint.type) && operation !== 'insert') continue;
      // Diff normalized transport values, but migrate using the exact fetched before-image.
      // This avoids rewriting unrelated rows merely for PostgreSQL timestamp formatting.
      const beforeImage = rawBefore && oldRow
        ? rawBefore[table].find((row) => rowKey(table, row) === id) ?? oldRow
        : oldRow;
      changes.push({ table, operation, before: beforeImage, after: newRow });
    }
  }
  return changes;
}
function applyLocalChanges(current: ArcadeSnapshot, changes: Change[]): ArcadeSnapshot {
  const rows = toRows(current, 'local');
  for (const change of changes) {
    const target = change.after ?? change.before;
    if (!target) continue;
    const key = rowKey(change.table, target);
    const index = rows[change.table].findIndex((row) => rowKey(change.table, row) === key);
    const actual = rows[change.table][index] ?? null;
    if (equal(actual, change.after)) continue;
    if (!equal(actual, change.before)) throw new Error('排队状态刚刚发生变化，请刷新后重试。');
    if (index >= 0) rows[change.table].splice(index, 1);
    if (change.after) rows[change.table].push(change.after);
  }
  const merged = fromRows(rows);
  assertUniquePlayers(merged);
  return merged;
}
function assertUniquePlayers(snapshot: ArcadeSnapshot): void {
  const seenByGame = new Map<string, Set<string>>();
  const check = (gameId: string, players: readonly string[]) => {
    let seen = seenByGame.get(gameId);
    if (!seen) { seen = new Set(); seenByGame.set(gameId, seen); }
    for (const player of players) {
      const key = player.trim().normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
      if (seen.has(key)) {
        throw Object.assign(new Error('ARCADE_DUPLICATE_PLAYER: 同一游戏的玩家昵称不能重复排卡。'), { code: '23505' });
      }
      seen.add(key);
    }
  };
  // Calling is a live mirror of its queue entry, not a second player reservation.
  for (const cabinet of snapshot.cabinets) {
    if (cabinet.status === 'playing') check(cabinet.gameId, cabinet.currentPlayers);
  }
  for (const entry of snapshot.queue) check(entry.gameId, entry.players);
}
function validSnapshot(value: unknown): value is ArcadeSnapshot {
  const candidate = record(value);
  if (!candidate || !record(candidate.settings)) return false;
  const settings = record(candidate.settings);
  if (typeof settings?.roomName !== 'string' || typeof settings.adminPasscode !== 'string' || typeof settings.voiceEnabledByDefault !== 'boolean') return false;
  for (const key of ['games', 'cabinets', 'queue', 'announcements']) {
    const items = candidate[key];
    if (!Array.isArray(items) || !items.every((item: unknown) => typeof record(item)?.id === 'string')) return false;
  }
  try { toRows(value as ArcadeSnapshot, 'local'); return true; } catch { return false; }
}
function readLocal(): ArcadeSnapshot {
  const parsed = parseJson(getStored(STORAGE_KEYS.snapshot));
  if (validSnapshot(parsed)) {
    const clean = sanitizeDuplicatePlayers({
      ...parsed,
      announcements: parsed.announcements.map((event) => ({ ...event, phase: event.phase ?? 'playing' })),
    });
    // Migrate legacy saves once. Do not sanitize a newly merged write: reject duplicates instead.
    if (!equal(parsed, clean)) setStored(STORAGE_KEYS.snapshot, JSON.stringify(clean));
    return clean;
  }
  const initial = createInitialSnapshot();
  setStored(STORAGE_KEYS.snapshot, JSON.stringify(initial));
  return initial;
}
function serializeOperations() {
  let tail: Promise<unknown> = Promise.resolve();
  return function serial<T>(task: () => Promise<T> | T): Promise<T> {
    const result = tail.then(task, task);
    tail = result.catch(() => undefined);
    return result;
  };
}

export function createLocalQueueStore(): QueueStore {
  const serial = serializeOperations();
  const listeners = new Set<{ snapshot: (value: ArcadeSnapshot) => void; status: (value: SyncStatus) => void }>();
  let channel: BroadcastChannel | null = null;
  let removeStorageListener: (() => void) | null = null;
  const emit = (snapshot: ArcadeSnapshot) => {
    for (const listener of listeners) {
      try { listener.snapshot(snapshot); } catch { /* Consumer isolation. */ }
    }
  };
  const receive = () => { void serial(() => { emit(readLocal()); }).catch(() => undefined); };
  const start = () => {
    if (typeof window === 'undefined') return;
    try {
      if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = receive;
      }
    } catch { channel = null; }
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.snapshot || event.key === null) {
        if (event.newValue !== null && event.key === STORAGE_KEYS.snapshot) memoryStorage.set(STORAGE_KEYS.snapshot, event.newValue);
        else memoryStorage.delete(STORAGE_KEYS.snapshot);
        receive();
      }
    };
    window.addEventListener('storage', onStorage);
    removeStorageListener = () => window.removeEventListener('storage', onStorage);
  };
  return {
    mode: 'local',
    load: () => serial(readLocal),
    subscribe(onSnapshot, onStatus) {
      const listener = { snapshot: onSnapshot, status: onStatus };
      if (listeners.size === 0) start();
      listeners.add(listener);
      onStatus(syncStatus('local'));
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          channel?.close(); channel = null;
          removeStorageListener?.(); removeStorageListener = null;
        }
      };
    },
    commit(nextSnapshot, prevSnapshot, hint) {
      return serial(async () => {
        const update = () => {
          const next = applyLocalChanges(readLocal(), buildChanges(nextSnapshot, prevSnapshot, 'local', hint));
          setStored(STORAGE_KEYS.snapshot, JSON.stringify(next));
          try { channel?.postMessage({ type: 'snapshot-changed' }); } catch { /* Storage events remain available. */ }
          emit(next);
          return next;
        };
        // Web Locks serialize read/merge/write across same-origin tabs when supported.
        if (typeof navigator !== 'undefined' && navigator.locks) {
          return navigator.locks.request(`${CHANNEL_NAME}:write`, update);
        }
        return update();
      });
    },
  };
}

export function createSupabaseQueueStore(creds: SupabaseCredentials): QueueStore {
  const valid = normalizeCredentials(creds);
  if (!valid) throw new Error('Supabase 连接设置无效。');
  const roomId = valid.roomId || 'default';
  const client = makeClient(valid);
  const serial = serializeOperations();
  let initialized = false;
  async function fetchTable(table: TableName): Promise<DbRow[]> {
    const all: DbRow[] = [];
    // Stay below Supabase's usual 1,000-row response cap and never silently truncate a queue.
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      // Explicit columns diagnose missing upgrades even when the affected table is empty.
      // [] metadata is intentional legacy fallback, distinct from a player's explicit empty string.
      const columns = table === 'arcade_announcements' ? '*,phase'
        : table === 'arcade_queue' ? '*,player_remarks,player_client_tokens,away,keep_together,player_order_keys'
        : table === 'arcade_cabinets' ? '*,current_player_remarks,current_player_client_tokens' : '*';
      const response = await client.from(table).select(columns).eq('room_id', roomId)
        .order(table === 'arcade_rooms' ? 'room_id' : 'id').range(offset, offset + pageSize - 1);
      if (response.error) throw response.error;
      const page = response.data as unknown as DbRow[];
      all.push(...page);
      if (page.length < pageSize) break;
    }
    return all;
  }
  async function fetchRows(): Promise<Rows> {
    const values = await Promise.all(TABLES.map((table) => fetchTable(table)));
    return Object.fromEntries(TABLES.map((table, index) => [table, values[index] ?? []])) as Rows;
  }
  async function seedIfNeeded(rows: Rows): Promise<boolean> {
    const seed = toRows(createInitialSnapshot(), roomId);
    let changed = false;
    if (rows.arcade_rooms.length === 0) {
      const result = await client.from('arcade_rooms').upsert(seed.arcade_rooms, { onConflict: 'room_id', ignoreDuplicates: true });
      if (result.error) throw result.error;
      changed = true;
    }
    if (rows.arcade_games.length === 0) {
      // Ignore duplicates: two clients opening an empty room cannot overwrite each other's seed.
      for (const table of ['arcade_games', 'arcade_cabinets'] as const) {
        if (seed[table].length === 0) continue;
        const result = await client.from(table).upsert(seed[table], { onConflict: 'room_id,id', ignoreDuplicates: true });
        if (result.error) throw result.error;
      }
      changed = true;
    }
    return changed;
  }
  async function loadInternal(): Promise<ArcadeSnapshot> {
    let rows = await fetchRows();
    if (!initialized) {
      if (await seedIfNeeded(rows)) rows = await fetchRows();
      initialized = true;
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const raw = fromRows(rows);
      const clean = sanitizeDuplicatePlayers(raw);
      if (equal(raw, clean)) return raw;
      const changes = buildChanges(clean, raw, roomId, { type: 'replaceAll' }, rows);
      const result = await client.rpc('arcade_apply_changes', { p_room_id: roomId, p_changes: changes });
      if (result.error && (errorCode(result.error) !== '40001' || attempt === 2)) throw result.error;
      // On a conflict, recompute from fresh before-images; never force an old migration through.
      // Successful migrations are refetched too, so callers see the persisted server snapshot.
      rows = await fetchRows();
    }
    return fromRows(rows);
  }
  const store: QueueStore = {
    mode: 'supabase',
    load: () => serial(loadInternal),
    subscribe(onSnapshot, onStatus) {
      let active = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let reloading = false;
      let reloadAgain = false;
      let lastStatus: string | null = null;
      const status = (value: 'connecting' | 'connected' | 'error') => {
        if (!active || lastStatus === value) return;
        lastStatus = value;
        try { onStatus(syncStatus(value)); } catch { /* Consumer isolation. */ }
      };
      const reload = async () => {
        if (!active) return;
        if (reloading) { reloadAgain = true; return; }
        reloading = true;
        try {
          const snapshot = await store.load();
          if (active) { onSnapshot(snapshot); status('connected'); }
        } catch { status('error'); }
        finally {
          reloading = false;
          if (active && reloadAgain) { reloadAgain = false; schedule(); }
        }
      };
      const schedule = () => {
        if (!active) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => { timer = undefined; void reload(); }, 120);
      };
      status('connecting');
      let channel = client.channel(`rhythm-queue:${roomId}:${createId('sub')}`);
      for (const table of TABLES) {
        channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `room_id=eq.${roomId}` }, schedule);
      }
      channel.subscribe((state) => {
        if (!active) return;
        if (state === 'SUBSCRIBED') { status('connected'); schedule(); }
        else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') status('error');
      });
      // Also reconciles filtered DELETE events, which Realtime may not deliver with a room filter.
      // Keeping this gentle poll while connected covers missed events and sleeping mobile tabs too.
      const heartbeat = setInterval(() => { void reload(); }, 15000);
      const onWake = () => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') schedule();
      };
      if (typeof window !== 'undefined') window.addEventListener('online', onWake);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onWake);
      return () => {
        active = false;
        if (timer !== undefined) clearTimeout(timer);
        clearInterval(heartbeat);
        if (typeof window !== 'undefined') window.removeEventListener('online', onWake);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onWake);
        void client.removeChannel(channel).catch(() => undefined);
      };
    },
    commit(nextSnapshot, prevSnapshot, hint) {
      return serial(async () => {
        const changes = buildChanges(nextSnapshot, prevSnapshot, roomId, hint);
        if (changes.length > 0) {
          // One transaction, targeted rows only; there is no delete-room/reinsert-snapshot path.
          const result = await client.rpc('arcade_apply_changes', { p_room_id: roomId, p_changes: changes });
          if (result.error) throw result.error;
        }
        return loadInternal();
      });
    },
  };
  return store;
}
