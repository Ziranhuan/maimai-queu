import { createCabinetsForGame, createId } from './defaults';
import type {
  AnnouncementEvent,
  ArcadeSnapshot,
  CabinetState,
  EngineResult,
  EnqueueInput,
  GameConfig,
  GameIconType,
  GameUpsertInput,
  PlayMode,
  QueueEntry,
  RoomSettings,
} from '../types/queue';

// Functions never mutate the input snapshot. Apply each returned snapshot atomically.
// Timestamps and IDs are generated only for successful state transitions.
const fail = (error: string): EngineResult => ({ ok: false, error });
const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const charCount = (value: string): number => Array.from(value).length;
const clone = (snapshot: ArcadeSnapshot): ArcadeSnapshot => structuredClone(snapshot);
const isOccupied = (cabinet: CabinetState): boolean =>
  cabinet.status === 'playing' || cabinet.currentEntryId !== null || cabinet.currentPlayers.length > 0;

export function getGameQueue(snapshot: ArcadeSnapshot, gameId: string): QueueEntry[] {
  return snapshot.queue
    .filter((entry) => entry.gameId === gameId)
    .sort((a, b) => a.position - b.position);
}

export function getGameCabinets(snapshot: ArcadeSnapshot, gameId: string): CabinetState[] {
  return snapshot.cabinets
    .filter((cabinet) => cabinet.gameId === gameId)
    .sort((a, b) => a.cabinetNumber - b.cabinetNumber);
}

function normalizeQueue(snapshot: ArcadeSnapshot, gameId: string): void {
  getGameQueue(snapshot, gameId).forEach((entry, index) => {
    entry.position = index + 1;
  });
}

function complete(
  snapshot: ArcadeSnapshot,
  extras: { announcement?: AnnouncementEvent; entry?: QueueEntry; message?: string } = {},
): EngineResult {
  snapshot.updatedAt = new Date().toISOString();
  return { ok: true, snapshot, ...extras };
}

function combineRemarks(first: string, second: string): string {
  const a = clean(first);
  const b = clean(second);
  if (!a) return b;
  if (!b || a === b) return a;
  return `${a} / ${b}`.slice(0, 60);
}

interface RepackOutcome {
  leadEntry: QueueEntry;
  packedPairs: string[];
  leftoverTailPlayer: string | null;
}

/**
 * Order-preserving FIFO cascade repack for movable entries (duos + seeking-pair singles)
 * starting at `startIdx`. Explicit solo grinders (playMode === 'solo' && !seekingPair)
 * remain strictly pinned at their exact slot positions and are never modified or jumped.
 */
function repackMovableFrom(
  snapshot: ArcadeSnapshot,
  gameId: string,
  startIdx: number,
  extraTailPlayer?: string,
  dropPlayerFromEntry?: { entryId: string; remainingPlayer: string },
): RepackOutcome {
  const gameQueue = getGameQueue(snapshot, gameId);
  const movableSlots = gameQueue
    .slice(startIdx)
    .filter(
      (item) =>
        item.id === dropPlayerFromEntry?.entryId ||
        item.playMode === 'duo' ||
        item.seekingPair === true,
    );

  const survivingPlayers: string[] = [];
  for (const slot of movableSlots) {
    if (dropPlayerFromEntry && slot.id === dropPlayerFromEntry.entryId) {
      survivingPlayers.push(dropPlayerFromEntry.remainingPlayer);
    } else {
      survivingPlayers.push(...slot.players);
    }
  }
  if (extraTailPlayer !== undefined) {
    survivingPlayers.push(extraTailPlayer);
  }

  const packedPairs: string[] = [];
  let leftoverTailPlayer: string | null = null;
  let slotCursor = 0;

  for (let i = 0; i < survivingPlayers.length; i += 2) {
    const slot = movableSlots[slotCursor++];
    const p1 = survivingPlayers[i];
    const p2 = survivingPlayers[i + 1];
    if (p2 !== undefined) {
      const unchangedPair =
        slot.playMode === 'duo' && slot.players[0] === p1 && slot.players[1] === p2;
      slot.players = [p1, p2];
      slot.playMode = 'duo';
      slot.seekingPair = false;
      if (!unchangedPair) {
        slot.remark = '';
        packedPairs.push(`${p1} & ${p2}`);
      }
    } else {
      slot.players = [p1];
      slot.playMode = 'solo';
      slot.seekingPair = true;
      slot.remark = '';
      leftoverTailPlayer = p1;
    }
  }

  const excessIds = new Set(movableSlots.slice(slotCursor).map((slot) => slot.id));
  if (excessIds.size > 0) {
    snapshot.queue = snapshot.queue.filter((item) => !excessIds.has(item.id));
    normalizeQueue(snapshot, gameId);
  }

  return {
    leadEntry: movableSlots[0],
    packedPairs,
    leftoverTailPlayer,
  };
}

