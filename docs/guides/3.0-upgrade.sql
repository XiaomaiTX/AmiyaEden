-- AmiyaEden 2.1.2 (4de1edb3) -> 3.0.0，PostgreSQL / psql 手动升级脚本。
-- 仅支持已正常启动并完成该版本原有迁移的 2.1.2；不支持任意历史版本。
-- 最低起点是 2.1.2 版本提交 4de1edb3；后续修复提交 a96acedf（EVE SSO 回调）不改数据库结构，
-- 其库同样支持，该修复的用户可见行为记入 3.0.0。
-- 仅 public schema。先停掉后端、后台任务和其他写入者，备份数据库、上传文件和配置，
-- 在隔离恢复的副本上演练并核对账目。此脚本不调用服务、不发送请求、不支付任何款项。
-- 默认只读：psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -f docs/guides/3.0-upgrade.sql
-- 确认输出后：psql -X -v ON_ERROR_STOP=1 -v apply=true -d "$DATABASE_URL" -f docs/guides/3.0-upgrade.sql
-- 勿使用 psql --single-transaction：脚本包含自己的只读检查和写入事务。
-- 出错立即停止，未提交的写入由连接退出回滚；不要绕过错误继续执行后续片段。
-- 未在实际 PostgreSQL 数据库上执行验证；必须先在备份恢复副本演练。
\set ON_ERROR_STOP on
\if :{?apply}
\else
  \set apply false
\endif

BEGIN READ ONLY;
SET LOCAL search_path = public, pg_catalog;
SELECT current_database() AS database_name, current_user AS database_user,
       current_setting('server_version') AS postgres_version;

-- 首先核对旧版关键表、字段。不存在项必须调查，不能启动 3.0 来自动补旧库。
WITH expected(table_name, column_name) AS (VALUES
  ('user','id'), ('user','qq'), ('user','discord_id'),
  ('user_role','user_id'),
  ('esi_role_mapping','esi_role'), ('esi_title_mapping','corporation_id'),
  ('esi_title_mapping','title_id'), ('eve_character','character_id'),
  ('eve_character','fuxi_legion_tenure_days'),
  ('system_config','key'), ('system_config','value'), ('system_config','desc'),
  ('system_config','updated_at'),
  ('admission_application','kind'), ('admission_application','id'),
  ('admission_application','deleted_at'),
  ('srp_application','id'), ('srp_application','review_status'),
  ('srp_application','payout_status'), ('srp_application','final_amount'),
  ('ticket_category','retired_admission'),
  ('blacklist_refresh_run','id'), ('fuxi_hall_card','page_key'),
  ('fuxi_hall_card','deleted_at'),
  ('fuxi_hall_page','page_key'), ('mumble_identity','id'),
  ('system_wallet','id'), ('wallet_transaction','id'), ('wallet_log','id'),
  ('captain_refund','id'), ('captain_refund','reward'), ('captain_refund','snapshot')
)
SELECT e.*, c.data_type, c.is_nullable,
       CASE WHEN c.column_name IS NULL THEN 'MISSING' ELSE 'present' END AS check_result
FROM expected e LEFT JOIN information_schema.columns c
  ON c.table_schema='public' AND c.table_name=e.table_name AND c.column_name=e.column_name
ORDER BY e.table_name, e.column_name;

-- 列出待新增字段，以及可能尚未完成的旧角色字段；此阶段不读取业务行、不改数据。
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public' AND (
  (table_name IN ('user_role','esi_role_mapping','esi_title_mapping') AND column_name IN ('role_id','role_code')) OR
  (table_name='admission_application' AND column_name='required_evidence') OR
  (table_name='eve_character' AND column_name IN ('tenure_days','tenure_scope_version')) OR
  (table_name='srp_application' AND column_name='locked_isk_per_credit') OR
  (table_name='blacklist_refresh_run' AND column_name IN ('source_fingerprint','attempt_id')))
ORDER BY table_name, column_name;
COMMIT;

\if :apply
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '10min';

