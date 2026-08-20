import { useMemo, useState } from 'react';
import { useStore, pathOf } from '../store';
import { type Entry, type Folder, type ID } from '../types';
import Icon from './Icon';
import { Modal } from './Modal';
import { ContextMenu, type CtxItem } from './ContextMenu';

/**
 * 手机端「正文」首页 —— 便签/便签组（文件夹）混合列表式：
 * 顶层展示当前目录下文件夹与便签，点文件夹进入（栈式），顶部「← 返回」。
 * 视觉与电脑端文件夹结构对齐：支持无限层级。
 */
export default function MobileNotebook() {
  const db = useStore((s) => s.db);
  const openEntry = useStore((s) => s.openEntry);
  const createEntry = useStore((s) => s.createEntry);
  const createFolder = useStore((s) => s.createFolder);
  const renameNode = useStore((s) => s.renameNode);
  const deleteNode = useStore((s) => s.deleteNode);
  const toggleCollapse = useStore((s) => s.toggleCollapse);

  // 文件夹导航栈：空数组表示根目录；每个元素是当前打开的文件夹 id
  const [stack, setStack] = useState<ID[]>([]);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [newEntryOpen, setNewEntryOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newMenu, setNewMenu] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newFolderName, setNewFolderName] = useState('');

  const currentFolderId = stack[stack.length - 1] ?? null;
  const breadcrumbs = useMemo(() => {
    if (!currentFolderId) return [] as Array<{ id: ID; name: string }>;
    const path = pathOf(db, currentFolderId) as Folder[];
    return path.map((f) => ({ id: f.id, name: f.name }));
  }, [db, currentFolderId]);

  // 当前目录的子节点（文件夹 + 便签）
  const childNodes = useMemo(() => {
    const parentId = currentFolderId;
    const ids = parentId === null
      ? db.rootIds
      : (db.nodes[parentId] as Folder)?.children ?? [];
    return ids.map((id) => db.nodes[id]).filter(Boolean) as Array<Entry | Folder>;
  }, [db, currentFolderId]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    if (!kw) return childNodes;
    return childNodes.filter((n) => {
      const name = (n.kind === 'folder' ? n.name : (n as Entry).title) || '';
      return name.toLowerCase().includes(kw);
    });
  }, [childNodes, q]);

  const folders = filtered.filter((n): n is Folder => n.kind === 'folder');
  const entries = filtered.filter((n): n is Entry => n.kind === 'entry');

  const enterFolder = (id: ID) => { setStack((s) => [...s, id]); setQ(''); };
  const backUp = () => { setStack((s) => s.slice(0, -1)); setQ(''); };

  const doNewEntry = () => {
    const t = newTitle.trim();
    const id = createEntry(currentFolderId, t || '无题');
    setNewEntryOpen(false);
    setNewTitle('');
    openEntry(id);
  };

  const doNewFolder = () => {
    const t = newFolderName.trim();
    if (!t) { setNewFolderOpen(false); return; }
    createFolder(currentFolderId, t);
    setNewFolderOpen(false);
    setNewFolderName('');
  };

  const doRename = (id: ID) => {
    const n = db.nodes[id];
    if (!n) return;
    setRenaming(id);
    setRenameVal(n.kind === 'folder' ? n.name : n.title);
  };
  const commitRename = (id: ID) => {
    const v = renameVal.trim();
    if (v) renameNode(id, v);
    setRenaming(null);
  };

  const menuItems = (id: string): (CtxItem | 'sep')[] => {
    const n = db.nodes[id];
    if (!n) return [];
    const isFolder = n.kind === 'folder';
    const label = isFolder ? n.name : (n as Entry).title || '无题';
    const items: (CtxItem | 'sep')[] = [
      { label: '重命名', icon: '✎', onClick: () => doRename(id) },
      ...(!isFolder
        ? [{ label: '复制', icon: '⧉' as string, onClick: () => { const c = useStore.getState().duplicateEntry(id); if (c) useStore.getState().openEntry(c); } }]
        : []),
      'sep',
      { label: '删除', icon: '🗑', danger: true, onClick: () => { if (confirm(`确定删除「${label}」${isFolder ? '及其全部内容' : ''}？`)) deleteNode(id); } },
    ];
    return items;
  };

  const currentTitle = currentFolderId ? (db.nodes[currentFolderId] as Folder)?.name ?? '' : 'InkWorld';

  return (
    <div className="nb-wrap">
      <div className="nb-head">
        {currentFolderId ? (
          <button className="nb-back" onClick={backUp} title="返回上一层" aria-label="返回上一层">
            <Icon name="back" size={18} />
          </button>
        ) : (
          <span className="nb-logo" aria-hidden>
            <Icon name="folder" size={18} />
          </span>
        )}
        <div className="nb-title">{currentTitle}</div>
        <div className="nb-search">
          <Icon name="search" size={14} />
          <input placeholder="搜索…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="nb-new" onClick={() => setNewMenu((v) => !v)} title="新建" aria-label="新建">
          <Icon name="plus" size={18} />
        </button>
        {newMenu && (
          <div className="nb-new-menu">
            <button onClick={() => { setNewMenu(false); setNewEntryOpen(true); }}>
              <span className="nbm-ico"><Icon name="file" size={16} /></span>
              <span className="nbm-text">
                <b>新建文档</b>
                <em>写一篇正文 / 设定</em>
              </span>
            </button>
            <button onClick={() => { setNewMenu(false); setNewFolderOpen(true); }}>
              <span className="nbm-ico"><Icon name="folder" size={16} /></span>
              <span className="nbm-text">
                <b>新建文档组</b>
                <em>创建一个文件夹来分类</em>
              </span>
            </button>
          </div>
        )}
      </div>

      {currentFolderId && breadcrumbs.length > 1 && (
        <div className="nb-crumbs">
          <button className="nb-crumb-root" onClick={() => setStack([])}>根目录</button>
          {breadcrumbs.map((b) => <span key={b.id} className="nb-crumb-sep">/</span>)}
          <span className="nb-crumb-current">{breadcrumbs[breadcrumbs.length - 1].name}</span>
        </div>
      )}

      {filtered.length ? (
        <div className="nb-list">
          {/* 便签组（文件夹）在前 */}
          {folders.map((f) => (
            <div
              key={f.id}
              className="nb-item nb-folder"
              onClick={() => enterFolder(f.id)}
              onContextMenu={(ev) => { ev.preventDefault(); setMenu({ id: f.id, x: ev.clientX, y: ev.clientY }); }}
            >
              <span className="nb-ico"><Icon name="folder" size={20} /></span>
              <div className="nb-body">
                {renaming === f.id ? (
                  <input
                    className="nb-rename"
                    autoFocus
                    value={renameVal}
                    onChange={(ev) => setRenameVal(ev.target.value)}
                    onBlur={() => commitRename(f.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') commitRename(f.id);
                      if (ev.key === 'Escape') setRenaming(null);
                    }}
                    onClick={(ev) => ev.stopPropagation()}
                  />
                ) : (
                  <>
                    <div className="nb-t">{f.name}</div>
                    <div className="nb-meta">
                      <span>便签组</span>
                      <span>·</span>
                      <span>点击进入</span>
                    </div>
                  </>
                )}
              </div>
              <button
                className="nb-more"
                onClick={(ev) => { ev.stopPropagation(); const r = (ev.target as HTMLElement).getBoundingClientRect(); setMenu({ id: f.id, x: r.right - 8, y: r.bottom + 4 }); }}
                aria-label="更多"
              >
                <Icon name="more" size={16} />
              </button>
            </div>
          ))}
          {/* 便签在后 */}
          {entries.map((e) => (
            <div
              key={e.id}
              className="nb-item"
              onClick={() => openEntry(e.id)}
              onContextMenu={(ev) => { ev.preventDefault(); setMenu({ id: e.id, x: ev.clientX, y: ev.clientY }); }}
            >
              <span className="nb-ico">{e.icon ? e.icon : <Icon name="file" size={18} />}</span>
              <div className="nb-body">
                {renaming === e.id ? (
                  <input
                    className="nb-rename"
                    autoFocus
                    value={renameVal}
                    onChange={(ev) => setRenameVal(ev.target.value)}
                    onBlur={() => commitRename(e.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') commitRename(e.id);
                      if (ev.key === 'Escape') setRenaming(null);
                    }}
                    onClick={(ev) => ev.stopPropagation()}
                  />
                ) : (
                  <>
                    <div className="nb-t">{e.title || '无题'}</div>
                    <div className="nb-meta">
                      <span>{e.updatedAt ? new Date(e.updatedAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : ''}</span>
                    </div>
                  </>
                )}
              </div>
              <button
                className="nb-more"
                onClick={(ev) => { ev.stopPropagation(); const r = (ev.target as HTMLElement).getBoundingClientRect(); setMenu({ id: e.id, x: r.right - 8, y: r.bottom + 4 }); }}
                aria-label="更多"
              >
                <Icon name="more" size={16} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="nb-empty">
          <div className="es-inner">
            <h3>{q ? '没有匹配项' : currentFolderId ? '空文件夹' : '还没有便签'}</h3>
            <p>{q ? `没有匹配「${q}」的项。` : currentFolderId ? '点右上角 ＋ 创建便签，或先返回上一层。' : '点右上角 ＋ 创建第一篇便签；可以新建文件夹来分类。'}</p>
          </div>
        </div>
      )}

      {menu && (() => {
        const n = db.nodes[menu.id];
        if (!n) return null;
        return (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            items={menuItems(menu.id)}
            onClose={() => setMenu(null)}
          />
        );
      })()}

      {newEntryOpen && (
        <Modal
          title="新建便签"
          onClose={() => setNewEntryOpen(false)}
          footer={
            <>
              <div className="spacer" />
              <button className="btn" onClick={() => setNewEntryOpen(false)}>取消</button>
              <button className="btn primary" onClick={doNewEntry}>创建</button>
            </>
          }
        >
          <div className="field">
            <div className="field-label">标题</div>
            <input className="txt-input" autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') doNewEntry(); }} placeholder="如：角色设定 · 第一篇" />
          </div>
        </Modal>
      )}

      {newFolderOpen && (
        <Modal
          title="新建便签组"
          onClose={() => setNewFolderOpen(false)}
          footer={
            <>
              <div className="spacer" />
              <button className="btn" onClick={() => setNewFolderOpen(false)}>取消</button>
              <button className="btn primary" onClick={doNewFolder}>创建</button>
            </>
          }
        >
          <div className="field">
            <div className="field-label">名称</div>
            <input className="txt-input" autoFocus value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') doNewFolder(); }} placeholder="如：人物设定" />
          </div>
        </Modal>
      )}
    </div>
  );
}