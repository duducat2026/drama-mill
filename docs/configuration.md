# 配置说明

本文说明 Docker Compose 与裸机部署的环境变量、加载顺序、默认值和密钥轮换影响。模板是生成配置的起点，启动预检 `backend/src/config/runtime-env.ts` 是最终校验入口。

## 1. 配置入口与生效方式

| 部署方式 | 配置文件 | 加载规则 |
|---|---|---|
| Docker Compose | 根目录 `.env` | 由 Compose 读取并显式传入应用容器；Shell 中同名变量优先于 `.env` |
| 裸机 / PM2 | `backend/.env` | 后端通过 dotenv 加载；已有进程环境变量优先 |
| 本地开发 | `backend/.env` | 后端开发命令从 `backend/` 启动并加载本地配置 |

- Docker 模板：[`.env.docker.example`](../.env.docker.example)。
- 裸机模板：[`backend/.env.example`](../backend/.env.example)。
- 不要提交真实 `.env`、口令、API Key、私钥或备份。
- 数据库中的 AI 服务配置、模型目录、用户模型价和提示词覆盖不通过环境变量传入。

修改配置后的生效方式：

```bash
# Docker：重建应用容器以注入新环境
docker compose up -d --force-recreate drama-mill

# 裸机 / PM2
npm run restart
```

仅修改 `.env` 后执行 `docker compose restart` 不会重新注入 Compose 的 environment，应使用上面的 `up -d --force-recreate`。

## 2. 启动必填项

缺少以下配置时，应用会在连接数据库、恢复任务或监听端口之前失败，并输出中文 `[启动预检]` 错误。

| 变量 | 要求 | 说明 |
|---|---|---|
| `DATABASE_URL` 或 `MYSQL_*` | 二选一 | URL 优先；分项方式至少需要用户和密码 |
| `MYSQL_PASSWORD` / URL 中密码 | 至少 12 个字符 | 拒绝空值、公开占位值和控制字符 |
| `JWT_SECRET` | 至少 32 个字符 | 强随机值；不使用公开默认值 |
| `PORT` | `1–65535` 整数 | 默认 `5679` |
| `HOST_UID` / `HOST_GID` | 大于 `0` 的整数 | Compose 必填，禁止应用容器以 root 运行 |
| `MYSQL_ROOT_PASSWORD` | 至少 12 个字符 | 仅 Compose 的 MySQL 服务使用，不传入应用容器 |
| `MYSQL_USER` / `MYSQL_PASSWORD` | Compose 必填 | MySQL 初始化业务账号；应用只使用业务账号 |

应用启动会执行建表、增量迁移和幂等种子，因此业务账号需要具备目标数据库的 DDL、迁移和读写权限。不要把 MySQL root 账号配置给应用。

生成随机密钥：

```bash
openssl rand -hex 32
```

## 3. 数据库连接

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DATABASE_URL` | 无 | `mysql://user:password@host:3306/database` |
| `MYSQL_HOST` | 裸机 `127.0.0.1`；容器 `host.docker.internal` | Compose 必须显式使用 `mysql:3306` |
| `MYSQL_PORT` | `3306` | 数据库服务端口 |
| `MYSQL_USER` | 无 | 无内置默认账号 |
| `MYSQL_PASSWORD` | 无 | 无内置默认口令 |
| `MYSQL_DATABASE` | `drama_mill` | 业务库名 |
| `MYSQL_CONNECTION_LIMIT` | `30` | mysql2 连接池上限 |
| `MYSQL_QUEUE_LIMIT` | `200` | 获取连接的排队上限 |

规则：

1. `DATABASE_URL` 非空时完全优先，分项 `MYSQL_*` 不参与连接解析。
2. URL 中的用户名、密码和库名必须正确进行百分号编码；例如密码中的 `@` 写为 `%40`。
3. 容器内把数据库指向 `localhost`、`127.0.0.1` 或 `::1` 会被拒绝，避免误连容器自身。
4. 裸机连通性检查、运行时连接、备份、恢复和口令重置共用同一解析逻辑。
5. 修改数据库地址后执行 `npm run db:check`；该命令不会执行迁移。

```bash
npm run db:check
# 或
npm --prefix backend run db:check
```

## 4. Compose 专用变量

| 变量 | 模板值 | 说明 |
|---|---|---|
| `HOST_UID` / `HOST_GID` | 当前用户 ID | 应用容器用户；初始化脚本自动生成 |
| `MYSQL_HOST_PORT` | `3307` | MySQL 宿主映射端口，仅绑定 `127.0.0.1` |
| `PORT` | `5679` | 同时用于容器端口、应用监听和健康检查 |
| `TZ` | `Asia/Shanghai` | 容器日志与时间处理时区 |
| `APT_MIRROR` | 空 | 可选 Debian apt 镜像主机 |
| `NPM_REGISTRY` | npm 官方源 | 可选构建期 npm registry |
| `NODE_DISTURL` | Node 官方分发地址 | Node 原生依赖下载地址 |
| `FFMPEG_BINARIES_URL` | 上游发布地址 | ffmpeg-static 二进制下载地址 |

