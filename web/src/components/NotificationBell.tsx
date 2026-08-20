import { useEffect, useState, useRef } from 'react';
import { api } from '../lib/api';

interface Notice {
  id: string;
  title: string;
  content: string;
  type: 'normal' | 'popup';
  createdAt: number;
}

export default function NotificationBell() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [popup, setPopup] = useState<Notice | null>(null);
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('inkworld:read_notices');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch { return new Set(); }
  });
  const ref = useRef<HTMLDivElement>(null);

  const unreadCount = notices.filter((n) => !readIds.has(n.id)).length;

  const loadNotices = async () => {
    try {
      const data = await api('/api/notices');
      setNotices(data.sort((a: Notice, b: Notice) => b.createdAt - a.createdAt));
    } catch {}
  };

  // 实时读取已读集合（避免轮询闭包捕获到陈旧 state 导致已读弹窗反复重弹）
  const readSet = () => {
    try {
      const saved = localStorage.getItem('inkworld:read_notices');
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  };

  const loadPopup = async () => {
    try {
      const data = await api('/api/notices/popup');
      if (data && !readSet().has(data.id)) {
        setPopup(data);
      }
    } catch {}
  };

  useEffect(() => {
    loadNotices();
    loadPopup();
    const timer = setInterval(() => { loadNotices(); loadPopup(); }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const markRead = (id: string) => {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    try { localStorage.setItem('inkworld:read_notices', JSON.stringify([...next])); } catch {}
  };

  const markAllRead = () => {
    const next = new Set(notices.map((n) => n.id));
    setReadIds(next);
    try { localStorage.setItem('inkworld:read_notices', JSON.stringify([...next])); } catch {}
  };

  const closePopup = () => {
    if (popup) markRead(popup.id);
    setPopup(null);
  };

  return (
    <>
      <div ref={ref} style={{ position: 'relative' }}>
        <button
          className="icon-btn"
          title="通知"
          onClick={() => setOpen((v) => !v)}
          style={{ position: 'relative' }}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          {unreadCount > 0 && (
            <span style={{
              position: 'absolute',
              top: 2,
              right: 2,
              width: 8,
              height: 8,
              background: '#e74c3c',
              borderRadius: '50%',
            }} />
          )}
        </button>

        {open && (
          <div style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: 8,
            width: 320,
            maxHeight: 400,
            overflowY: 'auto',
            background: 'var(--panel, #fff)',
            border: '1px solid var(--line, #e0e0e0)',
            borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            zIndex: 100,
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderBottom: '1px solid var(--line, #eee)',
            }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>官方通知</span>
              {unreadCount > 0 && (
                <button
                  onClick={markAllRead}
                  style={{ background: 'none', border: 'none', color: '#1a73e8', cursor: 'pointer', fontSize: 12 }}
                >
                  全部已读
                </button>
              )}
            </div>
            {notices.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: '#999', fontSize: 13 }}>
                暂无通知
              </div>
            )}
            {notices.map((n) => (
              <div
                key={n.id}
                onClick={() => markRead(n.id)}
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid var(--line, #f0f0f0)',
                  cursor: 'pointer',
                  background: readIds.has(n.id) ? 'transparent' : 'rgba(26,115,232,0.04)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  {!readIds.has(n.id) && (
                    <span style={{ width: 6, height: 6, background: '#1a73e8', borderRadius: '50%', flexShrink: 0 }} />
                  )}
                  <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--ink, #333)' }}>{n.title}</span>
                  {n.type === 'popup' && (
                    <span style={{
                      padding: '1px 6px',
                      borderRadius: 3,
                      fontSize: 10,
                      background: '#fef3c7',
                      color: '#92400e',
                    }}>
                      弹窗
                    </span>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-2, #666)', lineHeight: 1.5 }}>{n.content}</p>
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--ink-3, #999)' }}>
                  {new Date(n.createdAt).toLocaleString('zh-CN')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {popup && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px',
          boxSizing: 'border-box',
        }}>
          <div style={{
            background: 'var(--surface)',
            borderRadius: 16,
            padding: '32px 28px',
            maxWidth: 420,
            width: '90%',
            boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
            textAlign: 'center',
          }}>
            <div style={{
              width: 48,
              height: 48,
              background: '#e3f2fd',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
            }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1a73e8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: 18, color: '#1a1a2e' }}>{popup.title}</h3>
            <p style={{ margin: '0 0 20px', fontSize: 14, color: '#555', lineHeight: 1.6 }}>{popup.content}</p>
            <button
              onClick={closePopup}
              style={{
                padding: '10px 32px',
                background: '#1a73e8',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 500,
              }}
            >
              我知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
}
