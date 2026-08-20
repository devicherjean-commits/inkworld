import { useState } from 'react';
import { api } from './lib/api';

export default function Feedback({ onClose }: { onClose: () => void }) {
  const [type, setType] = useState<'bug' | 'suggestion'>('bug');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!text.trim()) { setErr('请先填写内容'); return; }
    setBusy(true);
    setErr('');
    try {
      await api('/api/feedback', { method: 'POST', body: { type, text: text.trim() } });
      setDone(true);
      setTimeout(onClose, 1200);
    } catch (e) {
      setErr((e as Error).message || '提交失败，请稍后再试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(92vw, 480px)' }}>
        <div className="modal-head">
          <span>反馈与建议</span>
          <button className="icon-btn" onClick={onClose} title="关闭">✕</button>
        </div>
        <div style={{ padding: '18px 22px 22px' }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <button className={type === 'bug' ? 'seg-btn on' : 'seg-btn'} onClick={() => setType('bug')}>报告 Bug</button>
            <button className={type === 'suggestion' ? 'seg-btn on' : 'seg-btn'} onClick={() => setType('suggestion')}>功能建议</button>
          </div>
          <textarea
            className="txt-input"
            style={{ minHeight: 140, resize: 'vertical', lineHeight: 1.6 }}
            placeholder={type === 'bug' ? '请描述你遇到的问题：做了什么、期望怎样、实际怎样（越具体越好）' : '欢迎提出你的想法或希望增加的功能～'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 6, textAlign: 'right' }}>{text.length}/2000</div>
          {err && <div className="login-err" style={{ textAlign: 'left', margin: '6px 0' }}>{err}</div>}
          <button className="login-btn" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={submit}>
            {done ? '已提交，谢谢！' : busy ? '提交中…' : '提交'}
          </button>
          <p style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 12, lineHeight: 1.6 }}>
            提交的内容仅用于改进墨界，管理员可在后台查看。
          </p>
        </div>
      </div>
    </div>
  );
}
