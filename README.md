# Drama Mill — AI 短剧自动化生产平台

[中文](./README.md) | [English](./README.en.md)

[![Version](https://img.shields.io/badge/version-v1.0.0-red)](./CHANGELOG.md)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.13.0-339933)](https://nodejs.org)
[![MySQL](https://img.shields.io/badge/MySQL-8.4-4479A1)](https://www.mysql.com)
[![License](https://img.shields.io/badge/License-AGPL--3.0--or--later-blue)](./LICENSE)

Drama Mill 是一个多租户 AI 短剧生产平台，覆盖小说导入、剧本改写、角色/场景/道具提取、分镜拆解、图片与视频生成、配音、剪辑、合成和导出。任务状态落库，支持暂停、续跑、重试和成本治理。

## 功能概览

- 小说与剧本：`.txt`、`.md`、`.docx` 导入，章节识别、分集模版和批量生产。
- 资产与分镜：主体资产库、风格预设、参考图、角色/场景/道具一致性管理。
- 生成与制作：文本、图片、视频、TTS 适配器，异步队列、限流、看门狗和失败恢复。
- 工作室与治理：个人/团队工作室、项目授权、私有媒体签名、审计、配额和成本统计。
- 开放接口：可选 Open API、Playground、回调签名与产物流。
- 运维：Docker Compose、PM2 裸机部署、备份恢复、管理员口令重置和 Nginx 模板。

## 快速开始：Docker Compose

推荐使用 Docker Compose v2。宿主只需 Docker、Compose、Git 和 OpenSSL；Node.js 与 MySQL 在容器内提供。

```bash
git clone https://github.com/duducat2026/drama-mill.git && cd drama-mill
bash scripts/init-docker-env.sh
docker compose up -d --build
docker compose logs -f drama-mill
```

首次构建可能需要数分钟。日志出现 `status: "ready"` 后访问：

- 平台：<http://127.0.0.1:5679>
- 就绪检查：<http://127.0.0.1:5679/api/v1/health/ready>

初始化脚本会生成随机数据库口令、JWT 与媒体签名密钥，写入权限为 `600` 的根目录 `.env`，并拒绝覆盖已有配置。Compose 的应用与 MySQL 端口默认只绑定 `127.0.0.1`。

### 免构建：直接拉取 GHCR 镜像

CI 已发布 `linux/amd64` 与 `linux/arm64` 多架构镜像，宿主无需 Node.js，也无需本地构建。配合仓库自带的 Compose 使用（镜像替换应用服务，MySQL 仍由 Compose 提供）：

```bash
bash scripts/init-docker-env.sh
docker pull ghcr.io/duducat2026/drama-mill:v1.0.0
echo 'DRAMA_MILL_IMAGE=ghcr.io/duducat2026/drama-mill:v1.0.0' >> .env
docker compose up -d
docker compose logs -f drama-mill
```

本地已存在该镜像时 Compose 不会重新构建。镜像仅含应用本身，不含数据库与用户数据；详细用法见[部署指南](docs/deployment.md)。

### 首次登录

首次实际创建账号时，启动日志会显示一次性随机口令：

| 角色 | 用户名 | 初始口令 |
|---|---|---|
| 管理员 | `drama-mill` | 查看首次启动日志 |
| 普通用户 | `test` | 查看首次启动日志 |

请立即保存并修改口令。库内已有管理员时不会新建管理员种子；普通用户仅在用户名不存在时创建。日志丢失时可按[部署指南](docs/deployment.md)重置管理员口令。

### 平台就绪不等于 AI 可用

平台启动不要求填写第三方 AI Key。登录后进入「设置 → AI 服务配置」，分别配置文本、图片和视频服务的 Base URL、API Key 与模型，并先执行连通性测试。未配置 AI 服务时仍可管理账号和查看平台页面，但生成流程不可用。

## 开发与裸机部署

裸机部署面向 macOS/Linux，要求 Node.js `>=22.13.0`、npm `>=10`、MySQL 8.4、PM2、curl、tar、mysqldump 与 mysql 客户端。Windows 推荐 WSL2 或 Docker。

```bash
cp backend/.env.example backend/.env
# 编辑 backend/.env，配置数据库与 JWT_SECRET
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run db:check
npm --prefix backend run dev
# 另开终端
npm --prefix frontend run dev
```

开发前端默认在 <http://localhost:3013>，后端在 <http://127.0.0.1:5679>。生产部署、Nginx、HTTPS、远端发布和备份恢复见[部署指南](docs/deployment.md)。

## 常用命令

| 命令 | 用途 |
|---|---|
| `docker compose config --quiet` | 校验 Compose 配置 |
| `docker compose ps` / `logs -f drama-mill` | 查看容器状态与日志 |
| `npm run db:check` | 检查裸机数据库配置与连通性 |
| `npm run deploy` | 裸机完整部署并等待 readiness |
| `npm run deploy:backend` / `deploy:frontend` | 裸机局部更新 |
| `npm run backup -- --output /安全路径/备份目录` | 备份数据库、媒体与工作区 |
| `npm run restore -- --from /安全路径/备份目录 --yes` | 显式确认后恢复 |
| `npm run reset-admin-password` | 随机重置管理员口令并使旧 JWT 失效 |

Docker 数据库备份方法见[部署指南](docs/deployment.md)。所有备份包含敏感业务数据，不得提交到仓库。

## 配置

- [Docker 环境模板](./.env.docker.example)与[裸机环境模板](./backend/.env.example)用途不同。
- `DATABASE_URL` 优先于 `MYSQL_HOST` 等分项配置。
- `JWT_SECRET`、启用的 U7/U8 密钥均有长度和占位值预检。
- U8 默认开启私有媒体签名；Nginx 默认回源后端，不能用磁盘 alias 绕过权限。
- AI 服务配置保存在数据库中，不通过环境变量传入。

完整变量、默认值、加载顺序和密钥轮换影响见[配置说明](docs/configuration.md)。

## 质量检查

```bash
npm --prefix backend run typecheck
npm --prefix backend run typecheck:scripts
npm --prefix backend run lint:lines
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run generate
```

项目使用 `node:test` 与结构测试，不要求浏览器即可运行后端和前端测试。容器构建、Compose 冒烟、Nginx `nginx -t` 与多架构验证由 CI 执行。

## 文档与社区

- [部署指南](docs/deployment.md)
- [配置说明](docs/configuration.md)
- [仓库地图](docs/repo-wiki.md)
- [贡献指南](CONTRIBUTING.md)
- [安全策略](SECURITY.md)
- [行为准则](CODE_OF_CONDUCT.md)
- [更新日志](CHANGELOG.md)
- [数据与第三方说明](NOTICE.md)

## 许可证

本项目采用 [GNU AGPL v3.0 or later（AGPL-3.0-or-later）](./LICENSE)。修改后再分发或提供网络服务时，请遵守许可证的源代码提供等义务。商业授权咨询：52859273@qq.com。
