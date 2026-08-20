/** 墨界 InkWorld —— 核心数据模型 */

export type ID = string;

/** 页面样式：每一「篇」独立可调 */
export interface PageStyle {
  /** 页面底色 */
  background: string;
  /** 正文字体 */
  fontFamily: string;
  /** 正文字号 px */
  fontSize: number;
  /** 行距倍数 */
  lineHeight: number;
  /** 段落间距 px */
  paragraphSpacing: number;
  /** 正文最大宽度 px（0 表示自适应铺满） */
  maxWidth: number;
  /** 图片圆角 px */
  imageRadius: number;
  /** 图片阴影强度 0-3 */
  imageShadow: number;
  /** 文字颜色 */
  textColor: string;
}

export const DEFAULT_PAGE_STYLE: PageStyle = {
  background: '#FFFFFF',
  fontFamily: 'serif-cn',
  fontSize: 16,
  lineHeight: 1.9,
  paragraphSpacing: 12,
  maxWidth: 800,
  imageRadius: 10,
  imageShadow: 1,
  textColor: '#3A3A38',
};

/** 新建「篇」的导向 */
export type EntryTemplate = 'text' | 'image';

/** 图片导向篇的默认页面样式：更宽、图片更大更立体，便于以图为主 */
export const IMAGE_ENTRY_STYLE: PageStyle = {
  ...DEFAULT_PAGE_STYLE,
  maxWidth: 1000,
  imageRadius: 14,
  imageShadow: 2,
  lineHeight: 1.8,
};

/** 页面样式预设模板（风格模板库） */
export interface PageTemplate {
  id: string;
  name: string;
  hint: string;
  /** 卡片预览底色 */
  swatch: string;
  style: PageStyle;
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'default',
    name: '默认',
    hint: '留白纸感',
    swatch: '#FFFFFF',
    style: { ...DEFAULT_PAGE_STYLE },
  },
  {
    id: 'letter',
    name: '信笺',
    hint: '米色手书',
    swatch: '#FBF7EF',
    style: {
      background: '#FBF7EF',
      fontFamily: 'kai-cn',
      fontSize: 16,
      lineHeight: 2.0,
      paragraphSpacing: 14,
      maxWidth: 720,
      imageRadius: 8,
      imageShadow: 1,
      textColor: '#4A4540',
    },
  },
  {
    id: 'parchment',
    name: '羊皮卷',
    hint: '暖褐沉稳',
    swatch: '#F3E9D6',
    style: {
      background: '#F3E9D6',
      fontFamily: 'serif-cn',
      fontSize: 16,
      lineHeight: 1.95,
      paragraphSpacing: 12,
      maxWidth: 760,
      imageRadius: 4,
      imageShadow: 2,
      textColor: '#5A4A38',
    },
  },
  {
    id: 'night',
    name: '暗夜',
    hint: '墨蓝护眼',
    swatch: '#1E2230',
    style: {
      background: '#1E2230',
      fontFamily: 'sans-cn',
      fontSize: 16,
      lineHeight: 1.9,
      paragraphSpacing: 12,
      maxWidth: 800,
      imageRadius: 10,
      imageShadow: 0,
      textColor: '#D8DEE9',
    },
  },
  {
    id: 'magazine',
    name: '杂志',
    hint: '现代疏朗',
    swatch: '#FFFFFF',
    style: {
      background: '#FFFFFF',
      fontFamily: 'serif-cn',
      fontSize: 17,
      lineHeight: 1.7,
      paragraphSpacing: 10,
      maxWidth: 760,
      imageRadius: 0,
      imageShadow: 0,
      textColor: '#2A2A28',
    },
  },
];

/** 文件夹：无限层级嵌套 */
export interface Folder {
  id: ID;
  kind: 'folder';
  name: string;
  parentId: ID | null;
  /** 子节点有序集合（文件夹与篇混排） */
  children: ID[];
  collapsed: boolean;
  icon?: string;
  createdAt: number;
  updatedAt: number;
}

