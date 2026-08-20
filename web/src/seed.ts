/** 演示数据：墨界 · 上手指南（全面讲解各项功能，替代预设世界观文档） */
import { type DB, DEFAULT_PAGE_STYLE, type Entry, type Folder, type ID, type PageStyle, type TreeNode } from './types';

const t = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: 'paragraph', content: content.length ? content : undefined });
const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const quote = (text: string) => ({ type: 'blockquote', content: [p(t(text))] });
const bullets = (items: Array<string | ReturnType<typeof t>>) => ({
  type: 'bulletList',
  content: items.map((i) => ({
    type: 'listItem',
    content: [typeof i === 'string' ? p(t(i)) : p(i)],
  })),
});
const bold = (text: string) => t(text, [{ type: 'bold' }]);
const mark = (text: string) => t(text, [{ type: 'highlight' }]);
const ilink = (text: string, entryId: string) => t(text, [{ type: 'entryLink', attrs: { entryId } }]);
const img = (src: string, alt: string, float: 'none' | 'left' | 'right' = 'none', width = 100) => ({
  type: 'image',
  attrs: { src, alt, float, width, caption: alt },
});

/** 内置插画：纯 SVG data URL，零网络依赖，同时演示图文环绕 */
function svgArt(kind: 'brand' | 'layout'): string {
  const arts: Record<string, string> = {
    brand: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
      <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#FBF7EF"/><stop offset="1" stop-color="#F3E9D6"/></linearGradient>
        <radialGradient id="ink" cx="0.5" cy="0.4" r="0.6">
        <stop offset="0" stop-color="#4A5A63"/><stop offset="1" stop-color="#22303A"/></radialGradient></defs>
      <rect width="400" height="400" fill="url(#bg)"/>
      <path d="M200 40c64 48 96 96 96 160 0 64-40 112-96 112s-96-48-96-112c0-64 32-112 96-160z" fill="url(#ink)"/>
      <path d="M200 40c64 48 96 96 96 160 0 64-40 112-96 112" fill="none" stroke="#F7F1E6" stroke-width="5" stroke-linecap="round" opacity="0.9"/>
      <circle cx="200" cy="320" r="16" fill="#F7F1E6" opacity="0.95"/>
      <path d="M158 356h84" stroke="#F7F1E6" stroke-width="6" stroke-linecap="round" opacity="0.8"/>
      <text x="200" y="120" text-anchor="middle" font-size="22" fill="#F7F1E6" font-family="serif" opacity="0.55">墨</text>
    </svg>`,
    layout: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
      <rect width="640" height="400" fill="#F7F3EB"/>
      <rect x="16" y="16" width="608" height="368" rx="10" fill="#FFFFFF" stroke="#E3DACB" stroke-width="2"/>
      <rect x="16" y="16" width="608" height="34" rx="10" fill="#F3EDE2"/>
      <circle cx="38" cy="33" r="6" fill="#C08B84"/><circle cx="60" cy="33" r="6" fill="#D8B98A"/><circle cx="82" cy="33" r="6" fill="#9AAE9B"/>
      <rect x="28" y="66" width="150" height="302" rx="8" fill="#FBF8F2" stroke="#EEE5D6" stroke-width="1.5"/>
      <rect x="42" y="82" width="120" height="10" rx="5" fill="#D9CFBE"/>
      <rect x="54" y="104" width="96" height="9" rx="4.5" fill="#E8DFCE"/>
      <rect x="54" y="122" width="96" height="9" rx="4.5" fill="#E8DFCE"/>
      <rect x="42" y="148" width="120" height="10" rx="5" fill="#D9CFBE"/>
      <rect x="54" y="170" width="96" height="9" rx="4.5" fill="#E8DFCE"/>
      <rect x="54" y="188" width="96" height="9" rx="4.5" fill="#E8DFCE"/>
      <rect x="192" y="66" width="420" height="302" rx="8" fill="#FFFFFF"/>
      <rect x="212" y="86" width="200" height="16" rx="8" fill="#CFC4B0"/>
      <rect x="212" y="112" width="380" height="8" rx="4" fill="#E6DCCB"/>
      <rect x="212" y="130" width="350" height="8" rx="4" fill="#E6DCCB"/>
      <rect x="212" y="148" width="370" height="8" rx="4" fill="#E6DCCB"/>
      <rect x="212" y="176" width="90" height="90" rx="6" fill="#F3E9D6"/>
      <path d="M232 216l34 44 22-28 30 38v-74h-86z" fill="#C9B79C"/>
      <rect x="212" y="280" width="380" height="8" rx="4" fill="#E6DCCB"/>
      <rect x="212" y="298" width="340" height="8" rx="4" fill="#E6DCCB"/>
      <text x="196" y="352" font-size="14" fill="#9A9284" font-family="serif">左：目录树 · 中：无限图文画布 · 右：样式 / 分享面板</text>
    </svg>`,
  };
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(arts[kind].replace(/\s{2,}/g, ' '));
}

