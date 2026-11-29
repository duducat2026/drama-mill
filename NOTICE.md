# NOTICE

## 项目与许可证

Drama Mill — AI 短剧自动化生产平台

Copyright (C) 2026 Drama Mill

本项目源代码以 GNU Affero General Public License version 3 **or any later version**
（`AGPL-3.0-or-later`）发布。完整许可证见 [LICENSE](LICENSE)。

本 NOTICE 用于说明随源码分发的数据、生成物和第三方组件，不改变 LICENSE 的授权条款。
分发或修改本项目时，请保留适用的版权、许可证与本说明。

## 数据与生成物

### AI 模型目录快照

[docker/model-catalog-data.sql](docker/model-catalog-data.sql) 是模型名称、能力描述、
上下文长度、公开来源链接与价格信息的数据库快照，由
[backend/scripts/export-catalog-sql.ts](backend/scripts/export-catalog-sql.ts) 从运行数据库导出。
快照中的 `source`、`source_url`、`extracted_at` 字段保留数据来源与采集时间。

模型能力、上下架状态和价格会由各服务商随时调整；本快照仅用于首次初始化和离线浏览，
不构成可用性、价格或计费方式的保证。生产使用前应核对服务商官方文档与后台配置。
再分发快照时，应保留来源字段与生成说明，不得将其宣称为服务商官方数据。

### 官方主体资产

[docker/official-assets-data.sql](docker/official-assets-data.sql) 与
[backend/src/db/mysql-schema-official-assets.ts](backend/src/db/mysql-schema-official-assets.ts)
包含角色、场景和道具的原创描述文案及生图提示词，用于新安装时的示例资产初始化。
其中历史人物和经典文学形象仅作为公共领域题材引用；本项目没有分发其肖像、
影视剧照、现代出版物插图或其他第三方图像。

SQL 文件是初始化快照，运行时种子以 TypeScript 源文件为准。两者均按 `official_key`
幂等补行，不覆盖管理员已经编辑的记录。修改种子时应同时更新对应源文件与快照生成流程。

### 数据库初始化脚本

[docker/init.sql](docker/init.sql) 由
[backend/scripts/export-init-sql.ts](backend/scripts/export-init-sql.ts) 根据数据库 schema
与种子定义生成。应用启动时会执行幂等初始化和迁移；该 SQL 文件仅供审核、预建表或
首次容器初始化使用。请勿手工编辑生成物。

## 第三方组件

项目通过 npm 依赖和容器基础镜像使用第三方软件。各依赖保留其原有版权与许可证，
具体版本及许可证元数据见各 `package-lock.json`。分发包含第三方组件的镜像或构建产物时，
应同时遵守相应许可证的声明、源代码提供和再分发要求。

Docker 运行镜像中的 Noto CJK 字体遵循其随发行版提供的许可证；字体仅用于渲染，
不是 Drama Mill 的原创资产。

## 不包含的敏感数据

公开仓库和正常构建上下文不包含 `.env`、真实 API Key、数据库密码、私钥、证书、
用户上传素材、运行日志或数据库备份。部署时生成的密钥和业务数据属于部署方本地资产，
不应提交到公开仓库或混入镜像构建上下文。