function resetCabinet(cabinet: CabinetState): void {
  cabinet.status = 'idle';
  cabinet.currentEntryId = null;
  cabinet.currentPlayers = [];
  cabinet.currentPlayMode = null;
  cabinet.currentRemark = '';
  cabinet.startedAt = null;
}

// Operates only on an already cloned snapshot and validated game/cabinet/entry.
function seatEntry(
  snapshot: ArcadeSnapshot,
  cabinet: CabinetState,
  entry: QueueEntry,
  game: GameConfig,
): AnnouncementEvent {
  const createdAt = new Date().toISOString();
  cabinet.status = 'playing';
  cabinet.currentEntryId = entry.id;
  cabinet.currentPlayers = [...entry.players];
  cabinet.currentPlayMode = entry.playMode;
  cabinet.currentRemark = entry.remark;
  cabinet.startedAt = createdAt;
  snapshot.queue = snapshot.queue.filter((item) => item.id !== entry.id);
  normalizeQueue(snapshot, game.id);
  const announcement: AnnouncementEvent = {
    id: createId('announcement'),
    gameId: game.id,
    gameName: game.name,
    cabinetLabel: cabinet.label,
    players: [...entry.players],
    playMode: entry.playMode,
    remark: entry.remark,
    createdAt,
  };
  // Announcement history is oldest first, newest last.
  snapshot.announcements = [...snapshot.announcements, announcement].slice(-12);
  return announcement;
}

export function validateEnqueueInput(
  game: GameConfig,
  input: EnqueueInput,
): { ok: true; players: string[]; playMode: PlayMode; seekingPair: boolean; remark: string } | { ok: false; error: string } {
  if (input.playMode !== 'solo' && input.playMode !== 'duo') {
    return { ok: false, error: '请选择有效的游玩模式' };
  }
  const seekingPair = input.playMode === 'solo' && input.seekingPair === true;
  const player1 = clean(input.player1);
  const player2 = clean(input.player2);
  const remark = clean(input.remark);
  if (!player1) return { ok: false, error: '请填写玩家昵称' };
  if (charCount(player1) > 20) return { ok: false, error: '玩家昵称不能超过20个字符' };
  if (input.playMode === 'duo') {
    if (!game.supportsDuo) return { ok: false, error: '该游戏不支持双人拼机' };
    if (!player2) return { ok: false, error: '双人拼机请填写第二位玩家昵称' };
    if (charCount(player2) > 20) return { ok: false, error: '第二位玩家昵称不能超过20个字符' };
  }
  if (seekingPair && !game.supportsDuo) {
    return { ok: false, error: '该游戏不支持双人拼机' };
  }
  if (input.playMode === 'solo' && !seekingPair && game.requireSoloRemark && !remark) {
    return { ok: false, error: '舞萌单人游玩请务必填写备注（如：单刷冲段、录手元等）' };
  }
  if (charCount(remark) > 60) return { ok: false, error: '备注不能超过60个字符' };
  return {
    ok: true,
    players: input.playMode === 'duo' ? [player1, player2] : [player1],
    playMode: input.playMode,
    seekingPair,
    remark,
  };
}

