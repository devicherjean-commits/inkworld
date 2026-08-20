import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { DEFAULT_PAGE_STYLE, type TimelineBoard, type TimelineEvent, type TimelineLine } from '../types';
import Icon from './Icon';
import { Modal } from './Modal';

const ERA_PALETTE = ['#8FA6B8', '#9AAE9B', '#C6A2A6', '#C9B79C', '#A9A2B8', '#C08B84', '#B5892E', '#6B4E7A'];
const LANE_H = 58;
/** 第三行每条时间线色块的行高 */
const ERA_LANE_H = 44;

const safeStr = (v: unknown, fb = ''): string => (typeof v === 'string' ? v : v == null ? fb : String(v));
const safeNum = (v: unknown, fb = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fb;
};

/**
 * 手机端「时间轴」—— 四层卡片式：
 * 第一行 世界观名称（可重命名）
 * 第二行 时间刻度（如「123年」，刻度文字可点改）
 * 第三行 时代色块（= 带时间范围的时间线：rangeStart~rangeEnd 的线画彩色长条）
 * 第四行 事件列表（事件名称 + 事件详情，按刻度排列，同刻度垂直堆叠避免重叠）
 */
export function MobileTimeline({ boardId }: { boardId: string }) {
  const board = useStore((s) => s.db.timelines[boardId]);
  const store = useStore.getState();
  const pageBg = useStore((s) => s.db.pageStyle?.background) || DEFAULT_PAGE_STYLE.background;
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [addEraOpen, setAddEraOpen] = useState(false);
  const [addEvOpen, setAddEvOpen] = useState(false);
  const [editEra, setEditEra] = useState<TimelineLine | null>(null);
  const [editEv, setEditEv] = useState<TimelineEvent | null>(null);

  const events = board?.events ?? [];
  // 手机端时代色块：有显式 rangeStart/rangeEnd 的线画色块；否则从该线事件推导范围（与电脑端左侧列保持一致）
  const eraLines = useMemo(() => {
    const lines = board?.lines ?? [];
    return lines.map((l) => {
      if (l.rangeStart !== undefined && l.rangeEnd !== undefined) return l;
      const evs = events.filter((e) => e.lineId === l.id).map((e) => e.at);
      if (!evs.length) return l; // 无事件、无显式范围：渲染时用全局范围兜底
      const lo = Math.min(...evs), hi = Math.max(...evs);
      return { ...l, rangeStart: lo, rangeEnd: hi } as TimelineLine;
    });
  }, [board]); // eslint-disable-line

  // 时间范围：由事件 + 时代线共同决定（含前后各留 1 个单位）。hooks 必须先于条件 return 调用。
  const { min, max } = useMemo(() => {
    if (!board) return { min: 0, max: 10 };
    const ats = events.map((e) => safeNum(e.at));
    eraLines.forEach((l) => {
      if (l.rangeStart !== undefined) ats.push(l.rangeStart);
      if (l.rangeEnd !== undefined) ats.push(l.rangeEnd);
    });
    if (!ats.length) return { min: 0, max: 10 };
    const lo = Math.min(...ats), hi = Math.max(...ats);
    return { min: Math.floor(lo) - 1, max: Math.ceil(hi) + 1 };
  }, [board]); // eslint-disable-line

  if (!board) return <div className="tl-empty">时间轴不存在</div>;

  const span = Math.max(1, max - min);
  const BASE_PX = 64;
  const pxPerUnit = BASE_PX * zoom;
  const width = span * pxPerUnit + 40;
  const xOf = (at: number) => 24 + (at - min) * pxPerUnit;

  // 手机端默认缩放到可视宽度内
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const fit = Math.max(0.35, Math.min(2, (el.clientWidth - 30) / (span * BASE_PX)));
    setZoom(fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.id, span]);

  const ticks: number[] = [];
  const step = niceStep(span / Math.max(1, zoom));
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);

  const renameBoard = () => {
    const n = prompt('重命名时间轴', board.name);
    if (n && n.trim()) store.updateTimeline(boardId, { name: n.trim() });
  };

  // 事件卡宽度：不超过刻度间距，避免相邻事件横向压住
  const evW = Math.max(72, Math.min(120, pxPerUnit * 0.92 - 4));
  // 同刻度事件垂直堆叠
  const evGroups = useMemo(() => {
    const m = new Map<number, TimelineEvent[]>();
    events.forEach((e) => {
      const k = safeNum(e.at);
      const arr = m.get(k) ?? [];
      arr.push(e);
      m.set(k, arr);
    });
    return Array.from(m.entries()).sort((a, b) => a[0] - b[0]);
  }, [board]); // eslint-disable-line

  return (
    <div className="mt-wrap" style={{ background: pageBg }}>
      {/* 第一行：世界观名称 + 操作 */}
      <div className="mt-toolbar">
        <strong className="mt-name" onClick={renameBoard} title="点击重命名">{board.name} ✎</strong>
        <span className="hint" onClick={() => { const u = prompt('修改刻度单位', board.unit); if (u) store.updateTimeline(boardId, { unit: u }); }}>刻度：{board.unit} ✎</span>
        <div className="spacer" />
        <button className="mt-btn" onClick={() => setAddEraOpen(true)}><Icon name="plus" size={13} /> 时代</button>
        <button className="mt-btn primary" onClick={() => setAddEvOpen(true)}><Icon name="plus" size={13} /> 事件</button>
      </div>

      <div className="mt-scroll" ref={scrollRef}>
        <div className="mt-canvas" style={{ width, minHeight: LANE_H + Math.max(1, eraLines.length) * ERA_LANE_H + 8 + LANE_H + 20 }}>
          {/* 第二行：时间刻度 */}
          <div className="mt-ruler" style={{ height: LANE_H }}>
            {ticks.map((v) => (
              <div className="mt-tick" key={v} style={{ left: xOf(v) }}>
                <TickLabel boardId={boardId} v={v} unit={board.unit} label={board.tickLabels?.[String(v)]} />
              </div>
            ))}
          </div>

          {/* 第三行：每条时间线一行色块（垂直排开，互不覆盖；无事件线用全局范围） */}
          <div className="mt-eras" style={{ height: Math.max(1, eraLines.length) * ERA_LANE_H + 8 }}>
            {ticks.map((v) => (
              <div key={'g' + v} className="mt-grid" style={{ left: xOf(v), height: Math.max(1, eraLines.length) * ERA_LANE_H + 8 + LANE_H }} />
            ))}
            {!eraLines.length && <div className="mt-row-hint">还没有时间线，点上方「＋ 时代」添加（选颜色、时间范围、名称）</div>}
            {eraLines.map((l, i) => {
              const rs = l.rangeStart !== undefined ? safeNum(l.rangeStart) : min;
              const re = l.rangeEnd !== undefined ? safeNum(l.rangeEnd) : max;
              return (
                <div
                  key={l.id}
                  className="mt-era"
                  style={{
                    top: i * ERA_LANE_H + 6,
                    left: xOf(rs),
                    width: Math.max(40, (re - rs + 1) * pxPerUnit),
                    background: l.color,
                    opacity: l.rangeStart === undefined && l.rangeEnd === undefined ? 0.55 : 1,
                  }}
                  onClick={() => setEditEra(l)}
                >
                  <span>{safeStr(l.name, '时间线')}</span>
                  <em>{rs}~{re} {board.unit}</em>
                </div>
              );
            })}
            <div className="mt-layer-label">时间线</div>
          </div>

          {/* 第四行：事件列表（同刻度垂直堆叠） */}
          <div className="mt-events" style={{ height: LANE_H }}>
            {!events.length && <div className="mt-row-hint">还没有事件，点上方「＋ 事件」添加（名称 + 详情）</div>}
            {evGroups.map(([at, evs]) =>
              evs.map((ev, i) => {
                const line = board.lines.find((l) => l.id === ev.lineId);
                return (
                  <div
                    key={ev.id}
                    className="mt-event"
                    style={{
                      left: xOf(at),
                      top: 8 + i * 44,
                      width: evW,
                      borderLeftColor: line?.color || '#8FA6B8',
                    }}
                    onClick={() => setEditEv(ev)}
                  >
                    <div className="mt-ev-title">{safeStr(ev.title, '未命名事件')}</div>
                    <div className="mt-ev-time">{safeStr(ev.timeText, `${at} ${board.unit}`)}{ev.entryId && <Icon name="link" size={9} />}</div>
                    {safeStr(ev.desc) && <div className="mt-ev-desc">{safeStr(ev.desc)}</div>}
                  </div>
                );
              }),
            )}
            <div className="mt-layer-label">事件</div>
          </div>
        </div>
      </div>

      {addEraOpen && <EraForm boardId={boardId} board={board} onClose={() => setAddEraOpen(false)} onSaved={() => setAddEraOpen(false)} />}
      {editEra && <EraForm boardId={boardId} board={board} line={editEra} onClose={() => setEditEra(null)} onSaved={() => setEditEra(null)} />}
      {addEvOpen && <EventForm boardId={boardId} board={board} onClose={() => setAddEvOpen(false)} onSaved={() => setAddEvOpen(false)} defaultAt={Math.max(min + 1, ...events.map((e) => safeNum(e.at) + 1), 0)} />}
      {editEv && <EventForm boardId={boardId} board={board} event={editEv} onClose={() => setEditEv(null)} onSaved={() => setEditEv(null)} />}
    </div>
  );
}

