import { useEffect, useState } from 'react';
import { API_BASE } from './lib/api';
import AdminLogin from './AdminLogin';

interface UserInfo {
  id: string;
  username: string;
  role: string;
  createdAt: number;
}

interface Stats {
  userCount: number;
  totalEntries: number;
  totalFolders: number;
  totalGraphs: number;
  totalTimelines: number;
  totalUploads: number;
}

interface Settings {
  siteName: string;
  allowRegister: boolean;
  signupMode: 'open' | 'invite';
  maxUsers: number;
  inviteCodes?: InviteCode[];
}

interface UserDb {
  id: string;
  entryCount: number;
  folderCount: number;
  graphCount: number;
  timelineCount: number;
  db: Record<string, unknown>;
}

type Tab = 'users' | 'stats' | 'load' | 'settings' | 'notices' | 'feedback';

interface Notice {
  id: string;
  title: string;
  content: string;
  type: 'normal' | 'popup';
  createdAt: number;
}

interface Feedback {
  id: string;
  type: 'bug' | 'suggestion';
  text: string;
  username: string;
  userId: string;
  createdAt: number;
  handled: boolean;
}

function getAdminToken() {
  try { return localStorage.getItem('inkworld:admin_token') || ''; } catch { return ''; }
}

async function adminApi(path: string, opts: { method?: string; body?: unknown } = {}) {
  const res = await fetch(API_BASE + path, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + getAdminToken(),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    let msg = '请求失败 (' + res.status + ')';
    try { const j = await res.json(); if (j && j.error) msg = j.error; } catch {}
    if (res.status === 401 || res.status === 403) {
      localStorage.removeItem('inkworld:admin_token');
    }
    throw new Error(msg);
  }
  return res.json();
}

interface LoadStats {
  cpu: number;
  mem: { total: number; used: number; percent: number };
  disk: { total: number; used: number; percent: number };
  loadavg: { m1: number; m5: number; m15: number };
  uptime: number;
  backendRss: number;
  online: number;
  rps: number;
  rpm: number;
  time: number;
}

const gb = (b: number) => (b / 1024 / 1024 / 1024).toFixed(1) + ' GB';
const fmtUptime = (s?: number) => {
  if (!s) return '—';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return (d > 0 ? d + ' 天 ' : '') + h + ' 小时 ' + m + ' 分';
};

