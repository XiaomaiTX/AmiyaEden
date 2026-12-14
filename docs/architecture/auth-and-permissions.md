---
status: active
doc_type: architecture
owner: engineering
last_reviewed: 2026-12-13
source_of_truth:
  - server/internal/router/router.go
  - server/internal/middleware/auth.go
  - server/internal/model/role.go
  - server/internal/model/corporation_capability.go
  - server/internal/service/corporation_policy.go
  - server/internal/service/eve_sso.go
  - static/src/store/modules/user.ts
  - static/src/router/core/menuAccess.ts
  - static/src/hooks/core/useCorpCapability.ts
  - static-react/src/api/auth.ts
  - static-react/src/stores/session-store.ts
  - static-react/src/auth/route-access-gate.tsx
  - static-react/src/auth/session-bootstrap.tsx
  - static-react/src/auth/profile-lock.ts
  - static-react/src/hooks/use-corp-capability.ts
---

# 认证与权限

## 登录架构

当前受支持的产品登录路径是 EVE SSO：

- 公共入口：`GET /api/v1/sso/eve/login`
- 回调入口：`GET /api/v1/sso/eve/callback`
- 前端页面：`/auth/login`、`/auth/callback`

首次授权不创建账号或签发应用 JWT。前端回调页通过仅限注册的 15 分钟票据调用 `GET/POST /api/v1/sso/eve/registration`，填写昵称和至少一种联系方式后才原子创建账号、人物授权和职权。此票据不属于 `JWT` / `Login` 权限上下文。账号生命周期约束见 [认证与人物绑定](../features/current/auth-and-characters.md#注册状态)。

JWT 中间件在加载角色缓存前经用户服务查询有效用户；不存在、已软删除或禁用账号返回 401。查询失败等临时错误返回业务错误码 500，不按账号失效处理，避免前端误登出。服务层在写入前约束账号至少保留一种非空白联系方式，管理员修改不例外。

登录成功后，前端通过 `GET /api/v1/me` 获取：

- 当前用户
- 绑定人物
- 职权列表
- 资料完成状态 `profile_complete`
- 失效人物 ESI 限制开关 `enforce_character_esi_restriction`
- 当前新人资格快照 `is_currently_newbro`
- 当前导师学员资格快照 `is_mentor_mentee_eligible`
- 主军团与军团能力上下文 `primary_corporation_id`、`corp_capabilities`、`corp_rules`

React 只持久化最小会话快照；已有 token 的应用启动必须先重新请求 `/api/v1/me`，完成前路由显示加载占位，不得使用持久化的旧角色、能力或资料锁状态渲染业务页。刷新失败时清除会话并进入登录流程。

React 与 Vue 的人物门禁统一以 `/characters` 为自动锁定落点。资料未完成、主人物 ESI 失效，或开启全人物限制时其他绑定人物 ESI 失效，访问其他业务路由都会重定向并在人物页列出原因。`/characters` 是 JWT 边界，允许仍处于 `guest` 的已认证用户完成自助修复。

当前用户还可以通过 `DELETE /api/v1/me` 自助注销账号；该能力与 `/api/v1/me` 同样只允许当前 JWT 对应的用户操作，不提供任意 `user_id` 删除入口。

`guest` 职权当前仍是已认证用户，但不是 `RequireLoginUser` 意义上的产品用户。
因此需要把 guest onboarding / self-service 能力单独挂在仅需 `JWTAuth()` 的路由上，而不是 `RequireLoginUser()`。
当用户已拥有任一非 `guest` 职权时，不应再同时保留 `guest`；`guest` 只作为无更高产品职权时的 fallback / onboarding 状态。
首次 SSO 登录时，如果主人物所属军团命中 `allow_corporations`，系统应直接落为 `user`；未命中时才落为 `guest`。
自动权限同步时，如果账号当前仍是纯 `guest`（或尚无有效职权）且任一绑定人物命中 `allow_corporations`，也应补为至少 `user`；已拥有 `admin`、`fc` 等非 `guest` 职权的账号不应因这条基线规则被改写。

文档上应把这两类边界区分开：

- `JWT`：任意持有有效 JWT 的已认证用户，包含 `guest`
- `Login`：任意已认证且非 `guest` 的产品用户

## 绑定人物能力

登录后可继续管理绑定人物：

- `GET /api/v1/sso/eve/characters`
- `GET /api/v1/sso/eve/bind`
- `PUT /api/v1/sso/eve/primary/:character_id`
- `DELETE /api/v1/sso/eve/characters/:character_id`

这些接口与 `/api/v1/me` 一样，当前都属于 guest 可用的自助能力，权限边界应记为 `JWT`，不是 `Login`。

## 当前系统职权

`server/internal/model/role.go` 定义的 canonical 职权编码（按优先级降序）：

| 编码 | 名称 | Sort |
|---|---|---|
| `super_admin` | 超级管理员 | 100 |
| `admin` | 管理员 | 90 |
| `senior_fc` | 高级FC | 85 |
| `fc` | FC | 70 |
| `srp` | SRP 官员 | 60 |
| `shop_order_manage` | 订单管理 | 55 |
| `welfare` | 福利官 | 50 |
| `recruiter` | 招新官（Recruiter，派生） | 40 |
| `captain` | 新人队长 | 30 |
| `mentor` | 导师 | 25 |
| `user` | 认证用户 | 10 |
| `guest` | 访客 | 0 |

不要再使用旧文档里的 `Administrator` 之类别名。

## 职权分配权限矩阵

`recruiter` 是下述派生职权，不在人工分配矩阵内；Vue／React 展示为只读，后端按当前游戏职权重新计算，不接受人工添加／移除或通用 ESI role／title 映射绕过。

职权分配接口 `PUT /api/v1/system/user/:id/roles` 位于 `admin` 路由组下，仅 `super_admin` 和 `admin` 可访问。

分配规则（`server/internal/service/role.go` → `SetUserRoles` + `validateSetUserRolesPermission`）：

- `super_admin` 可为任何用户（包括自己）分配除 `super_admin` 以外的任意职权；请求中若包含 `super_admin` 会被后端静默剥离，目标用户已有的 `super_admin` 职权自动保留不被覆盖
- `admin` 可管理自己的职权（包括移除自身 admin 职权），可为其他用户分配除 `admin` 以外的任意职权；`admin` 不可为非 admin 用户新增 `admin` 职权，但可为已有 admin 身份的用户保留/调整非 admin 职权
- 非 admin 用户（包括 `senior_fc`、`fc`、`srp`、`welfare`、`captain`、`mentor`、`user`、`guest`）无权分配任何职权
- `super_admin` 职权不可通过 API 分配或撤销，仅通过配置文件管理；`super_admin` 操作者提交的职权列表中的 `super_admin` 会被静默剥离而非报错
- 非 `super_admin` 不可修改已有 `super_admin` 职权用户的任何职权

### 矩阵（操作者 → 目标职权）

| 操作者 \ 可分配目标职权 | super_admin | admin | senior_fc | fc | srp | shop_order_manage | welfare | captain | mentor | user | guest |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **super_admin**（操作他人） | ✗ 仅配置文件 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **super_admin**（操作自己） | 自动保留 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **admin** | ✗ | ⚠️ 仅已有admin可保留 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **其他所有职权** | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |

### 用户管理权限

`PUT/DELETE /api/v1/system/user/:id`（`server/internal/service/user.go` → `validateManageUserPermission`）：

| 操作者 \ 目标用户 | super_admin | admin | 其他职权 |
|---|:---:|:---:|:---:|
| **super_admin** | ✅ | ✅ | ✅ |
| **admin** | ✗ | ✗ | ✅ |
| **其他所有职权** | ✗ | ✗ | ✗ |

补充规则：

- `PUT /api/v1/system/user/:id` 允许维护昵称与状态；当操作者为 `super_admin` 且目标不是 `super_admin` 时，还允许维护 `QQ` / `Discord ID`
- 删除已登记 `QQ` 或 `Discord ID` 的用户属于更高敏感度操作；`DELETE /api/v1/system/user/:id` 仅 `super_admin` 可执行

## JWT 中间件行为

`JWTAuth()` 当前会：

- 从 `Authorization: Bearer <token>` 或 `?token=` 提取 JWT
- 解析 `userID`、`characterID`
- 从职权服务加载 `roles`（带 Redis 缓存）
- 写入 Gin Context

上下文键包括：

- `userID`
- `characterID`
- `roles`

## 权限检查

军团往来账 `/system/corporation-ledger` 及对应 `/api/v1/system/corporation-ledger/*` 入口统一要求 `Login`、`admin` / `super_admin` 和 `system.manage`。该能力访问全局管理账簿；被记账人只需是现有系统账号，无需具备管理职权。详见[军团往来账](../features/current/corporation-ledger.md)。

### RequireRole

- 判断用户是否拥有指定职权之一
- `super_admin` 自动通过
- 当前不是数值等级继承模型

### RequireLoginUser

- 判断请求方是否至少拥有一个非 `guest` 职权
- 用于实现 API 文档中的 `Login` 边界
- 适合"任意产品用户可访问"的能力，不再用 `RequireRole(..., user)` 代替
- 当前 `skill-planning` 模块的列表 / 详情与完成度检查接口都属于这条边界
- 不适用于 SSO 首次登录后的 guest onboarding 页面，例如 `/me`、`/sso/eve/characters` 以及 guest 可访问的自助信息页

### JWT-only 自助能力

当前这类路由的共同点是：用户已经完成 SSO 并拿到平台 JWT，但还可能停留在 `guest`。

典型例子：

- `/api/v1/me`
- `/api/v1/me`（`DELETE` 自助注销）
- `/api/v1/sso/eve/characters`
- `/api/v1/sso/eve/bind`
- `/api/v1/sso/eve/primary/:character_id`
- `/api/v1/sso/eve/characters/:character_id`

这类接口主要用于：

- 完成人物绑定与主人物调整
- 让 guest 在准入完成前仍能查看自己的基础信息或自助完成资料
- 允许当前登录用户删除自己的账号，但不能代删其他用户

`/api/v1/info/*` 当前不再属于 JWT-only 自助能力，而是 `RequireLoginUser()` 边界。

### 军团申请与派生 recruiter

入团申请的成员判定读取账号当前全部未删除的绑定人物，任一人物在伏羲（`98185110`）或 FMA（`98824507`）即可使用小号入口；无命中者使用新人入口。该判定独立于全站 `allowed_corporations` 与账号职权，入口资格和后端新建、修改、驳回重提使用同一规则。自助 `/api/v1/admissions/*` 挂在 JWT 基础组，允许 guest；本人历史不依赖当前军团成员资格。

`recruiter` 自动由目标军团的 `Personnel_Manager` 或 `Director` 游戏职权派生，按 user 全部绑定人物汇总。军团职权快照必须记录 `corporation_id`，并与人物当前军团一致；来源为 0 或过期军团时不给审核范围。审核范围来自安装配置的 `organization.admission_targets` 与历史申请目标中实际出现过的军团，不内置任何固定目标 ID；审核权限独立于成员 allowlist。

成功同步角色或军团归属、绑定变化、allowlist 更新及周期自动职权同步会重新计算 recruiter（allowlist 保存后在后台任务中全量重算，不阻塞保存请求；解绑后的重算失败只记录警告，解绑本身已提交）；最后一个合格人物失权／解绑后撤销，仅此派生职权采用添加与撤销语义。同步更新职权缓存、主人物职权及身份钩子，不改变其他手工职权的既有行为。沿用现有 24 小时 ESI 周期，页面和审核动作不实时请求 ESI；游戏撤权最多可能延迟到下一轮成功同步，失败不伪造成功快照。

派生 recruiter 只授权申请审核，不构成成员资格：后端 `HasNonGuestRole` 与 Vue／React 路由判定均忽略它，因此不在 allowlist 内的招新官无法进入 Login 页面；同时持有 recruiter 的 guest 命中 allowlist 时仍按基线规则补为 `user`。

管理端 `/api/v1/system/admissions/*` 从 JWT 基础组单独挂载 `RequireRole(recruiter, admin)`，不经 Login 组，也不继承 system admin 父组。服务重新读取数据库职权及游戏快照，将军团 scope 用于列表、计数、详情、证据和动作。admin／super_admin 绕过军团限制；只有 recruiter 标签或旧 JWT 不足以授权。任何人（含 admin）都不能审核或处理本人申请，因为结案会向处理人发放工资。授权回归用例见 `admission_context_test.go`、`recruiter_role_test.go`、`admission_boundaries_test.go` 与 `admission_routes_test.go`。

申请列表关联人物、详情及私有图片在数据库事务内持有申请行共享锁，直到读取完关联数据；目标和材料修改必须等待同一行锁，防止先授权旧军团再读取新材料的并发泄露。

### RequireCorpCapability

- 判断当前用户主军团策略是否包含指定 capability。
- `super_admin` 自动通过。
- 军团策略 `full_access=true` 自动通过。
- 未命中策略时按 `default_mode` 处理（默认 `allow`，可配置为 `deny`）。
- 该检查必须叠加在 `JWTAuth` / `RequireLoginUser` / `RequireRole` 之后使用，不能替代职权授权。
- 主要业务域后端路由与前端 `meta.corpCapabilitiesAll` / `meta.corpCapabilitiesAny` 必须保持一致，避免"菜单可见但接口 403"或"菜单隐藏但接口可调"。
- capability 目录区分 enforced（已强制）与 reserved（仅注册）；reserved 键不再写库，历史已存的会在 GET 响应中以 `legacy_capabilities` 暴露。`/me.corp_capabilities` 只展开 enforced 集合，前端路由和菜单不得引用 reserved 键。

## 前端路由模式

迁移期间 Vue 和 React 都使用前端静态路由 + `login` / `roles` 元数据模式。Vue 的实现位于 `static/src/router`；React 的实现位于 `static-react/src/app/migration-routes.ts` 和 `static-react/src/auth/route-access-gate.tsx`。

两端的对齐由 migration spec draft 中的并行契约定义，不通过共享代码、共享 manifest 或静态读取另一端源码实现。React capability 与按钮 gate 仍可直接对照后端 enforced capability 目录，因为后端是两端共同的最终鉴权边界。

静态路由模式下的约定：

- `meta.login = true` 表示任意非 `guest` 已登录产品用户可访问
- `meta.roles` 只用于真实的显式职权白名单
- `meta.corpCapabilitiesAll = string[]`：AND 语义的军团能力要求（每个 capability 都需命中）。适合 `shop.order.manage`、`ticket.manage` 这类需要多个管理能力同时满足的路由。
- `meta.corpCapabilitiesAny = string[]`：OR 语义的军团能力要求（至少一项命中）。适合"任一菜单域能力即可访问入口"的路由。
- 旧 `meta.corpCapabilities` 已废弃；不允许在新路由使用，存量路由必须显式拆成 All/Any 之一。
- `meta.requiresNewbro = true` 表示该页面还要求当前用户的新人资格快照为 true
- `meta.requiresMentorMenteeEligibility = true` 表示该页面还要求当前用户的导师学员资格快照为 true
- 不要用 `meta.roles: ['admin', 'fc', 'user']` 之类写法冒充 `Login`
- `skill-planning/skill-plans` 当前使用 `meta.login = true` 提供只读访问，创建 / 编辑 / 删除 / 排序仍依赖页面内 `canManage` 与后端 `RequireRole(admin, senior_fc)` 双层限制
- 某些页面可以对更宽的路由角色集合提供只读入口，但把新增 / 导入 / 编辑 / 删除等变更能力继续收敛到页面内 `canManage*` 判断与后端 `RequireRole(...)` 的双层限制
- `super_admin` 在前端 capability 层自动放行，与后端 `RequireCorpCapability` 保持一致

### 按钮级 capability 门禁

按钮级权限（下单、回复工单、运行任务、调整钱包、导出审计）不能只靠路由 meta，因为路由 meta 只覆盖"是否能看到入口"。具体动作必须有独立的能力 gate：

| 动作 | capability | 说明 |
| --- | --- | --- |
| 商城下单 | `shop.order.create` | 路由只要求 `shop.order.read_self` |
| 工单回复 | `ticket.user.reply` | 路由只要求 `ticket.user.create` |
| 手动运行任务 | `system.task.run` | 路由只要求 `system.task.read` |
| 调整伏羲币余额 | `system.wallet.adjust` | 路由只要求 `system.wallet.read` |
| 审计日志导出 | `system.audit.export` | 路由只要求 `system.audit.read` |
| 工单分类创建、编辑、删除 | `ticket.admin.manage` | 路由只要求 `ticket.manage + ticket.admin.read` |

前端通过 `useCorpCapability`（Vue：`static/src/hooks/core/useCorpCapability.ts`；React：`static-react/src/hooks/use-corp-capability.ts`）读取 session 中的 capability 集合；`super_admin` 短路放行。后端仍是最终权限边界，这里只防止"点击后 403"的体验问题。

React parity 状态：React 与 Vue 共用同一份 enforced capability 目录、同一套 `corpCapabilitiesAll`/`corpCapabilitiesAny` 语义、同一组按钮级 gate。React 替换 Vue 前的不变量已对齐；前端检查只提供 UX 收敛，后端鉴权永远是最终边界。

修改权限时，必须同时考虑：

- 后端路由保护
- 前端路由元数据
- 按钮权限使用点

`新人帮扶 / 导师系统` 模块还有几条额外边界：

- `新人选导师` 不是纯职权权限，而是 `Login + 当前导师学员资格`
- `新人选导师` 页面入口依赖 `/api/v1/me` 返回的 `is_mentor_mentee_eligible` 做路由与菜单过滤；页面加载后仍会读取 `/api/v1/mentor/me` 做二次 UX 校验，后端服务层也会再次校验
- `招新链接` 页面对 `admin` / `super_admin` 额外展示 `全部链接` 与 `链接设置` tab，但这不会扩大非 admin 用户的路由权限
- `导师帮扶` 需要真实系统职权 `mentor`；普通 `admin` 不能访问导师 dashboard 接口
- `导师管理` 页面及其 `设置奖励阶段` tab 仍属于 `admin` 管理面，不是 mentor 的延伸权限

## Super Admin 配置驱动机制

`super_admin` 职权完全由配置文件驱动，不通过任何 API 或 UI 管理：

- 配置位置：`config.yaml` 的 `app.super_admins`，值为 EVE character ID 列表
- 授予时机：首次 SSO 登录创建用户时，若主人物 ID 在配置列表中则直接授予
- 同步时机：每次 SSO 登录时，`SyncConfigSuperAdmins` 检查用户所有绑定人物 ID，任一命中配置则授予，全部未命中则移除
- API 拦截：`SetUserRoles` 对 `super_admin` 职权做静默剥离处理；非 `super_admin` 操作者提交包含 `super_admin` 的请求会被拒绝；`super_admin` 操作者的请求中 `super_admin` 被静默剥离，目标用户已有的 `super_admin` 职权自动保留
- 删除保护：`DeleteUser` 拒绝删除拥有 `super_admin` 职权的用户，且已登记联系方式的用户仅 `super_admin` 可删除
- 前端禁用：职权分配对话框中 `super_admin` 复选框始终 disabled
- ESI 自动映射：自动权限映射逻辑已排除 `super_admin`，不会被 ESI corp role / title 触发

## 当前不变量

The following are not restated from the body above — they are additional constraints or easily missed boundaries:

- 管理员用户列表 `/api/v1/system/user` 的职权展示与接口契约当前只认 `roles[]`，不应再依赖历史单值 `role`
- `/system/basic-config` 页面及 `/api/v1/system/basic-config*`、`/api/v1/system/sde-config` 接口是 `system` 模块中的显式例外，只允许 `super_admin`
- 细粒度权限不能只靠前端控制
- 职权编码以代码常量为准，不以文档中文称呼为准

For super_admin rules, see "Super Admin 配置驱动机制" above. For role assignment rules, see "职权分配权限矩阵" above.

## 仪表盘军团技能达标查询

`/api/v1/dashboard/skill-readiness/*` 为独立的跨用户管理读取边界，要求 Login、admin 与 `menu.dashboard` capability；super_admin 沿用现有角色和 capability 自动放行。admin 目标查询范围为全站有效绑定角色，军团筛选作用于目标角色，不形成新的管理者所属军团授权关系。senior_fc 维护技能方案的权限不包含本接口。个人完成度检查仍只能查询本人绑定角色。当前仅后端接口已交付，前端入口待实现。

队长退税申请入口要求真实 `captain`，只读写本人申请；管理员审批入口仅 `admin` / `super_admin`，不向普通队长开放全量记录。独立 `/system/newbro-settings` 页面配置统一新人资格、税率与允许星系，不扩大基础配置页权限。导师入口资格使用同一新人服务。旧选队长与绑定页面、接口均已移除。

工资设置仅 admin／super_admin 可修改，普通 admin 同时满足 `system.manage`。领取操作工资不依赖管理员身份，仅依赖来源操作授权。军团申请徽章复用审核服务从数据库计算的军团范围，不能根据缓存 recruiter 标签扩大计数范围。
## 公告权限

全站公告对 Login 成员可读，guest 和仅 recruiter 身份不能访问。admin、super_admin、senior_fc 可管理全部公告。隐藏项仅管理者可读，图片随正文权限读取。阅读记录绑定账号 user_id。