export function enqueueEntry(
  snapshot: ArcadeSnapshot,
  gameId: string,
  input: EnqueueInput,
  clientToken: string,
): EngineResult {
  const game = snapshot.games.find((item) => item.id === gameId);
  if (!game) return fail('游戏不存在');
  const validation = validateEnqueueInput(game, input);
  if (!validation.ok) return validation;
  const next = clone(snapshot);
  normalizeQueue(next, gameId);

  // If joining as "单人求拼机" while an earlier "待拼机" exists, repack strictly in FIFO order
  // so nobody jumps ahead of earlier players, while keeping solo grinders pinned in place.
  if (validation.seekingPair) {
    const gameQueue = getGameQueue(next, gameId);
    const earliestSeekingIdx = gameQueue.findIndex((item) => item.seekingPair === true);
    if (earliestSeekingIdx >= 0) {
      const outcome = repackMovableFrom(next, gameId, earliestSeekingIdx, validation.players[0]);
      // Preserve optional remark when pairing directly with the tail waiter with no cascade needed.
      if (outcome.packedPairs.length === 1 && validation.remark) {
        outcome.leadEntry.remark = combineRemarks(outcome.leadEntry.remark, validation.remark);
      }
      return complete(next, {
        entry: outcome.leadEntry,
        message: `已按顺位自动组队：${outcome.packedPairs.join('、')}（未改变任何人先后顺序）。`,
      });
    }
  }

  const entry: QueueEntry = {
    id: createId('entry'),
    gameId,
    players: [...validation.players],
    playMode: validation.playMode,
    seekingPair: validation.seekingPair,
    remark: validation.remark,
    position: getGameQueue(next, gameId).length + 1,
    deferredCount: 0,
    createdAt: new Date().toISOString(),
    clientToken,
  };
  next.queue.push(entry);

  // If a 2P duo joins behind an earlier seeking-pair waiter, cascade in strict FIFO order
  // so no seeking-pair player stays stranded ahead of later 2P groups (solo grinders stay pinned).
  if (validation.playMode === 'duo' && game.supportsDuo) {
    const gameQueue = getGameQueue(next, gameId);
    const earliestSeekingIdx = gameQueue.findIndex((item) => item.seekingPair === true);
    if (earliestSeekingIdx >= 0 && earliestSeekingIdx < gameQueue.length - 1) {
      const outcome = repackMovableFrom(next, gameId, earliestSeekingIdx);
      return complete(next, {
        entry: outcome.leadEntry,
        message: outcome.leftoverTailPlayer
          ? `已按顺位与前方待拼机自动重排：${outcome.packedPairs.join('、')}，队尾 ${outcome.leftoverTailPlayer} 进入待拼机。`
          : `已按顺位自动组队：${outcome.packedPairs.join('、')}。`,
      });
    }
  }

  return complete(next, {
    entry,
    ...(validation.seekingPair
      ? { message: '已加入队列（待拼机），后续有求拼机玩家或拼机单人退排时将按顺位自动组队。' }
      : {}),
  });
}

export function leaveDuoPlayer(
  snapshot: ArcadeSnapshot,
  entryId: string,
  playerIndex: 0 | 1,
): EngineResult {
  if (playerIndex !== 0 && playerIndex !== 1) return fail('无效的玩家编号');
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (entry.playMode !== 'duo' || entry.players.length < 2) {
    return fail('仅双人拼机记录支持单人退排');
  }
  const game = snapshot.games.find((item) => item.id === entry.gameId);
  if (!game) return fail('游戏不存在');
  if (!game.supportsDuo) return fail('该游戏不支持双人拼机');

  const leavingPlayer = entry.players[playerIndex];
  const remainingPlayer = entry.players[playerIndex === 0 ? 1 : 0];
  const next = clone(snapshot);
  normalizeQueue(next, entry.gameId);

  const gameQueue = getGameQueue(next, entry.gameId);
  const currentIdx = gameQueue.findIndex((item) => item.id === entryId);
  const earlierSeekingIdx = gameQueue.findIndex(
    (item, idx) => idx < currentIdx && item.seekingPair === true,
  );
  const startIdx = earlierSeekingIdx >= 0 ? earlierSeekingIdx : currentIdx;

  const outcome = repackMovableFrom(next, entry.gameId, startIdx, undefined, {
    entryId,
    remainingPlayer,
  });

  let message: string;
  if (outcome.packedPairs.length > 0 && outcome.leftoverTailPlayer) {
    message = `${leavingPlayer} 已退排，后方拼机已按顺位拆分补齐：${outcome.packedPairs.join('、')}，队尾 ${outcome.leftoverTailPlayer} 进入待拼机。`;
  } else if (outcome.packedPairs.length > 0) {
    message = `${leavingPlayer} 已退排，已按原顺位重组新双人队：${outcome.packedPairs.join('、')}。`;
  } else {
    message = `${leavingPlayer} 已退排，${remainingPlayer} 保留顺位并进入「待拼机」（单刷玩家不受影响）。`;
  }

  return complete(next, { entry: outcome.leadEntry, message });
}

