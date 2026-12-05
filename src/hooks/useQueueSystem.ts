import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnnouncementEvent, ArcadeSnapshot, EnqueueInput, EngineResult, GameUpsertInput, RoomSettings, SupabaseCredentials, SyncStatus } from '../types/queue';
import { createDemoSnapshot, createId, createInitialSnapshot } from '../lib/defaults';
import {
  enqueueEntry, callNextToCabinet, seatSpecificEntryToCabinet, finishCabinet, finishCabinetPlayer, resumeQueueEntry,
  finishAndRequeue as engineFinishAndRequeue, deferQueueEntry, moveQueueEntry,
  removeQueueEntry, leaveDuoPlayer as engineLeaveDuoPlayer, joinSeekingPair as engineJoinSeekingPair,
  convertSoloToSeekingPair as engineConvertSoloToSeekingPair,
  updateQueueEntry, clearGameQueue, clearAllQueues,
  upsertGame as engineUpsertGame, deleteGame as engineDeleteGame, updateSettings as engineUpdateSettings,
} from '../lib/queueEngine';
import {
  createLocalQueueStore, createSupabaseQueueStore, describeQueueError, getOrCreateClientToken,
  getSavedNickname, inspectSnapshot, readBootstrapSupabaseCreds, saveNickname,
  saveSupabaseCreds, testSupabaseConnection,
} from '../lib/storageAdapter';
import type { OperationHint, QueueStore } from '../lib/storageAdapter';

export type ToastMessage = { id: string; tone: 'info' | 'success' | 'warning' | 'error'; text: string };

type NormalizedResult = {
  raw: EngineResult;
  ok: boolean;
  message: string;
  snapshot: ArcadeSnapshot | null;
  announcement?: AnnouncementEvent;
};
function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function looksLikeSnapshot(value: unknown): value is ArcadeSnapshot {
  const candidate = object(value);
  return !!candidate && Array.isArray(candidate.games) && Array.isArray(candidate.cabinets)
    && Array.isArray(candidate.queue) && Array.isArray(candidate.announcements) && !!object(candidate.settings);
}
function normalizeResult(value: unknown): NormalizedResult {
  const result = object(value);
  if (!result) throw new Error('排队引擎返回了无效结果。');
  const candidate = result.snapshot ?? result.nextSnapshot;
  const snapshot = looksLikeSnapshot(candidate) ? candidate : null;
  const ok = typeof result.ok === 'boolean' ? result.ok : typeof result.success === 'boolean' ? result.success : snapshot !== null;
  const message = typeof result.message === 'string' ? result.message : typeof result.error === 'string' ? result.error : '';
  const announcement = object(result.announcement);
  return {
    raw: value as EngineResult,
    ok,
    message,
    snapshot,
    ...(announcement && typeof announcement.id === 'string' ? { announcement: announcement as unknown as AnnouncementEvent } : {}),
  };
}
function failedResult(message: string, snapshot: ArcadeSnapshot): EngineResult {
  return { ok: false, success: false, message, error: message, snapshot, nextSnapshot: snapshot } as unknown as EngineResult;
}
function successfulResult(snapshot: ArcadeSnapshot, message: string): EngineResult {
  return { ok: true, success: true, message, snapshot, nextSnapshot: snapshot } as unknown as EngineResult;
}
// The exported engine functions are kept behind one typed result boundary. Extra metadata
// in an EngineResult is preserved rather than reconstructed by the persistence layer.
async function invokeEngine(engine: unknown, args: unknown[]): Promise<NormalizedResult> {
  if (typeof engine !== 'function') throw new Error('排队引擎不可用。');
  const callable = engine as (...values: unknown[]) => unknown;
  return normalizeResult(await callable(...args));
}
function nicknameFrom(input: EnqueueInput): string {
  const values = object(input);
  if (typeof values?.player1 === 'string') return values.player1;
  if (typeof values?.player1Name === 'string') return values.player1Name;
  const players = values?.players;
  return Array.isArray(players) && typeof players[0] === 'string' ? players[0] : '';
}
function initialStatus(mode: QueueStore['mode']): SyncStatus {
  return mode === 'local'
    ? { mode: 'local', state: 'idle' }
    : { mode: 'supabase', state: 'connecting' };
}

