# 部署指南

Docker Compose 是推荐路径；裸机脚本面向需要自行管理 Node.js、MySQL 和 PM2 的 macOS/Linux 环境。Windows 推荐 WSL2 或 Docker。

## 1. 部署拓扑与持久化

推荐拓扑：

```text
浏览器 → Nginx（80/443） → 127.0.0.1:5679 后端
                              ├─ MySQL 8.4
                              ├─ data/static（媒体与临时文件）
                              └─ backend/workspace（技能与工作区）
```

Compose 默认包含应用服务 `drama-mill` 和 MySQL 服务 `mysql`。应用以非 root 用户运行，只绑定本机端口。持久化内容：

| 位置 | 内容 | 备份要求 |
|---|---|---|
| `mysql-data` 命名卷 / MySQL 业务库 | 账号、项目、任务、配置、审计、模型目录 | 使用 mysqldump 逻辑备份 |
| `./data` | 图片、视频、音频、上传、合成和临时文件 | 文件归档 |
| `./backend/workspace` | 在线编辑的技能和工作区文件 | 文件归档 |
| 根目录 `.env` / `backend/.env` | 数据库口令和签名密钥 | 单独加密保管，不混入公开备份 |
| `logs/` | 排障日志 | 按需保留，注意脱敏 |

## 2. Docker Compose 部署

前置条件：Docker Engine、Compose v2、Git、OpenSSL，以及足够的磁盘空间。首次构建会安装前端和后端依赖，并下载 FFmpeg 等二进制。

```bash
git clone https://github.com/duducat2026/drama-mill.git
cd drama-mill
bash scripts/init-docker-env.sh
docker compose up -d --build
docker compose logs -f drama-mill
```

初始化脚本拒绝覆盖已有 `.env`，并生成：

- MySQL root 与业务账号口令；
- URL 安全的 `DATABASE_URL`；
- `JWT_SECRET` 与 `MEDIA_SIGNING_SECRET`；
- 当前用户的 `HOST_UID` / `HOST_GID`。

不要在 root 下运行初始化脚本。若必须由其他用户运行容器，应手动调整 `.env` 中的 UID/GID，并确保 `data` 和 `backend/workspace` 可写。

### 使用 GHCR 预构建镜像（免构建）

官方镜像发布在 `ghcr.io/duducat2026/drama-mill`，提供 `linux/amd64` 与 `linux/arm64`，标签与 Git tag 一致（如 `v1.0.0`，稳定版附带 `latest`）：

```bash
docker pull ghcr.io/duducat2026/drama-mill:v1.0.0
echo 'DRAMA_MILL_IMAGE=ghcr.io/duducat2026/drama-mill:v1.0.0' >> .env
docker compose up -d
```

注意：

- 镜像仅含应用，不含数据库；MySQL 仍由 Compose 的 `mysql` 服务或外部实例提供，`.env` 的密钥与 `DATABASE_URL` 要求与源码部署完全相同。
- 本地已存在该镜像时 `docker compose up -d` 不会重新构建；未拉取且镜像名不在本地时 Compose 会以该名字本地构建，因此务必先执行 `docker pull`。
- 升级时显式改 `DRAMA_MILL_IMAGE` 为新 tag 并重新 pull，不要依赖 `latest` 滚动；回滚即改回旧 tag。
- 未设置 `DRAMA_MILL_IMAGE` 时仍为默认的本地构建（`drama-mill:local`），两种模式的数据与备份格式互通。

### 验证

```bash
docker compose config --quiet
docker compose ps
curl -fsS http://127.0.0.1:5679/api/v1/health/ready
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5679/
```

就绪响应应包含 `"status":"ready"`。首次启动日志会打印新建账号的一次性口令；管理员用户名为 `drama-mill`。随后在 Web 后台配置 AI 服务，平台启动与 AI Key 配置互不阻塞。

### 更新与回滚

```bash
git pull --ff-only
docker compose up -d --build
docker compose logs --since 5m drama-mill
```

更新前先备份数据库和文件。回滚时在干净发布目录检出上一个已验证 tag，复用原 `.env`、`./data`、`./backend/workspace` 和 `mysql-data` 卷后重新构建。不要为了回滚执行 `docker compose down -v`，那会删除数据库卷。

## 3. Docker 备份与恢复

Docker 运行镜像不包含 MySQL 客户端，因此数据库备份在 `mysql` 服务内执行，文件备份在宿主执行。为获得数据库与文件的一致性，先停止应用写入。

