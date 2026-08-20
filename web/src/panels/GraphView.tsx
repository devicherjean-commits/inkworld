import { useMemo, useRef, useState, useEffect, Component, type ReactNode } from 'react';
import { useStore } from '../store';
import { type Entry, DEFAULT_PAGE_STYLE, type GraphNode, type GraphEdge, RELATION_META, type RelationType } from '../types';
import Icon from '../components/Icon';
import SaveButton from '../components/SaveButton';
import { LinkPicker } from '../components/LinkPicker';
import { Modal } from '../components/Modal';
import { putAsset, resolveAsset } from '../lib/assets';

const NODE_W = 128;
const NODE_H = 40;
const MIN_K = 0.35;
const MAX_K = 2.4;
// 世界半幅：画布固定大小范围，平移/缩放都限制在这个范围内，避免无限画布
const WORLD = 4000;

// 兜底工具：导入/损坏数据里字段可能是对象、undefined、Symbol 等，
// 渲染前一律收敛成安全的基础类型，杜绝「Objects are not valid as a React child/style」白屏。
const safeStr = (v: unknown, fallback = ''): string => {
  if (typeof v === 'string') return v;
  if (v == null) return fallback;
  try { return typeof v === 'object' || typeof v === 'function' ? JSON.stringify(v) : String(v); }
  catch { return fallback; }
};
const safeNum = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
};

// 根据页面底色推导点阵颜色：浅底用淡灰点、深底用淡白点，避免暗色页面下出现刺眼的「白点点」。
const dotColor = (bg: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(String(bg).trim());
  if (!m) return 'rgba(128,128,128,0.18)';
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.10)';
};

