import { useEffect, useMemo, useState } from 'react';
import { useStore, collectEntries } from './store';
import { type DB, DEFAULT_PAGE_STYLE, type Entry, type ID, type PageStyle, type RelationGraph, type TimelineBoard, type TreeNode, fontCss } from './types';
import { hydrateDoc } from './lib/assets';
import { renderDocToHtml, renderGraphSvg, renderTimelineHtml } from './lib/render';
import { getShareApi, ShareError } from './lib/api';
import Icon from './components/Icon';

/** 从公开接口拉取的分享内容（元数据 + 内容快照） */
export interface RemoteShare {
  id: string;
  targetId: string;
  targetKind: 'entry' | 'folder' | 'graph' | 'timeline';
  title: string;
  createdAt: number;
  revoked: boolean;
  expiresAt: number;
  password?: string;
  includeGraphId?: string;
  includeTimelineId?: string;
  views: number;
  nodes: Record<string, Entry>;
  graph: RelationGraph | null;
  timeline: TimelineBoard | null;
}

/**
 * 只读分享视图：/#/s/<shareId>
 * MVP 用同源前端渲染模拟 SSR 只读页；生产环境把此组件放到 Node SSR 路由，
 * 注入 OG 标签即可被微信/QQ 抓取为卡片。
 *
 * 分享数据存于后端公开存储（与用户私有 db 隔离），因此：
 *  - 创建者本人：本地 db.shares 已有记录，直接用本地数据渲染；
 *  - 其他任何人：本地没有记录，从 GET /api/share/:id 拉取内容快照渲染。
 */