function Gauge({ label, percent, sub }: { label: string; percent: number; sub?: string }) {
  const color = percent > 85 ? '#e74c3c' : percent > 65 ? '#e67e22' : '#2e7d32';
  return (
    <div style={{ background: '#f9f9f9', borderRadius: 10, padding: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#666', marginBottom: 8 }}>
        <span>{label}</span>
        <span style={{ fontWeight: 600, color }}>{percent}%</span>
      </div>
      <div style={{ height: 10, background: '#eaeaea', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: percent + '%', height: '100%', background: color, transition: 'width 0.4s' }} />
      </div>
      {sub && <div style={{ fontSize: 12, color: '#999', marginTop: 6 }}>{sub}</div>}
    </div>
  );
}

function Sparkline({ data, color = '#1a73e8' }: { data: number[]; color?: string }) {
  if (data.length < 2) return <div style={{ fontSize: 12, color: '#999', padding: '20px 0' }}>采集中…</div>;
  const w = 100, h = 30;
  const max = Math.max(...data, 100);
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - (v / max) * h;
      return x.toFixed(1) + ',' + y.toFixed(1);
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: '100%', height: 60 }}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface InviteCode {
  code: string;
  used: boolean;
  usedBy?: string;
  usedAt?: number;
}

export default function Admin({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [settings, setSettings] = useState<Settings>({
    siteName: '墨界 InkWorld', allowRegister: true, signupMode: 'open', maxUsers: 200 });
  const [selectedUser, setSelectedUser] = useState<UserDb | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [authed, setAuthed] = useState(() => !!getAdminToken());
  const [notices, setNotices] = useState<Notice[]>([]);
  const [editingNotice, setEditingNotice] = useState<Notice | null>(null);
  const [noticeForm, setNoticeForm] = useState({ title: '', content: '', type: 'normal' as 'normal' | 'popup', target: 'all' });
  const [feedbacks, setFeedbacks] = useState<Feedback[]>([]);
  const [load, setLoad] = useState<LoadStats | null>(null);
  const [loadHistory, setLoadHistory] = useState<number[]>([]);

  const showMsg = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500); };

  const loadUsers = async () => {
    setLoading(true);
    try { setUsers(await adminApi('/api/admin/users')); } catch (e: unknown) { showMsg('加载失败: ' + (e as Error).message); }
    setLoading(false);
  };

  const loadStats = async () => {
    setLoading(true);
    try { setStats(await adminApi('/api/admin/stats')); } catch (e: unknown) { showMsg('加载失败: ' + (e as Error).message); }
    setLoading(false);
  };

  const loadSettings = async () => {
    setLoading(true);
    try { setSettings(await adminApi('/api/admin/settings')); } catch (e: unknown) { showMsg('加载失败: ' + (e as Error).message); }
    setLoading(false);
  };

  const loadNotices = async () => {
    setLoading(true);
    try { setNotices(await adminApi('/api/admin/notices')); } catch (e: unknown) { showMsg('加载失败: ' + (e as Error).message); }
    setLoading(false);
  };

  const loadFeedbacks = async () => {
    setLoading(true);
    try { setFeedbacks(await adminApi('/api/admin/feedback')); } catch (e: unknown) { showMsg('加载失败: ' + (e as Error).message); }
    setLoading(false);
  };

  const toggleFeedback = async (id: string, handled: boolean) => {
    try {
      await adminApi('/api/admin/feedback/' + id, { method: 'PUT', body: { handled } });
      loadFeedbacks();
    } catch (e: unknown) { showMsg('操作失败: ' + (e as Error).message); }
  };

  const sendNotice = async () => {
    if (!noticeForm.title || !noticeForm.content) { showMsg('请填写标题和内容'); return; }
    try {
      await adminApi('/api/admin/notices', { method: 'POST', body: noticeForm });
      showMsg('通知已发送');
      setNoticeForm({ title: '', content: '', type: 'normal', target: 'all' });
      loadNotices();
    } catch (e: unknown) { showMsg('发送失败: ' + (e as Error).message); }
  };

  const saveNotice = async () => {
    if (!editingNotice) return;
    try {
      await adminApi('/api/admin/notices/' + editingNotice.id, { method: 'PUT', body: { title: editingNotice.title, content: editingNotice.content, type: editingNotice.type } });
      showMsg('通知已更新');
      setEditingNotice(null);
      loadNotices();
    } catch (e: unknown) { showMsg('更新失败: ' + (e as Error).message); }
  };

  const deleteNotice = async (id: string) => {
    if (!confirm('确定删除这条通知吗？')) return;
    try {
      await adminApi('/api/admin/notices/' + id, { method: 'DELETE' });
      showMsg('通知已删除');
      loadNotices();
    } catch (e: unknown) { showMsg('删除失败: ' + (e as Error).message); }
  };

  const viewUserDb = async (id: string) => {
    setLoading(true);
    try { setSelectedUser(await adminApi('/api/admin/users/' + id + '/db')); } catch (e: unknown) { showMsg('加载失败: ' + (e as Error).message); }
    setLoading(false);
  };

  const deleteUser = async (id: string, username: string) => {
    if (!confirm('确定删除用户「' + username + '」吗？此操作不可恢复，将同时删除该用户的所有数据！')) return;
    try {
      await adminApi('/api/admin/users/' + id, { method: 'DELETE' });
      showMsg('用户已删除');
      loadUsers();
    } catch (e: unknown) { showMsg('删除失败: ' + (e as Error).message); }
  };

  const setRole = async (id: string, role: string) => {
    try {
      await adminApi('/api/admin/users/' + id + '/role', { method: 'PUT', body: { role } });
      showMsg('角色已更新');
      loadUsers();
    } catch (e: unknown) { showMsg('操作失败: ' + (e as Error).message); }
  };

  const saveSettings = async () => {
    try {
      const updated = await adminApi('/api/admin/settings', { method: 'PUT', body: settings });
      setSettings(updated.settings);
      showMsg('设置已保存');
    } catch (e: unknown) { showMsg('保存失败: ' + (e as Error).message); }
  };

  const refreshInviteCodes = async () => {
    if (!confirm('刷新后将生成全新 10 个邀请码，当前所有邀请码（含已发出的）立即全部失效。确定刷新？')) return;
    try {
      const r = (await adminApi('/api/admin/invite-codes')) as { codes: InviteCode[] };
      setSettings((prev) => ({ ...prev, inviteCodes: r.codes }));
      showMsg('已刷新，生成 10 个新邀请码');
    } catch (e: unknown) { showMsg('刷新失败: ' + (e as Error).message); }
  };

  const copyInviteCode = (c: string) => {
    try {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(c).catch(() => {});
      } else {
        const ta = document.createElement('textarea');
        ta.value = c;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
    } catch { /* ignore */ }
    showMsg('已复制 ' + c);
  };

  const doLogout = () => {
    localStorage.removeItem('inkworld:admin_token');
    setAuthed(false);
  };

  useEffect(() => {
    if (!authed) return;
    if (tab === 'users') loadUsers();
    else if (tab === 'stats') loadStats();
    else if (tab === 'settings') loadSettings();
    else if (tab === 'notices') { loadNotices(); loadUsers(); }
    else if (tab === 'feedback') { loadFeedbacks(); }
  }, [tab, authed]);

  // 实时监控：进入「实时监控」标签后每 3 秒轮询一次
  useEffect(() => {
    if (!authed || tab !== 'load') return;
    let alive = true;
    const tick = async () => {
      try {
        const d = (await adminApi('/api/admin/stats/load')) as LoadStats;
        if (!alive) return;
        setLoad(d);
        setLoadHistory((h) => [...h, d.cpu].slice(-40));
      } catch {
        /* 保留上一次数据，网络抖动不闪烁 */
      }
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tab, authed]);

  const tabs: { key: Tab; label: string }[] = [
    { key: 'users', label: '用户管理' },
    { key: 'stats', label: '数据统计' },
    { key: 'load', label: '实时监控' },
    { key: 'notices', label: '通知管理' },
    { key: 'feedback', label: '用户反馈' },
    { key: 'settings', label: '系统设置' },
  ];

  if (!authed) {
    return <AdminLogin onLogin={() => setAuthed(true)} />;
  }

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '24px 20px', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button onClick={onBack} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', fontSize: 14 }}>
            ← 返回
          </button>
          <h1 style={{ margin: 0, fontSize: 22 }}>管理后台</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 13, color: '#666' }}>admin</span>
          <button onClick={doLogout} style={{ background: 'none', border: '1px solid #e74c3c', color: '#e74c3c', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 13 }}>
            退出
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 0, marginBottom: 20, borderBottom: '2px solid #eee' }}>
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setSelectedUser(null); }}
            style={{
              padding: '10px 20px',
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: tab === t.key ? 600 : 400,
              color: tab === t.key ? '#1a73e8' : '#666',
              borderBottom: tab === t.key ? '2px solid #1a73e8' : '2px solid transparent',
              marginBottom: -2,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && (
        <div style={{ padding: '10px 16px', marginBottom: 16, background: '#e8f5e9', borderRadius: 8, fontSize: 14, color: '#2e7d32' }}>
          {msg}
        </div>
      )}

      {loading && <div style={{ textAlign: 'center', padding: 40, color: '#999' }}>加载中...</div>}

      {!loading && tab === 'users' && !selectedUser && (
        <div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#f5f5f5', textAlign: 'left' }}>
                <th style={{ padding: '10px 12px', borderBottom: '1px solid #eee' }}>用户名</th>
                <th style={{ padding: '10px 12px', borderBottom: '1px solid #eee' }}>角色</th>
                <th style={{ padding: '10px 12px', borderBottom: '1px solid #eee' }}>注册时间</th>
                <th style={{ padding: '10px 12px', borderBottom: '1px solid #eee' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderBottom: '1px solid #f0f0f0' }}>
                  <td style={{ padding: '10px 12px' }}>{u.username}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <span style={{
                      padding: '2px 8px',
                      borderRadius: 4,
                      fontSize: 12,
                      background: u.role === 'admin' ? '#e3f2fd' : '#f5f5f5',
                      color: u.role === 'admin' ? '#1565c0' : '#666',
                    }}>
                      {u.role === 'admin' ? '管理员' : '用户'}
                    </span>
                  </td>
                  <td style={{ padding: '10px 12px', color: '#999' }}>
                    {new Date(u.createdAt).toLocaleDateString('zh-CN')}
                  </td>
                  <td style={{ padding: '10px 12px', display: 'flex', gap: 8 }}>
                    <button
                      onClick={() => viewUserDb(u.id)}
                      style={{ padding: '4px 10px', border: '1px solid #ddd', borderRadius: 4, background: '#fff', cursor: 'pointer', fontSize: 13 }}
                    >
                      查看数据
                    </button>
                    {u.role !== 'admin' ? (
                      <button
                        onClick={() => setRole(u.id, 'admin')}
                        style={{ padding: '4px 10px', border: '1px solid #1a73e8', borderRadius: 4, background: '#e3f2fd', color: '#1a73e8', cursor: 'pointer', fontSize: 13 }}
                      >
                        设为管理员
                      </button>
                    ) : (
                      <button
                        onClick={() => setRole(u.id, 'user')}
                        style={{ padding: '4px 10px', border: '1px solid #e67e22', borderRadius: 4, background: '#fff3e0', color: '#e67e22', cursor: 'pointer', fontSize: 13 }}
                      >
                        取消管理员
                      </button>
                    )}
                    <button
                      onClick={() => deleteUser(u.id, u.username)}
                      style={{ padding: '4px 10px', border: '1px solid #e74c3c', borderRadius: 4, background: '#fff', color: '#e74c3c', cursor: 'pointer', fontSize: 13 }}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && tab === 'users' && selectedUser && (
        <div>
          <button
            onClick={() => setSelectedUser(null)}
            style={{ marginBottom: 16, padding: '6px 12px', border: '1px solid #ddd', borderRadius: 6, background: '#fff', cursor: 'pointer', fontSize: 14 }}
          >
            ← 返回用户列表
          </button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 20 }}>
            {[
              { label: '条目数', value: selectedUser.entryCount },
              { label: '文件夹', value: selectedUser.folderCount },
              { label: '关系网', value: selectedUser.graphCount },
              { label: '时间轴', value: selectedUser.timelineCount },
            ].map((item) => (
              <div key={item.label} style={{ background: '#f9f9f9', borderRadius: 8, padding: '16px', textAlign: 'center' }}>
                <div style={{ fontSize: 24, fontWeight: 700, color: '#1a73e8' }}>{item.value}</div>
                <div style={{ fontSize: 13, color: '#999', marginTop: 4 }}>{item.label}</div>
              </div>
            ))}
          </div>
          <details>
            <summary style={{ cursor: 'pointer', fontSize: 14, color: '#666', marginBottom: 8 }}>查看原始数据 (JSON)</summary>
            <pre style={{ background: '#f5f5f5', padding: 16, borderRadius: 8, overflow: 'auto', maxHeight: 400, fontSize: 12 }}>
              {JSON.stringify(selectedUser.db, null, 2)}
            </pre>
          </details>
        </div>
      )}

      {!loading && tab === 'stats' && stats && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 }}>
            {[
              { label: '用户总数', value: stats.userCount },
              { label: '条目总数', value: stats.totalEntries },
              { label: '文件夹总数', value: stats.totalFolders },
              { label: '关系网总数', value: stats.totalGraphs },
              { label: '时间轴总数', value: stats.totalTimelines },
              { label: '上传文件数', value: stats.totalUploads },
            ].map((item) => (
              <div key={item.label} style={{ background: '#f9f9f9', borderRadius: 10, padding: '20px', textAlign: 'center' }}>
                <div style={{ fontSize: 32, fontWeight: 700, color: '#1a73e8' }}>{item.value}</div>
                <div style={{ fontSize: 14, color: '#999', marginTop: 6 }}>{item.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && tab === 'load' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>实时负载监控</h3>
            <span style={{ fontSize: 12, color: '#999' }}>
              每 3 秒刷新{load ? ' · ' + new Date(load.time).toLocaleTimeString('zh-CN') : ''}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 20 }}>
            <Gauge label="CPU 使用率" percent={load?.cpu ?? 0} sub="采样自 /proc/stat（180ms 间隔）" />
            <Gauge label="内存使用率" percent={load?.mem.percent ?? 0} sub={load ? gb(load.mem.used) + ' / ' + gb(load.mem.total) : ''} />
            <Gauge label="磁盘使用率" percent={load?.disk.percent ?? 0} sub={load ? gb(load.disk.used) + ' / ' + gb(load.disk.total) : ''} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
            <div style={{ background: '#f9f9f9', borderRadius: 10, padding: 18 }}>
              <div style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>CPU 趋势（近 {loadHistory.length} 次采样）</div>
              <Sparkline data={loadHistory} />
            </div>
            <div style={{ background: '#f9f9f9', borderRadius: 10, padding: 18 }}>
              <div style={{ fontSize: 13, color: '#666', marginBottom: 10 }}>系统概览</div>
              <div style={{ fontSize: 14, lineHeight: 2 }}>
                <div>负载（1/5/15 分钟）：<b>{load?.loadavg.m1}</b> / {load?.loadavg.m5} / {load?.loadavg.m15}</div>
                <div>系统运行时间：<b>{fmtUptime(load?.uptime)}</b></div>
                <div>后端进程内存：<b>{load ? gb(load.backendRss) : '—'}</b></div>
                <div>在线用户数（近 6 分钟活跃）：<b>{load?.online ?? 0}</b></div>
                <div>请求速率：<b>{load?.rpm ?? 0}</b> 次/分（{load?.rps ?? 0} 次/秒）</div>
              </div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#999' }}>
            提示：持续 CPU&gt;70% 或内存快满、且负载（1 分钟）长期高于 CPU 核数（2），说明快到瓶颈，可考虑升级 Lighthouse 套餐或把数据从 JSON 文件迁到数据库。
          </div>
        </div>
      )}

      {!loading && tab === 'settings' && (
        <div style={{ maxWidth: 480 }}>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', fontSize: 14, fontWeight: 500, marginBottom: 6, color: '#333' }}>网站名称</label>
            <input
              type="text"
              value={settings.siteName}
              onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
              style={{ width: '100%', padding: '10px 12px', border: '1px solid #ddd', borderRadius: 6, fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.allowRegister}
                onChange={(e) => setSettings({ ...settings, allowRegister: e.target.checked })}
                style={{ width: 18, height: 18 }}
              />
              允许新用户注册
            </label>
          </div>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', fontSize: 14, fontWeight: 500, marginBottom: 6, color: '#333' }}>注册方式</label>
            <div style={{ display: 'flex', gap: 10 }}>
              {(['open', 'invite'] as const).map((m) => (
                <label
                  key={m}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 12px',
                    border: settings.signupMode === m ? '2px solid #1a73e8' : '1px solid #ddd',
                    borderRadius: 8,
                    cursor: 'pointer',
                    fontSize: 13,
                    background: settings.signupMode === m ? '#eef4fd' : '#fff',
                  }}
                >
                  <input
                    type="radio"
                    name="signupMode"
                    checked={settings.signupMode === m}
                    onChange={() => setSettings({ ...settings, signupMode: m })}
                  />
                  {m === 'open' ? '开放注册' : '邀请码注册'}
                </label>
              ))}
            </div>
            <div style={{ fontSize: 12, color: '#888', marginTop: 8 }}>
              {settings.signupMode === 'open'
                ? '任何人可直接注册：需通过算术验证码，同一 IP 每天最多注册 3 个账号、每小时最多尝试 10 次，防止机器人灌号。'
                : '仅凭一次性邀请码注册（每个码只能用一次）；旧码保留，切回邀请码模式即可继续使用。'}
            </div>
          </div>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', fontSize: 14, fontWeight: 500, marginBottom: 6, color: '#333' }}>注册人数上限</label>
            <input
              type="number"
              min={0}
              value={settings.maxUsers}
              onChange={(e) => setSettings({ ...settings, maxUsers: Math.max(0, parseInt(e.target.value || '0', 10) || 0) })}
              style={{ width: 160, padding: '10px 12px', border: '1px solid #ddd', borderRadius: 6, fontSize: 14, boxSizing: 'border-box' }}
            />
            <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>达到该人数后新用户无法注册；填 0 表示不限制。</div>
          </div>
          {settings.signupMode === 'invite' && (
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', fontSize: 14, fontWeight: 500, marginBottom: 6, color: '#333' }}>
              一次性注册邀请码（剩余 {(settings.inviteCodes || []).filter((c) => !c.used).length} 个可用）
            </label>
            {settings.inviteCodes && settings.inviteCodes.length > 0 ? (
              <div style={{ marginBottom: 8 }}>
                {settings.inviteCodes.map((c) => (
                  <div
                    key={c.code}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#f9f9f9', border: '1px solid #eee', borderRadius: 6, padding: '6px 10px', marginBottom: 6, opacity: c.used ? 0.65 : 1 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <code style={{ fontSize: 14, fontWeight: 600, fontFamily: 'monospace', textDecoration: c.used ? 'line-through' : 'none' }}>{c.code}</code>
                      {c.used ? (
                        <span style={{ fontSize: 11, padding: '1px 8px', borderRadius: 4, background: '#fdecea', color: '#c0392b' }}>已使用</span>
                      ) : (
                        <span style={{ fontSize: 11, padding: '1px 8px', borderRadius: 4, background: '#e8f5e9', color: '#2e7d32' }}>未使用</span>
                      )}
                    </div>
                    {c.used ? (
                      <span style={{ fontSize: 11, color: '#999' }}>
                        {c.usedBy || '已使用'}{c.usedAt ? ' · ' + new Date(c.usedAt).toLocaleString('zh-CN') : ''}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => copyInviteCode(c.code)}
                        style={{ padding: '2px 10px', background: '#eef2f7', border: '1px solid #ddd', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                      >
                        复制
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: '#999', fontSize: 13, padding: '8px 0' }}>还没有可用邀请码，点下方按钮刷新生成。</div>
            )}
            <button
              type="button"
              onClick={refreshInviteCodes}
              style={{ padding: '6px 16px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
            >
              🔄 刷新 10 个邀请码
            </button>
            <div style={{ fontSize: 12, color: '#888', marginTop: 8 }}>
              刷新页面不会改变邀请码，只有点击上方「刷新」按钮才会生成全新 10 个；每个邀请码只能注册一次，使用后自动标注为「已使用」。
            </div>
          </div>
          )}
          <button
            onClick={saveSettings}
            style={{ padding: '10px 24px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 15, fontWeight: 500 }}
          >
            保存设置
          </button>
        </div>
      )}

      {!loading && tab === 'notices' && (
        <div>
          <div style={{ background: '#f9f9f9', borderRadius: 10, padding: 20, marginBottom: 24 }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16 }}>发送新通知</h3>
            <div style={{ marginBottom: 12 }}>
              <input
                type="text"
                placeholder="通知标题"
                value={noticeForm.title}
                onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
                style={{ width: '100%', padding: '10px 12px', border: '1px solid #ddd', borderRadius: 6, fontSize: 14, boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: 12 }}>
              <textarea
                placeholder="通知内容"
                value={noticeForm.content}
                onChange={(e) => setNoticeForm({ ...noticeForm, content: e.target.value })}
                rows={3}
                style={{ width: '100%', padding: '10px 12px', border: '1px solid #ddd', borderRadius: 6, fontSize: 14, boxSizing: 'border-box', resize: 'vertical' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="noticeType"
                  checked={noticeForm.type === 'normal'}
                  onChange={() => setNoticeForm({ ...noticeForm, type: 'normal' })}
                />
                普通通知
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="noticeType"
                  checked={noticeForm.type === 'popup'}
                  onChange={() => setNoticeForm({ ...noticeForm, type: 'popup' })}
                />
                弹窗通知
              </label>
              <select
                value={noticeForm.target}
                onChange={(e) => setNoticeForm({ ...noticeForm, target: e.target.value })}
                style={{ padding: '6px 10px', border: '1px solid #ddd', borderRadius: 6, fontSize: 13, cursor: 'pointer' }}
              >
                <option value="all">📢 全体用户</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>👤 {u.username}</option>
                ))}
              </select>
              <button
                onClick={sendNotice}
                style={{ marginLeft: 'auto', padding: '8px 20px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 14, fontWeight: 500 }}
              >
                发送通知
              </button>
            </div>
          </div>

          <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>历史通知</h3>
          {notices.length === 0 && <div style={{ color: '#999', fontSize: 14, padding: 20, textAlign: 'center' }}>暂无通知</div>}
          {notices.map((n) => (
            <div key={n.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 8, padding: 16, marginBottom: 12 }}>
              {editingNotice && editingNotice.id === n.id ? (
                <div>
                  <div style={{ marginBottom: 10 }}>
                    <input
                      type="text"
                      value={editingNotice.title}
                      onChange={(e) => setEditingNotice({ ...editingNotice, title: e.target.value })}
                      style={{ width: '100%', padding: '8px 10px', border: '1px solid #ddd', borderRadius: 6, fontSize: 14, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <textarea
                      value={editingNotice.content}
                      onChange={(e) => setEditingNotice({ ...editingNotice, content: e.target.value })}
                      rows={3}
                      style={{ width: '100%', padding: '8px 10px', border: '1px solid #ddd', borderRadius: 6, fontSize: 14, boxSizing: 'border-box', resize: 'vertical' }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        checked={editingNotice.type === 'normal'}
                        onChange={() => setEditingNotice({ ...editingNotice, type: 'normal' })}
                      />
                      普通
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        checked={editingNotice.type === 'popup'}
                        onChange={() => setEditingNotice({ ...editingNotice, type: 'popup' })}
                      />
                      弹窗
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      onClick={saveNotice}
                      style={{ padding: '6px 14px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 13 }}
                    >
                      保存
                    </button>
                    <button
                      onClick={() => setEditingNotice(null)}
                      style={{ padding: '6px 14px', background: '#f5f5f5', border: '1px solid #ddd', borderRadius: 4, cursor: 'pointer', fontSize: 13 }}
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 15 }}>{n.title}</span>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: 4,
                        fontSize: 11,
                        background: n.type === 'popup' ? '#fef3c7' : '#e3f2fd',
                        color: n.type === 'popup' ? '#92400e' : '#1565c0',
                      }}>
                        {n.type === 'popup' ? '弹窗' : '普通'}
                      </span>
                    </div>
                    <span style={{ fontSize: 12, color: '#999' }}>{new Date(n.createdAt).toLocaleString('zh-CN')}</span>
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: 14, color: '#555', lineHeight: 1.5 }}>{n.content}</p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      onClick={() => setEditingNotice({ ...n })}
                      style={{ padding: '4px 10px', border: '1px solid #ddd', borderRadius: 4, background: '#fff', cursor: 'pointer', fontSize: 12 }}
                    >
                      编辑
                    </button>
                    <button
                      onClick={() => deleteNotice(n.id)}
                      style={{ padding: '4px 10px', border: '1px solid #e74c3c', borderRadius: 4, background: '#fff', color: '#e74c3c', cursor: 'pointer', fontSize: 12 }}
                    >
                      删除
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && tab === 'feedback' && (
        <div>
          <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>用户提交的反馈（{feedbacks.filter((f) => !f.handled).length} 条未处理 / 共 {feedbacks.length} 条）</h3>
          {feedbacks.length === 0 && <div style={{ color: '#999', fontSize: 14, padding: 20, textAlign: 'center' }}>暂无反馈</div>}
          {feedbacks.map((f) => (
            <div key={f.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 8, padding: 16, marginBottom: 12, opacity: f.handled ? 0.6 : 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{
                    padding: '2px 8px', borderRadius: 4, fontSize: 11,
                    background: f.type === 'bug' ? '#fdecea' : '#e8f5e9',
                    color: f.type === 'bug' ? '#c0392b' : '#2e7d32',
                  }}>
                    {f.type === 'bug' ? 'Bug' : '建议'}
                  </span>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{f.username}</span>
                  {f.handled && <span style={{ fontSize: 11, color: '#2e7d32' }}>✓ 已处理</span>}
                </div>
                <span style={{ fontSize: 12, color: '#999' }}>{new Date(f.createdAt).toLocaleString('zh-CN')}</span>
              </div>
              <p style={{ margin: '0 0 10px', fontSize: 14, color: '#333', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{f.text}</p>
              <button
                onClick={() => toggleFeedback(f.id, !f.handled)}
                style={{ padding: '4px 12px', border: '1px solid ' + (f.handled ? '#ddd' : '#2e7d32'), borderRadius: 4, background: '#fff', color: f.handled ? '#666' : '#2e7d32', cursor: 'pointer', fontSize: 12 }}
              >
                {f.handled ? '标记为未处理' : '标记为已处理'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
