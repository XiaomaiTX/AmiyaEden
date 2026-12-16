---
status: active
doc_type: feature
owner: engineering
last_reviewed: 2026-12-09
source_of_truth:
  - server/internal/router/router.go
  - server/internal/service/srp.go
  - server/internal/service/auto_srp.go
  - server/internal/repository/srp.go
  - server/internal/repository/killmail.go
  - server/jobs/auto_srp_schedule.go
  - server/pkg/eve/esi/task_corp_killmails.go
  - static/src/api/generated/client.ts
  - static/src/views/srp
---

# SRP 模块

## 当前能力

- 舰船价格表查询；`admin` 与 `senior_fc` 可维护、删除，`srp` 可只读查看
- 个人补损申请提交
- 我的补损申请列表；展示审核状态、审批备注、发放状态与最后处理人昵称
- 我的 KM、按舰队筛选 KM、KM 详情
- 管理端手动自动审批符合规则的待审批申请，`admin` 也可操作
- SRP 管理列表的人物列提供共享内联复制按钮，便于复制申请人物名
- 审核列表、审核详情、审核通过 / 拒绝，`admin` 也可操作
- 管理端审核列表按「待处理 / 发放记录」tab 分组，并将 tab 条件传给 `/srp/applications`
- 单条发放补损，`admin` 也可操作
- 人工最终发放按成功操作给操作人计薪，单笔发放一次、整批发放一次均只计一份工资，与申请数量无关。金额由[工资管理](operation-salaries.md)设置；初审和系统自动发放不计薪。工资与发放结果同事务提交，工资入账失败时整体回滚。
- 管理端批量发放补损汇总、按用户批量发放补损，`admin` 也可操作
- 管理端待处理 tab 支持切换「伏羲币补损 / 手动打钱」两种发放模式，默认使用手动打钱；伏羲币补损按批准时锁定的安装汇率结算，锁定汇率需要安装显式配置 `currency.isk_per_credit`
- SRP 发放成功后会以 best-effort 方式尝试发送 EVE 游戏内邮件通知
- 若发放本身成功但邮件发送失败，管理界面会继续显示发放成功，并额外弹出一条包含后端错误内容的警告提示

## React 管理端发放范围

- 待处理与发放记录分别分页。列表筛选只影响浏览，不限定发放集合。单条操作对应当前申请；按用户操作位于用户汇总区，标记该用户全部已批准未发放申请为手动打钱；全量操作则将所有用户的已批准未发放申请以伏羲币发放。
- 批量确认前重新读取服务端汇总，显示范围、笔数、ISK 合计、发放方式和操作工资。零笔不提交。汇总不含每笔锁定汇率，不能按当前汇率推算伏羲币合计；以服务端结算结果为准。确认不是锁定快照，实际集合由提交时的服务端事务确定。

## 前端金额展示

- SRP 页面中的 ISK 展示统一使用 smart abbreviation style。
- SRP 价格维护、舰队配置等“以百万为输入单位”的编辑器，统一复用共享的 `iskToMillionInput` 与 `millionInputToIsk`，不再各自维护换算逻辑。
- 伏羲币发放金额不属于 ISK 展示标准范围，继续沿用各自的钱包 / 商店文档约束。

## 入口

### 前端页面

- `static/src/views/srp/apply`
- `static/src/views/srp/manage`
- `static/src/views/srp/prices`

### 后端契约

[舰损补偿 OpenAPI](../../../contracts/modules/srp.yaml)。

## 权限边界

- 价格表查看要求 `Login`
- 价格新增 / 更新 / 删除要求 `admin` 或 `senior_fc`
- 审核列表、详情、审批（approve/reject）、发放、批量发放、自动审批要求 `srp`、`senior_fc` 或 `admin`
- 仅持有 `srp` 职权（不兼任 `admin` 或 `senior_fc`）的用户，单笔审批或发放金额不得超过系统配置上限（默认 6 亿 ISK），管理员可在补损价格页「补损配置」标签修改
- SRP 配置读取 / 修改要求 `admin`
- 其余个人能力默认要求 `Login`

