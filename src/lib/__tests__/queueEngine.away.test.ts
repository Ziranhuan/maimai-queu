import { describe, expect, it } from 'vitest';
import { createInitialSnapshot } from '../defaults';
import {
  callNextToCabinet, canFinishCabinetPlayer, deferQueueEntry, enqueueEntry,
  finishAndRequeue, finishCabinetPlayer, getAvailableGameQueue, getAwayGameQueue,
  getGameQueue, getNextCabinetEntry, joinSeekingPair, resumeQueueEntry,
  sanitizeDuplicatePlayers, seatSpecificEntryToCabinet,
} from '../queueEngine';
import type { ArcadeSnapshot, EngineResult } from '../../types/queue';
const GAME = 'maimai', CAB = 'maimai-cabinet-1';
function success(result: EngineResult) { if (!result.ok) throw new Error(result.error); return result; }
function pair() {
  let snapshot = success(enqueueEntry(createInitialSnapshot(), GAME, {
    playMode: 'solo', seekingPair: true, player1: 'A', remark: 'A备注',
  }, 'device-A')).snapshot;
  snapshot = success(joinSeekingPair(snapshot, snapshot.queue[0].id, 'B', 'B备注', 'device-B')).snapshot;
  return snapshot;
}
function seek(snapshot: ArcadeSnapshot, name: string) {
  return success(enqueueEntry(snapshot, GAME, { playMode: 'solo', seekingPair: true, player1: name, remark: name + '备注' }, 'device-' + name)).snapshot;
}
function actor(name: string) { return { clientToken: 'device-' + name, nickname: name }; }

describe('personal away keeps original order until manual return', () => {
  it('away A lets B pair with C, keeps A metadata, and returning A never steals the new BC NEXT', () => {
    let snapshot = seek(pair(), 'C');
    const original = getGameQueue(snapshot, GAME)[0];
    snapshot = success(callNextToCabinet(snapshot, CAB)).snapshot;
    snapshot = success(deferQueueEntry(snapshot, original.id, 0)).snapshot;
    const away = getAwayGameQueue(snapshot, GAME)[0];
    expect(away).toMatchObject({ players: ['A'], playMode: 'solo', remark: 'A备注', playerClientTokens: ['device-A'], playerOrderKeys: [original.playerOrderKeys![0]] });
    expect(snapshot.cabinets[0]).toMatchObject({ status: 'calling', currentPlayers: ['B', 'C'] });
    const binding = structuredClone(snapshot.cabinets[0]);
    const before = structuredClone(snapshot);
    expect(resumeQueueEntry(snapshot, away.id, actor('Visitor')).ok).toBe(false);
    expect(snapshot).toEqual(before);
    const repeated = success(deferQueueEntry(snapshot, away.id)).snapshot;
    expect(repeated).toEqual(snapshot);
    snapshot = success(resumeQueueEntry(snapshot, away.id, actor('A'))).snapshot;
    expect(snapshot.cabinets[0]).toEqual(binding);
    expect(getAvailableGameQueue(snapshot, GAME).map((entry) => entry.players)).toEqual([['A'], ['B', 'C']]);
    expect(getAwayGameQueue(snapshot, GAME)).toEqual([]);
    expect(sanitizeDuplicatePlayers(snapshot)).toEqual(snapshot);
  });

  it('restores original keys and FIFO pairing when the ready groups are not bound to a cabinet', () => {
    let snapshot = seek(pair(), 'C');
    const originalKeys = [...snapshot.queue[0].playerOrderKeys!];
    snapshot = success(deferQueueEntry(snapshot, snapshot.queue[0].id, 0)).snapshot;
    const away = getAwayGameQueue(snapshot, GAME)[0];
    snapshot = success(resumeQueueEntry(snapshot, away.id, actor('A'))).snapshot;
    expect(getAvailableGameQueue(snapshot, GAME).map((entry) => entry.players)).toEqual([['A', 'B'], ['C']]);
    expect(getAvailableGameQueue(snapshot, GAME)[0].playerOrderKeys).toEqual(originalKeys);
    expect(getAvailableGameQueue(snapshot, GAME)[0].playerRemarks).toEqual(['A备注', 'B备注']);
  });

  it('skips all away players, keeps same-game deduplication and gives stable deterministic legacy keys', () => {
    let snapshot = seek(seek(pair(), 'C'), 'D');
    while (getAvailableGameQueue(snapshot, GAME).length) {
      snapshot = success(deferQueueEntry(snapshot, getAvailableGameQueue(snapshot, GAME)[0].id)).snapshot;
    }
    expect(getAwayGameQueue(snapshot, GAME)).toHaveLength(4);
    expect(snapshot.queue.every((entry) => entry.players.length === 1 && entry.playMode === 'solo')).toBe(true);
    expect(getNextCabinetEntry(snapshot, CAB)).toBeUndefined();
    expect(callNextToCabinet(snapshot, CAB).ok).toBe(false);
    expect(enqueueEntry(snapshot, GAME, { playMode: 'solo', seekingPair: true, player1: 'a' }, 'other').ok).toBe(false);
    const legacy = pair();
    delete legacy.queue[0].playerOrderKeys;
    legacy.queue[0].away = true;
    const migrated = sanitizeDuplicatePlayers(legacy);
    expect(getAwayGameQueue(migrated, GAME)).toHaveLength(2);
    expect(sanitizeDuplicatePlayers(migrated)).toEqual(migrated);
    expect(sanitizeDuplicatePlayers(structuredClone(legacy))).toEqual(migrated);
    expect(new Set(migrated.queue.flatMap((entry) => entry.playerOrderKeys!)).size).toBe(2);
  });
});

