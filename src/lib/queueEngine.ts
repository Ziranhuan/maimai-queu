import { createCabinetsForGame, createId } from './defaults';
import type {
  AnnouncementEvent,
  ArcadeSnapshot,
  CabinetActor,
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
const clone = (snapshot: ArcadeSnapshot): ArcadeSnapshot => {
  const next = structuredClone(snapshot);
  hydrateOrderKeys(next);
  return next;
};
const isOccupied = (cabinet: CabinetState): boolean =>
  cabinet.status !== 'idle' || cabinet.currentEntryId !== null || cabinet.currentPlayers.length > 0;
const nicknameKey = (name: string): string =>
  clean(name).normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();

const rankKey = (rank: number, origin: string, index: number): string =>
  `${String(rank).padStart(16, '0')}:${origin}:${String(index).padStart(4, '0')}`;
const orderKey = (entry: QueueEntry, index = 0): string =>
  entry.playerOrderKeys?.[index] || rankKey(entry.position, entry.id, index);
const compareKeys = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const firstOrderKey = (entry: QueueEntry): string => entry.players
  .map((_, index) => orderKey(entry, index)).sort(compareKeys)[0] ?? orderKey(entry);

function hydrateOrderKeys(snapshot: ArcadeSnapshot): void {
  for (const entry of snapshot.queue) {
    entry.playerOrderKeys = entry.players.map((_, index) => orderKey(entry, index));
    entry.away = entry.away === true;
    entry.keepTogether = entry.keepTogether === true;
  }
}

function tailOrderKeys(snapshot: ArcadeSnapshot, gameId: string, origin: string, count: number): string[] {
  const maxRank = Math.max(0, ...snapshot.queue.filter((entry) => entry.gameId === gameId)
    .flatMap((entry) => entry.players.map((_, index) => Number(orderKey(entry, index).split(':')[0]) || 0)));
  return Array.from({ length: count }, (_, index) => rankKey(maxRank + 1, origin, index));
}

export function getGameQueue(snapshot: ArcadeSnapshot, gameId: string): QueueEntry[] {
  return snapshot.queue.filter((entry) => entry.gameId === gameId)
    .sort((a, b) => compareKeys(firstOrderKey(a), firstOrderKey(b)) || compareKeys(a.id, b.id));
}

export const isAwayEntry = (entry: QueueEntry): boolean => entry.away === true;
export const getAvailableGameQueue = (snapshot: ArcadeSnapshot, gameId: string): QueueEntry[] =>
  getGameQueue(snapshot, gameId).filter((entry) => !isAwayEntry(entry));
export const getAwayGameQueue = (snapshot: ArcadeSnapshot, gameId: string): QueueEntry[] =>
  getGameQueue(snapshot, gameId).filter(isAwayEntry);

export function getGameCabinets(snapshot: ArcadeSnapshot, gameId: string): CabinetState[] {
  return snapshot.cabinets
    .filter((cabinet) => cabinet.gameId === gameId)
    .sort((a, b) => a.cabinetNumber - b.cabinetNumber);
}

function getUnassignedEntry(
  snapshot: ArcadeSnapshot,
  gameId: string,
  excludedEntryIds: ReadonlySet<string> = new Set(),
): QueueEntry | undefined {
  const assignedIds = new Set(snapshot.cabinets
    .filter((cabinet) => cabinet.gameId === gameId && cabinet.status !== 'idle')
    .map((cabinet) => cabinet.currentEntryId));
  return getAvailableGameQueue(snapshot, gameId).find((entry) =>
    !assignedIds.has(entry.id) && !excludedEntryIds.has(entry.id));
}

/** NEXT is a waiting entry, not an already-started session. Never consumes the queue. */
export function getNextCabinetEntry(snapshot: ArcadeSnapshot, cabinetId: string): QueueEntry | undefined {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet || cabinet.status === 'playing') return undefined;
  if (cabinet.status === 'calling') {
    return snapshot.queue.find((entry) => entry.id === cabinet.currentEntryId && entry.gameId === cabinet.gameId && !isAwayEntry(entry));
  }
  return getUnassignedEntry(snapshot, cabinet.gameId);
}