后四项只影响镜像构建。使用镜像源时应同时设置匹配的 `NPM_REGISTRY`、`NODE_DISTURL` 和 `FFMPEG_BINARIES_URL`，不要全局改写用户 npm 配置。

## 5. 认证、访问地址与跨域

| 变量 | 默认值 | 说明 |
|---|---|---|
| `JWT_SECRET` | 无 | JWT 签名密钥，至少 32 个字符 |
| `JWT_TTL` | `7d` | 登录令牌有效期 |
| `PUBLIC_BASE_URL` | Docker 模板为本机地址 | 对外 HTTP(S) 基础地址，不含用户名或密码；上游需要拉取本地参考素材时使用公网地址 |
| `CORS_ORIGINS` | 三个本地来源 | 逗号分隔的完整 HTTP(S) origin；禁止 `*`、路径和尾斜杠 |
| `WORKSPACES_ENABLED` | Docker `true`；裸机代码默认 `false` | 是否启用工作室、项目授权和私有媒体签名 |

轮换 `JWT_SECRET` 会使所有旧 JWT 立即失效，但不会修改数据库中的密码。需要强制全员重新登录时，这是有效手段；修改后应重启所有实例。

`PUBLIC_BASE_URL` 应与用户实际访问的域名和协议一致。经过 Nginx HTTPS 发布时，不要继续填写 `http://127.0.0.1:5679`。

## 6. U7 开放 API

默认关闭。设置 `OPEN_API_ENABLED=true` 后，以下两项均为必填：

| 变量 | 要求 | 用途 |
|---|---|---|
| `OPEN_API_HASH_SECRET` | 至少 32 个字符 | API Key 的 HMAC 哈希与 Playground 预检查签名 |
| `OPEN_CALLBACK_SECRET_KEY` | 至少 32 个字符 | 加密每个 API Key 的回调签名密钥 |
| `OPEN_CALLBACK_ALLOWED_HOSTS` | 逗号分隔主机名 | 不带协议、端口、路径或通配符；使用回调时填写 |
| `OPEN_JOB_SYNC_INTERVAL_MS` | `2000` | 作业同步巡检间隔 |
| `OPEN_CALLBACK_WORKER_INTERVAL_MS` | `5000` | 回调 Worker 巡检间隔 |
| `OPEN_OUTPUT_GRACE_MS` | `600000` | 上游完成后等待产物的宽限期 |

回调主机还必须通过 HTTPS/443 和公网 DNS 校验。密钥轮换影响：

- 轮换 `OPEN_API_HASH_SECRET` 后，数据库中已有 API Key 的哈希无法匹配，必须重新创建并分发 Key。
- 轮换 `OPEN_CALLBACK_SECRET_KEY` 后，已加密保存的回调密钥无法解密，必须重新录入。
- 两项密钥都不应回退到 `JWT_SECRET` 或数据库口令。

## 7. U8 工作室与私有媒体

| 变量 | 要求 | 说明 |
|---|---|---|
| `WORKSPACES_ENABLED=true` | 开启工作室 | JWT 携带工作室上下文，启用成员权限与项目授权 |
| `MEDIA_SIGNING_SECRET` | 至少 32 个字符 | canonical 媒体签名密钥 |
| `WORKSPACE_MEDIA_SECRET` | 已废弃 | 仅在迁移旧部署时作为兼容别名；新部署不要使用 |

私有媒体 URL 使用 `/api/v1/media/:id/content?token=...`，签名有效期默认 300 秒，并在每次读取时复核账号状态、工作室成员版本、项目授权和项目权限版本。

轮换 `MEDIA_SIGNING_SECRET` 会立即令旧媒体签名失效，用户刷新页面后即可获取新 URL。Nginx 默认必须回源后端；只有明确关闭工作室并使用旧单用户链路时，才可评估公开静态直连模板。

## 8. 存储与持久化

| 变量 | 裸机默认值 | Docker 模板值 |
|---|---|---|
| `STORAGE_PATH` | 仓库 `data/static` | `/app/data/static` |
| `ASSET_PATH` | `${STORAGE_PATH}/images` | `/app/data/static/images` |
| `VIDEO_PATH` | `${STORAGE_PATH}/videos` | `/app/data/static/videos` |
| `MERGED_PATH` | `${STORAGE_PATH}/merged` | `/app/data/static/merged` |
| `UPLOAD_PATH` | `${STORAGE_PATH}/uploads` | `/app/data/static/uploads` |
| `AUDIO_PATH` | `${STORAGE_PATH}/audio` | `/app/data/static/audio` |
| `TEMP_PATH` | `${STORAGE_PATH}/temp` | `/app/data/static/temp` |
| `WORKSPACE_PATH` | `backend/workspace` | `/app/backend/workspace` |
| `SUBTITLE_FONTS_DIR` | 自动探测 | `/usr/share/fonts/opentype/noto` |

