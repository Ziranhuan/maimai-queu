import React, { useEffect, useState } from 'react';
import { AlertCircle, PlusCircle, QrCode, StickyNote, User, UserPlus } from 'lucide-react';
import type { EnqueueInput, GameConfig } from '../types/queue';
import { GameEmblem } from './GameEmblem';

interface EnqueuePanelProps {
  game: GameConfig;
  queueLength: number;
  waitingPartnerName?: string;
  rememberedNickname: string;
  onEnqueue: (gameId: string, input: EnqueueInput) => Promise<{ ok: boolean; error?: string }>;
  onOpenQr: () => void;
}

type EnqueueTabMode = 'pair' | 'solo';

const SOLO_REMARK_PRESETS = ['单刷冲段', '录手元', '单人推歌', '理论值/AP 攻坚', '单人练谱'];

export const EnqueuePanel: React.FC<EnqueuePanelProps> = ({
  game,
  queueLength,
  waitingPartnerName,
  rememberedNickname,
  onEnqueue,
  onOpenQr,
}) => {
  const [tabMode, setTabMode] = useState<EnqueueTabMode>(game.supportsDuo ? 'pair' : 'solo');
  const [player1, setPlayer1] = useState(rememberedNickname);
  const [remark, setRemark] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setTabMode(game.supportsDuo ? 'pair' : 'solo');
    setRemark('');
    setError('');
  }, [game.id, game.supportsDuo]);

  useEffect(() => {
    if (!player1 && rememberedNickname) {
      setPlayer1(rememberedNickname);
    }
  }, [rememberedNickname]);

  const isPairMode = game.supportsDuo && tabMode === 'pair';
  const soloRemarkRequired = !isPairMode && game.requireSoloRemark;
  const accentStyle = { '--game-accent': game.accentColor } as React.CSSProperties;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!player1.trim()) {
      setError('请先填写你的昵称');
      return;
    }
    if (soloRemarkRequired && !remark.trim()) {
      setError('舞萌单人单刷必须填写额外备注（可点选下方快捷备注）');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onEnqueue(game.id, {
        playMode: 'solo',
        seekingPair: isPairMode,
        player1: player1.trim(),
        remark: remark.trim(),
      });
      if (res.ok) {
        setRemark('');
        setError('');
      } else {
        setError(res.error ?? '排卡失败，请重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside id="enqueue-panel" className="enqueue-panel" style={accentStyle} aria-label="快速排卡表单">
      <div className="enqueue-panel-banner">
        <div>
          <h2 className="enqueue-panel-title">加入 {game.shortName} 排卡</h2>
          <p className="enqueue-panel-sub tabular-nums">
            前方 {queueLength} 组等待 · {game.cabinetCount} 台机位
          </p>
        </div>
        <div
          className="game-tab-emblem"
          style={{ width: '36px', height: '36px' }}
        >
          <GameEmblem type={game.iconType} size={21} />
        </div>
      </div>

      <form className="enqueue-form" onSubmit={handleSubmit} noValidate>
        {game.supportsDuo && (
          <div className="field-group">
            <span className="field-label">游玩模式</span>
            <div className="segmented-control" role="group" aria-label="游玩模式">
              <button
                type="button"
                className="segment-btn"
                aria-pressed={tabMode === 'pair'}
                onClick={() => {
                  setTabMode('pair');
                  setError('');
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <UserPlus size={15} />
                  单人拼机
                </span>
                <small>自动按顺位组 2P</small>
              </button>
              <button
                type="button"
                className="segment-btn"
                aria-pressed={tabMode === 'solo'}
                onClick={() => {
                  setTabMode('solo');
                  setError('');
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <User size={15} />
                  单人单刷
                </span>
                <small>{game.requireSoloRemark ? '必填备注 · 不拼机' : '单人上机'}</small>
              </button>
            </div>
          </div>
        )}

        {isPairMode && (
          <div className="seeking-pair-hint">
            <UserPlus size={15} style={{ flexShrink: 0 }} />
            <span>
              {waitingPartnerName
                ? `前方已有「${waitingPartnerName}」等待拼机，提交后将自动组成 2P！`
                : '每人填自己昵称即可；两位拼机玩家入队会自动组成 2P。'}
            </span>
          </div>
        )}

        <div className="field-group">
          <label className="field-label" htmlFor="enqueue-p1">
            <span>玩家昵称</span>
            <span style={{ fontWeight: 500, color: 'var(--ink-muted)' }}>免登录 · 自动记住</span>
          </label>
          <input
            id="enqueue-p1"
            type="text"
            className="text-input"
            value={player1}
            onChange={(e) => {
              setPlayer1(e.target.value);
              if (error) setError('');
            }}
            placeholder="输入你的圈名 / 昵称"
            maxLength={20}
            autoComplete="nickname"
            aria-invalid={!!error && !player1.trim()}
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="enqueue-remark">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <StickyNote size={13} />
              {soloRemarkRequired ? '单人单刷备注' : '备注（选填）'}
            </span>
            {soloRemarkRequired && <span className="required-badge">单刷必填</span>}
          </label>
          <input
            id="enqueue-remark"
            type="text"
            className="text-input"
            value={remark}
            onChange={(e) => {
              setRemark(e.target.value);
              if (error) setError('');
            }}
            placeholder={
              soloRemarkRequired
                ? '如：单刷冲段、录手元、推指定谱面...'
                : isPairMode
                  ? '可留空，或注明难度偏好（如：紫谱随缘、欢迎萌新）'
                  : '可留空，或注明偏好机台 / 特殊说明'
            }
            maxLength={60}
            aria-invalid={!!error && soloRemarkRequired && !remark.trim()}
          />

          {soloRemarkRequired && (
            <div className="quick-remark-chips" aria-label="单人快捷备注">
              {SOLO_REMARK_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="quick-chip"
                  onClick={() => {
                    setRemark(preset);
                    if (error) setError('');
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="form-error-banner" role="alert">
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-game form-submit-btn"
          disabled={submitting}
        >
          {isPairMode ? <UserPlus size={18} strokeWidth={2.1} /> : <PlusCircle size={18} strokeWidth={2.1} />}
          {submitting
            ? '正在写入排卡槽...'
            : isPairMode
              ? waitingPartnerName
                ? `与 ${waitingPartnerName} 拼机排卡`
                : '单人拼机排卡'
              : soloRemarkRequired
                ? '带备注单刷排卡'
                : '立即插卡排队'}
        </button>
      </form>

      <div className="qr-share-box">
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}>
          <strong style={{ display: 'block', color: 'var(--ink-primary)' }}>手机扫码排卡</strong>
          其他玩家扫码即可实时同步查看与排卡
        </div>
        <button type="button" className="btn btn-sm" onClick={onOpenQr}>
          <QrCode size={15} />
          展示二维码
        </button>
      </div>
    </aside>
  );
};