function duplicatePlayerError(
  snapshot: ArcadeSnapshot,
  gameId: string,
  players: readonly string[],
  exclusions: { entryId?: string; cabinetId?: string } = {},
): string | undefined {
  const playerKeys = new Set<string>();
  for (const player of players) {
    const key = nicknameKey(player);
    if (playerKeys.has(key)) return '同一组的玩家昵称不能相同';
    playerKeys.add(key);
  }
  const conflict = (names: readonly string[]) => names.find((name) => playerKeys.has(nicknameKey(name)));
  for (const cabinet of snapshot.cabinets) {
    if (cabinet.gameId !== gameId || cabinet.id === exclusions.cabinetId) continue;
    if (cabinet.status === 'calling' && cabinet.currentEntryId === exclusions.entryId) continue;
    if (cabinet.status !== 'calling' && cabinet.status !== 'playing') continue;
    const name = conflict(cabinet.currentPlayers);
    if (name !== undefined) {
      return cabinet.status === 'playing'
        ? `玩家「${name}」当前正在该游戏游玩，请结束后再续排`
        : `玩家「${name}」已在该游戏等待确认上机，不能重复排卡`;
    }
  }
  for (const entry of getGameQueue(snapshot, gameId)) {
    if (entry.id === exclusions.entryId) continue;
    const name = conflict(entry.players);
    if (name !== undefined) return `玩家「${name}」已在该游戏排队，不能重复排卡`;
  }
  return undefined;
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
  refreshCallingCabinets(snapshot);
  snapshot.updatedAt = new Date().toISOString();
  return { ok: true, snapshot, ...extras };
}

interface QueuedPlayer {
  name: string;
  remark: string;
  clientToken: string;
  orderKey?: string;
}

const aggregateRemarks = (remarks: readonly string[]): string =>
  [...new Set(remarks.map(clean).filter(Boolean))].join(' / ');

function entryPlayers(entry: QueueEntry): QueuedPlayer[] {
  return entry.players.map((name, index) => ({
    name,
    remark: typeof entry.playerRemarks?.[index] === 'string' ? entry.playerRemarks[index] : entry.remark,
    clientToken: typeof entry.playerClientTokens?.[index] === 'string' ? entry.playerClientTokens[index] : entry.clientToken,
    orderKey: orderKey(entry, index),
  }));
}

function cabinetPlayers(cabinet: CabinetState): QueuedPlayer[] {
  return cabinet.currentPlayers.map((name, index) => ({
    name,
    remark: typeof cabinet.currentPlayerRemarks?.[index] === 'string' ? cabinet.currentPlayerRemarks[index] : cabinet.currentRemark,
    // Legacy playing cabinets have no reliable device identity; never invent one.
    clientToken: cabinet.currentPlayerClientTokens?.[index] ?? '',
  }));
}

function setEntryPlayers(entry: QueueEntry, players: readonly QueuedPlayer[]): void {
  entry.players = players.map((player) => player.name);
  entry.playerRemarks = players.map((player) => player.remark);
  entry.playerClientTokens = players.map((player) => player.clientToken);
  entry.playerOrderKeys = players.map((player, index) => player.orderKey ?? orderKey(entry, index));
  entry.remark = aggregateRemarks(entry.playerRemarks);
}

function setCabinetPlayers(cabinet: CabinetState, entry: QueueEntry): void {
  const players = entryPlayers(entry);
  cabinet.currentPlayers = players.map((player) => player.name);
  cabinet.currentPlayerRemarks = players.map((player) => player.remark);
  cabinet.currentPlayerClientTokens = players.map((player) => player.clientToken);
  cabinet.currentPlayMode = entry.playMode;
  cabinet.currentRemark = aggregateRemarks(cabinet.currentPlayerRemarks);
}

/** UI-level ownership in nickname/device mode, not database authentication. */
export function canFinishCabinet(cabinet: CabinetState, actor: CabinetActor): boolean {
  if (cabinet.status !== 'playing' || !actor) return false;
  if (actor.isAdmin === true) return true;
  const token = clean(actor.clientToken);
  if (token && cabinet.currentPlayerClientTokens?.some((item) => clean(item) === token)) return true;
  const nickname = nicknameKey(actor.nickname ?? '');
  return Boolean(nickname && cabinet.currentPlayers.some((name) => nicknameKey(name) === nickname));
}

export function canFinishCabinetPlayer(cabinet: CabinetState, index: 0 | 1, actor: CabinetActor): boolean {
  if (cabinet.status !== 'playing' || !cabinet.currentPlayers[index] || !actor) return false;
  if (actor.isAdmin === true) return true;
  const token = clean(actor.clientToken);
  const knownToken = cabinet.currentPlayerClientTokens?.[index];
  if (token && knownToken && token === clean(knownToken)) return true;
  const nickname = nicknameKey(actor.nickname ?? '');
  return Boolean(nickname && nicknameKey(cabinet.currentPlayers[index]) === nickname);
}

