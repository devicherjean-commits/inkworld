# 墨界 InkWorld · 开发者代码导航与操作指南

> 给接手维护/修 bug 的开发者或 AI 的快速上手手册。
> 目标：10 分钟内知道「代码在哪、怎么改、改了怎么验证」。

---

## 0. 一分钟总览

- **技术栈**：React 19 + TypeScript（strict）+ Vite 8 + Tiptap 3（富文本编辑器）+ Zustand 5（状态管理）
- **应用类型**：纯前端 SPA，可选配一个 Node 数据后端（多端互通）
- **两种运行模式**（关键概念，见 §2）：
  - **本地模式**：数据存浏览器（localStorage + IndexedDB）——localhost 开发时自动启用
  - **云端模式**：数据存服务器（`/api/*`）——域名/IP 访问时自动启用
- **构建**：`pnpm build` → 产出 `dist/`
- **类型检查**：`pnpm exec tsc -b --force`（严格模式，`verbatimModuleSyntax` 已开启）

---

## 1. 目录结构

```
src/
├── types.ts            # ★ 数据模型（所有类型的唯一来源）
├── store.ts            # ★ 全局状态：Zustand + 持久化（本地/云端双落盘）
├── seed.ts             # 初始演示数据「墨界 · 上手指南」（17 篇功能教程）
├── main.tsx            # 入口
├── App.tsx             # 路由（#/s/<id> 分享页 / 主工作区）+ 登录门 + 顶栏账号菜单
├── ShareView.tsx       # 只读分享页
├── styles.css          # 全部样式（莫兰迪设计系统，CSS 变量）
├── components/         # 通用 UI：Sidebar(树/emoji/拖拽) Login GlobalSearch Icon ContextMenu LinkPicker Modal
├── editor/             # Tiptap 相关：EditorPane(主编辑器) extensions(自定义扩展) SlashMenu(斜杠命令)
├── panels/             # 右侧面板：StylePanel GraphView(关系图) TimelineView(时间轴) SharePanel(分享导出)
└── lib/                # 数据/能力层：
    ├── api.ts          # ★ 云端 API（模式判定、token、fetch 封装、图片上传）
    ├── account.ts      # 本地账号（salt+SHA-256 哈希、注册登录）
    ├── assets.ts       # 图片层（本地 IndexedDB / 云端 /uploads）
    ├── exporter.ts     # 导出 HTML / PNG / JSON
    └── render.ts       # Tiptap JSON → HTML（分享页/导出用）

server/                 # 可选的数据后端（多端互通）
├── server.js           # Express：注册/登录/数据读写/图片上传
└── package.json        # 依赖 express + multer
```

---

## 2. 两种模式是怎么判定的（先看这个，避免困惑）

文件：`src/lib/api.ts`

```ts
export const API_BASE = localStorage['inkworld:api']  // 手动指定后端，如 'http://ip:4000'
  ?? (location.hostname 是 localhost ? null : '');     // 非 localhost → ''(同源 /api)
export const isCloud = API_BASE !== null;
```

- **本地模式**（`isCloud === false`）：数据写 `localStorage['inkworld.db.v1.<accountId>']`，图片写 IndexedDB（库名 `inkworld-assets`）。
- **云端模式**（`isCloud === true`）：所有读写走 `API_BASE + /api/*`，图片上传到 `/uploads`。

修 bug 前先确认你在改的是哪种模式下的行为；绝大多数逻辑两者共用，只有 `store.ts` 的 `schedulePersist`、账号 actions 和 `assets.ts` 的 `putAsset/removeAsset` 有分支。

---

## 3. 数据模型（src/types.ts）

核心接口（改动数据前必读）：

| 类型 | 用途 | 关键字段 |
|------|------|---------|
| `DB` | 整库 | `rootIds: ID[]`、`nodes: Record<ID,TreeNode>`、`graphs`、`timelines`、`shares` |
| `Folder` | 文件夹（可无限嵌套） | `name`、`parentId`、`children: ID[]`、`icon?`(emoji) |
| `Entry` | 一篇（最小单位） | `title`、`content`(Tiptap JSON)、`tags`、`style: PageStyle`、`icon?`、`createdAt/updatedAt` |
| `PageStyle` | 整篇样式 | `background/fontFamily/fontSize/lineHeight/paragraphSpacing/maxWidth/imageRadius/imageShadow/textColor` |
| `GraphNode/GraphEdge` | 关系网 | node: `entryId?/label/x/y/color`；edge: `source/target/type/label` |
| `TimelineBoard/Line/Event` | 时间轴 | `lines[]/events[]`、event: `lineId/at/title/desc/entryId?/branchFrom?` |
| `ShareLink` | 分享 | `targetId/targetKind/password/expiresAt/revoked` |
| `Account` | 本地账号 | `username/salt/hash`（哈希=sha256(salt:password)） |