-- 写入之前再次核对支持起点，发现不完整旧库即终止整笔事务。
DO $preflight$
DECLARE item record;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('user','id'), ('user','qq'), ('user','discord_id'), ('user_role','user_id'),
    ('esi_role_mapping','esi_role'), ('esi_title_mapping','corporation_id'),
    ('esi_title_mapping','title_id'), ('eve_character','character_id'),
    ('eve_character','fuxi_legion_tenure_days'),
    ('system_config','key'), ('system_config','value'), ('system_config','desc'),
    ('system_config','updated_at'), ('admission_application','kind'),
    ('admission_application','id'), ('admission_application','deleted_at'),
    ('srp_application','id'),
    ('srp_application','review_status'), ('srp_application','payout_status'),
    ('srp_application','final_amount'),
    ('ticket_category','retired_admission'), ('blacklist_refresh_run','id'),
    ('fuxi_hall_card','page_key'), ('fuxi_hall_card','deleted_at'),
    ('fuxi_hall_page','page_key'),
    ('mumble_identity','id'), ('system_wallet','id'),
    ('wallet_transaction','id'), ('wallet_log','id'),
    ('captain_refund','id'), ('captain_refund','reward'), ('captain_refund','snapshot')
  ) AS required(table_name,column_name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public'
      AND c.table_name=item.table_name AND c.column_name=item.column_name) THEN
      RAISE EXCEPTION '缺少 public 表 % 的字段 %，请先完成 2.1.2 原有升级', item.table_name, item.column_name;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM fuxi_hall_card WHERE deleted_at IS NULL
    AND page_key IN ('leadership','contributors')) THEN
    RAISE EXCEPTION '仍有未转换的旧大厅卡片分区（软删除的旧分区不阻塞），请先在 2.1.2 完成大厅转换；本脚本不重排卡片';
  END IF;
  IF EXISTS (SELECT 1 FROM system_config WHERE key IN ('mumble.public_address','mumble.public_port')) THEN
    RAISE EXCEPTION '仍有旧 Mumble 单节点配置，请先在 2.1.2 完成节点列表转换';
  END IF;
  IF EXISTS (SELECT 1 FROM admission_application WHERE deleted_at IS NULL
    AND kind NOT IN ('new_member','alt')) THEN
    RAISE EXCEPTION '发现非 2.1.2 申请种类（软删除申请不阻塞），停止材料快照转换';
  END IF;
END
$preflight$;

-- 2.1.2 自身启动即把职权表从 role_id 迁移到 role_code（HEAD bootstrap/db.go 调
-- MigrateUserRoleTableToCode / MigrateEsiMappingsToCode），因此支持的库到这里必然已是
-- role_code 结构。这里只做严格核对：三张表必须已有 role_code 且不再残留 role_id；否则
-- 库不是已正常完成 2.1.2 迁移的起点，停止整笔事务，由维护者先启动 2.1.2 完成原有迁移。
-- 本脚本不转换、不猜测映射，也不删除任何旧列。
DO $roles$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['user_role','esi_role_mapping','esi_title_mapping']
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public'
      AND c.table_name=tab AND c.column_name='role_id') THEN
      RAISE EXCEPTION '% 仍残留 role_id，不是已按 2.1.2 完成职权迁移的数据库；请先在 2.1.2 启动完成原有迁移，不要由本脚本代做',tab;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public'
      AND c.table_name=tab AND c.column_name='role_code') THEN
      RAISE EXCEPTION '% 缺少 role_code，不是支持的 2.1.2 结构',tab;
    END IF;
  END LOOP;
