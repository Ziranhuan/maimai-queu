import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import schemaSource from '../../../supabase/schema.sql?raw';
import { createInitialSnapshot } from '../defaults';
import {
  callNextToCabinet, clearGameQueue, convertSoloToSeekingPair, deferQueueEntry,
  enqueueEntry, finishAndRequeue, finishCabinetPlayer, joinSeekingPair, leaveDuoPlayer, removeQueueEntry,
  resumeQueueEntry, seatSpecificEntryToCabinet, updateQueueEntry,
} from '../queueEngine';
import {
  createLocalQueueStore, createSupabaseQueueStore, describeQueueError, STORAGE_KEYS,
} from '../storageAdapter';
import { SUPABASE_SCHEMA_SQL } from '../supabaseSql';
import type { ArcadeSnapshot, EngineResult, QueueEntry } from '../../types/queue';
import type { OperationHint, QueueStore } from '../storageAdapter';

const { createClientMock } = vi.hoisted(() => ({ createClientMock: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: createClientMock }));

const GAME = 'maimai';
const CAB1 = 'maimai-cabinet-1';
const CAB2 = 'maimai-cabinet-2';
let local: Map<string, string>;
let setItem: ReturnType<typeof vi.fn>;

function success(result: EngineResult): Extract<EngineResult, { ok: true }> {
  if (!result.ok) throw new Error(result.error);
  return result;
}
function add(snapshot: ArcadeSnapshot, name: string, gameId = GAME): ArcadeSnapshot {
  return success(enqueueEntry(snapshot, gameId, { playMode: 'solo', player1: name, remark: '单刷' }, name)).snapshot;
}
function seeking(snapshot: ArcadeSnapshot, name: string): ArcadeSnapshot {
  return success(enqueueEntry(snapshot, GAME, { playMode: 'solo', player1: name, seekingPair: true, remark: `${name}的备注` }, `device-${name}`)).snapshot;
}
function orderKeys(snapshot: ArcadeSnapshot): Record<string, string> {
  return Object.fromEntries(snapshot.queue.flatMap((entry) => entry.players.map((name, index) => [name, entry.playerOrderKeys?.[index] ?? ''])));
}
function cabinet(snapshot: ArcadeSnapshot, id = CAB1) {
  return snapshot.cabinets.find((item) => item.id === id)!;
}
async function commit(store: QueueStore, before: ArcadeSnapshot, result: EngineResult, hint: OperationHint) {
  return store.commit(success(result).snapshot, before, hint);
}
function seedLocal(snapshot: ArcadeSnapshot): void {
  local.set(STORAGE_KEYS.snapshot, JSON.stringify(snapshot));
}
function legacyEntry(id: string, gameId: string, players: string[], position: number): QueueEntry {
  return {
    id, gameId, players, position, playMode: players.length === 2 ? 'duo' : 'solo',
    seekingPair: false, remark: '旧备注', deferredCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z', clientToken: id,
  };
}

