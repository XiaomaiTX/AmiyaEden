---
status: active
doc_type: feature
owner: engineering
last_reviewed: 2026-12-13
source_of_truth:
  - server/internal/model/admission.go
  - server/internal/repository/admission.go
  - server/internal/service/admission_application.go
  - server/internal/handler/admission.go
  - static/src/views/admissions/index.vue
  - static-react/src/pages/admissions-page.tsx
---

# 军团加入申请

## 模块目的

独立保存账号向目标军团提交的整单申请、绑定人物、人工处理历史及招新工资依据。与通用工单分开建模，避免其分类、回复和权限语义限制新流程。

## 当前入口

Vue 和 React 均在“军团申请”提供 `/admissions/new`（新人）、`/admissions/alt`（小号）、`/admissions/history`（本人历史）、`/admissions/applications/:id`（详情）与 `/admissions/review`（招新管理）。完整 API 与鉴权边界见[入团申请 OpenAPI 定义](../../../contracts/modules/admissions.yaml)。

## 申请与人工检查

两端的截图选择以站内预览为准，可逐项替换或移除，选择失败时显示错误。文件选择器仅用于选择本地文件；选择图片不代表申请已经提交。React 提交和审核动作使用站内确认框。

申请以账号为单位，从当前安装的 `organization.admission_targets` 中选择一个目标军团，并选择一个或多个已绑定人物。目标按配置顺序提供，每项需要唯一的正整数 `corporation_id` 和非空白的 `display_name`，并可选声明 `required_evidence`（仅允许既有枚举 `launcher`、`seat_profile`，未知或重复类型启动即拒绝）；不内置目标、名称或军团 ID，也不隐式加入主军团。`required_evidence` 缺省或空列表表示该目标不要求任何截图，绝不继承历史两图要求。配置缺失或列表为空时，不开放新人或小号的新申请提交。申请人须完成资料，至少登记 QQ 或 Discord；只有 Discord 也可申请。联系人沿用账号绑定规则，不为每个人物分别填写。

两端表单的“本单加入人物”使用自适应多列胶囊圆角选择框，单项约44px高，显示28px圆形人物头像与名称，不展示人物ID；整项可点击并支持键盘多选。可选人物使用接近主题蓝的浅蓝色底色，选中后加强蓝色边框并显示勾选，已在目标军团的人物置灰禁选；切换目标军团清空本次勾选。

目标选项使用安装配置的名称和 ID，表单按目标公开的 `required_evidence` 渲染必交材料。新申请默认使用列表中的首个目标；编辑时仅在原目标仍开放的情况下预选原目标，否则必须显式选择一个仍开放的目标才能保存或重提。新人表单不重复展示账号联系资料；仅要求 `seat_profile` 时显示 SeAT 操作说明。两端不内置教程图；配置 `organization.links.recruit_guide` 时在说明下方显示可选“申请说明”外链。“联盟SeAT”链接来自安装配置 `organization.links.seat_directory`，未配置则不显示链接，不回退旧站点。要求内的截图上传标签以红色 `*` 和“必填”标明必交；账号只有 Discord 仍可申请，后端联系方式资格不变。

小号 SeAT 绑定提醒仅显示在申请人的填写及编辑表单中，审核详情不显示。联盟 SeAT 链接同样只使用本安装配置的 `seat_directory`，未配置时隐藏。全部小号须绑定联盟 SeAT，无需全部绑定军团 SeAT；可只选择一个已绑定本网站的小号提交，在选填申请备注中列出其余小号及具体情况，由招新官人工核对并一起批准。备注不自动创建人物绑定、人物占用或游戏邀请，也不把备注中的名字当成已验证身份。招新管理列表不显示单条申请的邀请操作说明。

