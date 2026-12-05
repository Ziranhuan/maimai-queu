import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCabinetsForGame,
  createDemoSnapshot,
  createId,
  createInitialSnapshot,
  DEFAULT_GAMES,
  DEFAULT_SETTINGS,
  GAME_COLOR_PRESETS,
} from '../defaults';
import {
  callNextToCabinet,
  clearAllQueues,
  clearGameQueue,
  convertSoloToSeekingPair,
  deferQueueEntry,
  deleteGame,
  enqueueEntry,
  finishAndRequeue,
  finishCabinet,
  getGameCabinets,
  getGameQueue,
  getNextCabinetEntry,
  joinSeekingPair,
  leaveDuoPlayer,
  moveQueueEntry,
  removeQueueEntry,
  resumeQueueEntry,
  seatSpecificEntryToCabinet,
  updateQueueEntry,
  updateSettings,
  upsertGame,
  validateEnqueueInput,
} from '../queueEngine';
import type {
  ArcadeSnapshot,
  EngineResult,
  EnqueueInput,
  GameConfig,
  GameUpsertInput,
} from '../../types/queue';

const MAIMAI = 'maimai';
const CHUNI = 'chunithm';
const CABINET_1 = 'maimai-cabinet-1';
const CABINET_2 = 'maimai-cabinet-2';
const CHUNI_CABINET = 'chunithm-cabinet-1';
const SOLO: EnqueueInput = { playMode: 'solo', player1: '小雨', remark: '单刷录手元' };
const DUO: EnqueueInput = { playMode: 'duo', player1: '小熊', player2: '阿橙' };

function success(result: EngineResult): Extract<EngineResult, { ok: true }> {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

function expectError(result: EngineResult, message?: string): void {
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error.length).toBeGreaterThan(0);
    if (message) expect(result.error).toContain(message);
  }
}

function gameInput(game: GameConfig, patch: Partial<GameUpsertInput> = {}): GameUpsertInput {
  return {
    id: game.id,
    name: game.name,
    shortName: game.shortName,
    subtitle: game.subtitle,
    iconType: game.iconType,
    accentColor: game.accentColor,
    cabinetCount: game.cabinetCount,
    supportsDuo: game.supportsDuo,
    requireSoloRemark: game.requireSoloRemark,
    ...patch,
  };
}

function queued(count = 3, gameId = MAIMAI): ArcadeSnapshot {
  let snapshot = createInitialSnapshot();
  for (let index = 0; index < count; index += 1) {
    snapshot = success(enqueueEntry(snapshot, gameId, {
      ...SOLO,
      player1: `玩家${index + 1}`,
    }, `client-${index + 1}`)).snapshot;
  }
  return snapshot;
}

function playing(waiting = 0, input: EnqueueInput = DUO): ArcadeSnapshot {
  let snapshot = success(enqueueEntry(createInitialSnapshot(), MAIMAI, input, 'original-owner')).snapshot;
  snapshot = success(seatSpecificEntryToCabinet(snapshot, CABINET_1, snapshot.queue[0].id)).snapshot;
  for (let index = 0; index < waiting; index += 1) {
    snapshot = success(enqueueEntry(snapshot, MAIMAI, {
      ...SOLO,
      player1: `等待${index + 1}`,
    }, `waiting-${index + 1}`)).snapshot;
  }
  return snapshot;
}

function cabinet(snapshot: ArcadeSnapshot, id = CABINET_1) {
  const found = snapshot.cabinets.find((item) => item.id === id);
  if (!found) throw new Error(`Missing cabinet: ${id}`);
  return found;
}

