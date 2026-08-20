import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { type Entry, DEFAULT_PAGE_STYLE, type TimelineEvent, type TimelineLine } from '../types';
import Icon from '../components/Icon';
import SaveButton from '../components/SaveButton';
import { Modal } from '../components/Modal';
import { LinkPicker } from '../components/LinkPicker';
import { ContextMenu, type CtxItem } from '../components/ContextMenu';

// 兜底：导入/损坏数据里字段可能是对象、undefined、Symbol 等，渲染前收敛成字符串，
// 杜绝「Objects are not valid as a React child」导致整页白屏 / 渲染出错。
const safeStr = (v: unknown, fallback = ''): string => {
  if (typeof v === 'string') return v;
  if (v == null) return fallback;
  try { return typeof v === 'object' || typeof v === 'function' ? JSON.stringify(v) : String(v); }
  catch { return fallback; }
};

const LANE_H = 78;
const DEFAULT_HEAD_W = 200;
const MOBILE_HEAD_W = 140;
const MIN_HEAD_W = 120;
const MAX_HEAD_W = 560;
const RIGHT_PAD_DESKTOP = 260;
const RIGHT_PAD_MOBILE = 40;

/**
 * 多线并行时间轴：
 * - 所有轨道共享同一刻度，纵向对齐 → 同一时间点各线发生了什么一目了然
 * - 任一事件可作为分支点衍生子时间线（缩进 + 虚线连接，可折叠）
 * - 「▭ 框选」模式：在画布上拖出矩形可一次选中多个事件，便于批量删除 / 整体平移
 */
