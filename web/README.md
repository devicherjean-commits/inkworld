# 墨界 InkWorld — 前端

React 19 + TypeScript（strict）+ Vite + Tiptap 3（富文本编辑器）+ Zustand 5（状态管理）。

## 目录

```
src/
├── types.ts            # 数据模型（所有类型的唯一来源）
├── store.ts            # 全局状态：Zustand + 持久化（本地/云端双落盘）
├── seed.ts             # 新用户初始教程「墨界 · 上手指南」
├── main.tsx            # 入口
├── App.tsx             # 路由（#/s/<id> 分享页 / 主工作区）+ 登录门 + 顶栏
├── ShareView.tsx       # 只读分享页
├── styles.css          # 全部样式（莫兰迪设计系统，CSS 变量）
├── components/         # 通用 UI：Sidebar(树/emoji/拖拽) Login GlobalSearch Icon ContextMenu LinkPicker Modal
├── editor/             # Tiptap 相关：EditorPane(主编辑器) extensions(自定义扩展) SlashMenu(斜杠命令)
├── panels/             # 右侧面板：StylePanel GraphView(关系图) TimelineView(时间轴) SharePanel(分享导出)
└── lib/                # 数据/能力层：
    ├── api.ts          # 云端 API（模式判定、token、fetch 封装、图片上传）
    ├── account.ts      # 本地账号（salt+SHA-256 哈希、注册登录）
    ├── assets.ts       # 图片层（本地 IndexedDB / 云端 /uploads）
    ├── exporter.ts     # 导出 HTML / PNG / JSON
    └── render.ts       # Tiptap JSON → HTML（分享页/导出用）
```

## 开发

```bash
pnpm install
pnpm dev        # localhost 自动进入「本地模式」，无需后端
```

## 构建

```bash
pnpm build      # tsc -b && vite build，产出 dist/
pnpm lint       # oxlint
```

## 两种运行模式

- **本地模式**：localhost 访问时自动启用，数据存浏览器（localStorage + IndexedDB）
- **云端模式**：域名/IP 访问时自动启用，数据存服务器 `/api/*`，多端登录同一账号即互通

## 数据安全说明

- 账号密码以 salt + SHA-256 哈希存储，不可逆
- 图片本地模式存 IndexedDB，云端模式上传到服务器 `/uploads`