小号申请的 multipart `payload` 支持 `note`（省略或空串表示无备注），首尾空白在服务端去除，最多 2000 个 Unicode 字符；新人申请不接受非空备注。创建、编辑和驳回重提均保存备注，清空后保存可删除旧备注；本人历史、审核列表及详情返回 `note` 字符串，详情与列表保留换行显示。处理事件和审计快照沿用整单快照保存对应版本的备注。`admission_application` 各列（含 `note` 与 `required_evidence`）由 `server/bootstrap/db.go` 的 AutoMigrate 按当前模型建立；新写入一律保存 JSON 数组快照（可为 `[]`）。旧库缺失的 `required_evidence` 列由一次性升级 SQL 补列并按原要求显式落地旧行（新人 → 两种截图，小号 → 空数组），运行代码不把缺失快照猜成任何历史默认（见[3.0.0 手动升级指南](../../guides/generalization-upgrade.md)）。

新成员申请快照同时要求登录器与 SeAT 两种截图时，待处理审核区提醒审核员比对截图中的人物数量及逐一对应关系；缺漏时联系申请人补全绑定，缺漏较多或拒绝补全时可驳回。该提醒不显示在小号审核区或列表中。

账号当前绑定的任一未删除人物属于当前安装配置 `organization.admission_targets` 中的任一申请目标军团，即为本模块的成员：成员使用小号入口，非成员使用新人入口。申请资格只使用配置的申请目标军团，不复用全站准入配置 `allowed_corporations`，避免其他获准使用网站的军团成员绕过新人材料要求。主人物、展示职权（包括管理员）均不替代该判定。入口资格和后端新建、修改、驳回重提共用同一成员判断，后端以提交时绑定人物的本地军团归属重新校验；资格未知或读取失败时隐藏创建入口，允许重试。资格变化不剥夺本人历史读取权。

新人申请的必交材料由所选目标提交时冻结的 `required_evidence` 快照决定，取值为既有枚举内的任意子集，人工核对，无 SeAT API、OCR 或技能点自动判定：

1. `launcher` 游戏登录器截图：核对登录器所有人物均已绑定到联盟 SeAT。
2. `seat_profile` 联盟 SeAT 完成页截图：用于人工核对绑定人物和联系方式。

原军团的 700 万技能点等人工准入标准不作为新安装默认规则；当前服务端没有按技能点自动拒绝申请的逻辑，具体人工标准由本军团另行说明。

新申请在创建时保存当时的目标材料要求快照；此后修改配置不会隐式改变在途或历史申请。同一目标内编辑或驳回重提沿用原快照；显式更换目标时改用新目标当前配置的要求并重写快照。新处理事件与审计同时记录当次有效材料要求，后续切换目标不改写此前事件文本。旧库升级时缺失快照的申请由一次性 SQL 按原两种截图显式落地（见[3.0.0 手动升级指南](../../guides/generalization-upgrade.md)）；运行代码对无快照记录返回空要求，绝不把缺失快照猜成历史两种截图。快照之外的已上传图片保留为历史材料，不自动删除，也不阻碍后续校验；切换到空要求的目标后旧图仍可留存查阅。小号申请不接收材料，快照恒为空数组。`GET /admissions/context` 的每个目标公开其 `required_evidence` 数组；申请投影（列表、详情、写响应）返回有效 `required_evidence`。

不存在独立的 QQ、Discord 或技能点上传项。小号免截图，表单显示红色 SeAT 绑定提醒。表单勾选的人物须先在“人物管理”通过 EVE SSO 绑定到同一账号；小号可只勾选一个人物，其他小号在备注中列出。已在目标军团的人物不能重复提交，但等待处理期间实际入团不阻止招新官登记原单。