export function seedDB(): DB {
  const nodes: Record<ID, TreeNode> = {};
  const rootIds: ID[] = [];

  const folder = (id: ID, name: string, parentId: ID | null, icon?: string): Folder => {
    const f: Folder = {
      id,
      kind: 'folder',
      name,
      parentId,
      children: [],
      collapsed: false,
      icon,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    nodes[id] = f;
    if (parentId) (nodes[parentId] as Folder).children.push(id);
    else rootIds.push(id);
    return f;
  };

  const entry = (id: ID, title: string, parentId: ID | null, content: unknown[], style?: Partial<PageStyle>, tags: string[] = [], icon?: string, createdDaysAgo = 0): Entry => {
    const created = Date.now() - createdDaysAgo * 86400e3;
    const e: Entry = {
      id,
      kind: 'entry',
      title,
      parentId,
      content: { type: 'doc', content },
      tags,
      summary: '',
      icon,
      style: { ...DEFAULT_PAGE_STYLE, ...style },
      createdAt: created,
      updatedAt: created + 3600e3,
    };
    nodes[id] = e;
    if (parentId) (nodes[parentId] as Folder).children.push(id);
    else rootIds.push(id);
    return e;
  };

  // —— 指南目录
  folder('g_guide', '墨界 · 上手指南', null, '📖');
  folder('f_quick', '快速上手', 'g_guide', '🚀');
  folder('f_write', '写作与排版', 'g_guide', '✍️');
  folder('f_org', '组织与检索', 'g_guide', '🗂️');
  folder('f_visual', '可视化', 'g_guide', '🕸️');
  folder('f_share', '分享与导出', 'g_guide', '🔗');
  folder('f_acct', '账号与备份', 'g_guide', '🔐');
  folder('f_faq', '常见问题', 'g_guide', '💡');

  // —— 快速上手
  entry(
    'e_welcome',
    '欢迎来到墨界',
    'f_quick',
    [
      h(1, '欢迎来到墨界 InkWorld'),
      img(svgArt('brand'), '墨界 · 墨滴标志', 'right', 34),
      p(t('墨界是'), bold('面向 OC 创作者与世界观构建者的知识库'),
        t('。它比笔记软件更轻、比办公套件更专注：'), mark('无广告、无社交、纯创作'),
        t('。你用文件夹组织设定，用图文混排书写，用关系网与时间轴把世界可视化。')),
      h(2, '它能做什么'),
      bullets([
        '无限滚动的图文混排画布，写设定、写故事、放立绘与地图',
        '多级嵌套文件夹，像搭个人 Wiki 一样组织你的世界',
        '内部链接、全局搜索、标签，让设定之间互相引用、随时找到',
        '人物关系网与多线并行时间轴，把复杂设定画出来',
        '一键生成只读分享链接，导出 HTML / JSON / PNG',
      ]),
      p(t('本指南就是墨界自带的「说明书」，由左侧目录逐篇讲解。当你熟悉后，可以把这份指南整个删掉，从空白世界开始。')),
      h(2, '第一眼看到什么，可以选'),
      p(t('点右上角头像 → '), bold('设置'), t(' → 「进入网站时」，你可以选择：'), bold('开始界面'),
        t('（右侧工作区留白，等你新建或打开一篇）；或 '), bold('上次打开的篇'),
        t('（每次进入自动恢复你上次看的那一篇）。切换后立即生效。')),
      quote('「像搭个人 Wiki 一样构建你的世界。」'),
    ],
    { background: '#FBF7EF', fontFamily: 'serif-cn' },
    ['指南', '总览'],
    '👋',
    21,
  );

  entry(
    'e_first',
    '三分钟上手',
    'f_quick',
    [
      h(1, '三分钟上手'),
      h(2, '第一步：建世界'),
      p(t('在左侧栏点「新建篇」，会先让你选 '), bold('导向'),
        t('：'), bold('文字导向'), t(' 偏经典纸感排版，适合设定与长文；'), bold('图片导向'),
        t(' 幅面更宽、图片更大更立体，适合以插画 / 截图为主的篇。选中文件夹右键也能「在此新建篇」。名称前的 '), bold('emoji'),
        t(' 可以右键该节点选择「设置图标」自定义。')),
      h(2, '第二步：写与连'),
      p(t('在编辑区输入 '), mark('/'), t(' 唤起斜杠命令插入标题、列表、图片；选中文字后弹出的气泡工具栏可加粗、高亮、'),
        ilink('内部链接', 'e_link'),
        t('、甚至单独改 '), ilink('字体字号颜色', 'e_format'), t('。')),
      h(2, '第三步：可视化与分享'),
      p(t('顶部「关系网」「时间轴」把你的设定变成图；「分享与导出」一键发给朋友。')),
      h(2, '接下来读什么'),
      bullets([
        ilink('富文本编辑器', 'e_editor'),
        ilink('内部链接', 'e_link'),
        ilink('人物关系网', 'e_graph'),
        ilink('多线时间轴', 'e_timeline'),
        ilink('账号与数据', 'e_account'),
      ]),
      h(2, '📱 手机端'),
      p(t('用手机浏览器打开墨界，三个页面会自动切换成'), bold('更符合手机直觉'),
        t('的版本（桌面端不受影响）：')),
      bullets([
        '正文 = 便签列表：只显示标题，点进一篇才看到详情；底部栏「正文」随时可返回列表',
        '档案 = OC 档案：点「＋ 添加 OC」创建角色（头像、姓名、性别、年龄、标签，姓名必填），再点「添加关系」选择两人之间的关系，最后切到「图谱」一键自动生成可视化关系网',
        '时间轴 = 四层卡片：第一行世界观名 / 第二行时间刻度 / 第三行时代色块 / 第四行事件列表；「＋ 时代」选颜色与时间范围（就是一个带时间范围的时间线，与电脑端同步），「＋ 事件」填名称与详情',
        '底部栏四格：正文｜档案｜时间轴｜我的；「我的」收纳搜索、样式、分享、设置与账号',
      ]),
    ],
    { background: '#FFFFFF' },
    ['指南', '新手'],
    '⚡',
    20,
  );

  // —— 写作与排版
  entry(
    'e_editor',
    '富文本编辑器',
    'f_write',
    [
      h(1, '富文本编辑器'),
      img(svgArt('layout'), '墨界工作台布局示意', 'none', 100),
      p(t('墨界的编辑区是一块'), bold('无限滚动的图文画布'),
        t('——没有页宽限制，文字与图片自由混排。图片支持左/右环绕、独立成行，拖动右下角手柄可调宽度，双击可放大预览。')),
      h(2, '常用操作'),
      bullets([
        '输入 / 唤起斜杠命令：标题、无序列表、有序列表、引用、分割线、行内代码、图片',
        '选中文字弹出气泡菜单：加粗 / 斜体 / 下划线 / 删除线 / 高亮 / 对齐',
        '选中文字可设置内部链接、插入图片',
        '标题最多三级，回车自动延续段落',
      ]),
      p(t('试试把光标放在下一行，输入 '), mark('/'), t(' 看看会弹出什么。')),
      quote('写作的每一处细节，都不该被工具打断。'),
    ],
    { background: '#FFFFFF', fontFamily: 'serif-cn' },
    ['编辑器', '指南'],
    '🖋️',
    18,
  );

  entry(
    'e_format',
    '局部文字格式',
    'f_write',
    [
      h(1, '局部文字格式：字体 · 字号 · 颜色'),
      p(
        t('整篇的底色、默认字体可以在右侧「页面样式」面板统一调整；而当你只想强调某几个字时，选中它们，气泡菜单第二行就是'),
        bold('局部格式'),
        t('：'),
      ),
      bullets([
        '字体：宋体 / 黑体 / 楷体 / 等宽',
        '字号：12px 到 36px',
        '颜色：一组莫兰迪色板，点击即生效',
        '再次选中即可取消或更换',
      ]),
      p(t('例如：'), mark('这句是高亮'), t('，'), t('这句是'), bold('加粗'), t('，'), t('下面这行用'), bold('等宽字体'), t('展示：')),
      p(t('const world = { name: "墨界" };'), [{ type: 'textStyle', attrs: { fontFamily: 'ui-monospace,"SFMono-Regular",Menlo,monospace' } }, { type: 'code' }]),
      h(2, '局部 vs 整篇'),
      p(t('局部格式只作用于选中的文字，优先级高于整篇样式；整篇样式作为默认基调。两者互不干扰。')),
    ],
    { background: '#FBF7EF' },
    ['格式', '指南'],
    '🎨',
    16,
  );

  entry(
    'e_list',
    '列表与「点」样式',
    'f_write',
    [
      h(1, '列表与「点」样式'),
      p(t('用无序列表把要点排得条理清晰。选中一个无序列表后，气泡菜单会出现'), bold('点的样式'),
        t('切换：圆点、空心圆、方块、横线、星标、符号。')),
      h(2, '示例：同一段内容的不同「点」'),
      bullets(['圆点 · 默认', '空心圆 · 轻柔', '方块 · 硬朗', '横线 · 简洁', '星标 · 强调', '符号 · 装饰']),
      p(t('你正看着的这个列表，就可以现场切换样式试试。')),
      h(2, '有序列表'),
      p(t('按顺序编号的内容用有序列表（斜杠命令 /1.），同样支持缩进层级。')),
    ],
    { background: '#FFFFFF' },
    ['列表', '指南'],
    '📋',
    15,
  );

  entry(
    'e_time',
    '自动记录时间',
    'f_write',
    [
      h(1, '自动记录时间'),
      p(t('每一「篇」都会自动记录两个时间：')),
      bullets([
        '创建于：这篇第一次落笔的时间',
        '最近编辑：最后一次修改的时间',
      ]),
      p(t('时间显示在标题下方，无需手动填写，随写随记。翻看旧设定时，一眼就知道它「新鲜」还是「陈年」。')),
      p(t('你正在看的这篇创建于 21 天前——看，标题下方的记录是真实的。')),
    ],
    { background: '#FAF6EF' },
    ['时间', '指南'],
    '🕐',
    14,
  );

  entry(
    'e_style',
    '页面样式与模板',
    'f_write',
    [
      h(1, '页面样式与模板'),
      p(t('顶部工具栏的「页面样式」面板，可调整当前篇的：')),
      bullets(['页面底色（莫兰迪色板）', '正文字体、字号、行距、段落间距', '正文最大宽度', '图片圆角与阴影', '文字颜色']),
      h(2, '风格模板库'),
      p(t('面板顶部是一排模板卡片：默认 / 信笺 / 羊皮卷 / 暗夜 / 杂志。点一下整篇风格立刻切换，底部有「应用到全部篇」。')),
      p(t('给「世界总纲」用羊皮卷、给「日记体」用信笺、给「设定表」用杂志——让每一类内容都有自己的气质。')),
    ],
    { background: '#F3E9D6', fontFamily: 'serif-cn' },
    ['样式', '模板', '指南'],
    '🖌️',
    12,
  );

  // —— 组织与检索
  entry(
    'e_folder',
    '文件夹与层级',
    'f_org',
    [
      h(1, '文件夹与层级'),
      p(t('文件夹支持'), bold('无限嵌套'),
        t('：世界 → 地理 / 种族 / 人物 → 细分卷宗。拖拽节点可移动到其他文件夹内、前后或作为子级。')),
      h(2, 'emoji 图标'),
      p(t('每个文件夹与篇的名称前都可以放一个 emoji 图标。右键节点 → 「设置图标」，从常用符号里挑一个：')),
      bullets(['🗂️ 文件夹', '📜 世界设定', '👤 人物卷宗', '🗺️ 地理', '⚔️ 故事', '💡 灵感']),
      p(t('图标只改变树上的显示，不影响内容。整棵目录树一目了然。')),
    ],
    { background: '#FFFFFF' },
    ['文件夹', '指南'],
    '🗂️',
    11,
  );

  entry(
    'e_link',
    '内部链接',
    'f_org',
    [
      h(1, '内部链接'),
      p(t('选中文字，点气泡菜单的链接图标，从树里挑一篇目标，文字就变成了可点击的'), bold('内部链接'),
        t('。点击跳转、悬停显示摘要卡片，就像个人 Wiki 的双链。')),
      p(t('示例：这篇指南里已经用到了内部链接——试试点击下面这些词：')),
      bullets([
        ilink('富文本编辑器', 'e_editor'),
        ilink('人物关系网', 'e_graph'),
        ilink('多线时间轴', 'e_timeline'),
        ilink('分享与导出', 'e_share'),
      ]),
      p(t('链接会随篇名变化保持稳定；删除目标篇时，引用它的链接会自动清理。')),
    ],
    { background: '#EFF3F6' },
    ['链接', '双链', '指南'],
    '🔗',
    9,
  );

  entry(
    'e_search',
    '全局搜索与标签',
    'f_org',
    [
      h(1, '全局搜索与标签'),
      p(t('按 '), mark('⌘K / Ctrl+K'), t(' 唤起全局搜索，跨全部「篇」检索标题、标签与正文，结果按相关度排序、显示所在路径。')),
      p(t('每篇可以打标签（标题下方的「标签」按钮），标签也会被搜索命中，并显示在结果卡片上。')),
      h(2, '试试'),
      p(t('按 '), mark('⌘K'), t('，输入「时间」或「导出」，看结果如何跨篇命中。')),
    ],
    { background: '#FAF6EF' },
    ['搜索', '标签', '指南'],
    '🔍',
    8,
  );

  // —— 可视化
  entry(
    'e_graph',
    '人物关系网',
    'f_visual',
    [
      h(1, '人物关系网'),
      p(t('把人物之间的纠葛画成图：亲人、敌对、暧昧、盟友、自定义，每条线带说明文字。')),
      h(2, '操作'),
      bullets([
        '拖拽节点自由排版；滚轮缩放、拖空白平移',
        '点工具栏「连线」后，先点起点再点终点创建关系',
        '双击一条线可编辑关系类型与说明',
        '「从篇拉入」把已有篇变成节点，一个节点可对应一篇',
        '选中节点后点「样式」：可自定义背景色、文字字体/字号、边框样式/颜色/宽度',
        '选中关系网标题即可「重命名关系网」',
      ]),
      p(t('切换到顶部「关系网」视图，查看自带示例——这张图演示了墨界各功能之间的支撑关系。')),
      h(2, '📱 手机端'),
      p(t('手机端的关系网叫'), bold('「档案」'),
        t('（底部栏第二个），默认是「档案 / 图谱」两个视图：'), bold('档案视图'),
        t(' 里点「＋ 添加 OC」创建角色——可上传头像、填姓名（必填）/性别/年龄/标签/性格；再点「＋ 添加关系」选两个 OC 与关系类型；填完后切到 '),
        bold('图谱视图'),
        t(' 一键按环形布局生成可视化关系网。电脑端工具栏也新增了「创建 OC」，两端数据完全同步。')),
    ],
    { background: '#FFFFFF' },
    ['关系网', '图谱', '指南'],
    '🕸️',
    6,
  );

  entry(
    'e_timeline',
    '多线时间轴',
    'f_visual',
    [
      h(1, '多线并行时间轴'),
      p(t('一条轴，多根轨道并行：主线、支线、暗线、世界史……每条线独立走自己的时间刻度。')),
      h(2, '关键能力'),
      bullets([
        '双击轨道空白处添加事件；事件可关联一篇',
        '事件上「从此分支」可长出一根新轨道（假如当时没发生？）',
        '轨道头部的小色块点开可改本线颜色，主线/支线一眼区分',
        '长按轨道头并上下拖动可调整顺序（其分支线会跟着一起移动）；也可用 ▲▼ 微调',
        '缩放刻度、折叠轨道，复杂编年也能理清',
      ]),
      p(t('切换到顶部「时间轴」视图，查看墨界自己的版本之路——主线与「假如」分支并行展示。')),
      h(2, '📱 手机端（分层卡片）'),
      bullets([
        '第一行：世界观名称（点击重命名）',
        '第二行：时间刻度（如「123 年」，刻度文字可点改）',
        '第三行：时代色块——点「＋ 时代」选颜色 + 时间范围（如 2~13 年）+ 时代名（如 aaa 时代）。时代其实就是一条「带时间范围的时间线」，与电脑端左侧轨道列同步，电脑端左侧也会显示每条线的时间范围',
        '第四行：事件列表——点「＋ 事件」填名称 + 详情 + 所属时代/时间线，事件卡会按时间排到对应刻度，同刻度自动堆叠不重叠',
      ]),
      p(t('刻度行 / 时代色块 / 事件在时间上对齐，可横向滚动浏览完整编年。')),
    ],
    { background: '#EFF3F6' },
    ['时间轴', '编年', '指南'],
    '⏳',
    5,
  );

  // —— 分享与导出
  entry(
    'e_share',
    '分享链接',
    'f_share',
    [
      h(1, '分享链接'),
      p(t('右侧「分享与导出」面板，选择范围（单篇或整个文件夹），一键生成'), bold('只读分享链接'),
        t('。朋友打开看到的是干净的内容页，看不到编辑界面。')),
      h(2, '能力'),
      bullets(['可加访问密码', '可设定过期时间', '随时撤销失效', '附带的 OG 预览：发到微信 / QQ 会显示标题、摘要与缩略图']),
      p(t('分享链接是真实公网链接，任何人都可以打开查看。')),
    ],
    { background: '#FBF7EF' },
    ['分享', '指南'],
    '🔗',
    4,
  );

  entry(
    'e_export',
    '导出与打印',
    'f_share',
    [
      h(1, '导出与打印'),
      p(t('同一面板还提供多种导出：')),
      bullets([
        'PNG 长图：整篇渲染成高清图片，适合发朋友圈 / 存档',
        'HTML：自包含网页，图片内联，双击即可打开',
        'JSON：整库数据备份（配合账号备份使用）',
        '浏览器打印：所见即所得',
      ]),
      p(t('导出前记得先保存（左上角「已同步」即已落盘）。')),
    ],
    { background: '#FFFFFF' },
    ['导出', 'PNG', '指南'],
    '📤',
    3,
  );

  // —— 账号与备份
  entry(
    'e_account',
    '账号与数据',
    'f_acct',
    [
      h(1, '账号与数据'),
      p(t('墨界支持创建云端账号：注册后登录，你的全部数据（包括图片）都'), bold('随账号隔离保存'),
        t('在云端服务器——切到另一个账号，看到的是另一套完全独立的世界。')),
      h(2, '当前模式'),
      bullets([
        '游客模式：无需注册即可体验，数据存于当前浏览器',
        '注册账号：数据按账号分桶存储在云端，多账号互不干扰',
        '退出登录后回到游客模式；再次登录自动从云端同步数据',
      ]),
      p(t('点右上角人形图标，可切换账号、导出/导入备份、退出登录。')),
    ],
    { background: '#EFF3F6' },
    ['账号', '登录', '指南'],
    '🔐',
    2,
  );

  entry(
    'e_backup',
    '备份与迁移',
    'f_acct',
    [
      h(1, '备份与迁移'),
      p(t('数据已自动同步到云端，换设备只需登录同一账号即可。如需额外保险，可使用「整库备份」：')),
      bullets([
        '导出备份：下载一份 JSON 文件，包含当前账号的全部设定数据',
        '导入备份：在任意设备登录同一账号后，选择该文件即恢复',
      ]),
      p(t('在右上角账号菜单中操作。建议重要创作定期导出备份。')),
      quote('你的数据已实时保存在墨界云端服务器，登录同一账号即可在任意设备查看同一份世界。'),
    ],
    { background: '#FAF6EF' },
    ['备份', '迁移', '指南'],
    '💾',
    1,
  );

  // —— 常见问题
  entry(
    'e_faq',
    '常见问题',
    'f_faq',
    [
      h(1, '常见问题'),
      h(2, '数据存在哪里？会不会丢？'),
      p(t('数据保存在云端服务器，注册账号后自动同步。建议定期'), ilink('导出备份', 'e_backup'), t('以防万一。')),
      h(2, '注册需要邀请码吗？'),
      p(t('不需要。现在'), bold('开放注册'), t('：填用户名和密码即可直接注册，注册时只需答对一道简单的算术验证码（防止机器人批量注册），同一设备每天最多能注册 3 个账号。')),
      h(2, '为什么换了浏览器/设备看不到我的内容？'),
      p(t('请确认已登录同一账号。登录后数据会自动从云端同步到当前设备。')),
      h(2, '分享链接别人能打开吗？'),
      p(t('可以。分享链接是公网链接，任何人都可以打开查看。')),
      h(2, '怎么删掉这份指南？'),
      p(t('右键根目录「墨界 · 上手指南」→ 删除，然后从空白开始建你的世界。')),
      h(2, '图片有大小限制吗？'),
      p(t('原图直存、不压缩，单张图片最大 5MB。')),
      h(2, '需要手动保存吗？'),
      p(t('不需要。所有修改都会'), bold('自动保存'), t('到云端（顶栏显示「已同步」即已落盘）。如果你想把当前内容立刻保存下来，正文、页面样式、关系网、时间轴等每个可编辑区域旁边都有'), bold('「保存」按钮'), t('，顶栏也有一个全局的，点一下立即保存并提示「已保存」。')),
      h(2, '误操作了能撤销吗？'),
      p(t('可以。顶栏的'), mark('↶ 撤销'), t(' / '), mark('↷ 重做'), t(' 按钮，或快捷键 '), mark('⌘Z / Ctrl+Z'), t(' 撤销、'), mark('⌘⇧Z / Ctrl+Y'), t(' 重做。一次可撤销/重做一整步（如新建、删除、改名、调样式、移动节点/时间线等），连续打字或拖拽会被合并成一步；操作后右下角会冒出小提示说明撤销了什么。注意：在编辑器内打字时用编辑器自带的撤销（⌘Z），全局撤销接管的是其他操作。')),
    ],
    { background: '#F8F0F0', fontFamily: 'sans-cn' },
    ['FAQ', '指南'],
    '💡',
    0,
  );

  const db: DB = {
    version: 1,
    rootIds,
    nodes,
    graphs: {},
    timelines: {},
    shares: {},
    lastEntryId: 'e_welcome',
    pageStyle: { ...DEFAULT_PAGE_STYLE },
  };

  return db;
}
