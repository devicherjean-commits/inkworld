import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { isCloud, getSignupConfig, type SignupConfig } from '../lib/api';
import ForgotPassword from '../ForgotPassword';

interface Props {
  onEnter: () => void;
}

export default function Login({ onEnter }: Props) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [p2, setP2] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [forgotOpen, setForgotOpen] = useState(false);
  const [codeRequired, setCodeRequired] = useState(false);
  const [captcha, setCaptcha] = useState<{ id: string; q: string } | null>(null);
  const [captchaInput, setCaptchaInput] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const accounts = useStore((s) => s.accounts);
  const loginAccount = useStore((s) => s.loginAccount);
  const registerAccount = useStore((s) => s.registerAccount);
  const switchAccount = useStore((s) => s.switchAccount);

  // 云端模式下，查询注册配置：是否要邀请码 + 开放注册模式的算术验证码
  const applyConfig = useCallback((c: SignupConfig) => {
    setCodeRequired(!!c.signupCodeRequired);
    setCaptcha(c.captcha || null);
  }, []);
  useEffect(() => {
    if (!isCloud) return;
    getSignupConfig()
      .then(applyConfig)
      .catch(() => setCodeRequired(false));
  }, [applyConfig]);
  const refreshCaptcha = useCallback(() => {
    if (!isCloud) return;
    getSignupConfig()
      .then(applyConfig)
      .catch(() => setCaptcha(null));
  }, [applyConfig]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    if (tab === 'register' && p !== p2) {
      setErr('两次输入的密码不一致');
      return;
    }
    if (tab === 'register' && !agreed) {
      setErr('请先阅读并同意《隐私协议》');
      return;
    }
    setBusy(true);
    const res = tab === 'login'
      ? await loginAccount(u, p)
      : await registerAccount(u, p, {
          signupCode: codeRequired ? code : undefined,
          agreed,
          email: email.trim() || undefined,
          captchaId: captcha?.id,
          captchaAnswer: captchaInput.trim() || undefined,
        });
    setBusy(false);
    if (!res.ok) {
      setErr(res.error || '操作失败，请重试');
      // 验证码一次性：无论对错都已失效，失败后换一道新题
      if (tab === 'register') {
        const rc = res as { captcha?: { id: string; q: string } };
        if (rc.captcha) setCaptcha(rc.captcha);
        else refreshCaptcha();
        setCaptchaInput('');
      }
      return;
    }
    onEnter();
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-logo">
          <svg viewBox="0 0 48 48" width="52" height="52" aria-hidden="true">
            <defs>
              <linearGradient id="lg-ink" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#3A4A52" />
                <stop offset="100%" stopColor="#22303a" />
              </linearGradient>
            </defs>
            <path
              d="M24 4c8 6 12 12 12 20 0 8-5 14-12 14S12 32 12 24C12 16 16 10 24 4Z"
              fill="url(#lg-ink)"
            />
            <path d="M24 4c8 6 12 12 12 20 0 8-5 14-12 14" fill="none" stroke="#F7F1E6" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
            <circle cx="24" cy="38" r="2.2" fill="#F7F1E6" opacity="0.9" />
            <path d="M18 44h12" stroke="#F7F1E6" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
          </svg>
        </div>
        <h1 className="login-title">墨界 InkWorld</h1>
        <p className="login-sub">为 OC 创作者与世界观构建者打造的云端知识库</p>

        <div className="login-tabs">
          <button className={tab === 'login' ? 'on' : ''} onClick={() => { setTab('login'); setErr(''); }}>登录</button>
          <button className={tab === 'register' ? 'on' : ''} onClick={() => { setTab('register'); setErr(''); }}>创建账号</button>
        </div>

        <form className="login-form" onSubmit={submit}>
          <input className="login-input" placeholder="用户名" value={u} onChange={(e) => setU(e.target.value)} autoFocus />
          <input
            className="login-input"
            type="password"
            placeholder={tab === 'login' ? '密码' : '密码（至少 6 位）'}
            value={p}
            onChange={(e) => setP(e.target.value)}
          />
          {tab === 'register' && (
            <input className="login-input" type="password" placeholder="确认密码" value={p2} onChange={(e) => setP2(e.target.value)} />
          )}
          {tab === 'register' && codeRequired && (
            <input className="login-input" placeholder="邀请码" value={code} onChange={(e) => setCode(e.target.value)} />
          )}
          {tab === 'register' && !codeRequired && captcha && (
            <div className="login-captcha-row">
              <input
                className="login-input"
                placeholder={`验证码：${captcha.q}`}
                value={captchaInput}
                onChange={(e) => setCaptchaInput(e.target.value)}
                inputMode="numeric"
              />
              <button type="button" className="login-captcha-refresh" onClick={() => { setCaptchaInput(''); refreshCaptcha(); }} title="换一题">换一题</button>
            </div>
          )}
          {tab === 'register' && (
            <input className="login-input" type="email" placeholder="邮箱（选填，用于找回密码）" value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
          {tab === 'register' && (
            <label className="login-agree">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>我已阅读并同意<a href="#/privacy" target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>《隐私协议》</a></span>
            </label>
          )}
          {err && <div className="login-err">{err}</div>}
          <button className="login-btn" disabled={busy}>{busy ? '请稍候…' : tab === 'login' ? '登录' : '注册并进入'}</button>
        </form>

        {!isCloud && (
          <button className="login-guest" onClick={onEnter}>以游客身份直接体验</button>
        )}

        {!isCloud && accounts.length > 0 && (
          <div className="login-accounts">
            <div className="login-accounts-title">本机已注册的账号（点击直接进入）</div>
            {accounts.map((a) => (
              <button key={a.id} className="login-account-item" onClick={() => { switchAccount(a.id); onEnter(); }}>
                <span className="lia-avatar">{(a.username[0] || '?').toUpperCase()}</span>
                {a.username}
              </button>
            ))}
          </div>
        )}

        {tab === 'login' && (
          <button className="login-link" onClick={() => setForgotOpen(true)}>忘记密码？</button>
        )}
        {forgotOpen && <ForgotPassword onClose={() => setForgotOpen(false)} />}

        <p className="login-hint">
          {isCloud
            ? '账号与数据保存在你的服务器（多端互通）：任何设备登录同一账号即可看到同一份世界。'
            : '数据保存在当前浏览器、按账号隔离；注册账号后可整库导出/导入备份，换设备迁移。'}
        </p>
      </div>
    </div>
  );
}
