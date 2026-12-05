import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialSnapshot } from '../defaults';
import {
  callNextToCabinet,
  clearAllQueues,
  clearGameQueue,
  convertSoloToSeekingPair,
  deferQueueEntry,
  enqueueEntry,
  finishAndRequeue,
  finishCabinet,
  getGameQueue,
  getNextCabinetEntry,
  joinSeekingPair,
  leaveDuoPlayer,
  removeQueueEntry,
  sanitizeDuplicatePlayers,
  seatSpecificEntryToCabinet,
  updateQueueEntry,
  updateSettings,
  upsertGame,
  validateEnqueueInput,
} from '../queueEngine';
import type { ArcadeSnapshot, EngineResult, EnqueueInput } from '../../types/queue';

const GAME = 'maimai';
const CAB1 = 'maimai-cabinet-1';
const CAB2 = 'maimai-cabinet-2';
const CAB3 = 'maimai-cabinet-3';
const solo = (player1: string): EnqueueInput => ({ playMode: 'solo', player1, remark: '单刷' });
const seeking = (player1: string): EnqueueInput => ({ playMode: 'solo', player1, seekingPair: true });
const duo = (player1: string, player2: string): EnqueueInput => ({ playMode: 'duo', player1, player2 });
function success(result: EngineResult) {
  if (!result.ok) throw new Error(result.error);
  return result;
}
function cabinet(snapshot: ArcadeSnapshot, id = CAB1) {
  return snapshot.cabinets.find((item) => item.id === id)!;
}
function enqueue(snapshot: ArcadeSnapshot, input: EnqueueInput) {
  return success(enqueueEntry(snapshot, GAME, input, 'owner')).snapshot;
}
function waiting(...names: string[]) {
  return names.reduce((snapshot, name) => enqueue(snapshot, solo(name)), createInitialSnapshot());
}
function playing(...names: string[]) {
  let snapshot = enqueue(createInitialSnapshot(), duo('Finisher A', 'Finisher B'));
  snapshot = success(seatSpecificEntryToCabinet(snapshot, CAB1, snapshot.queue[0].id)).snapshot;
  return names.reduce((state, name) => enqueue(state, solo(name)), snapshot);
}
function freezeDeep(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  Object.values(value).forEach(freezeDeep);
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('calling is a queue reservation until explicit confirmation', () => {
  it('reads an idle unassigned head, the exact calling binding, and nothing for playing or missing cabinets', () => {
    const snapshot = waiting('A', 'B', 'C');
    expect(getNextCabinetEntry(snapshot, CAB1)?.id).toBe(snapshot.queue[0].id);
    expect(getNextCabinetEntry(snapshot, 'missing')).toBeUndefined();
    expect(getNextCabinetEntry(snapshot, 'chunithm-cabinet-1')).toBeUndefined();
    const first = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    expect(getNextCabinetEntry(first, CAB1)?.id).toBe(snapshot.queue[0].id);
    expect(getNextCabinetEntry(first, CAB2)?.id).toBe(snapshot.queue[1].id);
    const confirmed = success(seatSpecificEntryToCabinet(first, CAB1, snapshot.queue[0].id)).snapshot;
    expect(getNextCabinetEntry(confirmed, CAB1)).toBeUndefined();
    expect(getNextCabinetEntry(confirmed, CAB2)?.id).toBe(snapshot.queue[1].id);
  });

  it('only explicit confirmation consumes the queue and starts the clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T00:00:00.000Z'));
    const snapshot = enqueue(createInitialSnapshot(), duo('A', 'B'));
    const entryId = snapshot.queue[0].id;
    const called = success(callNextToCabinet(snapshot, CAB1));
    expect(cabinet(called.snapshot)).toMatchObject({ status: 'calling', currentEntryId: entryId, startedAt: null });
    expect(called.snapshot.queue).toEqual(snapshot.queue);
    expect(called.announcement?.phase).toBe('calling');
    vi.setSystemTime(new Date('2026-12-05T00:02:00.000Z'));
    const confirmed = success(seatSpecificEntryToCabinet(called.snapshot, CAB1, entryId));
    expect(cabinet(confirmed.snapshot)).toMatchObject({
      status: 'playing', currentEntryId: entryId, currentPlayers: ['A', 'B'],
      startedAt: '2026-12-05T00:02:00.000Z',
    });
    expect(confirmed.snapshot.queue).toEqual([]);
    expect(confirmed.announcement?.phase).toBe('playing');
    expect(confirmed.announcement?.createdAt).toBe(cabinet(confirmed.snapshot).startedAt);
    expect(called.snapshot.queue).toHaveLength(1);
    expect(finishCabinet(called.snapshot, CAB1).ok).toBe(false);
    expect(finishAndRequeue(called.snapshot, CAB1, 'owner').ok).toBe(false);
  });

  it('prevents repeated calling and stealing another cabinet reservation, including idle confirmations', () => {
    const snapshot = waiting('A', 'B');
    const first = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    const before = structuredClone(first);
    expect(callNextToCabinet(first, CAB1).ok).toBe(false);
    expect(seatSpecificEntryToCabinet(first, CAB2, snapshot.queue[0].id).ok).toBe(false);
    const both = success(callNextToCabinet(first, CAB2)).snapshot;
    expect(seatSpecificEntryToCabinet(both, CAB2, snapshot.queue[0].id).ok).toBe(false);
    expect(first).toEqual(before);
    expect(new Set(both.cabinets.filter((item) => item.status === 'calling').map((item) => item.currentEntryId)).size).toBe(2);
    const secondConfirmed = success(seatSpecificEntryToCabinet(both, CAB2, snapshot.queue[1].id)).snapshot;
    expect(cabinet(secondConfirmed).currentEntryId).toBe(snapshot.queue[0].id);
    const allConfirmed = success(seatSpecificEntryToCabinet(secondConfirmed, CAB1, snapshot.queue[0].id)).snapshot;
    expect(allConfirmed.queue).toEqual([]);
    expect(allConfirmed.cabinets.filter((item) => item.status === 'playing')).toHaveLength(2);
  });

  it('finishing skips another calling entry without consuming either waiter', () => {
    const snapshot = success(callNextToCabinet(playing('A', 'B'), CAB2)).snapshot;
    const result = success(finishCabinet(snapshot, CAB1));
    expect(cabinet(result.snapshot)).toMatchObject({ status: 'calling', currentPlayers: ['B'], startedAt: null });
    expect(cabinet(result.snapshot, CAB2)).toEqual(cabinet(snapshot, CAB2));
    expect(result.snapshot.queue).toEqual(snapshot.queue);
    expect(result.announcement?.phase).toBe('calling');
  });

  it('does not auto-call its own requeue when every original waiter is reserved elsewhere', () => {
    const snapshot = success(callNextToCabinet(playing('A'), CAB2)).snapshot;
    const result = success(finishAndRequeue(snapshot, CAB1, 'finisher'));
    expect(cabinet(result.snapshot).status).toBe('idle');
    expect(cabinet(result.snapshot, CAB2)).toEqual(cabinet(snapshot, CAB2));
    expect(result.snapshot.queue).toHaveLength(2);
    expect(result.announcement).toBeUndefined();
  });

  it('keeps two existing calling bindings unique when a third cabinet finishes into a later seeking-pair repack', () => {
    let snapshot = playing();
    const game = snapshot.games[0];
    snapshot = success(upsertGame(snapshot, { ...game, cabinetCount: 3 })).snapshot;
    snapshot = enqueue(snapshot, duo('A', 'B'));
    snapshot = enqueue(snapshot, seeking('C'));
    snapshot = enqueue(snapshot, duo('D', 'E'));
    snapshot = success(callNextToCabinet(snapshot, CAB2)).snapshot;
    snapshot = success(callNextToCabinet(snapshot, CAB3)).snapshot;
    const originalHead = getNextCabinetEntry(snapshot, CAB1);
    // A playing cabinet has no NEXT; the only unassigned waiter is E at #3.
    expect(originalHead).toBeUndefined();
    const unassignedId = getGameQueue(snapshot, GAME)[2].id;
    const callingBefore = [structuredClone(cabinet(snapshot, CAB2)), structuredClone(cabinet(snapshot, CAB3))];
    const result = success(finishAndRequeue(snapshot, CAB1, 'finisher'));
    expect(cabinet(result.snapshot)).toMatchObject({
      status: 'calling', currentEntryId: unassignedId, currentPlayers: ['E'], startedAt: null,
    });
    expect([cabinet(result.snapshot, CAB2), cabinet(result.snapshot, CAB3)]).toEqual(callingBefore);
    const bound = result.snapshot.cabinets.filter((item) => item.gameId === GAME && item.status === 'calling');
    expect(bound).toHaveLength(3);
    expect(new Set(bound.map((item) => item.currentEntryId)).size).toBe(3);
    expect(result.snapshot.queue.map((entry) => entry.players)).toEqual([
      ['A', 'B'], ['C', 'D'], ['E'], ['Finisher A', 'Finisher B'],
    ]);
    expect(result.announcement).toMatchObject({ phase: 'calling', players: ['E'] });
    for (const item of bound) {
      expect(getNextCabinetEntry(result.snapshot, item.id)?.players).toEqual(item.currentPlayers);
      expect(item.startedAt).toBeNull();
    }
  });
});