审核人读取待处理申请时，系统按本地[联盟黑名单](administration.md#联盟黑名单)比对申请人：
- 人物取本单人物与账号当前绑定人物的并集，按 character_id 精确匹配；
- QQ、Discord 取本单快照与账号当前联系方式的并集，按黑名单的同一规则规范化后精确匹配：Discord 不区分大小写、忽略开头 `@`，QQ 不做前缀或子串匹配；
- 账号已删除时只比对申请快照。

比对在读取时计算、不落库；invited、rejected 申请不再比对。

黑名单筛查使用本安装配置的来源和已发布的本地镜像，不设额外功能总开关。Reject 分支不筛查，不受名单可信度影响。

名单可信时才据以筛查邀请：登记 **Invited** 在处理事务内、任何写入之前做严格比对，只认与本安装配置来源（`blacklist.google_sheet_id` 构造的导出地址指纹）一致、由该来源最新一次尝试成功发布且完整（`lookup_failed = 0`）的镜像。可信命中返回 `admissions.errors.blacklisted`，不能登记 Invited。**没有配置来源（`blacklist.google_sheet_id` 为空）表示本安装不使用黑名单：邀请不做筛查、直接允许**，读取也不返回 `blacklist_screening`。配置了来源但没有可信镜像（从未刷新、来自其它来源、最新尝试失败或仍在执行、结果不完整）返回 `admissions.errors.blacklistSnapshotUnavailable`，拒绝本次邀请，不能被当成“未命中”放行。配置了来源但值非法（例如 `blacklist.google_sheet_gid` 非数字）不是“未配置”，属于配置错误：返回 `admissions.errors.blacklistSourceUnconfigured` 拒绝邀请并明确提示，而不是当成不适用静默放行。上述拒绝都在写入前返回错误：申请保持 pending，版本、处理人快照、处理历史、人物占用、工资、钱包流水与审计均不变。

审核列表与详情使用与登记 Invited 相同的镜像可信条件，并返回 `blacklist_screening`：

- `available`：镜像可信，列表用 `blacklisted` 标记是否命中，详情用 `blacklist_hits` 列出命中；未命中不保证可邀请，登记时仍会重新筛查。
- `unavailable`：来源已配置但非法，或没有可信镜像。列表和详情仍可读取，`blacklisted` 为 `false`、`blacklist_hits` 为空，不显示旧镜像中的命中；此状态不是核验通过。来源未配置表示本安装不使用黑名单：不返回 `blacklist_screening`，不筛查、不标记。实际数据库错误仍使读取失败，不转换为 `unavailable`。

两端不再内置教程图；申请说明复用公开配置 `organization.links.recruit_guide`（`/api/v1/public` 的 `links.recruit_guide`）：配置了则在 SeAT/小号提示下方显示本地化"申请说明 / Application guide"外链，未配置则隐藏，且不作为必填材料。

## 使用步骤

申请人绑定人物并完成联系方式后，从对应入口选择目标及本单人物。新人按申请快照上传全部必交材料，提交后在本人历史查看。新人与小号申请首次提交及补正重提前，表单弹窗提示申请人先在游戏内向目标军团提交入团申请并确认已完成，取消则不提交；修改 pending 申请不再询问。该确认仅为前端提醒，后端不校验游戏内申请。pending 可修改；rejected 允许修改并以原 ID 补正重提；已过期材料必须在重提时按快照重新上传全部要求图片。重提保留此前的驳回记录。invited 只读，无撤回入口。

招新官在管理页按状态、申请种类、目标筛选，查看全部人物、联系人和证据。在游戏内完成本单全部邀请后登记 **Invited**；或填写必填原因后 **Reject**。网站不调用游戏邀请接口，也不支持部分人物结案。冲突时刷新当前版本再处理；新人申请遇钱包禁用时按提示联系超管调整军团钱包策略后重试。

## 数据与状态

| 表 | 职责 |
| --- | --- |
| `admission_application` | 账号、申请种类、目标军团、当前状态、版本、提交联系人及处理人快照、结案／证据期限、材料要求快照（非空 JSON 文本快照，由手动升级落地旧行） |
| `admission_character` | 本单人物 ID 与名称快照 |
| `admission_character_claim` | pending 人物占用；人物 ID 唯一，结案释放，重提重新取得 |
| `admission_evidence` | 独立存放压缩 JPEG 与尺寸元数据，不在列表加载图像 |
| `admission_processing_event` | 每次处理／补正的版本和快照，不复制图片 |
| `admission_salary` | 每申请至多一笔工资及唯一钱包流水关联 |

状态为 pending、invited、rejected。pending 可编辑，rejected 可编辑并以原 ID 重提到 pending；invited 为申请人不可修改的最终结果。每次写入必须检查提交版本；行锁和条件更新防止旧审阅结果覆盖新材料。

## 权限边界

服务负责 owner、成员资格和目标军团审核范围校验。列表先附 owner 或军团 scope 再计数、分页；无审核 scope 时拒绝管理请求。不能把全局 recruiter 标签当成全部军团的读取授权。申请人（含 admin）不能审核或处理本人申请：详情对 owner 不返回审核动作，本人待处理申请不计入审核徽章。派生 recruiter 只授权审核，不构成网站成员资格。派生权限、来源军团校验、管理员绕过及 24 小时时效以[权限架构](../../architecture/auth-and-permissions.md#军团申请与派生-recruiter)为准。

移除目标或清空目标列表不会删除已有申请。审核候选军团包括当前配置目标和已有申请中的目标；原有权限允许的审核人仍可读取和处理这些申请，但配置或历史记录本身不授予额外审核权限。

只有当前用户有权审核且不是本人提交的 pending 申请才返回 `blacklist_screening`。本人历史、本人详情、审核列表中的本人行及非 pending 申请均不筛查、也不返回该字段；列表的 `blacklisted` 保持 `false`，详情的 `blacklist_hits` 保持为空数组。

列表读取人物、详情读取关联记录、私有图片读取 bytes，均在事务中持有申请行的共享锁。目标军团与本次授权必须在整次读取期间保持一致，避免申请人同时修改目标／材料时，旧军团审核者读到新军团材料。修改、处理及清理使用同一申请行的排他锁；PostgreSQL 并发回归覆盖三种读取路径。

## 工资与证据期限

招新工资只奖励新成员入团：仅新人申请按工资管理的招新类别逐单计薪（严格读取显式配置，缺行不发薪，0 停发），收款人为实际登记 Invited 的处理人，包含 admin／super_admin。小号申请的申请人已是成员，登记 Invited 不计薪、不写工资行或钱包流水，也不受 `wallet.user.enabled` 限制。申请、人物占用释放、工资、钱包流水、处理历史及必需审计在同一事务中提交。重复或并发请求至多成功一次；任一步失败不结案、不发薪。新人申请在显式配置了正金额且 `wallet.user.enabled` 禁用时整单保持 pending，Reject 不受该发薪限制。缺行或显式 0 的邀请正常结案、不发薪、不补写默认配置，也不形成待补工资。流水类型见[交易与钱包](commerce.md#招新官工资)。

浏览器先压缩，服务器再次验证 PNG／JPEG 并重新编码，只保存最长边 1280px、JPEG 质量 70 的图片；每图最多 2 MiB，multipart 请求体最多 5 MiB。服务器限制解码尺寸、像素数并去掉原始元数据。私有证据必须携带 JWT，经 owner／目标军团授权读取，响应 `private, no-store`；列表和审计不包含图片 bytes，公开 uploads 无证据路径。

从 Invited／Reject 结案时间起保留三个 UTC 自然月，目标月份没有对应日期时截到月末。rejected 仅编辑不延长期限，重新提交才清除旧期限。到期读取立即拒绝，日常清理任务删除图片，申请、人物、处理历史、工资和审计继续保留；任务与重提使用同一申请锁，避免清理新材料。频率及重试见[任务管理](task-manager.md#申请证据清理)。教学静态图不参与清理。

## 部署、切换与回退

六张申请表随 `server/bootstrap/db.go` 的 AutoMigrate 在当前模型下建立，启动不再改写工单分类。旧加团工单分类的停用由工单服务在运行时按 `retired_admission` 标记与旧名称共同强制；见[工单切换](ticket-system.md#加团工单切换)。成员允许列表的实际配置键为 `app.allow_corporations`，仅决定网站准入；申请成员资格另由 `organization.admission_targets` 的申请目标判定，部署时两项分别显式核对、不得混用，不默认加入任何原军团或新手团 ID。此检查不改变招新官按目标军团职权派生的审核范围。军团职权来源新增字段默认为 0，旧快照在下一次成功 ESI 同步补齐前不授予招新审核范围；不人为缩短现有 24 小时周期。

回退应用版本时保留申请、证据、工资、审计及新列，不执行破坏性降级。旧二进制不理解永久停用标记，因此回退期间必须维持旧分类 disabled，并阻止通过分类管理恢复其创建路径。不要把旧工单迁移成申请或补发工资，也不要把取消新入口视为恢复旧加团工单的授权。

## 持久设计与不变量

- 一份申请对应一个 user、一个目标军团、一个或多个人物；数据库限制同一 user 同时至多一份 pending 新人单。
- 人物占用独立采用唯一键，避免并发先查再写产生多个可独立处理的副本；失败与申请变更同事务回滚。
- 工资表以申请 ID 为主键，钱包流水关联另加唯一约束。钱包 ref_id 本身不保证唯一，不能取代工资约束和申请行锁。
- 图片与申请／处理／工资表分离，使证据到期后可以删除 bytes，仍保留业务结果、处理快照和计薪依据。
- additive 迁移可重复执行，回退应用不应删除已有申请、工资或审计数据。
- 登记 Invited 在处理事务内重新比对黑名单，位置在绑定人物校验之后、任何写入之前，因此页面打开后刷新的黑名单同样生效。命中返回 `admissions.errors.blacklisted`，申请保持 pending，版本、处理历史、工资和钱包流水均不变。
- 严格筛查不论申请数量，至多执行三次不加锁的批量查询：绑定人物、账号联系方式，以及在同一条查询中判定镜像可信度并读取匹配条目。列表不产生 N+1；只读路径不复用带 `FOR UPDATE` 的处理查询。

## 主要代码文件

- `server/internal/model/admission.go`
- `server/internal/repository/admission.go`
- `server/bootstrap/db.go`（申请表随当前模型 AutoMigrate 建立）
- `server/internal/service/admission_application.go`、`admission_evidence.go`、`recruiter_role.go`、`blacklist_match.go`
- `server/internal/handler/admission.go`、`server/jobs/admission_evidence_cleanup.go`
- `static/src/views/admissions/`、`static-react/src/pages/admissions-page.tsx`

验证与工具要求见[测试与验证规范](../../standards/testing-and-verification.md)。

## 详情、编辑与待处理提示

详情始终只读，审核人仅可登记“已邀请”或“拒绝”。申请人从本人历史进入独立 `/admissions/applications/:id/edit` 编辑页；已邀请后不可编辑，驳回后仍可修改重提。页面不重复侧边导航，也不显示工资金额／工资处理人。

列表的“查看详情”与本人历史的“修改申请”均为按钮。小号申请免截图核对，招新管理列表在待处理小号行的“查看详情”前提供“已邀请”按钮，确认后按该行版本直接登记，无需进入详情；与详情处理相同，版本已变化时不提交，确认框不显示工资。新人申请和驳回仍须进入详情处理；包含当前用户自己人物的申请不显示列表邀请入口，后端仍拒绝处理本人申请。

黑名单核验在两端前端表现一致：

- 详情：命中时审核卡片顶部显示红色提示，逐条列出类型、值（人物显示为“名字（ID）”）和黑名单理由，理由保留换行。`unavailable` 时改为显示核验不可用的警告，不列出旧命中。两种情况均禁用“已邀请”，“拒绝”照常可用。
- 列表：招新管理在状态旁显示红色“黑名单”标签（命中）或核验不可用的警告标签（`unavailable`）；该行若有列表“已邀请”按钮，两种情况均禁用。
- 处理失败：后端返回 `admissions.errors.blacklisted`（例如打开页面后黑名单刚刷新）时，页面显示本地化提示并重新加载详情或列表，以反映当前核验结果。

全局 `admission_pending` 仅统计当前用户可审核军团内的 pending 申请，在“招新管理”及“军团申请”父菜单显示红色数字；其他军团申请不计入，零值或无权限不显示。创建、修改重提和处理成功后刷新提示，失败不影响已完成的业务。

Vue 在军团申请路由切换时重新读取申请上下文与资格，手动刷新和提交后刷新沿用同一 store 的并发请求合并。
