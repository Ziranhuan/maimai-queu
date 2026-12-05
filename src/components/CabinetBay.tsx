import React, { useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Play, RotateCcw, ShieldAlert, StickyNote, Users, User } from 'lucide-react';
import type { CabinetState, GameConfig, QueueEntry } from '../types/queue';
import { GameEmblem } from './GameEmblem';

interface CabinetBayProps {
  game: GameConfig;
  cabinet: CabinetState;
  nextEntry: QueueEntry | undefined;
  isAdmin: boolean;
  onCallNext: (cabinetId: string) => void;
  onFinish: (cabinetId: string) => void;
  onFinishAndRequeue: (cabinetId: string) => void;
}

function formatElapsed(startedAt: string | null, nowMs: number): string {
  if (!startedAt) return '待机中';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAt).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `已上机 ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const CabinetBay: React.FC<CabinetBayProps> = ({
  game,
  cabinet,
  nextEntry,
  isAdmin,
  onCallNext,
  onFinish,
  onFinishAndRequeue,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (cabinet.status !== 'playing') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [cabinet.status]);

  const isPlaying = cabinet.status === 'playing';
  const accentStyle = { '--game-accent': game.accentColor } as React.CSSProperties;

  return (
    <article
      className="cabinet-dock"
      data-status={cabinet.status}
      style={accentStyle}
      aria-label={`${game.name} ${cabinet.label}`}
    >
      <div className="cabinet-dock-head">
        <div className="cabinet-id-group">
          <div className="cabinet-emblem-shell">
            <GameEmblem type={game.iconType} size={20} />
          </div>
          <div>
            <div className="cabinet-label">{cabinet.label}</div>
            <div className="cabinet-timer tabular-nums">
              {isPlaying ? formatElapsed(cabinet.startedAt, nowMs) : '空闲可立即上机'}
            </div>
          </div>
        </div>

        <span className="status-chip" data-tone={isPlaying ? 'live' : 'idle'}>
          {isPlaying && <span className="live-pulse" aria-hidden="true" />}
          {isPlaying ? '游玩中' : '空闲'}
        </span>
      </div>

      {/* Dominant active-player display stage (un-nested, zero floating clutter) */}
      <div
        key={cabinet.currentEntryId ?? 'idle'}
        className="cabinet-player-stage"
      >
        {isPlaying ? (
          <>
            <div className="player-names-display">
              {cabinet.currentPlayers.length >= 2 ? (
                <>
                  <span>{cabinet.currentPlayers[0]}</span>
                  <span className="duo-amp">&amp;</span>
                  <span>{cabinet.currentPlayers[1]}</span>
                </>
              ) : (
                <span>{cabinet.currentPlayers[0] ?? '未知玩家'}</span>
              )}
            </div>

            <div className="cabinet-stage-meta">
              {cabinet.currentPlayMode === 'duo' ? (
                <span className="mode-tag" data-mode="duo">
                  <Users size={12} strokeWidth={2.2} />
                  2P 双人拼机
                </span>
              ) : (
                <span className="mode-tag" data-mode="solo">
                  <User size={12} strokeWidth={2.2} />
                  1P 单人游玩
                </span>
              )}

              {cabinet.currentRemark && (
                <span className="remark-ribbon-note">
                  <StickyNote size={12} strokeWidth={2} />
                  {cabinet.currentRemark}
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="cabinet-empty-well">
            {nextEntry ? (
              <>
                <span style={{ color: 'var(--ink-primary)', fontWeight: 700, fontSize: 'var(--text-md)' }}>
                  下一组准备：{nextEntry.players.join(' & ')}
                </span>
                {nextEntry.remark && (
                  <span className="remark-ribbon-note" style={{ alignSelf: 'flex-start' }}>
                    <StickyNote size={12} />
                    {nextEntry.remark}
                  </span>
                )}
              </>
            ) : (
              <span>当前队列为空，排卡后可直接上机</span>
            )}
          </div>
        )}
      </div>

      <div className="cabinet-actions">
        {isPlaying ? (
          <>
            <button
              type="button"
              className="btn btn-game-tint"
              onClick={() => onFinishAndRequeue(cabinet.id)}
              title="结束当前游玩，并自动排回队尾继续下一轮"
            >
              <RotateCcw size={15} strokeWidth={2} />
              打完并一键续排
            </button>
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => onFinish(cabinet.id)}
              title={isAdmin ? '管理员强制切人 / 结束本局' : '结束游玩并空出机位'}
            >
              {isAdmin ? <ShieldAlert size={15} strokeWidth={2} /> : <CheckCircle2 size={15} strokeWidth={2} />}
              {isAdmin ? '强制下机' : '结束下机'}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-game"
            disabled={!nextEntry}
            onClick={() => onCallNext(cabinet.id)}
          >
            {nextEntry ? <BellRing size={15} strokeWidth={2} /> : <Play size={15} strokeWidth={2} />}
            {nextEntry ? `呼叫下一组上 ${cabinet.label}` : '等待玩家排卡'}
          </button>
        )}
      </div>
    </article>
  );
};