beforeEach(() => {
  local = new Map([[STORAGE_KEYS.snapshot, JSON.stringify(createInitialSnapshot())]]);
  setItem = vi.fn((key: string, value: string) => { local.set(key, value); });
  vi.stubGlobal('window', {
    localStorage: { getItem: (key: string) => local.get(key) ?? null, setItem, removeItem: (key: string) => { local.delete(key); } },
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  });
  vi.stubGlobal('navigator', {});
  createClientMock.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('local transaction uniqueness', () => {
  it('rejects one of two stale devices submitting the same normalized nickname without dropping the first queue', async () => {
    const first = createLocalQueueStore();
    const second = createLocalQueueStore();
    const [beforeA, beforeB] = await Promise.all([first.load(), second.load()]);
    const results = await Promise.allSettled([
      first.commit(add(beforeA, 'Alice  Bob'), beforeA, { type: 'enqueue', gameId: GAME }),
      second.commit(add(beforeB, ' ＡＬＩＣＥ\tBob '), beforeB, { type: 'enqueue', gameId: GAME }),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    const rejected = results[1] as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: '23505' });
    expect(describeQueueError(rejected.reason)).toContain('同一游戏');
    const persisted = await first.load();
    expect(persisted.queue).toHaveLength(1);
    expect(persisted.queue[0].players).toEqual(['Alice  Bob']);
  });

  it('merges stale devices using the same nickname in different games', async () => {
    const first = createLocalQueueStore();
    const second = createLocalQueueStore();
    const [beforeA, beforeB] = await Promise.all([first.load(), second.load()]);
    await Promise.all([
      first.commit(add(beforeA, '同名玩家'), beforeA, { type: 'enqueue', gameId: GAME }),
      second.commit(add(beforeB, '同名玩家', 'chunithm'), beforeB, { type: 'enqueue', gameId: 'chunithm' }),
    ]);
    expect((await first.load()).queue.map((entry) => entry.gameId).sort()).toEqual(['chunithm', GAME]);
  });

  it('rejects a stale enqueue after that player has started playing', async () => {
    const first = createLocalQueueStore();
    const second = createLocalQueueStore();
    const [beforeA, beforeB] = await Promise.all([first.load(), second.load()]);
    let current = await first.commit(add(beforeA, 'Alice'), beforeA, { type: 'enqueue', gameId: GAME });
    current = await commit(first, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    current = await commit(first, current, seatSpecificEntryToCabinet(current, CAB1, cabinet(current).currentEntryId!), { type: 'seatEntry', cabinetId: CAB1 });
    await expect(second.commit(add(beforeB, 'alice'), beforeB, { type: 'enqueue', gameId: GAME })).rejects.toMatchObject({ code: '23505' });
    expect((await first.load()).queue).toEqual([]);
    expect(cabinet(await first.load()).currentPlayers).toEqual(['Alice']);
  });

  it('rejects identical normalized players inside one group and leaves storage unchanged', async () => {
    const store = createLocalQueueStore();
    const before = await store.load();
    const next = structuredClone(before);
    next.queue.push(legacyEntry('invalid-duo', GAME, ['A', 'Ａ'], 1));
    const saved = local.get(STORAGE_KEYS.snapshot);
    await expect(store.commit(next, before, { type: 'enqueue', gameId: GAME })).rejects.toMatchObject({ code: '23505' });
    expect(local.get(STORAGE_KEYS.snapshot)).toBe(saved);
  });
});

describe('calling mirrors and announcement phases', () => {
  it('round-trips calling, defer, confirmation and requeue without auto-starting NEXT', async () => {
    seedLocal(add(add(createInitialSnapshot(), '甲'), '乙'));
    const store = createLocalQueueStore();
    let current = await store.load();
    current = await commit(store, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    const firstId = cabinet(current).currentEntryId!;
    expect(cabinet(current)).toMatchObject({ status: 'calling', currentPlayers: ['甲'], startedAt: null });
    expect(current.queue).toHaveLength(2);
    expect(current.announcements[0].phase).toBe('calling');
    current = await commit(store, current, deferQueueEntry(current, firstId), { type: 'defer', entryId: firstId });
    expect(cabinet(current)).toMatchObject({ status: 'calling', currentPlayers: ['乙'] });
    expect(current.queue.find((entry) => entry.players[0] === '甲')).toMatchObject({ away: true, deferredCount: 1 });
    expect(current.announcements.filter((event) => event.phase === 'calling')).toHaveLength(2);
    current = await commit(store, current, seatSpecificEntryToCabinet(current, CAB1, cabinet(current).currentEntryId!), { type: 'seatEntry', cabinetId: CAB1 });
    expect(cabinet(current).status).toBe('playing');
    expect(current.queue.map((entry) => entry.players)).toEqual([['甲']]);
    expect(current.announcements.some((event) => event.phase === 'playing' && event.players[0] === '乙')).toBe(true);
    current = await commit(store, current, finishAndRequeue(current, CAB1, '乙'), { type: 'finishAndRequeue', cabinetId: CAB1 });
    expect(cabinet(current)).toMatchObject({ status: 'idle', currentPlayers: [], startedAt: null });
    expect(current.queue.map((entry) => entry.players)).toEqual([['甲'], ['乙']]);
    expect(current.queue.find((entry) => entry.players[0] === '甲')?.away).toBe(true);
  });

  it('refreshes edits and releases a deleted calling entry without changing historical events', async () => {
    seedLocal(add(createInitialSnapshot(), '甲'));
    const store = createLocalQueueStore();
    let current = await store.load();
    current = await commit(store, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    const entryId = cabinet(current).currentEntryId!;
    const history = structuredClone(current.announcements);
    current = await commit(store, current, updateQueueEntry(current, entryId, { playMode: 'solo', player1: '改名', remark: '新备注' }), { type: 'updateEntry', entryId });
    expect(cabinet(current)).toMatchObject({ status: 'calling', currentPlayers: ['改名'], currentRemark: '新备注' });
    expect(history.map((event) => current.announcements.find((item) => item.id === event.id))).toEqual(history);
    expect(current.announcements.some((event) => event.phase === 'calling' && event.players[0] === '改名' && event.remark === '新备注')).toBe(true);
    const updatedHistory = structuredClone(current.announcements);
    current = await commit(store, current, removeQueueEntry(current, entryId), { type: 'removeEntry', entryId });
    expect(cabinet(current)).toMatchObject({ status: 'idle', currentEntryId: null, currentPlayers: [] });
    expect(current.announcements).toEqual(updatedHistory);
  });

  it('refreshes a calling group during join, leave and solo conversion', async () => {
    const seeking = success(enqueueEntry(createInitialSnapshot(), GAME, { playMode: 'solo', player1: '甲', seekingPair: true }, '甲')).snapshot;
    seedLocal(seeking);
    const store = createLocalQueueStore();
    let current = await store.load();
    current = await commit(store, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    const entryId = cabinet(current).currentEntryId!;
    current = await commit(store, current, joinSeekingPair(current, entryId, '乙'), { type: 'joinPair', entryId });
    expect(cabinet(current)).toMatchObject({ currentPlayers: ['甲', '乙'], currentPlayMode: 'duo' });
    current = await commit(store, current, leaveDuoPlayer(current, entryId, 1), { type: 'leaveDuoPlayer', entryId });
    expect(cabinet(current)).toMatchObject({ currentPlayers: ['甲'], currentPlayMode: 'solo' });
    current = await commit(store, current, updateQueueEntry(current, entryId, { playMode: 'solo', player1: '甲', remark: '单刷' }), { type: 'updateEntry', entryId });
    current = await commit(store, current, convertSoloToSeekingPair(current, entryId), { type: 'convertSoloToSeeking', entryId });
    expect(cabinet(current)).toMatchObject({ currentPlayers: ['甲'], currentRemark: '单刷', currentPlayerRemarks: ['单刷'] });
    current = await store.commit(success(enqueueEntry(current, GAME, { playMode: 'solo', player1: '丙', seekingPair: true }, '丙')).snapshot, current, { type: 'enqueue', gameId: GAME });
    expect(cabinet(current).currentPlayers).toEqual(['甲']);
    expect(current.queue.find((entry) => entry.players[0] === '丙')).toMatchObject({ seekingPair: true, away: false });
  });

  it('keeps a whole requeue together and never changes the other cabinet calling group', async () => {
    let initial = success(enqueueEntry(createInitialSnapshot(), GAME, { playMode: 'duo', player1: '甲', player2: '乙' }, 'duo')).snapshot;
    initial = success(callNextToCabinet(initial, CAB1)).snapshot;
    initial = success(seatSpecificEntryToCabinet(initial, CAB1, cabinet(initial).currentEntryId!)).snapshot;
    initial = success(enqueueEntry(initial, GAME, { playMode: 'solo', player1: '丙', seekingPair: true }, '丙')).snapshot;
    initial = success(callNextToCabinet(initial, CAB2)).snapshot;
    seedLocal(initial);
    const store = createLocalQueueStore();
    const before = await store.load();
    const next = await commit(store, before, finishAndRequeue(before, CAB1, 'duo'), { type: 'finishAndRequeue', cabinetId: CAB1 });
    expect(cabinet(next, CAB1).status).toBe('idle');
    expect(cabinet(next, CAB2)).toMatchObject({ status: 'calling', currentPlayers: ['丙'], currentPlayMode: 'solo' });
    expect(next.queue.flatMap((entry) => entry.players)).toEqual(['丙', '甲', '乙']);
    expect(next.queue.find((entry) => entry.players.includes('甲'))).toMatchObject({ players: ['甲', '乙'], keepTogether: true });
  });

  it('clears only the selected game and releases its calling mirrors', async () => {
    let initial = add(add(createInitialSnapshot(), '甲'), '甲', 'chunithm');
    initial = success(callNextToCabinet(initial, CAB1)).snapshot;
    initial = success(callNextToCabinet(initial, 'chunithm-cabinet-1')).snapshot;
    seedLocal(initial);
    const store = createLocalQueueStore();
    const before = await store.load();
    const next = await commit(store, before, clearGameQueue(before, GAME), { type: 'clearGame', gameId: GAME });
    expect(cabinet(next).status).toBe('idle');
    expect(cabinet(next, 'chunithm-cabinet-1').status).toBe('calling');
    expect(next.queue.map((entry) => entry.gameId)).toEqual(['chunithm']);
  });
});

describe('per-player metadata across devices', () => {
  it('preserves each player remark and owner through pairing, calling, leaving, seating and requeue', async () => {
    const first = createLocalQueueStore();
    const second = createLocalQueueStore();
    let current = await first.load();
    current = await commit(first, current, enqueueEntry(current, GAME, { playMode: 'solo', player1: '甲', seekingPair: true, remark: '甲的备注' }, 'device-A'), { type: 'enqueue', gameId: GAME });
    current = await second.load();
    current = await commit(second, current, enqueueEntry(current, GAME, { playMode: 'solo', player1: '乙', seekingPair: true, remark: '乙的备注' }, 'device-B'), { type: 'enqueue', gameId: GAME });
    current = await first.load();
    expect(current.queue[0]).toMatchObject({ players: ['甲', '乙'], playerRemarks: ['甲的备注', '乙的备注'], playerClientTokens: ['device-A', 'device-B'] });
    current = await commit(first, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    current = await second.load();
    expect(cabinet(current)).toMatchObject({ currentPlayerRemarks: ['甲的备注', '乙的备注'], currentPlayerClientTokens: ['device-A', 'device-B'] });
    const entryId = cabinet(current).currentEntryId!;
    current = await commit(second, current, leaveDuoPlayer(current, entryId, 0), { type: 'leaveDuoPlayer', entryId });
    current = await first.load();
    expect(current.queue[0]).toMatchObject({ players: ['乙'], remark: '乙的备注', playerRemarks: ['乙的备注'], playerClientTokens: ['device-B'] });
    expect(cabinet(current)).toMatchObject({ currentPlayers: ['乙'], currentRemark: '乙的备注', currentPlayerRemarks: ['乙的备注'], currentPlayerClientTokens: ['device-B'] });
    current = await commit(first, current, seatSpecificEntryToCabinet(current, CAB1, entryId), { type: 'seatEntry', cabinetId: CAB1 });
    current = await second.load();
    expect(cabinet(current)).toMatchObject({ status: 'playing', currentPlayerRemarks: ['乙的备注'], currentPlayerClientTokens: ['device-B'] });
    current = await commit(second, current, finishAndRequeue(current, CAB1, 'new-requeue-actor'), { type: 'finishAndRequeue', cabinetId: CAB1 });
    expect(current.queue[0]).toMatchObject({ players: ['乙'], remark: '乙的备注', playerRemarks: ['乙的备注'], playerClientTokens: ['device-B'] });
    expect((await first.load()).queue).toEqual(current.queue);
  });
});

describe('personal away, return and finish across devices', () => {
  it('splits A away, calls B+C with their metadata, then resumes A at its original key without stealing NEXT', async () => {
    let initial = seeking(seeking(seeking(createInitialSnapshot(), '甲'), '乙'), '丙');
    initial = success(callNextToCabinet(initial, CAB1)).snapshot;
    seedLocal(initial);
    const first = createLocalQueueStore();
    const second = createLocalQueueStore();
    let current = await first.load();
    const originalKeys = orderKeys(current);
    const entryId = cabinet(current).currentEntryId!;
    current = await commit(first, current, deferQueueEntry(current, entryId, 0), { type: 'defer', entryId });
    current = await second.load();
    const away = current.queue.find((entry) => entry.players.includes('甲'))!;
    expect(away).toMatchObject({ away: true, playMode: 'solo', players: ['甲'], playerRemarks: ['甲的备注'], playerClientTokens: ['device-甲'], playerOrderKeys: [originalKeys['甲']] });
    expect(cabinet(current)).toMatchObject({ status: 'calling', currentPlayers: ['乙', '丙'], currentPlayerRemarks: ['乙的备注', '丙的备注'], currentPlayerClientTokens: ['device-乙', 'device-丙'] });
    expect(orderKeys(current)).toEqual(originalKeys);
    const called = structuredClone(cabinet(current));
    current = await commit(second, current, resumeQueueEntry(current, away.id, { clientToken: 'device-甲', nickname: '甲' }), { type: 'resumeEntry', entryId: away.id });
    expect(cabinet(current)).toEqual(called);
    expect(current.queue.find((entry) => entry.players.includes('甲'))).toMatchObject({ away: false, playerOrderKeys: [originalKeys['甲']], playerRemarks: ['甲的备注'] });
    expect(orderKeys(await first.load())).toEqual(originalKeys);
  });

  it('stores full-group away as individual solo records and stays idle when everybody is away', async () => {
    let initial = seeking(seeking(seeking(seeking(createInitialSnapshot(), '甲'), '乙'), '丙'), '丁');
    initial = success(callNextToCabinet(initial, CAB1)).snapshot;
    initial = success(callNextToCabinet(initial, CAB2)).snapshot;
    seedLocal(initial);
    const store = createLocalQueueStore();
    let current = await store.load();
    const originalKeys = orderKeys(current);
    const firstId = cabinet(current).currentEntryId!;
    current = await commit(store, current, deferQueueEntry(current, firstId, 'all'), { type: 'defer', entryId: firstId });
    const secondId = cabinet(current, CAB2).currentEntryId!;
    current = await commit(store, current, deferQueueEntry(current, secondId, 'all'), { type: 'defer', entryId: secondId });
    expect(current.queue).toHaveLength(4);
    expect(current.queue.every((entry) => entry.away && entry.playMode === 'solo' && entry.players.length === 1)).toBe(true);
    expect(orderKeys(current)).toEqual(originalKeys);
    expect(cabinet(current).status).toBe('idle');
    expect(cabinet(current, CAB2).status).toBe('idle');
    expect(callNextToCabinet(current, CAB1).ok).toBe(false);
    const repeated = success(deferQueueEntry(current, current.queue[0].id));
    expect(repeated.snapshot.queue).toEqual(current.queue);
    expect(repeated.snapshot.cabinets).toEqual(current.cabinets);
    current = await store.commit(repeated.snapshot, current, { type: 'defer', entryId: current.queue[0].id });
    const writes = setItem.mock.calls.length;
    expect(await store.load()).toEqual(current);
    expect(await store.load()).toEqual(current);
    expect(setItem).toHaveBeenCalledTimes(writes);
  });

  it('rejects a stale duplicate enqueue while the existing player is away', async () => {
    const first = createLocalQueueStore();
    const stale = createLocalQueueStore();
    const before = await first.load();
    const staleBefore = await stale.load();
    let current = await first.commit(add(before, '甲'), before, { type: 'enqueue', gameId: GAME });
    const entryId = current.queue[0].id;
    current = await commit(first, current, deferQueueEntry(current, entryId), { type: 'defer', entryId });
    expect(current.queue[0].away).toBe(true);
    await expect(stale.commit(add(staleBefore, '甲'), staleBefore, { type: 'enqueue', gameId: GAME })).rejects.toMatchObject({ code: '23505' });
    expect((await first.load()).queue).toHaveLength(1);
  });

  it('finishes only A, preserving B and the original timer, then releases on the last player', async () => {
    let initial = seeking(seeking(createInitialSnapshot(), '甲'), '乙');
    initial = success(callNextToCabinet(initial, CAB1)).snapshot;
    initial = success(seatSpecificEntryToCabinet(initial, CAB1, cabinet(initial).currentEntryId!)).snapshot;
    cabinet(initial).startedAt = '2026-01-01T01:02:03.000Z';
    seedLocal(initial);
    const first = createLocalQueueStore();
    const second = createLocalQueueStore();
    let current = await first.load();
    current = await commit(first, current, finishCabinetPlayer(current, CAB1, 0, { actor: { clientToken: 'device-甲', nickname: '甲' }, autoCallNext: false }), { type: 'finishPlayer', cabinetId: CAB1 });
    current = await second.load();
    expect(cabinet(current)).toMatchObject({ status: 'playing', currentPlayers: ['乙'], currentPlayerRemarks: ['乙的备注'], currentPlayerClientTokens: ['device-乙'], startedAt: '2026-01-01T01:02:03.000Z' });
    expect(current.queue).toEqual([]);
    current = await commit(second, current, finishCabinetPlayer(current, CAB1, 0, { actor: { clientToken: 'device-乙', nickname: '乙' }, autoCallNext: false }), { type: 'finishPlayer', cabinetId: CAB1 });
    expect(cabinet(current)).toMatchObject({ status: 'idle', currentPlayers: [], currentPlayerRemarks: [], currentPlayerClientTokens: [], startedAt: null });
    expect(cabinet(await first.load())).toEqual(cabinet(current));
  });
});

describe('legacy local migration', () => {
  it('keeps playing players and FIFO survivors, refreshes calling, defaults old events to playing, and writes only once', async () => {
    const legacy = createInitialSnapshot();
    Object.assign(cabinet(legacy), { status: 'playing', currentPlayers: ['Alice'], currentPlayMode: 'solo', currentEntryId: 'already-playing' });
    legacy.queue = [
      legacyEntry('first', GAME, ['ＡＬＩＣＥ', 'Bob'], 1),
      legacyEntry('duplicate', GAME, [' BOB '], 2),
      legacyEntry('tail', GAME, ['Carol'], 3),
      legacyEntry('other-game', 'chunithm', ['Alice'], 1),
    ];
    Object.assign(cabinet(legacy, CAB2), { status: 'calling', currentEntryId: 'first', currentPlayers: ['old mirror'], currentPlayMode: 'duo' });
    legacy.announcements = [{ id: 'legacy-event', gameId: GAME, gameName: '舞萌', cabinetLabel: '1号机', players: ['Alice'], playMode: 'solo', remark: '', createdAt: '2026-01-01T00:00:00.000Z' }];
    seedLocal(legacy);
    const store = createLocalQueueStore();
    const clean = await store.load();
    expect(clean.queue.map((entry) => entry.id)).toEqual(['first', 'tail', 'other-game']);
    expect(clean.queue[0]).toMatchObject({ players: ['Bob'], playMode: 'solo', seekingPair: true, position: 1 });
    expect(cabinet(clean, CAB2)).toMatchObject({ currentPlayers: ['Bob'], currentPlayMode: 'solo' });
    expect(clean.announcements[0].phase).toBe('playing');
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(await store.load()).toEqual(clean);
    expect(setItem).toHaveBeenCalledTimes(1);
  });
});

type MockRow = Record<string, unknown>;
type MockChange = { table: string; operation: string; before: MockRow | null; after: MockRow | null };
function mockCloud(snapshot: ArcadeSnapshot) {
  const room = 'test-room';
  const rows: Record<string, MockRow[]> = {
    arcade_rooms: [{ room_id: room, room_name: snapshot.settings.roomName, admin_passcode: snapshot.settings.adminPasscode, voice_enabled: snapshot.settings.voiceEnabledByDefault, updated_at: snapshot.updatedAt }],
    arcade_games: snapshot.games.map((game) => ({ room_id: room, id: game.id, name: game.name, short_name: game.shortName, subtitle: game.subtitle, icon_type: game.iconType, accent_color: game.accentColor, cabinet_count: game.cabinetCount, supports_duo: game.supportsDuo, require_solo_remark: game.requireSoloRemark, sort_order: game.sortOrder })),
    arcade_cabinets: snapshot.cabinets.map((item) => ({ room_id: room, id: item.id, game_id: item.gameId, cabinet_number: item.cabinetNumber, label: item.label, status: item.status, current_entry_id: item.currentEntryId, current_players: item.currentPlayers, current_player_remarks: item.currentPlayerRemarks ?? [], current_player_client_tokens: item.currentPlayerClientTokens ?? [], current_play_mode: item.currentPlayMode, current_remark: item.currentRemark, started_at: item.startedAt })),
    arcade_queue: snapshot.queue.map((item) => ({ room_id: room, id: item.id, game_id: item.gameId, players: item.players, player_remarks: item.playerRemarks ?? [], player_client_tokens: item.playerClientTokens ?? [], away: item.away === true, keep_together: item.keepTogether === true, player_order_keys: item.playerOrderKeys ?? [], play_mode: item.playMode, seeking_pair: item.seekingPair === true, remark: item.remark, position: item.position, deferred_count: item.deferredCount, client_token: item.clientToken, created_at: item.createdAt })),
    arcade_announcements: snapshot.announcements.map((item) => ({ room_id: room, id: item.id, game_id: item.gameId, game_name: item.gameName, cabinet_label: item.cabinetLabel, phase: item.phase ?? 'playing', players: item.players, play_mode: item.playMode, remark: item.remark, created_at: item.createdAt })),
  };
  const selects: Array<{ table: string; columns: string }> = [];
  const readErrors: Record<string, { code: string; message: string }> = {};
  const from = vi.fn((table: string) => {
    const query = {
      select: vi.fn((columns: string) => { selects.push({ table, columns }); return query; }),
      eq: vi.fn(() => query), order: vi.fn(() => query),
      range: vi.fn(async (start: number, end: number) => ({ data: structuredClone(rows[table].slice(start, end + 1)), error: readErrors[table] ?? null })),
    };
    return query;
  });
  const rpc = vi.fn(async (_name: string, args: { p_room_id: string; p_changes: MockChange[] }) => {
    for (const change of args.p_changes) {
      const target = change.after ?? change.before!;
      const key = change.table === 'arcade_rooms' ? 'room_id' : 'id';
      rows[change.table] = rows[change.table].filter((row) => row[key] !== target[key]);
      if (change.after) rows[change.table].push(structuredClone(change.after));
    }
    return { error: null as null | { code: string; message: string } };
  });
  createClientMock.mockReturnValue({ from, rpc });
  return { rows, from, rpc, selects, readErrors, store: createSupabaseQueueStore({ url: 'https://example.supabase.co', anonKey: 'test-key', roomId: room }) };
}

describe('cloud transport with a mocked client (not a PostgreSQL integration test)', () => {
  it('migrates old duplicate rows using their exact raw before-images and refetches the persisted result', async () => {
    const legacy = createInitialSnapshot();
    legacy.queue = [legacyEntry('first', GAME, ['Alice'], 1), legacyEntry('duplicate', GAME, ['ＡＬＩＣＥ'], 2)];
    Object.assign(cabinet(legacy), { status: 'calling', currentEntryId: 'duplicate', currentPlayers: ['ＡＬＩＣＥ'], currentPlayMode: 'solo' });
    const cloud = mockCloud(legacy);
    cloud.rows.arcade_queue[1].created_at = '2026-01-01T00:00:00+00:00';
    const rawDuplicate = structuredClone(cloud.rows.arcade_queue[1]);
    const loaded = await cloud.store.load();
    expect(loaded.queue.map((entry) => entry.id)).toEqual(['first']);
    expect(cabinet(loaded).status).toBe('idle');
    expect(cloud.rpc).toHaveBeenCalledOnce();
    const changes = cloud.rpc.mock.calls[0][1].p_changes;
    expect(changes.find((change) => change.table === 'arcade_queue' && change.operation === 'delete')?.before).toEqual(rawDuplicate);
    expect(changes.filter((change) => change.table === 'arcade_queue' && change.operation === 'delete')).toHaveLength(1);
    // Legacy metadata enrichment may also update the surviving entry, without removing it.
    expect(changes.find((change) => change.table === 'arcade_queue' && change.after?.id === 'first')?.after?.players).toEqual(['Alice']);
    expect(cloud.from).toHaveBeenCalledTimes(10);
    expect(cloud.selects.find((selection) => selection.table === 'arcade_announcements')?.columns).toContain('phase');
  });

  it('refetches after a migration conflict rather than overwriting the concurrent rename', async () => {
    const legacy = createInitialSnapshot();
    legacy.queue = [legacyEntry('first', GAME, ['Alice'], 1), legacyEntry('duplicate', GAME, ['alice'], 2)];
    const cloud = mockCloud(legacy);
    cloud.rpc.mockImplementationOnce(async () => {
      cloud.rows.arcade_queue[1].players = ['Bob'];
      return { error: { code: '40001', message: 'ARCADE_CONFLICT' } };
    });
    const loaded = await cloud.store.load();
    expect(loaded.queue.flatMap((entry) => entry.players)).toEqual(['Alice', 'Bob']);
    expect(cloud.rpc).toHaveBeenCalledTimes(2);
    const retryChanges = cloud.rpc.mock.calls[1][1].p_changes;
    expect(retryChanges.every((change) => change.operation !== 'delete')).toBe(true);
    expect(retryChanges.find((change) => change.before?.id === 'duplicate')?.before?.players).toEqual(['Bob']);
    expect(cloud.rows.arcade_queue).toHaveLength(2);
  });

  it('does not implicitly sanitize commit before-images and serializes both event phases', async () => {
    const cloud = mockCloud(add(createInitialSnapshot(), '甲'));
    let current = await cloud.store.load();
    current = await commit(cloud.store, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    expect(cabinet(current).status).toBe('calling');
    expect(current.queue).toHaveLength(1);
    expect(cloud.rows.arcade_announcements[0].phase).toBe('calling');
    current = await commit(cloud.store, current, seatSpecificEntryToCabinet(current, CAB1, cabinet(current).currentEntryId!), { type: 'seatEntry', cabinetId: CAB1 });
    expect(cabinet(current).status).toBe('playing');
    expect(current.queue).toHaveLength(0);
    expect(cloud.rows.arcade_announcements.map((row) => row.phase)).toEqual(['calling', 'playing']);
    expect(cloud.rpc.mock.calls.flatMap((call) => call[1].p_changes).filter((change) => change.table === 'arcade_announcements').every((change) => change.operation === 'insert')).toBe(true);
  });
});

describe('metadata cloud transport (mocked, no live database)', () => {
  it('round-trips aligned metadata, including an explicit empty remark, without replacing the owner on requeue', async () => {
    const initial = createInitialSnapshot();
    const entry = legacyEntry('metadata-duo', GAME, ['甲', '乙'], 1);
    entry.remark = '旧共享备注';
    entry.playerRemarks = ['', '乙的备注'];
    entry.playerClientTokens = ['device-A', 'device-B'];
    initial.queue = [entry];
    const cloud = mockCloud(initial);
    const second = createSupabaseQueueStore({ url: 'https://example.supabase.co', anonKey: 'test-key', roomId: 'test-room' });
    let current = await cloud.store.load();
    expect(current.queue[0]).toMatchObject({ playerRemarks: ['', '乙的备注'], playerClientTokens: ['device-A', 'device-B'] });
    current = await commit(cloud.store, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    current = await second.load();
    expect(cabinet(current)).toMatchObject({ currentPlayerRemarks: ['', '乙的备注'], currentPlayerClientTokens: ['device-A', 'device-B'] });
    current = await commit(second, current, leaveDuoPlayer(current, entry.id, 1), { type: 'leaveDuoPlayer', entryId: entry.id });
    expect(current.queue[0]).toMatchObject({ players: ['甲'], remark: '', playerRemarks: [''], playerClientTokens: ['device-A'] });
    expect(cloud.rows.arcade_queue[0]).toMatchObject({ player_remarks: [''], player_client_tokens: ['device-A'] });
    expect(cloud.rows.arcade_cabinets.find((row) => row.id === CAB1)).toMatchObject({ current_player_remarks: [''], current_player_client_tokens: ['device-A'] });
    current = await cloud.store.load();
    current = await commit(cloud.store, current, seatSpecificEntryToCabinet(current, CAB1, entry.id), { type: 'seatEntry', cabinetId: CAB1 });
    current = await second.load();
    current = await commit(second, current, finishAndRequeue(current, CAB1, 'different-actor'), { type: 'finishAndRequeue', cabinetId: CAB1 });
    expect(current.queue[0]).toMatchObject({ players: ['甲'], remark: '', playerRemarks: [''], playerClientTokens: ['device-A'] });
    expect((await cloud.store.load()).queue).toEqual(current.queue);
  });

  it('keeps legacy shared remarks and empty metadata stable instead of remigrating every load', async () => {
    const initial = createInitialSnapshot();
    initial.queue = [legacyEntry('legacy-single', GAME, ['甲'], 1)];
    const cloud = mockCloud(initial);
    const first = await cloud.store.load();
    expect(first.queue[0].remark).toBe('旧备注');
    const calls = cloud.rpc.mock.calls.length;
    expect(await cloud.store.load()).toEqual(first);
    expect(cloud.rpc).toHaveBeenCalledTimes(calls);
    expect(cloud.rows.arcade_queue[0].remark).toBe('旧备注');
  });

  it.each([
    ['arcade_queue', 'player_remarks'],
    ['arcade_cabinets', 'current_player_client_tokens'],
  ])('reports a missing metadata column on an empty %s instead of silently accepting an old schema', async (table, column) => {
    const cloud = mockCloud(createInitialSnapshot());
    cloud.readErrors[table] = { code: 'PGRST204', message: `${column} column is missing` };
    await expect(cloud.store.load()).rejects.toMatchObject({ code: 'PGRST204' });
    expect(cloud.selects.find((selection) => selection.table === table)?.columns).toContain(column);
    expect(describeQueueError(cloud.readErrors[table])).toContain('完整 SQL');
    expect(cloud.rpc).not.toHaveBeenCalled();
  });
});

describe('away/order/keep-together cloud transport (mocked)', () => {
  it('keeps explicit raw defaults and order keys stable across repeated loads', async () => {
    const initial = createInitialSnapshot();
    const away = legacyEntry('away-A', GAME, ['甲'], 1);
    Object.assign(away, { away: true, keepTogether: false, seekingPair: true, playerRemarks: ['甲的备注'], playerClientTokens: ['device-甲'], playerOrderKeys: ['0000000000000001:away-A:0000'] });
    const pair = legacyEntry('locked-BC', GAME, ['乙', '丙'], 2);
    Object.assign(pair, { away: false, keepTogether: true, playerRemarks: ['乙的备注', '丙的备注'], playerClientTokens: ['device-乙', 'device-丙'], playerOrderKeys: ['0000000000000002:locked-BC:0000', '0000000000000003:locked-BC:0001'] });
    initial.queue = [away, pair];
    const cloud = mockCloud(initial);
    const first = await cloud.store.load();
    expect(first.queue[0]).toMatchObject({ away: true, keepTogether: false, playerOrderKeys: away.playerOrderKeys });
    expect(first.queue[1]).toMatchObject({ away: false, keepTogether: true, playerOrderKeys: pair.playerOrderKeys });
    const calls = cloud.rpc.mock.calls.length;
    expect(await cloud.store.load()).toEqual(first);
    expect(await cloud.store.load()).toEqual(first);
    expect(cloud.rpc).toHaveBeenCalledTimes(calls);
    expect(cloud.selects.find((selection) => selection.table === 'arcade_queue')?.columns).toContain('away,keep_together,player_order_keys');
  });

  it('persists partial finish and whole requeue atomically, including the keep-together flag and fresh tail keys', async () => {
    let initial = seeking(seeking(createInitialSnapshot(), '甲'), '乙');
    initial = success(callNextToCabinet(initial, CAB1)).snapshot;
    const originalKeys = orderKeys(initial);
    initial = success(seatSpecificEntryToCabinet(initial, CAB1, cabinet(initial).currentEntryId!)).snapshot;
    cabinet(initial).startedAt = '2026-01-01T01:02:03.000Z';
    const cloud = mockCloud(initial);
    let current = await cloud.store.load();
    current = await commit(cloud.store, current, finishAndRequeue(current, CAB1, 'either-player'), { type: 'finishAndRequeue', cabinetId: CAB1 });
    expect(current.queue[0]).toMatchObject({ players: ['甲', '乙'], keepTogether: true, away: false });
    expect(cloud.rows.arcade_queue[0]).toMatchObject({ keep_together: true, away: false, player_order_keys: current.queue[0].playerOrderKeys });
    expect(current.queue[0].playerOrderKeys).not.toEqual([originalKeys['甲'], originalKeys['乙']]);
    expect(current.queue[0].playerOrderKeys).toHaveLength(2);
    current = await commit(cloud.store, current, callNextToCabinet(current, CAB1), { type: 'callNext', cabinetId: CAB1 });
    current = await commit(cloud.store, current, seatSpecificEntryToCabinet(current, CAB1, cabinet(current).currentEntryId!), { type: 'seatEntry', cabinetId: CAB1 });
    const startedAt = cabinet(current).startedAt;
    const beforeCount = cloud.rpc.mock.calls.length;
    current = await commit(cloud.store, current, finishCabinetPlayer(current, CAB1, 0, { actor: { clientToken: 'device-甲', nickname: '甲' }, autoCallNext: false }), { type: 'finishPlayer', cabinetId: CAB1 });
    expect(cabinet(current)).toMatchObject({ status: 'playing', currentPlayers: ['乙'], startedAt, currentPlayerRemarks: ['乙的备注'], currentPlayerClientTokens: ['device-乙'] });
    expect(cloud.rpc).toHaveBeenCalledTimes(beforeCount + 1);
    const changes = cloud.rpc.mock.calls.at(-1)![1].p_changes;
    expect(changes.some((change) => change.table === 'arcade_cabinets' && change.after?.started_at === startedAt)).toBe(true);
    const count = cloud.rpc.mock.calls.length;
    expect(await cloud.store.load()).toEqual(current);
    expect(cloud.rpc).toHaveBeenCalledTimes(count);
  });

  it.each(['away', 'keep_together', 'player_order_keys'])('reports a missing %s column as an SQL upgrade instead of accepting an old empty table', async (column) => {
    const cloud = mockCloud(createInitialSnapshot());
    cloud.readErrors.arcade_queue = { code: '42703', message: `${column} column is missing` };
    await expect(cloud.store.load()).rejects.toMatchObject({ code: '42703' });
    expect(cloud.selects.find((selection) => selection.table === 'arcade_queue')?.columns).toContain(column);
    expect(describeQueueError(cloud.readErrors.arcade_queue)).toContain('完整 SQL');
    expect(cloud.rpc).not.toHaveBeenCalled();
  });
});

describe('SQL source and user-facing errors', () => {
  it('exports the exact raw schema, including upgrade and final-state uniqueness SQL', () => {
    expect(SUPABASE_SCHEMA_SQL).toBe(schemaSource);
    expect(schemaSource).toContain("add column if not exists phase text not null default 'playing'");
    for (const column of ['player_remarks', 'player_client_tokens', 'current_player_remarks', 'current_player_client_tokens']) {
      expect(schemaSource).toContain(`add column if not exists ${column} jsonb not null default '[]'::jsonb`);
    }
    expect(schemaSource).toContain("add column if not exists away boolean not null default false");
    expect(schemaSource).toContain("add column if not exists keep_together boolean not null default false");
    expect(schemaSource).toContain("add column if not exists player_order_keys jsonb not null default '[]'::jsonb");
    expect(schemaSource).toContain('normalize(btrim(value,');
    expect(schemaSource).toContain('NFKC');
    expect(schemaSource).toContain("c.status = 'playing'");
    expect(schemaSource).toContain('q.game_id = any(touched_games)');
    expect(schemaSource).toContain('group by game_id, nickname_key');
    expect(schemaSource).toContain("using errcode = '23505'");
  });
  it.each(['PGRST204', '42703'])('explains old-schema errors (%s) with the full SQL upgrade instruction', (code) => {
    expect(describeQueueError({ code, message: 'phase column is missing' })).toContain('完整 SQL');
  });
  it('explains duplicate-player errors specifically instead of a generic row-ID collision', () => {
    expect(describeQueueError({ code: '23505', message: 'ARCADE_DUPLICATE_PLAYER' })).toContain('该昵称');
    expect(describeQueueError({ code: '23505', message: 'duplicate primary key' })).toContain('记录已存在');
  });
});
