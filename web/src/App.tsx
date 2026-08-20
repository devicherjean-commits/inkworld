import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { useStore, pathOf } from './store';
import { type Entry } from './types';
import { Sidebar } from './components/Sidebar';
import EditorPane from './editor/EditorPane';
import { StylePanel } from './panels/StylePanel';
import { GraphView } from './panels/GraphView';
import { TimelineView } from './panels/TimelineView';
import { SharePanel } from './panels/SharePanel';
import { ShareView } from './ShareView';
import GlobalSearch from './components/GlobalSearch';
import NotificationBell from './components/NotificationBell';
import SaveButton from './components/SaveButton';
import Login from './components/Login';
import Admin from './Admin';
import Icon from './components/Icon';
import Privacy from './Privacy';
import Settings, { initAppearance } from './Settings';
import Feedback from './Feedback';
import { ErrorBoundary } from './components/ErrorBoundary';
import MobileNotebook from './components/MobileNotebook';
import { MobileGraph } from './components/MobileGraph';
import { MobileTimeline } from './components/MobileTimeline';
import { GUEST_ACCOUNT_ID } from './types';
import { getCloudUser, isCloud, api } from './lib/api';

type Route = { kind: 'app' } | { kind: 'share'; id: string } | { kind: 'admin' } | { kind: 'privacy' };