**新增一个字段的标准流程**（改过 N 次，按这个顺序不会漏）：
1. `types.ts` 加字段
2. `seed.ts` 里给示例数据补上（若需要）
3. `store.ts` 相关 action 里读写它
4. 组件里使用 + `styles.css` 加样式
5. `render.ts` 加导出渲染（若要在分享页/HTML 导出里出现）

---

## 4. 状态管理（src/store.ts）

- `useStore = create<AppState>(...)`，全部数据在 `s.db`
- **所有写操作必须走 `mutate(fn)`**（自动克隆 db → 改 → set → `schedulePersist`）
- `schedulePersist`：防抖 420ms 后落盘（云端 PUT `/api/db`，本地写 localStorage）
- 账号 actions：`registerAccount / loginAccount / logoutAccount / switchAccount(本地) / hydrateCloud(云端启动拉取)`
- 查询 helper：`findFirstEntry(db)`、`allEntries(db)`、`pathOf(db,id)`（面包屑）、`collectEntries(db,folderId)`、`extractSummary(doc)`

**常见需求定位**：
- 改"新建篇/新建文件夹"逻辑 → `createEntry / createFolder`（store.ts）
- 改保存时机/防抖 → `schedulePersist`
- 改切换账号行为 → `switchAccount / logoutAccount`

---

## 5. 编辑器（src/editor/）

- `extensions.tsx` —— 自定义 Tiptap 扩展：
  - `EntryLink`：内部链接 mark（`data-entry` 属性）
  - `FloatImage`：图片节点（浮动/宽度/缩略图工具栏）
  - `TextFormatKit`：字体/字号/颜色（TextStyle+FontFamily+FontSize+Color）
  - `StyledBulletList`：列表"点"样式（`marker` 属性 → `ul[data-marker]`）
  - `wireEntryLinkClick(editor)`：点击内部链接跳转
- `EditorPane.tsx` —— 主编辑器：
  - `useEditor` 配置（扩展列表、onUpdate 保存、onSelectionUpdate 弹气泡）
  - `BubbleMenu`：选中文字弹出的两行工具栏（第一行加粗/链接/图片/对齐，第二行字体/字号/颜色/点样式）
  - `SlashMenu`：`/` 命令面板
  - `MetaRow`：标题下"创建于/最近编辑"时间
- `SlashMenu.tsx`：斜杠命令项 `SLASH_ITEMS`

**改编辑器注意事项**：
- 加新 mark/node：extensions.tsx 定义 → `declare module '@tiptap/core'` 加命令类型 → EditorPane 扩展数组加入 → 气泡菜单/斜杠菜单加入口 → styles.css 加样式
- Tiptap v3 API：`commands.updateAttributes`、`getAttributes` 返回对象

---

## 6. 面板（src/panels/）

| 面板 | 文件 | 要点 |
|------|------|------|
| 页面样式 | `StylePanel.tsx` | 整篇默认样式 + 模板库 `PAGE_TEMPLATES`（types.ts） |
| 关系网 | `GraphView.tsx` | 自绘 SVG（无第三方库）：拖拽/缩放/连线/编辑边 |
| 时间轴 | `TimelineView.tsx` | 多线并行：车道、事件、分支（`addLine(boardId,name,evId)`） |
| 分享导出 | `SharePanel.tsx` | 分享链接（本地模拟）+ 导出 HTML/PNG/JSON/打印 |

---

## 7. 数据/能力层（src/lib/）

- `api.ts`：`api(path, {method, body})` 统一请求（自动带 token、401 自动登出）；`uploadImage(file)`
- `account.ts`：本地账号（`crypto.subtle` SHA-256）；云端账号在后端 server.js 里同款哈希
- `assets.ts`：`putAsset/resolveAsset/removeAsset/hydrateDoc/dehydrateDoc`
  - 本地：IndexedDB，src=`asset:<id>`，渲染时转 objectURL
  - 云端：上传 → src=`/uploads/<uid>/<file>`
- `exporter.ts`：`exportEntryHtml / exportEntryPng / exportJson`（图片内联 dataURL）
- `render.ts`：`renderDocToHtml(doc, db, mapSrc, anchorLinks)` —— 注意它渲染 textStyle mark（字体/字号/颜色）与 `ul[data-marker]`

---

## 8. 云后端（server/server.js）