function releaseCallingEntry(snapshot: ArcadeSnapshot, entryId: string): CabinetState[] {
  const released = snapshot.cabinets.filter((cabinet) => cabinet.status === 'calling' && cabinet.currentEntryId === entryId);
  released.forEach(resetCabinet);
  return released;
}

function recallReleasedCabinets(snapshot: ArcadeSnapshot, cabinets: CabinetState[]): AnnouncementEvent | undefined {
  let announcement: AnnouncementEvent | undefined;
  for (const cabinet of cabinets) {
    const entry = getUnassignedEntry(snapshot, cabinet.gameId);
    const game = snapshot.games.find((item) => item.id === cabinet.gameId);
    if (entry && game) announcement = callEntry(snapshot, cabinet, entry, game);
  }
  return announcement;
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
  extraTailPlayer?: QueuedPlayer,
  dropPlayerFromEntry?: { entryId: string; playerIndex: 0 | 1 },
): RepackOutcome {
  const gameQueue = getGameQueue(snapshot, gameId);
  const movableSlots = gameQueue
    .slice(startIdx)
    .filter((item) => !isAwayEntry(item) && item.keepTogether !== true &&
      !snapshot.cabinets.some((cabinet) => cabinet.status === 'calling' && cabinet.currentEntryId === item.id) &&
      (item.id === dropPlayerFromEntry?.entryId || item.playMode === 'duo' || item.seekingPair === true));

  const survivingPlayers: QueuedPlayer[] = [];
  for (const slot of movableSlots) {
    const players = entryPlayers(slot);
    survivingPlayers.push(...(dropPlayerFromEntry && slot.id === dropPlayerFromEntry.entryId
      ? players.filter((_, index) => index !== dropPlayerFromEntry.playerIndex)
      : players));
  }
  if (extraTailPlayer !== undefined) {
    survivingPlayers.push(extraTailPlayer);
  }
  survivingPlayers.sort((a, b) => compareKeys(a.orderKey ?? '', b.orderKey ?? ''));

  const packedPairs: string[] = [];
  let leftoverTailPlayer: string | null = null;
  let slotCursor = 0;

  for (let i = 0; i < survivingPlayers.length; i += 2) {
    const slot = movableSlots[slotCursor++];
    const p1 = survivingPlayers[i];
    const p2 = survivingPlayers[i + 1];
    if (p2 !== undefined) {
      const unchangedPair =
        slot.playMode === 'duo' && slot.players[0] === p1.name && slot.players[1] === p2.name;
      setEntryPlayers(slot, [p1, p2]);
      slot.playMode = 'duo';
      slot.seekingPair = false;
      if (!unchangedPair) packedPairs.push(`${p1.name} & ${p2.name}`);
    } else {
      setEntryPlayers(slot, [p1]);
      slot.playMode = 'solo';
      slot.seekingPair = true;
      leftoverTailPlayer = p1.name;
    }
  }

  const excessIds = new Set(movableSlots.slice(slotCursor).map((slot) => slot.id));
  if (excessIds.size > 0) snapshot.queue = snapshot.queue.filter((item) => !excessIds.has(item.id));
  normalizeQueue(snapshot, gameId);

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
  cabinet.currentPlayerRemarks = [];
  cabinet.currentPlayerClientTokens = [];
  cabinet.startedAt = null;
}

// Calling is derived from its live queue entry; playing sessions remain immutable here.
function refreshCallingCabinets(snapshot: ArcadeSnapshot): void {
  const assignedIds = new Set(snapshot.cabinets
    .filter((cabinet) => cabinet.status === 'playing')
    .map((cabinet) => cabinet.currentEntryId));
  for (const cabinet of snapshot.cabinets) {
    if (cabinet.status !== 'calling') continue;
    const entry = snapshot.queue.find((item) =>
      item.id === cabinet.currentEntryId && item.gameId === cabinet.gameId);
    if (!entry || isAwayEntry(entry) || assignedIds.has(entry.id)) {
      resetCabinet(cabinet);
      continue;
    }
    assignedIds.add(entry.id);
    setCabinetPlayers(cabinet, entry);
    cabinet.startedAt = null;
  }
}

