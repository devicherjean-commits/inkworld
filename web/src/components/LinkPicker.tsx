import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { type Entry, type Folder, type TreeNode } from '../types';
import Icon from './Icon';
import { Modal } from './Modal';

/** 选篇器：用于内部链接 / 关系网节点关联 / 时间轴事件关联 */
export function LinkPicker({
  title = '选择一篇',
  onPick,
  onClose,
  excludeId,
}: {
  title?: string;
  onPick: (entry: Entry) => void;
  onClose: () => void;
  excludeId?: string;
}) {
  const db = useStore((s) => s.db);
  const [q, setQ] = useState('');

  const all = useMemo(() => Object.values(db.nodes).filter((n): n is Entry => n.kind === 'entry'), [db]);
  const filtered = useMemo(() => {
    if (!q.trim()) return null;
    const k = q.toLowerCase();
    return all.filter((e) => e.title.toLowerCase().includes(k));
  }, [q, all]);

  const pathOf = (id: string) => {
    const out: string[] = [];
    let cur: TreeNode | undefined = db.nodes[id];
    while (cur && cur.parentId) {
      cur = db.nodes[cur.parentId];
      if (cur && cur.kind === 'folder') out.unshift(cur.name);
    }
    return out.join(' / ');
  };

  const renderTree = (ids: string[], depth = 0): React.ReactNode => {
    return ids.map((id) => {
      const n = db.nodes[id];
      if (!n) return null;
      if (n.kind === 'folder') {
        return (
          <div key={id}>
            <div className="picker-item" style={{ cursor: 'default', color: 'var(--ink-3)', paddingLeft: 10 + depth * 13 }}>
              <Icon name="folder" size={14} />
              <span className="picker-title" style={{ fontWeight: 500 }}>{n.name}</span>
            </div>
            {renderTree((n as Folder).children, depth + 1)}
          </div>
        );
      }
      if (id === excludeId) return null;
      const e = n as Entry;
      return (
        <div
          key={id}
          className="picker-item"
          style={{ paddingLeft: 10 + depth * 13 + 18 }}
          onClick={() => onPick(e)}
        >
          <Icon name="file" size={14} />
          <div>
            <div className="picker-title">{e.title}</div>
            {pathOf(id) && <div className="picker-path">{pathOf(id)}</div>}
          </div>
        </div>
      );
    });
  };

  return (
    <Modal title={title} onClose={onClose} wide>
      <input
        className="txt-input"
        placeholder="搜索篇名…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
        style={{ marginBottom: 10 }}
      />
      <div className="picker-list">
        {filtered
          ? filtered.filter((e) => e.id !== excludeId).map((e) => (
              <div key={e.id} className="picker-item" onClick={() => onPick(e)}>
                <Icon name="file" size={14} />
                <div>
                  <div className="picker-title">{e.title}</div>
                  {pathOf(e.id) && <div className="picker-path">{pathOf(e.id)}</div>}
                </div>
              </div>
            ))
          : renderTree(db.rootIds)}
        {((filtered && filtered.length === 0) || (!filtered && db.rootIds.length === 0)) && (
          <div className="tree-empty">没有可关联的篇</div>
        )}
      </div>
    </Modal>
  );
}
