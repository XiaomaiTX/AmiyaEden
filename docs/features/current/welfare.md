---
status: active
doc_type: feature
owner: engineering
last_reviewed: 2026-07-22
source_of_truth:
  - server/internal/router/router.go
  - server/internal/service/welfare.go
  - server/internal/service/sys_wallet.go
  - static/src/api/generated/client.ts
  - static/src/views/welfare
---

# 军团福利模块

## 当前能力

- 管理员福利定义 CRUD（创建、编辑、删除、列表）
- 管理员可拖拽调整当前页内的福利顺序，也可直接编辑 `sort_order` 做跨分页排序
- 福利定义支持可选整数配置 `pay_by_fuxi_coin`：当 `0 < pay_by_fuxi_coin < 当前自动审批阈值` 时，资格校验通过的申请会在提交时自动发放；其余大额或非伏羲币福利仍走人工审批发放，且发放时始终按当前配置计算伏羲币
- 福利自动审批阈值通过 `system_config.welfare.auto_approve_fuxi_coin_threshold` 持久化；读取严格不播种：缺行、无效值或读取失败按 `0`（关闭自动审批）处理，不再隐式继承旧默认 `500`，管理员显式保存过的值（含 `0`）原样保留；管理员可在 `/welfare/settings` 的“自动审批配置” tab 调整
- 按人物发放且附带伏羲币的福利受多人物奖励限制：同一用户对同一福利的申请按数量递减奖励（默认前 3 个 100%、第 4–6 个 50%、其余 0%），参数与 PAP 兑换页面共享，详见 `docs/features/current/pap-exchange.md`
- 两种发放模式：按自然人（per_user）、按人物（per_character）
- 可选技能计划检查：可关联多个军团技能计划，技能合格才允许申请
- 可选人物最大年龄限制（max_char_age_months）：可与 per_user / per_character 一起使用。系统会先按用户检查任一人物年龄，若任一人物超龄则该福利对该用户不可申请；若通过，再继续按发放模式筛选人物
- 可选军团舰队 PAP 门槛（minimum_pap）：若设置为大于 0 的值，申请人需拥有军团舰队 PAP 总数大于该值才可申请
- 可选伏羲军团服役年限门槛（minimum_fuxi_legion_years）：若设置为大于 0 的值，申请人任一绑定人物的当前范围累计军龄达到该值即可申请（用户级规则，不要求主人物）；累计时长由 ESI 刷新队列持久化的 `character_corporation_history` 行集按安装配置的军团范围推导并写入 `eve_character.tenure_days`，随值记录 `tenure_scope_version`，不要求连续；资格判断与名人堂、SSO 人物资料共用 `utils.EffectiveTenureScopeVersion` / `utils.ScopedTenureDays` 同一口径，范围为空、无同步值或版本不一致一律按未知拒绝，绝不回退旧 `fuxi_legion_tenure_days` 列；未达到时该福利仍保留在“申请福利”页，但会灰显并禁用申请按钮
- 可选证明图片要求（require_evidence）：管理员可要求申请人上传图片作为证明，并可上传示例图片供参考
- 用户自助申请福利，系统自动判断资格
- 我的福利页会把当前可申请的福利和“未达到条件”的技能门槛福利一起展示；未达到条件项会灰显，只有当人物年龄符合限制时才会出现
- 若福利要求证明图片，申请时弹窗提示上传；弹窗内同步展示管理员上传的示例图片
- 若福利因技能规划未满足而暂不可申请，前端提示会列出对应的技能规划名称
- 我的福利页面顶部提供前往技能规划完成度检查页的提醒链接
- 导航栏福利徽章数使用进程内缓存；只会在用户进入“我的福利”页拉取 `/welfare/eligible` 成功后刷新，并在成功提交福利申请后尽力更新。普通 `/badge-counts` 请求本身不会重新计算福利资格；服务重启后或缓存条目过期后计数可为空
- 申请状态流转：默认 `requested → delivered / rejected`；但当 `0 < pay_by_fuxi_coin < 当前自动审批阈值` 且申请人资格校验通过时，申请会直接写入 `delivered`。管理员点击人工发放时，系统会按发放当下的福利配置和用户数据重新检查资格；不满足时申请自动进入 `rejected`，不会执行钱包入账、管理员奖励或发放邮件。
- 当福利当前配置 `pay_by_fuxi_coin > 0` 时，福利发放会同步给申请人钱包入账，流水 `ref_type = welfare_payout`；小额伏羲币福利会在申请提交事务内直接完成这一步
- 人工成功发放后，所有有权限的操作人按工资管理的福利类别逐份领取工资（默认 10，0 停发）；系统自动发放不计薪。详见 [工资管理](operation-salaries.md)。
- 审批端执行 delivered 后，系统会以发放福利官的主人物为发件人异步尽力发送一封双语游戏内邮件；若发件人未绑定可用主人物、未授权 `esi-mail.send_mail.v1` 或 ESI 发送失败，不影响发放结果，也不会阻塞继续审批下一条申请
- 我的福利页面"已领取福利" tab 展示审批福利官昵称；系统自动发放的小额伏羲币申请该列为空
- 福利审批页面：福利官/管理员浏览待发放申请，执行发放或拒绝操作；待发放列表展示申请人上传的证明图片缩略图，并支持原页预览，行悬停时展示福利描述；历史记录不展示也不查询证明图片。`0 < pay_by_fuxi_coin < 当前自动审批阈值` 的小额伏羲币申请不会进入待发放队列，历史记录中的“福利官”列显示为“系统”
- React 审批页分别保留待发放和历史记录的页码、加载结果及错误。关键词只筛选历史记录并重置历史页码；任一列表失败可单独重试。发放、拒绝和删除均在站内确认框核对申请人和福利项目。
- 福利审批页面的人物列提供共享内联复制按钮，便于复制申请人物名
- 管理员可导入历史已发放记录，按行粘贴人物名和 QQ 号生成 delivered 记录
- 福利存在申请记录时禁止删除