/** Pure legacy migration: playing wins, then the first queued occurrence in each game's FIFO. */
export function sanitizeDuplicatePlayers(snapshot: ArcadeSnapshot): ArcadeSnapshot {
  const next = clone(snapshot);
  const seenByGame = new Map<string, Set<string>>();
  const seenFor = (gameId: string): Set<string> => {
    let seen = seenByGame.get(gameId);
    if (!seen) {
      seen = new Set();
      seenByGame.set(gameId, seen);
    }
    return seen;
  };
  for (const cabinet of next.cabinets) {
    if (cabinet.status !== 'playing') continue;
    for (const name of cabinet.currentPlayers) seenFor(cabinet.gameId).add(nicknameKey(name));
  }
  const removedIds = new Set<string>();
  for (const gameId of new Set(next.queue.map((entry) => entry.gameId))) {
    const seen = seenFor(gameId);
    for (const entry of getGameQueue(next, gameId)) {
      const players = entryPlayers(entry).filter((player) => {
        const key = nicknameKey(player.name);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (players.length === 0) {
        removedIds.add(entry.id);
      } else {
        setEntryPlayers(entry, players);
        if (entry.playMode === 'duo' && players.length === 1) {
          entry.playMode = 'solo';
          entry.seekingPair = true;
        }
      }
    }
  }
  next.queue = next.queue.filter((entry) => !removedIds.has(entry.id)).flatMap((entry) => {
    if (!isAwayEntry(entry)) return [entry];
    return entryPlayers(entry).map((player, index): QueueEntry => {
      const away = { ...entry, id: index === 0 ? entry.id : entry.id + '_away_' + index, playMode: 'solo' as const, keepTogether: false, seekingPair: entry.playMode === 'duo' || entry.seekingPair === true };
      setEntryPlayers(away, [player]); return away;
    });
  });
  for (const gameId of new Set(next.queue.map((entry) => entry.gameId))) normalizeQueue(next, gameId);
  refreshCallingCabinets(next);
  return next;
}

function announceEntry(
  snapshot: ArcadeSnapshot,
  cabinet: CabinetState,
  entry: QueueEntry,
  game: GameConfig,
  phase: 'calling' | 'playing',
  createdAt = new Date().toISOString(),
): AnnouncementEvent {
  const announcement: AnnouncementEvent = {
    id: createId('announcement'),
    gameId: game.id,
    gameName: game.name,
    cabinetLabel: cabinet.label,
    phase,
    players: [...entry.players],
    playMode: entry.playMode,
    remark: entry.remark,
    createdAt,
  };
  // Announcement history is oldest first, newest last.
  snapshot.announcements = [...snapshot.announcements, announcement].slice(-12);
  return announcement;
}

function callEntry(
  snapshot: ArcadeSnapshot,
  cabinet: CabinetState,
  entry: QueueEntry,
  game: GameConfig,
): AnnouncementEvent {
  cabinet.status = 'calling';
  cabinet.currentEntryId = entry.id;
  setCabinetPlayers(cabinet, entry);
  cabinet.startedAt = null;
  return announceEntry(snapshot, cabinet, entry, game, 'calling');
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
  setCabinetPlayers(cabinet, entry);
  cabinet.startedAt = createdAt;
  snapshot.queue = snapshot.queue.filter((item) => item.id !== entry.id);
  normalizeQueue(snapshot, game.id);
  return announceEntry(snapshot, cabinet, entry, game, 'playing', createdAt);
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
  const sharedRemark = clean(input.remark);
  const playerCount = input.playMode === 'duo' ? 2 : 1;
  if (input.playerRemarks !== undefined && (
    !Array.isArray(input.playerRemarks) || input.playerRemarks.length !== playerCount ||
    input.playerRemarks.some((remark) => typeof remark !== 'string' || charCount(clean(remark)) > 60)
  )) return { ok: false, error: '玩家个人备注格式无效或超过60个字符' };
  const remark = input.playerRemarks === undefined ? sharedRemark : aggregateRemarks(input.playerRemarks);
  if (!player1) return { ok: false, error: '请填写玩家昵称' };
  if (charCount(player1) > 20) return { ok: false, error: '玩家昵称不能超过20个字符' };
  if (input.playMode === 'duo') {
    if (!game.supportsDuo) return { ok: false, error: '该游戏不支持双人拼机' };
    if (!player2) return { ok: false, error: '双人拼机请填写第二位玩家昵称' };
    if (charCount(player2) > 20) return { ok: false, error: '第二位玩家昵称不能超过20个字符' };
    if (nicknameKey(player1) === nicknameKey(player2)) {
      return { ok: false, error: '同一组的玩家昵称不能相同' };
    }
  }
  if (seekingPair && !game.supportsDuo) {
    return { ok: false, error: '该游戏不支持双人拼机' };
  }
  if (input.playMode === 'solo' && !seekingPair && game.requireSoloRemark && !remark) {
    return { ok: false, error: '舞萌单人游玩请务必填写备注（如：单刷冲段、录手元等）' };
  }
  if (input.playerRemarks === undefined && charCount(sharedRemark) > 60) {
    return { ok: false, error: '备注不能超过60个字符' };
  }
  return {
    ok: true,
    players: input.playMode === 'duo' ? [player1, player2] : [player1],
    playMode: input.playMode,
    seekingPair,
    remark,
  };
}

export function enqueueEntry(snapshot: ArcadeSnapshot, gameId: string, input: EnqueueInput, clientToken: string): EngineResult {
  const game = snapshot.games.find((item) => item.id === gameId);
  if (!game) return fail('游戏不存在');
  const validation = validateEnqueueInput(game, input);
  if (!validation.ok) return validation;
  const duplicateError = duplicatePlayerError(snapshot, gameId, validation.players);
  if (duplicateError) return fail(duplicateError);
  const next = clone(snapshot), id = createId('entry');
  const entry: QueueEntry = { id, gameId, players: [...validation.players],
    playerRemarks: validation.players.map((_, index) => input.playerRemarks?.[index] === undefined ? validation.remark : clean(input.playerRemarks[index])),
    playerClientTokens: validation.players.map(() => clientToken),
    playerOrderKeys: tailOrderKeys(next, gameId, id, validation.players.length), away: false, keepTogether: false,
    playMode: validation.playMode, seekingPair: validation.seekingPair, remark: validation.remark,
    position: getGameQueue(next, gameId).length + 1, deferredCount: 0, createdAt: new Date().toISOString(), clientToken };
  next.queue.push(entry);
  if (game.supportsDuo && (validation.seekingPair || validation.playMode === 'duo')) repackMovableFrom(next, gameId, 0);
  normalizeQueue(next, gameId);
  return complete(next, { entry: next.queue.find((item) => item.gameId === gameId && item.players.some((name) => nicknameKey(name) === nicknameKey(validation.players[0]))),
    ...(validation.seekingPair ? { message: '已加入可用队列，按原顺位等待拼机。' } : {}) });
}

export function leaveDuoPlayer(snapshot: ArcadeSnapshot, entryId: string, playerIndex: 0 | 1): EngineResult {
  if (playerIndex !== 0 && playerIndex !== 1) return fail('无效的玩家编号');
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (entry.playMode !== 'duo' || entry.players.length !== 2) return fail('仅双人拼机记录支持单人退排');
  const game = snapshot.games.find((item) => item.id === entry.gameId);
  if (!game) return fail('游戏不存在');
  const next = clone(snapshot), released = releaseCallingEntry(next, entryId);
  const target = next.queue.find((item) => item.id === entryId)!, survivor = entryPlayers(target)[playerIndex === 0 ? 1 : 0];
  setEntryPlayers(target, [survivor]); target.playMode = 'solo'; target.seekingPair = true; target.keepTogether = false;
  repackMovableFrom(next, game.id, 0); normalizeQueue(next, game.id);
  const announcement = recallReleasedCabinets(next, released);
  return complete(next, { entry: next.queue.find((item) => item.players.includes(survivor.name)), ...(announcement ? { announcement } : {}),
    message: entry.players[playerIndex] + ' 已退排，剩余玩家保留原顺位与个人备注。' });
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
  const released = releaseCallingEntry(next, entryId);
  target.seekingPair = true;
  target.keepTogether = false;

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

  const announcement = recallReleasedCabinets(next, released);
  return complete(next, { entry: outcome.leadEntry, message, ...(announcement ? { announcement } : {}) });
}

export function joinSeekingPair(
  snapshot: ArcadeSnapshot,
  entryId: string,
  partnerName: string,
  partnerRemark = '',
  partnerClientToken = '',
): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (isAwayEntry(entry) || entry.seekingPair !== true || entry.playMode !== 'solo' || entry.players.length !== 1) {
    return fail('该排卡当前不在待拼机状态');
  }
  const game = snapshot.games.find((item) => item.id === entry.gameId);
  if (!game) return fail('游戏不存在');
  if (!game.supportsDuo) return fail('该游戏不支持双人拼机');

  const trimmed = clean(partnerName);
  if (!trimmed) return fail('请填写你的昵称以加入拼机');
  if (charCount(trimmed) > 20) return fail('玩家昵称不能超过20个字符');
  if (charCount(clean(partnerRemark)) > 60) return fail('备注不能超过60个字符');
  const duplicateError = duplicatePlayerError(snapshot, entry.gameId, [...entry.players, trimmed], { entryId });
  if (duplicateError) return fail(duplicateError);

  const next = clone(snapshot);
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  const released = releaseCallingEntry(next, entryId);
  const host = entryPlayers(nextEntry)[0];
  const hostName = host.name;
  setEntryPlayers(nextEntry, [host, { name: trimmed, remark: clean(partnerRemark), clientToken: clean(partnerClientToken), orderKey: tailOrderKeys(next, entry.gameId, entryId + ':partner:' + trimmed, 1)[0] }]);
  nextEntry.playMode = 'duo';
  nextEntry.seekingPair = false;
  nextEntry.keepTogether = false;
  normalizeQueue(next, entry.gameId);
  const announcement = recallReleasedCabinets(next, released);
  return complete(next, {
    ...(announcement ? { announcement } : {}),
    entry: nextEntry,
    message: `${trimmed} 已与 ${hostName} 成功拼成双人组合！`,
  });
}

export function callNextToCabinet(snapshot: ArcadeSnapshot, cabinetId: string): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (cabinet.status === 'calling') return fail('该机位已在呼叫，请先确认上机或暂缓');
  if (isOccupied(cabinet)) return fail('该机位正在游玩，请先结束当前游玩');
  const entry = getNextCabinetEntry(snapshot, cabinetId);
  if (!entry) return fail('当前没有等待的玩家');
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const next = clone(snapshot);
  const nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  const nextEntry = next.queue.find((item) => item.id === entry.id)!;
  return complete(next, { announcement: callEntry(next, nextCabinet, nextEntry, game), entry: nextEntry });
}

