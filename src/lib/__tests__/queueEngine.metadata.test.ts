import { describe, expect, it } from 'vitest';
import { createInitialSnapshot } from '../defaults';
import {
  callNextToCabinet, canFinishCabinet, convertSoloToSeekingPair, deferQueueEntry,
  enqueueEntry, finishAndRequeue, finishCabinet, finishCabinetPlayer, joinSeekingPair, leaveDuoPlayer,
  sanitizeDuplicatePlayers, seatSpecificEntryToCabinet, updateQueueEntry,
} from '../queueEngine';
import type { EngineResult } from '../../types/queue';
const GAME = 'maimai';
const CAB = 'maimai-cabinet-1';
function success(result: EngineResult) {
  if (!result.ok) throw new Error(result.error);
  return result;
}
function paired() {
  let snapshot = success(enqueueEntry(createInitialSnapshot(), GAME, {
    playMode: 'solo', seekingPair: true, player1: 'A', remark: 'A备注',
  }, 'device-A')).snapshot;
  snapshot = success(joinSeekingPair(snapshot, snapshot.queue[0].id, 'B', 'B备注', 'device-B')).snapshot;
  return snapshot;
}
function active() {
  const snapshot = paired();
  return success(seatSpecificEntryToCabinet(snapshot, CAB, snapshot.queue[0].id)).snapshot;
}

describe('player metadata follows FIFO players and survives pairing changes', () => {
  it.each([0, 1] as const)('keeps the survivor personal remark and device when player %i leaves', (index) => {
    const snapshot = paired();
    const result = success(leaveDuoPlayer(snapshot, snapshot.queue[0].id, index)).snapshot;
    const survivor = index === 0 ? 'B' : 'A';
    expect(result.queue[0]).toMatchObject({
      players: [survivor], playerRemarks: [`${survivor}备注`],
      playerClientTokens: [`device-${survivor}`], remark: `${survivor}备注`, seekingPair: true,
    });
  });

  it('moves remarks and original tokens with cascading players rather than queue slots', () => {
    let snapshot = paired();
    snapshot = success(enqueueEntry(snapshot, GAME, {
      playMode: 'duo', player1: 'C', player2: 'D', playerRemarks: ['C备注', 'D备注'],
    }, 'device-CD')).snapshot;
    snapshot = success(callNextToCabinet(snapshot, CAB)).snapshot;
    const result = success(leaveDuoPlayer(snapshot, snapshot.queue[0].id, 0)).snapshot;
    expect(result.queue[0]).toMatchObject({ players: ['B', 'C'], playerRemarks: ['B备注', 'C备注'],
      playerClientTokens: ['device-B', 'device-CD'], remark: 'B备注 / C备注' });
    expect(result.queue[1]).toMatchObject({ players: ['D'], playerRemarks: ['D备注'], remark: 'D备注' });
    expect(result.cabinets[0]).toMatchObject({ currentPlayerRemarks: ['B备注', 'C备注'],
      currentPlayerClientTokens: ['device-B', 'device-CD'], currentRemark: 'B备注 / C备注' });
    expect(sanitizeDuplicatePlayers(result)).toEqual(result);
  });

  it('retains both full 60-character personal remarks when automatic seekers pair', () => {
    let snapshot = success(enqueueEntry(createInitialSnapshot(), GAME, {
      playMode: 'solo', seekingPair: true, player1: 'A', remark: '甲'.repeat(60),
    }, 'device-A')).snapshot;
    snapshot = success(enqueueEntry(snapshot, GAME, {
      playMode: 'solo', seekingPair: true, player1: 'B', remark: '乙'.repeat(60),
    }, 'device-B')).snapshot;
    expect(snapshot.queue[0].playerRemarks).toEqual(['甲'.repeat(60), '乙'.repeat(60)]);
    expect(snapshot.queue[0].remark).toBe(`${'甲'.repeat(60)} / ${'乙'.repeat(60)}`);
    const edited = success(updateQueueEntry(snapshot, snapshot.queue[0].id, {
      playMode: 'solo', seekingPair: true, player1: 'B',
    })).snapshot;
    expect(edited.queue[0]).toMatchObject({ players: ['B'], playerRemarks: ['乙'.repeat(60)],
      playerClientTokens: ['device-B'], remark: '乙'.repeat(60) });
  });

  it('keeps metadata for nickname-matched edits and conversion, but explicit shared changes replace remarks', () => {
    const snapshot = paired();
    const swapped = success(updateQueueEntry(snapshot, snapshot.queue[0].id, {
      playMode: 'duo', player1: 'b', player2: 'a', remark: snapshot.queue[0].remark,
    })).snapshot;
    expect(swapped.queue[0]).toMatchObject({ playerRemarks: ['B备注', 'A备注'], playerClientTokens: ['device-B', 'device-A'] });
    const changed = success(updateQueueEntry(swapped, swapped.queue[0].id, {
      playMode: 'duo', player1: 'b', player2: 'a', remark: '新共享备注',
    })).snapshot;
    expect(changed.queue[0].playerRemarks).toEqual(['新共享备注', '新共享备注']);
    let solo = success(enqueueEntry(createInitialSnapshot(), GAME, {
      playMode: 'solo', player1: 'X', remark: '原备注',
    }, 'device-X')).snapshot;
    solo = success(convertSoloToSeekingPair(solo, solo.queue[0].id)).snapshot;
    expect(solo.queue[0]).toMatchObject({ remark: '原备注', playerRemarks: ['原备注'], playerClientTokens: ['device-X'] });
  });

  it('preserves known player metadata across confirmation and another actor requeue, then clears cabinet metadata', () => {
    const snapshot = active();
    const result = success(finishAndRequeue(snapshot, CAB, 'admin-device', { actor: { clientToken: 'admin-device', isAdmin: true } }));
    expect(result.entry).toMatchObject({ playerRemarks: ['A备注', 'B备注'], playerClientTokens: ['device-A', 'device-B'], remark: 'A备注 / B备注' });
    expect(result.snapshot.cabinets[0]).toMatchObject({ status: 'idle', currentPlayerRemarks: [], currentPlayerClientTokens: [] });
    expect(sanitizeDuplicatePlayers(result.snapshot)).toEqual(result.snapshot);
  });

  it('migrates [] and missing legacy arrays conservatively and filters duplicate metadata in lockstep', () => {
    const snapshot = paired();
    snapshot.queue[0].players = ['A', 'a'];
    const migrated = sanitizeDuplicatePlayers(snapshot);
    expect(migrated.queue[0]).toMatchObject({ players: ['A'], playerRemarks: ['A备注'], playerClientTokens: ['device-A'], remark: 'A备注' });
    const legacy = paired();
    legacy.queue[0].playerRemarks = [];
    delete legacy.queue[0].playerClientTokens;
    const survivor = success(leaveDuoPlayer(legacy, legacy.queue[0].id, 0)).snapshot.queue[0];
    expect(survivor).toMatchObject({ players: ['B'], playerRemarks: ['A备注 / B备注'], playerClientTokens: ['device-A'], remark: 'A备注 / B备注' });
  });
});

