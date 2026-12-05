import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { getGameCabinets, getAvailableGameQueue, getAwayGameQueue, getNextCabinetEntry } from '../lib/queueEngine';
import { announceCallout, playTestAnnouncement } from '../lib/speech';
import type { AnnouncementPlaybackResult as PlaybackResult } from '../lib/speech';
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

type AudioFeedback = { tone: 'info' | 'success' | 'error'; text: string };

function voiceFailureMessage(result: PlaybackResult): string {
  const prefix = result.chime ? '提示音已播放，但中文语音未成功，语音仍未开启。' : '中文语音未能播放，语音仍未开启。';
  switch (result.voiceError) {
    case 'unsupported':
      return '此浏览器不支持语音播报。请用系统 Safari 或 Chrome 打开，并在系统设置中启用中文语音（TTS），再点击测试。';
    case 'not-allowed':
      return `${prefix}请直接点击「测试叫号」重试；若仍受浏览器限制，请用系统 Safari 或 Chrome 打开。`;
    case 'voice-unavailable':
      return `${prefix}请在系统设置中安装或启用中文语音（TTS），然后再次测试。`;
    case 'timeout':
      return `${prefix}语音响应超时，请检查设备媒体音量和系统中文语音（TTS），再点击测试重试。`;
    default:
      return `${prefix}请检查媒体音量和系统中文语音（TTS），或用系统 Safari / Chrome 打开后再次测试。`;
  }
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
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioFeedback, setAudioFeedback] = useState<AudioFeedback>({
    tone: 'info', text: '本页尚未开启语音。点击开启或测试叫号，中文语音成功后才会自动播报。',
  });
  const pendingAudioRef = useRef(0);
  const mountedRef = useRef(true);
  const seenAnnouncementRef = useRef<string | null>(latestAnnouncement?.id ?? null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isVoiceActive = voiceEnabled && audioUnlocked;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const observePlayback = useCallback((playback: Promise<PlaybackResult>, isTest: boolean) => {
    pendingAudioRef.current += 1;
    setAudioBusy(true);
    const handleResult = (result: PlaybackResult) => {
      if (!mountedRef.current) return;
      if (!result.voice) {
        setAudioUnlocked(false);
        setVoiceEnabled(false);
        setAudioFeedback({ tone: 'error', text: voiceFailureMessage(result) });
        return;
      }
      setAudioUnlocked(true);
      setVoiceEnabled(true);
      if (isTest || !result.chime) {
        setAudioFeedback({
          tone: 'success',
          text: result.chime
            ? '中文语音测试成功，已开启自动叫号播报。'
            : '中文语音播放成功，已开启自动播报；提示音未播放，可检查设备媒体音量。',
        });
      }
    };
    void playback.then(handleResult, () => handleResult({ voice: false, chime: false, voiceError: 'failed' })).finally(() => {
      pendingAudioRef.current = Math.max(0, pendingAudioRef.current - 1);
      if (mountedRef.current) setAudioBusy(pendingAudioRef.current > 0);
    });
  }, []);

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
    if (!latestAnnouncement || seenAnnouncementRef.current === latestAnnouncement.id) return;
    // Consume visual events even while muted. Enabling audio must not replay an old callout.
    seenAnnouncementRef.current = latestAnnouncement.id;
    if (!isVoiceActive) return;
    observePlayback(announceCallout(latestAnnouncement, { playChime: true, speakVoice: true }), false);
  }, [latestAnnouncement, isVoiceActive, observePlayback]);

  useEffect(() => {
    if (!latestAnnouncement) return;
    const timer = window.setTimeout(onDismissAnnouncement, 14000);
    return () => window.clearTimeout(timer);
  }, [latestAnnouncement, onDismissAnnouncement]);

  const handleTestAudio = () => {
    if (pendingAudioRef.current > 0) return;
    if (latestAnnouncement) seenAnnouncementRef.current = latestAnnouncement.id;
    setAudioFeedback({ tone: 'info', text: '正在播放中文语音测试，请稍候；只有语音成功才会开启自动播报。' });
    try {
      // SpeechSynthesis must be called synchronously within this click, before any await.
      const playback = playTestAnnouncement();
      observePlayback(playback, true);
    } catch {
      observePlayback(Promise.resolve({ voice: false, chime: false, voiceError: 'failed' }), true);
    }
  };

  const handleToggleVoice = () => {
    if (pendingAudioRef.current > 0) return;
    if (!isVoiceActive) {
      handleTestAudio();
      return;
    }
    setVoiceEnabled(false);
    setAudioUnlocked(false);
    setAudioFeedback({ tone: 'info', text: '语音播报已关闭。点击开启或测试叫号，可重新验证中文语音。' });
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
    <div className="tv-board-shell">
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

          <button
            type="button"
            className="tv-btn"
            data-active={isVoiceActive}
            data-unlock-prompt={!isVoiceActive}
            aria-pressed={isVoiceActive}
            aria-describedby="tv-audio-status"
            disabled={audioBusy}
            onClick={handleToggleVoice}
            title={isVoiceActive ? '点击关闭自动语音播报' : '播放中文语音测试，成功后开启自动播报'}
          >
            {isVoiceActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
            {audioBusy ? '语音处理中…' : isVoiceActive ? '语音播报已开' : '开启语音播报'}
          </button>

          <button
            type="button"
            className="tv-btn"
            disabled={audioBusy}
            aria-describedby="tv-audio-status"
            onClick={handleTestAudio}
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
        <p id="tv-audio-status" className="tv-audio-status" data-tone={audioFeedback.tone} role="status" aria-live="polite">
          {audioFeedback.text}
        </p>
      </header>

      {latestAnnouncement && (
        <div className="tv-callout-ribbon" data-phase={latestAnnouncement.phase ?? 'playing'} role="status" aria-live="assertive">
          <div className="tv-callout-main">
            <BellRing size={24} strokeWidth={2.3} />
            <span>
              {latestAnnouncement.phase === 'calling'
                ? `NEXT · 待确认：请 ${latestAnnouncement.players.join(' & ')} 前往「${latestAnnouncement.gameName} · ${latestAnnouncement.cabinetLabel}」，到场后确认上机。`
                : `${latestAnnouncement.players.join(' & ')} 已确认在「${latestAnnouncement.gameName} · ${latestAnnouncement.cabinetLabel}」上机游玩。`}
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
          const queue = getAvailableGameQueue(snapshot, game.id);
          const away = getAwayGameQueue(snapshot, game.id);
          const awayCount = away.reduce((total, entry) => total + entry.players.length, 0);
          const firstIdleCabId = cabs.find((cab) => cab.status === 'idle')?.id;
          const boundEntryIds = new Set(cabs.filter((cab) => cab.status !== 'idle').map((cab) => cab.currentEntryId));
          const firstUnboundEntryId = queue.find((entry) => !boundEntryIds.has(entry.id))?.id;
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
                  {queue.length} 组等待{awayCount > 0 ? ` · ${awayCount} 人暂离` : ''}
                </span>
              </div>

              {/* Un-nested hairline-divided body */}
              <div className={isMulti ? 'tv-multi-body' : undefined}>
                <div className="tv-cab-columns">
                  {cabs.map((cab) => {
                    const nextEntry = getNextCabinetEntry(snapshot, cab.id);
                    const previewEntry = cab.status === 'idle' && cab.id === firstIdleCabId ? nextEntry : undefined;
                    return (
                    <div key={cab.id} className="tv-cab-cell" data-status={cab.status}>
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
                          <span className="tv-cab-status" data-status={cab.status}>
                            {cab.status === 'playing' ? '游玩中' : cab.status === 'calling' ? 'NEXT · 待确认' : '空闲'}
                          </span>
                        </div>
                      </div>

                      {cab.status === 'playing' || cab.status === 'calling' ? (
                        <>
                          <div className="tv-player-big">
                            {(cab.currentPlayers.length ? cab.currentPlayers : nextEntry?.players ?? []).join(' & ') || '等待玩家确认'}
                          </div>
                          {cab.status === 'calling' && <p className="tv-next-hint">请到机台旁确认上机，确认后开始计时。</p>}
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
                                  cab.currentPlayers.length >= 2
                                    ? 'rgba(232, 77, 107, 0.22)'
                                    : 'rgba(243, 196, 36, 0.18)',
                                color: cab.currentPlayers.length >= 2 ? '#ff9db0' : '#ffe078',
                              }}
                            >
                              {cab.currentPlayers.length >= 2 ? <Users size={13} /> : <User size={13} />}
                              {cab.currentPlayers.length >= 2 ? '2P 双人' : '1P 单人'}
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
                          {previewEntry ? `下一组准备：${previewEntry.players.join(' & ')}` : '空闲待机'}
                        </div>
                      )}
                    </div>
                    );
                  })}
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
                      {awayCount > 0 ? '当前玩家全部暂离，手动回来前不叫号' : '暂无排队，扫码即可直接排卡'}
                    </div>
                  ) : (
                    queue.slice(0, 4).map((entry, idx) => {
                      const callingCab = cabs.find((cab) => cab.status === 'calling' && cab.currentEntryId === entry.id);
                      const isNext = Boolean(callingCab) || (Boolean(firstIdleCabId) && entry.id === firstUnboundEntryId);
                      return (
                      <div key={entry.id} className="tv-queue-list-row" data-next={isNext}>
                        <div className="tv-queue-person">
                          <span className="tv-queue-pos tabular-nums">
                            {isNext ? 'NEXT' : `#${String(idx + 1).padStart(2, '0')}`}
                          </span>
                          <span className="tv-queue-name">
                            {entry.players.join(' & ')}
                          </span>
                          {isNext && (
                            <span className="tv-queue-binding">待确认 · {callingCab?.label ?? cabs.find((cab) => cab.id === firstIdleCabId)?.label}</span>
                          )}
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
                          {entry.players.length >= 2 ? '2P' : entry.seekingPair ? '缺1人' : '1P'}
                        </span>
                      </div>
                      );
                    })
                  )}
                  {awayCount > 0 && <div className="tv-away-list" aria-label="暂离名单">
                    <span>{awayCount} 人暂离 · 不叫号 · 保留原顺位</span>
                    <span>{away.map((entry) => entry.players.join(' & ')).join('、')}</span>
                  </div>}
                </div>
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
};
