# 墨界 InkWorld · 多端互通部署教程（宝塔面板版）

本包 = 前端（`dist/`）+ 数据后端（`server/`）。部署后：账号、设定数据、图片都存你的服务器，**任何设备登录同一账号即可互通**。

## 0. 前置条件

- 腾讯云轻量服务器已装**宝塔面板**，已登录面板
- 已有一个**域名**并解析到服务器 IP（宝塔里能搜到，例如 `moxie.example.com`）
- 服务器防火墙（腾讯云控制台 + 宝塔面板防火墙）已放行 **80 / 443**

## 1. 上传并解压

1. 打开宝塔面板 →「文件」→ 进 `/www/wwwroot`
2. 上传 `inkworld-full.zip`，右键「解压」→ 得到 `inkworld-full/` 目录，内含 `dist/` 和 `server/`

## 2. 安装后端依赖（两种方式任选）

**方式 A：宝塔 Node 项目（推荐，自带守护）**
1. 宝塔「软件商店」搜索安装 **Node.js 版本管理器**（装 18+ 即可）
2. 宝塔「网站」→「Node 项目」→「添加 Node 项目」：
   - 项目目录：`/www/wwwroot/inkworld-full/server`
   - 启动选项：启动文件 `server.js`，运行目录同上
   - 端口：`4000`（默认），Node 版本选已装的 18+
   - 提交后宝塔会自动 `npm install` 并启动，状态显示「运行中」即可

**方式 B：命令行（SSH）**
```bash
cd /www/wwwroot/inkworld-full/server
npm install
# 安装 PM2 守护进程（宝塔 Node 项目可跳过）
npm install -g pm2
PORT=4000 pm2 start server.js --name inkworld
pm2 save
```

> 验证后端：服务器上执行 `curl http://127.0.0.1:4000/api/health` 应返回 `{"ok":true}`

## 3. 创建前端站点

1. 宝塔「网站」→「添加站点」：填你的域名，根目录选 `/www/wwwroot/inkworld-full/dist`，PHP 版本选「纯静态」
2. 提交后，访问 `http://你的域名` 应先能看到登录页

## 4. 反向代理：把 /api 和 /uploads 转发给后端

1. 站点设置 →「反向代理」→「添加反向代理」：
   - 名称随意，目标 URL：`http://127.0.0.1:4000`
   - 发送域名：`$host`
   - 提交
2. 站点设置 →「配置文件」（修改 nginx 配置），在 `location /` 之外**手动加上**下面两段（保持缩进风格与现有配置一致）：

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}
location /uploads/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
}
```

3. 保存并重载 Nginx（宝塔会自动提示重载）

> 如果第 1 步宝塔反代默认 `location /` 已把全部请求转给后端，请把那一段的 proxy_pass 删除/改为只服务静态（否则前端页面会 404）。最稳的方式是：**先按第 4 步手动写好配置文件**，删除宝塔自动添加的整段反代。

## 5. 开启 HTTPS（免费）

1. 站点设置 →「SSL」→「Let's Encrypt」→ 勾选你的域名 → 申请并开启「强制 HTTPS」
2. 访问 `https://你的域名` 即完成

## 6. 完成 & 验证多端互通

1. 浏览器打开 `https://你的域名` → 进入登录页（**云端模式**，标题下方注明"数据保存在你的服务器"）
2. 注册一个账号 → 自动载入「墨界 · 上手指南」
3. 写两笔、插一张图（图片会上传到服务器 `/uploads`）
4. **换一台设备（手机/另一台电脑）打开同一网址，登录同一账号 → 看到同一份数据** = 多端互通成功

## 常见问题

| 现象 | 原因 & 解决 |
|------|-----------|
| 登录后一直「同步失败」/数据不保存 | 后端没起来或反代没配好：先 `curl http://127.0.0.1:4000/api/health`；检查 nginx `location /api/` 配置 |
| 图片传不上 | 检查 `location /uploads/` 反代；后端 data/uploads 目录可写 |
| 打开还是「本地模式」（登录页有游客按钮） | 用域名/IP（非 localhost）访问即自动云端；若还不对，按 F12 → Console 执行 `localStorage.setItem('inkworld:api','')` 后刷新 |
| 换设备看不到最新内容 | 前端每次编辑后 0.5 秒自动上传整库；确认另一台设备登录的是同一账号 |

## 数据与备份

- 数据文件：`server/data/db/<用户ID>.json`（每账号一份）
- 图片：`server/data/uploads/<用户ID>/`
- 账号：`server/data/users.json`（密码为盐+哈希，不可逆）
- 建议定期备份整个 `server/data/` 目录；也可用站内「导出备份 / 导入备份」