export function convertSoloToSeekingPair(
  snapshot: ArcadeSnapshot,
  entryId: string,
): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  const game = snapshot.games.find((item) => item.id === entry.gameId);
  if (!game) return fail('游戏不存在');
  if (!game.supportsDuo) return fail('该游戏不支持双人拼机');
  if (entry.playMode !== 'solo') return fail('该记录已经是双人拼机状态');
  if (entry.seekingPair === true) return fail('该记录已经在待拼机状态');

  const playerName = entry.players[0] ?? '玩家';
  const next = clone(snapshot);
  normalizeQueue(next, entry.gameId);

  const gameQueue = getGameQueue(next, entry.gameId);
  const currentIdx = gameQueue.findIndex((item) => item.id === entryId);
  const target = gameQueue[currentIdx];
  target.seekingPair = true;
  target.remark = '';

  const earlierSeekingIdx = gameQueue.findIndex(
    (item, idx) => idx < currentIdx && item.seekingPair === true,
  );
  const startIdx = earlierSeekingIdx >= 0 ? earlierSeekingIdx : currentIdx;
  const outcome = repackMovableFrom(next, entry.gameId, startIdx);

  let message: string;
  if (outcome.packedPairs.length > 0 && outcome.leftoverTailPlayer) {
    message = `${playerName} 已转为求拼机并按顺位自动组队：${outcome.packedPairs.join('、')}，队尾 ${outcome.leftoverTailPlayer} 进入待拼机。`;
  } else if (outcome.packedPairs.length > 0) {
    message = `${playerName} 已转为求拼机并按顺位自动组队：${outcome.packedPairs.join('、')}。`;
  } else {
    message = `${playerName} 已从单人单刷转为「待拼机」，后续有拼机玩家时将按顺位自动组队。`;
  }

  return complete(next, { entry: outcome.leadEntry, message });
}

export function joinSeekingPair(
  snapshot: ArcadeSnapshot,
  entryId: string,
  partnerName: string,
): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (entry.seekingPair !== true || entry.playMode !== 'solo' || entry.players.length !== 1) {
    return fail('该排卡当前不在待拼机状态');
  }
  const game = snapshot.games.find((item) => item.id === entry.gameId);
  if (!game) return fail('游戏不存在');
  if (!game.supportsDuo) return fail('该游戏不支持双人拼机');

  const trimmed = clean(partnerName);
  if (!trimmed) return fail('请填写你的昵称以加入拼机');
  if (charCount(trimmed) > 20) return fail('玩家昵称不能超过20个字符');

  const next = clone(snapshot);
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  const hostName = nextEntry.players[0];
  nextEntry.players = [hostName, trimmed];
  nextEntry.playMode = 'duo';
  nextEntry.seekingPair = false;
  return complete(next, {
    entry: nextEntry,
    message: `${trimmed} 已与 ${hostName} 成功拼成双人组合！`,
  });
}

export function callNextToCabinet(snapshot: ArcadeSnapshot, cabinetId: string): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (isOccupied(cabinet)) return fail('该机位正在游玩，请先结束当前游玩');
  const entry = getGameQueue(snapshot, cabinet.gameId)[0];
  if (!entry) return fail('当前没有等待的玩家');
  return seatSpecificEntryToCabinet(snapshot, cabinetId, entry.id);
}

export function seatSpecificEntryToCabinet(
  snapshot: ArcadeSnapshot,
  cabinetId: string,
  entryId: string,
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (isOccupied(cabinet)) return fail('该机位正在游玩，请先结束当前游玩');
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (entry.gameId !== cabinet.gameId) return fail('排队记录与机位所属游戏不一致');
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const next = clone(snapshot);
  const nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  const announcement = seatEntry(next, nextCabinet, nextEntry, game);
  return complete(next, { announcement, entry: nextEntry });
}

export function finishCabinet(
  snapshot: ArcadeSnapshot,
  cabinetId: string,
  options: { autoCallNext?: boolean } = {},
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (cabinet.status !== 'playing') return fail('该机位当前没有正在游玩的玩家');
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const next = clone(snapshot);
  const nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  resetCabinet(nextCabinet);
  const head = getGameQueue(next, game.id)[0];
  if (options.autoCallNext !== false && head) {
    return complete(next, { announcement: seatEntry(next, nextCabinet, head, game) });
  }
  return complete(next);
}