## 计算 SRP 推荐金额

SRP 推荐金额同时由手动SRP机制和自动SRP机制使用，用于计算SRP申请时的推荐推荐金额和默认最终金额

### 在创建申请前额外执行装配验证

#### 前置条件

- 舰队的 `auto_srp_mode` 不为 `disabled`（当前支持 `submit_only` 和 `auto_approve`）
- 舰队必须关联一个 `FleetConfigID`，该配置下有装配（fittings）定义

- **基础金额确定**：配置装配的 `srp_amount > 0` 则用此金额。若无，则从全局舰船价格表按 `ship_type_id` 查询获得推荐金额，再无则为0
- **按槽位类别验证**：将 KM 物品按 flag 名称归一化到类别（`HiSlot`、`MedSlot`、`LoSlot` 等），与配置物品逐项比对
- **跳过的类别**：`DroneBay`、`FighterBay`、`Cargo` 不参与验证
- **可选物品**（`importance = optional`）：不参与验证
- **可替换物品**（`importance = replaceable`）：原始 type_id 数量不足时，检查配置的替代品
- **惩罚规则**：
  - 数量不足时，按该物品的 `penalty` 字段判定：`none` →  推荐金额为0，`half` → 推荐金额为半价
  - 使用替代品时，按 `replacement_penalty` 字段判定，规则同上
  - 多项不符时，`none` 优先于 `half`（即只要有一项是 `none`，推荐金额为0）

#### 若不符合额外装配验证条件

- 从全局舰船价格表按 `ship_type_id` 查询获得推荐金额，再无则为0

## 手动 SRP

手动 SRP 是用户自行提交补损申请，管理员审核后发放的标准流程。

### 申请提交

由 `SrpService.SubmitApplication` 处理，验证顺序：

1. **人物归属**：`character_id` 必须属于当前登录用户
2. **备注要求**：未关联舰队时，`note` 不能为空
3. **重复检查**：同一 `killmail_id` + `character_id` 不能重复提交
   - 例外：若该申请当前为 `review_status = rejected` 且 `payout_status = notpaid`，再次提交会**重开原申请**（复用同一申请 ID），并重置为待审批
4. **KM 关联**：通过 `EveCharacterKillmail` 表验证人物与 KM 的关联关系，并加载 KM 详情
5. **受害者确认**：KM 的 `character_id` 必须与申请人物一致
6. **舰队验证**（关联舰队时）：
   - 舰队必须存在
   - KM 时间必须在舰队 `start_at` ~ `end_at` 范围内
  - 人物必须是该舰队的成员
7. **金额设定**：在提交申请时，系统自动根据上方推荐金额计算方法计算推荐金额和初始最终金额
8. **创建申请**：初始状态 `review_status = submitted`，`payout_status = notpaid`
   - 重提重开时会清空审批信息（`review_note`/`reviewed_by`/`reviewed_at`）与批准时锁定的汇率快照，并按当前规则重算 `recommended_amount` 与 `final_amount`

### 申请页前端交互

- 申请页下方“我的补损申请”表格默认每页显示 `20` 条记录
- 申请页 killmail 下拉只展示最近 `50` 条候选 KM
- 该下拉的“已提交过 SRP，不可再次申请”规则由后端候选列表负责过滤；`exclude_submitted=true` 仅排除 `submitted/approved`，不会排除 `rejected`（拒绝后可再次申请）；前端不会再从当前页申请表里推导 disable 集合
- 原因：申请表是分页后的展示切片，不是候选 killmail 的权威数据源；重复提交约束必须由后端验证并最好由后端候选接口直接过滤

### 审批

由 `SrpService.ReviewApplication` 处理：

