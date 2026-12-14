---
status: active
doc_type: feature
owner: engineering
last_reviewed: 2026-12-09
source_of_truth:
  - server/internal/model/pap_type_rate.go
  - server/internal/repository/pap_type_rate.go
  - server/internal/service/pap_exchange.go
  - server/internal/model/sys_config.go
  - server/internal/model/sys_wallet.go
  - server/internal/repository/sys_wallet.go
  - server/internal/service/fleet.go
  - server/internal/handler/pap_exchange.go
  - server/internal/router/router.go
  - static/src/api/generated/client.ts
  - static/src/views/system/pap-exchange
  - server/internal/service/multichar_reward.go
---

# PAP 兑换汇率

## 概述

PAP 兑换汇率功能允许管理员为每种舰队行动类型（Skirmish / Strategic / CTA）单独配置伏羲币兑换比率，FC 工资和每月次数上限改在[工资管理](operation-salaries.md)维护。FC 发放 PAP 时，后端会优先判断成员是否为该舰队的 `FCUserID`；若是，则发放固定工资，但同一 FC 每月最多领取配置上限次数；否则按舰队重要性换算为对应伏羲币金额。`FC工资`与月上限必须显式配置；缺失或无效时不处理FC工资，常规PAP兑换照常。显式0沿用原规则，不视为缺失。

此功能与联盟 PAP（Alliance PAP）系统完全独立。联盟 PAP 月度归档当前为纯归档操作，不涉及钱包兑换。

## 当前能力

左侧栏在「军团运营 → 财务结算」提供 PAP 兑换和工资管理；Vue 其他布局仍从「系统管理」进入。

- 管理员可在「PAP兑换」页面查看并修改三种 PAP 类型的钱包兑换汇率
- 默认汇率：Skirmish 10、Strategic 30、CTA 50（伏羲币 / 1 PAP）
- 管理员在「工资管理」设置 `FC工资`，无内置默认金额；未显式配置即不发放
- 管理员在「工资管理」设置 `FC工资上限次数`，无内置默认值；未显式配置即不发放
- 福利、商城等操作工资统一在[工资管理](operation-salaries.md)维护，不再按管理员身份区分
- FC 对某舰队执行「发放 PAP」时，系统根据该舰队的 `importance` 字段自动选择对应汇率
- 若被发放成员的 `user_id` 等于舰队 `FCUserID`，则该成员按固定工资发放；若该 FC 本月已达到工资上限，则本次工资记为 0
- 汇率持久化于数据库 `pap_type_rate` 表；缺失行在首次读取时用默认值自动补全
- FC 工资持久化于 `system_config` 表，键名为 `pap.fc_salary`
- FC 工资上限次数持久化于 `system_config` 表，键名为 `pap.fc_salary_limit`
- 福利、商城、补损与招新工资使用独立的 `salary.*` 配置键与流水类型，不再按管理员身份区分；`pap.admin_award` 已退役，PAP 兑换 API 不再读写 FC 工资、次数上限或管理奖励

## PAP 类型映射

| 舰队重要性（`fleet.importance`） | PAP 类型 | 默认汇率 |
| --- | --- | --- |
| `cta` | CTA（全面集结） | 50 |
| `strat_op` | Strategic（战略行动） | 30 |
| `other`（及其他未知值） | Skirmish（游击队） | 10 |

## 关键不变量

- 汇率配置存储在 `pap_type_rate` 表，以 `pap_type`（`skirmish` / `strat_op` / `cta`）为主键
- `pap_type_rate` 与 `system_config` 中的 `pap.wallet_per_pap` 互相独立；后者仅用于联盟 PAP 月度兑换伏羲币结算
- `pap.fc_salary` 与 `pap.fc_salary_limit` 分别控制 FC 工资金额与每月领取次数；两者都与 PAP 类型汇率互相独立
- `papImportanceToWalletRate` 是将舰队重要性映射到汇率的纯函数；当 `pap_type` 不在汇率表中时回退到 1
- FC 工资单独写入 `wallet_transaction` 的 `pap_fc_salary` 流水类型，便于按月计数与审计
- FC工资配置缺失或无效时不处理；配置齐备时按当月已付流水计算差额。金额0表示目标工资为0，月上限0只阻止首次发薪；已有工资仍可补差或冲销。
- 三种 PAP 类型固定不可增删；管理页面仅允许修改汇率数值
- 重新发放 PAP（re-issue）时钱包差量按汇率换算，与首次发放一致

## 多人物奖励限制

当同一用户有多个人物参与同一舰队时，PAP 奖励按人物数量递减：

| 层级 | 默认人物数 | 奖励比例 |
| --- | --- | --- |
| 满额 | 前 3 个 | 100% |
| 折扣 | 第 4–6 个 | 50% |
| 无奖励 | 第 7 个起 | 0% |

管理员可在「PAP兑换」页面配置三项参数：

- `multichar.full_reward_count`（满额奖励人物数，默认 3）
- `multichar.reduced_reward_count`（折扣奖励人物数，默认 3）
- `multichar.reduced_reward_pct`（折扣百分比，默认 50）

此限制仅影响 PAP 钱包奖励，不影响 FC 工资（FC 工资按自然人发放，不受人物数量限制）。

人物排序方式为按 `CharacterID` 升序；排序仅在用户人物数超过满额层级时影响哪些人物落入折扣或无奖励层级。

## 入口

### 前端页面

- `static/src/views/system/pap-exchange`

### 后端契约

[PAP 兑换汇率 OpenAPI](../../../contracts/modules/pap-exchange.yaml)。

## 主要代码文件

- `server/internal/model/pap_type_rate.go` — 模型、类型常量、`NormalizePAPLevel`
- `server/internal/repository/pap_type_rate.go` — 数据访问、默认值补全
- `server/internal/service/pap_exchange.go` — 汇率 CRUD 业务逻辑
- `server/internal/service/fleet.go` — `papImportanceToWalletRate`、FC 工资上限、FC 工资与钱包差量计算
- `server/internal/handler/pap_exchange.go` — HTTP 处理器
- `static/src/api/generated/client.ts` — 生成的 Vue 客户端
- `static/src/views/system/pap-exchange/index.vue` — 管理页面

## 回归测试

- `server/internal/model/pap_type_rate_test.go` — `NormalizePAPLevel` 的所有输入分支
- `server/internal/service/fleet_test.go` — `papImportanceToWalletRate` 的所有映射分支与缺失键回退
- `server/internal/service/fleet_test.go` — FC 工资与每月上限的计算分支

## 前端实现映射（迁移期）

- Vue 管理页面位于 `static/src`。
- React 已承接 `/system/pap-exchange`；按钮权限必须与 Vue `v-auth` 的 `edit_exchange_rate` 语义一致。
- [React 汇率管理页](../../../static-react/src/pages/system-pap-exchange-page.tsx)直接使用生成的客户端操作与契约类型。
