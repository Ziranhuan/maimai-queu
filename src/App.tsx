import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  LayoutGrid,
  Lock,
  Monitor,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useQueueSystem } from './hooks/useQueueSystem';
import { getGameCabinets, getGameQueue, getNextCabinetEntry, getAvailableGameQueue, getAwayGameQueue } from './lib/queueEngine';
import type { GameConfig } from './types/queue';
import { CabinetBay } from './components/CabinetBay';
import { QueueRail } from './components/QueueRail';
import { EnqueuePanel } from './components/EnqueuePanel';
import { BigScreenView } from './components/BigScreenView';
import { SettingsView } from './components/SettingsView';
import { QrShareDialog } from './components/QrShareDialog';
import { AdminUnlockDialog } from './components/AdminUnlockDialog';
import { GameEmblem } from './components/GameEmblem';

type ViewMode = 'console' | 'board' | 'settings';

const DEMO_FLAG_KEY = 'rhythm_queue_demo_active_v1';

function readInitialView(): ViewMode {
  const hash = window.location.hash.toLowerCase();
  if (hash.includes('board') || hash.includes('tv')) return 'board';
  if (hash.includes('settings') || hash.includes('admin')) return 'settings';
  return 'console';
}

function getMobileGameTitle(game: GameConfig): string {
  switch (game.id) {
    case 'maimai':
      return '舞萌 maimai';
    case 'chunithm':
      return '中二节奏';
    case 'ongeki':
      return '音击';
    case 'sdvx':
      return 'SDVX';
    default:
      return game.shortName || game.name;
  }
}

