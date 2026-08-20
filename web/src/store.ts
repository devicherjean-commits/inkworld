/**
 * 全局状态：单一数据源 + 本地持久化 + 「云同步」抽象层。
 * MVP 阶段 sync 走 localStorage 防抖落盘；接入后端时只需替换 persist() 为 API 调用，
 * 数据结构与 CRDT/Yjs 文档天然对齐（nodes 为扁平 map，便于按 id 增量合并）。
 */
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import { type Account, type DB, DEFAULT_PAGE_STYLE, IMAGE_ENTRY_STYLE, type Entry, type Folder, type GraphNode, type ID, type PageStyle, type RelationGraph, type RelationType, type ShareLink, type TimelineBoard, type TreeNode, GUEST_ACCOUNT_ID } from './types';
import { seedDB } from './seed';
import { setAssetScope } from './lib/assets';
import { getCurrentAccountId, loadAccounts, register, login, setCurrentAccountId } from './lib/account';
import { api, getCloudUser, isCloud, setCloudUser, setToken, updateShareApi, revokeShareApi, deleteShareApi } from './lib/api';

const OLD_STORAGE_KEY = 'inkworld.db.v1';
/** 数据按账号分桶存储，互不可见 */
function dbKey(accountId: string) { return `inkworld.db.v1.${accountId}`; }
/** 空数据库（云端注册/登出时的初始态） */
function EMPTY_DB(): DB {
  return { version: 1, rootIds: [], nodes: {}, graphs: {}, timelines: {}, shares: {}, pageStyle: { ...DEFAULT_PAGE_STYLE } };
}

export type SyncState = 'idle' | 'saving' | 'saved' | 'error';

interface AppState {
  db: DB;
  activeEntryId: ID | null;
  /** 导航历史：支持前进 / 后退 */
  history: ID[];
  historyIndex: number;
  sync: SyncState;
  lastSavedAt: number;
  /** 云端模式：是否已从服务器拉到权威数据。未 hydrated 前禁止回写，避免用空库/旧库覆盖服务器真实数据 */
  hydrated: boolean;
  /** 云端模式：当前已知的服务端数据版本号（rev）。保存须携带，版本不符说明别处已改，触发冲突处理 */
  rev: number;
  /** 云端保存冲突时暂存：等待用户在弹窗中选择保留哪一边 */
  conflict: { server: DB; serverRev: number } | null;
  rightPanel: 'none' | 'style' | 'graph' | 'timeline' | 'share';
  search: string;

  // —— 导航
  setActiveEntry: (id: ID | null) => void;
  openEntry: (id: ID, pushHistory?: boolean) => void;
  goBack: () => void;
  goForward: () => void;
  setRightPanel: (p: AppState['rightPanel']) => void;
  setSearch: (s: string) => void;

  // —— 树操作
  createFolder: (parentId: ID | null, name?: string) => ID;
  createEntry: (parentId: ID | null, title?: string, template?: import('./types').EntryTemplate) => ID;
  renameNode: (id: ID, name: string) => void;
  deleteNode: (id: ID) => void;
  moveNode: (id: ID, newParentId: ID | null, index?: number) => void;
  toggleCollapse: (id: ID) => void;
  duplicateEntry: (id: ID) => ID | undefined;

  // —— 篇内容
  updateEntryContent: (id: ID, content: unknown) => void;
  updateEntryMeta: (id: ID, patch: Partial<Pick<Entry, 'title' | 'summary' | 'tags' | 'cover'>>) => void;

  // —— 整本世界观统一的页面样式（正文 / 关系网 / 时间轴 共用）
  updatePageStyle: (patch: Partial<PageStyle>) => void;

  // —— 关系网
  createGraph: (name: string) => ID;
  updateGraph: (id: ID, patch: Partial<RelationGraph>) => void;
  deleteGraph: (id: ID) => void;
  renameGraph: (id: ID, name: string) => void;
  addGraphNode: (graphId: ID, opts: { entryId?: ID; label: string; x: number; y: number }) => ID;
  moveGraphNode: (graphId: ID, nodeId: ID, x: number, y: number) => void;
  renameGraphNode: (graphId: ID, nodeId: ID, label: string) => void;
  updateGraphNode: (graphId: ID, nodeId: ID, patch: Partial<GraphNode>) => void;
  removeGraphNode: (graphId: ID, nodeId: ID) => void;
  addGraphEdge: (graphId: ID, source: ID, target: ID, type: RelationType, label: string) => void;
  updateGraphEdge: (graphId: ID, edgeId: ID, patch: { source?: ID; target?: ID; label?: string; type?: RelationType; lineStyle?: 'solid' | 'dashed' | 'dotted'; color?: string }) => void;
  removeGraphEdge: (graphId: ID, edgeId: ID) => void;

  // —— 时间轴
  createTimeline: (name: string) => ID;
  updateTimeline: (id: ID, patch: Partial<TimelineBoard>) => void;
  deleteTimeline: (id: ID) => void;
  addLine: (boardId: ID, name: string, branchFromEventId?: ID, meta?: { color?: string; rangeStart?: number; rangeEnd?: number }) => ID;
  updateLine: (boardId: ID, lineId: ID, patch: Partial<TimelineBoard['lines'][number]>) => void;
  removeLine: (boardId: ID, lineId: ID) => void;
  moveLine: (boardId: ID, lineId: ID, toIndex: number) => void;
  addEvent: (boardId: ID, lineId: ID, at: number, title: string) => ID;
  updateEvent: (boardId: ID, eventId: ID, patch: Partial<TimelineBoard['events'][number]>) => void;
  removeEvent: (boardId: ID, eventId: ID) => void;
  /** 批量删除事件（连同其衍生的分支线） */
  removeEvents: (boardId: ID, ids: ID[]) => void;
  /** 批量沿刻度平移事件位置（delta 为刻度数，可正可负） */
  moveEventsBy: (boardId: ID, ids: ID[], delta: number) => void;
  /** 设置/清除某刻度的自定义文字（label 为空则清除，回退显示「值+unit」） */
  setTickLabel: (boardId: ID, value: number, label: string) => void;

