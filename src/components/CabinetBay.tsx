import React, { useEffect, useRef, useState } from 'react';
import { BellRing, CheckCircle2, Play, RotateCcw, ShieldAlert, SkipForward, StickyNote, Users, User } from 'lucide-react';
import type { CabinetState, GameConfig, QueueEntry } from '../types/queue';
import { GameEmblem } from './GameEmblem';
import { canFinishCabinet, canFinishCabinetPlayer, isAwayEntry } from '../lib/queueEngine';

type AwayTarget = 0 | 1 | 'all';

interface CabinetBayProps {
  game: GameConfig;
  cabinet: CabinetState;
  nextEntry: QueueEntry | undefined;
  isAdmin: boolean;
  clientToken: string;
  rememberedNickname: string;
  onCallNext: (cabinetId: string) => Promise<unknown>;
  onConfirm: (cabinetId: string, entryId: string) => Promise<unknown>;
  onDefer: (entryId: string, target?: AwayTarget) => Promise<unknown>;
  onFinishPlayer: (cabinetId: string, playerIndex: 0 | 1) => Promise<unknown>;
  onFinish: (cabinetId: string) => Promise<unknown>;
  onFinishAndRequeue: (cabinetId: string) => Promise<unknown>;
}

export function AwayPlayerChoices({ players, busy, onSelect, onCancel }: {
  players: string[];
  busy: boolean;
  onSelect: (target: AwayTarget) => void;
  onCancel: () => void;
}) {
  return (
    <div className="card-inline-drawer away-player-choices" role="region" aria-label="选择暂离玩家">
      <p className="card-inline-drawer-hint">暂离者保留原顺位，点击「我回来了」前不叫号；留下的人可继续按原顺位拼机。</p>
      <div className="away-choice-actions">
        {players.slice(0, 2).map((name, index) => (
          <button key={index} type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => onSelect(index as 0 | 1)}>
            <SkipForward size={13} />仅 {name} 暂离
          </button>
        ))}
        <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => onSelect('all')}>两人一起暂离</button>
        <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={onCancel}>取消</button>
      </div>
    </div>
  );
}

function formatElapsed(startedAt: string | null, nowMs: number): string {
  if (!startedAt) return '待机中';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAt).getTime()) / 1000));
  return `已上机 ${String(Math.floor(diffSec / 60)).padStart(2, '0')}:${String(diffSec % 60).padStart(2, '0')}`;
}

