import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Edit3,
  SkipForward,
  StickyNote,
  Trash2,
  User,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { CabinetState, EnqueueInput, GameConfig, QueueEntry } from '../types/queue';
import { IcChipMark } from './GameEmblem';
import { isAwayEntry } from '../lib/queueEngine';
import { AwayPlayerChoices } from './CabinetBay';

interface QueueRailProps {
  game: GameConfig;
  entries: QueueEntry[];
  cabinets: CabinetState[];
  clientToken: string;
  rememberedNickname: string;
  isAdmin: boolean;
  onSeatEntry: (cabinetId: string, entryId: string) => Promise<unknown>;
  onDefer: (entryId: string, target?: 0 | 1 | 'all') => Promise<unknown>;
  onResume: (entryId: string) => Promise<unknown>;
  onMove: (entryId: string, direction: 'up' | 'down') => void;
  onRemove: (entryId: string) => void;
  onLeaveDuoPlayer: (entryId: string, playerIndex: 0 | 1) => void;
  onJoinSeekingPair: (entryId: string, partnerName: string) => Promise<{ ok: boolean; error?: string }>;
  onConvertSoloToSeeking: (entryId: string) => void;
  onUpdateEntry: (entryId: string, input: EnqueueInput) => Promise<{ ok: boolean; error?: string }>;
  onClearGameQueue: (gameId: string) => void;
}

function formatWaitMinutes(createdAt: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));
  if (mins < 1) return '刚刚排卡';
  return `已等 ${mins} 分钟`;
}