/** 人物关系网：可拖拽画布 + 节点 + 连线，节点点击跳转对应篇 */
export function GraphView({ graphId }: { graphId: string }) {
  const graph = useStore((s) => s.db.graphs[graphId]);
  const store = useStore.getState();
  // 页面背景与整本世界观统一页面样式一致：关系网 / 时间轴 / 正文 共用 db.pageStyle
  const pageBg = useStore((s) => s.db.pageStyle?.background) || DEFAULT_PAGE_STYLE.background;

  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [sel, setSel] = useState<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [edgeEdit, setEdgeEdit] = useState<string | null>(null);
  const [nodeStyle, setNodeStyle] = useState<string | null>(null);
  const [nameModal, setNameModal] = useState<{ kind: 'node' | 'blank' | 'graph'; nodeId?: string; init?: string } | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [ocModal, setOcModal] = useState<{ node?: GraphNode } | null>(null);
  const [ocListOpen, setOcListOpen] = useState(false);
  const dragNode = useRef<{ id: string; dx: number; dy: number } | null>(null);
  // 拖动中的实时坐标：仅存在本地 ref，绝不直接改 store 里的节点对象（避免破坏 Zustand 不可变约定，
  // 在快速拖动 / 并发渲染时引发「状态与渲染不同步」甚至渲染崩溃）。松手时才通过 moveGraphNode 提交。
  const livePos = useRef<{ id: string; x: number; y: number } | null>(null);
  const panning = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [, force] = useState(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; cx: number; cy: number; view: { x: number; y: number; k: number } } | null>(null);
  const didDrag = useRef(false);
  const downInfo = useRef<{ kind: 'node' | 'edge' | 'bg'; id: string | null }>({ kind: 'bg', id: null });
  const lastTap = useRef<{ id: string; t: number }>({ id: '', t: 0 });

  const clampK = (k: number) => Math.max(MIN_K, Math.min(MAX_K, Number.isFinite(k) ? k : 1));
  const clampPan = (v: number) => Math.max(-WORLD, Math.min(WORLD, Number.isFinite(v) ? v : 0));
  const setViewSafe = (updater: ((v: typeof view) => typeof view) | typeof view) => {
    setView((prev) => {
      const next = typeof updater === 'function' ? (updater as (v: typeof view) => typeof view)(prev) : updater;
      return {
        x: clampPan(next.x),
        y: clampPan(next.y),
        k: clampK(next.k),
      };
    });
  };

  const toWorld = (clientX: number, clientY: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
  };

  const startPinch = () => {
    const pts = Array.from(pointers.current.values());
    if (pts.length !== 2) return;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    pinch.current = { dist, cx, cy, view: { ...view } };
  };

  const onPointerDownCanvas = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== -1) return;
    const svg = svgRef.current;
    if (!svg) return;
    const target = e.target as Element;
    const nodeEl = target.closest('.gnode') as SVGGElement | null;
    const edgeEl = nodeEl ? null : (target.closest('.gedge') as SVGGElement | null);
    try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    didDrag.current = false;

    if (pointers.current.size === 2) {
      dragNode.current = null;
      panning.current = null;
      downInfo.current = { kind: 'bg', id: null };
      startPinch();
      return;
    }

    if (nodeEl) {
      const id = nodeEl.dataset.id;
      const n = id ? nodeMap[id] : null;
      if (n) {
        // 连线模式：按下目标节点即完成连线（避免依赖 click 事件，pointer capture 会拦截 click）
        if (connectFrom && connectFrom !== n.id) {
          store.addGraphEdge(graphId, connectFrom, n.id, 'ally', '关系');
          setConnectFrom(null);
          setSel(n.id);
          setSelEdge(null);
          downInfo.current = { kind: 'node', id: n.id };
          return;
        }
        const w = toWorld(e.clientX, e.clientY);
        dragNode.current = { id: n.id, dx: w.x - n.x, dy: w.y - n.y };
        livePos.current = { id: n.id, x: n.x, y: n.y };
        setSel(n.id);
        setSelEdge(null);
        downInfo.current = { kind: 'node', id: n.id };
        return;
      }
    }

    if (edgeEl) {
      const id = edgeEl.dataset.id;
      if (id) {
        setSelEdge(id);
        setSel(null);
        setConnectFrom(null);
        downInfo.current = { kind: 'edge', id };
        return;
      }
    }

    if (target === svg || target.classList.contains('graph-bg') || target.classList.contains('graph-canvas')) {
      panning.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      setSel(null);
      setSelEdge(null);
      setConnectFrom(null);
      downInfo.current = { kind: 'bg', id: null };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.abs(e.movementX) > 1 || Math.abs(e.movementY) > 1) didDrag.current = true;

    if (dragNode.current) {
      const w = toWorld(e.clientX, e.clientY);
      const n = (graph.nodes || []).find((v) => v.id === dragNode.current!.id);
      if (n) {
        const x = Math.round(w.x - dragNode.current.dx);
        const y = Math.round(w.y - dragNode.current.dy);
        livePos.current = { id: dragNode.current.id, x, y };
        force((v) => v + 1);
      }
    } else if (pointers.current.size === 2 && pinch.current) {
      const pts = Array.from(pointers.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinch.current.dist < 4) return;
      const scale = dist / pinch.current.dist;
      const k2 = clampK(pinch.current.view.k * scale);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      const wx = (pinch.current.cx - pinch.current.view.x) / pinch.current.view.k;
      const wy = (pinch.current.cy - pinch.current.view.y) / pinch.current.view.k;
      setViewSafe({ k: k2, x: cx - wx * k2, y: cy - wy * k2 });
    } else if (panning.current) {
      // 必须先在此处同步快照：setViewSafe 的 updater 由 React 延迟到渲染期才执行，
      // 快速拖动时若其间 endPointer 已把 panning.current 置空，updater 内再读 panning.current 会抛
      // 「Cannot read properties of null」→ 先复制到局部常量，updater 只读它。
      const p = panning.current;
      setViewSafe((v) => ({ ...v, x: p.vx + (e.clientX - p.x), y: p.vy + (e.clientY - p.y) }));
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (svg) { try { svg.releasePointerCapture(e.pointerId); } catch { /* ignore */ } }
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      if (dragNode.current) {
        const lp = livePos.current;
        const n = (graph.nodes || []).find((v) => v.id === dragNode.current!.id);
        if (n && lp && lp.id === n.id) store.moveGraphNode(graphId, n.id, lp.x, lp.y);
        livePos.current = null;
        dragNode.current = null;
      }
      panning.current = null;
      pinch.current = null;
    } else if (pointers.current.size === 1) {
      pinch.current = null;
      dragNode.current = null;
      const remaining = Array.from(pointers.current.entries())[0];
      panning.current = { x: remaining[1].x, y: remaining[1].y, vx: view.x, vy: view.y };
    }

    // 单击/双击判定（pointer capture 会拦截 click 事件，故在此自行处理）
    if (!didDrag.current && pointers.current.size === 0) {
      const di = downInfo.current;
      const now = Date.now();
      if (di.kind === 'node' && di.id) {
        const n = nodeMap[di.id];
        if (lastTap.current.id === di.id && now - lastTap.current.t < 350) {
          lastTap.current = { id: '', t: 0 };
          if (n?.entryId) useStore.getState().openEntry(n.entryId);
        } else {
          lastTap.current = { id: di.id, t: now };
        }
      } else if (di.kind === 'edge' && di.id) {
        if (lastTap.current.id === di.id && now - lastTap.current.t < 350) {
          lastTap.current = { id: '', t: 0 };
          setEdgeEdit(di.id);
        } else {
          lastTap.current = { id: di.id, t: now };
        }
      }
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const k2 = clampK(view.k * (e.deltaY > 0 ? 0.9 : 1.1));
    setViewSafe({ k: k2, x: mx - ((mx - view.x) / view.k) * k2, y: my - ((my - view.y) / view.k) * k2 });
  };

  const startConnect = () => {
    if (!sel) return;
    setConnectFrom(sel);
    setSelEdge(null);
  };

  const addFromEntry = (e: Entry) => {
    store.addGraphNode(graphId, { entryId: e.id, label: e.title, x: 120 + Math.random() * 320, y: 100 + Math.random() * 260 });
    setPicker(false);
  };

  const addBlank = () => openName({ kind: 'blank' });

  const openName = (m: { kind: 'node' | 'blank' | 'graph'; nodeId?: string; init?: string }) => {
    setNameDraft(m.init ?? (m.kind === 'blank' ? '新节点' : ''));
    setNameModal(m);
  };

  const submitName = () => {
    if (!nameModal) return;
    const v = nameDraft.trim();
    if (!v) { setNameModal(null); setNameDraft(''); return; }
    if (nameModal.kind === 'blank') store.addGraphNode(graphId, { label: v, x: 140 + Math.random() * 300, y: 120 + Math.random() * 240 });
    else if (nameModal.kind === 'node' && nameModal.nodeId) store.renameGraphNode(graphId, nameModal.nodeId, v);
    else if (nameModal.kind === 'graph') store.renameGraph(graphId, v);
    setNameModal(null);
    setNameDraft('');
  };

  const autoLayout = () => {
    const nodes = graph.nodes || [];
    const n = nodes.length;
    if (!n) return;
    const cx = 420, cy = 300, R = Math.max(150, n * 32);
    nodes.forEach((node, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      store.moveGraphNode(graphId, node.id, Math.round(cx + R * Math.cos(a)), Math.round(cy + R * Math.sin(a)));
    });
    setViewSafe({ x: 0, y: 0, k: 1 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA' || (document.activeElement as HTMLElement | null)?.isContentEditable;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !typing) {
        store.removeGraphNode(graphId, sel);
        setSel(null);
      }
      if (e.key === 'Escape') { setConnectFrom(null); setSel(null); setSelEdge(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, graphId]); // eslint-disable-line

  if (!graph) return <div className="empty-state"><div className="es-inner"><h3>关系网不存在</h3><p>该关系网可能已被删除。</p></div></div>;

  const nodeMap = useMemo(() => Object.fromEntries((graph.nodes || []).map((n) => [n.id, n])), [graph.nodes]);
  // 取节点的渲染坐标：拖动中的节点用 livePos 实时值，其余用存储值（一律收敛为安全数字）
  const nodePos = (n: GraphNode): { x: number; y: number } => {
    const lp = livePos.current;
    if (lp && lp.id === n.id) return { x: lp.x, y: lp.y };
    return { x: safeNum(n.x), y: safeNum(n.y) };
  };
  const selNode = sel ? nodeMap[sel] : null;
  const selEdgeObj = selEdge ? graph.edges.find((e) => e.id === selEdge) : null;
  // 浮动操作条的位置（屏幕坐标），随平移/缩放一起更新
  const selPos = selNode ? nodePos(selNode) : null;
  const nodeBar = selPos ? { x: view.x + (selPos.x + NODE_W) * view.k + 12, y: view.y + selPos.y * view.k } : null;
  const edgeMid = selEdgeObj ? (() => {
    const a = nodeMap[selEdgeObj.source]; const b = nodeMap[selEdgeObj.target];
    if (!a || !b) return null;
    const ap = nodePos(a); const bp = nodePos(b);
    const mx = (ap.x + bp.x) / 2 + NODE_W / 2; const my = (ap.y + bp.y) / 2 + NODE_H / 2;
    return { x: view.x + mx * view.k, y: view.y + my * view.k };
  })() : null;

  return (
    <div className="graph-wrap" style={{ background: pageBg }}>
      <svg
        ref={svgRef}
        className={`graph-svg${panning.current ? ' panning' : ''}`}
        onPointerDown={onPointerDownCanvas}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={endPointer}
        onWheel={onWheel}
      >
        <defs>
          <pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="1.2" cy="1.2" r="1.2" fill={dotColor(pageBg)} />
          </pattern>
        </defs>
        <rect className="graph-bg" width="100%" height="100%" fill="transparent" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {/* 固定大小范围的世界画布：点阵随画布移动，平移被限制在 ±WORLD 范围内 */}
          <rect className="graph-canvas" x={-WORLD} y={-WORLD} width={WORLD * 2} height={WORLD * 2} fill="url(#dots)" />
          {(graph.edges || []).map((ed) => {
            const a = nodeMap[ed.source];
            const b = nodeMap[ed.target];
            if (!a || !b) return null;
            const meta = RELATION_META[ed.type as RelationType] ?? { name: '关系', color: '#8FA6B8', dash: '' };
            const label = safeStr(ed.label);
            const ap = nodePos(a); const bp = nodePos(b);
            const x1 = ap.x + NODE_W / 2, y1 = ap.y + NODE_H / 2;
            const x2 = bp.x + NODE_W / 2, y2 = bp.y + NODE_H / 2;
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
            const stroke = safeStr(ed.color || meta.color, meta.color);
            return (
              <ItemBoundary key={ed.id}>
                <g
                  className={`gedge${selEdge === ed.id ? ' sel' : ''}`}
                  data-id={ed.id}
                >
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={16} />
                  <line className="gedge-line" x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={selEdge === ed.id ? 3.5 : 2} strokeDasharray={ed.lineStyle === 'dashed' ? '6 4' : ed.lineStyle === 'dotted' ? '2 3' : meta.dash} />
                  {label && (
                    <>
                      <rect className="gedge-label-bg" x={mx - label.length * 5.6 - 4} y={my - 9} width={label.length * 11.2 + 8} height={18} rx={9} />
                      <text className="gedge-label" x={mx} y={my + 4} textAnchor="middle" fill={stroke}>{label}</text>
                    </>
                  )}
                </g>
              </ItemBoundary>
            );
          })}

          {(graph.nodes || []).map((n) => {
            const p = nodePos(n);
            const hasAvatar = !!n.avatar;
            return (
            <ItemBoundary key={n.id}>
              <g
                data-id={n.id}
                className={`gnode${sel === n.id ? ' sel' : ''}${connectFrom === n.id ? ' connect' : ''}`}
                transform={`translate(${p.x},${p.y})`}
              >
                <rect
                  className="gnode-box"
                  width={NODE_W}
                  height={NODE_H}
                  rx={10}
                  fill={safeStr(n.fill || n.color, '#8FA6B8')}
                  stroke={safeStr(n.borderColor || n.color, '#8FA6B8')}
                  strokeWidth={safeNum(n.borderWidth, 1.5)}
                  strokeDasharray={n.borderStyle === 'dashed' ? '6 4' : n.borderStyle === 'dotted' ? '2 3' : n.borderStyle === 'none' ? '0' : undefined}
                  opacity={connectFrom && connectFrom !== n.id ? 0.55 : 1}
                />
                {/* 头像：矩形色块左侧的圆形头像（有则显示，否则不占位） */}
                {hasAvatar && <NodeAvatar node={n} />}
                <text
                  className="gnode-text"
                  x={hasAvatar ? 44 : NODE_W / 2}
                  y={NODE_H / 2 + 4.5}
                  textAnchor="middle"
                  style={{ fontFamily: safeStr(n.fontFamily, 'serif-cn'), fontSize: safeNum(n.fontSize, 13), fill: '#3a3a38' }}
                >
                  {(() => { const l = safeStr(n.label); return l.length > 8 ? l.slice(0, 8) + '…' : l; })()}
                </text>
                {n.entryId && <circle cx={hasAvatar ? NODE_W - 10 : NODE_W - 10} cy={10} r={3.2} fill="#fff" opacity={0.9} />}
              </g>
            </ItemBoundary>
            );
          })}
        </g>
      </svg>

      {ocListOpen && (
        <div className="g-oc-list">
          <div className="g-oc-list-head">
            <b>OC 列表（{graph.nodes?.length ?? 0}）</b>
            <button className="icon-btn" title="关闭" onClick={() => setOcListOpen(false)}><Icon name="close" size={13} /></button>
          </div>
          <div className="g-oc-list-scroll">
            {graph.nodes?.length ? graph.nodes.map((n) => (
              <div
                key={n.id}
                className={`g-oc-item${sel === n.id ? ' on' : ''}`}
                onClick={() => {
                  // 定位到该节点：把画布平移使节点出现在视野中心
                  const p = nodePos(n);
                  setSel(n.id);
                  setSelEdge(null);
                  setConnectFrom(null);
                  setViewSafe({
                    k: Math.max(view.k, 1),
                    x: (svgRef.current?.clientWidth ?? 600) / 2 - (p.x + NODE_W / 2) * view.k,
                    y: (svgRef.current?.clientHeight ?? 400) / 2 - (p.y + NODE_H / 2) * view.k,
                  });
                }}
              >
                <OcAvatarImg src={n.avatar || ''} size={30} />
                <div className="g-oc-item-info">
                  <div className="g-oc-item-name">{safeStr(n.label, '未命名')}</div>
                  <div className="g-oc-item-meta">
                    {safeStr(n.gender) && <span>{safeStr(n.gender)}</span>}
                    {safeStr(n.age) && <span>{safeStr(n.age)}</span>}
                    {(Array.isArray(n.tags) ? n.tags : []).slice(0, 2).map((t) => <i key={t}>#{t}</i>)}
                  </div>
                </div>
                <button
                  className="g-oc-item-edit"
                  title="编辑 OC 档案"
                  onClick={(e) => { e.stopPropagation(); setOcModal({ node: n }); }}
                >
                  <Icon name="edit" size={12} />
                </button>
              </div>
            )) : (
              <div className="g-oc-list-empty">还没有 OC，点「创建 OC」开始。</div>
            )}
          </div>
        </div>
      )}

      <div className="graph-toolbar">
        <button className={`btn sm${ocListOpen ? ' primary' : ''}`} onClick={() => setOcListOpen((v) => !v)}><Icon name="user" size={12} /> OC 列表</button>
        <button className="btn sm" onClick={() => setOcModal({})}><Icon name="plus2" size={12} /> 创建 OC</button>
        <button className="btn sm" onClick={() => setPicker(true)}><Icon name="plus" size={12} /> 从篇拉入</button>
        <button className="btn sm" onClick={addBlank}><Icon name="plus2" size={12} /> 空白节点</button>
        <button className="btn sm" onClick={autoLayout}>环形布局</button>
        <button className="btn sm" onClick={() => setViewSafe({ x: 0, y: 0, k: 1 })}>复位</button>
        <button className="btn sm" onClick={() => openName({ kind: 'graph', init: graph.name })}>
          <Icon name="edit" size={12} /> 重命名关系网
        </button>
        <SaveButton />
      </div>

      {/* 选中节点后的浮动操作条（点击节点即出现，桌面端更顺手） */}
      {nodeBar && !connectFrom && (
        <div className="graph-float graph-node-bar" style={{ left: nodeBar.x, top: nodeBar.y }}>
          <button className="gab" title="连线" onClick={startConnect}><Icon name="link" size={13} /></button>
          <button className="gab" title="重命名" onClick={() => openName({ kind: 'node', nodeId: selNode!.id, init: selNode!.label })}><Icon name="edit" size={13} /></button>
          <button className="gab" title="样式" onClick={() => setNodeStyle(selNode!.id)}><Icon name="style" size={13} /></button>
          <button className="gab" title="编辑 OC 档案" onClick={() => setOcModal({ node: selNode! })}><Icon name="user" size={13} /></button>
          {selNode!.entryId && (
            <button className="gab" title="跳转该篇" onClick={() => useStore.getState().openEntry(selNode!.entryId!)}><Icon name="forward" size={13} /></button>
          )}
          <button className="gab danger" title="删除节点" onClick={() => { store.removeGraphNode(graphId, selNode!.id); setSel(null); }}><Icon name="trash" size={13} /></button>
        </div>
      )}

      {/* 选中连线后的浮动操作条 */}
      {edgeMid && (
        <div className="graph-float graph-edge-bar" style={{ left: edgeMid.x, top: edgeMid.y }}>
          <button className="gab" title="编辑关系" onClick={() => setEdgeEdit(selEdge)}><Icon name="edit" size={13} /></button>
          <button className="gab danger" title="删除关系" onClick={() => { store.removeGraphEdge(graphId, selEdge!); setSelEdge(null); }}><Icon name="trash" size={13} /></button>
        </div>
      )}

      {/* 连线模式提示 */}
      {connectFrom && <div className="graph-hint">点击目标节点完成连线 · 按 Esc 或点击空白处取消</div>}

      <div className="graph-legend">
        {Object.entries(RELATION_META).map(([k, m]) => (
          <div key={k}>
            <i style={{ borderColor: m.color, borderTopStyle: m.dash ? 'dashed' : 'solid' }} />
            {m.name}
          </div>
        ))}
      </div>

      <div className="graph-tip">
        拖动节点排布 · 单击节点出现操作条（连线/改名/样式/跳转/删除） · 双击节点跳转设定页 · 单击连线可选中并编辑
      </div>

      {picker && <LinkPicker title="把哪一篇拉进关系网？" onPick={addFromEntry} onClose={() => setPicker(false)} />}
      {edgeEdit && <EdgeEditor graphId={graphId} edgeId={edgeEdit} onClose={() => setEdgeEdit(null)} />}
      {nodeStyle && <NodeStyleEditor graphId={graphId} nodeId={nodeStyle} onClose={() => setNodeStyle(null)} />}
      {ocModal && <OcEditorModal graphId={graphId} node={ocModal.node} onClose={() => setOcModal(null)} />}
      {nameModal && (
        <Modal
          title={nameModal.kind === 'graph' ? '重命名关系网' : nameModal.kind === 'blank' ? '新建空白节点' : '重命名节点'}
          onClose={() => setNameModal(null)}
          footer={
            <>
              <div className="spacer" />
              <button className="btn" onClick={() => setNameModal(null)}>取消</button>
              <button className="btn primary" onClick={submitName}>确定</button>
            </>
          }
        >
          <div className="field">
            <div className="field-label">{nameModal.kind === 'blank' ? '节点名称' : '名称'}</div>
            <input
              className="txt-input"
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submitName(); }}
              placeholder={nameModal.kind === 'blank' ? '如：神秘来客' : ''}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 单条节点/连线渲染失败就只丢掉这一条，绝不让整张关系网白屏 */
class ItemBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    // eslint-disable-next-line no-console
    console.warn('[InkWorld] 关系网单个元素渲染跳过：', err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function EdgeEditor({ graphId, edgeId, onClose }: { graphId: string; edgeId: string; onClose: () => void }) {
  const edge = useStore((s) => s.db.graphs[graphId]?.edges.find((e) => e.id === edgeId));
  const update = useStore((s) => s.updateGraphEdge);
  const remove = useStore((s) => s.removeGraphEdge);
  const [label, setLabel] = useState(edge?.label ?? '');
  const [type, setType] = useState<RelationType>(edge?.type ?? 'ally');
  const [lineStyle, setLineStyle] = useState<'solid' | 'dashed' | 'dotted'>(edge?.lineStyle ?? 'solid');
  const [color, setColor] = useState(edge?.color ?? '');
  if (!edge) return null;
  return (
    <Modal
      title="编辑关系"
      onClose={onClose}
      footer={
        <>
          <button className="btn danger" onClick={() => { remove(graphId, edgeId); onClose(); }}>删除连线</button>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={() => { update(graphId, edgeId, { label, type, lineStyle, color: color || undefined }); onClose(); }}>保存</button>
        </>
      }
    >
      <div className="field">
        <div className="field-label">关系类型</div>
        <div className="seg">
          {(Object.keys(RELATION_META) as RelationType[]).map((k) => (
            <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{RELATION_META[k].name}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="field-label">关系描述</div>
        <input className="txt-input" value={label} autoFocus onChange={(e) => setLabel(e.target.value)} placeholder="如：宿敌 · 十七年前的火" />
      </div>
      <div className="field">
        <div className="field-label">线条样式</div>
        <div className="seg">
          {(['solid', 'dashed', 'dotted'] as const).map((s) => (
            <button key={s} className={lineStyle === s ? 'on' : ''} onClick={() => setLineStyle(s)}>{s === 'solid' ? '实线' : s === 'dashed' ? '虚线' : '点线'}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="field-label">线条颜色（留空=随关系类型）</div>
        <input className="txt-input" type="color" value={color || '#8FA6B8'} onChange={(e) => setColor(e.target.value)} style={{ height: 38, padding: 2 }} />
      </div>
    </Modal>
  );
}

const FONT_OPTIONS = [
  { v: '', label: '默认' },
  { v: 'serif', label: '宋体' },
  { v: 'KaiTi, STKaiti, serif', label: '楷体' },
  { v: 'SimHei, sans-serif', label: '黑体' },
  { v: 'monospace', label: '等宽' },
];

const OC_PALETTE = ['#8FA6B8', '#9AAE9B', '#C6A2A6', '#C9B79C', '#A9A2B8', '#C08B84', '#B5892E', '#6B4E7A'];
/** 头像上传限制 5MB（与手机端一致） */
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;

/** OC 档案编辑器（电脑端）：创建 / 编辑角色的头像、姓名、性别、年龄、标签、性格、颜色 */
function OcEditorModal({ graphId, node, onClose }: { graphId: string; node?: GraphNode; onClose: () => void }) {
  const store = useStore.getState();
  const [label, setLabel] = useState(node?.label ?? '');
  const [desc, setDesc] = useState(node?.desc ?? '');
  const [gender, setGender] = useState(node?.gender ?? '');
  const [age, setAge] = useState(node?.age ?? '');
  const [tags, setTags] = useState((Array.isArray(node?.tags) ? node!.tags! : []).join('、'));
  const [color, setColor] = useState(node?.color ?? OC_PALETTE[0]);
  const [avatar, setAvatar] = useState<string | undefined>(node?.avatar);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickAvatar = async (f: File) => {
    if (!f.type.startsWith('image/')) { alert('请上传图片文件'); return; }
    if (f.size > MAX_AVATAR_SIZE) { alert(`头像图片太大（${(f.size / 1024 / 1024).toFixed(1)} MB），请控制在 ${MAX_AVATAR_SIZE / 1024 / 1024} MB 以内`); return; }
    setBusy(true);
    try {
      const { src } = await putAsset(f, 'avatar');
      setAvatar(src);
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const v = label.trim();
    if (!v) { alert('请填写 OC 的名字（姓名是必填项）'); return; }
    const tagsArr = tags.split(/[、,，]/).map((t) => t.trim()).filter(Boolean);
    const patch: Partial<GraphNode> = {
      label: v,
      desc: desc.trim() || undefined,
      gender: gender.trim() || undefined,
      age: age.trim() || undefined,
      tags: tagsArr.length ? tagsArr : undefined,
      color,
      avatar: avatar || undefined,
    };
    if (node) {
      store.updateGraphNode(graphId, node.id, patch);
    } else {
      const id = store.addGraphNode(graphId, { label: v, x: 200 + Math.random() * 200, y: 150 + Math.random() * 200 });
      store.updateGraphNode(graphId, id, patch);
    }
    onClose();
  };

  return (
    <Modal
      title={node ? '编辑 OC 档案' : '创建 OC'}
      onClose={onClose}
      footer={
        <>
          {node && <button className="btn danger" onClick={() => { store.removeGraphNode(graphId, node.id); onClose(); }}>删除该 OC</button>}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={save}>{busy ? '上传中…' : '保存'}</button>
        </>
      }
    >
      <div className="field">
        <div className="field-label">头像 <span style={{ color: 'var(--ink-3)', fontSize: 11 }}>（选填）</span></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {avatar ? (
            <OcAvatarImg src={avatar} size={56} />
          ) : (
            <span style={{ width: 56, height: 56, borderRadius: '50%', background: color, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 22 }}>
              {label.trim().slice(0, 1) || '?'}
            </span>
          )}
          <button className="btn sm" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Icon name="image" size={12} /> {avatar ? '更换头像' : '上传头像'}
          </button>
          {avatar && <button className="btn sm" onClick={() => setAvatar(undefined)}>移除</button>}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickAvatar(f); e.target.value = ''; }} />
        </div>
      </div>
      <div className="field">
        <div className="field-label">姓名 <b style={{ color: 'var(--danger, #b5483f)' }}>*</b></div>
        <input className="txt-input" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="如：艾莉西亚（必填）" />
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">性别</div>
          <input className="txt-input" value={gender} onChange={(e) => setGender(e.target.value)} placeholder="如：女" />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">年龄</div>
          <input className="txt-input" value={age} onChange={(e) => setAge(e.target.value)} placeholder="如：17" />
        </div>
      </div>
      <div className="field">
        <div className="field-label">标签 <span style={{ color: 'var(--ink-3)', fontSize: 11 }}>（用「、」或「,」分隔）</span></div>
        <input className="txt-input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="如：主角、剑士" />
      </div>
      <div className="field">
        <div className="field-label">性格 / 简介</div>
        <textarea className="txt-input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="如：温柔坚定，心系故土…" />
      </div>
      <div className="field">
        <div className="field-label">颜色</div>
        <div className="mg-colors">
          {OC_PALETTE.map((c) => (
            <button key={c} className={color === c ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** 解析 asset: 头像为可显示 URL */
function OcAvatarImg({ src, size }: { src: string; size: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    resolveAsset(src).then((u) => { if (alive) setUrl(u || null); });
    return () => { alive = false; };
  }, [src]);
  return (
    <span style={{ width: size, height: size, borderRadius: '50%', overflow: 'hidden', display: 'inline-block', flex: '0 0 auto', background: 'var(--panel-2)' }}>
      {url ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
    </span>
  );
}

/** 关系网节点上的圆形头像（SVG）：有头像则显示在色块左侧 */
function NodeAvatar({ node }: { node: GraphNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const clipId = useMemo(() => 'gclip-' + node.id, [node.id]);
  useEffect(() => {
    let alive = true;
    if (node.avatar) {
      resolveAsset(node.avatar).then((u) => { if (alive) setUrl(u || null); });
    } else {
      setUrl(null);
    }
    return () => { alive = false; };
  }, [node.avatar]);
  if (!url) return null;
  const r = 12;
  const cx = r + 4, cy = NODE_H / 2;
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
      </defs>
      <circle cx={cx} cy={cy} r={r} fill="#fff" stroke="#fff" strokeWidth={1} />
      <image href={url} x={cx - r} y={cy - r} width={r * 2} height={r * 2} clipPath={`url(#${clipId})`} preserveAspectRatio="xMidYMid slice" />
    </>
  );
}

function NodeStyleEditor({ graphId, nodeId, onClose }: { graphId: string; nodeId: string; onClose: () => void }) {
  const node = useStore((s) => s.db.graphs[graphId]?.nodes.find((n) => n.id === nodeId));
  const update = useStore((s) => s.updateGraphNode);
  if (!node) return null;
  const [fill, setFill] = useState(node.fill || node.color || '#8FA6B8');
  const [fontFamily, setFontFamily] = useState(node.fontFamily || '');
  const [fontSize, setFontSize] = useState(node.fontSize ?? 13);
  const [borderStyle, setBorderStyle] = useState<'solid' | 'dashed' | 'dotted' | 'none'>(node.borderStyle || 'solid');
  const [borderColor, setBorderColor] = useState(node.borderColor || node.color || '#8FA6B8');
  const [borderWidth, setBorderWidth] = useState(node.borderWidth ?? 1.5);
  return (
    <Modal
      title="节点样式"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button
            className="btn primary"
            onClick={() => {
              update(graphId, nodeId, {
                fill: fill || undefined,
                fontFamily: fontFamily || undefined,
                fontSize: Number(fontSize) || undefined,
                borderStyle,
                borderColor: borderColor || undefined,
                borderWidth: Number(borderWidth) || undefined,
              });
              onClose();
            }}
          >保存</button>
        </>
      }
    >
      <div className="field">
        <div className="field-label">文本框背景色</div>
        <input className="txt-input" type="color" value={fill} onChange={(e) => setFill(e.target.value)} style={{ height: 38, padding: 2 }} />
      </div>
      <div className="field">
        <div className="field-label">文字字体</div>
        <select className="txt-input" value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}>
          {FONT_OPTIONS.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
        </select>
      </div>
      <div className="field">
        <div className="field-label">文字字号（{fontSize}px）</div>
        <input className="txt-input" type="range" min={10} max={28} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
      </div>
      <div className="field">
        <div className="field-label">边框样式</div>
        <div className="seg">
          {(['solid', 'dashed', 'dotted', 'none'] as const).map((s) => (
            <button key={s} className={borderStyle === s ? 'on' : ''} onClick={() => setBorderStyle(s)}>{s === 'solid' ? '实线' : s === 'dashed' ? '虚线' : s === 'dotted' ? '点线' : '无'}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="field-label">边框颜色</div>
        <input className="txt-input" type="color" value={borderColor} onChange={(e) => setBorderColor(e.target.value)} style={{ height: 38, padding: 2 }} />
      </div>
      <div className="field">
        <div className="field-label">边框宽度（{borderWidth}px）</div>
        <input className="txt-input" type="range" min={0} max={6} step={0.5} value={borderWidth} onChange={(e) => setBorderWidth(Number(e.target.value))} />
      </div>
    </Modal>
  );
}
