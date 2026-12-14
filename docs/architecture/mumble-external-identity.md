---
status: active
doc_type: architecture
owner: engineering
last_reviewed: 2026-12-13
source_of_truth:
  - server/internal/model/mumble_identity.go
  - server/internal/service/mumble_identity.go
  - server/internal/service/mumble_revalidation.go
  - server/internal/service/sys_config.go
  - server/internal/handler/mumble.go
  - server/internal/router/router.go
---

# Mumble 外部身份权威

## 决策

Fuxi Seat 是 Mumble 用户身份、登录资格与运行时职权声明的唯一权威来源。go-mumble-server 只执行 Mumble 协议、会话、频道和 ACL；生产 external 模式不得读取 `registered_users` 作为回退，也不得持久化 Seat 职权或群组成员关系。

## 身份与凭据

每个 Seat 用户最多有一份 `mumble_identity` 投影。该表自身的独立主键是稳定 Mumble User ID，不复用 `user.id`，且永远不分配 `0`。主人物更换只改变下一次认证返回的 canonical name，不改变稳定 ID。

Mumble App Password 由 `crypto/rand` 生成，数据库仅保存 Argon2id 哈希。创建和轮换仅在响应中返回一次明文；吊销和轮换立即使旧密码失效。审计、日志、缓存与数据库均不得记录明文密码、Seat JWT 或 EVE token。

## 资格与群组

认证同时要求：用户存在且启用、至少一个非 `guest` 职权、主人物存在且归属该用户、以及已启用的 Mumble 凭据。角色和军团准入仍由既有 Seat 逻辑计算，Mumble 模块不复制 ESI 或军团策略。

成功登录返回 `ae_authenticated` 与每个有效角色对应的 `ae_role_<role>`。组名使用固定中性前缀，不是安装级可配置命名空间，也不再输出旧 `fuxi_*` 组（无双输出、无数据库迁移）。这些是当前 Mumble session 的 runtime claims；客户端 `Authenticate.tokens` 绝不可取得 `ae_*` 声明。`SuperUser` 是保留协议身份，Seat 外部用户不得通过该名称取得它。组名规则变化通过 `policy_version` 哈希中混入的固定命名空间标识失效对端缓存，对端按重验拉取新组。

## 外部接口与故障策略

`/api/internal/mumble/v1/*` 仅接受 Seat“系统管理 → 基础配置”中保存的 Mumble → Seat 服务令牌，绝不接受普通 Seat JWT；`/api/internal` 仅作服务间路由分类，不代表天然安全。生产部署还必须置于私网 HTTPS，并推荐 mTLS。认证接口将未知用户名、错误密码和资格不足统一为 `INVALID_CREDENTIALS`，以避免枚举。Seat 不在认证路径访问 ESI。

新登录在 Seat 不可用时必须 fail closed。在线会话由 Mumble 定期调用 batch resolve 重新拉取真值；不再合格时断开，群组变更时替换 runtime claims 并失效 ACL 缓存。Seat 在凭据、角色、账号状态或主人物变化后，使用系统设置中的 Mumble 管理地址与 Seat → Mumble 重校验令牌调用 `POST /api/internal/identity/v1/revalidate`，发送最佳努力失效信号。推送只包含稳定 Mumble User ID，不能携带新的角色或群组事实；通知失败不回滚 Seat 写操作，周期重验负责最终收敛。

## 配置与用户入口

双向服务令牌、Mumble 管理地址和回调超时均持久化在 `system_config`，由超级管理员通过“系统管理 → 基础配置”维护，不属于 Seat YAML 配置。两个方向必须使用不同令牌，并与 go-mumble-server 自身进程配置中的对应值一致。

`mumble.public_nodes` 是仅对用户展示的服务器节点列表，存储为 JSON 数组，每项含 `name`、`description`（展示用可选元数据）与 `address`、`port`（用户实际连接的入口），最多 10 项且 `address:port` 不得重复；凭据状态响应会原样带给前端。它们不参与服务间通信，也与 Mumble 管理地址无关。历史单值 key `mumble.public_address`/`mumble.public_port` 的折叠迁移在 2.1.2 启动时完成；3.0.0 启动不再折叠旧 key，一次性升级 SQL 在旧 key 仍存在时会停止（见[3.0.0 手动升级指南](../guides/generalization-upgrade.md)），由维护者在旧版本完成节点列表转换或经核对后显式保存 `mumble.public_nodes`。

`mumble.display_name_template` 决定 Seat 返回给 go-mumble-server 的 Mumble 显示名，支持 `{alliance_ticker}`、`{corporation_ticker}`、`{nickname}`、`{character_name}` 和 `{roles}`，默认 `{character_name}`。联盟和军团缩写由既有的 ESI 人物归属任务写入 `eve_entity_ticker_cache`，Mumble 身份服务只读取尚未过期的数据库快照，绝不在认证或重验时访问 ESI；若模板需要的 ticker 快照尚未就绪，暂时回退为主人物名，等待下一次周期重验更新完整显示名；`{roles}` 输出当前有效职权代码的逗号分隔值。登录时提交的用户名仍始终是主人物名；模板仅影响 Mumble 内显示和基于稳定 ID 的周期重验结果，不参与凭据校验。

普通用户在侧边栏“Mumble 凭据”独立页面创建、轮换或吊销 Mumble 凭据。凭据卡片展示可复制的登录用户名与服务器节点列表（名称、描述、地址与端口）；登录用户名始终为当前主人物名，明文密码只在创建或轮换成功后显示一次。稳定 Mumble User ID 属于协议内部标识，只通过 `/api/internal/mumble/v1/*` 的 claims 暴露，不出现在任何用户侧响应或页面中。

## 对端实现

配套 go-mumble-server 的既有设计为 external-only 认证、严格 HTTP timeout、runtime external groups、保留命名空间保护、批量周期重验、Seat 失效回调和 `SuperUser` 显式授权。其 local 模式仍可独立运行，但 external 模式不得回退到本地注册用户。本仓库只改本侧返回的组名（`fuxi_*` → `ae_*`）；对端服务的 ACL、组名与保留命名空间由部署方同步调整，本侧未修改也未验证对端实现，不宣称任何双方联调结论。
