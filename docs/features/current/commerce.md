---
status: active
doc_type: feature
owner: engineering
last_reviewed: 2026-12-09
source_of_truth:
  - server/internal/router/router.go
  - server/internal/service/shop.go
  - server/internal/service/sys_wallet.go
  - static/src/api/generated/client.ts
  - static/src/views/shop
  - static/src/views/system/wallet
---

# 商店、钱包

## 当前能力

- 用户侧伏羲币与流水；流水表展示操作人
- 商品浏览、购买、订单
- 管理员商品管理、订单发放/拒绝、订单历史；
- `shop_order_manage` 仅开放订单管理 / 订单历史页及对应订单审批接口，不开放商品管理或钱包管理；
- 商店订单人工发放成功后，有权限的执行人按工资管理的商城类别逐单领取工资；该工资不预置，缺行或显式 0 均停发，流水 `shop_delivery_salary`，与订单完成同一事务。详见 [工资管理](operation-salaries.md)。
- 订单发放成功后，系统会以执行发放官员的主人物为发件人异步尽力发送一封双语游戏内邮件，并附带下单备注与发放备注（若有）；若发件人未绑定可用主人物、未授权 `esi-mail.send_mail.v1` 或 ESI 发送失败，不影响发放结果，也不会阻塞继续处理下一单
- 管理员伏羲币调整、流水、日志
- 管理员伏羲币分析概览（按时间窗聚合 summary / trend / ref_type / 异常面板）

## 货币展示边界

- 本模块展示的是伏羲币，不适用仓库级 ISK 格式化标准。
- 若同一页面未来同时出现 ISK 与伏羲币，ISK 部分必须遵循 `docs/standards/isk-formatting.md`，伏羲币继续使用本模块既有约定。

## 入口

### 前端页面

- `static/src/views/shop/browse`
- `static/src/views/shop/manage`
- `static/src/views/shop/order-manage`
- `static/src/views/shop/wallet`
- `static/src/views/system/wallet`

## 前端实现映射（迁移期）

- Vue 当前实现位于 `static/src`。
- React 已承接商店浏览、商品管理、订单管理和系统钱包页面；商店与系统钱包页面使用 [React 生成客户端](../../../static-react/src/api/generated/client.ts)中的操作与契约类型。
- 具体路由和回归状态以 React 迁移基线为唯一迁移清单。

### 后端契约

[商城 OpenAPI](../../../contracts/modules/shop.yaml)、[钱包与福利 OpenAPI](../../../contracts/modules/wallet-welfare.yaml)。

## 权限边界

- 用户侧能力要求 `Login`
- `/system/wallet/*` 默认要求 `admin`
- `/system/shop/product/*` 默认要求 `admin`
- `/system/shop/order/*` 默认要求 `admin` 或 `shop_order_manage`

## 订单状态

订单只有三种状态：

| 状态 | 含义 |
| --- | --- |
| `requested` | 已下单，钱包已扣款，等待管理员发放 |
| `delivered` | 管理员已发放 |
| `rejected` | 管理员拒绝，钱包已退款 |

## 购买流程

```text
用户点击购买
  → 校验商品上架、库存、限购、余额
  → 事务：扣减库存 + 创建订单（status=requested）
  → 立即扣款（DebitUser）
  → 返回订单
```

管理员处理：

```text
订单管理（待发放）
  → 发放：status=delivered
  → 拒绝：退款（CreditUser）+ 恢复库存 + status=rejected
```

## 订单号格式

8 位随机大写字母+数字（去掉易混淆字符），例如：`A3KM9ZQ2`。

## 商品

商品价格为整数，默认值为 1。

商品类型：`normal`（普通）。

## 订单快照字段

下单时会从用户档案中快照以下信息，存入订单记录，后续不随用户资料变更而改变：

- `main_character_name`：主人物名
- `nickname`：昵称
- `qq`
- `discord_id`

## 管理后台订单视图

- **订单管理**（`shop/order-manage` → 订单管理 Tab）：仅展示 `requested` 状态订单，支持按商品名/主人物名/昵称关键字搜索，可执行发放或拒绝操作。
- **订单历史**（`shop/order-manage` → 订单历史 Tab）：展示 `delivered` + `rejected` 订单，支持相同关键字搜索，只读，并展示操作人与发放备注。
- **我的订单**（`shop/browse` → 我的订单 Tab）：展示订单状态，以及在已发放/已拒绝时展示操作人；同时展示下单备注，并在任一订单带有发放/拒绝备注时额外展示“处理备注”列。
- 两个 Tab 都为 `订单号` 与 `主人物` 提供共享内联复制按钮，便于发放时复制合同描述或转账备注所需文本。
- 订单管理与订单历史不展示按固定比例折算的 ISK 列：商品名或订单字段中没有权威的 ISK 数值，任何 `total_price * 1,000,000` 之类的折算均属虚构，金额以伏羲币总价（`total_price`）为唯一权威展示。

