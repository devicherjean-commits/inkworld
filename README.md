# 墨界 InkWorld

OC（原创角色）创作者的云端知识库。富文本笔记 + 文件夹组织 + 人物关系网可视化 + 多线时间轴 + 全局搜索，支持公网分享链接与多端账号云同步。

## 特性

- **富文本编辑器**：基于 Tiptap 3，支持斜杠命令、标题/列表/引用、文字颜色字号、图片插入、对齐
- **内容组织**：文件夹树（emoji 图标、拖拽排序）、全局搜索、暗夜模式
- **可视化**：人物关系网（Graph View）、多线时间轴（Timeline View）
- **分享与导出**：一键生成公开分享链接（可设密码/过期），导出 HTML / PNG / JSON
- **多端同步**：账号制，数据存服务器，任何设备登录同一账号看到同一份数据
- **两种模式**：
  - 本地模式（localhost）：数据存浏览器，无需服务器，开箱即用
  - 云端模式（域名/IP 访问自动启用）：数据存服务器 `/api/*`
- **管理后台**：注册开关、用户管理、通知公告、系统设置、实时负载监控

## 技术栈

| 层 | 技术 |
|----|------|
| 前端 | React 19 + TypeScript + Vite + Tiptap 3 + Zustand 5 |
| 后端 | Node.js + Express（默认端口 4000） |
| 数据 | JSON 文件存储（每账号一份 `db/<用户ID>.json`），无数据库依赖 |

## 目录结构

```
inkworld/
├── web/                  # 前端源码
│   ├── src/              # 组件 / 编辑器 / 面板 / 数据层（见 web/README.md）
│   ├── public/           # 静态资源
│   └── package.json
├── server/               # 后端（Express + multer）
│   ├── server.js         # 全部 API 与中间件
│   └── package.json
└── DEPLOY.md             # 生产部署教程（Nginx 反代 + HTTPS）
```

## 快速开始

### 前端开发

```bash
cd web
pnpm install
pnpm dev        # http://localhost:5173，自动进入「本地模式」
```

构建：

```bash
pnpm build      # 产出 dist/
```

### 后端（云端模式需要）

```bash
cd server
npm install
node server.js  # 默认 4000 端口，可 PORT=4000 指定
```

## 部署

生产部署（Nginx 反代 + Let's Encrypt 免费 HTTPS）见 [DEPLOY.md](DEPLOY.md)。

## 安全

- 密码以 **salt + SHA-256 哈希** 存储，不存明文
- 注册防滥用：每 IP 每小时最多尝试 10 次、每天最多成功 3 个账号；可切换邀请码模式或关闭注册
- 登录防爆破：同 IP 连续输错密码 5 次锁定 15 分钟
- 接口限流：上传/创建分享均有频率限制
- 管理员密码不硬编码：优先读取 `ADMIN_PASSWORD` 环境变量，否则随机生成并持久化到 `server/data/admin.json`

## License

[MIT](LICENSE)
