import { useEffect, useMemo, useState, useRef } from 'react';
import { useStore } from '../store';
import { type Entry, type GraphEdge, type GraphNode, RELATION_META, type RelationType } from '../types';
import Icon from './Icon';
import { Modal } from './Modal';
import { LinkPicker } from './LinkPicker';
import { putAsset, resolveAsset } from '../lib/assets';

/** 角色填写色板（与 store.addGraphNode 保持一致） */
const PALETTE = ['#8FA6B8', '#9AAE9B', '#C6A2A6', '#C9B79C', '#A9A2B8', '#C08B84'];
/** 头像上传限制 5MB（头像不需要太大；上传端先校验，避免后端白消耗流量） */
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const safeStr = (v: unknown, fb = ''): string => (typeof v === 'string' ? v : v == null ? fb : String(v));
const safeArr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/**
 * 手机端「档案」—— OC 档案 + 关系网：
 * - 档案 tab：OC 列表（头像 / 姓名 / 标签 / 性别 / 年龄…），点「＋ 添加 OC」创建（姓名必填）；OC 间可添加关系
 * - 图谱 tab：根据档案自动环形布局，一键生成可视化关系网
 */
export function MobileGraph({ graphId }: { graphId: string }) {
  const graph = useStore((s) => s.db.graphs[graphId]);
  const db = useStore((s) => s.db);
  const store = useStore.getState();
  const [tab, setTab] = useState<'table' | 'graph'>('table');
  const [editNode, setEditNode] = useState<GraphNode | null>(null);
  const [addNode, setAddNode] = useState(false);
  const [editEdge, setEditEdge] = useState<GraphEdge | null>(null);
  const [addEdge, setAddEdge] = useState(false);
  const [picker, setPicker] = useState(false);

  // hooks 必须先于条件 return 调用（规则：hooks 数量恒定）
  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  const byId = useMemo(() => Object.fromEntries(nodes.map((n) => [n.id, n])), [nodes]);

  if (!graph) return <div className="empty-state"><div className="es-inner"><h3>档案不存在</h3><p>该关系网可能已被删除。</p></div></div>;

  /** 环形自动布局：默认把全部节点按圆形均匀排布；带随机偏移时每次结果不同（让点击有可见反馈） */
  const autoLayout = (randomAngle = 0) => {
    const n = nodes.length;
    if (!n) return;
    const cx = 420, cy = 300, R = Math.max(150, n * 34);
    nodes.forEach((node, i) => {
      const a = randomAngle + (i / n) * Math.PI * 2 - Math.PI / 2;
      store.moveGraphNode(graphId, node.id, Math.round(cx + R * Math.cos(a)), Math.round(cy + R * Math.sin(a)));
    });
  };

  return (
    <div className="mg-wrap">
      <div className="mg-head">
        <span className="mg-title">{graph.name}</span>
        <div className="seg">
          <button className={tab === 'table' ? 'on' : ''} onClick={() => setTab('table')}>档案</button>
          <button className={tab === 'graph' ? 'on' : ''} onClick={() => { if (nodes.length) autoLayout(); setTab('graph'); }}>图谱</button>
        </div>
      </div>

      {tab === 'table' ? (
        <>
          <div className="mg-table-scroll">
            {nodes.length ? (
              <div className="oc-list">
                {nodes.map((n) => (
                  <div key={n.id} className="oc-card" onClick={() => setEditNode(n)}>
                    <OcAvatar node={n} size={46} />
                    <div className="oc-info">
                      <div className="oc-name">{safeStr(n.label, '未命名')}</div>
                      <div className="oc-meta">
                        {safeStr(n.gender) && <span>{safeStr(n.gender)}</span>}
                        {safeStr(n.age) && <span>{safeStr(n.age)}</span>}
                        {safeArr(n.tags).slice(0, 3).map((t) => <i key={t}>#{t}</i>)}
                      </div>
                      {safeStr(n.desc) && <div className="oc-desc">{safeStr(n.desc)}</div>}
                    </div>
                    <button className="nb-more" onClick={(e) => { e.stopPropagation(); store.removeGraphNode(graphId, n.id); }}>
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="nb-empty"><div className="es-inner"><h3>还没有 OC</h3><p>点下方「＋ 添加 OC」开始填写吧。</p></div></div>
            )}

            {edges.length > 0 && (
              <div className="mg-rel-sec">
                <div className="mg-rel-title">OC 关系</div>
                {edges.map((ed) => {
                  const a = byId[ed.source];
                  const b = byId[ed.target];
                  const meta = RELATION_META[ed.type as RelationType] ?? { name: '关系', color: '#8FA6B8' };
                  return (
                    <div key={ed.id} className="mg-rel-row" onClick={() => setEditEdge(ed)}>
                      <span className="mg-rel-name">{a ? safeStr(a.label, '?') : '?'}</span>
                      <span className="mg-rel-arrow">⟷</span>
                      <span className="mg-rel-name">{b ? safeStr(b.label, '?') : '?'}</span>
                      <span className="mg-rel-type" style={{ color: meta.color }}>{meta.name}</span>
                      {ed.label && <span className="mg-rel-desc">{safeStr(ed.label)}</span>}
                      <button className="mg-row-del" onClick={(e) => { e.stopPropagation(); store.removeGraphEdge(graphId, ed.id); }}><Icon name="trash" size={13} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mg-actions">
            <button className="mg-btn primary" onClick={() => setAddNode(true)}><Icon name="plus" size={14} /> 添加 OC</button>
            <button className="mg-btn" disabled={nodes.length < 2} onClick={() => setAddEdge(true)}><Icon name="link" size={13} /> 添加关系</button>
            {!nodes.length && <button className="mg-btn" onClick={() => setPicker(true)}><Icon name="file" size={13} /> 从篇拉入</button>}
          </div>
        </>
      ) : (
        <MobileGraphView graphId={graphId} nodes={nodes} edges={edges} byId={byId} onEditTable={() => setTab('table')} onLayout={autoLayout} />
      )}

      {addNode && <NodeForm graphId={graphId} onClose={() => setAddNode(false)} onSaved={() => setAddNode(false)} />}
      {editNode && <NodeForm graphId={graphId} node={editNode} onClose={() => setEditNode(null)} onSaved={() => setEditNode(null)} />}
      {addEdge && <EdgeForm graphId={graphId} nodes={nodes} onClose={() => setAddEdge(false)} onSaved={() => setAddEdge(false)} />}
      {editEdge && <EdgeForm graphId={graphId} nodes={nodes} edge={editEdge} onClose={() => setEditEdge(null)} onSaved={() => setEditEdge(null)} />}
      {picker && (
        <LinkPicker
          title="把哪一篇拉进档案？"
          onPick={(e: Entry) => {
            store.addGraphNode(graphId, { entryId: e.id, label: e.title, x: 140 + Math.random() * 300, y: 120 + Math.random() * 240 });
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      )}
    </div>
  );
}

/** OC 头像：优先显示图片，否则显示名字首字色块 */
function OcAvatar({ node, size }: { node: GraphNode; size: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (node.avatar) {
      resolveAsset(node.avatar).then((u) => { if (alive) setSrc(u || null); });
    } else {
      setSrc(null);
    }
    return () => { alive = false; };
  }, [node.avatar]);
  const color = node.color || '#8FA6B8';
  return (
    <span className="oc-avatar" style={{ width: size, height: size, background: src ? 'transparent' : color, borderRadius: '50%', fontSize: size * 0.42 }}>
      {src ? <img src={src} alt="" /> : (safeStr(node.label).slice(0, 1) || '?')}
    </span>
  );
}

/* ---------- 图谱预览：自动布局 + SVG 渲染（只读） ---------- */
function MobileGraphView({
  graphId,
  nodes,
  edges,
  byId,
  onEditTable,
  onLayout,
}: {
  graphId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  byId: Record<string, GraphNode>;
  onEditTable: () => void;
  onLayout: (randomAngle?: number) => void;
}) {
  const store = useStore.getState();
  const NODE_W = 110, NODE_H = 34;
  // 「重新布局」点击计数：强制 useMemo 重新计算（即使坐标算出来一致也能让 React 感知到变化）
  const [layoutTick, setLayoutTick] = useState(0);
  // 若节点无坐标（全部为 0 原点），挂载后先自动布局一次
  useEffect(() => {
    const hasPos = nodes.some((n) => Math.abs(safeNum(n.x)) > 1 || Math.abs(safeNum(n.y)) > 1);
    if (nodes.length && !hasPos) onLayout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 计算 viewBox：取所有节点包围盒 + 边中点，外扩
  const vb = useMemo(() => {
    const xs = nodes.map((n) => safeNum(n.x));
    const ys = nodes.map((n) => safeNum(n.y));
    if (!xs.length) return '0 0 600 400';
    const minX = Math.min(...xs) - 60, maxX = Math.max(...xs) + NODE_W + 60;
    const minY = Math.min(...ys) - 60, maxY = Math.max(...ys) + NODE_H + 60;
    return `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, layoutTick]);

  return (
    <div className="mg-graph-scroll">
      <div className="mg-graph-info">
        {nodes.length} 个 OC · {edges.length} 条关系
        <span className="mg-graph-tools">
          <button className="mg-btn sm" onClick={() => { onLayout(Math.random() * Math.PI * 2); setLayoutTick((t) => t + 1); }}>重新布局</button>
          <button className="mg-btn sm" onClick={onEditTable}>回档案</button>
        </span>
      </div>
      <svg viewBox={vb} className="mg-graph" preserveAspectRatio="xMidYMid meet">
        {edges.map((ed) => {
          const a = byId[ed.source], b = byId[ed.target];
          if (!a || !b) return null;
          const meta = RELATION_META[ed.type as RelationType] ?? { name: '关系', color: '#8FA6B8', dash: '' };
          const x1 = safeNum(a.x) + NODE_W / 2, y1 = safeNum(a.y) + NODE_H / 2;
          const x2 = safeNum(b.x) + NODE_W / 2, y2 = safeNum(b.y) + NODE_H / 2;
          const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
          const stroke = ed.color || meta.color;
          const label = safeStr(ed.label);
          return (
            <g key={ed.id}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={2} strokeDasharray={meta.dash} />
              {label && (
                <g>
                  <rect x={mx - label.length * 5.2 - 3} y={my - 10} width={label.length * 10.4 + 6} height={20} rx={10} fill="#fff" opacity={0.9} />
                  <text x={mx} y={my + 4} textAnchor="middle" fontSize={11} fill={stroke}>{label}</text>
                </g>
              )}
            </g>
          );
        })}
        {nodes.map((n) => (
          <g key={n.id} transform={`translate(${safeNum(n.x)},${safeNum(n.y)})`} onClick={() => { if (n.entryId) store.openEntry(n.entryId); }}>
            <rect width={NODE_W} height={NODE_H} rx={9} fill={n.fill || n.color || '#8FA6B8'} stroke={n.color || '#8FA6B8'} strokeWidth={1.5} />
            <text x={NODE_W / 2} y={NODE_H / 2 + 4} textAnchor="middle" fontSize={12} fill="#3a3a38" style={{ pointerEvents: 'none' }}>
              {(() => { const l = safeStr(n.label); return l.length > 7 ? l.slice(0, 7) + '…' : l; })()}
            </text>
            {n.entryId && <circle cx={NODE_W - 8} cy={8} r={3} fill="#fff" opacity={0.9} />}
          </g>
        ))}
      </svg>
      <div className="mg-graph-legend">
        {Object.entries(RELATION_META).map(([k, m]) => (
          <div key={k}><i style={{ borderColor: m.color, borderTopStyle: m.dash ? 'dashed' : 'solid' }} />{m.name}</div>
        ))}
      </div>
      <div className="mg-graph-tip">自动生成的图谱 · 点 OC 可跳转到对应篇 · 想调整信息请回档案编辑</div>
    </div>
  );
}

const safeNum = (v: unknown, fb = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fb;
};

/* ---------- OC 表单：新增 / 编辑（头像 + 姓名 + 性别/年龄/标签 + 性格） ---------- */
function NodeForm({ graphId, node, onClose, onSaved }: { graphId: string; node?: GraphNode; onClose: () => void; onSaved: () => void }) {
  const store = useStore.getState();
  const [label, setLabel] = useState(node?.label ?? '');
  const [desc, setDesc] = useState(node?.desc ?? '');
  const [gender, setGender] = useState(node?.gender ?? '');
  const [age, setAge] = useState(node?.age ?? '');
  const [tags, setTags] = useState(safeArr(node?.tags).join('、'));
  const [color, setColor] = useState(node?.color ?? PALETTE[0]);
  const [avatar, setAvatar] = useState<string | undefined>(node?.avatar);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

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
      const id = store.addGraphNode(graphId, { label: v, x: 140 + Math.random() * 300, y: 120 + Math.random() * 240 });
      store.updateGraphNode(graphId, id, patch);
    }
    onSaved();
  };

  return (
    <Modal
      title={node ? '编辑 OC' : '添加 OC'}
      onClose={onClose}
      footer={
        <>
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
            <OcAvatar node={{ ...node!, avatar, label, color } as GraphNode} size={56} />
          ) : (
            <span className="oc-avatar" style={{ width: 56, height: 56, background: color, borderRadius: '50%', fontSize: 24 }}>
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
          {PALETTE.map((c) => (
            <button key={c} className={color === c ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
    </Modal>
  );
}

/* ---------- 关系表单：新增 / 编辑（A ⟷ B + 类型 + 描述） ---------- */
function EdgeForm({ graphId, nodes, edge, onClose, onSaved }: { graphId: string; nodes: GraphNode[]; edge?: GraphEdge; onClose: () => void; onSaved: () => void }) {
  const store = useStore.getState();
  const [source, setSource] = useState(edge?.source ?? nodes[0]?.id ?? '');
  const [target, setTarget] = useState(edge?.target ?? nodes[1]?.id ?? '');
  const [type, setType] = useState<RelationType>(edge?.type ?? 'ally');
  const [label, setLabel] = useState(edge?.label ?? '');
  const save = () => {
    if (!source || !target || source === target) { alert('请选择两个不同的 OC'); return; }
    if (edge) store.updateGraphEdge(graphId, edge.id, { source, target, type, label: label.trim() || undefined });
    else store.addGraphEdge(graphId, source, target, type, label.trim() || '关系');
    onSaved();
  };
  return (
    <Modal
      title={edge ? '编辑关系' : '添加关系'}
      onClose={onClose}
      footer={
        <>
          {edge && <button className="btn danger" onClick={() => { store.removeGraphEdge(graphId, edge.id); onSaved(); }}>删除</button>}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={save}>保存</button>
        </>
      }
    >
      <div style={{ display: 'flex', gap: 10 }}>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">OC A</div>
          <select className="sel-input" value={source} onChange={(e) => setSource(e.target.value)}>
            {nodes.map((n) => <option key={n.id} value={n.id}>{safeStr(n.label, '未命名')}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: 1 }}>
          <div className="field-label">OC B</div>
          <select className="sel-input" value={target} onChange={(e) => setTarget(e.target.value)}>
            {nodes.map((n) => <option key={n.id} value={n.id}>{safeStr(n.label, '未命名')}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <div className="field-label">关系类型</div>
        <div className="seg">
          {(Object.keys(RELATION_META) as RelationType[]).map((k) => (
            <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{RELATION_META[k].name}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="field-label">关系描述（可选）</div>
        <input className="txt-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="如：青梅竹马 · 互相支撑" />
      </div>
    </Modal>
  );
}