export function finishAndRequeue(
  snapshot: ArcadeSnapshot,
  cabinetId: string,
  clientToken: string,
  options: { autoCallNext?: boolean } = {},
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (cabinet.status !== 'playing' || !cabinet.currentPlayMode || cabinet.currentPlayers.length === 0) {
    return fail('该机位当前没有正在游玩的玩家');
  }
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  // Capture the waiting head BEFORE appending the finishing group.
  const waitingHeadId = getGameQueue(snapshot, game.id)[0]?.id;
  const next = clone(snapshot);
  const nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  normalizeQueue(next, game.id);
  const entry: QueueEntry = {
    id: createId('entry'),
    gameId: game.id,
    players: [...cabinet.currentPlayers],
    playMode: cabinet.currentPlayMode,
    seekingPair: false,
    remark: cabinet.currentRemark,
    position: getGameQueue(next, game.id).length + 1,
    deferredCount: 0,
    createdAt: new Date().toISOString(),
    clientToken,
  };
  next.queue.push(entry);
  resetCabinet(nextCabinet);
  let announcement: AnnouncementEvent | undefined;
  if (options.autoCallNext !== false && waitingHeadId) {
    const head = next.queue.find((item) => item.id === waitingHeadId)!;
    announcement = seatEntry(next, nextCabinet, head, game);
  }

  // If a finishing 2P duo re-queued behind a remaining seeking-pair waiter, repack in strict FIFO order
  // so no seeking-pair waiter is left stranded ahead of the newly re-queued duo.
  let message: string | undefined;
  if (entry.playMode === 'duo' && game.supportsDuo) {
    const remainingQueue = getGameQueue(next, game.id);
    const earliestSeekingIdx = remainingQueue.findIndex((item) => item.seekingPair === true);
    if (earliestSeekingIdx >= 0 && earliestSeekingIdx < remainingQueue.length - 1) {
      const outcome = repackMovableFrom(next, game.id, earliestSeekingIdx);
      message = outcome.leftoverTailPlayer
        ? `本轮已结束并续排，已与前方待拼机按顺位重组：${outcome.packedPairs.join('、')}，队尾 ${outcome.leftoverTailPlayer} 进入待拼机。`
        : `本轮已结束并续排，已与前方待拼机按顺位重组：${outcome.packedPairs.join('、')}。`;
    }
  }

  return complete(next, {
    ...(announcement ? { announcement } : {}),
    entry,
    ...(message ? { message } : {}),
  });
}

function swapQueueEntry(
  snapshot: ArcadeSnapshot,
  entryId: string,
  direction: 'up' | 'down',
  deferred: boolean,
): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  const queue = getGameQueue(snapshot, entry.gameId);
  const index = queue.findIndex((item) => item.id === entryId);
  const targetIndex = index + (direction === 'up' ? -1 : 1);
  if (targetIndex < 0) return fail('已在队首，无法上移');
  if (targetIndex >= queue.length) {
    return fail(deferred ? '已在队尾，无需顺延' : '已在队尾，无法下移');
  }
  const next = clone(snapshot);
  normalizeQueue(next, entry.gameId);
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  const neighbor = next.queue.find((item) => item.id === queue[targetIndex].id)!;
  [nextEntry.position, neighbor.position] = [neighbor.position, nextEntry.position];
  if (deferred) nextEntry.deferredCount += 1;
  return complete(next, { entry: nextEntry });
}

export function deferQueueEntry(snapshot: ArcadeSnapshot, entryId: string): EngineResult {
  return swapQueueEntry(snapshot, entryId, 'down', true);
}

export function moveQueueEntry(
  snapshot: ArcadeSnapshot,
  entryId: string,
  direction: 'up' | 'down',
): EngineResult {
  if (direction !== 'up' && direction !== 'down') return fail('无效的移动方向');
  return swapQueueEntry(snapshot, entryId, direction, false);
}

export function removeQueueEntry(snapshot: ArcadeSnapshot, entryId: string): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  const next = clone(snapshot);
  next.queue = next.queue.filter((item) => item.id !== entryId);
  normalizeQueue(next, entry.gameId);
  return complete(next);
}

export function updateQueueEntry(
  snapshot: ArcadeSnapshot,
  entryId: string,
  input: EnqueueInput,
): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  const game = snapshot.games.find((item) => item.id === entry.gameId);
  if (!game) return fail('游戏不存在');
  const validation = validateEnqueueInput(game, input);
  if (!validation.ok) return validation;
  const next = clone(snapshot);
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  nextEntry.players = [...validation.players];
  nextEntry.playMode = validation.playMode;
  nextEntry.seekingPair = validation.seekingPair;
  nextEntry.remark = validation.remark;
  return complete(next, { entry: nextEntry });
}

export function clearGameQueue(snapshot: ArcadeSnapshot, gameId: string): EngineResult {
  if (!snapshot.games.some((game) => game.id === gameId)) return fail('游戏不存在');
  const next = clone(snapshot);
  next.queue = next.queue.filter((entry) => entry.gameId !== gameId);
  return complete(next);
}

