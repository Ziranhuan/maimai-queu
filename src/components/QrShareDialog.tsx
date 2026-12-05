import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, X } from 'lucide-react';
import type { SupabaseCredentials } from '../types/queue';
import { encodeShareSyncUrl } from '../lib/storageAdapter';

interface QrShareDialogProps {
  open: boolean;
  roomName: string;
  supabaseCreds: SupabaseCredentials | null;
  onClose: () => void;
}

export const QrShareDialog: React.FC<QrShareDialogProps> = ({
  open,
  roomName,
  supabaseCreds,
  onClose,
}) => {
  const [dataUrl, setDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const shareUrl = open ? encodeShareSyncUrl(window.location.href, supabaseCreds) : '';

  useEffect(() => {
    if (!open || !shareUrl) return;
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#121826', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('复制链接：', shareUrl);
    }
  };

  return (
    <div
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-dialog-title"
      onClick={onClose}
    >
      <div className="dialog-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id="qr-dialog-title" className="panel-title" style={{ fontSize: 'var(--text-lg)' }}>
            <QrCode size={19} />
            手机扫码加入排卡
          </h2>
          <button type="button" className="btn btn-soft btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
            padding: '16px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-surface-subtle)',
            border: '1px solid var(--line-subtle)',
          }}
        >
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={`${roomName} 排卡二维码`}
              width={220}
              height={220}
              style={{ borderRadius: '10px', display: 'block' }}
            />
          ) : (
            <div style={{ width: 220, height: 220, display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>
              正在生成二维码...
            </div>
          )}

          <div style={{ textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}>
            {supabaseCreds
              ? '已自动内嵌当前 Supabase 云端配置，玩家微信/浏览器扫码即连，免手动填写。'
              : '当前处于本机演示模式。若要多台手机实时同步，请先在「设置」中填入免费 Supabase 配置后再扫码。'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={handleCopy}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? '链接已复制' : '复制排卡链接'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
