import React, { useState } from 'react';
import { KeyRound, Lock, X } from 'lucide-react';

interface AdminUnlockDialogProps {
  open: boolean;
  onUnlock: (passcode: string) => boolean;
  onClose: () => void;
}

export const AdminUnlockDialog: React.FC<AdminUnlockDialogProps> = ({
  open,
  onUnlock,
  onClose,
}) => {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onUnlock(passcode)) {
      setPasscode('');
      setError('');
      onClose();
    } else {
      setError('口令不正确，默认初始口令为 1234');
    }
  };

  return (
    <div
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-unlock-title"
      onClick={onClose}
    >
      <div className="dialog-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id="admin-unlock-title" className="panel-title" style={{ fontSize: 'var(--text-lg)' }}>
            <Lock size={19} />
            解锁管理员模式
          </h2>
          <button type="button" className="btn btn-soft btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
          管理员可以强制下机、调整顺位、删除他人排卡及增删游戏机台。默认初始口令为 <code>1234</code>，解锁后可在设置中修改。
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="field-group">
            <label className="field-label" htmlFor="admin-unlock-input">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <KeyRound size={13} />
                管理员口令
              </span>
            </label>
            <input
              id="admin-unlock-input"
              type="password"
              autoFocus
              className="text-input"
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                if (error) setError('');
              }}
              placeholder="输入口令（默认 1234）"
            />
          </div>

          {error && <div className="form-error-banner">{error}</div>}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
              确认解锁
            </button>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