- 支持 `approve`（批准）和 `reject`（拒绝）两种操作
- 拒绝时必须填写 `review_note`
- 批准时可以修改 `final_amount`
- 批准（人工审批、手动触发的舰队自动审批、系统自动审批）时把当时的安装汇率 `currency.isk_per_credit` 锁定到申请的内部列 `locked_isk_per_credit`（不对外暴露）；未配置汇率时批准照常通过，锁定位为 `NULL`。对未发放的申请重新审批会用当前配置重新锁定
- **已发放的申请不能重新审批**
- 已批准或已拒绝的申请可以重新审批（编辑/重新拒绝），只要未发放

### 发放

分为单条发放和批量发放两种方式：

**单条发放**（`SrpService.Payout`）：

- 申请必须已批准（`review_status = approved`）
- 不能重复发放（`payout_status` 已为 `paid` 则拒绝）
- 发放时可以最终覆盖 `final_amount`
- 记录 `paid_by`、`paid_at`
- 当模式为 `manual_transfer`（手动打钱）时，仅将申请标记为已发放，保留当前人工线下打款流程
- 当模式为 `fuxi_coin`（伏羲币补损）时，将 `final_amount` 按该申请批准时锁定的汇率 `locked_isk_per_credit` 换算，四舍五入保留 `2` 位小数，写入伏羲币 `ref_type = srp_payout` 流水，并将申请结案；同一笔两位精度金额同时用于钱包记账与回执汇总，不改动申请的 ISK 原金额。发放时不读取当前安装汇率；发放时的 `final_amount` 覆盖仍按已锁定汇率换算，锁定值保留用于审计
- 伏羲币补损没有隐式默认汇率：批准时未配置 `currency.isk_per_credit`（锁定位为 `NULL`）或升级前的历史旧单，积分出账被拒绝并提示重新审批（对未发放申请重新审批会以当前配置显式重新锁定）或改用手动打钱；系统不会自动为旧单补锁汇率。手动打钱不受影响；配置非法值（非正整数，或超过 `2^53` 导致两位精度不可精确表示）时启动即失败。历史流水不重估。从固定 100 万换算升级的旧部署需在配置中显式设置 `currency.isk_per_credit: 1000000`，并对旧未发放单逐单重新审批以获得锁定汇率
- 伏羲币流水 `reason` 包含 SRP 申请 ID、舰船名，以及存在时的舰队标题

**按用户批量发放**（`SrpService.BatchPayoutByUser`）：

- 将某用户所有已批准且未发放的申请一次性标记为已发放
- 使用数据库事务 + `SELECT FOR UPDATE` 防止并发发放
- 若发放过程中待发放集合发生变化，事务回滚并要求刷新重试

**伏羲币批量发放**（`SrpService.BatchPayoutAsFuxiCoin`）：

- 处理全部“已批准且未发放”的申请，不再按用户逐个确认
- 每条申请按各自批准时锁定的汇率换算，允许一单一个汇率的混批；批内出现未锁定汇率的申请时整批拒绝，不发生任何工资、钱包、状态或邮件变化
- 对每条申请分别换算伏羲币金额、写伏羲币流水、再标记 SRP 为已发放
- 整体使用数据库事务，任一申请发放失败则整批回滚

**发放后邮件通知**：

- 发放成功后，系统会尝试以当次发放操作人的主人物向申请所属用户的主人物发送 EVE 游戏内邮件；邮件正文中的中文段落使用中文舰船名、英文段落使用英文舰船名，并附带申请备注与审批备注（若有）
- 单条发放发送单封邮件；批量发放按收件人聚合后发送
- 邮件正文包含本次发放关联的 KM 与金额摘要
- 邮件发送失败不会回滚发放，并会在成功响应里附带 `mail_error` 供前端提示
- 若 ESI 接受了发信请求，成功响应还可能附带邮件调试信息；具体字段以代码契约为准
- 当前不保存邮件发送日志，不提供重试入口，也不保证收件人实际收到邮件