export function seatSpecificEntryToCabinet(
  snapshot: ArcadeSnapshot,
  cabinetId: string,
  entryId: string,
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (cabinet.status === 'playing' || (cabinet.status !== 'calling' && isOccupied(cabinet))) {
    return fail('该机位正在游玩，请先结束当前游玩');
  }
  if (cabinet.status === 'calling' && cabinet.currentEntryId !== entryId) {
    return fail('该机位正在等待另一组确认上机，请先暂缓或移除该组');
  }
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (entry.gameId !== cabinet.gameId) return fail('排队记录与机位所属游戏不一致');
  if (isAwayEntry(entry)) return fail('暂离玩家需手动归队后才能上机');
  if (snapshot.cabinets.some((item) => item.id !== cabinetId && item.status === 'calling' && item.currentEntryId === entryId)) {
    return fail('该组已由其他机位呼叫，不能抢占待确认上机的玩家');
  }
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const duplicateError = duplicatePlayerError(snapshot, game.id, entry.players, { entryId, cabinetId });
  if (duplicateError) return fail(duplicateError);
  const next = clone(snapshot);
  const nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  const announcement = seatEntry(next, nextCabinet, nextEntry, game);
  return complete(next, { announcement, entry: nextEntry });
}

export function finishCabinet(
  snapshot: ArcadeSnapshot,
  cabinetId: string,
  options: { autoCallNext?: boolean; actor?: CabinetActor } = {},
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (cabinet.status !== 'playing') return fail('该机位当前没有正在游玩的玩家');
  if (options.actor !== undefined && (!canFinishCabinet(cabinet, options.actor) || (cabinet.currentPlayMode === 'duo' && options.actor.isAdmin !== true))) return fail('双人游玩请结束本人，整组下机仅管理员可操作');
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const next = clone(snapshot);
  const nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  resetCabinet(nextCabinet);
  const head = getUnassignedEntry(next, game.id);
  if (options.autoCallNext !== false && head) {
    return complete(next, { announcement: callEntry(next, nextCabinet, head, game) });
  }
  return complete(next);
}

