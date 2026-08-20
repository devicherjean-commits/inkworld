import { useState } from 'react';
import { api } from './lib/api';

export default function ForgotPassword({ onClose }: { onClose: () => void }) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);

  const submit = async () => {
    setErr('');
    if (pwd !== pwd2) { setErr('两次输入的新密码不一致'); return; }
    if (pwd.length < 4) { setErr('新密码至少 4 位'); return; }
    setBusy(true);
    try {
      await api('/api/reset-password', { method: 'POST', body: { username, email, password: pwd } });
      setDone(true);
      setTimeout(onClose, 1600);
    } catch (e) {
      setErr((e as Error).message || '重置失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(92vw, 420px)' }}>
        <div className="modal-head">
          <span>找回密码</span>
          <button className="icon-btn" onClick={onClose} title="关闭">✕</button>
        </div>
        <div style={{ padding: '18px 22px 22px' }}>
          {done ? (
            <p style={{ fontSize: 14, color: 'var(--ink)', lineHeight: 1.7 }}>密码已重置成功，请用新密码重新登录。</p>
          ) : (
            <>
              <p style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 0, lineHeight: 1.6 }}>
                填写你注册时使用的「用户名」和「邮箱」，验证通过即可设置新密码。
              </p>
              <input className="login-input" placeholder="用户名" value={username} onChange={(e) => setUsername(e.target.value)} />
              <input className="login-input" placeholder="注册时填写的邮箱" value={email} onChange={(e) => setEmail(e.target.value)} />
              <input className="login-input" type="password" placeholder="新密码（至少 4 位）" value={pwd} onChange={(e) => setPwd(e.target.value)} />
              <input className="login-input" type="password" placeholder="再次输入新密码" value={pwd2} onChange={(e) => setPwd2(e.target.value)} />
              {err && <div className="login-err">{err}</div>}
              <button className="login-btn" disabled={busy} onClick={submit}>{busy ? '处理中…' : '重置密码'}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