相对路径以 `backend/` 工作目录为基准解析。启动预检会创建目录并通过临时写入验证权限。外置磁盘应使用真实目录，不能是符号链接；所有实例必须使用一致的绝对路径。Compose 持久化 `./data`、`./backend/workspace` 和 `mysql-data` 卷。

## 9. 出网与模型调用

| 变量 | 模板值 | 说明 |
|---|---|---|
| `ALLOW_PRIVATE_OUTBOUND` | `false` | 默认阻止环回、私网、链路本地和云元数据地址，降低 SSRF 风险 |
| `AI_DISABLE_THINKING` | `true` | 为兼容中转站注入关闭 thinking 参数；官方端点自动跳过 |
| `AI_THINKING_OFF_PATCH` | 空 | 可选 JSON 参数覆盖 |
| `AI_MAX_TOKENS` | `16384` | 单次文本输出上限 |
| `AI_CONFIG_TEST_MAX_MS` | `1200000` | 配置测试最长等待时间 |
| `CATALOG_USD_CNY_RATE` | 空 | 可选模型目录汇率覆盖 |
| `STORAGE_QUOTA_GB` | 空 | 可选全局存储配额覆盖 |
| `GREEN_NET_FIX_MAX` | `2` | 内容审核修复重试上限 |

访问宿主 Ollama 或内网 AI 网关时，可能需要显式设置 `ALLOW_PRIVATE_OUTBOUND=true`。这会放宽 SSRF 防护，公网部署不应开启；更安全的做法是使用受控出网代理和独立网络隔离。

## 10. 并发、批次与看门狗

| 变量 | 代码默认值 | 说明 |
|---|---|---|
| `TEXT_AI_MAX_CONCURRENT` | `3` | 文本 Agent 并发 |
| `TEXT_AI_MIN_INTERVAL_MS` | `0` | 文本调用最小间隔 |
| `GEN_MAX_CONCURRENT` | `3` | 图片/视频通用并发回退值 |
| `GEN_MAX_CONCURRENT_IMAGE` | 回退通用值 | 图片并发 |
| `GEN_MAX_CONCURRENT_VIDEO` | 回退通用值 | 视频并发 |
| `GEN_MAX_CONCURRENT_TTS` | `2` | TTS 并发 |
| `GEN_SUBMIT_INTERVAL_MS` | `2000` | 生成提交初始节奏 |
| `BATCH_DRAMA_CONCURRENCY` | `1` | 批量并行短剧数 |
| `BATCH_STAGGER_DELAY_MS` | `0` | 批次启动错峰 |
| `BATCH_STOP_ON_ERROR` | `false` | 单部失败是否中止整批 |
| `PROD_EPISODE_CONCURRENCY` | `5` | 单部视频阶段并行集数 |
| `PROD_PRE_VIDEO_CONCURRENCY` | `8` | 单部前置步骤并行窗口 |
| `PROD_PRE_STORYBOARD_CONCURRENCY` | `20` | 分镜前启动预热窗口 |
| `ASSET_WATCHDOG_INTERVAL_MS` | `1200000` | 资产巡检间隔 |
| `ASSET_WATCHDOG_MAX_RESUBMIT` | `30` | 单轮资产补提上限 |
| `UPSTREAM_VIDEO_PENDING_WATERMARK` | `20` | 上游视频队列水位 |
| `UPSTREAM_WATERMARK_CHECK_INTERVAL_MS` | `30000` | 水位复查间隔 |
| `UPSTREAM_WATERMARK_MAX_WAIT_MS` | `1200000` | 水位等待上限 |
| `VIDEO_TASK_TIMEOUT_MS` | `1800000` | 视频超时判定 |
| `VIDEO_TASK_HARD_LIMIT_MS` | `14400000` | 视频硬性墙钟上限 |
| `GEN_TASK_RECOVERY_INTERVAL_MS` | `300000` | 失败恢复巡检 |
| `GEN_TASK_AUTO_RETRY_MAX` | `3` | 自动重提次数，`0` 关闭 |
| `GEN_TASK_AUTO_RETRY_WINDOW_MS` | `21600000` | 自动重提时间窗口 |
| `GEN_TASK_AUTO_RETRY_MIN_AGE_MS` | `120000` | 失败后最小等待 |
| `GEN_TASK_AUTO_RETRY_MAX_PER_SWEEP` | `20` | 单轮自动重提上限 |
| `DISABLE_TASK_RESUME` | `false` | 启动时跳过任务恢复与看门狗 |

调高并发前先确认上游 TPM/QPM、账户额度和本机 CPU/内存。应用为单进程内存队列，PM2 必须保持单实例，不能使用 cluster 横向扩展同一任务队列。

## 11. 配置自检

```bash
# Compose 插值与必填项
docker compose config --quiet

# 裸机数据库配置与连通性；不触发迁移
npm run db:check

# 启动时会执行完整预检，不打印密钥值
npm --prefix backend start
```

常见错误包括：Compose 数据库仍指向 `localhost`、URL 密码未编码、密钥仍为 `CHANGE_ME`、HOST_UID 为 `0`、CORS 填写了路径或 `*`、存储目录权限不足。错误信息会指出具体变量或目录。