export function TimelineView({ boardId }: { boardId: string }) {
  const board = useStore((s) => s.db.timelines[boardId]);
  const store = useStore.getState();
  // 页面背景与整本世界观统一页面样式一致：关系网 / 时间轴 / 正文 共用 db.pageStyle
  const pageBg = useStore((s) => s.db.pageStyle?.background) || DEFAULT_PAGE_STYLE.background;
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [selectMode, setSelectMode] = useState(false);
  const [selSet, setSelSet] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [lineDrag, setLineDrag] = useState<{ id: string; idx: number; overIdx: number; active: boolean } | null>(null);
  const lpRef = useRef<number | null>(null);
  const diRef = useRef<{ id: string; idx: number } | null>(null);
  const [lineMenu, setLineMenu] = useState<string | null>(null);
  const [evMenu, setEvMenu] = useState<{ x: number; y: number; ev: TimelineEvent } | null>(null);
  const evLpRef = useRef<number | null>(null);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 900);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /** 左侧轨道名称列宽度（可像 Excel 那样拖拽右边缘调整）。持久化到 localStorage，刷新后保留。 */
  const [headW, setHeadW] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('inkworld.tlheadw'));
      if (v >= MIN_HEAD_W && v <= MAX_HEAD_W) {
        return typeof window !== 'undefined' && window.innerWidth <= 900 ? Math.min(v, 160) : v;
      }
    } catch { /* ignore */ }
    return typeof window !== 'undefined' && window.innerWidth <= 900 ? MOBILE_HEAD_W : DEFAULT_HEAD_W;
  });
  const headWRef = useRef(headW);
  headWRef.current = headW;

  // 手机端默认把整条时间轴缩放到可视宽度内，竖屏也能一次看到更多时间点
  useEffect(() => {
    if (!isMobile || !board) return;
    const el = scrollRef.current;
    if (!el) return;
    const targetW = Math.max(160, el.clientWidth - headW - 32);
    const fitZoom = Math.max(0.25, Math.min(2, targetW / 900));
    setZoom((z) => (z === 1 ? fitZoom : z));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, board?.id, headW]);

  // 手机端双指捏合缩放：以两指中点为锚点，缩放时该时间点保持不动
  const tlPointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const tlPinch = useRef<{ dist: number; zoom: number } | null>(null);
  const tlRaf = useRef<number | null>(null);
  const onTlPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return; // 桌面端用滚轮缩放
    tlPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tlPointers.current.size === 2 && scrollRef.current) {
      const pts = Array.from(tlPointers.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      tlPinch.current = { dist, zoom };
    }
  };
  const onTlPointerMove = (e: React.PointerEvent) => {
    if (tlPointers.current.size !== 2 || !tlPinch.current || !scrollRef.current) return;
    tlPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(tlPointers.current.values());
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    if (dist < 1 || tlPinch.current.dist < 1) return;
    const rect = scrollRef.current.getBoundingClientRect();
    const midClientX = (pts[0].x + pts[1].x) / 2;
    const anchorX = midClientX - rect.left;
    const scale = dist / tlPinch.current.dist;
    const newZoom = Math.max(0.1, Math.min(20, scale * tlPinch.current.zoom));
    const centerAt = min + (anchorX - headW) / pxPerUnit;
    if (tlRaf.current) cancelAnimationFrame(tlRaf.current);
    tlRaf.current = requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      const newPx = (900 / span) * newZoom;
      el.scrollLeft = headW + (centerAt - min) * newPx - anchorX;
    });
    setZoom(newZoom);
  };
  const onTlPointerUp = (e: React.PointerEvent) => {
    tlPointers.current.delete(e.pointerId);
    if (tlPointers.current.size < 2) tlPinch.current = null;
  };

  // 移动端长按事件 → 弹出操作菜单（编辑 / 打开关联篇 / 从此分支 / 删除）
  const startEventPress = (e: React.PointerEvent, ev: TimelineEvent) => {
    if (e.pointerType === 'mouse') return; // 桌面端用点击 / 双击，长按仅移动端
    const sx = e.clientX, sy = e.clientY;
    if (evLpRef.current) window.clearTimeout(evLpRef.current);
    evLpRef.current = window.setTimeout(() => {
      evLpRef.current = null;
      setEvMenu({ x: sx, y: sy - 8, ev });
    }, 450);
    const move = (ev2: PointerEvent) => {
      if (Math.abs(ev2.clientX - sx) > 10 || Math.abs(ev2.clientY - sy) > 10) {
        if (evLpRef.current) { window.clearTimeout(evLpRef.current); evLpRef.current = null; }
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      }
    };
    const up = () => {
      if (evLpRef.current) { window.clearTimeout(evLpRef.current); evLpRef.current = null; }
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const [resizing, setResizing] = useState(false);
  const startHeadResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const move = (ev: PointerEvent) => {
      const rect = scrollRef.current?.getBoundingClientRect();
      if (!rect) return;
      setHeadW(Math.max(MIN_HEAD_W, Math.min(MAX_HEAD_W, Math.round(ev.clientX - rect.left))));
    };
    const up = () => {
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try { localStorage.setItem('inkworld.tlheadw', String(headWRef.current)); } catch { /* ignore */ }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startLaneDrag = (e: React.PointerEvent, lineId: string, idx: number) => {
    if (selectMode) return;
    if ((e.target as HTMLElement).closest('button')) return;
    diRef.current = { id: lineId, idx };
    lpRef.current = window.setTimeout(() => {
      setLineDrag({ id: lineId, idx, overIdx: idx, active: true });
    }, 260);
  };

  // 手机端：长按轨道头 → 弹出操作菜单（上移/下移/重命名/删除）；桌面端长按则进入拖拽排序
  const onLaneHeadDown = (e: React.PointerEvent, line: TimelineLine, idx: number) => {
    if (!isMobile) { startLaneDrag(e, line.id, idx); return; }
    if ((e.target as HTMLElement).closest('button')) return;
    const id = line.id;
    const sx = e.clientX, sy = e.clientY;
    const t = window.setTimeout(() => setLineMenu((cur) => (cur === id ? null : id)), 420);
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - sx) > 10 || Math.abs(ev.clientY - sy) > 10) {
        window.clearTimeout(t);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      }
    };
    const up = () => {
      window.clearTimeout(t);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  useEffect(() => {
    if (!lineDrag?.active) return;
    const move = (e: PointerEvent) => {
      const c = canvasRef.current;
      if (!c) return;
      const rect = c.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const n = board?.lines.length ?? 1;
      const idx = Math.max(0, Math.min(n - 1, Math.floor((y - 34) / LANE_H)));
      setLineDrag((d) => (d && d.overIdx !== idx ? { ...d, overIdx: idx } : d));
    };
    const up = () => {
      if (lpRef.current) window.clearTimeout(lpRef.current);
      setLineDrag((d) => {
        if (d?.active && d.overIdx !== d.idx) store.moveLine(boardId, d.id, d.overIdx);
        return null;
      });
      diRef.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [lineDrag?.active, board?.lines.length, boardId]); // eslint-disable-line

  const zoomTo = (newZoom: number) => {
    const el = scrollRef.current;
    if (el) {
      const centerX = el.scrollLeft + el.clientWidth / 2;
      const centerAt = min + (centerX - headW) / pxPerUnit;
      setZoom(newZoom);
      requestAnimationFrame(() => {
        const newPxPerUnit = (900 / span) * newZoom;
        el.scrollLeft = headW + (centerAt - min) * newPxPerUnit - el.clientWidth / 2;
      });
    } else {
      setZoom(newZoom);
    }
  };

  const { min, max } = useMemo(() => {
    if (!board?.events.length) return { min: 0, max: 10 };
    const ats = board.events.map((e) => e.at);
    const lo = Math.min(...ats);
    const hi = Math.max(...ats);
    const pad = Math.max(1, (hi - lo) * 0.12);
    return { min: Math.floor(lo - pad), max: Math.ceil(hi + pad) };
  }, [board]);

  const span = Math.max(1, max - min);
  const pxPerUnit = (900 / span) * zoom;
  const rightPad = isMobile ? RIGHT_PAD_MOBILE : RIGHT_PAD_DESKTOP;
  const width = headW + span * pxPerUnit + rightPad;
  const xOf = (at: number) => headW + (at - min) * pxPerUnit;

  /** 轨道排序：主线在前，分支线紧随其父事件所在线之后并缩进 */
  const lanes = useMemo(() => {
    if (!board) return [];
    const out: { line: (typeof board.lines)[number]; depth: number }[] = [];
    const byParent = new Map<string | undefined, typeof board.lines>();
    board.lines.forEach((l) => {
      const key = l.branchFromEventId
        ? board.events.find((e) => e.id === l.branchFromEventId)?.lineId
        : undefined;
      const arr = byParent.get(key) ?? [];
      arr.push(l);
      byParent.set(key, arr);
    });
    const walk = (parentLineId: string | undefined, depth: number) => {
      (byParent.get(parentLineId) ?? []).forEach((l) => {
        out.push({ line: l, depth });
        if (!l.collapsed) walk(l.id, depth + 1);
      });
    };
    walk(undefined, 0);
    // 兜底：避免因数据异常漏掉轨道
    board.lines.forEach((l) => {
      if (!out.some((o) => o.line.id === l.id)) out.push({ line: l, depth: 0 });
    });
    return out;
  }, [board]);

  if (!board) return <div className="tl-empty">时间轴不存在</div>;

  const ticks: number[] = [];
  const step = niceStep(span / Math.max(1, zoom));
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);

  const addEventAt = (lineId: string, clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const at = Math.round(min + (clientX - rect.left - headW) / pxPerUnit);
    const title = prompt(`在 ${at} ${board.unit} 新建事件`, '新事件');
    if (title) {
      const id = store.addEvent(boardId, lineId, at, title);
      setSel(id);
      setEditing(id);
    }
  };

  const hasBranch = (evId: string) => board.lines.some((l) => l.branchFromEventId === evId);
  const toggleSel = (id: string) =>
    setSelSet((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // —— 框选（橡皮筋矩形） ——
  const onWinMove = useCallback((e: MouseEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const nd = { ...d, x1: e.clientX, y1: e.clientY };
    dragRef.current = nd;
    setDrag(nd);
  }, []);

  const finishDrag = useCallback(() => {
    const d = dragRef.current;
    window.removeEventListener('mousemove', onWinMove);
    window.removeEventListener('mouseup', finishDrag);
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    const dx = Math.abs(d.x1 - d.x0);
    const dy = Math.abs(d.y1 - d.y0);
    if (dx < 4 && dy < 4) {
      setSelSet(new Set()); // 空白处单击 → 清空选择
      return;
    }
    const rect = {
      left: Math.min(d.x0, d.x1),
      right: Math.max(d.x0, d.x1),
      top: Math.min(d.y0, d.y1),
      bottom: Math.max(d.y0, d.y1),
    };
    const ids = new Set<string>();
    document.querySelectorAll('.tl-event').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top) {
        const id = (el as HTMLElement).dataset.id;
        if (id) ids.add(id);
      }
    });
    setSelSet(ids);
  }, [onWinMove]);

  const onCanvasMouseDown = (e: React.MouseEvent) => {
    if (!selectMode) return;
    const t = e.target as HTMLElement;
    // 只在空白处起拖；点事件 / 按钮 / 轨道头 / 刻度 不触发框选
    if (t.closest('.tl-event') || t.closest('button') || t.closest('.tl-lane-head') || t.closest('.tl-tick')) return;
    const d = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
    dragRef.current = d;
    setDrag(d);
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', finishDrag);
  };

  return (
    <div className="tl-wrap" style={{ background: pageBg }}>
      <div className="tl-toolbar">
        <strong
          style={{ fontFamily: 'var(--serif)', fontSize: 13.5, cursor: 'pointer' }}
          title="点击重命名时间轴"
          onClick={() => { const n = prompt('重命名时间轴', board.name); if (n && n.trim()) store.updateTimeline(boardId, { name: n.trim() }); }}
        >
          {board.name} ✎
        </strong>
        <span className="hint" style={{ cursor: 'pointer' }} onClick={() => { const u = prompt('修改刻度单位', board.unit); if (u) store.updateTimeline(boardId, { unit: u }); }} title="点击修改刻度单位">刻度：{board.unit} ✎</span>
        <div className="spacer" />
        <button
          className={`btn sm${selectMode ? ' primary' : ''}`}
          onClick={() =>
            setSelectMode((v) => {
              const nv = !v;
              if (nv) setSel(null);
              else setSelSet(new Set());
              return nv;
            })
          }
          title="开启后可在画布上拖出矩形，一次选中多个事件"
        >
          ▭ 框选{selectMode ? '（开）' : ''}
        </button>
        <button className="btn sm" onClick={() => { const n = prompt('新时间线名称', '新线'); if (n) store.addLine(boardId, n); }}>
          <Icon name="plus" size={12} /> 时间线
        </button>
        <span className="tl-zoom-ctl desktop-only">
          <button className="btn sm" onClick={() => zoomTo(Math.max(0.01, zoom / 1.15))}>缩小</button>
          <input type="range" min={0.01} max={100} step={0.01} value={zoom} onChange={(e) => zoomTo(Number(e.target.value))} onWheel={(e) => { e.preventDefault(); zoomTo(Math.max(0.01, Math.min(100, zoom - e.deltaY * 0.05))); }} style={{ width: 80, cursor: 'pointer' }} title="拖动或滚轮调节缩放" />
          <button className="btn sm" onClick={() => zoomTo(Math.min(100, zoom * 1.15))}>放大</button>
        </span>
        <button className="btn sm" onClick={() => zoomTo(1)}>适应</button>
        <SaveButton />
      </div>

      <div
        className="tl-scroll"
        ref={scrollRef}
        onWheel={(e) => { e.preventDefault(); if (scrollRef.current) { scrollRef.current.scrollLeft += e.deltaY; } }}
        onPointerDown={onTlPointerDown}
        onPointerMove={onTlPointerMove}
        onPointerUp={onTlPointerUp}
        onPointerCancel={onTlPointerUp}
        onPointerLeave={onTlPointerUp}
      >
        <div
          className={`tl-canvas${selectMode ? ' selecting' : ''}`}
          ref={canvasRef}
          style={{ width, minHeight: lanes.length * LANE_H + 60 }}
          onMouseDown={onCanvasMouseDown}
        >
          <div className="tl-ruler" style={{ width }}>
            {ticks.map((v) => (
              <div className="tl-tick" key={v} style={{ left: xOf(v) }}>
                <TickLabel boardId={boardId} v={v} unit={board.unit} label={board.tickLabels?.[String(v)]} />
              </div>
            ))}
          </div>

          {ticks.map((v) => (
            <div className="tl-grid" key={'g' + v} style={{ left: xOf(v), height: lanes.length * LANE_H }} />
          ))}

          {lanes.map(({ line, depth }) => {
            const events = board.events.filter((e) => e.lineId === line.id).sort((a, b) => a.at - b.at);
            const parentEv = line.branchFromEventId ? board.events.find((e) => e.id === line.branchFromEventId) : null;
            const idx = board.lines.findIndex((l) => l.id === line.id);
            const isOver = lineDrag?.active && lineDrag.overIdx === idx && lineDrag.id !== line.id;
            return (
              <div
                key={line.id}
                className={`tl-lane${depth > 0 ? ' branch' : ''}${isOver ? ' drop-over' : ''}${lineDrag?.active && lineDrag.id === line.id ? ' dragging' : ''}`}
                style={{ height: LANE_H, width }}
                onDoubleClick={(e) => { if (selectMode) return; addEventAt(line.id, e.clientX, e.currentTarget); }}
              >
                <div
                  className={`tl-lane-head${lineMenu === line.id ? ' menu-open' : ''}`}
                  style={{ width: headW, paddingLeft: 10 + depth * 12, paddingRight: isMobile ? 30 : 16 }}
                  title="长按可调整顺序 / 重命名 / 删除（其分支线会一起移动）"
                  onPointerDown={(e) => onLaneHeadDown(e, line, idx)}
                >
                  <label className="tl-color" style={{ background: line.color }} title="点击修改这条时间线的颜色">
                    <input type="color" value={line.color} onChange={(e) => store.updateLine(boardId, line.id, { color: e.target.value })} onClick={(e) => e.stopPropagation()} />
                  </label>
                  <span className="tl-lane-name" title={line.name}>{line.name}</span>
                  {depth > 0 && <span className="tl-branch-mark">分支</span>}
                  {(() => {
                    // 左侧列显示时间范围：优先用时代范围（rangeStart~rangeEnd），否则由该线事件推导
                    if (line.rangeStart !== undefined && line.rangeEnd !== undefined) {
                      return <span className="tl-lane-range">{safeStr(line.rangeStart)}~{safeStr(line.rangeEnd)} {board.unit}</span>;
                    }
                    const evs = board.events.filter((e) => e.lineId === line.id).map((e) => e.at);
                    if (evs.length) {
                      const lo = Math.min(...evs), hi = Math.max(...evs);
                      return <span className="tl-lane-range">{lo}~{hi} {board.unit}</span>;
                    }
                    return null;
                  })()}

                  {!isMobile && (
                    <>
                      <button
                        className="tree-more"
                        style={{ opacity: 1 }}
                        title="重命名该时间线"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          const n = prompt('重命名时间线', line.name);
                          if (n && n.trim()) store.updateLine(boardId, line.id, { name: n.trim() });
                        }}
                      >
                        <Icon name="rename" size={13} />
                      </button>
                      <button
                        className="tree-more"
                        style={{ opacity: 1, marginLeft: 'auto' }}
                        title="删除该线"
                        onClick={(ev) => { ev.stopPropagation(); if (confirm(`删除时间线「${line.name}」及其事件？`)) store.removeLine(boardId, line.id); }}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </>
                  )}

                  {isMobile && (
                    <>
                      {lineMenu === line.id && (
                        <div className="tl-line-menu">
                          <button disabled={idx === 0} onClick={(ev) => { ev.stopPropagation(); store.moveLine(boardId, line.id, Math.max(0, idx - 1)); setLineMenu(null); }}>
                            <Icon name="caret" size={12} style={{ transform: 'rotate(-90deg)' }} /> 上移
                          </button>
                          <button disabled={idx >= board.lines.length - 1} onClick={(ev) => { ev.stopPropagation(); store.moveLine(boardId, line.id, Math.min(board.lines.length - 1, idx + 1)); setLineMenu(null); }}>
                            <Icon name="caret" size={12} style={{ transform: 'rotate(90deg)' }} /> 下移
                          </button>
                          <button onClick={(ev) => { ev.stopPropagation(); const n = prompt('重命名时间线', line.name); if (n && n.trim()) store.updateLine(boardId, line.id, { name: n.trim() }); setLineMenu(null); }}>
                            <Icon name="rename" size={13} /> 重命名
                          </button>
                          <button className="danger" onClick={(ev) => { ev.stopPropagation(); if (confirm(`删除时间线「${line.name}」及其事件？`)) store.removeLine(boardId, line.id); setLineMenu(null); }}>
                            <Icon name="trash" size={13} /> 删除
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {/* Excel 风格的列宽拖拽手柄：拖右边缘即可改变轨道名称列宽度 */}
                  <div
                    className={`tl-resize${resizing ? ' active' : ''}`}
                    title="拖动调整轨道名称列宽度"
                    onPointerDown={startHeadResize}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>

                {/* 轨道基线 */}
                <div style={{ position: 'absolute', left: headW, right: 0, top: LANE_H / 2, height: 2, background: line.color, opacity: 0.22 }} />

                {/* 分支起点的连接线 */}
                {parentEv && (
                  <div
                    className="tl-branch-line"
                    style={{ left: xOf(parentEv.at), top: -LANE_H / 2 + 4, height: LANE_H - 6 }}
                  />
                )}

                {events.map((ev) => (
                  <div
                    key={ev.id}
                    data-id={ev.id}
                    className={`tl-event${sel === ev.id ? ' sel' : ''}${selSet.has(ev.id) ? ' selected' : ''}`}
                    style={{ left: xOf(ev.at), top: LANE_H / 2, borderLeftColor: line.color }}
                    onClick={(e) => { e.stopPropagation(); if (selectMode) toggleSel(ev.id); else setSel(ev.id); }}
                    onDoubleClick={(e) => { e.stopPropagation(); setEditing(ev.id); }}
                    onPointerDown={(e) => startEventPress(e, ev)}
                  >
                    <div className="tl-event-title">{safeStr(ev.title)}</div>
                    <div className="tl-event-sub">
                      <TimeLabel boardId={boardId} ev={ev} unit={board.unit} selectMode={selectMode} />
                      {ev.entryId && <Icon name="link" size={9} />}
                      {hasBranch(ev.id) && <span title="有分支">⑂</span>}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}

          {!lanes.length && (
            <div className="tl-empty">
              还没有时间线。点右上角「＋ 时间线」创建第一条，例如「主线剧情」。
            </div>
          )}
        </div>
      </div>

      {drag && (
        <div
          className="tl-marquee"
          style={{
            left: Math.min(drag.x0, drag.x1),
            top: Math.min(drag.y0, drag.y1),
            width: Math.abs(drag.x1 - drag.x0),
            height: Math.abs(drag.y1 - drag.y0),
          }}
        />
      )}

      {selSet.size > 0 && (
        <BulkBar boardId={boardId} ids={Array.from(selSet)} onClear={() => setSelSet(new Set())} />
      )}
      {sel && !editing && selSet.size === 0 && <EventBar boardId={boardId} eventId={sel} onEdit={() => setEditing(sel)} onClose={() => setSel(null)} />}
      {editing && <EventEditor boardId={boardId} eventId={editing} onClose={() => setEditing(null)} />}
      {evMenu && (() => {
        const items: (CtxItem | 'sep')[] = [
          { label: '编辑', icon: '✎', onClick: () => { setSel(evMenu.ev.id); setEditing(evMenu.ev.id); } },
          evMenu.ev.entryId
            ? { label: '打开关联篇', icon: '🔗', onClick: () => useStore.getState().openEntry(evMenu.ev.entryId!) }
            : { label: '关联篇', icon: '🔗', onClick: () => { setSel(evMenu.ev.id); setEditing(evMenu.ev.id); } },
          { label: '从此分支', icon: '⑂', onClick: () => { const n = prompt('分支线名称（如：如果当时没上船）', '分支线'); if (n) store.addLine(boardId, n, evMenu.ev.id); } },
          'sep',
          { label: '删除', icon: '🗑', danger: true, onClick: () => { if (confirm(`删除事件「${evMenu.ev.title}」？`)) store.removeEvent(boardId, evMenu.ev.id); } },
        ];
        return <ContextMenu x={evMenu.x} y={evMenu.y} items={items} onClose={() => setEvMenu(null)} />;
      })()}
    </div>
  );
}

function TimeLabel({ boardId, ev, unit, selectMode }: { boardId: string; ev: TimelineEvent; unit: string; selectMode: boolean }) {
  const update = useStore((s) => s.updateEvent);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(ev.timeText ?? '');
  if (editing) {
    return (
      <input
        className="tl-time-edit"
        autoFocus
        value={val}
        placeholder={`${ev.at} ${unit}`}
        onChange={(e) => setVal(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => { update(boardId, ev.id, { timeText: val.trim() || undefined }); setEditing(false); }}
        onKeyDown={(e) => {
          const t = e.target as HTMLInputElement;
          if (e.key === 'Enter') t.blur();
          else if (e.key === 'Escape') { setVal(ev.timeText ?? ''); setEditing(false); }
        }}
      />
    );
  }
  return (
    <span
      className="tl-time-label"
      title={selectMode ? undefined : '点击直接修改时间文字（如：第三章 / 公元前 200 年）'}
      onClick={(e) => { if (selectMode) return; e.stopPropagation(); setVal(ev.timeText ?? ''); setEditing(true); }}
    >
      {safeStr(ev.timeText, `${ev.at} ${unit}`)}
    </span>
  );
}

function TickLabel({ boardId, v, unit, label }: { boardId: string; v: number; unit: string; label?: string }) {
  const setTickLabel = useStore((s) => s.setTickLabel);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(label ?? '');
  if (editing) {
    return (
      <input
        className="tl-tick-edit"
        autoFocus
        value={val}
        placeholder={`${v} ${unit}`}
        onChange={(e) => setVal(e.target.value)}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => { setTickLabel(boardId, v, val); setEditing(false); }}
        onKeyDown={(e) => {
          const t = e.target as HTMLInputElement;
          if (e.key === 'Enter') t.blur();
          else if (e.key === 'Escape') { setVal(label ?? ''); setEditing(false); }
        }}
      />
    );
  }
  return (
    <span
      className="tl-tick-label"
      title="点击修改该刻度文字（如：第一章 / 公元前 200 年）"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); setVal(label ?? ''); setEditing(true); }}
    >
      {label ?? `${v} ${unit}`}
    </span>
  );
}

function BulkBar({ boardId, ids, onClear }: { boardId: string; ids: string[]; onClear: () => void }) {
  const store = useStore.getState();
  const [delta, setDelta] = useState(1);
  const n = ids.length;
  return (
    <div className="tl-toolbar" style={{ borderTop: '1px solid var(--line)', borderBottom: 'none' }}>
      <strong style={{ fontSize: 12.5 }}>已选 {n} 个事件</strong>
      <div className="spacer" />
      <button className="btn sm" onClick={() => store.moveEventsBy(boardId, ids, -1)} title="整体左移一格">← 左移</button>
      <input className="txt-input" type="number" value={delta} onChange={(e) => setDelta(Number(e.target.value) || 0)} style={{ width: 56 }} title="平移格数（可正可负）" />
      <button className="btn sm" onClick={() => store.moveEventsBy(boardId, ids, delta)} title="按上方格数整体平移">移动</button>
      <button className="btn sm" onClick={() => store.moveEventsBy(boardId, ids, 1)} title="整体右移一格">右移 →</button>
      <button className="btn sm danger" onClick={() => { if (confirm(`删除选中的 ${n} 个事件？`)) { store.removeEvents(boardId, ids); onClear(); } }}>删除选中</button>
      <button className="btn sm" onClick={onClear}>取消选择</button>
    </div>
  );
}

function EventBar({ boardId, eventId, onEdit, onClose }: { boardId: string; eventId: string; onEdit: () => void; onClose: () => void }) {
  const ev = useStore((s) => s.db.timelines[boardId]?.events.find((e) => e.id === eventId));
  const store = useStore.getState();
  if (!ev) return null;
  return (
    <div className="tl-toolbar" style={{ borderTop: '1px solid var(--line)', borderBottom: 'none' }}>
      <strong style={{ fontSize: 12.5 }}>{safeStr(ev.title)}</strong>
      {ev.desc && <span className="hint" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{safeStr(ev.desc)}</span>}
      <div className="spacer" />
      {ev.entryId && (
        <button className="btn sm" onClick={() => useStore.getState().openEntry(ev.entryId!)}>
          <Icon name="file" size={12} /> 打开关联篇
        </button>
      )}
      <button className="btn sm" onClick={() => { const n = prompt('分支线名称（如：如果当时没上船）', '分支线'); if (n) store.addLine(boardId, n, ev.id); }}>
        ⑂ 从此分支
      </button>
      <button className="btn sm" onClick={onEdit}><Icon name="edit" size={12} /> 编辑</button>
      <button className="btn sm danger" onClick={() => { store.removeEvent(boardId, ev.id); onClose(); }}>
        <Icon name="trash" size={12} /> 删除
      </button>
    </div>
  );
}

function EventEditor({ boardId, eventId, onClose }: { boardId: string; eventId: string; onClose: () => void }) {
  const board = useStore((s) => s.db.timelines[boardId]);
  const ev = board?.events.find((e) => e.id === eventId);
  const db = useStore((s) => s.db);
  const update = useStore((s) => s.updateEvent);
  const [title, setTitle] = useState(ev?.title ?? '');
  const [at, setAt] = useState(ev?.at ?? 0);
  const [desc, setDesc] = useState(ev?.desc ?? '');
  const [entryId, setEntryId] = useState(ev?.entryId);
  const [lineId, setLineId] = useState(ev?.lineId ?? '');
  const [timeText, setTimeText] = useState(ev?.timeText ?? '');
  const [picker, setPicker] = useState(false);
  if (!ev || !board) return null;

  const linked = entryId ? (db.nodes[entryId] as Entry | undefined) : undefined;
  const defaultTime = `${ev.at} ${board.unit}`;

  return (
    <>
      <Modal
        title="编辑事件"
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>取消</button>
            <button
              className="btn primary"
              onClick={() => { update(boardId, eventId, { title, at, desc, entryId, lineId, timeText: timeText.trim() || undefined }); onClose(); }}
            >
              保存
            </button>
          </>
        }
      >
        <div className="field">
          <div className="field-label">事件名</div>
          <input className="txt-input" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <div className="field" style={{ flex: 1 }}>
            <div className="field-label">刻度位置（{board.unit}）</div>
            <input className="txt-input" type="number" value={at} onChange={(e) => setAt(+e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1.4 }}>
            <div className="field-label">所属时间线</div>
            <select className="sel-input" value={lineId} onChange={(e) => setLineId(e.target.value)}>
              {board.lines.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <div className="field-label">时间显示文字（可自定义，如「第三章」「公元前 200 年」；留空则用刻度「{defaultTime}」）</div>
          <input className="txt-input" value={timeText} onChange={(e) => setTimeText(e.target.value)} placeholder={defaultTime} />
        </div>
        <div className="field">
          <div className="field-label">描述</div>
          <textarea className="txt-input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="这一刻发生了什么…" />
        </div>
        <div className="field">
          <div className="field-label">关联篇</div>
          <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
            <div className="txt-input" style={{ flex: 1, color: linked ? 'var(--ink)' : 'var(--ink-3)' }}>
              {linked ? linked.title : '未关联'}
            </div>
            <button className="btn sm" onClick={() => setPicker(true)}>选择</button>
            {entryId && <button className="btn sm" onClick={() => setEntryId(undefined)}>清除</button>}
          </div>
        </div>
      </Modal>
      {picker && <LinkPicker title="关联到哪一篇？" onPick={(e) => { setEntryId(e.id); setPicker(false); }} onClose={() => setPicker(false)} />}
    </>
  );
}

function niceStep(span: number) {
  const raw = span / 9;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  const n = raw / mag;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return Math.max(1, m * mag);
}