### 申请资格判断

- **按自然人（per_user）**：若已有任何申请记录的 QQ 或 DiscordID 与当前用户匹配，则不可申请
- **按人物（per_character）**：若已有任何申请记录的 character_id 或 character_name 与人物匹配，则该人物不可申请
- **技能计划检查**：
  - per_user + 需要技能计划：至少一个人物满足至少一个关联技能计划即可
  - per_character + 需要技能计划：仅满足技能计划的人物可申请
- **前端展示规则**：
  - 人物年龄不符合限制的福利不显示
  - 仅因技能不足暂不可申请的福利会保留在“申请福利”页，并以灰显状态展示
- **人物年龄限制**（可选，适用于 per_user / per_character）：先按用户检查任一人物年龄（基于 ESI 生日），若任一人物超过限制月数则该福利对该用户不可申请；若通过，再继续按发放模式筛选人物。人物生日在首次检查时从 ESI 获取并持久化到 eve_character 表
- **军团舰队 PAP 门槛**（可选，适用于 per_user / per_character）：若设置为大于 0 的数值，则申请人需拥有军团舰队 PAP 总数大于该值；未达到时该福利仍保留在“申请福利”页，但会灰显并禁用申请按钮
- **伏羲军团服役年限门槛**（可选，适用于 per_user / per_character）：若设置为大于 0 的数值，则申请人任一绑定人物达到门槛即可（用户级规则）；系统由 ESI 刷新队列把人物完整的 corporation history 持久化到 `character_corporation_history`，再按 `organization.tenure.corporation_ids` 配置的军团范围推导累计天数写入 `eve_character.tenure_days`（随值记录 `tenure_scope_version`）供福利资格判断直接读取，不再在请求路径上回源 ESI，也不回退旧 `fuxi_legion_tenure_days` 列

### 申请记录模型（WelfareApplication）

- `welfare_id`、`user_id`、`character_id`、`character_name`、`qq`、`discord_id`
- `evidence_image`：申请人上传的证明图片 URL（可选，当福利 require_evidence=true 时必填）
- `status`：requested / delivered / rejected
- `reviewed_by`、`reviewed_at`：审批人和审批时间；系统自动发放的小额伏羲币申请会写入 `reviewed_at`，并保持 `reviewed_by = 0`
- 历史导入记录允许 `user_id` 为空；当前导入格式保存 `character_name` 与 `qq`

## 入口

### 前端页面

- `static/src/views/welfare/my` — 我的福利（所有已登录用户）
  - 申请福利 tab：显示可申请的福利，per_character 每个人物独立一行
  - 已领取福利 tab：分页显示申请记录及状态
- `static/src/views/welfare/approval` — 福利审批（福利官、管理员）
  - 待发放 tab：显示仍需人工处理的 requested 申请，支持发放/拒绝操作
  - 历史记录 tab：显示已发放/已拒绝的申请记录，并支持按人物名、昵称或 QQ 搜索
- `static/src/views/welfare/settings` — 福利设置（福利官、管理员）；管理员额外可见“自动审批配置” tab，用于维护自动审批伏羲币阈值

### 后端契约

[福利管理与申请 OpenAPI](../../../contracts/modules/wallet-welfare.yaml)、[证明图片上传 OpenAPI](../../../contracts/modules/uploads.yaml)。

审批使用稳定的资格原因码供前端本地化展示。证明图片不写入文件系统，随业务记录入库。

## 权限边界

- 军团福利导航栏要求 `Login`（guest 不可见）
- 我的福利页面及用户端 `/welfare/*` 接口要求 `Login`
- 福利审批页面要求 `welfare` 或 `admin`；历史记录删除按钮及对应接口仅 `admin`
- 福利设置页面路由要求 `welfare` 或 `admin`；福利列表接口 `/system/welfare/list` 也要求 `welfare` 或 `admin`
- 福利设置页的“自动审批配置” tab 及 `/system/welfare/settings` 接口仅 `admin`
- 福利设置页面写操作（创建、编辑、删除、导入、排序）及对应后端接口要求 `admin`
- `welfare` 职权（福利官）为系统默认职权，优先级 50

## 升级说明（军龄范围口径）