describe('deferring and refreshing calling groups', () => {
  it('marks the called player away at the same original order and calls an available successor', () => {
    const snapshot = success(callNextToCabinet(waiting('A', 'B', 'C'), CAB1)).snapshot;
    const head = snapshot.queue[0];
    const result = success(deferQueueEntry(snapshot, head.id));
    expect(getGameQueue(result.snapshot, GAME).map((entry) => entry.players[0])).toEqual(['A', 'B', 'C']);
    expect(result.entry?.away).toBe(true);
    expect(cabinet(result.snapshot)).toMatchObject({ status: 'calling', currentPlayers: ['B'], startedAt: null });
    expect(result.entry?.deferredCount).toBe(1);
    expect(result.announcement).toMatchObject({ phase: 'calling', players: ['B'] });
    expect(result.snapshot.queue).toHaveLength(3);
  });

  it('skips the successor already calling on the second cabinet instead of double-binding it', () => {
    let snapshot = waiting('A', 'B', 'C');
    snapshot = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    snapshot = success(callNextToCabinet(snapshot, CAB2)).snapshot;
    const result = success(deferQueueEntry(snapshot, snapshot.queue[0].id));
    expect(cabinet(result.snapshot)).toMatchObject({ status: 'calling', currentPlayers: ['C'] });
    expect(cabinet(result.snapshot, CAB2)).toEqual(cabinet(snapshot, CAB2));
    expect(getGameQueue(result.snapshot, GAME).map((entry) => entry.players[0])).toEqual(['A', 'B', 'C']);
    expect(result.entry?.away).toBe(true);
  });

  it('allows a lone calling tail to defer, clears all binding fields and never immediately calls itself', () => {
    const snapshot = success(callNextToCabinet(waiting('A'), CAB1)).snapshot;
    const result = success(deferQueueEntry(snapshot, snapshot.queue[0].id));
    expect(cabinet(result.snapshot)).toMatchObject({
      status: 'idle', currentEntryId: null, currentPlayers: [], currentPlayMode: null,
      currentRemark: '', startedAt: null,
    });
    expect(result.snapshot.queue).toHaveLength(1);
    expect(result.entry?.deferredCount).toBe(1);
    expect(result.announcement).toBeUndefined();
    expect(result.snapshot.announcements).toEqual(snapshot.announcements);
    expect(enqueueEntry(result.snapshot, GAME, solo('a'), 'owner').ok).toBe(false);
  });

  it('refreshes a called edit from the queue rather than retaining its old nickname or mode', () => {
    const snapshot = success(callNextToCabinet(waiting('A', 'B'), CAB1)).snapshot;
    const result = success(updateQueueEntry(snapshot, snapshot.queue[0].id, duo('New A', 'New B')));
    expect(cabinet(result.snapshot)).toMatchObject({
      status: 'calling', currentPlayers: ['New A', 'New B'], currentPlayMode: 'duo', currentRemark: '', startedAt: null,
    });
    expect(getNextCabinetEntry(result.snapshot, CAB1)?.players).toEqual(['New A', 'New B']);
  });

  it('refreshes joins, conversion and cascading single-player leave, releasing dropped calling slots', () => {
    let snapshot = enqueue(createInitialSnapshot(), seeking('A'));
    snapshot = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    snapshot = success(joinSeekingPair(snapshot, snapshot.queue[0].id, 'B')).snapshot;
    expect(cabinet(snapshot)).toMatchObject({ currentPlayers: ['A', 'B'], currentPlayMode: 'duo' });
    snapshot = enqueue(snapshot, duo('C', 'D'));
    snapshot = success(callNextToCabinet(snapshot, CAB2)).snapshot;
    snapshot = success(leaveDuoPlayer(snapshot, snapshot.queue[0].id, 1)).snapshot;
    expect(cabinet(snapshot)).toMatchObject({ status: 'calling', currentPlayers: ['A'] });
    expect(cabinet(snapshot, CAB2)).toMatchObject({ status: 'calling', currentPlayers: ['C', 'D'], currentPlayMode: 'duo' });
    snapshot = success(removeQueueEntry(snapshot, snapshot.queue[0].id)).snapshot;
    expect(cabinet(snapshot)).toMatchObject({ status: 'idle', currentPlayers: [] });
    expect(cabinet(snapshot, CAB2)).toMatchObject({ status: 'calling', currentPlayers: ['C', 'D'] });
    const grinder = success(callNextToCabinet(waiting('X'), CAB1)).snapshot;
    const converted = success(convertSoloToSeekingPair(grinder, grinder.queue[0].id)).snapshot;
    expect(cabinet(converted)).toMatchObject({ status: 'calling', currentPlayers: ['X'], currentRemark: '单刷' });
    expect(getNextCabinetEntry(converted, CAB1)?.seekingPair).toBe(true);
  });

  it('releases removed/cleared calling groups while leaving playing sessions untouched', () => {
    const snapshot = success(callNextToCabinet(playing('A', 'B'), CAB2)).snapshot;
    const removed = success(removeQueueEntry(snapshot, snapshot.queue[0].id)).snapshot;
    expect(cabinet(removed, CAB2)).toMatchObject({ status: 'idle', currentPlayers: [], currentEntryId: null });
    expect(cabinet(removed)).toEqual(cabinet(snapshot));
    for (const clear of [() => clearGameQueue(snapshot, GAME), () => clearAllQueues(snapshot)]) {
      const result = success(clear()).snapshot;
      expect(cabinet(result)).toEqual(cabinet(snapshot));
      expect(cabinet(result, CAB2)).toMatchObject({ status: 'idle', currentPlayers: [], currentEntryId: null });
    }
  });
});

