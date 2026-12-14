---
status: active
doc_type: feature
owner: engineering
last_reviewed: 2026-12-07
source_of_truth:
  - contracts/modules/corporation-ledger.yaml
  - server/internal/model/corporation_ledger.go
  - server/internal/service/corporation_ledger.go
  - server/internal/repository/corporation_ledger.go
  - static/src/views/system/corporation-ledger/index.vue
  - static-react/src/pages/system-corporation-ledger-page.tsx
---

# 军团往来账

## 用途与入口

记录管理代管、应归还军团的货款、资金或货物折合 ISK 的金额，包括原因、业务日期、逐次归还与尚欠金额。货物估价由外部工具完成，页面只接收最终 ISK 金额。

Vue 与 React 均在财务菜单提供 `/system/corporation-ledger`。页面与全部 API 统一要求已登录、`admin` / `super_admin` 职权及 `system.manage` 能力，沿用[共享权限规则](../../architecture/auth-and-permissions.md)。被记账人从现有系统账号选择，不要求其当前仍有管理职权。账号停用或职权变化不清除历史；已删除账号以 ID 兜底展示。

这是全局军团管理账簿，不按操作者的主人物军团分账。它独立于内部余额钱包：不调整钱包余额，不放开负余额，不自动执行游戏内转账。

## 记账规则

- 每笔欠款包含被记账账号、金额、原因、业务日期、记账人和创建时间；可按管理筛选，默认每页 200 条。
- 每次还款关联一笔欠款，独立保存金额、原因、业务日期与记账人，可分多次归还。跨笔归还须分别登记。
- 尚欠 = 有效欠款金额 - 有效还款合计；单次还款不得超过该笔尚欠金额。
- 原始金额、原因、日期、归属不可直接编辑或删除。纠错使用冲销，填写原因后保留原始记录及冲销人、时间、原因，再按需新增正确记录。
- 冲销还款会恢复对应欠款的尚欠金额。冲销欠款前必须先冲销其全部有效还款；已冲销欠款不能新增还款。
- 按管理和全局分别汇总有效欠款、有效还款、尚欠金额，汇总不受列表分页与筛选影响。仅有冲销记录的管理仍保留零值汇总，便于查找历史。

## 金额与并发

金额必须有限、大于零、最多两位小数，单笔上限为 1 万亿 ISK。数据库以 `int64` 存储 ISK 分，避免浮点累加误差；API 金额使用 ISK 数值，超大累计数在浏览器显示时受 JavaScript 数字精度限制。汇总超出 `int64` 范围时报错，不返回截断结果。

新增欠款及还款携带客户端生成的 `request_id`，同表唯一。相同操作者、业务内容和请求 ID 重试不重复入账；复用 ID 提交不同内容返回冲突。冲销以记录状态实现幂等，相同操作者与原因重试成功，其他重复冲销会被拒绝。

还款与两类冲销均锁定父欠款行后核对状态及有效还款合计。PostgreSQL 多请求竞争时按同一欠款串行执行，防止超额归还或冲销后继续入账。详情读取在同一事务中持有父行共享锁，允许多人同时查看同一欠款，并保持还款列表和合计一致。

记账与 `corporation_ledger` 审计事件在同一数据库事务中提交，审计失败会回滚业务写入；审计表缺失同样拒绝记账。还款登记和还款冲销事件的资源 ID 为还款 ID，详情中的 `debt_id` 指向所属欠款。新增记录保留正金额，冲销元数据表达失效状态，不使用负金额覆盖历史。

## 实现与验证入口

契约与权限的唯一接口定义见 [corporation-ledger.yaml](../../../contracts/modules/corporation-ledger.yaml)。后端沿用 handler → service → repository → model；启动时 AutoMigrate 创建 `corporation_debt`、`corporation_repayment`。

- `server/internal/service/corporation_ledger_test.go` 覆盖分次归还、汇总与筛选分页、冲销历史、金额校验、重试冲突及审计失败回滚；PostgreSQL 专用用例覆盖并发超额还款，使用现有 `AMIYA_ADMISSION_TEST_DSN` 隔离测试 schema。
- `server/internal/router/corporation_ledger_routes_test.go` 覆盖全部读写入口的未登录与普通用户拒绝、HTTP 记账/还款/冲销闭环及 ID 边界。
- 两端页面使用生成客户端和统一账本表格组件，提供加载、空数据、错误与保存状态；菜单与权限在各自前端回归测试中验证。

双端范围状态见[前端迁移范围](../../specs/draft/frontend-react-migration-plan/migration-scope-baseline.md)。