function freezeDeep(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  Object.values(value).forEach(freezeDeep);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('defaults and identifiers', () => {
  it('creates four independent game configurations and five empty cabinets', () => {
    const snapshot = createInitialSnapshot();
    expect(snapshot.games).toEqual(DEFAULT_GAMES);
    expect(snapshot.games.map((game) => game.id)).toEqual(['maimai', 'chunithm', 'ongeki', 'sdvx']);
    expect(snapshot.cabinets).toHaveLength(5);
    expect(snapshot.queue).toEqual([]);
    expect(snapshot.announcements).toEqual([]);
    expect(snapshot.settings).toEqual(DEFAULT_SETTINGS);
    expect(Number.isNaN(Date.parse(snapshot.updatedAt))).toBe(false);
    snapshot.games[0].name = 'Changed';
    snapshot.settings.roomName = 'Changed';
    expect(createInitialSnapshot().games[0].name).toBe('舞萌 maimai DX');
    expect(createInitialSnapshot().settings.roomName).toBe('音游机房排卡板');
  });

  it('assigns stable cabinet IDs, numbers, labels and independent player arrays', () => {
    const cabinets = createCabinetsForGame(DEFAULT_GAMES[0]);
    expect(cabinets.map((item) => item.id)).toEqual([CABINET_1, CABINET_2]);
    expect(cabinets.map((item) => item.cabinetNumber)).toEqual([1, 2]);
    expect(cabinets.map((item) => item.label)).toEqual(['1号机', '2号机']);
    expect(cabinets[0]).toMatchObject({
      status: 'idle', currentEntryId: null, currentPlayers: [],
      currentPlayMode: null, currentRemark: '', startedAt: null,
    });
    cabinets[0].currentPlayers.push('test');
    expect(cabinets[1].currentPlayers).toEqual([]);
  });

  it('provides valid color presets', () => {
    expect(GAME_COLOR_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of GAME_COLOR_PRESETS) {
      expect(preset.name).not.toBe('');
      expect(preset.hex).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('creates realistic demo play and waiting groups with the caller token', () => {
    const snapshot = createDemoSnapshot('my-client');
    expect(getGameCabinets(snapshot, MAIMAI).every((item) => item.status === 'playing')).toBe(true);
    const queue = getGameQueue(snapshot, MAIMAI);
    expect(queue).toHaveLength(4);
    expect(queue.map((entry) => entry.position)).toEqual([1, 2, 3, 4]);
    expect(queue.filter((entry) => entry.playMode === 'duo')).toHaveLength(3);
    expect(queue.find((entry) => entry.remark === '单刷录手元')).toMatchObject({
      playMode: 'solo', clientToken: 'my-client',
    });
    for (const gameId of [CHUNI, 'ongeki', 'sdvx']) {
      const active = getGameCabinets(snapshot, gameId).flatMap((item) => item.currentPlayers).length;
      const waiting = getGameQueue(snapshot, gameId).flatMap((entry) => entry.players).length;
      expect(active + waiting).toBeGreaterThanOrEqual(1);
      expect(active + waiting).toBeLessThanOrEqual(2);
    }
    const ids = [...snapshot.queue.map((entry) => entry.id), ...snapshot.cabinets.map((item) => item.currentEntryId!)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('uses crypto.randomUUID when available', () => {
    const randomUUID = vi.fn(() => 'test-uuid');
    vi.stubGlobal('crypto', { randomUUID });
    expect(createId('entry')).toBe('entry_test-uuid');
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('falls back safely without crypto and remains unique at a fixed time/random value', () => {
    vi.stubGlobal('crypto', undefined);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T00:00:00.000Z'));
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const ids = Array.from({ length: 100 }, () => createId('fallback'));
      expect(new Set(ids).size).toBe(100);
      expect(ids.every((id) => id.startsWith('fallback_'))).toBe(true);
      expect(createId()).toMatch(/^id_/);
    } finally {
      random.mockRestore();
    }
  });
});

describe('input validation', () => {
  const game = DEFAULT_GAMES[0];

  it.each(['', ' ', '\t\n', '　'])('rejects blank player1 %j', (player1) => {
    expect(validateEnqueueInput(game, { ...SOLO, player1 }).ok).toBe(false);
  });

  it('trims names and remarks and removes stale player2 from solo input', () => {
    expect(validateEnqueueInput(game, {
      playMode: 'solo', player1: ' 小雨 ', player2: 'ignored', remark: ' 单刷录手元 ',
    })).toEqual({ ok: true, players: ['小雨'], playMode: 'solo', seekingPair: false, remark: '单刷录手元' });
    expect(validateEnqueueInput(game, {
      playMode: 'duo', player1: ' 小熊 ', player2: ' 阿橙 ', remark: ' 一起练谱 ',
    })).toEqual({ ok: true, players: ['小熊', '阿橙'], playMode: 'duo', seekingPair: false, remark: '一起练谱' });
  });

  it('accepts exactly 20 nickname characters and rejects 21 for either player', () => {
    expect(validateEnqueueInput(game, { ...DUO, player1: '甲'.repeat(20), player2: '乙'.repeat(20) }).ok).toBe(true);
    expect(validateEnqueueInput(game, { ...DUO, player1: '甲'.repeat(21) }).ok).toBe(false);
    expect(validateEnqueueInput(game, { ...DUO, player2: '乙'.repeat(21) }).ok).toBe(false);
  });

  it('counts Unicode code points rather than UTF-16 halves', () => {
    expect(validateEnqueueInput(game, { ...SOLO, player1: '🎵'.repeat(20) }).ok).toBe(true);
    expect(validateEnqueueInput(game, { ...SOLO, player1: '🎵'.repeat(21) }).ok).toBe(false);
  });

  it('requires player2 for duo and rejects unsupported duo', () => {
    for (const player2 of [undefined, '', '  ']) {
      expect(validateEnqueueInput(game, { ...DUO, player2 }).ok).toBe(false);
    }
    for (const singlePlayerGame of DEFAULT_GAMES.slice(1)) {
      expect(validateEnqueueInput(singlePlayerGame, DUO)).toEqual({
        ok: false, error: '该游戏不支持双人拼机',
      });
    }
  });

  it('requires the exact maimai solo remark message', () => {
    for (const remark of [undefined, '', ' \t ']) {
      expect(validateEnqueueInput(game, { ...SOLO, remark })).toEqual({
        ok: false, error: '舞萌单人游玩请务必填写备注（如：单刷冲段、录手元等）',
      });
    }
  });

  it('allows blank remarks for duo and games without the solo rule', () => {
    expect(validateEnqueueInput(game, DUO).ok).toBe(true);
    expect(validateEnqueueInput(DEFAULT_GAMES[1], { playMode: 'solo', player1: '青空' })).toEqual({
      ok: true, players: ['青空'], playMode: 'solo', seekingPair: false, remark: '',
    });
  });

  it.each(['solo', 'duo'] as const)('enforces the 60-character remark limit for %s', (playMode) => {
    expect(validateEnqueueInput(game, { ...DUO, playMode, remark: '字'.repeat(60) }).ok).toBe(true);
    expect(validateEnqueueInput(game, { ...DUO, playMode, remark: '字'.repeat(61) }).ok).toBe(false);
  });

  it('rejects an invalid runtime play mode', () => {
    expect(validateEnqueueInput(game, { ...SOLO, playMode: 'trio' } as unknown as EnqueueInput).ok).toBe(false);
  });
});

describe('queue reads and enqueue', () => {
  it('sorts filtered copies without reordering snapshot arrays', () => {
    const snapshot = queued();
    snapshot.queue.reverse();
    snapshot.cabinets.reverse();
    const before = structuredClone(snapshot);
    expect(getGameQueue(snapshot, MAIMAI).map((entry) => entry.position)).toEqual([1, 2, 3]);
    expect(getGameCabinets(snapshot, MAIMAI).map((item) => item.cabinetNumber)).toEqual([1, 2]);
    expect(getGameQueue(snapshot, 'missing')).toEqual([]);
    expect(getGameCabinets(snapshot, 'missing')).toEqual([]);
    expect(snapshot).toEqual(before);
  });

  it('appends groups with independent per-game positions and ownership metadata', () => {
    let snapshot = queued(2);
    const result = success(enqueueEntry(snapshot, CHUNI, { playMode: 'solo', player1: '青空' }, 'owner'));
    snapshot = result.snapshot;
    expect(result.entry).toMatchObject({
      gameId: CHUNI, players: ['青空'], position: 1,
      deferredCount: 0, clientToken: 'owner', remark: '',
    });
    expect(result.entry?.id).toMatch(/^entry_/);
    expect(Number.isNaN(Date.parse(result.entry!.createdAt))).toBe(false);
    expect(getGameQueue(snapshot, MAIMAI)).toHaveLength(2);
    expect(getGameQueue(snapshot, CHUNI)).toHaveLength(1);
  });

  it('normalizes gapped queue positions before appending', () => {
    const snapshot = queued(2);
    snapshot.queue[0].position = 3;
    snapshot.queue[1].position = 9;
    const next = success(enqueueEntry(snapshot, MAIMAI, DUO, 'client')).snapshot;
    expect(getGameQueue(next, MAIMAI).map((entry) => entry.position)).toEqual([1, 2, 3]);
  });

  it('rejects unknown games and invalid inputs without changing state', () => {
    const snapshot = createInitialSnapshot();
    const before = structuredClone(snapshot);
    expectError(enqueueEntry(snapshot, 'missing', SOLO, 'client'), '游戏不存在');
    expectError(enqueueEntry(snapshot, MAIMAI, { ...SOLO, remark: '' }, 'client'));
    expect(snapshot).toEqual(before);
  });
});

describe('seating and announcements', () => {
  it('feeds both maimai cabinets from one shared queue', () => {
    const original = queued();
    const entries = getGameQueue(original, MAIMAI);
    const first = success(callNextToCabinet(original, CABINET_2));
    const second = success(callNextToCabinet(first.snapshot, CABINET_1));
    expect(cabinet(second.snapshot, CABINET_2).currentEntryId).toBe(entries[0].id);
    expect(cabinet(second.snapshot).currentEntryId).toBe(entries[1].id);
    expect(getGameQueue(second.snapshot, MAIMAI)).toEqual(entries);
    expect(getGameCabinets(second.snapshot, MAIMAI).map((item) => item.status)).toEqual(['calling', 'calling']);
    expect(getGameCabinets(second.snapshot, MAIMAI).every((item) => item.startedAt === null)).toBe(true);
    expect(getNextCabinetEntry(second.snapshot, CABINET_2)?.id).toBe(entries[0].id);
    expect(getNextCabinetEntry(second.snapshot, CABINET_1)?.id).toBe(entries[1].id);
    expect(getGameQueue(original, MAIMAI)).toHaveLength(3);
  });

  it('binds duo players for confirmation, preserves the queue and emits calling metadata', () => {
    const queuedResult = success(enqueueEntry(createInitialSnapshot(), MAIMAI, { ...DUO, remark: '练新曲' }, 'owner'));
    const result = success(callNextToCabinet(queuedResult.snapshot, CABINET_1));
    expect(cabinet(result.snapshot)).toMatchObject({
      status: 'calling', currentEntryId: queuedResult.entry!.id,
      currentPlayers: ['小熊', '阿橙'], currentPlayMode: 'duo', currentRemark: '练新曲', startedAt: null,
    });
    expect(result.announcement).toMatchObject({
      gameId: MAIMAI, gameName: '舞萌 maimai DX', cabinetLabel: '1号机', phase: 'calling',
      players: ['小熊', '阿橙'], playMode: 'duo', remark: '练新曲',
    });
    expect(cabinet(result.snapshot).startedAt).toBeNull();
    expect(result.snapshot.announcements.at(-1)).toEqual(result.announcement);
    expect(result.snapshot.queue).toEqual(queuedResult.snapshot.queue);
    expect(cabinet(result.snapshot).currentPlayers).not.toBe(result.announcement!.players);
    expect(cabinet(result.snapshot).currentPlayers).not.toBe(result.entry!.players);
  });

  it('seats a specific non-head entry and compacts the remaining queue', () => {
    const snapshot = queued();
    const queue = getGameQueue(snapshot, MAIMAI);
    const result = success(seatSpecificEntryToCabinet(snapshot, CABINET_1, queue[1].id));
    expect(cabinet(result.snapshot).currentEntryId).toBe(queue[1].id);
    expect(getGameQueue(result.snapshot, MAIMAI).map((entry) => [entry.id, entry.position])).toEqual([
      [queue[0].id, 1], [queue[2].id, 2],
    ]);
    expect(result.announcement).toBeDefined();
  });

  it('rejects occupied cabinets, missing records, empty queues and mismatched games', () => {
    const snapshot = queued();
    const entry = snapshot.queue[0];
    expectError(callNextToCabinet(snapshot, 'missing'), '机位不存在');
    expectError(callNextToCabinet(createInitialSnapshot(), CABINET_1), '没有等待');
    expectError(seatSpecificEntryToCabinet(snapshot, 'missing', entry.id), '机位不存在');
    expectError(seatSpecificEntryToCabinet(snapshot, CABINET_1, 'missing'), '排队记录不存在');
    expectError(seatSpecificEntryToCabinet(snapshot, CHUNI_CABINET, entry.id), '不一致');
    const calling = success(callNextToCabinet(snapshot, CABINET_1)).snapshot;
    expectError(callNextToCabinet(calling, CABINET_1), '已在呼叫');
    expectError(seatSpecificEntryToCabinet(calling, CABINET_1, calling.queue[1].id), '等待另一组');
    const occupied = success(seatSpecificEntryToCabinet(calling, CABINET_1, entry.id)).snapshot;
    expectError(callNextToCabinet(occupied, CABINET_1), '正在游玩');
    expectError(seatSpecificEntryToCabinet(occupied, CABINET_1, occupied.queue[0].id), '正在游玩');
  });

  it('does not call players waiting for a different game', () => {
    expectError(callNextToCabinet(queued(1, CHUNI), CABINET_1), '没有等待');
  });

  it('keeps exactly the latest twelve announcements in chronological insertion order', () => {
    let snapshot = createInitialSnapshot();
    const announcedIds: string[] = [];
    for (let index = 0; index < 15; index += 1) {
      snapshot = success(enqueueEntry(snapshot, MAIMAI, { ...SOLO, player1: `玩家${index}` }, 'owner')).snapshot;
      const result = success(seatSpecificEntryToCabinet(snapshot, CABINET_1, snapshot.queue[0].id));
      announcedIds.push(result.announcement!.id);
      snapshot = success(finishCabinet(result.snapshot, CABINET_1, { autoCallNext: false })).snapshot;
    }
    expect(snapshot.announcements.map((event) => event.id)).toEqual(announcedIds.slice(-12));
  });
});

describe('finishCabinet', () => {
  it('clears every playing field when nobody is waiting', () => {
    const snapshot = playing();
    const history = structuredClone(snapshot.announcements);
    const result = success(finishCabinet(snapshot, CABINET_1));
    expect(cabinet(result.snapshot)).toMatchObject({
      status: 'idle', currentEntryId: null, currentPlayers: [],
      currentPlayMode: null, currentRemark: '', startedAt: null,
    });
    expect(result.snapshot.queue).toEqual([]);
    expect(result.snapshot.announcements).toEqual(history);
    expect(result.announcement).toBeUndefined();
  });

  it('calls the waiting head by default and emits an announcement', () => {
    const snapshot = playing(2);
    const head = getGameQueue(snapshot, MAIMAI)[0];
    const result = success(finishCabinet(snapshot, CABINET_1));
    expect(cabinet(result.snapshot).currentEntryId).toBe(head.id);
    expect(result.announcement?.players).toEqual(head.players);
    expect(getGameQueue(result.snapshot, MAIMAI)).toHaveLength(2);
    expect(cabinet(result.snapshot)).toMatchObject({ status: 'calling', startedAt: null });
    expect(result.announcement?.phase).toBe('calling');
  });

  it('honors autoCallNext false', () => {
    const snapshot = playing(2);
    const result = success(finishCabinet(snapshot, CABINET_1, { autoCallNext: false }));
    expect(cabinet(result.snapshot).status).toBe('idle');
    expect(result.snapshot.queue).toEqual(snapshot.queue);
    expect(result.announcement).toBeUndefined();
  });

  it('rejects missing and idle cabinets', () => {
    const snapshot = createInitialSnapshot();
    expectError(finishCabinet(snapshot, 'missing'), '机位不存在');
    expectError(finishCabinet(snapshot, CABINET_1), '没有正在游玩');
  });
});

describe('finishAndRequeue fairness regression', () => {
  it.each([undefined, true, false])('leaves an empty-room finisher waiting at #1 with autoCallNext=%s', (autoCallNext) => {
    const snapshot = playing(0, { ...DUO, remark: '一起练谱' });
    const oldId = cabinet(snapshot).currentEntryId;
    const result = success(finishAndRequeue(snapshot, CABINET_1, 'new-owner', { autoCallNext }));
    expect(cabinet(result.snapshot)).toMatchObject({
      status: 'idle', currentEntryId: null, currentPlayers: [],
      currentPlayMode: null, currentRemark: '', startedAt: null,
    });
    expect(getGameQueue(result.snapshot, MAIMAI)).toHaveLength(1);
    expect(result.entry).toMatchObject({
      players: ['小熊', '阿橙'], playMode: 'duo', remark: '一起练谱',
      position: 1, deferredCount: 0, clientToken: 'new-owner',
    });
    expect(result.entry!.id).not.toBe(oldId);
    expect(result.announcement).toBeUndefined();
    expect(result.snapshot.announcements).toEqual(snapshot.announcements);
  });

  it('calls an already-waiting head and appends finishers behind every waiting group', () => {
    const snapshot = playing(3);
    const waiting = getGameQueue(snapshot, MAIMAI);
    const result = success(finishAndRequeue(snapshot, CABINET_1, 'finisher'));
    expect(cabinet(result.snapshot)).toMatchObject({ currentEntryId: waiting[0].id, status: 'calling', startedAt: null });
    expect(result.announcement?.players).toEqual(waiting[0].players);
    expect(result.announcement?.phase).toBe('calling');
    expect(getGameQueue(result.snapshot, MAIMAI).map((entry) => entry.id)).toEqual([
      ...waiting.map((entry) => entry.id), result.entry!.id,
    ]);
    expect(getGameQueue(result.snapshot, MAIMAI).map((entry) => entry.position)).toEqual([1, 2, 3, 4]);
    expect(result.entry!.position).toBe(4);
    expect(result.snapshot.queue.filter((entry) => entry.id === result.entry!.id)).toHaveLength(1);
  });

  it('with exactly one other group, calls that group and leaves finisher waiting at #2', () => {
    const snapshot = playing(1, SOLO);
    const head = snapshot.queue[0];
    const result = success(finishAndRequeue(snapshot, CABINET_1, 'solo-owner', { autoCallNext: true }));
    expect(cabinet(result.snapshot)).toMatchObject({ currentEntryId: head.id, status: 'calling', startedAt: null });
    expect(result.entry).toMatchObject({ players: ['小雨'], playMode: 'solo', remark: '单刷录手元', position: 2 });
    expect(result.snapshot.queue).toEqual([head, result.entry]);
  });

  it('appends to the tail but leaves the cabinet idle when automatic calling is disabled', () => {
    const snapshot = playing(2);
    const waiting = getGameQueue(snapshot, MAIMAI);
    const result = success(finishAndRequeue(snapshot, CABINET_1, 'owner', { autoCallNext: false }));
    expect(cabinet(result.snapshot).status).toBe('idle');
    expect(getGameQueue(result.snapshot, MAIMAI).map((entry) => entry.id)).toEqual([
      ...waiting.map((entry) => entry.id), result.entry!.id,
    ]);
    expect(result.entry!.position).toBe(3);
    expect(result.announcement).toBeUndefined();
  });

  it('ignores other games when deciding whether someone else was waiting', () => {
    const snapshot = success(enqueueEntry(playing(), CHUNI, { playMode: 'solo', player1: '青空' }, 'other')).snapshot;
    const otherQueue = getGameQueue(snapshot, CHUNI);
    const result = success(finishAndRequeue(snapshot, CABINET_1, 'owner'));
    expect(cabinet(result.snapshot).status).toBe('idle');
    expect(getGameQueue(result.snapshot, MAIMAI)).toHaveLength(1);
    expect(getGameQueue(result.snapshot, CHUNI)).toEqual(otherQueue);
    expect(result.announcement).toBeUndefined();
  });

  it('preserves current play mode and remark even if the game rules changed during play', () => {
    const active = playing(0, { ...DUO, remark: '原有备注' });
    const snapshot = success(upsertGame(active, gameInput(active.games[0], { supportsDuo: false }))).snapshot;
    const result = success(finishAndRequeue(snapshot, CABINET_1, 'owner'));
    expect(result.entry).toMatchObject({ players: ['小熊', '阿橙'], playMode: 'duo', remark: '原有备注' });
  });

  it('rejects missing and idle cabinets atomically', () => {
    const snapshot = createInitialSnapshot();
    const before = structuredClone(snapshot);
    expectError(finishAndRequeue(snapshot, 'missing', 'owner'), '机位不存在');
    expectError(finishAndRequeue(snapshot, CABINET_1, 'owner'), '没有正在游玩');
    expect(snapshot).toEqual(before);
  });
});

describe('queue management', () => {
  it('marks the player away without changing original order and repeated away is idempotent', () => {
    const snapshot = queued(4);
    const queue = getGameQueue(snapshot, MAIMAI);
    const first = success(deferQueueEntry(snapshot, queue[0].id));
    expect(getGameQueue(first.snapshot, MAIMAI).map((entry) => entry.id)).toEqual([
      queue[0].id, queue[1].id, queue[2].id, queue[3].id,
    ]);
    expect(first.entry!.deferredCount).toBe(1);
    const second = success(deferQueueEntry(first.snapshot, queue[0].id));
    expect(second.entry!.deferredCount).toBe(1);
    expect(second.entry!.away).toBe(true);
    expect(second.entry!.playerOrderKeys).toEqual(queue[0].playerOrderKeys);
    expect(getGameQueue(second.snapshot, MAIMAI).map((entry) => entry.position)).toEqual([1, 2, 3, 4]);
    expect(second.snapshot.queue.filter((entry) => entry.id !== queue[0].id).every((entry) => entry.deferredCount === 0)).toBe(true);
  });

  it('allows a lone tail waiter to defer without reordering or mutating the input', () => {
    const snapshot = queued(1);
    const result = success(deferQueueEntry(snapshot, snapshot.queue[0].id));
    expect(result.entry!.deferredCount).toBe(1);
    expect(result.entry!.position).toBe(1);
    expect(result.announcement).toBeUndefined();
    expect(snapshot.queue[0].deferredCount).toBe(0);
  });

  it('moves up and down without changing defer counts, including unsorted physical storage', () => {
    const snapshot = queued();
    const queue = getGameQueue(snapshot, MAIMAI);
    snapshot.queue.reverse();
    const up = success(moveQueueEntry(snapshot, queue[1].id, 'up'));
    expect(getGameQueue(up.snapshot, MAIMAI).map((entry) => entry.id)).toEqual([queue[1].id, queue[0].id, queue[2].id]);
    const down = success(moveQueueEntry(up.snapshot, queue[1].id, 'down'));
    expect(getGameQueue(down.snapshot, MAIMAI)).toEqual(queue);
    expect(down.snapshot.queue.every((entry) => entry.deferredCount === 0)).toBe(true);
  });

  it('keeps different games isolated when moving and deferring', () => {
    const snapshot = success(enqueueEntry(queued(), CHUNI, { playMode: 'solo', player1: '青空' }, 'other')).snapshot;
    const other = getGameQueue(snapshot, CHUNI);
    const next = success(deferQueueEntry(snapshot, getGameQueue(snapshot, MAIMAI)[0].id)).snapshot;
    expect(getGameQueue(next, CHUNI)).toEqual(other);
  });

  it('rejects moving beyond queue boundaries and all missing-entry operations', () => {
    const snapshot = queued();
    const queue = getGameQueue(snapshot, MAIMAI);
    expectError(moveQueueEntry(snapshot, queue[0].id, 'up'), '队首');
    expectError(moveQueueEntry(snapshot, queue[2].id, 'down'), '队尾');
    expectError(moveQueueEntry(snapshot, 'missing', 'up'), '排队记录不存在');
    expectError(deferQueueEntry(snapshot, 'missing'), '排队记录不存在');
    expectError(removeQueueEntry(snapshot, 'missing'), '排队记录不存在');
    expectError(updateQueueEntry(snapshot, 'missing', SOLO), '排队记录不存在');
  });

  it('removes an entry and compacts only its game queue', () => {
    const original = queued();
    const snapshot = success(enqueueEntry(original, CHUNI, { playMode: 'solo', player1: '青空' }, 'other')).snapshot;
    const queue = getGameQueue(snapshot, MAIMAI);
    const next = success(removeQueueEntry(snapshot, queue[1].id)).snapshot;
    expect(getGameQueue(next, MAIMAI).map((entry) => [entry.id, entry.position])).toEqual([
      [queue[0].id, 1], [queue[2].id, 2],
    ]);
    expect(getGameQueue(next, CHUNI)).toEqual(getGameQueue(snapshot, CHUNI));
  });

  it('updates names, mode and remark while retaining identity, ownership, age, position and defer history', () => {
    let snapshot = queued();
    const entryId = snapshot.queue[0].id;
    snapshot = success(deferQueueEntry(snapshot, entryId)).snapshot;
    snapshot = success(resumeQueueEntry(snapshot, entryId)).snapshot;
    const original = snapshot.queue.find((entry) => entry.id === entryId)!;
    const result = success(updateQueueEntry(snapshot, entryId, { ...DUO, remark: ' 拼机练习 ' }));
    expect(result.entry).toMatchObject({ ...original, playerOrderKeys: expect.any(Array), players: ['小熊', '阿橙'], playMode: 'duo', remark: '拼机练习',
      playerRemarks: ['拼机练习', '拼机练习'], playerClientTokens: [original.clientToken, original.clientToken] });
    const solo = success(updateQueueEntry(result.snapshot, entryId, SOLO));
    expect(solo.entry!.players).toEqual(['小雨']);
    expect(solo.entry!.playMode).toBe('solo');
  });

  it('applies enqueue validation to edits and retains the original on failure', () => {
    const snapshot = queued();
    const before = structuredClone(snapshot);
    expectError(updateQueueEntry(snapshot, snapshot.queue[0].id, { ...SOLO, remark: ' ' }));
    const chuni = queued(1, CHUNI);
    expectError(updateQueueEntry(chuni, chuni.queue[0].id, DUO), '不支持双人');
    expect(snapshot).toEqual(before);
  });

  it('clears one or all waiting queues without disturbing active cabinets or history', () => {
    const snapshot = success(enqueueEntry(playing(2), CHUNI, { playMode: 'solo', player1: '青空' }, 'other')).snapshot;
    const cleared = success(clearGameQueue(snapshot, MAIMAI)).snapshot;
    expect(getGameQueue(cleared, MAIMAI)).toEqual([]);
    expect(getGameQueue(cleared, CHUNI)).toHaveLength(1);
    expect(cleared.cabinets).toEqual(snapshot.cabinets);
    expect(cleared.announcements).toEqual(snapshot.announcements);
    const all = success(clearAllQueues(snapshot)).snapshot;
    expect(all.queue).toEqual([]);
    expect(all.cabinets).toEqual(snapshot.cabinets);
    expect(all.announcements).toEqual(snapshot.announcements);
    expectError(clearGameQueue(snapshot, 'missing'), '游戏不存在');
  });
});

describe('game configuration', () => {
  const NEW_GAME: GameUpsertInput = {
    name: ' 新音游 ', shortName: ' NEW ', subtitle: ' 自定义队列 ',
    iconType: 'generic', accentColor: '#00856A', cabinetCount: 3,
    supportsDuo: true, requireSoloRemark: false,
  };

  it('adds a game at the end with valid fresh cabinets and trimmed text', () => {
    const snapshot = createInitialSnapshot();
    const result = success(upsertGame(snapshot, NEW_GAME));
    expect(result.snapshot.games).toHaveLength(5);
    const game = result.snapshot.games.at(-1)!;
    expect(game).toMatchObject({ name: '新音游', shortName: 'NEW', subtitle: '自定义队列', sortOrder: 5 });
    expect(game.id).toMatch(/^game_/);
    expect(getGameCabinets(result.snapshot, game.id).map((item) => item.cabinetNumber)).toEqual([1, 2, 3]);
    expect(getGameCabinets(result.snapshot, game.id).every((item) => item.status === 'idle')).toBe(true);
    expect(snapshot.games).toHaveLength(4);
  });

  it('supports a caller-provided ID and edits it on subsequent upsert', () => {
    const added = success(upsertGame(createInitialSnapshot(), { ...NEW_GAME, id: 'custom-game' })).snapshot;
    const edited = success(upsertGame(added, { ...NEW_GAME, id: 'custom-game', name: '更新名称' })).snapshot;
    expect(edited.games.filter((game) => game.id === 'custom-game')).toHaveLength(1);
    expect(edited.games.at(-1)!.name).toBe('更新名称');
  });

  it('grows cabinet count while preserving occupied cabinet identity and all play data', () => {
    const snapshot = playing(2);
    const beforeCabinet = structuredClone(cabinet(snapshot));
    const next = success(upsertGame(snapshot, gameInput(snapshot.games[0], {
      name: '改名后的舞萌', cabinetCount: 4, accentColor: '#123456',
    }))).snapshot;
    expect(cabinet(next)).toEqual(beforeCabinet);
    expect(getGameCabinets(next, MAIMAI).map((item) => item.cabinetNumber)).toEqual([1, 2, 3, 4]);
    expect(getGameCabinets(next, MAIMAI).slice(1).every((item) => item.status === 'idle')).toBe(true);
    expect(next.games[0]).toMatchObject({ name: '改名后的舞萌', cabinetCount: 4, sortOrder: 1, accentColor: '#123456' });
    expect(next.queue).toEqual(snapshot.queue);
  });

  it('preserves customized cabinet IDs and labels when resizing', () => {
    const snapshot = createInitialSnapshot();
    snapshot.cabinets[0].id = 'custom-cabinet';
    snapshot.cabinets[0].label = '靠窗机';
    const next = success(upsertGame(snapshot, gameInput(snapshot.games[0], { cabinetCount: 3 }))).snapshot;
    expect(getGameCabinets(next, MAIMAI)[0]).toMatchObject({ id: 'custom-cabinet', label: '靠窗机' });
  });

  it('shrinks idle higher cabinets while retaining a playing lower cabinet', () => {
    const snapshot = playing();
    const next = success(upsertGame(snapshot, gameInput(snapshot.games[0], { cabinetCount: 1 }))).snapshot;
    expect(getGameCabinets(next, MAIMAI)).toEqual([cabinet(snapshot)]);
    expect(getGameCabinets(next, CHUNI)).toEqual(getGameCabinets(snapshot, CHUNI));
  });

  it('blocks shrinking away a playing higher-numbered cabinet atomically', () => {
    const queuedSnapshot = queued(1);
    const snapshot = success(seatSpecificEntryToCabinet(queuedSnapshot, CABINET_2, queuedSnapshot.queue[0].id)).snapshot;
    const before = structuredClone(snapshot);
    expectError(upsertGame(snapshot, gameInput(snapshot.games[0], { cabinetCount: 1 })), '2号机当前正在游玩');
    expect(snapshot).toEqual(before);
  });

  it('permits shrinking only after the higher cabinet has finished', () => {
    const queuedSnapshot = queued(1);
    const active = success(seatSpecificEntryToCabinet(queuedSnapshot, CABINET_2, queuedSnapshot.queue[0].id)).snapshot;
    const finished = success(finishCabinet(active, CABINET_2, { autoCallNext: false })).snapshot;
    const next = success(upsertGame(finished, gameInput(finished.games[0], { cabinetCount: 1 }))).snapshot;
    expect(getGameCabinets(next, MAIMAI)).toHaveLength(1);
  });

  it.each([0, -1, 1.5, NaN, Infinity])('rejects invalid cabinet count %s', (cabinetCount) => {
    expectError(upsertGame(createInitialSnapshot(), { ...NEW_GAME, cabinetCount }), '整数');
  });

  it('rejects blank required fields, invalid colors, icons, IDs and non-boolean rules', () => {
    const snapshot = createInitialSnapshot();
    const patches: Partial<GameUpsertInput>[] = [
      { name: ' ' }, { shortName: '' }, { accentColor: 'red' },
      { accentColor: '#fff' }, { id: ' ' },
    ];
    for (const patch of patches) expectError(upsertGame(snapshot, { ...NEW_GAME, ...patch }));
    expectError(upsertGame(snapshot, { ...NEW_GAME, iconType: 'unknown' } as unknown as GameUpsertInput));
    expectError(upsertGame(snapshot, { ...NEW_GAME, supportsDuo: 'yes' } as unknown as GameUpsertInput));
  });

  it('deletes a game and its cabinets, queue and announcements without changing other games', () => {
    const snapshot = success(enqueueEntry(playing(2), CHUNI, { playMode: 'solo', player1: '青空' }, 'other')).snapshot;
    const next = success(deleteGame(snapshot, MAIMAI)).snapshot;
    expect(next.games.some((game) => game.id === MAIMAI)).toBe(false);
    expect(next.cabinets.some((item) => item.gameId === MAIMAI)).toBe(false);
    expect(next.queue.some((entry) => entry.gameId === MAIMAI)).toBe(false);
    expect(next.announcements.some((event) => event.gameId === MAIMAI)).toBe(false);
    expect(getGameQueue(next, CHUNI)).toEqual(getGameQueue(snapshot, CHUNI));
    expect(next.settings).toEqual(snapshot.settings);
  });

  it('blocks deleting the last game and reports unknown IDs', () => {
    let snapshot = createInitialSnapshot();
    for (const gameId of [CHUNI, 'ongeki', 'sdvx']) snapshot = success(deleteGame(snapshot, gameId)).snapshot;
    expectError(deleteGame(snapshot, MAIMAI), '最后一个游戏');
    expectError(deleteGame(snapshot, 'missing'), '游戏不存在');
    expect(snapshot.games).toHaveLength(1);
  });
});

describe('settings and snapshot integrity', () => {
  it('merges partial settings, trims strings, and preserves explicit false', () => {
    const snapshot = createInitialSnapshot();
    const next = success(updateSettings(snapshot, { roomName: ' 周末机房 ', voiceEnabledByDefault: false })).snapshot;
    expect(next.settings).toEqual({ roomName: '周末机房', adminPasscode: '1234', voiceEnabledByDefault: false });
    const updated = success(updateSettings(next, { adminPasscode: ' 5678 ' })).snapshot;
    expect(updated.settings).toEqual({ ...next.settings, adminPasscode: '5678' });
    expect(snapshot.settings).toEqual(DEFAULT_SETTINGS);
    expect(success(updateSettings(snapshot, {})).snapshot.settings).toEqual(snapshot.settings);
  });

  it('rejects empty room names and passcodes and invalid runtime voice values', () => {
    const snapshot = createInitialSnapshot();
    expectError(updateSettings(snapshot, { roomName: ' ' }));
    expectError(updateSettings(snapshot, { adminPasscode: '' }));
    expectError(updateSettings(snapshot, { voiceEnabledByDefault: 'false' } as unknown as Partial<ArcadeSnapshot['settings']>));
  });

  it('stamps successful transitions with the current ISO time', () => {
    const snapshot = createInitialSnapshot();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T09:30:00.000Z'));
    const next = success(enqueueEntry(snapshot, MAIMAI, SOLO, 'owner'));
    expect(next.snapshot.updatedAt).toBe('2026-12-05T09:30:00.000Z');
    expect(next.entry!.createdAt).toBe(next.snapshot.updatedAt);
  });

  it('accepts deeply frozen inputs across every successful mutation without mutating them', () => {
    const waiting = queued(3);
    const active = playing(2);
    freezeDeep(waiting);
    freezeDeep(active);
    const waitingBefore = JSON.stringify(waiting);
    const activeBefore = JSON.stringify(active);
    const head = getGameQueue(waiting, MAIMAI)[0];
    const middle = getGameQueue(waiting, MAIMAI)[1];
    const operations: Array<() => EngineResult> = [
      () => enqueueEntry(waiting, MAIMAI, DUO, 'owner'),
      () => callNextToCabinet(waiting, CABINET_1),
      () => seatSpecificEntryToCabinet(waiting, CABINET_2, middle.id),
      () => finishCabinet(active, CABINET_1),
      () => finishAndRequeue(active, CABINET_1, 'owner'),
      () => deferQueueEntry(waiting, head.id),
      () => moveQueueEntry(waiting, middle.id, 'up'),
      () => removeQueueEntry(waiting, head.id),
      () => updateQueueEntry(waiting, head.id, DUO),
      () => clearGameQueue(waiting, MAIMAI),
      () => clearAllQueues(waiting),
      () => upsertGame(active, gameInput(active.games[0], { cabinetCount: 3 })),
      () => deleteGame(active, CHUNI),
      () => updateSettings(waiting, { roomName: '新机房' }),
    ];
    for (const operation of operations) {
      const result = success(operation());
      expect(result.snapshot).not.toBe(waiting);
      expect(result.snapshot).not.toBe(active);
      expect(result.snapshot.settings).not.toBe(waiting.settings);
      expect(result.snapshot.settings).not.toBe(active.settings);
    }
    expect(JSON.stringify(waiting)).toBe(waitingBefore);
    expect(JSON.stringify(active)).toBe(activeBefore);
  });

  it('isolates nested output data from the input snapshot', () => {
    const snapshot = playing(2);
    const next = success(updateSettings(snapshot, { roomName: '另一间机房' })).snapshot;
    next.games[0].name = 'Changed';
    next.cabinets[0].currentPlayers.push('Changed');
    next.queue[0].players.push('Changed');
    next.announcements[0].players.push('Changed');
    expect(snapshot.games[0].name).toBe('舞萌 maimai DX');
    expect(snapshot.cabinets[0].currentPlayers).not.toContain('Changed');
    expect(snapshot.queue[0].players).not.toContain('Changed');
    expect(snapshot.announcements[0].players).not.toContain('Changed');
  });
});

describe('2P duo single-player leave and automatic cascading split re-pairing', () => {
  it('skips explicit solo grinders and cascades following 2P duos forward to fill the gap', () => {
    let snapshot = createInitialSnapshot();
    const duo1 = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '奶茶', player2: '咕咕', remark: '一起打' }, 'c1'));
    snapshot = duo1.snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: false, player1: '小雨', remark: '单刷录手元' }, 'c2')).snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '阿白', player2: '咪咪', remark: '' }, 'c3')).snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '雪梨', player2: '团子', remark: '' }, 'c4')).snapshot;

    // 奶茶 leaves #1 -> 阿白 splits from #3 to pair with 咕咕; 雪梨 splits from #4 to pair with 咪咪; 团子 becomes tail seekingPair; 小雨 stays untouched at #2!
    const afterFirstLeave = success(leaveDuoPlayer(snapshot, duo1.entry!.id, 0));
    let q = getGameQueue(afterFirstLeave.snapshot, MAIMAI);
    expect(q).toHaveLength(4);
    expect(q[0].players).toEqual(['咕咕', '阿白']);
    expect(q[0].playMode).toBe('duo');
    expect(q[1].players).toEqual(['小雨']);
    expect(q[1].playMode).toBe('solo');
    expect(q[1].seekingPair).toBe(false);
    expect(q[1].remark).toBe('单刷录手元');
    expect(q[2].players).toEqual(['咪咪', '雪梨']);
    expect(q[2].playMode).toBe('duo');
    expect(q[3].players).toEqual(['团子']);
    expect(q[3].playMode).toBe('solo');
    expect(q[3].seekingPair).toBe(true);

    // Second single leave (阿白 leaves #1): 咪咪 moves up to pair with 咕咕, 雪梨 & 团子 re-pair cleanly, tail slot compacts away!
    const afterSecondLeave = success(leaveDuoPlayer(afterFirstLeave.snapshot, q[0].id, 1));
    q = getGameQueue(afterSecondLeave.snapshot, MAIMAI);
    expect(q).toHaveLength(3);
    expect(q[0].players).toEqual(['咕咕', '咪咪']);
    expect(q[0].playMode).toBe('duo');
    expect(q[1].players).toEqual(['小雨']);
    expect(q[1].remark).toBe('单刷录手元');
    expect(q[2].players).toEqual(['雪梨', '团子']);
    expect(q[2].playMode).toBe('duo');
  });

  it('keeps remaining player at slot as seekingPair when only solo grinders follow', () => {
    let snapshot = createInitialSnapshot();
    const duo1 = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '小熊', player2: '阿橙', remark: '' }, 'c1'));
    snapshot = duo1.snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', player1: '小雨', remark: '单刷冲段' }, 'c2')).snapshot;

    const afterLeave = success(leaveDuoPlayer(snapshot, duo1.entry!.id, 1));
    const q = getGameQueue(afterLeave.snapshot, MAIMAI);
    expect(q).toHaveLength(2);
    expect(q[0].players).toEqual(['小熊']);
    expect(q[0].playMode).toBe('solo');
    expect(q[0].seekingPair).toBe(true);
    expect(q[1].players).toEqual(['小雨']);
    expect(q[1].seekingPair).toBe(false);
    expect(q[1].remark).toBe('单刷冲段');
  });

  it('allows seekingPair enqueue without solo remark and auto-pairs into existing seekingPair slot', () => {
    let snapshot = createInitialSnapshot();
    const wait1 = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '雪梨', remark: '' }, 'c1'));
    snapshot = wait1.snapshot;
    expect(getGameQueue(snapshot, MAIMAI)[0].seekingPair).toBe(true);

    const wait2 = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '可可', remark: '' }, 'c2'));
    const q = getGameQueue(wait2.snapshot, MAIMAI);
    expect(q).toHaveLength(1);
    expect(q[0].players).toEqual(['雪梨', '可可']);
    expect(q[0].playMode).toBe('duo');
    expect(q[0].seekingPair).toBe(false);
  });

  it('supports direct 1-tap joinSeekingPair and rejects single-leave on solo entries', () => {
    let snapshot = createInitialSnapshot();
    const wait1 = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '雪梨', remark: '' }, 'c1'));
    snapshot = wait1.snapshot;
    expectError(leaveDuoPlayer(snapshot, wait1.entry!.id, 0), '仅双人拼机记录支持单人退排');

    const joined = success(joinSeekingPair(snapshot, wait1.entry!.id, '青空'));
    const q = getGameQueue(joined.snapshot, MAIMAI);
    expect(q[0].players).toEqual(['雪梨', '青空']);
    expect(q[0].playMode).toBe('duo');
    expect(q[0].seekingPair).toBe(false);
  });

  it('converts an explicit 1P solo grinder to seekingPair and auto-pairs strictly in FIFO order', () => {
    let snapshot = createInitialSnapshot();
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '奶茶', player2: '咕咕', remark: '' }, 'c1')).snapshot;
    const solo = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', player1: '小雨', remark: '单刷录手元' }, 'c2'));
    snapshot = solo.snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '阿白', player2: '咪咪', remark: '' }, 'c3')).snapshot;

    const converted = success(convertSoloToSeekingPair(snapshot, solo.entry!.id));
    const q = getGameQueue(converted.snapshot, MAIMAI);
    expect(q).toHaveLength(3);
    expect(q[0].players).toEqual(['奶茶', '咕咕']);
    expect(q[1].players).toEqual(['小雨', '阿白']);
    expect(q[1].playMode).toBe('duo');
    expect(q[1].seekingPair).toBe(false);
    expect(q[2].players).toEqual(['咪咪']);
    expect(q[2].seekingPair).toBe(true);
  });

  it('never lets a late seekingPair newcomer jump ahead of earlier 2P players when a waiter sits at #1', () => {
    let snapshot = createInitialSnapshot();
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '雪梨', remark: '' }, 'c1')).snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', player1: '小雨', remark: '单刷' }, 'c2')).snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '阿白', player2: '咪咪', remark: '' }, 'c3')).snapshot;

    const newcomer = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '可可', remark: '' }, 'c4'));
    const q = getGameQueue(newcomer.snapshot, MAIMAI);
    expect(q).toHaveLength(3);
    expect(q[0].players).toEqual(['雪梨', '阿白']);
    expect(q[1].players).toEqual(['小雨']);
    expect(q[1].remark).toBe('单刷');
    expect(q[2].players).toEqual(['咪咪', '可可']);
  });

  it('auto-repacks new duos but keeps a finishing duo together behind an earlier seeker', () => {
    // Case 1: 2P enqueue behind an existing seekingPair waiter
    let snapshot = createInitialSnapshot();
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', player1: '小雨', remark: '单刷' }, 'c1')).snapshot;
    snapshot = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '团子', remark: '' }, 'c2')).snapshot;
    const afterDuoEnqueue = success(enqueueEntry(snapshot, MAIMAI, { playMode: 'duo', player1: '小熊', player2: '阿橙', remark: '' }, 'c3'));
    let q = getGameQueue(afterDuoEnqueue.snapshot, MAIMAI);
    expect(q).toHaveLength(3);
    expect(q[0].players).toEqual(['小雨']);
    expect(q[0].seekingPair).toBe(false);
    expect(q[1].players).toEqual(['团子', '小熊']);
    expect(q[1].playMode).toBe('duo');
    expect(q[2].players).toEqual(['阿橙']);
    expect(q[2].seekingPair).toBe(true);

    // Case 2: finishing 2P duo hits finishAndRequeue while a seekingPair waiter remains in queue
    let snap2 = createInitialSnapshot();
    snap2 = success(enqueueEntry(snap2, MAIMAI, { playMode: 'duo', player1: '小熊', player2: '阿橙', remark: '' }, 'c1')).snapshot;
    snap2 = success(seatSpecificEntryToCabinet(snap2, CABINET_1, snap2.queue[0].id)).snapshot;
    snap2 = success(enqueueEntry(snap2, MAIMAI, { playMode: 'duo', player1: '奶茶', player2: '咕咕', remark: '' }, 'c2')).snapshot;
    snap2 = success(enqueueEntry(snap2, MAIMAI, { playMode: 'solo', player1: '小雨', remark: '单刷' }, 'c3')).snapshot;
    snap2 = success(enqueueEntry(snap2, MAIMAI, { playMode: 'solo', seekingPair: true, player1: '团子', remark: '' }, 'c4')).snapshot;

    // 1号机 (小熊 & 阿橙) finishes and requeues -> 奶茶 & 咕咕 take 1号机; remaining queue has 小雨(单刷), 团子(待拼) -> 团子 pairs with 小熊, 阿橙 waits at tail!
    const afterRequeue = success(finishAndRequeue(snap2, CABINET_1, 'c1', { autoCallNext: true }));
    expect(getGameCabinets(afterRequeue.snapshot, MAIMAI)[0].currentPlayers).toEqual(['奶茶', '咕咕']);
    q = getGameQueue(afterRequeue.snapshot, MAIMAI);
    expect(q).toHaveLength(4);
    expect(q[0].players).toEqual(['奶茶', '咕咕']);
    expect(cabinet(afterRequeue.snapshot)).toMatchObject({ status: 'calling', startedAt: null });
    expect(q[1].players).toEqual(['小雨']);
    expect(q[1].seekingPair).toBe(false);
    expect(q[2].players).toEqual(['团子']);
    expect(q[2].seekingPair).toBe(true);
    expect(q[3].players).toEqual(['小熊', '阿橙']);
    expect(q[3].keepTogether).toBe(true);
  });
});