- 福利军龄门槛、名人堂展示与 SSO 人物资料的 `tenure_days` 共用同一口径：有效范围来自显式配置的 `organization.tenure.corporation_ids`（旧实例应配置为其原本结算军龄的军团，例如伏羲军团 `98185110`）；范围为空时所有军龄一律按未知处理，福利门槛一律不满足。
- 门槛是用户级规则：申请人任一绑定人物达到门槛即满足，不要求主人物达标，也不按多个人物拼凑时长。
- 旧实例升级步骤：升级前显式配置原军团范围 → 触发 `character_corporation_history` ESI 刷新任务重算（周期队列或管理端手动运行）→ 抽查确认 `eve_character.tenure_days` / `tenure_scope_version` 与当前生效版本一致且数值合理，再恢复有军龄门槛福利的交付审批。
- 重算并抽查通过前必须暂停存量 `minimum_fuxi_legion_years > 0` 福利的交付审批：人工发放会按当前范围实时复核资格，军龄未同步到当前版本的待发放申请会被自动改为 `rejected`（结果 `auto_rejected`、原因 `minimum_fuxi_legion_years`），而不只是暂时不可发放；该重审是既有实时规则，不为升级保留旧口径或批量豁免。

## 关键不变量

- 不论按自然人还是按人物发放，`requested` 和 `delivered` 记录都不允许重复申请；`rejected` 记录不占用资格，用户在重新满足当前条件后可再次申请
- per_user 去重基于 QQ / DiscordID 匹配（非 user_id），要求用户至少设置一个联系方式
- per_character 去重基于 character_id 和 character_name
- 申请提交与人工发放时服务端都会复核资格，防止并发竞态及条件变更后继续发放
- 伏羲军团服役年限检查为用户级规则：申请人任一绑定人物达到门槛即可，按单个人物的累计服役时长判断，不要求任职区间连续；该人物的累计服役时长由 `character_corporation_history` 按当前配置范围推导并缓存到 `eve_character.tenure_days`（随值记录 `tenure_scope_version`）；Hall、福利与 SSO 人物资料经 `utils.EffectiveTenureScopeVersion` 与 `utils.ScopedTenureDays` 共用同一口径，范围为空、无同步值或版本不一致时一律视为未知并按未达标处理，绝不回退旧 `fuxi_legion_tenure_days` 列
- `pay_by_fuxi_coin` 使用发放当下的福利配置，不在申请记录里冻结快照；自动审批是否生效同时取决于 `system_config.welfare.auto_approve_fuxi_coin_threshold` 的当前值；按人物发放且附带伏羲币的福利还会按当前 `multichar.*` 层级配置乘算奖励倍率；小额伏羲币福利的“发放当下”就是申请提交事务本身
- 当 `pay_by_fuxi_coin > 0` 且申请记录包含 `user_id` 时，福利发放会在同一事务内写入一条 `wallet_transaction`，`ref_type = welfare_payout`
- 福利操作工资在申请最终发放事务中写入 `wallet_transaction`，`ref_type = welfare_delivery_salary`；普通福利官与管理员同额，0 不写工资流水，失败回滚发放。
- 当福利官在审批端执行 `requested -> delivered` 成功后，服务会异步尽力向申请人主人物发送一封双语发放通知邮件，发件人为执行发放的福利官主人物；邮件失败只记录告警、不回滚发放，也不阻塞审批端继续处理下一条申请
- 申请进入 `delivered` 状态后，服务会清空 `evidence_image`；后续审批历史查询不会读取证明图片字段
- 福利审批接口的成功响应包含处理结果 `outcome`；当人工发放触发资格复核失败时，服务以 `auto_rejected` 成功结果返回，并附带 `eligibility_reason`。异步发放邮件路径下成功响应不等待即时邮件结果；具体字段以代码契约为准
- 导入历史福利记录只写福利申请历史，不补写 `welfare_payout` 钱包流水
- 技能计划检查复用 skill_plan 模块，福利定义通过 welfare_skill_plans 关联表支持多技能计划
- 福利设置列表按 `sort_order ASC, id DESC` 排序；当前页拖拽只重排该页已有排序区间，跨分页移动依赖显式 `sort_order`

## 主要代码文件

- `server/internal/model/welfare.go`
- `server/internal/model/eve_character.go`
- `server/internal/repository/welfare.go`
- `server/internal/service/welfare.go`
- `server/internal/handler/welfare.go`
- `server/internal/router/router.go`
- `static/src/api/generated/client.ts`
- [React 生成客户端](../../../static-react/src/api/generated/client.ts) — 福利操作与契约类型
- `static/src/views/welfare/`
- `static/src/locales/langs/zh.json` (welfareMy, welfareApproval namespaces)
- `static/src/locales/langs/en.json` (welfareMy, welfareApproval namespaces)

## 前端实现映射（迁移期）

- Vue 当前实现位于 `static/src`。
- React 已承接我的福利、福利审批和福利设置页面；自动审批配置的权限和文案必须与本文保持一致。
- React 类型、API wrapper 和页面状态以迁移基线为准。