`/shop/manage` 仍保留为管理员专用的商品管理入口。

管理后台订单视图的表格列包含：订单号、主人物、昵称、联系方式（QQ/Discord）、商品、数量、总价、操作人；历史视图额外显示发放备注。

## 关键不变量

- 伏羲币是多个模块共享的资金载体，不能按单一页面理解
- 钱包流水与调整日志属于不同查询面
- 用户侧钱包页面与其后端接口当前都归属 `Shop` 模块
- 用户侧 `/shop/wallet` 交易流水，以及管理端钱包列表、钱包流水、钱包操作日志，都按 ledger 视图处理
- 管理端钱包列表支持按当前用户昵称或任意已绑定人物名搜索
- 管理端钱包流水的用户筛选按 `/system/user` 一致语义执行，支持昵称或任意已绑定人物名搜索
- 管理端 `/system/wallet/list`、`/system/wallet/transactions`、`/system/wallet/logs` 支持 `sort_by` + `sort_order(asc|desc)` 服务端排序；非法字段或非法排序方向回退到默认排序
- 管理端钱包列表默认 `updated_at DESC`；钱包流水和操作日志默认 `created_at DESC`
- 管理端 `/system/wallet/analytics` 支持 `start_date`、`end_date`、`ref_types`、`user_keyword`、`top_n`；`start_date/end_date` 可同时留空表示全量模式，若传入则需同时传入且时间窗最大 365 天，默认 `top_n=10`。响应包含 `summary`、`daily_series`、`ref_type_breakdown`、`top_inflow_users`、`top_outflow_users`、`admin_adjust_stats`、`anomalies`。其中 `summary.total_balance` 为实时总存量（全量启用钱包用户余额总和），`summary.active_wallet_count` 为实时活跃钱包数（余额 `>0`）。
- 分析 tab 内嵌 Top/异常子表在前端做本地排序，不额外改变 analytics 接口契约
- 商店、兑换码虽然都在 `Shop` 目录下，但用户态与管理态接口是分开的
- 商店商品图片上传当前通过 `/upload/image` 返回 base64 data URL，不写入项目文件夹；大小上限 2MB，仅支持 jpeg/png/webp
- 钱包在下单时立即扣款；拒绝订单时通过 `CreditUser` 退款，流水类型为 `shop_refund`
- 若用户军团未启用 `wallet.user.enabled` 能力，伏羲币钱包余额恒为 `0`，并拒绝所有余额变动（包括扣款、退款、奖励、调账等）。
- 管理员执行订单人工发放成功时的发货工资走工资管理的 `salary.shop_delivery` 键与 `shop_delivery_salary` 流水，与订单完成同一事务；缺行或 0 停发。旧 `pap.admin_award` 拆分发放已退役，仅可能作为历史流水的 `admin_award` 类型存在，不再写入
- `requested -> delivered` 成功后，服务会异步尽力向下单用户主人物发送一封双语发放通知邮件，发件人为执行发放的官员主人物；邮件失败只记录告警、不回滚订单发放，也不阻塞管理端继续处理下一单
- 订单发放接口仍复用通用邮件结果结构，但异步路径下成功响应不等待即时邮件结果；具体字段以代码契约为准

## 招新官工资

新人军团申请人工登记 Invited 后，实际处理人即时获得工资管理所配置的整单工资（严格读取显式配置，缺行不发薪），管理员和超管也计薪。招新工资只奖励新成员入团，小号申请登记 Invited 不计薪、不产生流水。流水类型为 `recruitment_invitation_salary`，`ref_id=admission:<申请ID>`，工资表保存唯一流水关联；双端钱包筛选、标签和分析使用“招新官工资 / Recruiter salary”。

工资不是招募链接奖励例外，遵守 `wallet.user.enabled`。新人申请的处理人钱包被军团策略禁用时整个结案事务回滚，提示联系超管调整后重试；不改变钱包清零及招募链接奖励既有规则。申请、工资、钱包、历史与必需审计必须原子提交，缺失审计表也不能结案。完整流程见[军团申请](corporation-admissions.md)。

## 主要代码文件

- `server/internal/model/shop.go`
- `server/internal/service/shop.go`
- `server/internal/service/sys_wallet.go`
- `server/internal/repository/shop.go`
- `server/internal/router/router.go`
- `static/src/api/generated/client.ts`
- `static/src/views/shop`
- `static/src/views/system/wallet`