/** 篇：最小创作单位，无限滚动的编辑区 */
export interface Entry {
  id: ID;
  kind: 'entry';
  title: string;
  parentId: ID | null;
  /** Tiptap JSON 文档 */
  content: unknown;
  /** 缩略图（图片资源 id） */
  cover?: ID;
  tags: string[];
  summary: string;
  /** 名称前的 emoji 图标 */
  icon?: string;
  style: PageStyle;
  createdAt: number;
  updatedAt: number;
}

export type TreeNode = Folder | Entry;

/** 关系网节点（= OC 档案） */
export interface GraphNode {
  id: ID;
  /** 关联的「篇」；为空表示纯占位节点 */
  entryId?: ID;
  label: string;
  /** 性格 / 简介 */
  desc?: string;
  /** 头像图片（asset:<id> 或 /uploads/...） */
  avatar?: string;
  /** 标签（多个） */
  tags?: string[];
  /** 性别 */
  gender?: string;
  /** 年龄 */
  age?: string;
  x: number;
  y: number;
  color: string;
  /** 文本框背景色（留空则使用 color） */
  fill?: string;
  /** 文字字体 */
  fontFamily?: string;
  /** 文字字号（px） */
  fontSize?: number;
  /** 文本框边框样式 */
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'none';
  /** 文本框边框颜色 */
  borderColor?: string;
  /** 文本框边框宽度（px） */
  borderWidth?: number;
}

/** 关系网连线 */
export interface GraphEdge {
  id: ID;
  source: ID;
  target: ID;
  label: string;
  /** 关系类型，决定线条样式与颜色 */
  type: RelationType;
  /** 线条样式覆盖（solid/dashed/dotted） */
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  /** 线条颜色覆盖 */
  color?: string;
}

export type RelationType = 'family' | 'hostile' | 'romance' | 'ally' | 'custom';

export const RELATION_META: Record<RelationType, { name: string; color: string; dash: string }> = {
  family: { name: '亲人', color: '#9AAE9B', dash: '' },
  hostile: { name: '敌对', color: '#C08B84', dash: '6 4' },
  romance: { name: '暧昧', color: '#C6A2A6', dash: '2 4' },
  ally: { name: '盟友', color: '#8FA6B8', dash: '' },
  custom: { name: '自定义', color: '#A9A69E', dash: '4 3' },
};

/** 关系图谱（一个工作区可有多张） */
export interface RelationGraph {
  id: ID;
  name: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** 限定范围的文件夹，可空 */
  scopeFolderId?: ID;
  updatedAt: number;
}

/** 时间轴事件 */
export interface TimelineEvent {
  id: ID;
  lineId: ID;
  title: string;
  /** 时间刻度上的数值坐标（抽象刻度，可代表年/日/章），用于沿轴定位 */
  at: number;
  desc: string;
  /** 关联「篇」 */
  entryId?: ID;
  /** 若该事件是某个事件衍生的分支起点 */
  branchFrom?: ID;
  /** 时间显示文字：留空则用 `at + unit`；可自定义为「第三章」「公元前200年」等 */
  timeText?: string;
}

/** 单条时间线（轨道）；时代 = 带时间范围的线（rangeStart/rangeEnd 非空） */
export interface TimelineLine {
  id: ID;
  name: string;
  color: string;
  /** 分支线：由某个事件衍生 */
  branchFromEventId?: ID;
  collapsed: boolean;
  /** 时代起始刻度（含）；设置后该线在手机端/桌面端作为「时代色块」渲染 */
  rangeStart?: number;
  /** 时代结束刻度（含） */
  rangeEnd?: number;
}

/** 时间轴看板 */
export interface TimelineBoard {
  id: ID;
  name: string;
  lines: TimelineLine[];
  events: TimelineEvent[];
  /** 刻度单位名，如「年」「章」 */
  unit: string;
  /** 刻度标签覆盖：键为刻度值(字符串)，值为自定义文字；设置后该刻度显示此文字而非「值+unit」 */
  tickLabels?: Record<string, string>;
  updatedAt: number;
}