  // —— 分享
  createShare: (targetId: ID, targetKind: 'entry' | 'folder' | 'graph' | 'timeline', opts?: Partial<ShareLink>) => Promise<ID>;
  updateShare: (id: ID, patch: Partial<ShareLink>) => void;
  revokeShare: (id: ID) => Promise<void>;
  deleteShare: (id: ID) => Promise<void>;

  resetToSeed: () => void;
  importDB: (db: DB) => void;

  // —— 账号（纯前端，数据按账号分桶）
  accounts: Account[];
  currentAccountId: string;
  registerAccount: (username: string, password: string, opts?: { signupCode?: string; agreed?: boolean; email?: string; captchaId?: string; captchaAnswer?: string }) => Promise<{ ok: boolean; error?: string; captcha?: { id: string; q: string } }>;
  loginAccount: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutAccount: () => void;
  switchAccount: (id: string) => void;
  exportAccount: () => string;
  importAccount: (json: string) => boolean;
  /** 云端模式：启动时拉取服务器数据（有登录态时调用） */
  hydrateCloud: () => Promise<void>;
  /** 处理云端保存冲突：'server' 保留服务器（其他标签页）版本；'mine' 用本标签页版本覆盖 */
  resolveConflict: (choice: 'server' | 'mine') => Promise<void>;

  // —— 图标
  setNodeIcon: (id: ID, icon: string) => void;
  retrySync: () => void;
  /** 手动保存：不等防抖，立即把当前内容保存到云端 / 本地 */
  flushSave: () => Promise<void>;

  // —— 撤销 / 重做
  /** 撤销历史栈：每一项是一份「操作前」的 db 快照（含人类可读标签） */
  undoStack: { db: DB; label: string }[];
  /** 重做栈 */
  redoStack: { db: DB; label: string }[];
  /** 上次历史合并标记（用于 coalesce 判断） */
  undoTag: string | null;
  undoTime: number;
  undo: () => void;
  redo: () => void;
  /** 轻提示（撤销/重做/导出等），UI 自动短暂显示后消失 */
  flash: (msg: string) => void;
}

function loadDB(accountId: string): DB {
  try {
    const raw = localStorage.getItem(dbKey(accountId));
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      if (parsed && parsed.nodes) {
        // 兼容旧数据：补充全局页面样式。
        // 注意：绝不能从「最近打开篇」的 per-entry 样式继承，否则一旦某篇用了暗色模板，
        // 整本全局页面样式就会被染黑，导致关系网 / 时间轴背景变成近黑。统一回退到默认浅色。
        if (!parsed.pageStyle) {
          parsed.pageStyle = { ...DEFAULT_PAGE_STYLE };
        }
        return parsed;
      }
    }
    // 兼容旧版：无账号数据迁移到游客桶
    if (accountId === GUEST_ACCOUNT_ID) {
      const old = localStorage.getItem(OLD_STORAGE_KEY);
      if (old) {
        const parsed = JSON.parse(old) as DB;
        if (parsed && parsed.nodes) {
          localStorage.setItem(dbKey(accountId), old);
          return parsed;
        }
      }
    }
  } catch {
    /* 落回演示数据 */
  }
  return seedDB();
}

let saveTimer: number | undefined;
let saving = false; // 是否已有一次云端保存在进行中（串行化，避免并发 409）
let dirty = false; // 保存期间又有新改动，完成后需补存一次

/**
 * 真正执行一次云端保存。串行化 + 自动重试，消除单设备拖动时频繁弹出的「保存冲突」。
 * - 同一账号下的 409 几乎都是并发保存竞态（上一次 PUT 还没返回、rev 已过期）。
 *   此时直接用服务器返回的最新 rev 以「我的版本」再存一次（最后写入者胜），不再打扰用户。
 * - 仅当重试仍 409（极少见，多为真的多端同时编辑）才弹出冲突选择框。
 * - 返回 Promise：手动保存按钮可等待本次保存真正落盘后再提示用户。
 */
function runSave(get: () => AppState, set: (p: Partial<AppState>) => void): Promise<void> {
  if (saving) {
    // 已有保存在进行：标记需要补存，等它结束后由 finally 用最新数据再存一次
    dirty = true;
    return Promise.resolve();
  }
  const s = get();
  if (!s.hydrated || s.conflict) { dirty = false; return Promise.resolve(); }
  saving = true;
  const put = (rev: number) =>
    api('/api/db', { method: 'PUT', body: { db: get().db, rev } }) as Promise<{ rev: number }>;
  return put(s.rev)
    .then((r) => set({ sync: 'saved', lastSavedAt: Date.now(), rev: r.rev }))
    .catch((e: any) => {
      if (e?.status === 409 && e?.data?.error === 'conflict') {
        return put(e.data.rev)
          .then((r) => set({ sync: 'saved', lastSavedAt: Date.now(), rev: r.rev }))
          .catch((e2: any) => {
            if (e2?.status === 409 && e2?.data?.error === 'conflict') {
              set({ conflict: { server: e2.data.db, serverRev: e2.data.rev }, sync: 'idle' });
            } else {
              set({ sync: 'error' });
            }
          });
      }
      set({ sync: 'error' });
    })
    .finally(() => {
      saving = false;
      const cur = get();
      if (dirty && cur.hydrated && !cur.conflict) { dirty = false; runSave(get, set); }
    });
}

