import { useMemo, useState } from 'react';
import { useStore, collectEntries } from '../store';
import { type Entry, type Folder, type ID } from '../types';
import Icon from '../components/Icon';
import { exportEntryHtml, exportEntryPng, exportGraphPng, exportTimelinePng, exportJson } from '../lib/exporter';
import { resolveAsset } from '../lib/assets';
import { isCloud } from '../lib/api';
import { useEffect } from 'react';

type ShareTarget = 'entry' | 'folder' | 'graph' | 'timeline';

export function SharePanel({
  toast,
  mainView,
  graphId,
  timelineId,
}: {
  toast: (s: string) => void;
  mainView: 'editor' | 'graph' | 'timeline' | 'me';
  graphId: ID | null;
  timelineId: ID | null;
}) {
  const db = useStore((s) => s.db);
  const activeId = useStore((s) => s.activeEntryId);
  const entry = activeId ? (db.nodes[activeId] as Entry) : null;
  const setPanel = useStore((s) => s.setRightPanel);
  const createShare = useStore((s) => s.createShare);
  const revokeShare = useStore((s) => s.revokeShare);
  const updateShare = useStore((s) => s.updateShare);
  const deleteShare = useStore((s) => s.deleteShare);

  const folderId = entry?.parentId ?? null;
  const folder = folderId ? (db.nodes[folderId] as Folder) : null;
  const graph = graphId ? db.graphs[graphId] : null;
  const timeline = timelineId ? db.timelines[timelineId] : null;

  // 依据当前视图，列出可分享的目标
  interface TOpt { key: ShareTarget; label: string; hint: string; disabled: boolean }
  const opts: TOpt[] = [];
  if (mainView === 'editor' || mainView === 'me') {
    opts.push({ key: 'entry', label: '当前篇', hint: `将「${entry?.title ?? '—'}」生成只读网页`, disabled: !entry });
    if (folder) opts.push({ key: 'folder', label: '所在文件夹', hint: `将「${folder.name}」（${collectEntries(db, folder.id).length} 篇）打包为一个只读网页，含关系网与时间轴`, disabled: false });
  } else if (mainView === 'graph') {
    opts.push({ key: 'graph', label: '当前关系网', hint: `将「${graph?.name ?? '—'}」生成只读网页`, disabled: !graph });
    if (graph?.scopeFolderId && db.nodes[graph.scopeFolderId]) {
      const f = db.nodes[graph.scopeFolderId] as Folder;
      opts.push({ key: 'folder', label: '所在文件夹', hint: `将「${f.name}」（${collectEntries(db, f.id).length} 篇）打包为一个只读网页`, disabled: false });
    }
  } else {
    opts.push({ key: 'timeline', label: '当前时间轴', hint: `将「${timeline?.name ?? '—'}」生成只读网页`, disabled: !timeline });
  }

  const [target, setTarget] = useState<ShareTarget>('entry');
  // 视图切换导致当前选项失效时，回退到第一个可用项
  const active: ShareTarget = opts.some((o) => o.key === target) ? target : (opts[0]?.key ?? 'entry');
  const activeOpt = opts.find((o) => o.key === active);

  const shares = useMemo(() => Object.values(db.shares).sort((a, b) => b.createdAt - a.createdAt), [db.shares]);

  const doShare = async () => {
    try {
      if (active === 'entry' && entry) {
        await createShare(entry.id, 'entry', {});
        toast('分享链接已生成');
      } else if (active === 'folder' && folder) {
        const gid = Object.values(db.graphs).find((g) => g.scopeFolderId === folder.id)?.id;
        await createShare(folder.id, 'folder', { includeGraphId: gid, includeTimelineId: Object.keys(db.timelines)[0] });
        toast('分享链接已生成');
      } else if (active === 'graph' && graph) {
        await createShare(graph.id, 'graph', {});
        toast('分享链接已生成');
      } else if (active === 'timeline' && timeline) {
        await createShare(timeline.id, 'timeline', {});
        toast('分享链接已生成');
      }
    } catch (e: unknown) {
      toast('生成失败：' + ((e as Error)?.message || '网络错误'));
    }
  };

  const urlOf = (id: string) => `${location.origin}${location.pathname}#/s/${id}`;

  return (
    <>
      <div className="rpanel-head">
        <Icon name="share" size={16} />
        <div className="rpanel-title">分享与导出</div>
        <button className="icon-btn" onClick={() => setPanel('share')}>
          <Icon name="close" size={15} />
        </button>
      </div>
      <div className="rpanel-body">
        {isCloud && (
          <>
            <div className="field">
              <div className="field-label">分享范围</div>
              <div className="seg">
                {opts.map((o) => (
                  <button key={o.key} className={active === o.key ? 'on' : ''} onClick={() => setTarget(o.key)} disabled={o.disabled}>
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="hint" style={{ marginTop: 7 }}>
                {activeOpt?.hint ?? '当前视图暂无可分享的内容'}
              </div>
            </div>

            <button className="btn primary" style={{ width: '100%' }} onClick={doShare} disabled={!activeOpt || activeOpt.disabled}>
              <Icon name="globe" size={14} /> 生成分享链接
            </button>

            <div className="divider" />

            <div className="field-label" style={{ marginBottom: 9 }}>我的分享（{shares.filter((s) => !s.revoked).length} 个有效）</div>
            {shares.length === 0 && <div className="hint">还没有分享过任何内容。分享行为完全由你主动触发，且随时可撤销。</div>}
            {shares.map((sh) => (
              <ShareCard
                key={sh.id}
                share={sh}
                url={urlOf(sh.id)}
                onRevoke={async () => {
                  try { await revokeShare(sh.id); toast('已撤销'); }
                  catch (e: unknown) { toast('撤销失败：' + ((e as Error)?.message || '')); }
                }}
                onDelete={async () => {
                  try { await deleteShare(sh.id); toast('已删除'); }
                  catch (e: unknown) { toast('删除失败：' + ((e as Error)?.message || '')); }
                }}
                onUpdate={(p) => updateShare(sh.id, p)}
                toast={toast}
              />
            ))}

            <div className="divider" />
          </>
        )}

        <div className="field-label" style={{ marginBottom: 9 }}>本地导出</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <button className="btn" disabled={!entry} onClick={() => entry && exportEntryHtml(db, entry.id).then(() => toast('已导出 HTML'))}>
            <Icon name="download" size={13} /> 当前篇导出为 HTML（含图）
          </button>
          <button className="btn" disabled={!entry} onClick={() => entry && exportEntryPng(db, entry.id).then(() => toast('已导出 PNG 长图'))}>
            <Icon name="image" size={13} /> 当前篇导出为 PNG 长图
          </button>
          {graph && (
            <button className="btn" onClick={() => exportGraphPng(db, graph.id).then(() => toast('已导出关系网 PNG'))}>
              <Icon name="image" size={13} /> 当前关系网导出为 PNG
            </button>
          )}
          {timeline && (
            <button className="btn" onClick={() => exportTimelinePng(db, timeline.id).then(() => toast('已导出时间轴 PNG'))}>
              <Icon name="image" size={13} /> 当前时间轴导出为 PNG
            </button>
          )}
          <button className="btn" onClick={() => { exportJson(db); toast('已导出 JSON 备份'); }}>
            <Icon name="download" size={13} /> 全部数据导出 JSON
          </button>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="file" size={13} /> 打印 / 存为 PDF
          </button>
        </div>

        <div className="hint" style={{ marginTop: 14 }}>
          墨界没有广场、动态与评论。默认全部内容仅自己可见。
        </div>
      </div>
    </>
  );
}

function ShareCard({
  share,
  url,
  onRevoke,
  onDelete,
  onUpdate,
  toast,
}: {
  share: import('../types').ShareLink;
  url: string;
  onRevoke: () => void;
  onDelete: () => void;
  onUpdate: (p: Partial<import('../types').ShareLink>) => void;
  toast: (s: string) => void;
}) {
  const db = useStore((s) => s.db);
  const node = db.nodes[share.targetId];
  const [cover, setCover] = useState<string>('');
  const [pwMode, setPwMode] = useState(false);

  const firstEntry = node
    ? node.kind === 'entry'
      ? (node as Entry)
      : collectEntries(db, node.id)[0]
    : undefined;

  useEffect(() => {
    const c = firstEntry?.cover;
    if (c) resolveAsset(c).then(setCover);
    else setCover('');
  }, [firstEntry?.cover]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('链接已复制');
    } catch {
      prompt('复制此链接：', url);
    }
  };

  return (
    <div className={`share-card${share.revoked ? ' revoked' : ''}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <Icon name={share.targetKind === 'folder' ? 'folder' : 'file'} size={13} />
        <strong style={{ fontSize: 12.5, flex: 1 }}>{share.title}</strong>
        {share.password && <Icon name="lock" size={12} />}
        {share.revoked && <span style={{ fontSize: 10.5, color: 'var(--clay)' }}>已撤销</span>}
      </div>

      <div className="share-url">{url}</div>

      <div className="og-preview" title="微信 / QQ 卡片预览效果（Open Graph）">
        <div className="og-thumb">{cover ? <img src={cover} alt="" /> : <Icon name="image" size={17} />}</div>
        <div style={{ minWidth: 0 }}>
          <div className="og-title">{share.title}</div>
          <div className="og-desc">{firstEntry?.summary || '来自墨界 InkWorld 的世界观设定'}</div>
        </div>
      </div>

      {!share.revoked && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={copy}><Icon name="copy" size={11} /> 复制</button>
          <button className="btn sm" onClick={() => window.open(url, '_blank')}>预览</button>
          <button className="btn sm" onClick={() => setPwMode((v) => !v)}>
            <Icon name="lock" size={11} /> {share.password ? '改密码' : '加密码'}
          </button>
          <button className="btn sm danger" onClick={onRevoke}>撤销</button>
          <button className="btn sm" onClick={onDelete} title="从列表移除">删除</button>
        </div>
      )}

      {share.revoked && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={onDelete}>删除</button>
        </div>
      )}

      {pwMode && (
        <div style={{ display: 'flex', gap: 6, marginTop: 7 }}>
          <input
            className="txt-input"
            placeholder="设置访问密码，留空则取消"
            defaultValue={share.password ?? ''}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const v = (e.target as HTMLInputElement).value.trim();
                // 注意：传空字符串而非 undefined —— JSON.stringify 会丢弃 undefined 字段，
                // 导致服务端收到空对象而保留旧密码，出现「本地已取消、访客仍需密码」的不同步。
                onUpdate({ password: v });
                setPwMode(false);
                toast(v ? '密码已设置' : '密码已取消');
              }
            }}
          />
        </div>
      )}
    </div>
  );
}