```bash
BACKUP_DIR="$HOME/drama-mill-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

docker compose stop drama-mill
docker compose exec -T mysql sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction "$MYSQL_DATABASE"' \
  > "$BACKUP_DIR/database.sql"
tar -czf "$BACKUP_DIR/files.tar.gz" data backend/workspace
docker compose start drama-mill
```

备份含敏感数据，目录权限应限制为运维账号可读，并加密传输与保存。恢复前再次备份当前状态，且不要将备份写入仓库：

```bash
docker compose stop drama-mill
docker compose exec -T mysql sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$MYSQL_DATABASE"' \
  < "$BACKUP_DIR/database.sql"
tar -xzf "$BACKUP_DIR/files.tar.gz" -C .
docker compose start drama-mill
```

文件解包会覆盖同名路径，但不会自动删除备份中不存在的旧文件。生产回滚应使用干净目录、快照或经过演练的替换流程，避免残留文件与新数据库不一致。恢复后检查 readiness、首页、登录、官方资产、模型目录和私有媒体访问。

## 4. 裸机部署

### 4.1 前置条件

- Node.js `>=22.13.0`、npm `>=10`。
- MySQL 8.4，业务库使用 `utf8mb4`。
- 业务账号具备目标库的建表、迁移和读写权限。
- PM2、curl、tar、mysqldump、mysql 客户端。
- 普通用户对项目目录有写权限。

由 DBA 预先创建数据库与最小必要业务账号，不要把 root 凭据写入应用配置。然后：

```bash
cp backend/.env.example backend/.env
# 编辑 backend/.env：数据库、JWT_SECRET、PUBLIC_BASE_URL、CORS_ORIGINS
npm i -g pm2
npm run db:check
npm run deploy -- --wait-seconds 300
```

`deploy.sh` 会严格校验 Node/npm 版本，执行 `npm ci`，生成前端静态产物，检查数据库，启动 PM2，并等待 `/api/v1/health/ready`。`npm ci` 失败时不会回退到 `npm install`。

常用局部命令：

```bash
npm run deploy:backend
npm run deploy:frontend
npm run build                 # 仅安装前端依赖并生成产物
npm run deploy -- --restart   # 不安装依赖，仅重启并等待就绪
npm run logs
```

PM2 为 fork 单实例。应用含内存任务队列，不能改成 cluster。系统时区默认不修改，PM2 使用 `Asia/Shanghai`；只有显式执行 `npm run deploy -- --set-timezone` 时，脚本才尝试修改 Linux 系统时区。

### 4.2 开发模式

```bash
npm --prefix backend ci
npm --prefix frontend ci
cp backend/.env.example backend/.env
# 配置 backend/.env 后分别启动
npm --prefix backend run dev
npm --prefix frontend run dev
```

前端开发服务默认监听 `3013`，通过 Vite 代理访问后端 `5679`。开发同样需要真实数据库和强 `JWT_SECRET`，不存在零配置启动。

## 5. Nginx 与 HTTPS

应用端口只需绑定 `127.0.0.1`，公网安全组只开放 80/443。仓库模板默认：

- 80 端口处理 ACME 并 301 跳转 HTTPS；
- 登录端点限流；
- SSE 禁用缓冲；
- `/_nuxt/` 回源后端并长缓存，兼容 Docker 与裸机；
- `/static/` 回源后端执行官方白名单或私有媒体签名鉴权；
- `/disk_status` 返回 404；
- 上传上限 100MB，业务端点仍有各自的更小限制。

先签发证书，再渲染配置。以下命令适用于 Debian/RHEL 系 Nginx，路径可按发行版调整：

```bash
sudo env DOMAIN=drama.example.com APP_ROOT="$PWD" BACKEND_PORT=5679 \
  OUTPUT_DIR=/etc/nginx/conf.d WORKSPACES_ENABLED=true PUBLIC_STATIC=false \
  bash scripts/render-nginx-config.sh
sudo nginx -t
sudo systemctl reload nginx
```

证书默认读取 `/etc/letsencrypt/live/<DOMAIN>/fullchain.pem` 和 `privkey.pem`，可通过 `SSL_CERTIFICATE`、`SSL_CERTIFICATE_KEY` 覆盖。渲染脚本不会自动 sudo，也不会修改仓库源文件。

### 私有媒体边界

