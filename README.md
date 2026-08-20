# 墨界 InkWorld

OC（原创角色）创作者的离线知识库。纯前端 SPA，打开即用，数据全部存在你的浏览器里，不需要服务器。

富文本笔记 + 文件夹组织 + 人物关系网可视化 + 多线时间轴 + 全局搜索，支持导出 HTML / PNG / JSON / PDF。

## 特性

- **富文本编辑器**：基于 Tiptap 3，支持斜杠命令、标题/列表/引用、文字颜色字号、图片插入、对齐
- **内容组织**：文件夹树（emoji 图标、拖拽排序）、全局搜索、暗夜模式
- **可视化**：人物关系网（Graph View）、多线时间轴（Timeline View）
- **导出**：当前篇导出 HTML / PNG 长图、关系网与时间轴导出 PNG、全部数据导出 JSON 备份、打印 / 存为 PDF
- **完全离线**：数据存 localStorage + IndexedDB，无后端、无账号、无追踪，关闭网页数据仍在本机

## 技术栈

| 层 | 技术 |
|----|------|
| 前端 | React 19 + TypeScript + Vite + Tiptap 3 + Zustand 5 |
| 存储 | localStorage + IndexedDB（浏览器本地，无需服务器） |

## 快速开始

```bash
cd web
pnpm install
pnpm dev        # http://localhost:5173
```

构建静态文件：

```bash
pnpm build      # 产出 web/dist/，用任意静态服务器托管即可
```

## 部署

因为是纯静态页面，托管方式非常灵活：

- 本地直接打开 `web/dist/index.html`（现代浏览器即可，推荐 Chrome / Edge）
- 或用任意静态服务器 / 对象存储托管 `web/dist/`
- 浏览器访问后即进入离线模式，数据存本机

## 隐私

- 不收集任何信息，无登录、无云端上传、无广告
- 数据只存在你的浏览器本地；清除浏览器数据会删除笔记，请定期使用「全部数据导出 JSON」备份

## License

[MIT](LICENSE)
