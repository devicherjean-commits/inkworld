import { useState, type ReactNode } from 'react';
import { useStore, findFirstEntry } from './store';

const DARK_KEY = 'inkworld:dark';
const START_KEY = 'inkworld:startPref';

/** 深色模式已与「页面样式」的「暗夜 · 墨蓝护眼」模板合并：
 * 选暗夜模板 = 开启深色模式；选其他模板 / 恢复默认 = 关闭深色模式。
 * 这里只负责把偏好写入 localStorage 并切换 body.dark，供初始化与 StylePanel 调用。 */
export function setDarkPref(v: boolean) {
  try { localStorage.setItem(DARK_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  document.body.classList.toggle('dark', v);
}

export function initAppearance() {
  setDarkPref(localStorage.getItem(DARK_KEY) === '1');
}

export default function Settings({ onClose }: { onClose: () => void }) {
  const [startPref, setStartPref] = useState<string>(localStorage.getItem(START_KEY) || 'last');

  const chooseStart = (v: string) => {
    setStartPref(v);
    localStorage.setItem(START_KEY, v);
    // 立即生效：切到「开始界面」就让工作区留白；切到「保留上次」就恢复上次篇
    const db = useStore.getState().db;
    useStore.getState().setActiveEntry(v === 'start' ? null : (db.lastEntryId ?? findFirstEntry(db)));
  };

  const Row = ({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 0', borderBottom: '1px solid var(--line)' }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--ink)' }}>{title}</div>
        {desc && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{desc}</div>}
      </div>
      <div>{children}</div>
    </div>
  );

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(92vw, 460px)' }}>
        <div className="modal-head">
          <span>设置</span>
          <button className="icon-btn" onClick={onClose} title="关闭">✕</button>
        </div>
        <div style={{ padding: '4px 22px 18px' }}>
          <Row title="进入网站时" desc="选择每次打开墨界后第一眼看到什么：开始界面（右侧工作区留白，等你去开一篇）；上次打开的篇（自动恢复你上次看的篇）">
            <div style={{ display: 'flex', gap: 8 }}>
              <button className={startPref === 'start' ? 'seg-btn on' : 'seg-btn'} onClick={() => chooseStart('start')}>开始界面</button>
              <button className={startPref === 'last' ? 'seg-btn on' : 'seg-btn'} onClick={() => chooseStart('last')}>上次打开的篇</button>
            </div>
          </Row>

          <div style={{ padding: '14px 0' }}>
            <a className="link-btn" href="#/privacy">查看隐私协议 →</a>
          </div>
        </div>
      </div>
    </div>
  );
}
