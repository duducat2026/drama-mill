# Drama Mill 仓库地图

本文描述当前发布候选的代码结构、启动链路、安全边界和运维入口，替代早期按固定文件数量统计的 Wiki。具体部署命令以 [README](../README.md) 和 [部署指南](deployment.md) 为准。

> 历史安全审查报告与修复确认清单为内部文档，不随公开仓库分发；已修复事项汇总见 [CHANGELOG](../CHANGELOG.md) 与 [安全策略](../SECURITY.md)。

## 1. 项目定位

Drama Mill 是一个 TypeScript 全栈、多租户 AI 短剧生产平台，采用 AGPL-3.0-or-later。主要链路：

```text
小说/剧本 → 分集 → 剧本改写 → 主体资产 → 分镜 → 图片/视频提示词
         → 图片/视频/TTS 生成 → 剪辑与字幕 → 合成导出
```

任务、用量和权限状态持久化到 MySQL；队列、并发槽位和部分编排状态位于单进程内存，重启后通过数据库状态恢复。应用不依赖 Redis、外部消息队列或对象存储。

## 2. 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Nuxt 3、Vue 3、TypeScript、纯 CSS；生产使用 `nuxt generate` |
| HTTP | Hono、`@hono/node-server` |
| 数据库 | MySQL 8.4、mysql2、Drizzle ORM；启动时执行幂等建表与增量迁移 |
| Agent | Mastra Agent、Vercel AI SDK、磁盘技能与提示词 |
| 媒体 | Sharp、fluent-ffmpeg、ffmpeg-static、ffprobe-static、mammoth |
| 认证 | JWT、bcryptjs、实时用户状态与 token_version |
| 部署 | Docker Compose、PM2 fork 单实例、Nginx、ssh/rsync |
| 测试 | Node `node:test`、结构测试、纯函数测试、Shell/配置测试 |

Node.js 要求 `>=22.13.0`，npm 要求 `>=10`。Docker 使用固定 patch 的 `node:22.13.0-slim` 与 `mysql:8.4.5`。

## 3. 目录与模块边界

| 位置 | 职责 |
|---|---|
| `backend/src/bootstrap.ts` | 启动预检、存储目录准备、动态加载 HTTP 入口 |
| `backend/src/config/` | 数据库配置、运行环境校验和存储布局 |
| `backend/src/index.ts` | Hono 组装、CORS、路由、媒体与静态响应、SPA 兜底 |
| `backend/src/routes/` | 业务 REST API、管理 API、开放 API、媒体内容入口 |
| `backend/src/middleware/` | JWT 鉴权、管理员守卫、审计、日志与错误处理 |
| `backend/src/services/` | 生产编排、生成队列、适配器、归属校验、工作室、看门狗、成本 |
| `backend/src/db/` | schema、建表、增量迁移、种子、模型目录与官方资产 |
| `backend/src/agents/`、`backend/src/mastra/` | Agent 装配、模型工厂、工具和请求上下文 |
| `backend/src/utils/` | 存储、媒体签名、FFmpeg、限流、SSRF、文件响应安全 |
| `backend/workspace/skills/` | 可在线编辑的 Agent 技能源码 |
| `backend/scripts/` | 数据库检查、备份恢复、口令重置、数据迁移与维护 |
| `frontend/app/` | Nuxt 页面、组件、组合式函数、API 客户端和样式 |
| `frontend/tests/` | 前端结构、协议和纯函数测试 |
| `deployment/` | 裸机部署、远端发布、服务管控、备份入口 |
| `nginx/` | HTTPS 主配置、通用回源规则、私有/公开静态片段 |
| `docker/` | 初始化 SQL、模型目录与官方资产快照 |
| `scripts/` | Docker 环境初始化与 Nginx 配置渲染 |
| `.github/` | CI、Compose 冒烟、依赖更新与发布工作流 |

## 4. 启动与请求链路

```mermaid
graph LR
    Client[浏览器] -->|JSON / SSE / 签名媒体| Proxy[Nginx 可选]
    Proxy --> App[Hono]
    App --> Auth[JWT 与实时用户状态]
    Auth --> Audit[写操作审计]
    Audit --> Routes[业务与管理路由]
    Routes --> Services[生产与工作室服务]
    Services --> DB[(MySQL 8.4)]
    Services --> Files[本地媒体与工作区]
    Services --> AI[第三方 AI 服务]
```

启动顺序：

1. `backend/src/bootstrap.ts` 调用 `prepareRuntimeEnv()`。
2. 校验数据库、JWT、CORS、PORT、U7/U8 条件密钥和容器非 root 参数。
3. 创建并写入验证存储根、六个媒体分类目录和 Agent workspace。
4. 动态导入 `backend/src/index.ts`；数据库模块执行建表、迁移和幂等种子。
5. 注册任务恢复、批次恢复和看门狗，最后监听 HTTP 端口。