/** 第二行刻度文字：点击原地改名（复用 tickLabels） */
function TickLabel({ boardId, v, unit, label }: { boardId: string; v: number; unit: string; label?: string }) {
  const setTickLabel = useStore((s) => s.setTickLabel);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(label ?? '');
  if (editing) {
    return (
      <input
        className="mt-tick-edit"
        autoFocus
        value={val}
        placeholder={`${v} ${unit}`}
        onChange={(e) => setVal(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => { setTickLabel(boardId, v, val); setEditing(false); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') { setVal(label ?? ''); setEditing(false); }
        }}
      />
    );
  }
  return (
    <span
      className="mt-tick-label"
      title="点击修改该刻度文字（如：第一章 / 公元前 200 年）"
      onClick={(e) => { e.stopPropagation(); setVal(label ?? ''); setEditing(true); }}
    >
      {label ?? `${v} ${unit}`}
    </span>
  );
}

/* ---------- 时代 = 带时间范围的时间线：新增 / 编辑 ---------- */
function EraForm({ boardId, board, line, onClose, onSaved }: { boardId: string; board: TimelineBoard; line?: TimelineLine; onClose: () => void; onSaved: () => void }) {
  const store = useStore.getState();
  const [name, setName] = useState(line?.name ?? '');
  const [color, setColor] = useState(line?.color ?? ERA_PALETTE[0]);
  const [start, setStart] = useState(line ? safeNum(line.rangeStart) : 0);
  const [end, setEnd] = useState(line ? safeNum(line.rangeEnd) : 10);
  const save = () => {
    const n = name.trim();
    if (!n) { alert('请填写时代名称'); return; }
    if (start > end) { alert('起始年份不能大于结束年份'); return; }
    if (line) store.updateLine(boardId, line.id, { name: n, color, rangeStart: start, rangeEnd: end });
    else store.addLine(boardId, n, undefined, { color, rangeStart: start, rangeEnd: end });
    onSaved();
  };
  return (
    <Modal
      title={line ? '编辑时代' : '添加时代'}
      onClose={onClose}
      footer={
        <>
          {line && <button className="btn danger" onClick={() => { store.removeLine(boardId, line.id); onSaved(); }}>删除</button>}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={save}>确定</button>
        </>
      }
    >
      <div className="field">
        <div className="field-label">时代名称</div>
        <input className="txt-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="如：aaa 时代" />
      </div>
      <div className="field">
        <div className="field-label">颜色</div>
        <div className="mg-colors">
          {ERA_PALETTE.map((c) => (
            <button key={c} className={color === c ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">起始（{board.unit}）</div>
          <input className="txt-input" type="number" value={start} onChange={(e) => setStart(+e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">结束（{board.unit}）</div>
          <input className="txt-input" type="number" value={end} onChange={(e) => setEnd(+e.target.value)} />
        </div>
      </div>
      <p className="hint" style={{ marginTop: 10 }}>提示：时代就是一条带时间范围的时间线，与电脑端同步；也支持在此线下方继续添加事件。</p>
    </Modal>
  );
}

/* ---------- 事件表单：新增 / 编辑（名称 + 详情 + 刻度） ---------- */
function EventForm({ boardId, board, event, defaultAt, onClose, onSaved }: { boardId: string; board: TimelineBoard; event?: TimelineEvent; defaultAt?: number; onClose: () => void; onSaved: () => void }) {
  const store = useStore.getState();
  const [title, setTitle] = useState(event?.title ?? '');
  const [desc, setDesc] = useState(event?.desc ?? '');
  const [at, setAt] = useState(event ? safeNum(event.at) : (defaultAt ?? 0));
  const [timeText, setTimeText] = useState(event?.timeText ?? '');
  const [lineId, setLineId] = useState(event?.lineId ?? board.lines[0]?.id ?? '');
  const save = () => {
    const t = title.trim();
    if (!t) { alert('请填写事件名称'); return; }
    if (event) {
      store.updateEvent(boardId, event.id, { title: t, desc, at, timeText: timeText.trim() || undefined, lineId });
    } else {
      const id = store.addEvent(boardId, lineId || store.addLine(boardId, '主线'), at, t);
      store.updateEvent(boardId, id, { desc, timeText: timeText.trim() || undefined });
    }
    onSaved();
  };
  return (
    <Modal
      title={event ? '编辑事件' : '添加事件'}
      onClose={onClose}
      footer={
        <>
          {event && <button className="btn danger" onClick={() => { store.removeEvent(boardId, event.id); onSaved(); }}>删除</button>}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={save}>保存</button>
        </>
      }
    >
      <div className="field">
        <div className="field-label">事件名称</div>
        <input className="txt-input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：初次相遇" />
      </div>
      <div className="field">
        <div className="field-label">事件详情</div>
        <textarea className="txt-input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="这一刻发生了什么…" />
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">时间刻度（{board.unit}）</div>
          <input className="txt-input" type="number" value={at} onChange={(e) => setAt(+e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">所属时代 / 时间线</div>
          <select className="sel-input" value={lineId} onChange={(e) => setLineId(e.target.value)}>
            {board.lines.length ? board.lines.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            )) : <option value="">主线</option>}
          </select>
        </div>
      </div>
      <div className="field">
        <div className="field-label">时间显示文字（可选）</div>
        <input className="txt-input" value={timeText} onChange={(e) => setTimeText(e.target.value)} placeholder={`${at} ${board.unit}`} />
      </div>
    </Modal>
  );
}

function niceStep(span: number) {
  const raw = span / 7;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  const n = raw / mag;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return Math.max(1, m * mag);
}