function errorStatus(mode: QueueStore['mode'], errorMessage?: string): SyncStatus {
  return { mode, state: 'error', ...(errorMessage ? { errorMessage } : {}) };
}

export function useQueueSystem() {
  const [clientToken] = useState(getOrCreateClientToken);
  const [supabaseCreds, setSupabaseCreds] = useState<SupabaseCredentials | null>(readBootstrapSupabaseCreds);
  const [snapshot, setSnapshot] = useState<ArcadeSnapshot>(createInitialSnapshot);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => initialStatus(supabaseCreds ? 'supabase' : 'local'));
  const [rememberedNickname, setNickname] = useState(getSavedNickname);
  const [isAdmin, setIsAdmin] = useState(false);
  const [latestAnnouncement, setLatestAnnouncement] = useState<AnnouncementEvent | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const url = supabaseCreds?.url ?? '';
  const anonKey = supabaseCreds?.anonKey ?? '';
  const roomId = supabaseCreds?.roomId || 'default';
  const store = useMemo<QueueStore>(() => url && anonKey
    ? createSupabaseQueueStore({ url, anonKey, roomId } as SupabaseCredentials)
    : createLocalQueueStore(), [url, anonKey, roomId]);

  const snapshotRef = useRef(snapshot);
  const storeRef = useRef(store);
  const readyRef = useRef(false);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const connectionAttemptRef = useRef(0);
  const operationTailRef = useRef<Promise<unknown>>(Promise.resolve());
  const actorRef = useRef({ clientToken, nickname: rememberedNickname, isAdmin });
  actorRef.current = { clientToken, nickname: rememberedNickname, isAdmin };
  const seenAnnouncementsRef = useRef(new Set<string>());
  const toastTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  storeRef.current = store;

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) clearTimeout(timer);
    toastTimersRef.current.delete(id);
    if (mountedRef.current) setToasts((messages) => messages.filter((message) => message.id !== id));
  }, []);
  const notify = useCallback((tone: ToastMessage['tone'], text: string) => {
    if (!mountedRef.current) return;
    const id = createId('toast');
    setToasts((messages) => [...messages.slice(-1), { id, tone, text }]);
    toastTimersRef.current.set(id, setTimeout(() => dismissToast(id), tone === 'error' ? 6000 : 3200));
  }, [dismissToast]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timer of toastTimersRef.current.values()) clearTimeout(timer);
      toastTimersRef.current.clear();
    };
  }, []);

  const acceptSnapshot = useCallback((next: ArcadeSnapshot, baseline = false) => {
    const events = inspectSnapshot(next).announcements;
    const seen = seenAnnouncementsRef.current;
    const unseen = baseline ? [] : events.filter((event) => !seen.has(event.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    for (const event of events) seen.add(event.id);
    snapshotRef.current = next;
    setSnapshot(next);
    const newest = unseen[unseen.length - 1];
    if (newest) setLatestAnnouncement(newest as unknown as AnnouncementEvent);
  }, []);

  useEffect(() => {
    const generation = ++generationRef.current;
    let active = true;
    let initializing = true;
    readyRef.current = false;
    setLoading(true);
    setSyncStatus(initialStatus(store.mode));
    setIsAdmin(false);
    setLatestAnnouncement(null);
    seenAnnouncementsRef.current = new Set();
    const current = () => active && generationRef.current === generation && storeRef.current === store;
    let unsubscribe = () => undefined as void;
    try {
      unsubscribe = store.subscribe((next) => {
        if (!current() || initializing) return;
        // A successful later poll can recover an initial network failure.
        if (!readyRef.current) {
          acceptSnapshot(next, true);
          readyRef.current = true;
          setLoading(false);
          return;
        }
        acceptSnapshot(next);
      }, (status) => { if (current()) setSyncStatus(status); });
    } catch (error) {
      if (current()) notify('error', describeQueueError(error));
    }
    void store.load().then((next) => {
      if (!current()) return;
      acceptSnapshot(next, true);
      readyRef.current = true;
      if (store.mode === 'local') setSyncStatus(initialStatus('local'));
    }).catch((error: unknown) => {
      if (!current()) return;
      const errMsg = describeQueueError(error);
      setSyncStatus(errorStatus(store.mode, errMsg));
      notify('error', errMsg);
    }).finally(() => {
      if (!current()) return;
      initializing = false;
      setLoading(false);
    });
    return () => { active = false; unsubscribe(); };
  }, [store, acceptSnapshot, notify]);

  const adminPasscode = inspectSnapshot(snapshot).settings.adminPasscode;
  useEffect(() => { setIsAdmin(false); }, [adminPasscode]);
  const unlockAdmin = useCallback((passcode: string): boolean => {
    if (!readyRef.current) { notify('warning', '房间尚未载入，请稍后重试。'); return false; }
    const correct = passcode === inspectSnapshot(snapshotRef.current).settings.adminPasscode;
    setIsAdmin(correct);
    if (!correct) notify('error', '管理口令不正确。');
    return correct;
  }, [notify]);
  const lockAdmin = useCallback(() => setIsAdmin(false), []);
  const dismissAnnouncement = useCallback(() => setLatestAnnouncement(null), []);
  const setRememberedNickname = useCallback((name: string) => {
    const trimmed = name.trim().slice(0, 80);
    saveNickname(trimmed);
    setNickname(trimmed);
  }, []);

  const mutate = useCallback((
    producer: (current: ArcadeSnapshot) => Promise<NormalizedResult> | NormalizedResult,
    hint: OperationHint,
    successMessage: string,
    afterSuccess?: () => void,
  ): Promise<EngineResult> => {
    const requestedStore = storeRef.current;
    const requestedGeneration = generationRef.current;
    const work = async (): Promise<EngineResult> => {
      const isCurrent = () => mountedRef.current && requestedStore === storeRef.current && requestedGeneration === generationRef.current;
      if (!isCurrent()) return failedResult('房间已切换，此操作已取消。', snapshotRef.current);
      if (!readyRef.current) {
        const message = '房间数据尚未载入，请刷新后重试。';
        notify('warning', message);
        return failedResult(message, snapshotRef.current);
      }
      const previous = snapshotRef.current;
      try {
        const result = await producer(previous);
        if (!result.ok) {
          const message = result.message || '当前状态不允许此操作。';
          if (isCurrent()) notify('warning', message);
          return result.raw;
        }
        if (!result.snapshot) throw new Error('排队引擎未返回更新后的完整状态。');
        if (!isCurrent()) return failedResult('房间已切换，此操作已取消。', snapshotRef.current);
        const previousData = inspectSnapshot(previous);
        const nextData = inspectSnapshot(result.snapshot);
        const insertedEntry = nextData.queue.find((entry) => !previousData.queue.some((old) => old.id === entry.id));
        const announcement = result.announcement ?? nextData.announcements.find((event) => !previousData.announcements.some((old) => old.id === event.id)) as AnnouncementEvent | undefined;
        const resolvedHint: OperationHint = {
          ...hint,
          ...(announcement ? { announcement } : {}),
          ...(insertedEntry ? { entry: insertedEntry as unknown as NonNullable<OperationHint['entry']> } : {}),
        };
        const committed = await requestedStore.commit(result.snapshot, previous, resolvedHint);
        if (isCurrent()) {
          acceptSnapshot(committed);
          afterSuccess?.();
          notify('success', result.message || successMessage);
        }
        return { ...result.raw, snapshot: committed } as EngineResult;
      } catch (error) {
        const message = describeQueueError(error);
        if (isCurrent()) {
          notify('error', message);
          if (requestedStore.mode === 'supabase') setSyncStatus(errorStatus('supabase', message));
          // A lost response can follow a successful transaction. Reconcile without retrying the write.
          try {
            const fresh = await requestedStore.load();
            if (isCurrent()) acceptSnapshot(fresh);
          } catch { /* Keep the last known snapshot; the heartbeat will retry. */ }
        }
        return failedResult(message, snapshotRef.current);
      }
    };
    const result = operationTailRef.current.then(work, work);
    operationTailRef.current = result.catch(() => undefined);
    return result;
  }, [acceptSnapshot, notify]);

  const enqueue = useCallback((gameId: string, input: EnqueueInput) => mutate(
    (current) => invokeEngine(enqueueEntry, [current, gameId, input, clientToken]),
    { type: 'enqueue', gameId }, '排卡成功。', () => {
      const nickname = nicknameFrom(input);
      if (nickname.trim()) setRememberedNickname(nickname);
    },
  ), [clientToken, mutate, setRememberedNickname]);
  const callNext = useCallback((cabinetId: string) => mutate(
    (current) => invokeEngine(callNextToCabinet, [current, cabinetId]),
    { type: 'callNext', cabinetId }, '已呼叫下一组玩家。',
  ), [mutate]);
  const seatEntry = useCallback((cabinetId: string, entryId: string) => mutate(
    (current) => invokeEngine(seatSpecificEntryToCabinet, [current, cabinetId, entryId]),
    { type: 'seatEntry', cabinetId, entryId }, '已确认上机，开始游玩。',
  ), [mutate]);
  const finish = useCallback((cabinetId: string, autoCallNext = true) => mutate(
    (current) => invokeEngine(finishCabinet, [current, cabinetId, { autoCallNext, actor: actorRef.current }]),
    { type: 'finish', cabinetId }, '本轮已结束。',
  ), [mutate]);
  const finishPlayer = useCallback((cabinetId: string, playerIndex: 0 | 1, autoCallNext = true) => mutate(
    (current) => invokeEngine(finishCabinetPlayer, [current, cabinetId, playerIndex, { autoCallNext, actor: actorRef.current }]),
    { type: 'finishPlayer', cabinetId }, '已结束该玩家游玩；其他仍在场的玩家不受影响。',
  ), [mutate]);
  const finishAndRequeue = useCallback((cabinetId: string, autoCallNext = true) => mutate(
    (current) => invokeEngine(engineFinishAndRequeue, [current, cabinetId, clientToken, { autoCallNext, actor: actorRef.current }]),
    { type: 'finishAndRequeue', cabinetId }, '本轮已结束，并已重新排到队尾。',
  ), [clientToken, mutate]);
  const defer = useCallback((entryId: string, target: 0 | 1 | 'all' = 'all') => mutate(
    (current) => invokeEngine(deferQueueEntry, [current, entryId, target]),
    { type: 'defer', entryId }, '已标记暂离，保留原顺位，回来后再恢复叫号。',
  ), [mutate]);
  const resume = useCallback((entryId: string) => mutate(
    (current) => invokeEngine(resumeQueueEntry, [current, entryId, actorRef.current]),
    { type: 'resumeEntry', entryId }, '已归队并恢复原顺位，不影响已进入 NEXT 或正在游玩的玩家。',
  ), [mutate]);
  const move = useCallback((entryId: string, direction: 'up' | 'down') => mutate(
    (current) => invokeEngine(moveQueueEntry, [current, entryId, direction]),
    { type: 'move', entryId }, '排卡顺序已调整。',
  ), [mutate]);
  const remove = useCallback((entryId: string) => mutate(
    (current) => invokeEngine(removeQueueEntry, [current, entryId]),
    { type: 'removeEntry', entryId }, '已取消排卡。',
  ), [mutate]);
  const leaveDuoPlayer = useCallback((entryId: string, playerIndex: 0 | 1) => mutate(
    (current) => invokeEngine(engineLeaveDuoPlayer, [current, entryId, playerIndex]),
    { type: 'leaveDuoPlayer', entryId }, '已完成单人退排。',
  ), [mutate]);
  const joinSeekingPair = useCallback((entryId: string, partnerName: string) => mutate(
    (current) => invokeEngine(engineJoinSeekingPair, [current, entryId, partnerName, '', clientToken]),
    { type: 'joinPair', entryId }, '拼机成功！', () => {
      if (partnerName.trim()) setRememberedNickname(partnerName);
    },
  ), [clientToken, mutate, setRememberedNickname]);
  const convertSoloToSeekingPair = useCallback((entryId: string) => mutate(
    (current) => invokeEngine(engineConvertSoloToSeekingPair, [current, entryId]),
    { type: 'convertSoloToSeeking', entryId }, '已转为求拼机。',
  ), [mutate]);
  const updateEntry = useCallback((entryId: string, input: EnqueueInput) => mutate(
    (current) => invokeEngine(updateQueueEntry, [current, entryId, input]),
    { type: 'updateEntry', entryId }, '排卡信息已更新。',
  ), [mutate]);
  const clearGame = useCallback((gameId: string) => mutate(
    (current) => invokeEngine(clearGameQueue, [current, gameId]),
    { type: 'clearGame', gameId }, '该游戏的等候队列已清空。',
  ), [mutate]);
  const clearAll = useCallback(() => mutate(
    (current) => invokeEngine(clearAllQueues, [current]),
    { type: 'clearAll' }, '全部等候队列已清空。',
  ), [mutate]);
  const upsertGame = useCallback((input: GameUpsertInput) => mutate(
    (current) => invokeEngine(engineUpsertGame, [current, input]),
    { type: 'upsertGame', ...(typeof object(input)?.id === 'string' ? { gameId: object(input)?.id as string } : {}) }, '游戏设置已保存。',
  ), [mutate]);
  const deleteGame = useCallback((gameId: string) => mutate(
    (current) => invokeEngine(engineDeleteGame, [current, gameId]),
    { type: 'deleteGame', gameId }, '游戏已删除。',
  ), [mutate]);
  const updateSettings = useCallback((patch: Partial<RoomSettings>) => mutate(
    (current) => invokeEngine(engineUpdateSettings, [current, patch]),
    { type: 'settings' }, '房间设置已保存。',
  ), [mutate]);
  const loadDemoData = useCallback(async (): Promise<void> => {
    await mutate(() => normalizeResult(successfulResult(createDemoSnapshot(clientToken), '演示数据已载入。')),
      { type: 'replaceAll' }, '演示数据已载入。');
  }, [clientToken, mutate]);
  const resetToDefaults = useCallback(async (): Promise<void> => {
    await mutate(() => normalizeResult(successfulResult(createInitialSnapshot(), '已恢复默认设置。')),
      { type: 'replaceAll' }, '已恢复默认设置。');
  }, [mutate]);

  const connectSupabase = useCallback(async (creds: SupabaseCredentials): Promise<{ ok: boolean; message: string }> => {
    const attempt = ++connectionAttemptRef.current;
    try {
      const result = await testSupabaseConnection(creds);
      if (!mountedRef.current || attempt !== connectionAttemptRef.current) return { ok: false, message: '连接请求已取消。' };
      if (!result.ok) { notify('error', result.message); return result; }
      const normalized = { url: creds.url.trim().replace(/\/+$/, ''), anonKey: creds.anonKey.trim(), roomId: creds.roomId?.trim() || 'default' } as SupabaseCredentials;
      saveSupabaseCreds(normalized);
      readyRef.current = false;
      setLoading(true);
      setSupabaseCreds(normalized);
      // URL credentials must not override a later explicit disconnect on a page reload.
      if (typeof window !== 'undefined') {
        try {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.delete('sb');
          const hash = nextUrl.hash.slice(1);
          const question = hash.indexOf('?');
          const prefix = question >= 0 ? hash.slice(0, question) : '';
          const hashParams = new URLSearchParams(question >= 0 ? hash.slice(question + 1) : hash);
          if (hashParams.has('sb')) {
            hashParams.delete('sb');
            const rest = hashParams.toString();
            nextUrl.hash = prefix ? `${prefix}${rest ? `?${rest}` : ''}` : rest;
          }
          window.history.replaceState(window.history.state, '', nextUrl.toString());
        } catch { /* Embedded/locked-down browsers may deny history access. */ }
      }
      notify('success', result.message);
      return result;
    } catch (error) {
      const result = { ok: false, message: describeQueueError(error) };
      if (mountedRef.current && attempt === connectionAttemptRef.current) notify('error', result.message);
      return result;
    }
  }, [notify]);
  const disconnectSupabase = useCallback(() => {
    ++connectionAttemptRef.current;
    saveSupabaseCreds(null);
    if (storeRef.current.mode === 'supabase') {
      readyRef.current = false;
      setLoading(true);
      setSupabaseCreds(null);
    }
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('sb');
        const hash = url.hash.slice(1);
        const question = hash.indexOf('?');
        const prefix = question >= 0 ? hash.slice(0, question) : '';
        const params = new URLSearchParams(question >= 0 ? hash.slice(question + 1) : hash);
        if (params.has('sb')) {
          params.delete('sb');
          const rest = params.toString();
          url.hash = prefix ? `${prefix}${rest ? `?${rest}` : ''}` : rest;
        }
        window.history.replaceState(window.history.state, '', url.toString());
      } catch { /* Disconnect still takes effect for the current session. */ }
    }
    notify('info', '已切换到本机模式。');
  }, [notify]);
  const refreshNow = useCallback(async (): Promise<void> => {
    const currentStore = storeRef.current;
    const generation = generationRef.current;
    try {
      const fresh = await currentStore.load();
      if (!mountedRef.current || currentStore !== storeRef.current || generation !== generationRef.current) return;
      acceptSnapshot(fresh, !readyRef.current);
      readyRef.current = true;
      setLoading(false);
      setSyncStatus(
        currentStore.mode === 'local'
          ? { mode: 'local', state: 'idle' }
          : { mode: 'supabase', state: 'connected', lastSyncedAt: new Date().toISOString() }
      );
      notify('success', '已刷新最新排卡。');
    } catch (error) {
      if (mountedRef.current && currentStore === storeRef.current && generation === generationRef.current) {
        const errMsg = describeQueueError(error);
        setSyncStatus(errorStatus(currentStore.mode, errMsg));
        notify('error', errMsg);
      }
    }
  }, [acceptSnapshot, notify]);

  const actions = useMemo(() => ({
    enqueue, callNext, seatEntry, finish, finishPlayer, finishAndRequeue, defer, resume, move, remove, leaveDuoPlayer, joinSeekingPair, convertSoloToSeekingPair, updateEntry,
    clearGame, clearAll, upsertGame, deleteGame, updateSettings, loadDemoData, resetToDefaults,
    connectSupabase, disconnectSupabase, refreshNow,
  }), [enqueue, callNext, seatEntry, finish, finishPlayer, finishAndRequeue, defer, resume, move, remove, leaveDuoPlayer, joinSeekingPair, convertSoloToSeekingPair, updateEntry,
    clearGame, clearAll, upsertGame, deleteGame, updateSettings, loadDemoData, resetToDefaults,
    connectSupabase, disconnectSupabase, refreshNow]);

  return {
    snapshot, loading, syncStatus, supabaseCreds, clientToken, rememberedNickname, setRememberedNickname,
    isAdmin, unlockAdmin, lockAdmin, latestAnnouncement, dismissAnnouncement, toasts, dismissToast, actions,
  };
}