export function finishCabinetPlayer(
  snapshot: ArcadeSnapshot, cabinetId: string, index: 0 | 1,
  options: { autoCallNext?: boolean; actor?: CabinetActor } = {},
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if ((index !== 0 && index !== 1) || cabinet.status !== 'playing' || !cabinet.currentPlayers[index]) return fail('该玩家当前没有正在游玩');
  if (options.actor !== undefined && !canFinishCabinetPlayer(cabinet, index, options.actor)) return fail('仅本人或管理员可以结束该玩家游玩');
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const next = clone(snapshot), target = next.cabinets.find((item) => item.id === cabinetId)!;
  const remaining = cabinetPlayers(target).filter((_, playerIndex) => playerIndex !== index);
  if (remaining.length) {
    target.currentPlayers = remaining.map((player) => player.name);
    target.currentPlayerRemarks = remaining.map((player) => player.remark);
    target.currentPlayerClientTokens = remaining.map((player) => player.clientToken);
    target.currentRemark = aggregateRemarks(target.currentPlayerRemarks);
    return complete(next);
  }
  resetCabinet(target);
  const head = getUnassignedEntry(next, game.id);
  return complete(next, options.autoCallNext !== false && head ? { announcement: callEntry(next, target, head, game) } : {});
}

export function finishAndRequeue(
  snapshot: ArcadeSnapshot, cabinetId: string, clientToken: string,
  options: { autoCallNext?: boolean; actor?: CabinetActor } = {},
): EngineResult {
  const cabinet = snapshot.cabinets.find((item) => item.id === cabinetId);
  if (!cabinet) return fail('机位不存在');
  if (cabinet.status !== 'playing' || !cabinet.currentPlayMode || cabinet.currentPlayers.length === 0) return fail('该机位当前没有正在游玩的玩家');
  if (options.actor !== undefined && !canFinishCabinet(cabinet, options.actor)) return fail('仅当前参与玩家或管理员可以一起续排');
  const game = snapshot.games.find((item) => item.id === cabinet.gameId);
  if (!game) return fail('游戏不存在');
  const duplicateError = duplicatePlayerError(snapshot, game.id, cabinet.currentPlayers, { cabinetId });
  if (duplicateError) return fail(duplicateError);
  const waitingHeadId = getUnassignedEntry(snapshot, game.id)?.id;
  const next = clone(snapshot), nextCabinet = next.cabinets.find((item) => item.id === cabinetId)!;
  const players = cabinetPlayers(cabinet);
  // Same session yields the same row identity for simultaneous stale writes; storage still applies atomically.
  const id = 'entry_requeue_' + cabinetId + '_' + (cabinet.currentEntryId ?? '') + '_' + (cabinet.startedAt ?? snapshot.updatedAt);
  const entry: QueueEntry = { id, gameId: game.id, players: players.map((player) => player.name),
    playerRemarks: players.map((player) => player.remark), playerClientTokens: players.map((player) => player.clientToken),
    playerOrderKeys: tailOrderKeys(next, game.id, id, players.length), away: false, keepTogether: players.length > 1,
    playMode: players.length > 1 ? 'duo' : 'solo', seekingPair: players.length === 1 && cabinet.currentPlayMode === 'duo',
    remark: aggregateRemarks(players.map((player) => player.remark)), position: getGameQueue(next, game.id).length + 1,
    deferredCount: 0, createdAt: new Date().toISOString(), clientToken };
  next.queue.push(entry); resetCabinet(nextCabinet);
  if (entry.seekingPair && game.supportsDuo) repackMovableFrom(next, game.id, 0);
  normalizeQueue(next, game.id);
  const head = waitingHeadId ? next.queue.find((item) => item.id === waitingHeadId && !isAwayEntry(item)) : undefined;
  const announcement = options.autoCallNext !== false && head ? callEntry(next, nextCabinet, head, game) : undefined;
  return complete(next, { entry: next.queue.find((item) => item.players.includes(players[0].name)), ...(announcement ? { announcement } : {}) });
}