export function ShareView({ shareId }: { shareId: string }) {
  const db = useStore((s) => s.db);
  const localShare = db.shares[shareId];
  const [remote, setRemote] = useState<RemoteShare | null>(null);
  const [remoteErr, setRemoteErr] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [pwNeeded, setPwNeeded] = useState(false); // 远端分享需要密码（已拉到标题，但未解锁）
  const [pwTitle, setPwTitle] = useState(''); // 密码门标题（来自服务端，避免泄露内容）
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [docs, setDocs] = useState<Record<string, string>>({});

  // 本地没有此分享（别人 / 未登录）→ 从公开接口拉取
  useEffect(() => {
    if (localShare) return;
    let alive = true;
    setPwNeeded(false);
    setPwTitle('');
    setPwErr(null);
    getShareApi(shareId)
      .then((s) => { if (alive) { setRemote(s as RemoteShare); setUnlocked(true); } })
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof ShareError) {
          if (e.code === 'password_required') { setPwNeeded(true); setPwTitle(e.title || ''); return; }
          setRemoteErr(e.code || 'not_found');
          return;
        }
        setRemoteErr('not_found');
      });
    return () => { alive = false; };
  }, [localShare, shareId]);

  // 远端分享：带密码重新拉取，由服务端校验（密码不会落到前端）
  async function submitPw() {
    if (!pw.trim()) { setPwErr('请输入密码'); return; }
    setPwErr(null);
    try {
      const s = await getShareApi(shareId, pw);
      setRemote(s as RemoteShare);
      setUnlocked(true);
    } catch (e: unknown) {
      if (e instanceof ShareError) {
        if (e.code === 'password_wrong') { setPwErr('密码不正确'); return; }
        setRemoteErr(e.code || 'not_found');
        return;
      }
      setRemoteErr('not_found');
    }
  }

  const share = (localShare || remote) as (import('./types').ShareLink | RemoteShare) | null;

  const isRemotePw = !localShare && pwNeeded;
  const showPwGate = isRemotePw || (!!localShare && !!(share as { password?: string })?.password && !unlocked);

  const ok = !!share && !share.revoked && (!share.password || unlocked);

  // 渲染用的数据库：远程分享用拉取到的内容快照构建合成 db
  const renderDb = useMemo<DB>(() => {
    if (remote && !localShare && share) {
      const g: Record<string, RelationGraph> = {};
      const t: Record<string, TimelineBoard> = {};
      if (remote.includeGraphId && remote.graph) g[remote.includeGraphId] = remote.graph;
      if (remote.includeTimelineId && remote.timeline) t[remote.includeTimelineId] = remote.timeline;
      if (remote.targetKind === 'graph' && remote.graph) g[remote.targetId] = remote.graph;
      if (remote.targetKind === 'timeline' && remote.timeline) t[remote.targetId] = remote.timeline;
      return {
        version: 1,
        rootIds: [],
        nodes: (remote.nodes || {}) as Record<ID, TreeNode>,
        graphs: g,
        timelines: t,
        shares: {},
        pageStyle: (remote as { pageStyle?: PageStyle }).pageStyle || { ...DEFAULT_PAGE_STYLE },
      };
    }
    return db;
  }, [remote, localShare, share, db]);

  const entries = useMemo(() => {
    if (!share) return [];
    if (remote && !localShare) {
      const list = (Object.values((share as RemoteShare).nodes || {}) as TreeNode[]).filter((n) => n.kind === 'entry') as Entry[];
      return list;
    }
    if (share.targetKind === 'entry') return [db.nodes[share.targetId] as Entry].filter(Boolean);
    if (share.targetKind === 'graph') {
      const g = db.graphs[share.targetId];
      const ids = g ? g.nodes.map((n) => n.entryId).filter(Boolean) : [];
      return ids.map((id) => db.nodes[id as string]).filter((e) => e && e.kind === 'entry') as Entry[];
    }
    if (share.targetKind === 'timeline') {
      const t = db.timelines[share.targetId];
      const ids = t ? t.events.map((e) => e.entryId).filter(Boolean) : [];
      return ids.map((id) => db.nodes[id as string]).filter((e) => e && e.kind === 'entry') as Entry[];
    }
    return collectEntries(db, share.targetId);
  }, [share, remote, localShare, db]);

  // 注入 OG 标签（生产环境应由 SSR 输出）
  useEffect(() => {
    if (!share) return;
    const first = entries[0];
    document.title = `${share.title} · 墨界`;
    const metas: [string, string][] = [
      ['og:title', share.title],
      ['og:description', first?.summary || '来自墨界 InkWorld 的世界观设定'],
      ['og:type', 'article'],
      ['og:site_name', '墨界 InkWorld'],
    ];
    const created: HTMLMetaElement[] = [];
    metas.forEach(([p, c]) => {
      const m = document.createElement('meta');
      m.setAttribute('property', p);
      m.setAttribute('content', c);
      document.head.appendChild(m);
      created.push(m);
    });
    return () => {
      created.forEach((m) => m.remove());
      document.title = '墨界 InkWorld';
    };
  }, [share, entries]);

  // 水合图片 + 渲染 HTML
  useEffect(() => {
    if (!ok) return;
    let alive = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const e of entries) {
        const doc = await hydrateDoc(e.content);
        out[e.id] = renderDocToHtml(doc, renderDb, (s) => s, true);
      }
      if (alive) setDocs(out);
    })();
    return () => {
      alive = false;
    };
  }, [ok, entries, renderDb]);

  // —— 各类拦截态（Hook 已声明完毕，下面才提前 return） ——
  if (localShare && localShare.revoked) return <Gate title="链接已撤销" desc="创作者已关闭此分享链接的访问。" icon="lock" />;
  if (localShare && localShare.expiresAt && Date.now() > localShare.expiresAt) return <Gate title="链接已过期" desc="此分享链接的有效期已结束。" icon="lock" />;
  if (remoteErr === 'revoked') return <Gate title="链接已撤销" desc="创作者已关闭此分享链接的访问。" icon="lock" />;
  if (remoteErr === 'expired') return <Gate title="链接已过期" desc="此分享链接的有效期已结束。" icon="lock" />;
  // 密码门：远端分享由服务端校验（未解锁前拿不到内容），本地分享用本地密码
  if (showPwGate) {
    const gateTitle = isRemotePw ? pwTitle : (share?.title ?? '');
    const enter = () => {
      if (isRemotePw) { void submitPw(); return; }
      if (pw === (share as { password?: string })?.password) setUnlocked(true);
      else alert('密码不正确');
    };
    return (
      <div className="pw-gate">
        <div className="pw-box">
          <Icon name="lock" size={26} />
          <h3 style={{ fontFamily: 'var(--serif)', margin: '10px 0 5px' }}>需要访问密码</h3>
          <p className="hint" style={{ marginBottom: 14 }}>「{gateTitle}」已被创作者加密</p>
          <input
            className="txt-input"
            type="password"
            value={pw}
            autoFocus
            placeholder="输入密码"
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && enter()}
          />
          {pwErr && <div style={{ color: '#c0392b', fontSize: 13, marginTop: 8 }}>{pwErr}</div>}
          <button
            className="btn primary"
            style={{ width: '100%', marginTop: 10, justifyContent: 'center' }}
            onClick={enter}
          >
            进入
          </button>
        </div>
      </div>
    );
  }
  if (!share) {
    if (!localShare && remote === null && remoteErr === null) return <Loading />;
    return <Gate title="链接不存在" desc="这个分享链接可能已被删除。" />;
  }

  const isGraph = share.targetKind === 'graph';
  const isTimeline = share.targetKind === 'timeline';
  const isFolder = share.targetKind === 'folder';
  const graphSvg = share.includeGraphId
    ? renderGraphSvg(renderDb, share.includeGraphId)
    : isGraph
      ? renderGraphSvg(renderDb, share.targetId)
      : '';
  const timelineHtml = share.includeTimelineId
    ? renderTimelineHtml(renderDb, share.includeTimelineId)
    : isTimeline
      ? renderTimelineHtml(renderDb, share.targetId)
      : '';

  return (
    <div className="share-view" style={{ background: '#fff', minHeight: '100vh' }}>
      <ShareStyles />
      <div className="share-topbar">
        <div className="share-brand">
          <span className="brand-logo" style={{ width: 22, height: 22, fontSize: 11 }}>墨</span>
          墨界
        </div>
        <span className="share-badge">只读分享</span>
        <div className="spacer" />
        <a className="btn sm" href={location.pathname} style={{ textDecoration: 'none' }}>
          我也要写
        </a>
      </div>

      {isFolder && (
        <div className="share-toc">
          <h1>{share.title}</h1>
          <div className="hint">共 {entries.length} 篇 · {new Date(share.createdAt).toLocaleDateString('zh-CN')} 分享</div>
          <div className="share-toc-list">
            {entries.map((e) => (
              <a className="share-toc-item" key={e.id} href={`#entry-${e.id}`} style={{ textDecoration: 'none' }}>
                {e.title}
              </a>
            ))}
          </div>
          {graphSvg && (
            <section style={{ marginTop: 28 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 17 }}>人物关系网</h2>
              <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 12, padding: 12, background: '#fbfaf8' }}
                   dangerouslySetInnerHTML={{ __html: graphSvg }} />
            </section>
          )}
          {timelineHtml && (
            <section style={{ marginTop: 24 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 17 }}>时间轴</h2>
              <div dangerouslySetInnerHTML={{ __html: timelineHtml }} />
            </section>
          )}
        </div>
      )}

      {(isGraph || isTimeline) && (
        <div className="share-toc">
          <h1>{share.title}</h1>
          <div className="hint">来自墨界 InkWorld 的只读分享 · {new Date(share.createdAt).toLocaleDateString('zh-CN')}</div>
          {graphSvg && (
            <section style={{ marginTop: 28 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 17 }}>人物关系网</h2>
              <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 12, padding: 12, background: '#fbfaf8' }}
                   dangerouslySetInnerHTML={{ __html: graphSvg }} />
            </section>
          )}
          {timelineHtml && (
            <section style={{ marginTop: 24 }}>
              <h2 style={{ fontFamily: 'var(--serif)', fontSize: 17 }}>时间轴</h2>
              <div dangerouslySetInnerHTML={{ __html: timelineHtml }} />
            </section>
          )}
          {entries.length > 0 && (
            <div className="share-toc-list" style={{ marginTop: 24 }}>
              {entries.map((e) => (
                <a className="share-toc-item" key={e.id} href={`#entry-${e.id}`} style={{ textDecoration: 'none' }}>
                  {e.title}
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {entries.map((e) => (
        <article
          key={e.id}
          id={`entry-${e.id}`}
          className="share-entry"
          style={{
            background: renderDb.pageStyle.background,
            color: renderDb.pageStyle.textColor,
            fontFamily: fontCss(renderDb.pageStyle.fontFamily),
            fontSize: renderDb.pageStyle.fontSize,
            lineHeight: renderDb.pageStyle.lineHeight,
            ['--img-radius' as string]: renderDb.pageStyle.imageRadius + 'px',
            ['--para-gap' as string]: renderDb.pageStyle.paragraphSpacing + 'px',
          }}
        >
          <div className="share-entry-inner" style={{ maxWidth: renderDb.pageStyle.maxWidth || 900 }}>
            <h1 style={{ fontSize: '1.9em', margin: '0 0 .3em', lineHeight: 1.3 }}>{e.title}</h1>
            {e.tags.length > 0 && (
              <div style={{ marginBottom: '1.4em', fontSize: 11.5, color: 'var(--ink-3)' }}>
                {e.tags.map((t) => '#' + t).join('  ')}
              </div>
            )}
            <div className="doc" dangerouslySetInnerHTML={{ __html: docs[e.id] ?? '<p style="opacity:.4">载入中…</p>' }} />
            <div style={{ clear: 'both' }} />
          </div>
        </article>
      ))}

      <div className="share-foot">
        由 <b>墨界 InkWorld</b> 生成 · 内容归创作者所有
        <br />
        创作者可随时撤销此链接
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="pw-gate">
      <div className="pw-box">
        <div className="hint">正在加载分享内容…</div>
      </div>
    </div>
  );
}

function Gate({ title, desc, icon = 'info' }: { title: string; desc: string; icon?: string }) {
  return (
    <div className="pw-gate">
      <div className="pw-box">
        <Icon name={icon} size={26} />
        <h3 style={{ fontFamily: 'var(--serif)', margin: '10px 0 5px' }}>{title}</h3>
        <p className="hint">{desc}</p>
        <a className="btn" href={location.pathname} style={{ marginTop: 14, textDecoration: 'none' }}>
          去墨界看看
        </a>
      </div>
    </div>
  );
}

/** 只读页的文档样式（与编辑器视觉一致） */
function ShareStyles() {
  return (
    <style>{`
      .share-entry .doc>*+*{margin-top:var(--para-gap,12px)}
      .share-entry .doc p{margin:0}
      .share-entry .doc h1{font-size:1.7em;margin:1.1em 0 0;line-height:1.35}
      .share-entry .doc h2{font-size:1.35em;margin:1em 0 0;border-bottom:1px solid rgba(0,0,0,.08);padding-bottom:.24em}
      .share-entry .doc h3{font-size:1.12em;margin:.85em 0 0}
      .share-entry .doc ul,.share-entry .doc ol{padding-left:1.35em;margin:0}
      .share-entry .doc li{margin:.28em 0}
      .share-entry .doc blockquote{border-left:3px solid #8fa6b8;padding:.1em 0 .1em .95em;color:#6b665e;margin:0}
      .share-entry .doc hr{border:none;height:1px;background:rgba(0,0,0,.1);margin:1.7em 0}
      .share-entry .doc mark{background:rgba(201,183,156,.42);padding:.05em .15em;border-radius:3px}
      .share-entry .doc code{background:rgba(0,0,0,.055);padding:.1em .35em;border-radius:4px;font-size:.9em}
      .share-entry .doc pre{background:rgba(0,0,0,.045);padding:.85em 1em;border-radius:10px;overflow-x:auto;font-size:.88em;margin:0}
      .share-entry .doc figure{margin:0;line-height:0}
      .share-entry .doc figure.float-left{float:left;margin:4px 22px 12px 0}
      .share-entry .doc figure.float-right{float:right;margin:4px 0 12px 22px}
      .share-entry .doc figure.float-none{clear:both;text-align:center}
      .share-entry .doc figure img{max-width:100%;height:auto;border-radius:var(--img-radius,10px);box-shadow:0 2px 12px rgba(58,58,56,.1)}
      .share-entry .doc figcaption{font-size:11.5px;color:#9a948a;text-align:center;margin-top:6px;line-height:1.5;font-family:var(--sans)}
      .share-entry .doc a.entry-link{color:#4d7a5f;text-decoration:none;border-bottom:1px solid rgba(77,122,95,.32)}
      .share-entry .doc .entry-link-static{color:#4d7a5f;border-bottom:1px dotted rgba(77,122,95,.4)}
      .tlbox{border:1px solid var(--line);border-radius:12px;padding:14px;background:#fbfaf8;overflow-x:auto}
      .tll{display:flex;align-items:center;gap:10px;min-height:56px;border-bottom:1px dashed var(--line)}
      .tll:last-child{border-bottom:none}
      .tlh{width:118px;flex:0 0 118px;display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500}
      .tlh i{width:8px;height:8px;border-radius:50%;flex:0 0 8px}
      .tlh em{font-size:9.5px;color:var(--ink-3);font-style:normal}
      .tlt{position:relative;flex:1;height:52px;min-width:420px}
      .tlbase{position:absolute;left:0;right:0;top:26px;height:2px;opacity:.25}
      .tle{position:absolute;top:26px;transform:translateY(-50%);background:#fff;border:1px solid var(--line);
        border-left:3px solid;border-radius:6px;padding:4px 8px;font-size:11px;white-space:nowrap;box-shadow:0 1px 2px rgba(58,58,56,.05)}
      .tle b{display:block;font-weight:500}
      .tle span{font-size:9.5px;color:var(--ink-3)}
      @media(max-width:640px){
        .share-entry .doc figure.float-left,.share-entry .doc figure.float-right{float:none;width:100%!important;margin:12px 0}
      }
    `}</style>
  );
}