describe('normalized nickname uniqueness in every insertion path', () => {
  it.each(['alice bob', ' ALICE   Bob ', 'ＡＬＩＣＥ\tＢｏｂ', 'Alice　　Bob'])('rejects equivalent queue names %j within a game but allows another game', (name) => {
    const snapshot = waiting('Alice Bob');
    expect(enqueueEntry(snapshot, GAME, solo(name), 'owner').ok).toBe(false);
    expect(enqueueEntry(snapshot, 'chunithm', { playMode: 'solo', player1: name }, 'owner').ok).toBe(true);
    expect(validateEnqueueInput(snapshot.games[0], duo('Alice Bob', name)).ok).toBe(false);
  });

  it('rejects auto-pair enqueue, adding oneself and joining names already queued/calling/playing', () => {
    let snapshot = enqueue(createInitialSnapshot(), seeking('Alice'));
    const entryId = snapshot.queue[0].id;
    expect(joinSeekingPair(snapshot, entryId, ' ＡＬＩＣＥ ').ok).toBe(false);
    expect(enqueueEntry(snapshot, GAME, seeking('ALICE'), 'owner').ok).toBe(false);
    snapshot = enqueue(snapshot, solo('Bob'));
    expect(joinSeekingPair(snapshot, entryId, ' BOB ').ok).toBe(false);
    snapshot = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    expect(enqueueEntry(snapshot, GAME, duo('alice', 'New'), 'owner').ok).toBe(false);
    snapshot = success(seatSpecificEntryToCabinet(snapshot, CAB1, entryId)).snapshot;
    snapshot = enqueue(snapshot, seeking('Carol'));
    const carol = getGameQueue(snapshot, GAME).find((entry) => entry.players[0] === 'Carol')!;
    expect(joinSeekingPair(snapshot, carol.id, 'Alice').ok).toBe(false);
    expect(enqueueEntry(snapshot, GAME, solo('alice'), 'owner').ok).toBe(false);
  });

  it('permits retaining one own called nickname during edit but rejects other queue, calling and playing conflicts', () => {
    let snapshot = waiting('Alice', 'Bob', 'Carol');
    snapshot = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    snapshot = success(callNextToCabinet(snapshot, CAB2)).snapshot;
    const aliceId = snapshot.queue[0].id;
    expect(updateQueueEntry(snapshot, aliceId, solo(' ALICE ')).ok).toBe(true);
    expect(updateQueueEntry(snapshot, aliceId, duo('Alice', 'alice')).ok).toBe(false);
    expect(updateQueueEntry(snapshot, aliceId, solo('bob')).ok).toBe(false);
    expect(updateQueueEntry(snapshot, aliceId, solo('carol')).ok).toBe(false);
    snapshot = success(seatSpecificEntryToCabinet(snapshot, CAB2, snapshot.queue[1].id)).snapshot;
    expect(updateQueueEntry(snapshot, aliceId, solo('bob')).ok).toBe(false);
  });

  it('lets finishers requeue only their own playing cabinet, not duplicates in old waiting data or another playing cabinet', () => {
    const snapshot = playing('Queued');
    expect(finishAndRequeue(snapshot, CAB1, 'owner').ok).toBe(true);
    const queueConflict = structuredClone(snapshot);
    queueConflict.queue[0].players = ['Ｆｉｎｉｓｈｅｒ　Ａ'];
    expect(finishAndRequeue(queueConflict, CAB1, 'owner').ok).toBe(false);
    const playingConflict = structuredClone(snapshot);
    cabinet(playingConflict, CAB2).status = 'playing';
    cabinet(playingConflict, CAB2).currentPlayers = ['finisher a'];
    cabinet(playingConflict, CAB2).currentPlayMode = 'solo';
    expect(finishAndRequeue(playingConflict, CAB1, 'owner').ok).toBe(false);
    const internalConflict = structuredClone(snapshot);
    cabinet(internalConflict).currentPlayers = ['Alice', 'ＡＬＩＣＥ'];
    expect(finishAndRequeue(internalConflict, CAB1, 'owner').ok).toBe(false);
  });

  it('failed calls/joins/edits/requeues are atomic and generate neither IDs nor timestamps', () => {
    let snapshot = enqueue(createInitialSnapshot(), seeking('Alice'));
    snapshot = enqueue(snapshot, solo('Bob'));
    snapshot = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    const requeueConflict = playing('Queued');
    requeueConflict.queue[0].players = ['Finisher A'];
    const before = structuredClone(snapshot);
    const conflictBefore = structuredClone(requeueConflict);
    freezeDeep(snapshot);
    freezeDeep(requeueConflict);
    const randomUUID = vi.fn(() => 'unexpected-id');
    vi.stubGlobal('crypto', { randomUUID });
    const timestamp = vi.spyOn(Date.prototype, 'toISOString');
    const entryId = snapshot.queue[0].id;
    const failures = [
      enqueueEntry(snapshot, GAME, solo('ALICE'), 'owner'),
      enqueueEntry(snapshot, GAME, duo('New', 'new'), 'owner'),
      joinSeekingPair(snapshot, entryId, 'Alice'),
      joinSeekingPair(snapshot, entryId, 'BOB'),
      updateQueueEntry(snapshot, entryId, solo('Bob')),
      callNextToCabinet(snapshot, CAB1),
      seatSpecificEntryToCabinet(snapshot, CAB2, entryId),
      finishAndRequeue(requeueConflict, CAB1, 'owner'),
    ];
    expect(failures.every((result) => !result.ok)).toBe(true);
    expect(randomUUID).not.toHaveBeenCalled();
    expect(timestamp).not.toHaveBeenCalled();
    expect(snapshot).toEqual(before);
    expect(requeueConflict).toEqual(conflictBefore);
  });
});