export const QueueRail: React.FC<QueueRailProps> = ({
  game,
  entries,
  cabinets,
  clientToken,
  rememberedNickname,
  isAdmin,
  onSeatEntry,
  onDefer,
  onResume,
  onMove,
  onRemove,
  onLeaveDuoPlayer,
  onJoinSeekingPair,
  onConvertSoloToSeeking,
  onUpdateEntry,
  onClearGameQueue,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editP1, setEditP1] = useState('');
  const [editP2, setEditP2] = useState('');
  const [editMode, setEditMode] = useState<'solo' | 'duo'>('solo');
  const [editSeeking, setEditSeeking] = useState(false);
  const [editRemark, setEditRemark] = useState('');
  const [editError, setEditError] = useState('');
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [actionError, setActionError] = useState<{ entryId: string; text: string } | null>(null);

  // Inline drawer states (no heavy modals for quick arcade etiquette actions)
  const [leavingDuoId, setLeavingDuoId] = useState<string | null>(null);
  const [awayChoiceId, setAwayChoiceId] = useState<string | null>(null);
  const [joiningPairId, setJoiningPairId] = useState<string | null>(null);
  const [joinPartnerName, setJoinPartnerName] = useState('');
  const [joinError, setJoinError] = useState('');

  const accentStyle = { '--game-accent': game.accentColor } as React.CSSProperties;
  const readyEntries = entries.filter((entry) => !isAwayEntry(entry));
  const awayEntries = entries.filter(isAwayEntry);
  const awayCount = awayEntries.reduce((total, entry) => total + entry.players.length, 0);
  const boundEntryIds = new Set(cabinets.filter((cab) => cab.status !== 'idle').map((cab) => cab.currentEntryId));
  const firstUnboundEntryId = readyEntries.find((entry) => !boundEntryIds.has(entry.id))?.id;
  const firstIdleCab = cabinets.find((cab) => cab.status === 'idle');

  const runEntryAction = async (entryId: string, action: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyEntryId(entryId);
    setActionError(null);
    try {
      await action();
    } catch {
      setActionError({ entryId, text: '操作未完成，请检查当前排卡状态后重试。' });
    } finally {
      busyRef.current = false;
      setBusyEntryId(null);
    }
  };

  const beginEdit = (entry: QueueEntry) => {
    setAwayChoiceId(null);
    setLeavingDuoId(null);
    setJoiningPairId(null);
    setEditingId(entry.id);
    setEditP1(entry.players[0] ?? '');
    setEditP2(entry.players[1] ?? '');
    setEditMode(entry.playMode);
    setEditSeeking(entry.seekingPair === true);
    setEditRemark(entry.remark);
    setEditError('');
  };

  const saveEdit = async (entryId: string) => {
    const res = await onUpdateEntry(entryId, {
      playMode: editMode,
      seekingPair: editMode === 'solo' ? editSeeking : false,
      player1: editP1,
      player2: editMode === 'duo' ? editP2 : undefined,
      remark: editRemark,
    });
    if (res.ok) {
      setEditingId(null);
      setEditError('');
    } else {
      setEditError(res.error ?? '更新失败');
    }
  };

  const openJoinPair = (entryId: string) => {
    setAwayChoiceId(null);
    setLeavingDuoId(null);
    setEditingId(null);
    setJoiningPairId(entryId);
    setJoinPartnerName(rememberedNickname);
    setJoinError('');
  };

  const submitJoinPair = async (entryId: string) => {
    if (!joinPartnerName.trim()) {
      setJoinError('请先填写你的昵称');
      return;
    }
    const res = await onJoinSeekingPair(entryId, joinPartnerName.trim());
    if (res.ok) {
      setJoiningPairId(null);
      setJoinError('');
    } else {
      setJoinError(res.error ?? '拼机失败');
    }
  };

  return (
    <section className="acrylic-rail-section" style={accentStyle} aria-label={`${game.name} 排卡轨道`}>
      <div className="rail-header-strip">
        <div className="rail-track-label">
          <span>{game.cabinetCount > 1 ? '共享排卡轨道（多台合排）' : '排卡队列轨道'}</span>
          <span className="rail-count-pill tabular-nums">{readyEntries.length} 组等待</span>
          {awayCount > 0 && <span className="rail-count-pill rail-away-count tabular-nums">{awayCount} 人暂离</span>}
        </div>

        {isAdmin && entries.length > 0 && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => {
              if (window.confirm(`确认清空「${game.name}」的全部 ${entries.length} 条排队记录吗？`)) {
                onClearGameQueue(game.id);
              }
            }}
          >
            <Trash2 size={13} />
            清空本游戏队列
          </button>
        )}
      </div>

      {/* Recessed Frosted-Acrylic Card Rail Channel */}
      {readyEntries.length === 0 ? (
        <div className="rail-empty-state">
          <h3 className="rail-empty-title">{awayCount > 0 ? '当前玩家全部暂离' : '排卡轨道目前空着'}</h3>
          <p className="rail-empty-desc">
            {awayCount > 0 ? '暂离玩家不会被叫号。回到机台旁后，请在暂离名单点击「我回来了」，恢复原顺位但不抢占已呼叫或游玩机位。' : game.supportsDuo
              ? '填入昵称即可插卡排队；两台舞萌共用此轨道，支持双人拼机、单人求拼与单人退排自动重拼。'
              : '填入你的昵称即可排卡，系统会记住昵称并在轮到你时同步在大屏播报。'}
          </p>
        </div>
      ) : (
        <div className="acrylic-rail-channel" role="list">
          {readyEntries.map((entry, idx) => {
            const isHead = idx === 0;
            const isLast = idx === readyEntries.length - 1;
            const hasPlayerTokens = entry.playerClientTokens?.some((token) => Boolean(token));
            const isMine = hasPlayerTokens
              ? Boolean(clientToken && entry.playerClientTokens?.includes(clientToken))
              : entry.clientToken === clientToken;
            const isMyNameInCard = Boolean(rememberedNickname && entry.players.includes(rememberedNickname));
            const canManage = isMine || isAdmin || isMyNameInCard;
            const isDuo = entry.playMode === 'duo' && entry.players.length >= 2;
            const isSeeking = entry.seekingPair === true && !isDuo;
            const isEditing = editingId === entry.id;
            const isLeavingDuo = leavingDuoId === entry.id;
            const isJoiningPair = joiningPairId === entry.id;
            const callingCab = cabinets.find((cab) => cab.status === 'calling' && cab.currentEntryId === entry.id);
            const targetCab = callingCab ?? (entry.id === firstUnboundEntryId ? firstIdleCab : undefined);
            const isNext = Boolean(targetCab);
            const slotLabel = String(entry.position).padStart(2, '0');

            // Find the first following movable player (duo or seeking-pair; strictly skipping solo grinders) for preview hint
            const nextFillEntry = isDuo
              ? readyEntries
                  .slice(idx + 1)
                  .find((other) => !other.keepTogether && (other.playMode === 'duo' || other.seekingPair === true))
              : undefined;
            const earlierSeekingEntry = isDuo
              ? readyEntries.slice(0, idx).find((other) => other.seekingPair === true)
              : undefined;

            return (
              <div
                key={entry.id}
                role="listitem"
                className="pvc-queue-card"
                data-head={isNext}
                data-calling={Boolean(callingCab)}
                data-mine={isMine}
                aria-busy={busyEntryId === entry.id}
              >
                {/* Integrated Left Etched Slot Index + IC Contact Pad */}
                <div className="pvc-card-stub tabular-nums">
                  <span className="pvc-slot-num">#{slotLabel}</span>
                  <span className="pvc-slot-tag">{isNext ? 'NEXT' : 'WAIT'}</span>
                  <IcChipMark className="pvc-ic-chip" />
                </div>

                {/* Main Card Face */}
                <div className="pvc-card-body">
                  {isEditing ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {game.supportsDuo && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${editMode === 'duo' ? 'btn-primary' : 'btn-soft'}`}
                            onClick={() => {
                              setEditMode('duo');
                              setEditSeeking(false);
                            }}
                          >
                            双人拼机
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${editMode === 'solo' && editSeeking ? 'btn-primary' : 'btn-soft'}`}
                            onClick={() => {
                              setEditMode('solo');
                              setEditSeeking(true);
                            }}
                          >
                            单人拼机
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${editMode === 'solo' && !editSeeking ? 'btn-primary' : 'btn-soft'}`}
                            onClick={() => {
                              setEditMode('solo');
                              setEditSeeking(false);
                            }}
                          >
                            单人单刷
                          </button>
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <input
                          className="text-input"
                          style={{ flex: 1, minHeight: '44px' }}
                          value={editP1}
                          onChange={(e) => setEditP1(e.target.value)}
                          placeholder="玩家 1 昵称"
                          maxLength={20}
                        />
                        {editMode === 'duo' && (
                          <input
                            className="text-input"
                            style={{ flex: 1, minHeight: '44px' }}
                            value={editP2}
                            onChange={(e) => setEditP2(e.target.value)}
                            placeholder="玩家 2 昵称"
                            maxLength={20}
                          />
                        )}
                      </div>
                      <input
                        className="text-input"
                        style={{ minHeight: '44px' }}
                        value={editRemark}
                        onChange={(e) => setEditRemark(e.target.value)}
                        placeholder={
                          editMode === 'solo' && !editSeeking && game.requireSoloRemark
                            ? '单人单刷备注（必填）'
                            : '备注（选填）'
                        }
                        maxLength={60}
                      />
                      {editError && <div className="form-error-banner">{editError}</div>}
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyEntryId !== null} onClick={() => void runEntryAction(entry.id, () => saveEdit(entry.id))}>
                          <Check size={13} />
                          保存
                        </button>
                        <button type="button" className="btn btn-soft btn-sm" onClick={() => setEditingId(null)}>
                          <X size={13} />
                          取消
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="pvc-card-headline">
                        <span className="pvc-player-name">
                          {isDuo ? (
                            <>
                              {entry.players[0]} <span className="duo-amp">&amp;</span> {entry.players[1]}
                            </>
                          ) : (
                            entry.players[0]
                          )}
                        </span>

                        {isDuo ? (
                          <span className="mode-tag" data-mode="duo">
                            <Users size={11} strokeWidth={2.2} />
                            2P 拼机
                          </span>
                        ) : isSeeking ? (
                          <span className="mode-tag" data-mode="seeking">
                            <UserPlus size={11} strokeWidth={2.2} />
                            待拼机 · 缺1人
                          </span>
                        ) : (
                          <span className="mode-tag" data-mode="solo">
                            <User size={11} strokeWidth={2.2} />
                            1P 单刷
                          </span>
                        )}

                        {isNext && (
                          <span className="mode-tag" data-mode="calling">
                            {callingCab ? `待确认 · ${callingCab.label}` : targetCab ? `待确认上机 · ${targetCab.label}` : '下一组 · 等待空闲机位'}
                          </span>
                        )}

                        {isMine && (
                          <span className="mode-tag" data-mode="mine">
                            我的排卡
                          </span>
                        )}

                        {entry.deferredCount > 0 && (
                          <span className="mode-tag" data-mode="deferred">
                            曾暂离 {entry.deferredCount} 次
                          </span>
                        )}
                      </div>

                      <div className="pvc-meta-row tabular-nums">
                        {entry.remark && (
                          <span className="remark-ribbon-note">
                            <StickyNote size={12} strokeWidth={2} />
                            {entry.remark}
                          </span>
                        )}
                        <span className="pvc-wait-time">
                          <Clock size={12} />
                          {formatWaitMinutes(entry.createdAt)}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="pvc-card-actions">
                    {/* 1-tap pair join on any 待拼机 (缺1人) card */}
                    {isSeeking && game.supportsDuo && (
                      <button
                        type="button"
                        className="btn btn-seeking btn-sm"
                        disabled={busyEntryId !== null}
                        onClick={() => openJoinPair(entry.id)}
                        title={`加入与 ${entry.players[0]} 拼成双人组合`}
                      >
                        <UserPlus size={13} />
                        一键拼机
                      </button>
                    )}

                    {/* Convert explicit 1P 单刷 -> 单人拼机 (auto-pair in strict FIFO order) */}
                    {canManage && !isDuo && !isSeeking && game.supportsDuo && (
                      <button
                        type="button"
                        className="btn btn-seeking btn-sm"
                        disabled={busyEntryId !== null}
                        onClick={() => onConvertSoloToSeeking(entry.id)}
                        title="放弃单刷，改为单人拼机并按顺位自动组队（不会打乱队列顺序）"
                      >
                        <UserPlus size={13} />
                        改拼机
                      </button>
                    )}

                    {targetCab && (
                      <button
                        type="button"
                        className="btn btn-game btn-sm"
                        disabled={busyEntryId !== null}
                        onClick={() => void runEntryAction(entry.id, () => onSeatEntry(targetCab.id, entry.id))}
                        title={`确认 ${entry.players.join(' & ')} 已到场，在 ${targetCab.label} 上机并开始计时`}
                      >
                        <Check size={13} />
                        确认上机
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn btn-soft btn-sm"
                      disabled={busyEntryId !== null}
                      onClick={() => {
                        if (busyRef.current) return;
                        if (isDuo) {
                          setEditingId(null); setLeavingDuoId(null); setJoiningPairId(null);
                          setAwayChoiceId(awayChoiceId === entry.id ? null : entry.id);
                        } else void runEntryAction(entry.id, () => onDefer(entry.id, 'all'));
                      }}
                      aria-expanded={isDuo ? awayChoiceId === entry.id : undefined}
                      title="暂离者保留原顺位，手动回来前不再叫号；留下的人按原顺位自动拼机"
                    >
                      <SkipForward size={13} />
                      暂离
                    </button>

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          className="btn btn-soft btn-sm"
                          disabled={isHead || busyEntryId !== null}
                          onClick={() => onMove(entry.id, 'up')}
                          aria-label="上移一位"
                          title="上移一位"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft btn-sm"
                          disabled={isLast || busyEntryId !== null}
                          onClick={() => onMove(entry.id, 'down')}
                          aria-label="下移一位"
                          title="下移一位"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-soft btn-sm"
                          disabled={busyEntryId !== null}
                        onClick={() => beginEdit(entry)}
                          aria-label="编辑排卡"
                          title="编辑排卡"
                        >
                          <Edit3 size={13} />
                        </button>
                      </>
                    )}

                    {/* For 2P duo cards: open single-leave vs full-leave selector; for 1P: direct cancel */}
                    {canManage && isDuo && game.supportsDuo ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          if (busyRef.current) return;
                          setAwayChoiceId(null);
                          setJoiningPairId(null);
                          setLeavingDuoId(isLeavingDuo ? null : entry.id);
                        }}
                        title="支持单人退排（留下的玩家自动与待拼机玩家重组）或双人一起退排"
                      >
                        <UserMinus size={13} />
                        退排
                      </button>
                    ) : canManage ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={busyEntryId !== null}
                        onClick={() => onRemove(entry.id)}
                        aria-label={isAdmin ? '删除排卡' : '取消我的排卡'}
                        title={isAdmin ? '管理员移除排卡' : '取消自己的排卡'}
                      >
                        <Trash2 size={13} />
                        {isMine && !isAdmin ? '退排' : ''}
                      </button>
                    ) : null}
                  </div>
                )}

                {actionError?.entryId === entry.id && (
                  <div className="card-inline-drawer form-error-banner" role="alert">{actionError.text}</div>
                )}

                {awayChoiceId === entry.id && isDuo && <AwayPlayerChoices players={entry.players} busy={busyEntryId !== null} onCancel={() => setAwayChoiceId(null)} onSelect={(target) => void runEntryAction(entry.id, async () => {
                  await onDefer(entry.id, target);
                  setAwayChoiceId(null);
                })} />}

                {/* Inline Single-Player Leave Drawer for 2P Duo Cards */}
                {isLeavingDuo && isDuo && (
                  <div className="card-inline-drawer" role="region" aria-label="选择退排方式">
                    <span className="card-inline-drawer-hint">
                      {earlierSeekingEntry
                        ? `单人退排后，留下的玩家将自动补齐前方待拼机的「${earlierSeekingEntry.players[0]}」（单刷不受影响）`
                        : nextFillEntry
                          ? `单人退排后，将跳过单刷并自动拆分后方「${nextFillEntry.players.join(' & ')}」顺位补齐新 2P`
                          : '单人退排后，留下的玩家将保留本顺位并进入「待拼机」（单刷玩家不受影响）'}
                    </span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setLeavingDuoId(null);
                          onLeaveDuoPlayer(entry.id, 0);
                        }}
                      >
                        <UserMinus size={13} />
                        仅 {entry.players[0]} 退排
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setLeavingDuoId(null);
                          onLeaveDuoPlayer(entry.id, 1);
                        }}
                      >
                        <UserMinus size={13} />
                        仅 {entry.players[1]} 退排
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          setLeavingDuoId(null);
                          onRemove(entry.id);
                        }}
                      >
                        <Trash2 size={13} />
                        双人退排
                      </button>
                      <button
                        type="button"
                        className="btn btn-soft btn-sm"
                        onClick={() => setLeavingDuoId(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline 1-Tap Join Pair Drawer for 待拼机 Cards */}
                {isJoiningPair && isSeeking && (
                  <div className="card-inline-drawer" role="region" aria-label="加入拼机">
                    <span className="card-inline-drawer-hint">
                      输入你的昵称，直接与「{entry.players[0]}」在第 #{slotLabel} 位拼成 2P：
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <input
                        className="text-input"
                        style={{ width: '160px', minHeight: '44px', padding: '5px 10px' }}
                        value={joinPartnerName}
                        onChange={(e) => {
                          setJoinPartnerName(e.target.value);
                          if (joinError) setJoinError('');
                        }}
                        placeholder="你的昵称"
                        maxLength={20}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void runEntryAction(entry.id, () => submitJoinPair(entry.id));
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyEntryId !== null} onClick={() => void runEntryAction(entry.id, () => submitJoinPair(entry.id))}
                      >
                        <Check size={13} />
                        确认拼机
                      </button>
                      <button
                        type="button"
                        className="btn btn-soft btn-sm"
                        onClick={() => setJoiningPairId(null)}
                      >
                        取消
                      </button>
                    </div>
                    {joinError && (
                      <div className="form-error-banner" style={{ width: '100%' }}>
                        {joinError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {awayEntries.length > 0 && (
        <div className="rail-away-section">
          <h3 className="rail-away-heading">暂离名单 · 手动回来前不叫号</h3>
          <div className="acrylic-rail-channel" role="list" aria-label="暂离玩家">
            {awayEntries.map((entry) => {
              const hasTokens = entry.playerClientTokens?.some(Boolean);
              const isMine = hasTokens ? Boolean(clientToken && entry.playerClientTokens?.includes(clientToken)) : Boolean(clientToken && entry.clientToken === clientToken);
              const canResume = isAdmin || isMine || Boolean(rememberedNickname && entry.players.includes(rememberedNickname));
              return (
                <div key={entry.id} role="listitem" className="pvc-queue-card" data-away="true" data-mine={isMine} aria-busy={busyEntryId === entry.id}>
                  <div className="pvc-card-stub tabular-nums"><span className="pvc-slot-num">#{String(entry.position).padStart(2, '0')}</span><span className="pvc-slot-tag">AWAY</span></div>
                  <div className="pvc-card-body">
                    <span className="pvc-player-name">{entry.players.join(' & ')}</span>
                    <span className="mode-tag" data-mode="away">暂离 · 不叫号 · 保留原顺位</span>
                    {entry.remark && <span className="remark-ribbon-note"><StickyNote size={12} />{entry.remark}</span>}
                  </div>
                  <div className="pvc-card-actions">
                    {canResume ? <button type="button" className="btn btn-soft btn-sm" disabled={busyEntryId !== null} onClick={() => void runEntryAction(entry.id, () => onResume(entry.id))} title="恢复原顺位，不抢占已呼叫或游玩机位"><Check size={13} />我回来了</button>
                      : <span className="card-inline-drawer-hint">仅本人或管理员可恢复排卡</span>}
                  </div>
                  {actionError?.entryId === entry.id && <div className="card-inline-drawer form-error-banner" role="alert">{actionError.text}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