/** 分享链接记录 */
export interface ShareLink {
  id: ID;
  /** 目标：篇 / 文件夹 / 关系网 / 时间轴 */
  targetId: ID;
  targetKind: 'entry' | 'folder' | 'graph' | 'timeline';
  title: string;
  createdAt: number;
  revoked: boolean;
  password?: string;
  /** 过期时间戳，0 表示永久 */
  expiresAt: number;
  /** 附带的关系图 / 时间轴 */
  includeGraphId?: ID;
  includeTimelineId?: ID;
  views: number;
}

/** 全量数据库 */
export interface DB {
  version: number;
  rootIds: ID[];
  nodes: Record<ID, TreeNode>;
  graphs: Record<ID, RelationGraph>;
  timelines: Record<ID, TimelineBoard>;
  shares: Record<ID, ShareLink>;
  /** 最近打开的篇 */
  lastEntryId?: ID;
  /** 整本世界观统一的页面样式：正文 / 关系网 / 时间轴 三个页面共用 */
  pageStyle: PageStyle;
}

export const FONT_OPTIONS: { value: string; label: string; css: string }[] = [
  { value: 'serif-cn', label: '思源宋（衬线）', css: '"Songti SC","Source Han Serif SC","Noto Serif CJK SC",serif' },
  { value: 'sans-cn', label: '苹方（黑体）', css: '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif' },
  { value: 'kai-cn', label: '楷体（手书感）', css: '"Kaiti SC",KaiTi,"STKaiti",serif' },
  { value: 'mono', label: '等宽（设定表）', css: 'ui-monospace,"SFMono-Regular",Menlo,monospace' },
];

export function fontCss(value: string): string {
  return FONT_OPTIONS.find((f) => f.value === value)?.css ?? FONT_OPTIONS[0].css;
}

/** 莫兰迪配色预设：页面底色 */
export const BG_PRESETS = [
  { name: '纯白', value: '#FFFFFF' },
  { name: '燕麦', value: '#FAF6EF' },
  { name: '暖米', value: '#F7F1E6' },
  { name: '雾蓝', value: '#EFF3F6' },
  { name: '浅灰绿', value: '#EEF2ED' },
  { name: '藕粉', value: '#F8F0F0' },
  { name: '夜幕', value: '#2C2E31' },
];

/** 账号：纯前端实现，密码以 salt + SHA-256 存储；数据按账号分桶 */
export interface Account {
  id: ID;
  username: string;
  /** 随机盐 */
  salt: string;
  /** salt + 密码 的 SHA-256 十六进制 */
  hash: string;
  createdAt: number;
}

/** 游客账号：未注册即可体验，数据存本地游客桶 */
export const GUEST_ACCOUNT_ID = 'guest';

/** 无序列表的「点」样式（让段落条理更清晰） */
export type BulletStyle = 'disc' | 'circle' | 'square' | 'dash' | 'star' | 'emoji';

export const BULLET_STYLES: { value: BulletStyle; label: string; preview: string }[] = [
  { value: 'disc', label: '圆点', preview: '●' },
  { value: 'circle', label: '空心圆', preview: '○' },
  { value: 'square', label: '方块', preview: '■' },
  { value: 'dash', label: '横线', preview: '—' },
  { value: 'star', label: '星标', preview: '★' },
  { value: 'emoji', label: '符号', preview: '◆' },
];

/** 局部文字可设的字号（px） */
export const SIZE_OPTIONS = [12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36];

/** 局部文字可设的颜色（莫兰迪色板：墨/灰/红/棕/绿/蓝/紫/金） */
export const COLOR_OPTIONS = [
  '#3A3A38', '#7A7A76', '#9C3B3B', '#B5734A', '#3E6B4F', '#3A5A78',
  '#6B4E7A', '#B5892E', '#C08B84', '#8FA6B8', '#9AAE9B', '#2C2E31',
];