describe('legacy duplicate player sanitization', () => {
  it('prioritizes unchanged playing cabinets, keeps FIFO winners and downgrades a surviving duo member to seekingPair', () => {
    let snapshot = playing();
    snapshot = enqueue(snapshot, duo('A', 'B'));
    snapshot = enqueue(snapshot, duo('C', 'D'));
    snapshot = enqueue(snapshot, duo('E', 'F'));
    snapshot = enqueue(snapshot, solo('G'));
    snapshot = success(enqueueEntry(snapshot, 'chunithm', { playMode: 'solo', player1: 'Finisher A' }, 'other')).snapshot;
    const queue = getGameQueue(snapshot, GAME);
    queue[1].players = ['FINISHER A', 'a'];
    queue[2].players = ['Ｂ', 'Survivor'];
    queue[3].players = ['survivor'];
    cabinet(snapshot, CAB2).status = 'calling';
    cabinet(snapshot, CAB2).currentEntryId = queue[1].id;
    cabinet(snapshot, CAB2).currentPlayers = ['stale nickname'];
    cabinet(snapshot, CAB2).currentPlayMode = 'duo';
    cabinet(snapshot, CAB2).startedAt = 'invalid-old-clock';
    snapshot.queue.reverse();
    const before = structuredClone(snapshot);
    freezeDeep(snapshot);
    const migrated = sanitizeDuplicatePlayers(snapshot);
    expect(getGameQueue(migrated, GAME)).toMatchObject([
      { id: queue[0].id, players: ['A', 'B'], position: 1, playMode: 'duo' },
      { id: queue[2].id, players: ['Survivor'], position: 2, playMode: 'solo', seekingPair: true },
    ]);
    expect(getGameQueue(migrated, GAME)).toHaveLength(2);
    expect(getGameQueue(migrated, 'chunithm')[0].players).toEqual(['Finisher A']);
    expect(cabinet(migrated)).toEqual(cabinet(before));
    expect(cabinet(migrated, CAB2)).toMatchObject({ status: 'idle', currentEntryId: null, currentPlayers: [], startedAt: null });
    expect(migrated.updatedAt).toBe(before.updatedAt);
    expect(migrated.announcements).toEqual(before.announcements);
    expect(snapshot).toEqual(before);
    expect(sanitizeDuplicatePlayers(migrated)).toEqual(migrated);
  });

  it('does not give calling entries priority over an earlier queue occurrence and folds same-group legacy names', () => {
    let snapshot = enqueue(createInitialSnapshot(), duo('Alice', 'Bob'));
    snapshot = enqueue(snapshot, duo('Carol', 'Dave'));
    const queue = getGameQueue(snapshot, GAME);
    queue[0].players = ['Ａｌｉｃｅ', 'alice'];
    queue[1].players = ['ALICE', 'New'];
    cabinet(snapshot).status = 'calling';
    cabinet(snapshot).currentEntryId = queue[1].id;
    cabinet(snapshot).currentPlayers = ['ALICE', 'New'];
    cabinet(snapshot).currentPlayMode = 'duo';
    const migrated = sanitizeDuplicatePlayers(snapshot);
    expect(getGameQueue(migrated, GAME)).toMatchObject([
      { players: ['Ａｌｉｃｅ'], playMode: 'solo', seekingPair: true },
      { players: ['New'], playMode: 'solo', seekingPair: true },
    ]);
    expect(cabinet(migrated)).toMatchObject({ status: 'calling', currentPlayers: ['New'], currentPlayMode: 'solo', startedAt: null });
  });

  it('central completion releases duplicate/orphan bindings without modifying playing even in malformed legacy state', () => {
    let snapshot = waiting('A');
    snapshot = success(callNextToCabinet(snapshot, CAB1)).snapshot;
    Object.assign(cabinet(snapshot, CAB2), cabinet(snapshot), { id: CAB2, cabinetNumber: 2, label: '2号机' });
    const result = success(updateSettings(snapshot, { roomName: 'Room' })).snapshot;
    expect(cabinet(result).status).toBe('calling');
    expect(cabinet(result, CAB2)).toMatchObject({ status: 'idle', currentEntryId: null, currentPlayers: [] });
    const orphan = structuredClone(snapshot);
    cabinet(orphan).currentEntryId = 'missing';
    const migrated = sanitizeDuplicatePlayers(orphan);
    expect(cabinet(migrated).status).toBe('idle');
    expect(cabinet(migrated, CAB2)).toMatchObject({ status: 'calling', currentPlayers: ['A'] });
  });
});