| 接口 | 说明 |
|------|------|
| `POST /api/register` `{username,password}` | 注册，返回 `{token, db}` |
| `POST /api/login` | 登录，刷新 token，返回 `{token, db}` |
| `GET /api/db` | 拉取整库（Bearer token） |
| `PUT /api/db` | 保存整库快照 |
| `POST /api/upload` | 图片上传（multipart `file`）→ `{src:'/uploads/...'}` |
| `DELETE /api/upload/:name` | 删除图片 |
| `GET /api/health` | 健康检查 |

- 鉴权：`Authorization: Bearer <token>`；token 存 `data/users.json`
- 数据文件：`data/db/<userId>.json`（每账号一份整库）、`data/uploads/<userId>/`
- 启动：`cd server && npm install && PORT=4000 node server.js`

---

## 9. 样式约定（src/styles.css）

- CSS 变量（`:root`）：`--mist-blue/-soft`、`--oat/-soft`、`--sage/-soft`、`--clay`、`--rose`、`--ink/-2/-3`、`--line/-strong`、`--panel/-2`、`--radius*`、`--shadow*`
- 新增样式一律追加到文件末尾，优先复用变量
- 编辑区正文样式作用于 `.ProseMirror` 内；列表点样式 `ul[data-marker='...']`
- 移动端：`@media (max-width:900px)` 侧栏/面板变浮层

---

## 10. 已知的坑（修 bug 先看这里）

1. **`verbatimModuleSyntax`**：类型导入必须写 `import type { X }`，否则 tsc 报错。
2. **React Hooks 顺序**：EditorPane 里 `useEditor` 首次渲染返回 null，**所有 hooks 必须放在 `if (!editor) return null` 之前**（否则 Rules of Hooks 崩溃、白屏）。
3. **Tiptap v3**：`setImage({float})` 不可用，用自定义命令 `setFloatImage`；`StarterKit` 无 `highlight` 选项，用独立 `Highlight` 扩展。
4. **图片 src 三态**：本地=`asset:<id>`、渲染时=objectURL、云端=`/uploads/...`。`hydrateDoc/dehydrateDoc` 只处理本地 asset，云端原样透传。
5. **云端 401**：`api.ts` 检测到 401 会自动清 token/用户并回到登录页——同步失败先查后端 `curl /api/health`。
6. **数据迁移**：旧版无账号数据存在 `inkworld.db.v1`（OLD_STORAGE_KEY），`loadDB` 会自动迁移到游客桶。
7. **分享链接是本地模拟**：`#/s/<id>` 只在同浏览器内可预览；云端模式未实现公网分享（已知限制）。
8. **curl 在沙箱内可能卡**：调试 HTTP 用 `node -e "fetch(...)"` 更稳。

---

## 11. 验证 & 部署命令速查

```bash
# 本地开发（本地模式，无后端）
cd inkworld && pnpm install && pnpm dev --port 5180

# 本地联调云端模式（可选：另开终端起后端）
cd server && npm install && PORT=4000 node server.js
# 浏览器 F12 执行：localStorage.setItem('inkworld:api','http://localhost:4000') 后刷新

# 类型检查（改动后必跑）
pnpm exec tsc -b --force

# 构建
pnpm build

# 后端 API 冒烟
curl http://127.0.0.1:4000/api/health
```

宝塔部署完整步骤见 `DEPLOY-FULL.md`。

---

## 12. 常见修改任务速查（"我想改 X，去哪里"）

| 想改什么 | 去哪里 |
|---------|--------|
| 登录页文案/按钮 | `components/Login.tsx` + `styles.css` 的 `.login-*` |
| 顶栏按钮/标题 | `App.tsx` 顶栏区 |
| 侧栏树/新建/右键菜单/emoji | `components/Sidebar.tsx` |
| 编辑器的按钮/菜单 | `editor/EditorPane.tsx`（BubbleMenu）与 `editor/SlashMenu.tsx` |
| 新增一种"点"样式 | `types.ts` 的 `BULLET_STYLES` + `styles.css` 的 `ul[data-marker]` |
| 新增字号档位 | `types.ts` 的 `SIZE_OPTIONS` |
| 新增模板 | `types.ts` 的 `PAGE_TEMPLATES` |
| 关系图连线类型 | `types.ts` 的 `RELATION_META` |
| 时间轴单位/操作 | `panels/TimelineView.tsx` |
| 导出格式 | `lib/exporter.ts` + `lib/render.ts` |
| 示例/初始内容 | `seed.ts` |
| 图标（SVG 集） | `components/Icon.tsx` 的 `PATHS`（加一行路径即可） |
| 站点 favicon | `public/favicon.svg` |
| 后端接口/存储 | `server/server.js` |
| 同步/落盘逻辑 | `store.ts` 的 `schedulePersist` + `lib/api.ts` |
| 图片存储 | `lib/assets.ts` |
