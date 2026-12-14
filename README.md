# AmiyaEden

[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-3.0.0-brightgreen.svg)](CHANGELOG.md)
[![CI](https://github.com/XiaomaiTX/AmiyaEden/actions/workflows/verify-ci.yaml/badge.svg)](https://github.com/XiaomaiTX/AmiyaEden/actions/workflows/verify-ci.yaml)

> 面向 EVE Online 联盟 / 军团的一体化运营平台。

EVE 联盟和军团的日常运营，往往散落在表格、聊天记录和游戏里：谁参加了哪次行动、损失该不该补、工资怎么发、新人谁在带。AmiyaEden 把这些收进一个网页系统——用 EVE 账号（SSO）登录、绑定自己的多个角色后，成员可以自助查询资产技能、提交补损和福利申请；指挥官可以组织舰队、记录出勤、审核入团；管理员可以发放薪资、运营内部经济、查看审计日志。

人物信息、钱包、技能、舰船、资产、合同等数据都直接来自 EVE 官方接口（ESI），平台负责组织和呈现，不要求人工誊录。从舰队行动、出勤积分，到补损、工资发放和内部货币结算，是一条有记录、可追溯的链路，每一步操作都会留下审计日志。

## 核心功能

| 领域 | 说明 |
| --- | --- |
| 登录与身份 | EVE SSO 登录、多人物绑定与主人物切换；注册需填写昵称和至少一种联系方式（QQ / Discord） |
| 舰队与出勤 | 舰队行动组织；PAP（出勤积分）发放与查询，支持联盟维度；舰队装配（EFT）；星系登记 |
| 补损与审批 | SRP（舰船损失补偿）申请与审核、福利申请、队长退税、工单系统；审批通过即在事务内发放并记账 |
| 招募与培养 | 入团申请与审核（凭证上传、邀请链接、联盟黑名单筛查）；新人引导、导师系统、徽章 |
| 个人信息 | 来自 ESI 的钱包 / 技能 / 舰船 / 植入体 / 资产 / 合同 / 装配查询；NPC 击杀与收入报告；技能规划（支持导入 EFT）与军团技能就绪度看板 |
| 经济与荣誉 | 内部余额、商店与订单、统一运营薪资发放、荣誉墙、钱包收支分析 |
| 信息传达 | 站内公告与未读提醒 |
| 系统管理 | RBAC 职权与自动权限映射、军团维度的能力策略、军团建筑燃料看板、审计日志与导出、后台任务管理、Webhook |

各模块的具体行为、页面入口和权限边界见 [功能文档](docs/features/README.md)。

## 技术栈

- **后端**：Go + Gin + GORM，PostgreSQL + Redis，定时任务由 cron 驱动；鉴权为 EVE SSO + JWT。
- **前端（生产）**：Vue 3 + TypeScript + Vite + Pinia + Element Plus + Tailwind CSS（`static/`）。
- **前端（迁移期并行）**：React 19 + Vite + shadcn/ui（`static-react/`），与 Vue 并行开发和部署，暂不替换现有入口。
- **API 契约**：`/api/v1` 接口集中定义在 `contracts/` 的 OpenAPI 契约中，Go 服务端接口、Vue 与 React 客户端类型由同一份契约生成，前后端不会各写一套理解。
- **国际化**：界面文案中英文双语，两份语言包同步维护。

## 仓库结构

```text
AmiyaEden/
├── server/          # Go 后端（router → middleware → handler → service → repository → model 分层）
├── static/          # 生产前端（Vue 3）
├── static-react/    # 迁移期前端（React 19，与 Vue 并行）
├── contracts/       # OpenAPI 契约与三端代码生成
├── docs/            # 文档：指南（docs/guides）、架构、API、功能行为、工程标准
├── scripts/         # 辅助脚本
├── Makefile         # dev / lint / test / build / verify 统一入口
├── CHANGELOG.md     # 版本变更记录
└── docker-compose.example.yml  # 部署示例
```

## 快速开始

准备环境需要 Go ≥ 1.26（见 `server/go.mod`）、Node.js 24、pnpm ≥ 11、Air（Go 热重载）和 Docker（用来起 PostgreSQL / Redis）。

```bash
# 1. 准备后端配置（填写数据库、JWT 密钥、EVE SSO 凭据等）
cp server/config/config.example.yaml server/config/config.yaml

# 2. 启动依赖服务
docker compose -f docker-compose.example.yml up -d postgres redis

# 3. 安装前端依赖（React 迁移前端不使用可跳过）
cd static && pnpm install && cp .env.example .env.development && cd ..
cd static-react && pnpm install && cd ..

# 4. 一条命令同时启动后端（Air 热重载）和前端（Vite dev server）
make dev
```

后端默认监听 `8080`，Vue 前端开发地址默认是 <http://localhost:5173>。

要完整跑通登录，需要先在 [EVE Developers](https://developers.eveonline.com/) 申请一个 SSO 应用，把 `client_id`、`client_secret` 和回调地址填进 `server/config/config.yaml`。

首次初始化的全部配置项、常见问题和排查方式见 [本地开发指南](docs/guides/local-development.md)。日常校验用 `make lint`、`make test`、`make verify`，约定见 [测试与验证](docs/standards/testing-and-verification.md)。

## 部署

[Docker Compose 示例](docker-compose.example.yml)用于全新独立安装：每套包含后端、PostgreSQL、Redis 和一个前端，前端通过 Nginx 将 `/api` 代理到后端。每套安装使用独立配置、数据库和数据卷。

### 同一主机上的两套独立安装

为每套安装分别准备一个 `--env-file` 和一份从[后端配置示例](server/config/config.example.yaml)复制的 `config.yaml`。例如，先用以下内容创建 `.env.eden-a`，再为 `.env.eden-b` 使用另一份配置文件、空闲端口（如 `18082`）和独立生成的密码：

```dotenv
AMIYA_CONFIG_PATH=./deploy/eden-a/config.yaml
FRONTEND_PORT=18081
BACKEND_IMAGE_TAG=<已发布且选定的后端标签>
FRONTEND_IMAGE_TAG=<所选前端仓库中已发布的标签>
POSTGRES_IMAGE_TAG=<与示例数据卷路径兼容的标签>
REDIS_IMAGE_TAG=<选定的 Redis 标签>
POSTGRES_PASSWORD=<本安装独有的 PostgreSQL 密码>
REDIS_PASSWORD=<本安装独有的 Redis 密码>
# 可选：使用自己的镜像仓库时取消注释并替换。
# BACKEND_IMAGE=registry.example/your-org/amiya-eden-backend
# 可选：不设置时使用 Vue；使用 React 时取消下行注释。
# FRONTEND_IMAGE=xiaomaitx/amiya-eden-frontend-react
# 可选：容器环境时区；不设置时为 UTC。
# CONTAINER_TZ=Asia/Shanghai
```

先替换所有占位值，并创建 `AMIYA_CONFIG_PATH` 指向的文件；`eden-b` 例如使用 `./deploy/eden-b/config.yaml`。默认后端镜像仓库为 `xiaomaitx/amiya-eden-backend`，默认前端仓库为 `xiaomaitx/amiya-eden-frontend`；可分别用 `BACKEND_IMAGE` / `FRONTEND_IMAGE` 覆盖仓库，标签仍分别由对应 `*_IMAGE_TAG` 指定。部署前确认前后端标签确实存在且相互兼容；这里不承诺某个应用版本标签已经发布或与其他标签兼容。示例挂载 `/var/lib/postgresql/data`，应选择与此路径匹配的 PostgreSQL 官方镜像（例如 `17-alpine`），不要直接套用 PostgreSQL 18+ 的镜像布局。

每套后端配置分别填写：

- `database.host: postgres`、`database.port: 5432`、`database.user: postgres`、`database.dbname: amiya_eden`，并将 `database.password` 设为同一套安装的 `POSTGRES_PASSWORD`。
- `redis.addr: redis:6379`，并将 `redis.password` 设为同一套安装的 `REDIS_PASSWORD`。`postgres` 和 `redis` 是各自 Compose 项目网络中的服务名，不使用宿主机地址。
- 为每套安装在 [EVE Developers](https://developers.eveonline.com/) 单独注册 SSO 应用，配置自己的 `eve_sso.client_id`、`eve_sso.client_secret` 和 `eve_sso.callback_url`。回调地址必须与注册值完全一致，使用该安装浏览器可访问的前端地址加 `/api/v1/sso/eve/callback`。
- 业务切日、数据库会话与任务调度使用后端 `business_timezone`，应显式确认；Compose 的 `CONTAINER_TZ` 只设置容器环境时区（默认 `UTC`），不替代业务配置，也不会自动跟随它。原北京时间部署如需一致的容器日志时区，可显式设为 `Asia/Shanghai`。
- 填写本安装自己的 `organization` 配置，设置独立的 `jwt.secret`，不要复用生产凭据。不要将包含密钥的环境文件或后端配置提交到版本库。
- 余额汇率 `currency.isk_per_credit` 没有内置默认值；工资、奖励与汇率需要管理员明确配置。外部集成使用各自地址和凭据，不使用额外的 `features` 总开关。

从仓库根目录执行，始终显式指定各自的 Compose 项目名（`-p`）和环境文件：

```bash
docker compose --env-file .env.eden-a -p eden-a -f docker-compose.example.yml up -d
docker compose --env-file .env.eden-b -p eden-b -f docker-compose.example.yml up -d
```

不同项目名使默认网络以及 `database`、`redis_data`、`logs`、`uploads` 命名卷分别归属各自项目（例如 `eden-a_database` 和 `eden-b_database`），无需共享或预建外部卷。两套安装都从各自的空数据库开始；不要把已有部署的卷或生产备份用作第二套安装的数据源。

### 已有实例升级

3.0.0 保留旧实例数据的升级由维护者手动执行：先停机备份数据库、配置和上传文件，在隔离副本上运行一次性 SQL 并核对，再切换正式环境。应用不提供旧库绑定、迁移审批或运行时兼容路径。具体范围和步骤见[3.0.0 手动升级指南](docs/guides/generalization-upgrade.md)；新部署直接使用独立空库和空数据目录。

## 文档

- [本地开发指南](docs/guides/local-development.md) —— 环境要求、配置项、常见问题
- [功能文档](docs/features/README.md) —— 各模块当前的行为与权限边界
- [API 约定与路由索引](docs/api/route-index.md) —— 契约在 `contracts/`，改接口先改契约
- [架构总览](docs/architecture/overview.md) 与 [模块导航](docs/architecture/module-map.md)
- [文档索引](docs/README.md)；工程约束（含 AI 编码代理规则）见 [AGENTS.md](AGENTS.md)
- [版本变更记录](CHANGELOG.md)

## 参与贡献

- 问题反馈和功能建议请提 [Issue](https://github.com/XiaomaiTX/AmiyaEden/issues/new/choose)。
- 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)（Commitlint + Commitizen 约束）；PR 写法见 [PR 信息规范](docs/standards/pr-message-standard.md)。
- 改接口时请连同 `contracts/`、双前端调用层和文档一起更新；界面文案需要中英文同步。

## 许可证

本项目以 [GPL-3.0](LICENSE) 开源。`static/` 衍生自上游 MIT 模板 [Art Design Pro](https://github.com/Daymychen/art-design-pro)。