function swapQueueEntry(snapshot: ArcadeSnapshot, entryId: string, direction: 'up' | 'down'): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  const queue = getGameQueue(snapshot, entry.gameId), index = queue.findIndex((item) => item.id === entryId);
  const targetIndex = index + (direction === 'up' ? -1 : 1);
  if (targetIndex < 0) return fail('已在队首，无法上移');
  if (targetIndex >= queue.length) return fail('已在队尾，无法下移');
  const next = clone(snapshot), target = next.queue.find((item) => item.id === entryId)!, neighbor = next.queue.find((item) => item.id === queue[targetIndex].id)!;
  const a = firstOrderKey(target).split(':')[0], b = firstOrderKey(neighbor).split(':')[0];
  target.playerOrderKeys = target.playerOrderKeys!.map((key) => b + key.slice(key.indexOf(':')));
  neighbor.playerOrderKeys = neighbor.playerOrderKeys!.map((key) => a + key.slice(key.indexOf(':')));
  normalizeQueue(next, entry.gameId); return complete(next, { entry: target });
}

export function deferQueueEntry(snapshot: ArcadeSnapshot, entryId: string, target: 0 | 1 | 'all' = 'all'): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  if (target !== 'all' && target !== 0 && target !== 1) return fail('无效的暂离玩家编号');
  if (target !== 'all' && !entry.players[target]) return fail('该玩家不存在');
  const next = clone(snapshot), current = next.queue.find((item) => item.id === entryId)!;
  if (isAwayEntry(current)) return { ok: true, snapshot: next, entry: current };
  const released = releaseCallingEntry(next, entryId), players = entryPlayers(current);
  const selected = players.filter((_, index) => target === 'all' || index === target);
  const remaining = players.filter((_, index) => target !== 'all' && index !== target);
  if (remaining.length) {
    setEntryPlayers(current, remaining); current.playMode = 'solo'; current.seekingPair = entry.playMode === 'duo' || entry.seekingPair === true; current.keepTogether = false;
  } else next.queue = next.queue.filter((item) => item.id !== entryId);
  const awayEntries = selected.map((player, index): QueueEntry => {
    const away: QueueEntry = { ...current, id: !remaining.length && index === 0 ? entryId : createId('entry'),
      away: true, keepTogether: false, playMode: 'solo', seekingPair: entry.playMode === 'duo' || entry.seekingPair === true,
      deferredCount: entry.deferredCount + 1, clientToken: player.clientToken };
    setEntryPlayers(away, [player]); return away;
  });
  next.queue.push(...awayEntries); repackMovableFrom(next, entry.gameId, 0); normalizeQueue(next, entry.gameId);
  const announcement = recallReleasedCabinets(next, released);
  return complete(next, { entry: awayEntries[0], ...(announcement ? { announcement } : {}), message: '已暂离，手动归队后恢复原顺位。' });
}