export const CabinetBay: React.FC<CabinetBayProps> = ({
  game, cabinet, nextEntry, isAdmin, clientToken, rememberedNickname,
  onCallNext, onConfirm, onDefer, onFinishPlayer, onFinish, onFinishAndRequeue,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [awayChoiceId, setAwayChoiceId] = useState<string | null>(null);
  const busyRef = useRef(false);
  useEffect(() => {
    if (cabinet.status !== 'playing') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [cabinet.status]);

  const runAction = async (action: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    try { await action(); }
    catch { setActionError('操作未完成，请检查当前状态后重试。'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const actor = { clientToken, nickname: rememberedNickname, isAdmin };
  const isPlaying = cabinet.status === 'playing';
  const canRequeue = canFinishCabinet(cabinet, actor);
  const finishablePlayers = cabinet.currentPlayers.map((name, index) => ({ name, index: index as 0 | 1 }))
    .filter(({ index }) => canFinishCabinetPlayer(cabinet, index, actor));
  const isCalling = cabinet.status === 'calling';
  const isDuo = cabinet.currentPlayers.length >= 2;
  const callingEntry = isCalling && nextEntry?.id === cabinet.currentEntryId && !isAwayEntry(nextEntry) ? nextEntry : undefined;
  const accentStyle = { '--game-accent': game.accentColor } as React.CSSProperties;

  return (
    <article className="cabinet-dock" data-status={cabinet.status} style={accentStyle} aria-label={`${game.name} ${cabinet.label}`} aria-busy={busy}>
      <div className="cabinet-dock-head">
        <div className="cabinet-id-group">
          <div className="cabinet-emblem-shell"><GameEmblem type={game.iconType} size={20} /></div>
          <div>
            <div className="cabinet-label">{cabinet.label}</div>
            <div className="cabinet-timer tabular-nums">
              {isPlaying ? formatElapsed(cabinet.startedAt, nowMs) : isCalling ? '确认后才开始计时' : '空闲 · 等待呼叫下一组'}
            </div>
          </div>
        </div>
        <span className="status-chip" data-tone={isPlaying ? 'live' : isCalling ? 'calling' : 'idle'}>
          {isPlaying && <span className="live-pulse" aria-hidden="true" />}
          {isPlaying ? '游玩中' : isCalling ? 'NEXT · 待确认' : '空闲'}
        </span>
      </div>
      <div key={cabinet.currentEntryId ?? 'idle'} className="cabinet-player-stage">
        {isPlaying || isCalling ? (
          <>
            <div className="player-names-display">
              {isDuo ? (
                <><span>{cabinet.currentPlayers[0]}</span><span className="duo-amp">&amp;</span><span>{cabinet.currentPlayers[1]}</span></>
              ) : <span>{cabinet.currentPlayers[0] ?? '未知玩家'}</span>}
            </div>
            <div className="cabinet-stage-meta">
              <span className="mode-tag" data-mode={isDuo ? 'duo' : 'solo'}>
                {isDuo ? <Users size={12} /> : <User size={12} />}
                {isDuo ? '2P 双人拼机' : callingEntry?.seekingPair ? '1P 待拼机' : '1P 单人游玩'}
              </span>
              {cabinet.currentRemark && <span className="remark-ribbon-note"><StickyNote size={12} />{cabinet.currentRemark}</span>}
            </div>
            {isCalling && <p className="next-confirm-hint">人在机台旁？请确认上机；暂离者保留顺位，手动回来前不叫号。</p>}
            {isPlaying && isDuo && <p className="next-confirm-hint">回到队尾会两人一起续排，一人点击即可；个人下机则不再排队，搭档继续游玩。</p>}
          </>
        ) : (
          <div className="cabinet-empty-well">
            {nextEntry && !isAwayEntry(nextEntry) ? (
              <>
                <span className="cabinet-next-name">下一组准备：{nextEntry.players.join(' & ')}</span>
                {nextEntry.remark && <span className="remark-ribbon-note"><StickyNote size={12} />{nextEntry.remark}</span>}
              </>
            ) : <span>暂无可呼叫玩家，排卡或从暂离名单回来后再确认上机</span>}
          </div>
        )}
      </div>
      {actionError && <p className="cabinet-action-error" role="alert">{actionError}</p>}
      <div className={isPlaying ? 'cabinet-actions cabinet-finish-actions' : 'cabinet-actions'}>
        {isPlaying ? (
          <>
            {canRequeue && <button type="button" className="btn btn-game cabinet-requeue-action" disabled={busy} onClick={() => void runAction(() => onFinishAndRequeue(cabinet.id))} title={isDuo ? '结束当前两人的游玩，保持组合回到队尾；两人中任一人点击即可' : '结束当前玩家的游玩，并回到队尾继续排队'}>
              <RotateCcw size={15} />结束并回到队尾
            </button>}
            {finishablePlayers.length > 0 && <div className="cabinet-player-finish-row" data-count={finishablePlayers.length} role="group" aria-label="个人下机，不再排队">
              {finishablePlayers.map(({ name, index }) => (
                <button key={index} type="button" className="btn btn-soft" disabled={busy} onClick={() => void runAction(() => onFinishPlayer(cabinet.id, index))} title={`${name} 下机不再排队${isDuo ? '；搭档继续原计时' : '；空出机位'}`}>
                  <CheckCircle2 size={15} />{name} 下机不再排队
                </button>
              ))}
            </div>}
            {isAdmin && <button type="button" className="btn btn-soft" disabled={busy} onClick={() => void runAction(() => onFinish(cabinet.id))} title="管理员强制结束当前整组游玩">
              <ShieldAlert size={15} />强制整组下机
            </button>}
            {!canRequeue && finishablePlayers.length === 0 && <p className="next-confirm-hint">仅上机玩家本人或管理员可结束本轮游玩。</p>}
          </>
        ) : callingEntry ? (
          <>
            <button type="button" className="btn btn-game" disabled={busy} onClick={() => void runAction(() => onConfirm(cabinet.id, callingEntry.id))} title={`确认 ${callingEntry.players.join(' & ')} 在 ${cabinet.label} 上机并开始计时`}>
              <CheckCircle2 size={15} />确认上机
            </button>
            <button type="button" className="btn btn-soft" disabled={busy} onClick={() => {
              if (busyRef.current) return;
              if (callingEntry.players.length >= 2) setAwayChoiceId(awayChoiceId === callingEntry.id ? null : callingEntry.id);
              else void runAction(() => onDefer(callingEntry.id, 'all'));
            }} title="暂离后保留原顺位，手动回来前不再叫号" aria-expanded={callingEntry.players.length >= 2 ? awayChoiceId === callingEntry.id : undefined}>
              <SkipForward size={15} />暂离
            </button>
            {awayChoiceId === callingEntry.id && callingEntry.players.length >= 2 && <AwayPlayerChoices players={callingEntry.players} busy={busy} onCancel={() => setAwayChoiceId(null)} onSelect={(target) => void runAction(async () => {
              await onDefer(callingEntry.id, target);
              setAwayChoiceId(null);
            })} />}
          </>
        ) : (
          <button type="button" className="btn btn-game" disabled={busy || !nextEntry || isAwayEntry(nextEntry)} onClick={() => void runAction(() => onCallNext(cabinet.id))}>
            {nextEntry && !isAwayEntry(nextEntry) ? <BellRing size={15} /> : <Play size={15} />}{nextEntry && !isAwayEntry(nextEntry) ? '呼叫下一组待确认' : '等待可上机玩家'}
          </button>
        )}
      </div>
    </article>
  );
};
