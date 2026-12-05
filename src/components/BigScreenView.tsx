import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Clock,
  Maximize2,
  Minimize2,
  QrCode,
  StickyNote,
  Users,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AnnouncementEvent,
  ArcadeSnapshot,
  SyncStatus,
} from '../types/queue';
import { getGameCabinets, getGameQueue } from '../lib/queueEngine';
import { announceCallout, playTestAnnouncement, unlockAudio } from '../lib/speech';
import { GameEmblem } from './GameEmblem';

interface BigScreenViewProps {
  snapshot: ArcadeSnapshot;
  syncStatus: SyncStatus;
  isDemoData: boolean;
  latestAnnouncement: AnnouncementEvent | null;
  onDismissAnnouncement: () => void;
  onExit: () => void;
  onOpenQr: () => void;
}

function formatTvElapsed(startedAt: string | null, nowMs: number): string {
  if (!startedAt) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAt).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const BigScreenView: React.FC<BigScreenViewProps> = ({
  snapshot,
  syncStatus,
  isDemoData,
  latestAnnouncement,
  onDismissAnnouncement,
  onExit,
  onOpenQr,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [voiceEnabled, setVoiceEnabled] = useState(snapshot.settings.voiceEnabledByDefault);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Live clock + live cabinet timers (1s cadence)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!latestAnnouncement || !voiceEnabled) return;
    void announceCallout(latestAnnouncement, { playChime: true, speakVoice: true });
    const timer = window.setTimeout(() => {
      onDismissAnnouncement();
    }, 14000);
    return () => window.clearTimeout(timer);
  }, [latestAnnouncement, voiceEnabled, onDismissAnnouncement]);

  const handleUnlockAudio = async () => {
    await unlockAudio();
    setAudioUnlocked(true);
    setVoiceEnabled(true);
    await playTestAnnouncement();
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may block fullscreen if unsupported
    }
  };

  const clockText = new Date(nowMs).toLocaleTimeString('zh-CN', { hour12: false });
  const sortedGames = [...snapshot.games].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div
      className="tv-board-shell"
      onClick={() => {
        if (!audioUnlocked) {
          void unlockAudio().then(() => setAudioUnlocked(true));
        }
      }}
    >
      {/* Single Compact Station Header (Audio Unlock Folded Inline — No Stacked Banner Clutter) */}
      <header className="tv-topbar">
        <div className="tv-title-wrap">
          <div
            className="brand-mark"
            style={{ background: '#f3c424', color: '#121213', width: '40px', height: '40px' }}
          >
            <GameEmblem type="maimai" size={23} />
          </div>
          <div>
            <h1
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: '1.35rem',
                fontWeight: 700,
                lineHeight: 1.15,
              }}
            >
              {snapshot.settings.roomName} · 实时叫号看板
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--tv-ink-secondary)', marginTop: '3px' }}>
              <span>
                {syncStatus.mode === 'supabase'
                  ? syncStatus.state === 'connected'
                    ? 'Supabase 云端实时同步中'
                    : '云端同步连接中...'
                  : '本机同屏实时模式'}
              </span>
              {isDemoData && (
                <span
                  style={{
                    padding: '1px 7px',
                    borderRadius: '999px',
                    background: 'rgba(243, 196, 36, 0.18)',
                    color: '#f3c424',
                    fontWeight: 700,
                  }}
                >
                  演示数据
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="tv-controls">
          <span className="tv-clock tabular-nums" aria-label="当前时间">
            {clockText}
          </span>

          {voiceEnabled && !audioUnlocked ? (
            <button
              type="button"
              className="tv-btn"
              data-unlock-prompt="true"
              onClick={(e) => {
                e.stopPropagation();
                void handleUnlockAudio();
              }}
              title="点击激活浏览器到号语音播报与电子提示音"
            >
              <Volume2 size={16} />
              开启语音播报
            </button>
          ) : (
            <button
              type="button"
              className="tv-btn"
              data-active={voiceEnabled}
              onClick={(e) => {
                e.stopPropagation();
                const next = !voiceEnabled;
                setVoiceEnabled(next);
                if (next) {
                  void unlockAudio().then(() => setAudioUnlocked(true));
                }
              }}
            >
              {voiceEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
              {voiceEnabled ? '语音播报已开' : '已静音'}
            </button>
          )}

          <button
            type="button"
            className="tv-btn"
            onClick={(e) => {
              e.stopPropagation();
              void handleUnlockAudio();
            }}
          >
            <BellRing size={15} />
            测试叫号
          </button>

          <button
            type="button"
            className="tv-btn"
            onClick={(e) => {
              e.stopPropagation();
              onOpenQr();
            }}
          >
            <QrCode size={15} />
            扫码排卡
          </button>

          <button
            type="button"
            className="tv-btn"
            onClick={(e) => {
              e.stopPropagation();
              void toggleFullscreen();
            }}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {isFullscreen ? '退出全屏' : '全屏'}
          </button>

          <button
            type="button"
            className="tv-btn"
            onClick={(e) => {
              e.stopPropagation();
              onExit();
            }}
          >
            <ArrowLeft size={15} />
            返回排卡页
          </button>
        </div>
      </header>

      {latestAnnouncement && (
        <div className="tv-callout-ribbon" role="status" aria-live="assertive">
          <div className="tv-callout-main">
            <BellRing size={24} strokeWidth={2.3} />
            <span>
              请 {latestAnnouncement.players.join(' & ')} 前往「{latestAnnouncement.gameName} ·{' '}
              {latestAnnouncement.cabinetLabel}」上机游玩！
            </span>
            {latestAnnouncement.remark && (
              <span
                style={{
                  fontSize: '0.95rem',
                  padding: '2px 10px',
                  borderRadius: '999px',
                  background: 'rgba(18, 18, 19, 0.14)',
                }}
              >
                备注：{latestAnnouncement.remark}
              </span>
            )}
          </div>
          <button
            type="button"
            className="tv-btn"
            style={{ background: '#121213', color: '#ffffff', borderColor: 'transparent' }}
            onClick={(e) => {
              e.stopPropagation();
              onDismissAnnouncement();
            }}
          >
            知道了
          </button>
        </div>
      )}

      <main className="tv-board-grid">
        {sortedGames.map((game) => {
          const cabs = getGameCabinets(snapshot, game.id);
          const queue = getGameQueue(snapshot, game.id);
          const isMulti = cabs.length > 1;
          const accentStyle = { '--game-accent': game.accentColor } as React.CSSProperties;

          return (
            <section
              key={game.id}
              className="tv-game-panel"
              data-multi={isMulti}
              style={accentStyle}
              aria-label={`${game.name} 大屏状态`}
            >
              <div className="tv-game-head">
                <div className="tv-game-title">
                  <span
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '9px',
                      background: game.accentColor,
                      color: '#ffffff',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <GameEmblem type={game.iconType} size={21} />
                  </span>
                  <span>{game.name}</span>
                </div>
                <span
                  className="tabular-nums"
                  style={{
                    padding: '4px 12px',
                    borderRadius: '999px',
                    background: 'rgba(255,255,255,0.08)',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    color: '#e5e5e7',
                  }}
                >
                  {queue.length} 组排队中
                </span>
              </div>

              {/* Un-nested hairline-divided body */}
              <div className={isMulti ? 'tv-multi-body' : undefined}>
                <div className="tv-cab-columns">
                  {cabs.map((cab) => (
                    <div key={cab.id} className="tv-cab-cell">
                      <div className="tv-cab-label-row">
                        <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem', color: '#e5e5e7' }}>
                          {cab.label}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {cab.status === 'playing' && cab.startedAt && (
                            <span
                              className="tabular-nums"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontFamily: 'var(--font-mono)',
                                fontSize: '0.85rem',
                                color: 'var(--tv-ink-secondary)',
                              }}
                            >
                              <Clock size={13} />
                              {formatTvElapsed(cab.startedAt, nowMs)}
                            </span>
                          )}
                          <span
                            style={{
                              padding: '2px 9px',
                              borderRadius: '999px',
                              fontSize: '12px',
                              fontWeight: 700,
                              background:
                                cab.status === 'playing'
                                  ? 'rgba(16, 158, 104, 0.22)'
                                  : 'rgba(255, 255, 255, 0.08)',
                              color: cab.status === 'playing' ? '#5ef2b6' : '#a8a8ad',
                            }}
                          >
                            {cab.status === 'playing' ? '游玩中' : '空闲可上机'}
                          </span>
                        </div>
                      </div>

                      {cab.status === 'playing' ? (
                        <>
                          <div className="tv-player-big">
                            {cab.currentPlayers.join(' & ')}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '3px 9px',
                                borderRadius: '999px',
                                fontSize: '13px',
                                fontWeight: 700,
                                background:
                                  cab.currentPlayMode === 'duo'
                                    ? 'rgba(232, 77, 107, 0.22)'
                                    : 'rgba(243, 196, 36, 0.18)',
                                color: cab.currentPlayMode === 'duo' ? '#ff9db0' : '#ffe078',
                              }}
                            >
                              {cab.currentPlayMode === 'duo' ? <Users size={13} /> : <User size={13} />}
                              {cab.currentPlayMode === 'duo' ? '2P 双人' : '1P 单人'}
                            </span>
                            {cab.currentRemark && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  fontSize: '0.95rem',
                                  color: '#ffe078',
                                  fontWeight: 600,
                                }}
                              >
                                <StickyNote size={14} />
                                {cab.currentRemark}
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <div
                          style={{
                            fontFamily: 'var(--font-display)',
                            fontSize: '1.5rem',
                            fontWeight: 600,
                            color: 'var(--tv-ink-muted)',
                            padding: '8px 0',
                          }}
                        >
                          {queue[0] ? `请 ${queue[0].players.join(' & ')} 上机` : '空闲待机'}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="tv-queue-column">
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      color: 'var(--tv-ink-secondary)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      marginBottom: '4px',
                    }}
                  >
                    <span>{isMulti ? '共享下一组顺位' : '后续等待顺位'}</span>
                    {queue.length > 4 && <span>还有 +{queue.length - 4} 组</span>}
                  </div>

                  {queue.length === 0 ? (
                    <div style={{ color: 'var(--tv-ink-muted)', fontSize: '0.95rem', padding: '6px 0' }}>
                      暂无排队，扫码即可直接排卡
                    </div>
                  ) : (
                    queue.slice(0, 4).map((entry, idx) => (
                      <div key={entry.id} className="tv-queue-list-row" data-next={idx === 0}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <span className="tv-queue-pos tabular-nums">
                            {idx === 0 ? 'NEXT' : `#${String(idx + 1).padStart(2, '0')}`}
                          </span>
                          <span className="tv-queue-name">
                            {entry.players.join(' & ')}
                          </span>
                          {entry.remark && (
                            <span
                              style={{
                                fontSize: '12px',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                background: 'rgba(243, 196, 36, 0.16)',
                                color: '#ffe078',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                maxWidth: '180px',
                              }}
                            >
                              {entry.remark}
                            </span>
                          )}
                        </div>
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            color:
                              entry.playMode === 'duo'
                                ? '#ff9db0'
                                : entry.seekingPair
                                  ? '#5eead4'
                                  : 'var(--tv-ink-secondary)',
                            flexShrink: 0,
                          }}
                        >
                          {entry.playMode === 'duo' ? '2P' : entry.seekingPair ? '缺1人' : '1P'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
};