describe('ordinary finish ownership is enforced when an actor is supplied', () => {
  it('allows either original device, normalized current nickname, or admin; never an unrelated visitor or empty token', () => {
    const snapshot = active();
    const cabinet = snapshot.cabinets[0];
    expect(canFinishCabinet(cabinet, { clientToken: 'device-A' })).toBe(true);
    expect(canFinishCabinet(cabinet, { clientToken: 'device-B' })).toBe(true);
    expect(canFinishCabinet(cabinet, { clientToken: 'new-device', nickname: ' Ｂ ' })).toBe(true);
    expect(canFinishCabinet(cabinet, { clientToken: 'admin', isAdmin: true })).toBe(true);
    expect(canFinishCabinet(cabinet, { clientToken: 'visitor' })).toBe(false);
    expect(canFinishCabinet(cabinet, { clientToken: '' })).toBe(false);
    const before = structuredClone(snapshot);
    expect(finishCabinet(snapshot, CAB, { actor: { clientToken: 'visitor' } }).ok).toBe(false);
    expect(finishAndRequeue(snapshot, CAB, 'visitor', { actor: { clientToken: 'visitor' } }).ok).toBe(false);
    expect(snapshot).toEqual(before);
    expect(finishCabinet(snapshot, CAB, { actor: { clientToken: 'device-B' } }).ok).toBe(false);
    expect(finishCabinetPlayer(snapshot, CAB, 1, { actor: { clientToken: 'device-B' } }).ok).toBe(true);
  });

  it('keeps legacy playing restricted to nickname/admin and leaves public defer unrestricted', () => {
    const snapshot = active();
    delete snapshot.cabinets[0].currentPlayerClientTokens;
    expect(canFinishCabinet(snapshot.cabinets[0], { clientToken: 'device-A' })).toBe(false);
    expect(canFinishCabinet(snapshot.cabinets[0], { clientToken: 'other', nickname: 'A' })).toBe(true);
    const waiting = paired();
    const called = success(callNextToCabinet(waiting, CAB)).snapshot;
    expect(canFinishCabinet(called.cabinets[0], { clientToken: 'device-A', isAdmin: true })).toBe(false);
    expect(deferQueueEntry(called, called.queue[0].id).ok).toBe(true);
  });
});