END
$roles$;
-- 索引按模型现状创建；已存在同定义索引时跳过，不改写既有对象。
CREATE UNIQUE INDEX IF NOT EXISTS idx_esi_role_mapping ON esi_role_mapping(esi_role,role_code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_esi_title_mapping ON esi_title_mapping(corporation_id,title_id,role_code);

-- 旧申请原来要求两张截图。仅空快照按旧规则落地，不覆盖已经明确保存的要求。
ALTER TABLE admission_application ADD COLUMN IF NOT EXISTS required_evidence text;
UPDATE admission_application SET required_evidence = CASE kind
  WHEN 'new_member' THEN '["launcher","seat_profile"]' ELSE '[]' END
WHERE required_evidence IS NULL;
ALTER TABLE admission_application ALTER COLUMN required_evidence SET DEFAULT '[]';
ALTER TABLE admission_application ALTER COLUMN required_evidence SET NOT NULL;

-- 新任职范围必须由 3.0 配置确定后重新计算；保留旧列，不复制也不清零旧天数。
ALTER TABLE eve_character ADD COLUMN IF NOT EXISTS tenure_days bigint;
ALTER TABLE eve_character ADD COLUMN IF NOT EXISTS tenure_scope_version varchar(64);

-- 不给历史单据猜汇率，不修改金额、审批或支付状态。
ALTER TABLE srp_application ADD COLUMN IF NOT EXISTS locked_isk_per_credit bigint;

-- 黑名单旧快照来源未知，保留数据但不冒充新来源刷新成功；启动后由管理员刷新。
-- bigint / bigserial 对应当前 64 位 Go 部署的 uint 及 GORM PostgreSQL 映射。
ALTER TABLE blacklist_refresh_run ADD COLUMN IF NOT EXISTS source_fingerprint varchar(64) NOT NULL DEFAULT '';
ALTER TABLE blacklist_refresh_run ADD COLUMN IF NOT EXISTS attempt_id bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS blacklist_refresh_attempt (
  id bigserial PRIMARY KEY,
  source_fingerprint varchar(64) NOT NULL DEFAULT '',
  status varchar(16) NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_blacklist_refresh_attempt_source_id
  ON blacklist_refresh_attempt(source_fingerprint,id DESC);

-- 2.1.2 读取该键的语义（HEAD service/corporation_policy.go）：缺行、空串、非法 JSON、
-- 缺/非法 default_mode 都回退 allow；3.0 同一位置 fail-closed 到 deny。
-- 本脚本只把"缺行"物化为显式 allow，保持原有含义不变；已存在但语义会翻转的行
-- （空串/非法 JSON/缺或非法 default_mode）一律停止，由管理员确认并显式保存策略，
-- 绝不静默改变权限。已有合法 default_mode 的行不覆盖、不改动。
DO $policy$
DECLARE raw text; policy jsonb; dmode text;
BEGIN
  SELECT value INTO raw FROM system_config WHERE key='app.corporation_access_policies';
  IF NOT FOUND THEN
    INSERT INTO system_config(key,value,"desc",updated_at)
    VALUES ('app.corporation_access_policies','{"version":1,"default_mode":"allow","policies":[]}',
            '军团能力策略配置',CURRENT_TIMESTAMP);
    RETURN;
  END IF;
  IF btrim(coalesce(raw,'')) = '' THEN
    RAISE EXCEPTION 'app.corporation_access_policies 为空串：2.1.2 按允许处理，3.0 按拒绝处理；请管理员先确认本安装应有的策略并在 2.1.2 显式保存，再执行升级';
  END IF;
  BEGIN
    policy := raw::jsonb;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'app.corporation_access_policies 不是合法 JSON：2.1.2 按允许处理，3.0 按拒绝处理；请管理员确认实际策略并显式保存后再执行升级';
  END;
  IF jsonb_typeof(policy) IS DISTINCT FROM 'object'
    OR (policy ? 'policies' AND jsonb_typeof(policy->'policies') NOT IN ('array','null')) THEN
    RAISE EXCEPTION 'app.corporation_access_policies 结构非法，请在旧版后台核对并显式保存后再升级';
  END IF;
  dmode := coalesce(policy->>'default_mode','');
  IF dmode NOT IN ('allow','deny') THEN
    RAISE EXCEPTION 'app.corporation_access_policies 的 default_mode 缺失或非法（2.1.2 按允许、3.0 按拒绝）：请管理员确认后显式保存 {"version":1,"default_mode":"allow|deny","policies":[...]} 再执行升级';
  END IF;
END
$policy$;

-- 提交前报告；维护者应把输出与备份和 2.1.2 页面导出结果核对。
SELECT count(*) AS users_preserved,
       count(*) FILTER (WHERE btrim(coalesce(qq,''))='' AND btrim(coalesce(discord_id,''))='') AS users_needing_contact_review
FROM "user";
SELECT count(*) AS user_role_rows FROM user_role;
SELECT kind,count(*) AS applications FROM admission_application GROUP BY kind;
SELECT page_key,count(*) AS hall_cards FROM fuxi_hall_card GROUP BY page_key;
-- srp_application 没有软删除列（2.1.2 与 3.0 模型均无 BaseModel/deleted_at），不加该过滤。
SELECT id,review_status,payout_status,final_amount,locked_isk_per_credit
FROM srp_application WHERE review_status='approved' AND payout_status='notpaid'
  AND locked_isk_per_credit IS NULL ORDER BY id;
COMMIT;

\echo '结构转换已提交。尚需确认旧未付 SRP、任职重算、财务配置、外部来源和备份账目。'
\else
\echo '只读检查结束，未修改数据库。核对备份恢复副本后才可显式传入 -v apply=true。'
\endif

-- 必须手动完成的项目（不在本脚本中自动执行）：
-- 1. 在 3.0 配置正确组织、允许军团、任职范围、业务时区；同步所有显式工资/奖励/汇率。
--    旧版隐含默认金额不是已保存配置，不能在不了解实际业务时自动生成。
-- 2. 对上述 approved/notpaid/锁率为空的 SRP 逐单确定支付方式。
--    若决定余额支付，应人工核对并只给明确选择的单据填入确认的正整数汇率；
--    旧版固定值为 1000000，但不能因此自动给所有历史单赋值。
--    例如审查后自行编写：UPDATE srp_application SET locked_isk_per_credit=<确认汇率>
--      WHERE id IN (<逐单确认的编号>) AND review_status='approved' AND payout_status='notpaid'
--        AND locked_isk_per_credit IS NULL;
--    不要改已付款单，不重复支付，不按当前汇率重算已存金额或退税 Reward/Snapshot。
-- 3. 通过正常 ESI 历史同步重新计算任职天数，确认 scope version 与 3.0 配置匹配。
-- 4. 配置同一可信黑名单来源后手动刷新；旧来源空标记不视为新来源可用快照。
-- 5. 保留上传目录。不要删除仍被申请材料/公告等引用的文件；本脚本不迁移文件系统。
-- 6. 不自动删除无联系方式账号、不删除旧表、不清钱包、不删权限或申请/大厅记录。
-- 7. 3.0 首次启动仍会按当前模型检查建表和索引；本脚本不是通用 GORM schema 替代品。
--    回退必须恢复数据库/文件/配置备份，不是只换旧镜像。
