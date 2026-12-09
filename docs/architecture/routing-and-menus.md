---
status: active
doc_type: architecture
owner: frontend
last_reviewed: 2026-11-26
source_of_truth:
  - static/src/router/core
  - static/src/router/routes
  - static/src/router/modules
  - static/src/hooks/core/useCorpCapability.ts
  - static-react/src/app/migration-routes.ts
  - static-react/src/app/route-access.ts
  - static-react/src/auth/route-access-gate.tsx
  - static-react/src/auth/permission-gates.tsx
  - static-react/src/app/page-loaders.ts
  - static-react/src/layout/menu-config.ts
  - static-react/src/components/nav-main.tsx
  - static/src/components/core/layouts/art-menus/art-sidebar-menu
  - static-react/src/stores/sidebar-navigation-store.ts
  - static-react/src/hooks/use-corp-capability.ts
---

# 路由

军团往来账在 Vue 与 React 同步注册 `/system/corporation-ledger`，归入财务菜单。两端均要求 `admin` / `super_admin` 及 `system.manage`，后端契约使用同一权限边界；操作和历史规则见[军团往来账](../features/current/corporation-ledger.md)。

## 前端路由模式

系统使用前端静态路由模式，所有路由定义在前端代码中。

## 前端路由源

Vue 静态模块主要位于：

- `static/src/router/modules/dashboard.ts`
- `static/src/router/modules/operation.ts`
- `static/src/router/modules/skill-planning.ts`
- `static/src/router/modules/info.ts`
- `static/src/router/modules/shop.ts`
- `static/src/router/modules/welfare.ts`
- `static/src/router/modules/newbro.ts`
- `static/src/router/modules/srp.ts`
- `static/src/router/modules/system.ts`

基础静态路由位于：

- `static/src/router/routes/staticRoutes.ts`

React 迁移侧的路由源是 `static-react/src/app/migration-routes.ts`，由 `static-react/src/app/router.tsx` 注册，并通过 `RouteAccessGate` 消费登录、角色、`authList` 和 `corpCapabilitiesAll` / `corpCapabilitiesAny` 元数据。业务页面通过 `page-loaders.ts` 动态导入，静态登录/错误页保持同步加载，避免单一入口包包含全部业务页面。Vue 与 React 共用同一份 enforced capability 目录与同一套 AND/OR 语义。

### 迁移期的实现隔离

Vue 与 React 没有路由、菜单或状态的代码级联系：不共享 manifest、运行时、组件、Pinia/Zustand 状态，也不以 AST、import 或脚本读取另一端的路由源码。两端并行行为的计划和定义只维护在 `docs/specs/draft/frontend-react-migration-plan/`；React 的 `migration-routes.ts`、React Router、Lucide 图标、`nav.*` i18n key、`RouteAccessGate` 和 `buildShellMenuSections` 仍是 React 自己的实现。

修改 Vue 或 React 路由时，先更新 migration spec draft 中的并行定义，再分别修改两端并执行各自的既有验证；CI 不读取或比较 Vue 路由代码。

React 侧边栏按人物持久化手动展开的菜单组；当前路由所属组始终展开，人物切换或退出登录时清空状态。React 不通过隐藏挂载页面树模拟 Vue KeepAlive，筛选、分页等可恢复状态应进入 URL，真正跨页状态才进入 Zustand。

侧边导航超出窗口高度时，鼠标滚轮在导航区域内滚动，滚动到边界不会带动主页面。React 的展开和图标折叠模式均由 `SidebarContent` 负责纵向滚动，头部和用户区保持固定；Vue 由 `ElScrollbar` 负责滚动，内部 `ElMenu` 随内容自然增高，避免嵌套滚动区域截断滚轮操作。

两套前端必须遵守同一组行为约定：

- `meta.login = true` 对应 API / feature 文档中的 `Login`
- `meta.roles` 只表示显式职权白名单
- `meta.corpCapabilitiesAll = string[]`：AND 语义，要求用户命中每一个 capability
- `meta.corpCapabilitiesAny = string[]`：OR 语义，要求用户至少命中其中一个 capability
- 旧 `meta.corpCapabilities` 已废弃；Stage 0A 之后新路由必须显式选择 All 或 Any，避免单一字段在不同路由上承担不同语义
- `super_admin` 在 capability 层自动放行，与后端 `RequireCorpCapability` 对齐
- `meta.requiresNewbro = true` 表示还要通过当前用户的新人大类资格快照检查
- 同一路由不要再用 `meta.roles` 伪装"任意非 guest 登录用户"
- guest 可访问的 onboarding / self-service 页面不要错误标成 `meta.login = true`，因为这会把它们提升为"非 guest 才可访问"
- `meta.isHide = true` 会同时从菜单树、水平菜单和全局搜索中移除该路由入口，但不等于删除路由本身

军团能力路由约定：

- 顶层业务菜单仅在后端路由确实强制对应 `menu.*` 时使用该能力控制入口可见性；没有已强制菜单 key 的域必须以其有效子能力作 OR 门禁。例如 SRP 使用 `srp.user` / `srp.manage`，系统管理使用各系统子能力，不能使用 reserved 的 `menu.srp` / `menu.system` 等键。
- 管理页在菜单能力之外叠加对应管理能力，例如 `ticket.manage`、`shop.manage`、`system.manage`。
- 需要多份管理能力同时满足时（如 `shop.manage + shop.admin.product.manage`）必须用 `corpCapabilitiesAll` 显式声明 AND，而不是依赖隐式行为。
- 前端 capability 只做 UX 收敛；后端必须在对应业务路由上同步使用 `RequireCorpCapability`。
- 配置页展示 capability 时必须使用 i18n 标签，不直接展示 `srp.user`、`menu.srp` 等原始 key。
- 后端 enforced 目录变更时，必须同时更新 Vue 与 React 的 `migration-routes.ts` / `modules/*.ts`，避免双前端能力门禁漂移。
- reserved capability 不得用于路由、菜单或按钮门禁；否则普通用户无法通过策略获得该 key，`full_access` 用户的 `/me` 也不会收到它。

