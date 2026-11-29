# 贡献指南

感谢参与 Drama Mill。提交改动前请阅读本指南和 [行为准则](CODE_OF_CONDUCT.md)。涉及安全漏洞时，请勿创建公开 Issue，改按 [安全策略](SECURITY.md) 私密报告。

## 开发环境

- Node.js `>=22.13.0`，npm `>=10`。
- MySQL 8.4，业务库使用 `utf8mb4`。
- macOS/Linux，或 Windows WSL2。
- Docker Compose v2（用于容器验收）。

```bash
git clone https://github.com/duducat2026/drama-mill.git
cd drama-mill
cp backend/.env.example backend/.env
# 配置数据库与 JWT_SECRET
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run db:check
npm --prefix backend run dev
# 另开终端
npm --prefix frontend run dev
```

不要提交真实 `.env`、API Key、数据库口令、私钥、用户素材、日志或备份。依赖安装使用 `npm ci`，不要用 `npm install` 静默改写 lockfile。

## 代码约定

- TypeScript、Vue、Shell、配置和文档的新增注释使用中文；代码标识符保持原样。
- 单个文件不得超过 300 行，不新增 `file-lines.baseline.json` 豁免。
- 沿用模块现有风格、命名和依赖方向；优先拆分模块而不是扩大文件。
- 不在仓库内留临时探针。接口验证使用 curl，数据库使用 MySQL 直查，临时脚本放 `/tmp`。
- 不提交构建产物、`node_modules`、`.nuxt`、`.output`、运行数据或 IDE 配置。
- 修改公开接口时同步更新调用方、测试和文档。

## 数据库与数据快照

运行时建表以 `backend/src/db/mysql-schema*.ts` 为准，存量升级以 `backend/src/db/migrations*.ts` 为准，均为幂等流程。

1. 修改 schema 源文件，并补充必要的幂等迁移。
2. 为新列、约束或回填添加测试，覆盖空库和存量数据场景。
3. 不手工编辑 `docker/init.sql`；在 `backend/` 使用项目依赖重新生成：
   ```bash
   ./node_modules/.bin/tsx scripts/export-init-sql.ts
   ```
4. 模型目录或官方资产变化时，同步更新 TypeScript 源与对应 SQL 快照，保留来源字段和 `official_key` 幂等语义。
5. 不覆盖用户已编辑数据，不在启动迁移中写入真实凭证或公开默认口令。

## 测试与质量检查

提交前至少运行受影响的测试；完整改动运行全部检查：

```bash
npm --prefix backend run typecheck
npm --prefix backend run typecheck:scripts
npm --prefix backend run lint:lines
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run generate
git diff --check
node scripts/check-release-secrets.mjs
```

涉及部署脚本时还需运行：

```bash
bash -n scripts/*.sh
bash -n deployment/*.sh
node --check ecosystem.config.cjs
docker compose config --quiet
```

涉及 Nginx 时，在 CI 或安装 Nginx 的环境执行 `nginx -t`。涉及镜像时执行 Docker 构建与 Compose 冒烟，不能只做文本检查：

```bash
bash scripts/check-nginx-config.sh
# 仅在一次性干净目录运行，脚本会启动容器、写入测试媒体并重启应用。
bash scripts/compose-smoke.sh
```

## 分支与提交

- 从 `main` 创建短生命周期分支，例如 `feature/workspace-media` 或 `fix/restore-rollback`。
- 提交信息使用 `feat:`、`fix:`、`docs:`、`test:`、`chore:` 等前缀。
- 一个提交聚焦一个主题，避免混入无关格式化或运行数据。
- Pull Request 说明动机、方案、影响范围、测试结果和回滚边界。
- 数据库迁移、权限、密钥、Nginx 或 Docker 改动必须单独说明兼容性。

## Pull Request 清单

- [ ] 已阅读贡献指南与行为准则。
- [ ] 未包含密钥、真实配置、日志、备份、数据库或用户素材。
- [ ] 新增/修改文件均不超过 300 行，未新增 baseline 豁免。
- [ ] 已运行受影响的 typecheck、test、generate 或部署检查。
- [ ] 数据库变更有幂等迁移、测试和更新后的初始化快照。
- [ ] 公开行为变化已同步 README、配置或部署文档。
- [ ] 涉及安全边界时已补充负向测试。
- [ ] 未在仓库留下临时探针或无关文件。

## 安全报告

请通过 [SECURITY.md](SECURITY.md) 中的私密渠道报告漏洞。不要在 Issue、PR、日志截图或提交信息中粘贴真实密钥、完整令牌、用户数据或未公开的漏洞细节。