export function clearAllQueues(snapshot: ArcadeSnapshot): EngineResult {
  const next = clone(snapshot);
  next.queue = [];
  return complete(next);
}

const GAME_ICONS: readonly GameIconType[] = ['maimai', 'chunithm', 'ongeki', 'sdvx', 'generic'];

export function upsertGame(snapshot: ArcadeSnapshot, input: GameUpsertInput): EngineResult {
  const name = clean(input.name);
  const shortName = clean(input.shortName);
  const subtitle = clean(input.subtitle);
  const accentColor = clean(input.accentColor);
  if (!name) return fail('请填写游戏名称');
  if (!shortName) return fail('请填写游戏简称');
  if (!GAME_ICONS.includes(input.iconType)) return fail('请选择有效的游戏图标');
  if (!/^#[0-9a-fA-F]{6}$/.test(accentColor)) return fail('请选择有效的六位十六进制颜色');
  if (!Number.isSafeInteger(input.cabinetCount) || input.cabinetCount < 1) {
    return fail('机位数量必须为大于等于1的整数');
  }
  if (typeof input.supportsDuo !== 'boolean' || typeof input.requireSoloRemark !== 'boolean') {
    return fail('游玩规则配置无效');
  }
  if (input.id !== undefined && !clean(input.id)) return fail('游戏ID不能为空');
  const requestedId = input.id === undefined ? undefined : clean(input.id);
  const existing = snapshot.games.find((game) => game.id === requestedId);
  if (existing) {
    const occupiedToRemove = getGameCabinets(snapshot, existing.id).find(
      (cabinet) => cabinet.cabinetNumber > input.cabinetCount && isOccupied(cabinet),
    );
    if (occupiedToRemove) {
      return fail(`${occupiedToRemove.label}当前正在游玩，无法将机位数量减少到${input.cabinetCount}台，请先结束该机位游玩`);
    }
  }
  const next = clone(snapshot);
  const game: GameConfig = {
    id: existing?.id ?? requestedId ?? createId('game'),
    name,
    shortName,
    subtitle,
    iconType: input.iconType,
    accentColor,
    cabinetCount: input.cabinetCount,
    supportsDuo: input.supportsDuo,
    requireSoloRemark: input.requireSoloRemark,
    sortOrder: existing?.sortOrder ?? Math.max(0, ...snapshot.games.map((item) => item.sortOrder)) + 1,
  };
  if (existing) {
    next.games = next.games.map((item) => (item.id === game.id ? game : item));
  } else {
    next.games.push(game);
  }
  const previousCabinets = getGameCabinets(next, game.id);
  const cabinets = createCabinetsForGame(game).map(
    (cabinet) => previousCabinets.find((previous) => previous.cabinetNumber === cabinet.cabinetNumber) ?? cabinet,
  );
  next.cabinets = [...next.cabinets.filter((cabinet) => cabinet.gameId !== game.id), ...cabinets];
  return complete(next);
}

export function deleteGame(snapshot: ArcadeSnapshot, gameId: string): EngineResult {
  if (!snapshot.games.some((game) => game.id === gameId)) return fail('游戏不存在');
  if (snapshot.games.length <= 1) return fail('至少需要保留一个游戏，无法删除最后一个游戏');
  const next = clone(snapshot);
  next.games = next.games.filter((game) => game.id !== gameId);
  next.cabinets = next.cabinets.filter((cabinet) => cabinet.gameId !== gameId);
  next.queue = next.queue.filter((entry) => entry.gameId !== gameId);
  next.announcements = next.announcements.filter((event) => event.gameId !== gameId);
  return complete(next);
}

export function updateSettings(snapshot: ArcadeSnapshot, patch: Partial<RoomSettings>): EngineResult {
  if (patch.roomName !== undefined && !clean(patch.roomName)) return fail('房间名称不能为空');
  if (patch.adminPasscode !== undefined && !clean(patch.adminPasscode)) return fail('管理员口令不能为空');
  if (patch.voiceEnabledByDefault !== undefined && typeof patch.voiceEnabledByDefault !== 'boolean') {
    return fail('语音播报设置无效');
  }
  const next = clone(snapshot);
  if (patch.roomName !== undefined) next.settings.roomName = clean(patch.roomName);
  if (patch.adminPasscode !== undefined) next.settings.adminPasscode = clean(patch.adminPasscode);
  if (patch.voiceEnabledByDefault !== undefined) {
    next.settings.voiceEnabledByDefault = patch.voiceEnabledByDefault;
  }
  return complete(next);
}