function parseHash(): Route {
  if (location.hash.match(/^#\/admin/)) return { kind: 'admin' };
  if (location.hash.match(/^#\/privacy/)) return { kind: 'privacy' };
  const m = location.hash.match(/^#\/s\/(.+)$/);
  return m ? { kind: 'share', id: m[1] } : { kind: 'app' };
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [entered, setEntered] = useState(() => (isCloud ? !!getCloudUser() : localStorage.getItem('inkworld:entered') === '1'));
  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => { initAppearance(); }, []);

  if (route.kind === 'admin') return <Admin onBack={() => { window.location.hash = ''; setRoute({ kind: 'app' }); }} />;
  if (route.kind === 'privacy') return <Privacy />;
  if (route.kind === 'share') return <ShareView shareId={route.id} />;
  if (!entered) {
    return (
      <Login
        onEnter={() => {
          if (!isCloud) localStorage.setItem('inkworld:entered', '1');
          setEntered(true);
        }}
      />
    );
  }
  return (
    <ErrorBoundary>
      <Workspace
        onLogout={() => {
          if (!isCloud) localStorage.removeItem('inkworld:entered');
          setEntered(false);
        }}
      />
    </ErrorBoundary>
  );
}

function Workspace({ onLogout }: { onLogout: () => void }) {
  const db = useStore((s) => s.db);
  const activeId = useStore((s) => s.activeEntryId);
  const entry = activeId ? (db.nodes[activeId] as Entry | undefined) : undefined;
  const rightPanel = useStore((s) => s.rightPanel);
  const setRightPanel = useStore((s) => s.setRightPanel);
  const sync = useStore((s) => s.sync);
  const history = useStore((s) => s.history);
  const historyIndex = useStore((s) => s.historyIndex);
  const undoDepth = useStore((s) => s.undoStack.length);
  const redoDepth = useStore((s) => s.redoStack.length);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);

  const [sideCollapsed, setSideCollapsed] = useState(() => window.innerWidth < 900);
  const [mainView, setMainView] = useState<'editor' | 'graph' | 'timeline' | 'me'>('editor');
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 900);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  const [lbClosing, setLbClosing] = useState(false);
  const closeLightbox = () => {
    setLbClosing(true);
    window.setTimeout(() => { setLightbox(null); setLbClosing(false); }, 170);
  };
  const [searchOpen, setSearchOpen] = useState(false);
  const [accOpen, setAccOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const currentAccountId = useStore((s) => s.currentAccountId);
  const accounts = useStore((s) => s.accounts);
  const switchAccount = useStore((s) => s.switchAccount);
  const logoutAccount = useStore((s) => s.logoutAccount);
  const exportAccount = useStore((s) => s.exportAccount);
  const importAccount = useStore((s) => s.importAccount);

  const toast = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2200);
  }, []);

  const doExport = () => {
    const json = exportAccount();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inkworld-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setAccOpen(false);
    toast('备份已导出');
  };

  const doImport = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    void f.text().then((txt) => {
      const ok = importAccount(txt);
      setAccOpen(false);
      toast(ok ? '备份已导入' : '导入失败：文件格式不正确');
    });
    e.target.value = '';
  };

  const doLogout = () => {
    logoutAccount();
    setAccOpen(false);
    onLogout();
  };

  const doDeleteAccount = async () => {
    if (!window.confirm('确定要注销账号吗？此操作会永久删除你的账号和全部数据（条目、关系网、时间轴、上传文件），且无法恢复。')) return;
    try {
      await api('/api/account', { method: 'DELETE' });
      logoutAccount();
      setAccOpen(false);
      onLogout();
    } catch (e) {
      alert('注销失败：' + ((e as Error).message || '未知错误'));
    }
  };

  const accountMenu = (
    <div className="acc-menu">
      <div className="acc-head">
        {isCloud
          ? (getCloudUser() ?? '未登录')
          : currentAccountId === GUEST_ACCOUNT_ID
            ? '游客模式'
            : (accounts.find((a) => a.id === currentAccountId)?.username ?? currentAccountId)}
      </div>
      {!isCloud && accounts.map((a) => (
        <button
          key={a.id}
          className={a.id === currentAccountId ? 'on' : ''}
          onClick={() => {
            switchAccount(a.id);
            setAccOpen(false);
            toast(`已切换到 ${a.username}`);
          }}
        >
          {a.username}
        </button>
      ))}
      {!isCloud && accounts.length > 0 && <div className="acc-divider" />}
      <button onClick={() => { setAccOpen(false); setSettingsOpen(true); }}>
        <Icon name="settings" size={15} /> 设置
      </button>
      <button onClick={doExport}>导出备份（JSON）</button>
      <label className="acc-file">
        导入备份
        <input type="file" accept="application/json,.json" onChange={doImport} hidden />
      </label>
      <button className="danger" onClick={doLogout}>退出登录</button>
      <button className="danger" onClick={doDeleteAccount}>注销账号（删除全部数据）</button>
      <div className="acc-divider" />
      <button onClick={() => { setAccOpen(false); setFeedbackOpen(true); }}>反馈 / 建议</button>
    </div>
  );

  useEffect(() => {
    const on = (e: Event) => {
      // 手机端：打开图片预览时让编辑器失焦，收起输入法键盘
      const ae = document.activeElement as HTMLElement | null;
      if (ae && (ae.isContentEditable || ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) ae.blur();
      setLbClosing(false);
      setLightbox((e as CustomEvent).detail);
    };
    window.addEventListener('ink-lightbox', on);
    return () => window.removeEventListener('ink-lightbox', on);
  }, []);

  // 跨模块（如 store）通过事件触发轻提示
  useEffect(() => {
    const on = (e: Event) => toast((e as CustomEvent).detail);
    window.addEventListener('ink-toast', on);
    return () => window.removeEventListener('ink-toast', on);
  }, [toast]);

  // 云端模式：进入工作区时拉取服务器数据
  useEffect(() => {
    if (isCloud) void useStore.getState().hydrateCloud();
  }, []);

  // 深色模式与「页面样式」的「暗夜 · 墨蓝护眼」模板合并：
  // 页面样式背景为暗夜底色 #1E2230 即视为深色模式（跟随云端同步，任何设备/刷新都一致）。
  // 登录/开始界面仍由 initAppearance 的 localStorage 标志先行生效。
  const pageStyle = useStore((s) => s.db.pageStyle);
  useEffect(() => {
    document.body.classList.toggle('dark', pageStyle?.background === '#1E2230');
  }, [pageStyle]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        setSideCollapsed((v) => !v);
      }
      // 撤销 / 重做：在输入框或编辑器内聚焦时交给原生处理，避免冲突
      if (mod && (e.key === 'z' || e.key === 'Z' || e.key === 'y' || e.key === 'Y')) {
        const ae = document.activeElement as HTMLElement | null;
        const editable =
          !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
        if (editable) return;
        // 输入框里用 ⌘Z 可能触发浏览器原生撤销，仍拦下以防操作到 db 之外的内容
        e.preventDefault();
        if (e.key === 'y' || e.key === 'Y' || e.shiftKey) useStore.getState().redo();
        else useStore.getState().undo();
      }
      if (e.key === 'Escape') closeLightbox();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entry]);

  const crumbs = activeId ? pathOf(db, activeId) : [];
  const [graphId, setGraphId] = useState<string | null>(() => Object.keys(db.graphs)[0] || null);
  const [timelineId, setTimelineId] = useState<string | null>(() => Object.keys(db.timelines)[0] || null);
  const [graphMenuOpen, setGraphMenuOpen] = useState(false);
  const [timelineMenuOpen, setTimelineMenuOpen] = useState(false);

  const createNewGraph = () => {
    const name = prompt('新建关系网名称', '关系网 ' + (Object.keys(db.graphs).length + 1));
    if (name) {
      const id = useStore.getState().createGraph(name);
      setGraphId(id);
      setGraphMenuOpen(false);
      setMainView('graph');
    }
  };
  const createNewTimeline = () => {
    const name = prompt('新建时间轴名称', '时间轴 ' + (Object.keys(db.timelines).length + 1));
    if (name) {
      const id = useStore.getState().createTimeline(name);
      useStore.getState().addLine(id, '主线');
      setTimelineId(id);
      setTimelineMenuOpen(false);
      setMainView('timeline');
    }
  };
  const openGraph = () => {
    const keys = Object.keys(db.graphs);
    if (!keys.length) {
      const id = useStore.getState().createGraph('人物关系网');
      setGraphId(id);
    } else if (!graphId || !db.graphs[graphId]) {
      setGraphId(keys[0]);
    }
    setMainView('graph');
    setRightPanel('none');
  };
  const openTimeline = () => {
    const keys = Object.keys(db.timelines);
    if (!keys.length) {
      const id = useStore.getState().createTimeline('时间轴');
      useStore.getState().addLine(id, '主线');
      setTimelineId(id);
    } else if (!timelineId || !db.timelines[timelineId]) {
      setTimelineId(keys[0]);
    }
    setMainView('timeline');
    setRightPanel('none');
  };
  // 手机端底部标签栏切换视图
  const switchMobileView = (v: 'editor' | 'graph' | 'timeline' | 'me') => {
    setRightPanel('none');
    if (v === 'editor') {
      // 手机端正文 = 便签列表首页；先回到列表（关闭已打开的篇），再切视图
      useStore.getState().setActiveEntry(null);
      setMainView('editor');
    }
    else if (v === 'graph') openGraph();
    else if (v === 'timeline') openTimeline();
    else setMainView('me');
  };

  return (
    <div className="app">
      <Sidebar collapsed={sideCollapsed} onToggleMobile={() => setSideCollapsed(true)} />
      {!sideCollapsed && <div className="mobile-mask" onClick={() => setSideCollapsed(true)} />}

      <div className="main">
        <div className="topbar">
          <button className="icon-btn desktop-only" title="侧栏 (⌘\)" onClick={() => setSideCollapsed((v) => !v)}>
            <Icon name="menu" size={17} />
          </button>
          <button className="icon-btn desktop-only" title="后退" disabled={historyIndex <= 0} onClick={() => useStore.getState().goBack()}>
            <Icon name="back" size={16} />
          </button>
          <button
            className="icon-btn desktop-only"
            title="前进"
            disabled={historyIndex >= history.length - 1}
            onClick={() => useStore.getState().goForward()}
          >
            <Icon name="forward" size={16} />
          </button>

          <button
            className="icon-btn desktop-only"
            title="撤销 (⌘Z)"
            disabled={undoDepth === 0}
            onClick={() => undo()}
          >
            <Icon name="undo" size={16} />
          </button>
          <button
            className="icon-btn desktop-only"
            title="重做 (⌘⇧Z)"
            disabled={redoDepth === 0}
            onClick={() => redo()}
          >
            <Icon name="redo" size={16} />
          </button>

          <button className="icon-btn desktop-only" title="回到开始页" onClick={() => useStore.getState().setActiveEntry(null)}>
            <Icon name="home" size={17} />
          </button>

          <div className="crumbs">
            {mainView === 'editor' ? (
              crumbs.length ? (
                crumbs.map((n, i) => (
                  <span key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                    {i > 0 && <span className="crumb-sep">/</span>}
                    <b>{n.kind === 'folder' ? n.name : n.title || '无题'}</b>
                  </span>
                ))
              ) : (
                <b>墨界</b>
              )
            ) : mainView === 'graph' ? (
              <>
                <div onClick={() => setGraphMenuOpen((v) => !v)} style={{ position: 'relative', cursor: 'pointer' }}>
                  {graphId && db.graphs[graphId] ? db.graphs[graphId].name : '人物关系网'} <span style={{ fontSize: 10 }}>▾</span>
                </div>
                {graphMenuOpen && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, padding: 4, zIndex: 20, minWidth: 160, boxShadow: 'var(--shadow-m)' }}>
                    {Object.values(db.graphs).map((g) => (
                      <button key={g.id} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none', background: graphId === g.id ? 'var(--ink-1)' : 'transparent', cursor: 'pointer', borderRadius: 4, fontSize: 13 }}
                        onClick={() => { setGraphId(g.id); setGraphMenuOpen(false); setMainView('graph'); }}>
                        {g.name}
                      </button>
                    ))}
                    <div style={{ borderTop: '1px solid var(--line)', margin: '4px 0' }} />
                    <button style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, fontSize: 13, color: 'var(--ink-2)' }}
                      onClick={createNewGraph}>+ 新建关系网</button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div onClick={() => setTimelineMenuOpen((v) => !v)} style={{ position: 'relative', cursor: 'pointer' }}>
                  {timelineId && db.timelines[timelineId] ? db.timelines[timelineId].name : '多线并行时间轴'} <span style={{ fontSize: 10 }}>▾</span>
                </div>
                {timelineMenuOpen && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 8, padding: 4, zIndex: 20, minWidth: 160, boxShadow: 'var(--shadow-m)' }}>
                    {Object.values(db.timelines).map((t) => (
                      <button key={t.id} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none', background: timelineId === t.id ? 'var(--ink-1)' : 'transparent', cursor: 'pointer', borderRadius: 4, fontSize: 13 }}
                        onClick={() => { setTimelineId(t.id); setTimelineMenuOpen(false); setMainView('timeline'); }}>
                        {t.name}
                      </button>
                    ))}
                    <div style={{ borderTop: '1px solid var(--line)', margin: '4px 0' }} />
                    <button style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, fontSize: 13, color: 'var(--ink-2)' }}
                      onClick={createNewTimeline}>+ 新建时间轴</button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 顶栏中央全局搜索框（桌面端）；容器兼作弹性间隔，手机端留作 spacer */}
          <div className="topbar-search-wrap">
            <button className="topbar-search desktop-only" onClick={() => setSearchOpen(true)} title="全局搜索 (⌘K)">
              <Icon name="search" size={14} />
              <span className="ts-ph">搜索篇 / 标签 / 内容…</span>
              <kbd>⌘K</kbd>
            </button>
          </div>

          {/* 桌面端：完整顶栏操作 */}
          <div className="topbar-actions desktop-only">
            <div className="seg" style={{ marginRight: 6 }}>
              <button className={mainView === 'editor' ? 'on' : ''} onClick={() => setMainView('editor')}>正文</button>
              <button className={mainView === 'graph' ? 'on' : ''} onClick={openGraph}>关系网</button>
              <button className={mainView === 'timeline' ? 'on' : ''} onClick={openTimeline}>时间轴</button>
            </div>

            <div
              className={`sync-chip${sync === 'error' ? ' clickable' : ''}`}
              onClick={() => { if (sync === 'error') useStore.getState().retrySync(); }}
              title={
                sync === 'error'
                  ? '同步失败了。常见原因：①网络断了或信号差；②网站服务器正忙；③你还没登录或登录已过期。你可以：检查网络后点击这里重新同步；或刷新页面重新登录。'
                  : sync === 'saving' ? '正在把你的内容保存到云端…' : '你的内容已保存到云端'
              }
            >
              <span className={`sync-dot ${sync === 'saving' ? 'saving' : sync === 'error' ? 'error' : ''}`} />
              {sync === 'saving' ? '同步中' : sync === 'error' ? '同步失败（点击重试）' : '已同步'}
            </div>

            <SaveButton className="top-save-btn" />

            <span className="beta-badge" title="墨界目前处于 Beta 测试阶段，功能仍在完善中">Beta</span>

            <NotificationBell />
            <button className={`icon-btn${rightPanel === 'style' ? ' on' : ''}`} title="页面样式" onClick={() => setRightPanel('style')}>
              <Icon name="style" size={17} />
            </button>
            <button className={`icon-btn${rightPanel === 'share' ? ' on' : ''}`} title="分享与导出" onClick={() => setRightPanel('share')}>
              <Icon name="share" size={16} />
            </button>

            <div className="acc-wrap">
              <button className="icon-btn acc-btn" title="账号" onClick={() => setAccOpen((v) => !v)}>
                <Icon name="user" size={17} />
              </button>
              {accOpen && accountMenu}
            </div>
          </div>

          {/* 手机端：顶栏整体隐藏（CSS），所有操作收进底部「我的」菜单 */}
        </div>

        {mainView === 'editor' && (
          <ErrorBoundary key="editor">
            {isMobile && !activeId ? (
              <MobileNotebook />
            ) : (
              <>
                {isMobile && (
                  <div className="nb-backbar">
                    <button onClick={() => useStore.getState().setActiveEntry(null)}>
                      <Icon name="back" size={16} /> 返回便签
                    </button>
                    <span className="nb-backbar-title">{entry?.title || '无题'}</span>
                  </div>
                )}
                <EditorPane />
              </>
            )}
          </ErrorBoundary>
        )}
        {mainView === 'graph' && graphId && (
          <ErrorBoundary key="graph">
            {isMobile ? <MobileGraph graphId={graphId} /> : <GraphView graphId={graphId} />}
          </ErrorBoundary>
        )}
        {mainView === 'timeline' && timelineId && (
          <ErrorBoundary key="timeline">
            {isMobile ? <MobileTimeline boardId={timelineId} /> : <TimelineView boardId={timelineId} />}
          </ErrorBoundary>
        )}
        {isMobile && mainView === 'me' && (
          <ErrorBoundary key="me">
            <div className="me-page">
              <div className="me-head">
                <span>我的</span>
              </div>

              <div className="me-user-card">
                <div className="me-avatar">
                  <Icon name="user" size={20} />
                </div>
                <div className="me-user-info">
                  <div className="me-username">
                    {isCloud
                      ? (getCloudUser() ?? '未登录')
                      : currentAccountId === GUEST_ACCOUNT_ID
                        ? '游客模式'
                        : (accounts.find((a) => a.id === currentAccountId)?.username ?? currentAccountId)}
                  </div>
                  <div className={`sync-chip${sync === 'error' ? ' clickable' : ''}`} onClick={() => { if (sync === 'error') { useStore.getState().retrySync(); } }}>
                    <span className={`sync-dot ${sync === 'saving' ? 'saving' : sync === 'error' ? 'error' : ''}`} />
                    {sync === 'saving' ? '同步中…' : sync === 'error' ? '同步失败，点击重试' : '已同步到云端'}
                  </div>
                </div>
              </div>

              <div className="me-section">
                <div className="me-sec-title">内容</div>
                <div className="me-list">
                  <MeItem icon="search" label="搜索" onClick={() => setSearchOpen(true)} />
                  <MeItem icon="home" label="开始页" onClick={() => useStore.getState().setActiveEntry(null)} />
                  <MeItem icon="check" label="手动保存" onClick={() => { void useStore.getState().flushSave().then(() => useStore.getState().flash('已保存')).catch(() => useStore.getState().flash('保存失败，请检查网络')); }} />
                  <MeItem icon="undo" label="撤销" disabled={undoDepth === 0} onClick={undo} />
                  <MeItem icon="redo" label="重做" disabled={redoDepth === 0} onClick={redo} />
                </div>
              </div>

              <div className="me-section">
                <div className="me-sec-title">外观与分享</div>
                <div className="me-list">
                  <MeItem icon="style" label="页面样式" active={rightPanel === 'style'} onClick={() => setRightPanel(rightPanel === 'style' ? 'none' : 'style')} />
                  <MeItem icon="share" label="分享与导出" active={rightPanel === 'share'} onClick={() => setRightPanel(rightPanel === 'share' ? 'none' : 'share')} />
                  <MeItem icon="folder" label="文件树" onClick={() => setSideCollapsed(false)} />
                </div>
              </div>

              <div className="me-section">
                <div className="me-sec-title">系统</div>
                <div className="me-list">
                  <MeItem icon="settings" label="设置" onClick={() => setSettingsOpen(true)} />
                  <MeItem icon="info" label="反馈 / 建议" onClick={() => setFeedbackOpen(true)} />
                </div>
              </div>

              {!isCloud && accounts.length > 0 && (
                <div className="me-section">
                  <div className="me-sec-title">切换账号</div>
                  <div className="me-list">
                    {accounts.map((a) => (
                      <MeItem
                        key={a.id}
                        icon="user"
                        label={a.username}
                        active={a.id === currentAccountId}
                        onClick={() => switchAccount(a.id)}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="me-section">
                <div className="me-sec-title">数据</div>
                <div className="me-list">
                  <MeItem icon="download" label="导出备份（JSON）" onClick={doExport} />
                  <label className="me-item" style={{ cursor: 'pointer' }}>
                    <Icon name="upload" size={20} stroke={1.8} />
                    <span className="me-item-label">导入备份</span>
                    <Icon name="chevron" size={14} stroke={2} className="me-item-arrow" />
                    <input type="file" accept="application/json,.json" onChange={doImport} hidden />
                  </label>
                </div>
              </div>

              <div className="me-section">
                <div className="me-list me-danger">
                  <MeItem icon="x" label="退出登录" onClick={doLogout} />
                  <MeItem icon="trash" label="注销账号（删除全部数据）" onClick={doDeleteAccount} danger />
                </div>
              </div>

              <div className="me-foot">
                <span>InkWorld</span>
              </div>
            </div>
          </ErrorBoundary>
        )}
      </div>

      {rightPanel !== 'none' && (
        <div className="rpanel">
          {rightPanel === 'style' && <StylePanel />}
          {rightPanel === 'share' && <SharePanel toast={toast} mainView={mainView} graphId={graphId} timelineId={timelineId} />}
        </div>
      )}

      {lightbox && (
        <div className={`lightbox${lbClosing ? ' closing' : ''}`} onClick={closeLightbox}>
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <button className="lightbox-close" onClick={closeLightbox} title="关闭预览" aria-label="关闭预览">×</button>
            <img src={lightbox.src} alt={lightbox.caption} />
            {lightbox.caption && <div className="lightbox-cap">{lightbox.caption} · 点击空白处关闭</div>}
          </div>
        </div>
      )}

      <div className="toast-wrap">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>{t.msg}</div>
        ))}
      </div>

      {searchOpen && <GlobalSearch onClose={() => setSearchOpen(false)} />}

      <ConflictModal />

      {settingsOpen && (
        <Settings
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {feedbackOpen && <Feedback onClose={() => setFeedbackOpen(false)} />}

      {/* 手机端底部视图切换（桌面隐藏）：正文 / 档案 / 时间轴 / 我的 */}
      <nav className="bottom-nav" aria-label="移动端视图切换">
        <button className={mainView === 'editor' ? 'on' : ''} onClick={() => switchMobileView('editor')}>
          <Icon name="file" size={20} stroke={1.8} /><span>正文</span>
        </button>
        <button className={mainView === 'graph' ? 'on' : ''} onClick={() => switchMobileView('graph')}>
          <Icon name="users" size={20} stroke={1.8} /><span>档案</span>
        </button>
        <button className={mainView === 'timeline' ? 'on' : ''} onClick={() => switchMobileView('timeline')}>
          <Icon name="timeline" size={20} stroke={1.8} /><span>时间轴</span>
        </button>
        <button className={mainView === 'me' ? 'on' : ''} onClick={() => switchMobileView('me')}>
          <Icon name="settings" size={20} stroke={1.8} /><span>我的</span>
        </button>
      </nav>

    </div>
  );
}

/** 「我的」分组列表项：左侧 SVG 图标 + 文字 + 右侧指示 */
function MeItem({ icon, label, onClick, disabled, active, danger }: { icon: string; label: string; onClick?: () => void; disabled?: boolean; active?: boolean; danger?: boolean }) {
  return (
    <button
      className={`me-item${active ? ' active' : ''}${danger ? ' danger' : ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} size={20} stroke={1.8} />
      <span className="me-item-label">{label}</span>
      <Icon name="chevron" size={14} stroke={2} className="me-item-arrow" />
    </button>
  );
}

/** 云端保存冲突弹窗：让用户选择保留「服务器版本」还是「我的版本」 */
function ConflictModal() {
  const conflict = useStore((s) => s.conflict);
  const myDb = useStore((s) => s.db);
  const resolve = useStore((s) => s.resolveConflict);
  if (!conflict) return null;
  const cnt = (db: { nodes?: Record<string, unknown> }) => Object.keys(db?.nodes || {}).length;
  const myCnt = cnt(myDb as { nodes?: Record<string, unknown> });
  const srvCnt = cnt(conflict.server as { nodes?: Record<string, unknown> });
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(20,18,16,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}
    >
      <div style={{ background: 'var(--surface)', borderRadius: 16, maxWidth: 480, width: '100%', padding: '22px 22px 18px', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }}>
        <h3 style={{ margin: '0 0 6px', fontFamily: 'var(--serif)' }}>保存冲突</h3>
        <p style={{ margin: '0 0 16px', color: 'var(--ink-3)', fontSize: 13, lineHeight: 1.6 }}>
          检测到其他标签页 / 设备已经更新了内容。两个版本都保存了不同修改，请选择保留哪一边：
        </p>
        <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
          <div style={{ flex: 1, border: '1px solid var(--line)', borderRadius: 12, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>服务器版本（其他标签页）</div>
            <div style={{ fontSize: 20, fontWeight: 600, marginTop: 4 }}>{srvCnt} <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--ink-3)' }}>个内容</span></div>
          </div>
          <div style={{ flex: 1, border: '1px solid var(--line)', borderRadius: 12, padding: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>我的版本（本标签页）</div>
            <div style={{ fontSize: 20, fontWeight: 600, marginTop: 4 }}>{myCnt} <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--ink-3)' }}>个内容</span></div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn" style={{ flex: 1, justifyContent: 'center' }} onClick={() => resolve('server')}>保留服务器版本</button>
          <button className="btn primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => resolve('mine')}>保留我的版本（覆盖）</button>
        </div>
        <p style={{ margin: '12px 0 0', fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.5 }}>
          提示：「保留我的版本」会用本标签页内容覆盖服务器，其他标签页的修改将丢失；「保留服务器版本」则采用对方已保存的内容。
        </p>
      </div>
    </div>
  );
}
