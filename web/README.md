# 墨界 InkWorld — 前端（离线版）

React 19 + TypeScript（strict）+ Vite + Tiptap 3（富文本编辑器）+ Zustand 5（状态管理）。

纯前端离线应用，数据存浏览器（localStorage + IndexedDB），不需要服务器。

## 目录

```
src/
├── types.ts            # 数据模型（所有类型的唯一来源）
├── store.ts            # 全局状态：Zustand + 持久化（localStorage + IndexedDB）
├── seed.ts             # 首次使用时的教程「墨界 · 上手指南」
├── main.tsx            # 入口
├── App.tsx             # 路由 + 顶栏
├── styles.css          # 全部样式（莫兰迪设计系统，CSS 变量）
├── components/         # 通用 UI：Sidebar(树/emoji/拖拽) Login GlobalSearch Icon ContextMenu LinkPicker Modal
├── editor/             # Tiptap 相关：EditorPane(主编辑器) extensions(自定义扩展) SlashMenu(斜杠命令)
├── panels/             # 右侧面板：StylePanel GraphView(关系图) TimelineView(时间轴) SharePanel(本地导出)
└── lib/                # 数据/能力层：
    ├── api.ts          # 可选云端 API（离线优先，默认不用；需手动配置后端地址才启用）
    ├── account.ts      # 本地账号（salt+SHA-256 哈希、注册登录）
    ├── assets.ts       # 图片层（IndexedDB 存储）
    ├── exporter.ts     # 导出 HTML / PNG / JSON
    └── render.ts       # Tiptap JSON → HTML（导出用）
```

## 开发

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

## 构建

```bash
pnpm build      # tsc -b && vite build，产出 dist/
pnpm lint       # oxlint
```

## 数据说明

- 全部数据存在浏览器本地，无需服务器
- 账号密码以 salt + SHA-256 哈希存储，不可逆
- 图片存 IndexedDB
- 清除浏览器数据会删除笔记，请用「全部数据导出 JSON」定期备份

## 关于可选的云端模式

本项目默认完全离线。`src/lib/api.ts` 保留了可选的云端 API 层：在控制台执行
`localStorage.setItem('inkworld:api', 'https://你的后端/api')` 即可启用，
需要自行实现后端（原项目曾提供 Express 后端，多端互通）。