export function resumeQueueEntry(snapshot: ArcadeSnapshot, entryId: string, actor?: CabinetActor): EngineResult {
  const entry = snapshot.queue.find((item) => item.id === entryId);
  if (!entry) return fail('排队记录不存在');
  const players = entryPlayers(entry);
  if (actor !== undefined && actor.isAdmin !== true && !players.some((player) =>
    Boolean(clean(actor.clientToken) && clean(actor.clientToken) === clean(player.clientToken)) ||
    Boolean(nicknameKey(actor.nickname ?? '') && nicknameKey(actor.nickname ?? '') === nicknameKey(player.name)))) return fail('仅本人或管理员可以归队');
  const next = clone(snapshot), target = next.queue.find((item) => item.id === entryId)!;
  if (!isAwayEntry(target)) return { ok: true, snapshot: next, entry: target };
  target.away = false; target.keepTogether = false;
  if (next.games.find((game) => game.id === entry.gameId)?.supportsDuo) repackMovableFrom(next, entry.gameId, 0);
  normalizeQueue(next, entry.gameId);
  return complete(next, { entry: next.queue.find((item) => item.players.includes(players[0].name)), message: '已归队并恢复原顺位，不影响已呼叫的玩家。' });
}

export function moveQueueEntry(
  snapshot: ArcadeSnapshot,
  entryId: string,
  direction: 'up' | 'down',
): EngineResult {
  if (direction !== 'up' && direction !== 'down') return fail('无效的移动方向');
  return swapQueueEntry(snapshot, entryId, direction);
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
  if (isAwayEntry(entry) && input.playMode !== 'solo') return fail('暂离玩家请先归队，暂离记录必须保持单人');
  const previousPlayers = entryPlayers(entry);
  const names = input.playMode === 'duo' ? [clean(input.player1), clean(input.player2)] : [clean(input.player1)];
  const sharedRemarkChanged = input.remark !== undefined && clean(input.remark) !== entry.remark;
  const metadata = names.map((name, index): QueuedPlayer => {
    const previous = previousPlayers.find((player) => nicknameKey(player.name) === nicknameKey(name));
    return {
      name,
      remark: input.playerRemarks?.[index] !== undefined ? clean(input.playerRemarks[index])
        : sharedRemarkChanged ? clean(input.remark) : previous?.remark ?? '',
      clientToken: previous?.clientToken ?? entry.clientToken,
      orderKey: previous?.orderKey ?? previousPlayers[index]?.orderKey ?? tailOrderKeys(snapshot, entry.gameId, entryId + ':edit', names.length)[index],
    };
  });
  const validation = validateEnqueueInput(game, {
    ...input,
    playerRemarks: input.playerRemarks ?? metadata.map((player) => player.remark),
  });
  if (!validation.ok) return validation;
  const duplicateError = duplicatePlayerError(snapshot, entry.gameId, validation.players, { entryId });
  if (duplicateError) return fail(duplicateError);
  const next = clone(snapshot);
  const nextEntry = next.queue.find((item) => item.id === entryId)!;
  const released = releaseCallingEntry(next, entryId);
  setEntryPlayers(nextEntry, metadata);
  nextEntry.playMode = validation.playMode;
  nextEntry.seekingPair = validation.seekingPair;
  if (entry.playMode !== validation.playMode || names.some((name, index) => nicknameKey(name) !== nicknameKey(entry.players[index] ?? ''))) nextEntry.keepTogether = false;
  normalizeQueue(next, entry.gameId);
  const announcement = recallReleasedCabinets(next, released);
  return complete(next, { entry: nextEntry, ...(announcement ? { announcement } : {}) });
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