export const App: React.FC = () => {
  const {
    snapshot,
    loading,
    syncStatus,
    supabaseCreds,
    clientToken,
    rememberedNickname,
    isAdmin,
    unlockAdmin,
    lockAdmin,
    latestAnnouncement,
    dismissAnnouncement,
    toasts,
    dismissToast,
    actions,
  } = useQueueSystem();

  const [view, setView] = useState<ViewMode>(readInitialView);
  const [selectedGameId, setSelectedGameId] = useState<string>('maimai');
  const [qrOpen, setQrOpen] = useState(false);
  const [adminDialogOpen, setAdminDialogOpen] = useState(false);
  const [isDemoData, setIsDemoData] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DEMO_FLAG_KEY) === '1';
    } catch {
      return false;
    }
  });

  const sortedGames = useMemo(
    () => [...snapshot.games].sort((a, b) => a.sortOrder - b.sortOrder),
    [snapshot.games]
  );

  useEffect(() => {
    if (sortedGames.length === 0) return;
    if (!sortedGames.some((g) => g.id === selectedGameId)) {
      setSelectedGameId(sortedGames[0].id);
    }
  }, [sortedGames, selectedGameId]);

  const setDemoMarker = (flag: boolean) => {
    setIsDemoData(flag);
    try {
      if (flag) window.localStorage.setItem(DEMO_FLAG_KEY, '1');
      else window.localStorage.removeItem(DEMO_FLAG_KEY);
    } catch {
      // Ignore private browsing storage limits
    }
  };

  const switchView = (next: ViewMode) => {
    // Clear stale fixed toasts so alerts from one screen never obscure another screen
    for (const t of toasts) dismissToast(t.id);
    setView(next);
    const hashMap: Record<ViewMode, string> = {
      console: '#/',
      board: '#/board',
      settings: '#/settings',
    };
    window.history.replaceState(null, '', hashMap[next]);
  };

  const handleLoadDemo = async () => {
    await actions.loadDemoData();
    setDemoMarker(true);
  };

  const handleResetDefaults = async () => {
    await actions.resetToDefaults();
    setDemoMarker(false);
  };

  const handleConnectSupabase = async (creds: Parameters<typeof actions.connectSupabase>[0]) => {
    const res = await actions.connectSupabase(creds);
    if (res.ok) setDemoMarker(false);
    return res;
  };

  const activeGame = sortedGames.find((g) => g.id === selectedGameId) ?? sortedGames[0];
  const activeCabinets = activeGame ? getGameCabinets(snapshot, activeGame.id) : [];
  const activeQueue = activeGame ? getGameQueue(snapshot, activeGame.id) : [];
  const availableQueue = activeGame ? getAvailableGameQueue(snapshot, activeGame.id) : [];
  const waitingPartnerName = availableQueue.find((entry) => entry.seekingPair === true
    && !activeCabinets.some((cabinet) => cabinet.status === 'calling' && cabinet.currentEntryId === entry.id))?.players[0];

  if (view === 'board') {
    return (
      <>
        <BigScreenView
          snapshot={snapshot}
          syncStatus={syncStatus}
          isDemoData={isDemoData && syncStatus.mode === 'local'}
          latestAnnouncement={latestAnnouncement}
          onDismissAnnouncement={dismissAnnouncement}
          onExit={() => switchView('console')}
          onOpenQr={() => setQrOpen(true)}
        />
        <QrShareDialog
          open={qrOpen}
          roomName={snapshot.settings.roomName}
          supabaseCreds={supabaseCreds}
          onClose={() => setQrOpen(false)}
        />
      </>
    );
  }

  return (
    <div className="app-shell">
      <header className="station-header">
        <div className="station-header-inner">
          <div className="brand-cluster">
            <div className="brand-mark" aria-hidden="true">
              <GameEmblem type={activeGame?.iconType ?? 'maimai'} size={22} />
            </div>
            <div className="brand-title-group">
              <h1 className="brand-title">{snapshot.settings.roomName}</h1>
              <div className="brand-sync-row">
                <span className="sync-pill" data-state={syncStatus.state}>
                  <span className="sync-dot" aria-hidden="true" />
                  {syncStatus.mode === 'supabase'
                    ? syncStatus.state === 'connected'
                      ? '云端实时同步'
                      : syncStatus.state === 'error'
                        ? '同步异常'
                        : '正在连接云端'
                    : isDemoData
                      ? '本机演示数据'
                      : '本机模式'}
                </span>
                <span className="tabular-nums">
                  {snapshot.cabinets.filter((c) => c.status === 'playing').length}/
                  {snapshot.cabinets.length} 机台游玩中
                </span>
              </div>
            </div>
          </div>

          <nav className="header-nav" aria-label="主界面切换">
            <button
              type="button"
              className="nav-tab"
              aria-current={view === 'console' ? 'page' : undefined}
              onClick={() => switchView('console')}
            >
              <LayoutGrid size={15} />
              排卡轨道
            </button>
            <button
              type="button"
              className="nav-tab"
              onClick={() => switchView('board')}
            >
              <Monitor size={15} />
              大屏语音看板
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={view === 'settings' ? 'page' : undefined}
              onClick={() => switchView('settings')}
            >
              <Settings size={15} />
              机台与云端设置
            </button>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void actions.refreshNow()}
              title="立即刷新同步状态"
              aria-label="立即刷新"
            >
              <RefreshCw size={14} />
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setQrOpen(true)}
            >
              <QrCode size={14} />
              扫码
            </button>

            {isAdmin ? (
              <button
                type="button"
                className="btn btn-sm btn-admin-active"
                onClick={lockAdmin}
                title="点击退出管理员模式"
              >
                <ShieldCheck size={14} />
                管理员已解锁
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setAdminDialogOpen(true)}
              >
                <Lock size={14} />
                管理员
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="workspace-main">
        {loading ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ fontWeight: 700, fontSize: 'var(--text-md)' }}>正在加载机台与排卡数据...</div>
          </div>
        ) : view === 'settings' ? (
          <SettingsView
            snapshot={snapshot}
            syncStatus={syncStatus}
            supabaseCreds={supabaseCreds}
            isAdmin={isAdmin}
            onRequestAdminUnlock={() => setAdminDialogOpen(true)}
            onLockAdmin={lockAdmin}
            onUpsertGame={actions.upsertGame}
            onDeleteGame={actions.deleteGame}
            onUpdateSettings={actions.updateSettings}
            onClearAllQueues={actions.clearAll}
            onLoadDemoData={handleLoadDemo}
            onResetToDefaults={handleResetDefaults}
            onConnectSupabase={handleConnectSupabase}
            onDisconnectSupabase={actions.disconnectSupabase}
          />
        ) : activeGame ? (
          <>
            {/* Flush Connected Rack-Edge Game Index Tabs (Zero Kickers, Zero Detached Cards) */}
            <div className="game-strip" role="tablist" aria-label="选择游戏">
              {sortedGames.map((g) => {
                const gQueue = getAvailableGameQueue(snapshot, g.id);
                const gAwayCount = getAwayGameQueue(snapshot, g.id).reduce((count, entry) => count + entry.players.length, 0);
                const gCabs = getGameCabinets(snapshot, g.id);
                const playingCount = gCabs.filter((c) => c.status === 'playing').length;
                const isSelected = g.id === activeGame.id;

                return (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className="game-tab-card"
                    style={{ '--game-accent': g.accentColor } as React.CSSProperties}
                    onClick={() => setSelectedGameId(g.id)}
                  >
                    <div className="game-tab-emblem">
                      <GameEmblem type={g.iconType} size={20} />
                    </div>
                    <div className="game-tab-meta">
                      <div className="game-tab-name game-tab-name-desktop">{g.name}</div>
                      <div className="game-tab-name game-tab-name-mobile">
                        {getMobileGameTitle(g)}
                      </div>
                      <div className="game-tab-counts tabular-nums">
                        <span>
                          {playingCount}/{g.cabinetCount} 在玩
                        </span>
                      </div>
                    </div>
                    <span className="game-queue-badge tabular-nums" title={`可叫号 ${gQueue.length} 组 · 暂离 ${gAwayCount} 人`}>
                      {gQueue.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Game Console */}
            <div className="console-grid">
              <div>
                <div className="section-head">
                  <div>
                    <h2 className="section-heading">
                      <span style={{ color: activeGame.accentColor, display: 'inline-flex' }}>
                        <GameEmblem type={activeGame.iconType} size={23} />
                      </span>
                      {activeGame.name}
                    </h2>
                    <p className="section-sub">{activeGame.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-game btn-sm mobile-jump-btn"
                    style={{ '--game-accent': activeGame.accentColor } as React.CSSProperties}
                    onClick={() => {
                      document.getElementById('enqueue-panel')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    <ArrowDown size={13} />
                    快速排卡
                  </button>
                </div>

                <div className="cabinets-grid">
                  {activeCabinets.map((cab) => (
                    <CabinetBay
                      key={cab.id}
                      game={activeGame}
                      cabinet={cab}
                      nextEntry={getNextCabinetEntry(snapshot, cab.id)}
                      isAdmin={isAdmin}
                      clientToken={clientToken}
                      rememberedNickname={rememberedNickname}
                      onCallNext={actions.callNext}
                      onConfirm={actions.seatEntry}
                      onDefer={actions.defer}
                      onFinishPlayer={actions.finishPlayer}
                      onFinish={(cabId) => actions.finish(cabId, true)}
                      onFinishAndRequeue={(cabId) => actions.finishAndRequeue(cabId, true)}
                    />
                  ))}
                </div>

                <QueueRail
                  game={activeGame}
                  entries={activeQueue}
                  cabinets={activeCabinets}
                  clientToken={clientToken}
                  rememberedNickname={rememberedNickname}
                  isAdmin={isAdmin}
                  onSeatEntry={actions.seatEntry}
                    onResume={actions.resume}
                  onDefer={actions.defer}
                  onMove={(entryId, dir) => void actions.move(entryId, dir)}
                  onRemove={(entryId) => void actions.remove(entryId)}
                  onLeaveDuoPlayer={(entryId, playerIndex) => void actions.leaveDuoPlayer(entryId, playerIndex)}
                  onJoinSeekingPair={actions.joinSeekingPair}
                  onConvertSoloToSeeking={(entryId) => void actions.convertSoloToSeekingPair(entryId)}
                  onUpdateEntry={actions.updateEntry}
                  onClearGameQueue={(gId) => void actions.clearGame(gId)}
                />
              </div>

              <EnqueuePanel
                game={activeGame}
                queueLength={availableQueue.length}
                waitingPartnerName={waitingPartnerName}
                rememberedNickname={rememberedNickname}
                onEnqueue={actions.enqueue}
                onOpenQr={() => setQrOpen(true)}
              />
            </div>
          </>
        ) : null}
      </main>

      <QrShareDialog
        open={qrOpen}
        roomName={snapshot.settings.roomName}
        supabaseCreds={supabaseCreds}
        onClose={() => setQrOpen(false)}
      />

      <AdminUnlockDialog
        open={adminDialogOpen}
        onUnlock={unlockAdmin}
        onClose={() => setAdminDialogOpen(false)}
      />

      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast-item" data-tone={t.tone}>
              <span>{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="关闭通知"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'inherit',
                  padding: '2px',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default App;