describe('per-player finish and fixed whole-group requeue', () => {
  it('ends only A and preserves B session timer/mode/notes/token until the last player leaves', () => {
    let snapshot = seek(pair(), 'C');
    snapshot = success(seatSpecificEntryToCabinet(snapshot, CAB, snapshot.queue[0].id)).snapshot;
    const startedAt = snapshot.cabinets[0].startedAt;
    expect(canFinishCabinetPlayer(snapshot.cabinets[0], 1, actor('A'))).toBe(false);
    snapshot = success(finishCabinetPlayer(snapshot, CAB, 0, { actor: actor('A') })).snapshot;
    expect(snapshot.cabinets[0]).toMatchObject({ status: 'playing', currentPlayers: ['B'], currentPlayMode: 'duo',
      startedAt, currentRemark: 'B备注', currentPlayerRemarks: ['B备注'], currentPlayerClientTokens: ['device-B'] });
    expect(finishCabinetPlayer(snapshot, CAB, 0, { actor: actor('A') }).ok).toBe(false);
    expect(snapshot.queue.map((entry) => entry.players)).toEqual([['C']]);
    snapshot = success(finishCabinetPlayer(snapshot, CAB, 0, { actor: actor('B') })).snapshot;
    expect(snapshot.cabinets[0]).toMatchObject({ status: 'calling', currentPlayers: ['C'], startedAt: null });
  });

  it('keeps AB together at the tail behind an earlier seeker with fresh keys, and duplicate requeues yield one identity', () => {
    let snapshot = pair();
    const oldKeys = [...snapshot.queue[0].playerOrderKeys!];
    snapshot = success(seatSpecificEntryToCabinet(snapshot, CAB, snapshot.queue[0].id)).snapshot;
    snapshot = seek(snapshot, 'C');
    const first = success(finishAndRequeue(snapshot, CAB, 'device-A', { actor: actor('A'), autoCallNext: false }));
    const staleParallel = success(finishAndRequeue(snapshot, CAB, 'device-B', { actor: actor('B'), autoCallNext: false }));
    expect(first.entry!.id).toBe(staleParallel.entry!.id);
    expect(first.entry).toMatchObject({ players: ['A', 'B'], keepTogether: true, playerRemarks: ['A备注', 'B备注'], playerClientTokens: ['device-A', 'device-B'] });
    expect(first.entry!.playerOrderKeys).not.toEqual(oldKeys);
    expect(getAvailableGameQueue(first.snapshot, GAME).map((entry) => entry.players)).toEqual([['C'], ['A', 'B']]);
    expect(finishAndRequeue(first.snapshot, CAB, 'device-B', { actor: actor('B') }).ok).toBe(false);
    expect(first.snapshot.queue.filter((entry) => entry.players.includes('A'))).toHaveLength(1);
  });

  it('requeues only still-playing B as a seeker and never revives A after an individual finish', () => {
    let snapshot = pair();
    snapshot = success(seatSpecificEntryToCabinet(snapshot, CAB, snapshot.queue[0].id)).snapshot;
    snapshot = success(finishCabinetPlayer(snapshot, CAB, 0, { actor: actor('A') })).snapshot;
    const result = success(finishAndRequeue(snapshot, CAB, 'device-B', { actor: actor('B') }));
    expect(result.entry).toMatchObject({ players: ['B'], playMode: 'solo', seekingPair: true, keepTogether: false, remark: 'B备注', playerClientTokens: ['device-B'] });
    expect(result.snapshot.queue.flatMap((entry) => entry.players)).toEqual(['B']);
    expect(result.snapshot.cabinets[0].status).toBe('idle');
  });
});