### 管理端列表

- 申请列表支持按 tab 分组：`pending`（待处理：submitted/approved + notpaid）和 `history`（发放记录：paid 或 rejected）
- `history` tab 额外支持按申请人物名或当前用户昵称搜索
- 审批列表支持按 `corporation_id`、`ship_type_id`、`solar_system_id`、`has_recommended_match` 过滤，其中 `has_recommended_match=true` 表示 `recommended_amount > 0`
- 审批列表支持后端分页排序，当前白名单字段：`created_at`、`recommended_amount`、`final_amount`、`killmail_time`、`character_name`、`corporation_id`、`ship_type_id`、`solar_system_id`
- 列表结果附带舰队标题、FC 名称、用户昵称与补损官等关联信息
- 批量发放汇总按用户聚合，展示主人物名、昵称、总金额、申请数量
- 待处理 tab 的发放方式单选默认选中「手动打钱」；选择「伏羲币补损」时走申请批准时锁定汇率换算的积分出账，锁定位为 `NULL` 时由后端拒绝
- 发放确认框不再按前端固定换算预估积分数额，实际入账数以服务端回执为准

### KM 查询

- **我的 KM**（`GetMyKillmails`）：返回当前用户所有人物作为受害者的最近 30 天 KM，默认最多 `200` 条；申请页会带 `limit=50&exclude_submitted=true`，只拿最近 50 条仍可提交的候选 KM
- **按舰队筛选 KM**（`GetFleetKillmails`）：返回当前用户在指定舰队时间范围内、且为舰队成员的人物的受害 KM；申请页同样会带 `limit=50&exclude_submitted=true`
- **KM 详情**（`GetKillmailDetail`）：返回 KM 装配详情，按槽位类别分组并合并同类物品，支持中英文名称

## 自动 SRP（Auto-SRP）

自动 SRP 在舰队 PAP 结算后触发，由 `AutoSrpService.ProcessAutoSRP(fleetID)` 入口驱动。

- **手动触发**： 允许SRP管理员针对选定的特定舰队ID为目标重新跑自动审批逻辑。

### 自动 SRP 前置条件

- 舰队的 `auto_srp_mode` 不为 `disabled`（当前支持 `submit_only` 和 `auto_approve`）
- 舰队必须关联一个 `FleetConfigID`，该配置下有装配（fittings）定义

### 处理流程

1. **构建舰队上下文**：加载舰队配置 → 装配列表 → 按 `ship_type_id` 索引 → 预加载配置物品和替代品
2. **遍历舰队成员**：对每个成员查询其作为受害者的 KM（`EveCharacterKillmail.victim = true`）
3. **时间范围过滤**：只处理 `killmail_time` 在舰队 `start_at` ~ `end_at` 之间的 KM
4. **舰船匹配**：KM 的 `ship_type_id` 必须在配置装配中存在，否则跳过
5. **金额确定**：计算 SRP 推荐金额，若推荐金额为0，则跳过。若推荐金额 > 0，则将此金额设定为该SRP申请的推荐金额和最终金额。
6. **创建 SRP 申请**：自动提交，重复申请（唯一约束冲突）静默跳过

- `auto_approve` 模式：验证通过的申请自动标记为 `approved`，备注”补损根据舰队的自动补损设置，已由系统自动批准。”
- `submit_only` 模式：申请保持 `submitted` 状态，等待管理员手动审批
- 不符合规则的配置和KM，依然允许成员手动自行提交补损申请，自动SRP机制会跳过这些KM
### PAP 后延迟自动 SRP

舰队 PAP 发放完成后，系统会为该舰队登记一次性自动 SRP 调度，计划时间为发放后 2 小时。