健康检查：

- `/api/v1/health`：基础探活。
- `/api/v1/health/ready`：Compose、Dockerfile、部署脚本和服务管控使用的就绪检查。

PM2 与 Docker 均通过 `backend/src/bootstrap.ts` 启动。PM2 为 fork 单实例，日志写入 `logs/app-out.log` 与 `logs/app-error.log`。

## 5. 数据、迁移与种子

- 运行时 schema 以 `backend/src/db/mysql-schema*.ts` 为准。
- 存量升级以 `backend/src/db/migrations*.ts` 为准，启动时幂等执行。
- `docker/init.sql` 是审核/首次初始化快照，通过 `backend/scripts/export-init-sql.ts` 生成，不手工编辑。
- 模型目录快照位于 `docker/model-catalog-data.sql`，运行时不访问外部采集库。
- 官方资产快照位于 `docker/official-assets-data.sql`，运行时 TypeScript 种子与快照应同步维护。
- 首次创建管理员 `drama-mill` 与普通用户 `test` 时生成随机口令，只打印一次；已有账号不覆盖密码。
- 库内已有任意管理员时，不再创建新的管理员种子。

## 6. 认证、工作室与媒体边界

- `/api/v1` 业务子应用使用 JWT 中间件，并在每请求实时查询用户状态。
- `/api/v1/auth/login`、健康检查等精确路径免鉴权；`/api/v1/admin/*` 另加管理员守卫。
- 业务资源通过 drama/episode/项目归属校验，未归属资源返回 404，隐藏存在性。
- 写操作进入审计，凭证字段脱敏；日志同样掩码敏感值。
- U7 开放 API 使用独立哈希/回调加密密钥，不复用 JWT 或数据库口令。
- U8 私有媒体通过 300 秒签名 URL 读取，并实时复核账号、成员版本、项目授权和权限版本。
- 工作室启用时，`/static/*` 只允许 official allowlist；私有路径返回 404。
- Nginx 默认将 `/static/` 回源后端，不能用 alias 绕过签名与实时鉴权。
- `/_nuxt/` 公开缓存并回源后端；`/disk_status` 不公开。

## 7. 配置与安全基线

| 范围 | 当前规则 |
|---|---|
| 数据库 | `DATABASE_URL` 优先；无默认账号/口令；容器禁止 loopback 数据库 |
| JWT | 必填且至少 32 字符，拒绝公开占位值；轮换使全部旧 token 失效 |
| 媒体 | 使用 `MEDIA_SIGNING_SECRET`；旧别名仅兼容，不回退 JWT |
| 开放 API | 默认关闭；启用时校验两项独立密钥和回调主机格式 |
| 出网 | 默认阻止私网、环回、链路本地和云元数据地址 |
| 上传 | 扩展名、MIME/文件头、大小和存储路径校验；危险响应强制下载 |
| 容器 | 应用非 root，root 口令不传入应用，存储启动前验证可写 |
| 发布 | 真实 `.env`、数据、日志、备份、私钥和 `.qoder/` 不进入远端同步 |

完整变量与轮换影响见 [配置说明](configuration.md)。

## 8. 运维入口

| 入口 | 用途 |
|---|---|
| `bash scripts/init-docker-env.sh` | 生成安全 Docker `.env` |
| `docker compose up -d --build` | 构建并启动应用与 MySQL |
| `npm run deploy` | 裸机安装、构建、数据库检查、PM2 启动与 readiness |
| `REMOTE_HOST=user@host npm run publish` | 显式目标的远端裸机发布 |
| `bash scripts/render-nginx-config.sh` | 按域名、证书、端口和媒体模式渲染 Nginx |
| `npm run db:check` | 无副作用数据库连通性检查 |
| `npm run backup` / `npm run restore` | 数据库与文件备份、校验和回滚恢复 |
| `npm run reset-admin-password` | 管理员口令重置与旧 JWT 吊销 |
| `npm --prefix backend run lint:lines` | 300 行门禁 |

## 9. 测试与 CI

- 后端：`npm --prefix backend run typecheck`、`typecheck:scripts`、`test`、`lint:lines`。
- 前端：`npm --prefix frontend test`、`run generate`。
- 部署：Shell 语法、可执行权限、版本/lock/readiness、远端排除项和运维脚本结构测试。
- CI：Node 22 测试、行数门禁、Compose config、Docker 多架构构建、干净 Git 文件集冒烟、Nginx `nginx -t`、密钥扫描。
- Dependabot 覆盖 npm、GitHub Actions 和 Docker 基础镜像。

测试数量会随功能演进变化，本文不记录容易失效的固定数量。

## 10. 延伸阅读

- [README](../README.md)
- [配置说明](configuration.md)
- [部署指南](deployment.md)
- [贡献指南](../CONTRIBUTING.md)
- [安全策略](../SECURITY.md)
- [NOTICE](../NOTICE.md)