function schedulePersist(get: () => AppState, set: (p: Partial<AppState>) => void) {
  const s = get();
  if (isCloud) {
    // 关键：未从服务器拉到权威数据前，绝不回写。否则空库/旧库会在 hydrate 完成前
    // 覆盖掉服务器上的真实数据（并发覆盖竞态）。hydrateCloud / 登录成功后会置 hydrated=true。
    if (!s.hydrated || s.conflict) { dirty = false; return; }
    dirty = true;
    set({ sync: 'saving' });
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => runSave(get, set), 420);
    return;
  }
  set({ sync: 'saving' });
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(dbKey(s.currentAccountId), JSON.stringify(s.db));
      set({ sync: 'saved', lastSavedAt: Date.now() });
    } catch {
      set({ sync: 'error' });
    }
  }, 420);
}

const now = () => Date.now();
/** 撤销历史上限（每个条目存一份 db 快照，超出丢弃最旧的） */
const HISTORY_LIMIT = 100;

export const useStore = create<AppState>((set, get) => {
  /**
   * 统一写入入口：改 db → 记录撤销历史 → 触发持久化。
   * opts.label 用于撤销/重做时的轻提示文案；opts.coalesce 用于把高频连续操作
   * （如拖拽节点、连续打字、调色）合并成「一步」，避免历史被刷爆。
   */
  // 安全深拷贝：结构化克隆更快更准，但若数据被损坏（含函数 / 循环引用 / Symbol，
  // 常见于坏导入）会抛错；降级为 JSON 克隆，再不行退回原引用，避免一次 mutate 就把整页渲染搞崩。
  const safeClone = <T,>(v: T): T => {
    try { return structuredClone(v); } catch { /* 落入 JSON 克隆 */ }
    try { return JSON.parse(JSON.stringify(v)) as T; } catch { return v; }
  };

  const mutate = (fn: (db: DB) => void, opts?: { label?: string; coalesce?: string }) => {
    const pre = get().db;
    const db = safeClone(pre);
    fn(db);
    const cur = get();
    const t = Date.now();
    let undoStack = cur.undoStack;
    if (opts?.coalesce && opts.coalesce === cur.undoTag && t - cur.undoTime < 700) {
      // 合并到上一步：不新增快照，仅刷新时间戳（已有快照已是本次连续操作前的状态）
    } else {
      undoStack = cur.undoStack.concat({ db: safeClone(pre), label: opts?.label ?? '操作' }).slice(-HISTORY_LIMIT);
    }
    set({ db, undoStack, redoStack: [], undoTag: opts?.coalesce ?? null, undoTime: t });
    schedulePersist(get, set as (p: Partial<AppState>) => void);
  };

  const detach = (db: DB, id: ID) => {
    const node = db.nodes[id];
    if (!node) return;
    if (node.parentId && db.nodes[node.parentId]) {
      const p = db.nodes[node.parentId] as Folder;
      p.children = p.children.filter((c) => c !== id);
    } else {
      db.rootIds = db.rootIds.filter((c) => c !== id);
    }
  };

  const attach = (db: DB, id: ID, parentId: ID | null, index?: number) => {
    const node = db.nodes[id];
    node.parentId = parentId;
    if (parentId && db.nodes[parentId]) {
      const p = db.nodes[parentId] as Folder;
      const arr = p.children;
      if (index === undefined || index < 0 || index > arr.length) arr.push(id);
      else arr.splice(index, 0, id);
      p.collapsed = false;
    } else {
      if (index === undefined || index < 0 || index > db.rootIds.length) db.rootIds.push(id);
      else db.rootIds.splice(index, 0, id);
    }
  };

  const initialAccountId = isCloud ? (getCloudUser() ?? GUEST_ACCOUNT_ID) : getCurrentAccountId();
  const initial = isCloud ? EMPTY_DB() : loadDB(initialAccountId);
  setAssetScope(initialAccountId);
  const initialAccounts = loadAccounts();

  // 进入偏好：「开始界面」= 加载时工作区留白（不打开任何篇）；「保留上次」= 恢复上次打开的篇
  const startEntryId = resolveStartEntry(initial);

  return {
    db: initial,
    accounts: initialAccounts,
    currentAccountId: initialAccountId,
    activeEntryId: startEntryId,
    history: startEntryId ? [startEntryId] : [],
    historyIndex: startEntryId ? 0 : -1,
    sync: 'idle',
    lastSavedAt: 0,
    hydrated: !isCloud,
    rev: 0,
    conflict: null,
    rightPanel: 'none',
    search: '',

    undoStack: [],
    redoStack: [],
    undoTag: null,
    undoTime: 0,

    setActiveEntry: (id: ID | null) => set({ activeEntryId: id }),

    openEntry: (id, pushHistory = true) => {
      const s = get();
      if (!s.db.nodes[id] || s.db.nodes[id].kind !== 'entry') return;
      if (pushHistory && s.activeEntryId !== id) {
        const h = s.history.slice(0, s.historyIndex + 1);
        h.push(id);
        set({ history: h, historyIndex: h.length - 1 });
      }
      set({ activeEntryId: id });
      mutate((db) => {
        db.lastEntryId = id;
      });
    },

    goBack: () => {
      const s = get();
      if (s.historyIndex <= 0) return;
      const i = s.historyIndex - 1;
      set({ historyIndex: i, activeEntryId: s.history[i] });
    },

    goForward: () => {
      const s = get();
      if (s.historyIndex >= s.history.length - 1) return;
      const i = s.historyIndex + 1;
      set({ historyIndex: i, activeEntryId: s.history[i] });
    },

    setRightPanel: (p) => set({ rightPanel: get().rightPanel === p ? 'none' : p }),
    setSearch: (search) => set({ search }),

    createFolder: (parentId, name = '新建文件夹') => {
      const id = nanoid(10);
      mutate((db) => {
        const f: Folder = {
          id,
          kind: 'folder',
          name,
          parentId,
          children: [],
          collapsed: false,
          createdAt: now(),
          updatedAt: now(),
        };
        db.nodes[id] = f;
        attach(db, id, parentId);
      }, { label: '新建文件夹' });
      return id;
    },

    createEntry: (parentId, title = '无题', template: import('./types').EntryTemplate = 'text') => {
      const id = nanoid(10);
      const style = template === 'image' ? { ...IMAGE_ENTRY_STYLE } : { ...DEFAULT_PAGE_STYLE };
      mutate((db) => {
        const e: Entry = {
          id,
          kind: 'entry',
          title,
          parentId,
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          tags: [],
          summary: '',
          style,
          createdAt: now(),
          updatedAt: now(),
        };
        db.nodes[id] = e;
        attach(db, id, parentId);
      }, { label: '新建篇' });
      get().openEntry(id);
      return id;
    },

    renameNode: (id, name) =>
      mutate((db) => {
        const n = db.nodes[id];
        if (!n) return;
        if (n.kind === 'folder') n.name = name;
        else n.title = name;
        n.updatedAt = now();
      }, { label: '重命名' }),

    deleteNode: (id) => {
      const s = get();
      const removed: ID[] = [];
      mutate((db) => {
        const walk = (nid: ID) => {
          const n = db.nodes[nid];
          if (!n) return;
          if (n.kind === 'folder') n.children.slice().forEach(walk);
          removed.push(nid);
          delete db.nodes[nid];
        };
        detach(db, id);
        walk(id);
        // 清理引用该篇的关系网节点与时间轴事件绑定
        Object.values(db.graphs).forEach((g) => {
          const gone = g.nodes.filter((n) => n.entryId && removed.includes(n.entryId)).map((n) => n.id);
          g.nodes = g.nodes.filter((n) => !gone.includes(n.id));
          g.edges = g.edges.filter((e) => !gone.includes(e.source) && !gone.includes(e.target));
        });
        Object.values(db.timelines).forEach((t) => {
          t.events.forEach((e) => {
            if (e.entryId && removed.includes(e.entryId)) e.entryId = undefined;
          });
        });
        Object.values(db.shares).forEach((sh) => {
          if (removed.includes(sh.targetId)) sh.revoked = true;
        });
      }, { label: '删除' });
      if (s.activeEntryId && removed.includes(s.activeEntryId)) {
        const next = findFirstEntry(get().db);
        set({ activeEntryId: next ?? null });
      }
    },

    moveNode: (id, newParentId, index) => {
      // 防止把文件夹拖进自己的子树
      const db0 = get().db;
      let p: ID | null = newParentId;
      while (p) {
        if (p === id) return;
        p = db0.nodes[p]?.parentId ?? null;
      }
      mutate((db) => {
        detach(db, id);
        attach(db, id, newParentId, index);
        db.nodes[id].updatedAt = now();
      }, { label: '移动' });
    },

    toggleCollapse: (id) =>
      mutate((db) => {
        const n = db.nodes[id];
        if (n && n.kind === 'folder') n.collapsed = !n.collapsed;
      }, { label: '折叠/展开' }),

    duplicateEntry: (id) => {
      const src = get().db.nodes[id];
      if (!src || src.kind !== 'entry') return undefined;
      const nid = nanoid(10);
      mutate((db) => {
        const copy: Entry = safeClone(src);
        copy.id = nid;
        copy.title = src.title + ' 副本';
        copy.createdAt = now();
        copy.updatedAt = now();
        db.nodes[nid] = copy;
        const siblings = src.parentId ? (db.nodes[src.parentId] as Folder).children : db.rootIds;
        attach(db, nid, src.parentId, siblings.indexOf(id) + 1);
      }, { label: '复制篇' });
      return nid;
    },

    updateEntryContent: (id, content) =>
      mutate((db) => {
        const e = db.nodes[id];
        if (!e || e.kind !== 'entry') return;
        e.content = content;
        e.updatedAt = now();
        e.summary = extractSummary(content);
        const firstImg = firstImageSrc(content);
        if (firstImg) e.cover = firstImg;
      }, { label: '编辑正文', coalesce: 'content:' + id }),

    updateEntryMeta: (id, patch) =>
      mutate((db) => {
        const e = db.nodes[id];
        if (!e || e.kind !== 'entry') return;
        Object.assign(e, patch);
        e.updatedAt = now();
      }, { label: '修改篇信息' }),

    updatePageStyle: (patch) =>
      mutate((db) => {
        db.pageStyle = { ...db.pageStyle, ...patch };
      }, { label: '调整页面样式' }),

    createGraph: (name) => {
      const id = nanoid(10);
      mutate((db) => {
        db.graphs[id] = { id, name, nodes: [], edges: [], updatedAt: now() };
      }, { label: '新建关系网' });
      return id;
    },

    updateGraph: (id, patch) =>
      mutate((db) => {
        if (!db.graphs[id]) return;
        Object.assign(db.graphs[id], patch, { updatedAt: now() });
      }, { label: '修改关系网' }),

    deleteGraph: (id) =>
      mutate((db) => {
        delete db.graphs[id];
      }, { label: '删除关系网' }),

    renameGraph: (id, name) =>
      mutate((db) => {
        if (db.graphs[id]) db.graphs[id].name = name;
      }, { label: '重命名关系网' }),

    addGraphNode: (graphId, opts) => {
      const id = nanoid(8);
      mutate((db) => {
        const g = db.graphs[graphId];
        if (!g) return;
        const palette = ['#8FA6B8', '#9AAE9B', '#C6A2A6', '#C9B79C', '#A9A2B8', '#C08B84'];
        g.nodes.push({
          id,
          entryId: opts.entryId,
          label: opts.label,
          x: opts.x,
          y: opts.y,
          color: palette[g.nodes.length % palette.length],
        });
        g.updatedAt = now();
      }, { label: '添加节点' });
      return id;
    },

    moveGraphNode: (graphId, nodeId, x, y) =>
      mutate((db) => {
        const n = db.graphs[graphId]?.nodes.find((v) => v.id === nodeId);
        if (n) {
          n.x = x;
          n.y = y;
        }
      }, { label: '移动节点', coalesce: 'gnode:' + graphId + ':' + nodeId }),

    renameGraphNode: (graphId, nodeId, label) =>
      mutate((db) => {
        const n = db.graphs[graphId]?.nodes.find((v) => v.id === nodeId);
        if (n) n.label = label;
      }, { label: '重命名节点' }),

    updateGraphNode: (graphId, nodeId, patch) =>
      mutate((db) => {
        const n = db.graphs[graphId]?.nodes.find((v) => v.id === nodeId);
        if (n) Object.assign(n, patch);
      }, { label: '调整节点样式', coalesce: 'gnodeStyle:' + graphId + ':' + nodeId }),

    removeGraphNode: (graphId, nodeId) =>
      mutate((db) => {
        const g = db.graphs[graphId];
        if (!g) return;
        g.nodes = g.nodes.filter((n) => n.id !== nodeId);
        g.edges = g.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
        g.updatedAt = now();
      }, { label: '删除节点' }),

    addGraphEdge: (graphId, source, target, type, label) =>
      mutate((db) => {
        const g = db.graphs[graphId];
        if (!g || source === target) return;
        if (g.edges.some((e) => (e.source === source && e.target === target) || (e.source === target && e.target === source))) return;
        g.edges.push({ id: nanoid(8), source, target, type, label });
        g.updatedAt = now();
      }, { label: '添加关系' }),

    updateGraphEdge: (graphId, edgeId, patch) =>
      mutate((db) => {
        const g = db.graphs[graphId];
        const e = g?.edges.find((v) => v.id === edgeId);
        if (!g || !e) return;
        const next = { ...e, ...patch };
        if (next.source === next.target) return; // 防止自环
        Object.assign(e, patch);
        g.updatedAt = now();
      }, { label: '调整关系' }),

    removeGraphEdge: (graphId, edgeId) =>
      mutate((db) => {
        const g = db.graphs[graphId];
        if (!g) return;
        g.edges = g.edges.filter((e) => e.id !== edgeId);
      }, { label: '删除关系' }),

    createTimeline: (name) => {
      const id = nanoid(10);
      mutate((db) => {
        db.timelines[id] = { id, name, lines: [], events: [], unit: '年', updatedAt: now() };
      }, { label: '新建时间轴' });
      return id;
    },

    updateTimeline: (id, patch) =>
      mutate((db) => {
        if (!db.timelines[id]) return;
        Object.assign(db.timelines[id], patch, { updatedAt: now() });
      }, { label: '修改时间轴' }),

    deleteTimeline: (id) =>
      mutate((db) => {
        delete db.timelines[id];
      }, { label: '删除时间轴' }),

    addLine: (boardId, name, branchFromEventId, meta) => {
      const id = nanoid(8);
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b) return;
        const palette = ['#8FA6B8', '#9AAE9B', '#C6A2A6', '#C9B79C', '#A9A2B8', '#C08B84'];
        b.lines.push({
          id,
          name,
          color: meta?.color ?? palette[b.lines.length % palette.length],
          branchFromEventId,
          collapsed: false,
          rangeStart: meta?.rangeStart,
          rangeEnd: meta?.rangeEnd,
        });
        b.updatedAt = now();
      }, { label: '新建时间线' });
      return id;
    },

    updateLine: (boardId, lineId, patch) =>
      mutate((db) => {
        const l = db.timelines[boardId]?.lines.find((v) => v.id === lineId);
        if (l) Object.assign(l, patch);
      }, { label: '修改时间线', coalesce: 'tline:' + boardId + ':' + lineId }),

    removeLine: (boardId, lineId) =>
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b) return;
        // 连同其分支线一并删除
        const doomed = new Set<ID>([lineId]);
        let changed = true;
        while (changed) {
          changed = false;
          b.lines.forEach((l) => {
            const src = b.events.find((e) => e.id === l.branchFromEventId);
            if (src && doomed.has(src.lineId) && !doomed.has(l.id)) {
              doomed.add(l.id);
              changed = true;
            }
          });
        }
        b.lines = b.lines.filter((l) => !doomed.has(l.id));
        b.events = b.events.filter((e) => !doomed.has(e.lineId));
        b.updatedAt = now();
      }, { label: '删除时间线' }),

    // 移动时间线到目标位置；其分支线（从属）作为一个整体随父线一起移动
    moveLine: (boardId, lineId, toIndex) =>
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b) return;
        const lines = b.lines;
        const from = lines.findIndex((l) => l.id === lineId);
        if (from < 0) return;
        // 计算该线与它的分支线组成的「块」
        const blockIds = new Set<ID>([lineId]);
        let changed = true;
        while (changed) {
          changed = false;
          lines.forEach((l) => {
            const src = b.events.find((e) => e.id === l.branchFromEventId);
            if (src && blockIds.has(src.lineId) && !blockIds.has(l.id)) {
              blockIds.add(l.id);
              changed = true;
            }
          });
        }
        const block = lines.filter((l) => blockIds.has(l.id));
        const rest = lines.filter((l) => !blockIds.has(l.id));
        let target = Math.max(0, Math.min(rest.length, toIndex));
        rest.splice(target, 0, ...block);
        b.lines = rest;
        b.updatedAt = now();
      }, { label: '调整时间线顺序' }),

    addEvent: (boardId, lineId, at, title) => {
      const id = nanoid(8);
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b) return;
        b.events.push({ id, lineId, at, title, desc: '' });
        b.updatedAt = now();
      }, { label: '添加事件' });
      return id;
    },

    updateEvent: (boardId, eventId, patch) =>
      mutate((db) => {
        const e = db.timelines[boardId]?.events.find((v) => v.id === eventId);
        if (e) Object.assign(e, patch);
      }, { label: '编辑事件', coalesce: 'tevent:' + boardId + ':' + eventId }),

    removeEvent: (boardId, eventId) =>
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b) return;
        b.events = b.events.filter((e) => e.id !== eventId);
        b.lines = b.lines.filter((l) => l.branchFromEventId !== eventId);
        b.updatedAt = now();
      }, { label: '删除事件' }),

    removeEvents: (boardId, ids) =>
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b || !ids.length) return;
        const set = new Set(ids);
        b.events = b.events.filter((e) => !set.has(e.id));
        // 一并删除由被删事件衍生的分支线
        b.lines = b.lines.filter((l) => !set.has(l.branchFromEventId ?? ''));
        b.updatedAt = now();
      }, { label: '删除事件' }),

    moveEventsBy: (boardId, ids, delta) =>
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b || !ids.length || delta === 0) return;
        const set = new Set(ids);
        b.events.forEach((e) => { if (set.has(e.id)) e.at += delta; });
        b.updatedAt = now();
      }, { label: '平移事件' }),

    setTickLabel: (boardId, value, label) =>
      mutate((db) => {
        const b = db.timelines[boardId];
        if (!b) return;
        const labels = { ...(b.tickLabels ?? {}) };
        const key = String(value);
        const trimmed = label.trim();
        if (trimmed) labels[key] = trimmed;
        else delete labels[key];
        b.tickLabels = labels;
        b.updatedAt = now();
      }, { label: '修改刻度文字' }),

    createShare: async (targetId, targetKind, opts = {}) => {
      const id = nanoid(14);
      const db = get().db;
      const node = targetKind === 'entry' || targetKind === 'folder' ? db.nodes[targetId] : null;
      let title = '分享';
      if (targetKind === 'graph' && db.graphs[targetId]) title = db.graphs[targetId].name;
      else if (targetKind === 'timeline' && db.timelines[targetId]) title = db.timelines[targetId].name;
      else if (node) title = node.kind === 'folder' ? (node as Folder).name : (node as Entry).title;
      const meta: ShareLink = {
        id,
        targetId,
        targetKind,
        title,
        createdAt: now(),
        revoked: false,
        expiresAt: 0,
        views: 0,
        ...opts,
      };
      // 内容快照：把要分享的篇 / 文件夹 / 关系网 / 时间轴内容随元数据一起提交到后端公开存储
      const nodes: Record<string, TreeNode> = {};
      let graph = null as RelationGraph | null;
      let timeline = null as TimelineBoard | null;
      if (targetKind === 'entry') {
        if (db.nodes[targetId]) nodes[targetId] = db.nodes[targetId];
      } else if (targetKind === 'folder') {
        collectEntries(db, targetId).forEach((e) => { nodes[e.id] = e; });
        if (opts.includeGraphId && db.graphs[opts.includeGraphId]) graph = db.graphs[opts.includeGraphId];
        if (opts.includeTimelineId && db.timelines[opts.includeTimelineId]) timeline = db.timelines[opts.includeTimelineId];
      } else if (targetKind === 'graph') {
        if (db.graphs[targetId]) {
          graph = db.graphs[targetId];
          graph.nodes.forEach((n) => { if (n.entryId && db.nodes[n.entryId]) nodes[n.entryId] = db.nodes[n.entryId]; });
        }
      } else if (targetKind === 'timeline') {
        if (db.timelines[targetId]) {
          timeline = db.timelines[targetId];
          timeline.events.forEach((e) => { if (e.entryId && db.nodes[e.entryId]) nodes[e.entryId] = db.nodes[e.entryId]; });
        }
      }
      await api('/api/share', {
        method: 'POST',
        body: { ...meta, nodes, graph, timeline, pageStyle: db.pageStyle },
      });
      mutate((db2) => {
        db2.shares[id] = meta;
      }, { label: '创建分享' });
      return id;
    },

    updateShare: (id, patch) => {
      mutate((db) => {
        if (db.shares[id]) Object.assign(db.shares[id], patch);
      }, { label: '修改分享' });
      // 同步密码等到后端，确保他人访问时也生效
      updateShareApi(id, patch).catch(() => {});
    },

    revokeShare: async (id) => {
      await revokeShareApi(id);
      mutate((db) => {
        if (db.shares[id]) db.shares[id].revoked = true;
      }, { label: '撤销分享' });
    },

    deleteShare: async (id) => {
      try { await deleteShareApi(id); } catch { /* 后端无记录也可忽略 */ }
      mutate((db) => {
        if (db.shares[id]) delete db.shares[id];
      }, { label: '删除分享' });
    },

    resetToSeed: () => {
      const db = seedDB();
      set({ db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
      schedulePersist(get, set as (p: Partial<AppState>) => void);
    },

    importDB: (db) => {
      set({ db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
      schedulePersist(get, set as (p: Partial<AppState>) => void);
    },

    registerAccount: async (username, password, opts) => {
      if (isCloud) {
        try {
          const res = await api('/api/register', {
            method: 'POST',
            body: {
              username,
              password,
              ...(opts?.signupCode ? { signupCode: opts.signupCode } : {}),
              ...(opts?.agreed ? { agreed: true } : {}),
              ...(opts?.email ? { email: opts.email } : {}),
              ...(opts?.captchaId ? { captchaId: opts.captchaId } : {}),
              ...(opts?.captchaAnswer ? { captchaAnswer: opts.captchaAnswer } : {}),
            },
          });
          setToken(res.token);
          setCloudUser(res.username);
          const db = seedDB();
          const putRes = (await api('/api/db', { method: 'PUT', body: { db, rev: 0 } })) as { rev: number };
          set({ currentAccountId: res.username, db, rev: putRes.rev ?? 1, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, hydrated: true, conflict: null, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
          return { ok: true };
        } catch (e) {
          const err = e as Error & { data?: { captcha?: { id: string; q: string } } };
          return { ok: false, error: err.message, captcha: err.data?.captcha ?? undefined };
        }
      }
      const res = await register(username, password);
      if (!res.ok || !res.account) return { ok: false, error: res.error };
      setCurrentAccountId(res.account.id);
      setAssetScope(res.account.id);
      const db = seedDB();
      localStorage.setItem(dbKey(res.account.id), JSON.stringify(db));
      set({ accounts: loadAccounts(), currentAccountId: res.account.id, db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
      return { ok: true };
    },

    loginAccount: async (username, password) => {
      if (isCloud) {
        try {
          const res = await api('/api/login', { method: 'POST', body: { username, password } });
          setToken(res.token);
          setCloudUser(res.username);
          let db = res.db;
          let rev = res.rev ?? 0;
          if (!db || !db.nodes || !db.rootIds || !db.rootIds.length) {
            db = seedDB();
            const putRes = (await api('/api/db', { method: 'PUT', body: { db, rev: 0 } })) as { rev: number };
            rev = putRes.rev ?? 1;
          }
          set({ currentAccountId: res.username, db, rev, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, hydrated: true, conflict: null, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
          return { ok: true };
        } catch (e) {
          return { ok: false, error: (e as Error).message };
        }
      }
      const res = await login(username, password);
      if (!res.ok || !res.account) return { ok: false, error: res.error };
      setCurrentAccountId(res.account.id);
      setAssetScope(res.account.id);
      const db = loadDB(res.account.id);
      set({ accounts: loadAccounts(), currentAccountId: res.account.id, db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
      return { ok: true };
    },

    logoutAccount: () => {
      if (isCloud) {
        setToken(null);
        setCloudUser(null);
        const db = EMPTY_DB();
        set({ currentAccountId: GUEST_ACCOUNT_ID, db, activeEntryId: null, history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
        return;
      }
      setCurrentAccountId(GUEST_ACCOUNT_ID);
      setAssetScope(GUEST_ACCOUNT_ID);
      const db = loadDB(GUEST_ACCOUNT_ID);
      set({ currentAccountId: GUEST_ACCOUNT_ID, db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
    },

    switchAccount: (id) => {
      setCurrentAccountId(id);
      setAssetScope(id);
      const db = loadDB(id);
      set({ currentAccountId: id, db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
    },

    exportAccount: () => {
      const s = get();
      const acc = isCloud ? getCloudUser() : s.accounts.find((a) => a.id === s.currentAccountId)?.username;
      return JSON.stringify(
        { app: 'inkworld-backup', version: s.db.version, account: acc ?? 'guest', exportedAt: Date.now(), db: s.db },
        null, 2,
      );
    },

    importAccount: (json) => {
      try {
        const obj = JSON.parse(json);
        const db = (obj && obj.db) || obj;
        if (!db || !db.nodes) return false;
        set({ db, activeEntryId: resolveStartEntry(db), history: [], historyIndex: -1, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
        schedulePersist(get, set as (p: Partial<AppState>) => void);
        return true;
      } catch {
        return false;
      }
    },

    hydrateCloud: async () => {
      if (!isCloud) return;
      try {
        const res = (await api('/api/db')) as { db: DB; rev: number };
        if (res && res.db && res.db.nodes) {
          if (!res.db.pageStyle) {
            // 统一回退到默认浅色，不从 per-entry 样式继承（避免被暗色篇染黑整本页面样式）
            res.db.pageStyle = { ...DEFAULT_PAGE_STYLE };
          }
          set({ db: res.db, rev: res.rev, activeEntryId: resolveStartEntry(res.db), history: [], historyIndex: -1, hydrated: true, conflict: null, undoStack: [], redoStack: [], undoTag: null, undoTime: 0 });
        } else {
          set({ hydrated: true, conflict: null });
        }
      } catch {
        // 401 等：api() 已自动清除登录态；仍标记 hydrated，避免永久禁止回写（登录/注册后会再次拉取）
        set({ hydrated: true });
      }
    },

    resolveConflict: async (choice) => {
      const c = get().conflict;
      if (!c) return;
      if (choice === 'server') {
        // 保留服务器版本（其他标签页/设备），本标签页的待保存修改丢弃
        set({ db: c.server, rev: c.serverRev, conflict: null, sync: 'saved', lastSavedAt: Date.now() });
        return;
      }
      // 保留我的版本：用服务器当前 rev 重新保存本标签页数据（会覆盖对方版本）
      try {
        const r = (await api('/api/db', { method: 'PUT', body: { db: get().db, rev: c.serverRev } })) as { rev: number };
        set({ rev: r.rev, conflict: null, sync: 'saved', lastSavedAt: Date.now() });
      } catch (e) {
        const data = (e as Error & { data?: any; status?: number }).data;
        if (data && data.error === 'conflict') {
          // 极少见：选择期间又被改了，更新为最新并继续等待用户选择
          set({ conflict: { server: data.db, serverRev: data.rev } });
        } else {
          set({ conflict: null, sync: 'error' });
        }
      }
    },

    setNodeIcon: (id, icon) =>
      mutate((db) => {
        const n = db.nodes[id];
        if (n) n.icon = icon;
      }, { label: '设置图标' }),

    retrySync: () => {
      if (!get().hydrated || get().conflict) return;
      schedulePersist(get, set as (p: Partial<AppState>) => void);
    },

    flushSave: async () => {
      const s = get();
      if (!s.hydrated || s.conflict) return;
      // 先让编辑器把手头「还在防抖中」的正文提交到 store，确保保存的是最新内容
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ink-flush-editor'));
      await new Promise((r) => setTimeout(r, 50));
      if (!isCloud) {
        try {
          localStorage.setItem(dbKey(get().currentAccountId), JSON.stringify(get().db));
          set({ sync: 'saved', lastSavedAt: Date.now() });
        } catch {
          set({ sync: 'error' });
          throw new Error('保存失败');
        }
        return;
      }
      // 云端：取消待执行的防抖保存，标记需落盘并立即执行
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
      dirty = true;
      await runSave(get, set as (p: Partial<AppState>) => void);
      if (get().sync === 'error') throw new Error('保存失败');
    },

    undo: () => {
      const s = get();
      if (!s.undoStack.length) return;
      const stack = s.undoStack.slice();
      const entry = stack.pop()!;
      const redoStack = s.redoStack.concat({ db: safeClone(s.db), label: entry.label }).slice(-HISTORY_LIMIT);
      let activeEntryId = s.activeEntryId;
      if (activeEntryId && !entry.db.nodes[activeEntryId]) activeEntryId = findFirstEntry(entry.db);
      set({ db: safeClone(entry.db), undoStack: stack, redoStack, undoTag: null, undoTime: 0, activeEntryId });
      schedulePersist(get, set as (p: Partial<AppState>) => void);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ink-undoredo'));
      get().flash(`已撤销：${entry.label}`);
    },

    redo: () => {
      const s = get();
      if (!s.redoStack.length) return;
      const stack = s.redoStack.slice();
      const entry = stack.pop()!;
      const undoStack = s.undoStack.concat({ db: safeClone(s.db), label: entry.label }).slice(-HISTORY_LIMIT);
      let activeEntryId = s.activeEntryId;
      if (activeEntryId && !entry.db.nodes[activeEntryId]) activeEntryId = findFirstEntry(entry.db);
      set({ db: safeClone(entry.db), undoStack, redoStack: stack, undoTag: null, undoTime: 0, activeEntryId });
      schedulePersist(get, set as (p: Partial<AppState>) => void);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ink-undoredo'));
      get().flash(`已重做：${entry.label}`);
    },

    flash: (msg) => {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ink-toast', { detail: msg }));
    },
  };
});

export function findFirstEntry(db: DB): ID | null {
  const walk = (ids: ID[]): ID | null => {
    for (const id of ids) {
      const n = db.nodes[id];
      if (!n) continue;
      if (n.kind === 'entry') return id;
      const r = walk((n as Folder).children);
      if (r) return r;
    }
    return null;
  };
  return walk(db.rootIds);
}

/** 按「进入网站时」偏好决定加载后打开哪一篇：
 *  - 开始界面：返回 null（工作区留白）
 *  - 保留上次：优先恢复上次打开的篇（lastEntryId，需仍存在），否则第一篇
 *  所有进入/刷新/切账号路径统一走这里，保证偏好真正生效。 */
function resolveStartEntry(db: DB): ID | null {
  const startPref = (typeof localStorage !== 'undefined' ? localStorage.getItem('inkworld:startPref') : null) || 'last';
  if (startPref === 'start') return null;
  const last = db.lastEntryId;
  if (last && db.nodes[last] && db.nodes[last].kind === 'entry') return last;
  return findFirstEntry(db);
}

/** 提取纯文本摘要 */
export function extractSummary(doc: unknown, limit = 90): string {
  const texts: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    const node = n as Record<string, unknown>;
    if (node.type === 'text' && typeof node.text === 'string') texts.push(node.text);
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  walk(doc);
  const s = texts.join(' ').replace(/\s+/g, ' ').trim();
  return s.length > limit ? s.slice(0, limit) + '…' : s;
}

function firstImageSrc(doc: unknown): string | undefined {
  let found: string | undefined;
  const walk = (n: unknown) => {
    if (found || !n || typeof n !== 'object') return;
    const node = n as Record<string, unknown>;
    if (node.type === 'image') {
      const src = (node.attrs as Record<string, unknown> | undefined)?.src;
      if (typeof src === 'string') found = src;
    }
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  walk(doc);
  return found;
}

/** 收集某个节点（含子树）下的所有篇 */
export function collectEntries(db: DB, rootId: ID | null): Entry[] {
  const out: Entry[] = [];
  const walk = (ids: ID[]) => {
    ids.forEach((id) => {
      const n = db.nodes[id];
      if (!n) return;
      if (n.kind === 'entry') out.push(n);
      else walk(n.children);
    });
  };
  if (rootId === null) walk(db.rootIds);
  else {
    const n = db.nodes[rootId];
    if (!n) return out;
    if (n.kind === 'entry') out.push(n);
    else walk(n.children);
  }
  return out;
}

export function allEntries(db: DB): Entry[] {
  return Object.values(db.nodes).filter((n): n is Entry => n.kind === 'entry');
}

export function pathOf(db: DB, id: ID): TreeNode[] {
  const out: TreeNode[] = [];
  let cur: TreeNode | undefined = db.nodes[id];
  while (cur) {
    out.unshift(cur);
    cur = cur.parentId ? db.nodes[cur.parentId] : undefined;
  }
  return out;
}