- **执行逻辑**：到点后调用 `ProcessAutoSRP(fleetID)`；该次计划无论成功或失败都只尝试一次，且仅在 `auto_srp_scheduled_for` 仍指向本次计划时才会清空，避免覆盖更新的 PAP 计划
- **重新发放**：若同一舰队重新发放 PAP，计划时间会重置为最新一次发放后的 2 小时
- **重启恢复**：未执行的计划时间持久化在舰队表中，服务启动时会恢复这类一次性调度
- **非目标行为**：PAP 发放本身不再为舰队成员逐个触发个人 killmail 刷新

### 军团击杀邮件覆盖

管理员可通过人物管理页面授权军团击杀邮件 scope（`esi-killmails.read_corporation_killmails.v1`），该 scope 标记为 `Optional`，不影响普通用户 SSO 登录。要实际拉取军团击杀邮件，该授权人物还需要在已同步的军团职权中具备 `Director`。

- **ESI 任务**：`corporation_killmails` 定期拉取军团范围的击杀邮件（活跃间隔 1 小时，非活跃 1 天）
- **授权失效隔离**：自动及按任务名触发的军团 KM 同步遇到授权失效时，依次尝试同军团其他具备 scope 和 `Director` 职权的人物；已标记 `token_invalid` 的人物不进入候选集。ESI 返回 401/403 时，仅移除被拒绝人物的军团 KM scope，保留其他 ESI 权限，后续不再选用该授权，直到人物重新授予该 scope。更新按被拒绝的 access token 和原 scope 集合校验，避免覆盖并发 SSO 更新；网络和服务端暂态错误不会停用授权，也不触发候选切换。
- **效果**：军团 KM 入库后，PAP 后 2 小时执行的一次性自动 SRP 任务可为成员匹配到更多击杀邮件，提高自动 SRP 覆盖率
- **队列优化**：当某军团已经存在同时具备 `corporation_killmails` scope 与 `Director` 职权、且最近一次军团 KM 刷新仍在有效期内的授权人物时，自动 ESI 队列会跳过该军团成员的 `character_killmails` 自动刷新，避免重复消耗任务与 ESI 额度
## 关键不变量

- 审核与发放是分离的接口，不要假设它们是一步完成
- 批量发放按用户聚合，只处理”已批准且未发放”的申请
- 价格表、舰队配置金额、自动 SRP 逻辑之间存在耦合
- 涉及 killmail、舰队、SDE 名称映射的改动要跨模块检查
- 所有 killmail 数据库访问通过 `KillmailRepository` 进行，不在 service 层直接使用 `global.DB`

## 主要代码文件

- `server/internal/service/srp.go` — 手动 SRP 业务逻辑（申请、审批、发放、KM 查询）
- `server/internal/service/auto_srp.go` — 自动 SRP 处理与装配验证
- `server/internal/repository/srp.go` — SRP 申请数据访问
- `server/internal/repository/killmail.go` — 击杀邮件数据访问（KM 主记录、物品、人物关联）
- `server/internal/router/router.go`
- `static/src/api/generated/client.ts`
- `static/src/views/srp`

## SRP 推荐金额补充规则

- 当申请关联了舰队时，推荐金额计算会先尝试命中该舰队配置中的对应 `ship_type_id`
- 命中舰队配置时，优先使用舰队配置里的 `srp_amount`
- 未命中舰队配置，或者舰队配置金额为 0 时，再回退到全局补损价格表
- 管理端的申请列表和申请详情在读取时会动态刷新 `recommended_amount`
- 动态刷新仅作用于 `review_status in (submitted, approved)` 且 `payout_status = notpaid` 的记录
- 刷新后的推荐金额会写回数据库，并用于当前页面展示

## 前端实现映射（迁移期）

- Vue 当前实现位于 `static/src`。
- React 已承接 SRP 申请、管理和价格页面；API、类型和路由权限以迁移基线为准。
- 推荐金额和审批边界是后端/功能不变量，不得由 React 页面自行放宽。
