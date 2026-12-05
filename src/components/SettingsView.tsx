import React, { useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Edit3,
  Gamepad2,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  ArcadeSnapshot,
  GameConfig,
  GameIconType,
  GameUpsertInput,
  RoomSettings,
  SupabaseCredentials,
  SyncStatus,
} from '../types/queue';
import { GAME_COLOR_PRESETS } from '../lib/defaults';
import { SUPABASE_SCHEMA_SQL } from '../lib/supabaseSql';
import { encodeShareSyncUrl } from '../lib/storageAdapter';
import { GameEmblem } from './GameEmblem';

interface SettingsViewProps {
  snapshot: ArcadeSnapshot;
  syncStatus: SyncStatus;
  supabaseCreds: SupabaseCredentials | null;
  isAdmin: boolean;
  onRequestAdminUnlock: () => void;
  onLockAdmin: () => void;
  onUpsertGame: (input: GameUpsertInput) => Promise<{ ok: boolean; error?: string }>;
  onDeleteGame: (gameId: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateSettings: (patch: Partial<RoomSettings>) => Promise<{ ok: boolean; error?: string }>;
  onClearAllQueues: () => Promise<{ ok: boolean; error?: string }>;
  onLoadDemoData: () => Promise<void>;
  onResetToDefaults: () => Promise<void>;
  onConnectSupabase: (creds: SupabaseCredentials) => Promise<{ ok: boolean; message: string }>;
  onDisconnectSupabase: () => void;
}

const ICON_OPTIONS: { value: GameIconType; label: string }[] = [
  { value: 'maimai', label: '舞萌八键圆环' },
  { value: 'chunithm', label: '中二滑条+抬手' },
  { value: 'ongeki', label: '音击三键+摇杆' },
  { value: 'sdvx', label: 'SDVX 双旋钮' },
  { value: 'generic', label: '通用音游徽标' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  snapshot,
  syncStatus,
  supabaseCreds,
  isAdmin,
  onRequestAdminUnlock,
  onLockAdmin,
  onUpsertGame,
  onDeleteGame,
  onUpdateSettings,
  onClearAllQueues,
  onLoadDemoData,
  onResetToDefaults,
  onConnectSupabase,
  onDisconnectSupabase,
}) => {
  const [roomName, setRoomName] = useState(snapshot.settings.roomName);
  const [newPasscode, setNewPasscode] = useState(snapshot.settings.adminPasscode);

  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [gName, setGName] = useState('');
  const [gShort, setGShort] = useState('');
  const [gSubtitle, setGSubtitle] = useState('');
  const [gIcon, setGIcon] = useState<GameIconType>('generic');
  const [gColor, setGColor] = useState(GAME_COLOR_PRESETS[0]?.hex ?? '#0E7AE6');
  const [gCabs, setGCabs] = useState(1);
  const [gDuo, setGDuo] = useState(false);
  const [gSoloRemark, setGSoloRemark] = useState(false);
  const [gameFormError, setGameFormError] = useState('');

  const [sbUrl, setSbUrl] = useState(supabaseCreds?.url ?? '');
  const [sbKey, setSbKey] = useState(supabaseCreds?.anonKey ?? '');
  const [sbRoom, setSbRoom] = useState(supabaseCreds?.roomId ?? 'default');
  const [sbTesting, setSbTesting] = useState(false);
  const [sbMsg, setSbMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  const loadGameIntoEditor = (g: GameConfig) => {
    setEditingGameId(g.id);
    setGName(g.name);
    setGShort(g.shortName);
    setGSubtitle(g.subtitle);
    setGIcon(g.iconType);
    setGColor(g.accentColor);
    setGCabs(g.cabinetCount);
    setGDuo(g.supportsDuo);
    setGSoloRemark(g.requireSoloRemark);
    setGameFormError('');
  };

  const resetGameEditor = () => {
    setEditingGameId(null);
    setGName('');
    setGShort('');
    setGSubtitle('');
    setGIcon('generic');
    setGColor(GAME_COLOR_PRESETS[0]?.hex ?? '#0E7AE6');
    setGCabs(1);
    setGDuo(false);
    setGSoloRemark(false);
    setGameFormError('');
  };

  const handleSaveGame = async (e: React.FormEvent) => {
    e.preventDefault();
    setGameFormError('');
    if (!gName.trim()) {
      setGameFormError('请填写游戏名称');
      return;
    }
    const res = await onUpsertGame({
      id: editingGameId ?? undefined,
      name: gName.trim(),
      shortName: (gShort.trim() || gName.trim()).slice(0, 16),
      subtitle: gSubtitle.trim() || `${gCabs}台机位 · ${gDuo ? '支持双人拼机' : '单人排卡'}`,
      iconType: gIcon,
      accentColor: gColor,
      cabinetCount: gCabs,
      supportsDuo: gDuo,
      requireSoloRemark: gSoloRemark,
    });
    if (res.ok) {
      resetGameEditor();
    } else {
      setGameFormError(res.error ?? '保存失败');
    }
  };

  const handleConnectSupabase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSbMsg(null);
    if (!sbUrl.trim() || !sbKey.trim()) {
      setSbMsg({ ok: false, text: '请先填写 Supabase Project URL 和 Anon Key' });
      return;
    }
    setSbTesting(true);
    try {
      const res = await onConnectSupabase({
        url: sbUrl.trim(),
        anonKey: sbKey.trim(),
        roomId: sbRoom.trim() || 'default',
      });
      setSbMsg({ ok: res.ok, text: res.message });
    } finally {
      setSbTesting(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setShowSql(true);
    }
  };

  const handleCopyShareLink = async () => {
    const shareUrl = encodeShareSyncUrl(window.location.href, supabaseCreds);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShareLink(true);
      window.setTimeout(() => setCopiedShareLink(false), 2000);
    } catch {
      window.prompt('复制下面的玩家直连链接：', shareUrl);
    }
  };

  const sortedGames = [...snapshot.games].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="settings-layout">
      {/* Left Column: Admin Auth + Game & Cabinet Manager */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <section className="panel-card">
          <div className="admin-head-row">
            <div style={{ minWidth: 0 }}>
              <h2 className="panel-title">
                {isAdmin ? <ShieldCheck size={20} color="#0a744d" /> : <Lock size={20} />}
                管理员权限控制
              </h2>
              <p className="panel-desc">
                {isAdmin
                  ? '当前已解锁管理员模式：可增删游戏机台、调整队列顺位、强制下机与修改云端同步配置。'
                  : '普通玩家无需解锁即可排卡与续排。房主/店长解锁后可修改游戏机台与强制切人（初始口令为 1234）。'}
              </p>
            </div>

            {isAdmin ? (
              <button type="button" className="btn btn-soft" style={{ flexShrink: 0 }} onClick={onLockAdmin}>
                <Lock size={15} />
                退出管理员模式
              </button>
            ) : (
              <button type="button" className="btn btn-primary" style={{ flexShrink: 0 }} onClick={onRequestAdminUnlock}>
                <Unlock size={15} />
                输入口令解锁
              </button>
            )}
          </div>

          {isAdmin && (
            <div
              style={{
                borderTop: '1px solid var(--line-subtle)',
                paddingTop: '14px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: '12px',
              }}
            >
              <div className="field-group">
                <label className="field-label" htmlFor="room-name-input">机房 / 排卡板名称</label>
                <input
                  id="room-name-input"
                  className="text-input"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  maxLength={24}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="admin-pass-input">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <KeyRound size={12} /> 管理员解锁口令
                  </span>
                </label>
                <input
                  id="admin-pass-input"
                  className="text-input"
                  value={newPasscode}
                  onChange={(e) => setNewPasscode(e.target.value)}
                  maxLength={20}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    void onUpdateSettings({
                      roomName: roomName.trim() || '音游机房排卡板',
                      adminPasscode: newPasscode.trim() || '1234',
                    })
                  }
                >
                  保存基础设置
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="panel-card">
          <div>
            <h2 className="panel-title">
              <Gamepad2 size={20} />
              游戏与机台数量配置
            </h2>
            <p className="panel-desc">
              默认已配置舞萌 maimai（2台合排，单人必填备注）、中二节奏（1台）、音击（1台）与 SDVX（1台）。解锁管理员后可自由增删游戏或调整机台数量。
            </p>
          </div>

          <div className="game-admin-list">
            {sortedGames.map((g) => (
              <div key={g.id} className="game-admin-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <span
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '9px',
                      background: `color-mix(in srgb, ${g.accentColor} 12%, #ffffff)`,
                      color: g.accentColor,
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <GameEmblem type={g.iconType} size={21} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                      {g.name}{' '}
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: '12px',
                          padding: '1px 7px',
                          borderRadius: '999px',
                          background: 'var(--bg-rail-track)',
                          color: 'var(--ink-secondary)',
                          marginLeft: '4px',
                        }}
                      >
                        {g.cabinetCount} 台
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '2px' }}>
                      {g.supportsDuo ? '支持 2P 拼机 / 1P 单人' : '仅限 1P 单人'}
                      {g.requireSoloRemark ? ' · 单人强制填备注' : ''}
                    </div>
                  </div>
                </div>

                {isAdmin && (
                  <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => loadGameIntoEditor(g)}
                    >
                      <Edit3 size={13} />
                      编辑
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={sortedGames.length <= 1}
                      onClick={() => {
                        if (window.confirm(`确定删除游戏「${g.name}」及其所有排队记录吗？`)) {
                          void onDeleteGame(g.id);
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {isAdmin && (
            <form
              onSubmit={handleSaveGame}
              style={{
                borderTop: '1px solid var(--line-subtle)',
                paddingTop: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 'var(--text-base)' }}>
                  {editingGameId ? '编辑现有游戏' : '新增音游机台'}
                </strong>
                {editingGameId && (
                  <button type="button" className="btn btn-soft btn-sm" onClick={resetGameEditor}>
                    取消编辑
                  </button>
                )}
              </div>

              <div className="game-editor-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="g-name">游戏全称</label>
                  <input
                    id="g-name"
                    className="text-input"
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="如：太鼓达人 / IIDX"
                    maxLength={28}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="g-short">大屏简称</label>
                  <input
                    id="g-short"
                    className="text-input"
                    value={gShort}
                    onChange={(e) => setGShort(e.target.value)}
                    placeholder="如：TAIKO / IIDX"
                    maxLength={16}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="g-cabs">机台数量（合并排卡）</label>
                  <input
                    id="g-cabs"
                    type="number"
                    min={1}
                    max={8}
                    className="text-input tabular-nums"
                    value={gCabs}
                    onChange={(e) => setGCabs(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="g-icon">机台徽标样式</label>
                  <select
                    id="g-icon"
                    className="select-input"
                    value={gIcon}
                    onChange={(e) => setGIcon(e.target.value as GameIconType)}
                  >
                    {ICON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">机台识别色</span>
                <div className="color-swatch-row">
                  {GAME_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      className="color-swatch-btn"
                      style={{ backgroundColor: preset.hex }}
                      aria-pressed={gColor.toLowerCase() === preset.hex.toLowerCase()}
                      aria-label={preset.name}
                      title={preset.name}
                      onClick={() => setGColor(preset.hex)}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', fontSize: 'var(--text-sm)' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    className="styled-checkbox"
                    checked={gDuo}
                    onChange={(e) => setGDuo(e.target.checked)}
                  />
                  支持双人拼机（2人同时上机）
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    className="styled-checkbox"
                    checked={gSoloRemark}
                    onChange={(e) => setGSoloRemark(e.target.checked)}
                  />
                  单人游玩时强制填写备注
                </label>
              </div>

              {gameFormError && <div className="form-error-banner">{gameFormError}</div>}

              <div>
                <button type="submit" className="btn btn-primary">
                  <Plus size={15} />
                  {editingGameId ? '更新游戏配置' : '添加此游戏'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* Right Column: Supabase Realtime Sync + Demo & Queue Maintenance (Balanced Height) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <section className="panel-card">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
            <div>
              <h2 className="panel-title">
                <Database size={20} />
                Supabase 免费云端实时同步
              </h2>
              <p className="panel-desc">
                配合 GitHub Pages 静态托管使用：免费创建临时 Supabase 项目并运行建表 SQL 后，填入下方两项配置即可让全场手机、平板、大屏毫秒级实时同步。
              </p>
            </div>
            <span className="sync-pill" data-state={syncStatus.state} style={{ flexShrink: 0 }}>
              <span className="sync-dot" />
              {syncStatus.mode === 'supabase'
                ? syncStatus.state === 'connected'
                  ? '已连云端'
                  : syncStatus.state === 'error'
                    ? '连接异常'
                    : '连接中'
                : '本机模式'}
            </span>
          </div>

          <form onSubmit={handleConnectSupabase} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="field-group">
              <label className="field-label" htmlFor="sb-url">Project URL</label>
              <input
                id="sb-url"
                type="url"
                className="text-input"
                value={sbUrl}
                onChange={(e) => setSbUrl(e.target.value)}
                placeholder="https://xxxxxxxx.supabase.co"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="sb-key">Publishable / Anon Key</label>
              <input
                id="sb-key"
                type="text"
                className="text-input"
                value={sbKey}
                onChange={(e) => setSbKey(e.target.value)}
                placeholder="eyJhbGciOiJIUzI1NiIs..."
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="sb-room">房间 ID（多人保持一致即可）</label>
              <input
                id="sb-room"
                type="text"
                className="text-input"
                value={sbRoom}
                onChange={(e) => setSbRoom(e.target.value)}
                placeholder="default"
              />
            </div>

            {sbMsg && (
              <div
                className="form-error-banner"
                style={
                  sbMsg.ok
                    ? { background: 'var(--status-live-bg)', color: 'var(--status-live)' }
                    : undefined
                }
              >
                <span>{sbMsg.text}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button type="submit" className="btn btn-primary" disabled={sbTesting}>
                <Cloud size={15} />
                {sbTesting ? '正在验证并连接...' : '测试并启用云端同步'}
              </button>

              {syncStatus.mode === 'supabase' && (
                <>
                  <button type="button" className="btn" onClick={handleCopyShareLink}>
                    {copiedShareLink ? <Check size={15} /> : <Link2 size={15} />}
                    {copiedShareLink ? '已复制直连链接' : '复制玩家免配直连链接'}
                  </button>
                  <button type="button" className="btn btn-soft" onClick={onDisconnectSupabase}>
                    <CloudOff size={15} />
                    切回本机模式
                  </button>
                </>
              )}
            </div>
          </form>

          <div
            style={{
              borderTop: '1px solid var(--line-subtle)',
              paddingTop: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 'var(--text-sm)' }}>第 1 步：在 Supabase SQL Editor 运行建表脚本</strong>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={handleCopySql}>
                  {copiedSql ? <Check size={13} /> : <Copy size={13} />}
                  {copiedSql ? '已复制 SQL' : '一键复制建表 SQL'}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setShowSql((v) => !v)}>
                  {showSql ? '收起预览' : '查看 SQL'}
                </button>
              </div>
            </div>

            {showSql && <pre className="sql-preview-box">{SUPABASE_SCHEMA_SQL}</pre>}

            <ol style={{ margin: 0, paddingLeft: '18px', fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)', lineHeight: 1.7 }}>
              <li>前往 supabase.com 免费新建一个 Project（免信用卡）。</li>
              <li>点击左侧 <strong>SQL Editor</strong> → New query，粘贴上面复制的建表 SQL 并点击 Run。</li>
              <li>在 <strong>Project Settings → API</strong> 复制 Project URL 与 Anon Key 填入上方即可完成连接。</li>
              <li>连接成功后，点顶部的「扫码」展示给玩家扫码，手机打开就会自动带入云端配置，无需重复填写。</li>
            </ol>
          </div>
        </section>

        <section className="panel-card">
          <div>
            <h2 className="panel-title">
              <Sparkles size={19} />
              演示数据与队列维护
            </h2>
            <p className="panel-desc">
              首次体验可一键填充模拟音游玩家排卡以预览双台舞萌与大屏播报效果；营业结束后也可一键清空全部队列。
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button type="button" className="btn" onClick={() => void onLoadDemoData()}>
              <Sparkles size={15} />
              填充模拟排卡演示数据
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    if (window.confirm('确认清空全部游戏的等待队列吗？当前正在上机中的玩家不受影响。')) {
                      void onClearAllQueues();
                    }
                  }}
                >
                  <Trash2 size={15} />
                  清空全部排队
                </button>
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => {
                    if (window.confirm('确认恢复为初始 4 款游戏与空队列状态吗？')) {
                      void onResetToDefaults();
                    }
                  }}
                >
                  <RefreshCw size={15} />
                  重置默认机台与空槽
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