## 左侧导航分区

双端左侧栏依次显示「首页」「舰队与战备」「人物与工具」「成员服务」「军团运营」「系统管理」。分区标题只负责视觉分隔，图标折叠时不显示；区内是直达链接和可折叠菜单组，最多展开一层。Vue 仅在左侧布局使用该分区；顶部、顶部混合和双列布局沿用原菜单层级。

分区属于展示层，不参与路由注册、权限判定或默认路由选择。两端各自复用已有路由的可见性和叶子角标；没有可见页面的组与分区不渲染，组角标汇总当前组内可见页面。公告和名人堂保留直达，控制台在首页直达；报表和设施移至军团运营，新人资格与退税设置归入新人帮扶，URL 与权限保持不变。

## 按钮权限

按钮级权限（下单、回复工单、运行任务、调整钱包、导出审计）必须用 `useCorpCapability` hook 独立 gate，不能只靠路由 meta。Vue 与 React 各自的实现：

- Vue：`static/src/hooks/core/useCorpCapability.ts`
- React：`static-react/src/hooks/use-corp-capability.ts`

两个 hook 暴露相同的三个方法：`hasCapability`、`hasAllCapabilities`、`hasAnyCapability`，且都 `super_admin` 短路放行。Stage 0A 已落地的 5 个按钮 gate：

| 动作 | capability | 说明 |
| --- | --- | --- |
| 商城下单 | `shop.order.create` | 路由只要求 `shop.order.read_self` |
| 工单回复 | `ticket.user.reply` | 路由只要求 `ticket.user.create` |
| 手动运行任务 | `system.task.run` | 路由只要求 `system.task.read` |
| 调整伏羲币余额 | `system.wallet.adjust` | 路由只要求 `system.wallet.read` |
| 审计日志导出 | `system.audit.export` | 路由只要求 `system.audit.read` |

Vue 通过 `v-auth` 或权限 hook 消费 `meta.authList` 语义。React 由叶子 `RouteAccessGate` 把当前路由 `authList` 注入 `RoutePermissionProvider`，页面通过 `PermissionGate` / `usePermission` 消费；权限列表不进入 session，也不会跨路由持久化。`RoleGate` / `useRole` 对应 Vue `v-roles`。按钮 capability 仍通过 `useCorpCapability` 消费军团能力，两类权限不能混用。

## 当前不变量

军团申请在双端新增 `/admissions/new`、`alt`、`history`、`applications/:id` 和 `review`。创建及审核入口使用 admission context，未知／失败时关闭并允许重试，会话或人物信息刷新后重新读取；历史入口始终为已登录 owner 保留。Vue 菜单仅更新可见性，不移除这些路由，以保证资格变化后的历史可达；React route gate 使用同一 context。审核范围最终由服务端执行，详见[军团申请](../features/current/corporation-admissions.md)。

Vue 的 admission context 后台刷新保留当前账号已经取得的结果，合并并发请求；菜单权限未改变时保留菜单对象，不先隐藏再显示子项，申请表单也不因刷新而卸载。请求失败时关闭受限入口；退出或切换账号立即清空结果并忽略旧账号的迟到响应。管理与历史列表沿用 `ElCard`、`ElTabs`、`ArtTableHeader` 和 `ArtTable` 的现有页面样式。

- `招新链接` 页面为 `admin` / `super_admin` 追加 `全部链接` 与 `链接设置` tab，但不新增独立系统管理路由
- `伏羲名人堂` 为顶层直达 `/fuxi-hall`，保留登录及 `menu.fuxi_hall` 门禁；页内管理 tab 仅 `admin` / `super_admin` 可见，无独立管理路由。管理 API 继续由后端管理员权限保护。
- `导师奖励阶段` 不再是独立前端路由；管理员通过 `新人帮扶 / 导师管理` 页面的 `设置奖励阶段` tab 进入该管理能力，路由权限仍由 `newbro/mentor-manage` 的 `meta.roles` 控制
- `伏羲中心 / Fuxi Center` 当前被前端路由标记为 `meta.isHide = true`，因此暂时不在导航和全局搜索中展示，但直达路由仍保留
- 路由改动若涉及权限边界，必须同步更新 API / feature 文档
- 路由架构说明只维护在 `docs/` 中

队长退税申请入口要求真实 `captain`，只读写本人申请；管理员审批入口仅 `admin` / `super_admin`，不向普通队长开放全量记录。独立 `/system/newbro-settings` 页面配置统一新人资格、税率与允许星系，不扩大基础配置页权限。导师入口资格使用同一新人服务。旧选队长与绑定页面、接口均已移除。

工资管理在 Vue／React 的 `/system/salary`，仅 admin／super_admin 并沿用 `system.manage` 能力边界。军团申请 `AdmissionReview`／`/admissions/review` 接入 `admission_pending`，由既有父菜单汇总。详情和 `/admissions/applications/:id/edit` 使用独立路由，编辑入口限 owner 且未已邀请。
QQ 官方机器人的管理页 `/system/qq-official` 在两端系统管理区，仅超管可见，站内写操作仍由生成路由和业务授权保护。参见[功能说明](../features/current/qq-official.md)。

## 军团公告入口

Vue `Announcements` 与 React `/announcements` 在左侧栏的「首页」分区直达；Vue 其他布局仍保留原一级入口。使用 Login 成员门禁，管理按钮仅对 admin、super_admin、senior_fc 显示，后端对写接口独立校验角色。