U8 开启时，私有 `/static/` 直链应返回 404，只有后端签发的 `/api/v1/media/:id/content?token=...` 在签名有效且实时权限通过时可访问。签名默认 300 秒，成员或项目权限变化后立即失效。

`nginx/drama-mill.public-static.conf` 是高风险可选模板：URL 泄露后服务端无法撤销。渲染器只在 `WORKSPACES_ENABLED=false` 且 `PUBLIC_STATIC=true` 时允许启用。多租户、团队工作室或任何含敏感媒体的部署都不要启用。

## 6. 远端裸机发布

远端必须已有 Node、npm、PM2、MySQL、curl、rsync 和 `backend/.env`。发布脚本不会同步真实环境、数据、日志、数据库、备份或 Docker 文件。

```bash
REMOTE_HOST=deploy@example.com \
REMOTE_DIR=/opt/drama-mill \
PUBLIC_URL=https://drama.example.com \
npm run publish
```

`REMOTE_HOST` 必须显式设置，支持 `user@host`、主机名、IP 或括号 IPv6。SSH 必须已配置公钥免密登录。局部发布使用 `npm run publish:backend` 或 `publish:frontend`；支持 `--restart`、`--set-timezone` 和 `--wait-seconds`。

## 7. 裸机备份、恢复与口令重置

先停止应用，避免数据库与文件归档处于不同时间点：

```bash
npm run stop
npm run backup -- --output /secure/drama-mill-backups/20261129
npm run start
```

备份目录包含 `database.sql`、文件归档和 `manifest.json`，数据库与归档均带 SHA256 校验。输出目录不能位于存储或工作区内部，也不能已存在。

恢复：

```bash
npm run stop
npm run restore -- --from /secure/drama-mill-backups/20261129 --yes
npm run start
```

恢复必须显式 `--yes`，支持 `--database-only` 或 `--files-only`。脚本会校验来源、路径、链接、特殊文件和 SHA256；数据库恢复前自动创建快照。成功后会输出恢复前数据库快照和原文件目录路径，确认业务正常后再按运维策略处理。自动回滚失败时会输出 `[CRITICAL]` 和人工修复路径。

### 管理员口令重置

```bash
# 随机生成新口令，并立即使该账号旧 JWT 失效
npm run reset-admin-password

# 指定管理员或从普通文件读取口令
npm run reset-admin-password -- --username admin
npm run reset-admin-password -- --password-file /secure/admin-password.txt
```

口令文件必须是普通文件而非符号链接，建议权限 `600`。新口令为 12–72 字节，不含控制字符。Docker 部署可在容器内直接运行同一 CLI：

```bash
docker compose exec drama-mill \
  ./backend/node_modules/.bin/tsx backend/scripts/reset-admin-password.ts
```

## 8. 常见故障

| 现象 | 排查方向 |
|---|---|
| `[启动预检]` 密钥错误 | 检查空值、`CHANGE_ME`、长度和占位值；重新生成随机密钥 |
| 容器数据库连接失败 | `DATABASE_URL` 必须使用 `mysql:3306`，不能是 localhost |
| `data` 或 workspace 不可写 | 对齐 `HOST_UID/HOST_GID` 与目录属主；不要以 root 运行应用 |
| readiness 超时 | 查看 `docker compose logs drama-mill` 或 `pm2 logs drama-mill`；确认数据库和迁移 |
| 首页 404 | 确认前端 `generate` 完成且产物同步到 `frontend/dist`；Docker 检查镜像构建阶段 |
| AI 测试 404/403 | Base URL 不要填完整端点；检查模型授权和模型标识 |
| 私有媒体 404/403 | 确认 URL 来自后端签名、未过期，且成员和项目权限仍有效 |
| Nginx 静态 404 | 使用渲染脚本；`/_nuxt/` 与私有 `/static/` 均应回源后端 |
| `npm ci` 失败 | 修复 lockfile、Node 版本或二进制下载网络；不要改成 `npm install` |

## 9. 上线前检查

- 使用非 root 应用账号，数据库不暴露公网。
- `.env` 权限为 `600`，未进入 Git、镜像上下文或日志。
- readiness、首页、登录、首次迁移、官方资产和模型目录均通过。
- 私有媒体直链不可读，合法签名可读，Nginx 链路不绕过权限。
- 已实际演练数据库与文件恢复，并验证恢复前快照可用。
- 备份已加密并限制访问，AI Key 与模型配置已按账号隔离。
- 保留回滚 tag、变更记录和运维联系人。
