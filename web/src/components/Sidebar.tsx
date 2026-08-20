import { useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { type Entry, type Folder, type ID, type TreeNode } from '../types';
import { collectEntries } from '../store';
import Icon from './Icon';
import { ContextMenu, type CtxItem } from './ContextMenu';


type DropMode = 'before' | 'after' | 'inside' | null;

export function Sidebar({ collapsed, onToggleMobile }: { collapsed?: boolean; onToggleMobile?: () => void }) {
  const db = useStore((s) => s.db);
  const activeId = useStore((s) => s.activeEntryId);
  const search = useStore((s) => s.search);
  const setSearch = useStore((s) => s.setSearch);
  const openEntry = useStore((s) => s.openEntry);
  const createFolder = useStore((s) => s.createFolder);
  const createEntry = useStore((s) => s.createEntry);

  const [ctx, setCtx] = useState<{ x: number; y: number; id: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [emojiFor, setEmojiFor] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createParent, setCreateParent] = useState<ID | null>(null);
  const dragId = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; mode: DropMode } | null>(null);

  const match = useMemo(() => {
    if (!search.trim()) return null;
    const k = search.toLowerCase();
    return Object.values(db.nodes).filter((n) => (n.kind === 'folder' ? n.name : n.title).toLowerCase().includes(k));
  }, [search, db]);

  const startRename = (id: string) => {
    const n = useStore.getState().db.nodes[id];
    if (!n) return;
    setRenaming(id);
    setRenameVal(n.kind === 'folder' ? n.name : n.title);
  };
  const commitRename = (id: string) => {
    const v = renameVal.trim() || (db.nodes[id]?.kind === 'folder' ? '新建文件夹' : '无题');
    useStore.getState().renameNode(id, v);
    setRenaming(null);
  };

  const onDrop = (targetId: string, mode: DropMode) => {
    const src = dragId.current;
    if (!src || !mode) return;
    const target = db.nodes[targetId];
    if (mode === 'inside') {
      useStore.getState().moveNode(src, targetId);
    } else {
      const parent = target.parentId;
      const siblings = parent ? (db.nodes[parent] as Folder).children : db.rootIds;
      let idx = siblings.indexOf(targetId);
      if (mode === 'after') idx += 1;
      useStore.getState().moveNode(src, parent, idx);
    }
    dragId.current = null;
    setDropTarget(null);
  };

  const renderRow = (id: string, depth: number): React.ReactNode => {
    const n = db.nodes[id];
    if (!n) return null;
    const isEntry = n.kind === 'entry';
    const entryCount = isEntry ? 0 : collectEntries(db, id).length;
    const count = isEntry ? undefined : entryCount;
    const drop = dropTarget?.id === id ? dropTarget.mode : null;

    if (isEntry) {
      const e = n as Entry;
      return (
        <div
          key={id}
          className={`tree-row${activeId === id ? ' active' : ''}${drop ? ' drop-' + drop : ''}`}
          style={{ paddingLeft: 8 + depth * 13 }}
          draggable
          onDragStart={(e) => { dragId.current = id; e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => { e.preventDefault(); setDropTarget({ id, mode: 'inside' }); }}
          onDrop={(e) => { e.preventDefault(); onDrop(id, 'inside'); }}
          onClick={() => { openEntry(id); if (window.innerWidth <= 900) onToggleMobile?.(); }}
          onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, id }); }}
        >
          <span className="tree-icon">{e.icon ? e.icon : <Icon name="file" size={14} />}</span>
          {renaming === id ? (
            <input
              className="tree-rename"
              autoFocus
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              onBlur={() => commitRename(id)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitRename(id); if (e.key === 'Escape') setRenaming(null); }}
            />
          ) : (
            <span className="tree-label">{e.title || '无题'}</span>
          )}
          {e.tags[0] && <span className="tree-count">#{e.tags[0]}</span>}
          <button
            className="tree-more"
            onClick={(e) => { e.stopPropagation(); setCtx({ x: e.clientX, y: e.clientY, id }); }}
          >
            <Icon name="more" size={14} />
          </button>
        </div>
      );
    }

    const f = n as Folder;
    return (
      <div key={id}>
        <div
          className={`tree-row${drop ? ' drop-' + drop : ''}`}
          style={{ paddingLeft: 8 + depth * 13 }}
          draggable
          onDragStart={(e) => { dragId.current = id; e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => {
            e.preventDefault();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const rel = (e.clientY - r.top) / r.height;
            setDropTarget({ id, mode: rel < 0.28 ? 'before' : rel > 0.72 ? 'after' : 'inside' });
          }}
          onDragLeave={() => setDropTarget((d) => (d?.id === id ? null : d))}
          onDrop={(e) => { e.preventDefault(); onDrop(id, drop); }}
          onClick={() => !renaming && useStore.getState().toggleCollapse(id)}
          onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, id }); }}
        >
          <span className={`tree-caret${!f.collapsed ? ' open' : ''}`}><Icon name="caret" size={11} /></span>
          <span className="tree-icon">{f.icon ? f.icon : <Icon name="folder" size={14} />}</span>
          {renaming === id ? (
            <input
              className="tree-rename"
              autoFocus
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              onBlur={() => commitRename(id)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitRename(id); if (e.key === 'Escape') setRenaming(null); }}
            />
          ) : (
            <span className="tree-label">{f.name}</span>
          )}
          {count !== undefined && count > 0 && <span className="tree-count">{count}</span>}
          <button
            className="tree-more"
            onClick={(e) => { e.stopPropagation(); setCtx({ x: e.clientX, y: e.clientY, id }); }}
          >
            <Icon name="more" size={14} />
          </button>
        </div>
        {!f.collapsed && f.children.map((c) => renderRow(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <div className="brand">
        <div className="brand-logo">墨</div>
        <div className="brand-name">墨界</div>
        <div className="brand-sub">InkWorld</div>
        <button className="tree-more mobile-only" style={{ marginLeft: 'auto', opacity: 1 }} onClick={onToggleMobile}>
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="side-search">
        <span className="ico"><Icon name="search" size={13} /></span>
        <input placeholder="搜索篇 / 文件夹…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="side-actions">
        <button onClick={() => { setCreateParent(null); setCreateOpen(true); }}>
          <Icon name="file" size={13} /> 新建篇
        </button>
        <button onClick={() => { const id = createFolder(null); startRename(id); }}>
          <Icon name="folder" size={13} /> 文件夹
        </button>
      </div>

      <div className="tree">
        {match ? (
          match.length ? (
            match.map((n) => (
              <div
                key={n.id}
                className={`tree-row${activeId === n.id ? ' active' : ''}`}
                onClick={() => { if (n.kind === 'entry') { openEntry(n.id); if (window.innerWidth <= 900) onToggleMobile?.(); } else useStore.getState().toggleCollapse(n.id); }}
              >
                <span className="tree-icon"><Icon name={n.kind === 'folder' ? 'folder' : 'file'} size={14} /></span>
                <span className="tree-label">{n.kind === 'folder' ? n.name : (n as Entry).title || '无题'}</span>
              </div>
            ))
          ) : (
            <div className="tree-empty">没有匹配「{search}」的结果</div>
          )
        ) : db.rootIds.length ? (
          db.rootIds.map((id) => renderRow(id, 0))
        ) : (
          <div className="tree-empty">还没有内容，点上方按钮创建第一篇吧</div>
        )}
      </div>

      <div className="side-foot">
        <span>墨界 · 你的专属云端知识库</span>
      </div>

      {ctx && (
        <NodeMenu
          id={ctx.id}
          x={ctx.x}
          y={ctx.y}
          onClose={() => setCtx(null)}
          onRename={() => { startRename(ctx.id); setCtx(null); }}
          onIcon={() => { setEmojiFor(ctx.id); setCtx(null); }}
          onNewEntry={() => { setCreateParent(ctx.id); setCreateOpen(true); setCtx(null); }}
        />
      )}

      {emojiFor && <EmojiPicker id={emojiFor} onClose={() => setEmojiFor(null)} />}

      {createOpen && (
        <CreateEntryDialog
          parentId={createParent}
          onClose={() => setCreateOpen(false)}
          onCreated={(id) => { setCreateOpen(false); startRename(id); }}
        />
      )}
    </div>
  );
}

function NodeMenu({ id, x, y, onClose, onRename, onIcon, onNewEntry }: { id: string; x: number; y: number; onClose: () => void; onRename: () => void; onIcon: () => void; onNewEntry: () => void }) {
  const n = useStore((s) => s.db.nodes[id]);
  if (!n) return null;
  const isFolder = n.kind === 'folder';
  const label = isFolder ? n.name : n.title;
  const items: (CtxItem | 'sep')[] = [
    { label: '重命名', icon: '✎', onClick: onRename },
    { label: '自定义图标', icon: '😀', onClick: onIcon },
  ];
  if (isFolder) {
    items.push({ label: '在此新建篇', icon: '📄', onClick: onNewEntry });
    items.push({ label: '在此新建子文件夹', icon: '📁', onClick: () => useStore.getState().createFolder(id) });
  } else {
    items.push({
      label: '创建副本',
      icon: '⧉',
      onClick: () => {
        const c = useStore.getState().duplicateEntry(id);
        if (c) useStore.getState().openEntry(c);
      },
    });
  }
  items.push('sep');
  items.push({
    label: '删除',
    icon: '🗑',
    danger: true,
    onClick: () => {
      if (confirm(`确定删除「${label}」${isFolder ? '及其全部内容' : ''}？`)) useStore.getState().deleteNode(id);
    },
  });
  return <ContextMenu x={x} y={y} onClose={onClose} items={items} />;
}

const EMOJIS = [
  '📁', '📂', '📘', '📗', '📕', '📙', '🗂️', '📚', '📖', '🗒️',
  '✨', '⭐', '🌟', '🔥', '💧', '🌊', '🌿', '🍂', '🌙', '☀️',
  '⚔️', '🛡️', '🏰', '🗡️', '🪄', '📜', '🔮', '💎', '👑', '🕯️',
  '🗺️', '⛰️', '🌋', '❄️', '🌸', '🍃', '🐺', '🦅', '🐉', '🕊️',
  '⚡', '💫', '🎭', '🎼', '🖋️', '📏', '🧪', '⚗️', '🔭', '🛠️',
  '🎨', '🧵', '🚪', '🛤️', '⏳', '⚖️', '🔱', '🦢', '🌾', '🍁',
  '🏹', '🪙', '📿', '💍', '🗿', '🧿',
];

function EmojiPicker({ id, onClose }: { id: string; onClose: () => void }) {
  const set = (em: string) => {
    useStore.getState().setNodeIcon(id, em);
    onClose();
  };
  return (
    <div className="emoji-mask" onClick={onClose}>
      <div className="emoji-picker" onClick={(e) => e.stopPropagation()}>
        <div className="ep-head">选择图标（emoji）</div>
        <div className="ep-grid">
          {EMOJIS.map((em) => (
            <button key={em} title={em} onClick={() => set(em)}>{em}</button>
          ))}
        </div>
        <div className="ep-actions">
          <button onClick={() => set('')}>清除图标</button>
          <button onClick={onClose}>取消</button>
        </div>
      </div>
    </div>
  );
}

/* ----------------- 新建篇：两种导向 ----------------- */
function CreateEntryDialog({ parentId, onClose, onCreated }: { parentId: ID | null; onClose: () => void; onCreated: (id: ID) => void }) {
  const createEntry = useStore((s) => s.createEntry);
  const pick = (tpl: 'text' | 'image') => onCreated(createEntry(parentId, '无题', tpl));
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(92vw, 520px)' }}>
        <div className="modal-head">
          <span>新建一篇</span>
          <button className="icon-btn" onClick={onClose} title="关闭">✕</button>
        </div>
        <div style={{ padding: '18px 22px 22px' }}>
          <div className="hint" style={{ marginBottom: 14 }}>先选这一篇的主基调，之后随时能在「页面样式」里调整：</div>
          <div className="create-cards">
            <button className="create-card" onClick={() => pick('text')}>
              <Icon name="file" size={22} />
              <div className="cc-title">文字导向</div>
              <div className="cc-desc">以文字为主，经典纸感排版。适合世界观、人物设定、长文记叙。</div>
            </button>
            <button className="create-card" onClick={() => pick('image')}>
              <Icon name="image" size={22} />
              <div className="cc-title">图片导向</div>
              <div className="cc-desc">更宽幅、图片更大更立体。适合以插画、截图、立绘为主的篇。</div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


