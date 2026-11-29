#!/usr/bin/env bash
# Uses synthetic tables only. Run against a disposable local Unix-socket database:
# PGHOST=/absolute/test/socket PGPORT=55471 PGUSER=audit bash scripts/tests/qq-bot-retirement-rollback.sh migration_audit
set -euo pipefail

if [[ $# -ne 1 || ${PGHOST:-} != /* || ! -d $PGHOST || -n ${PGHOSTADDR:-} || -n ${PGSERVICE:-} || ! $1 =~ ^[a-zA-Z0-9_]+_(audit|test)$ ]]; then
  printf 'Use a local PostgreSQL socket directory (PGHOST) and a disposable *_audit or *_test database.\n' >&2
  exit 2
fi
script_dir=$(dirname -- "$(realpath -- "$0")")
db=$1
psql_local=(psql -X -w -h "$PGHOST" -d "$db" -v ON_ERROR_STOP=1)
[[ $("${psql_local[@]}" -Atc 'SELECT current_database()') == "$db" ]] || exit 2
# All identifiers below are generated locally; cleanup drops only these synthetic schemas.
suffix="${BASHPID}_${RANDOM}_${RANDOM}"
retired="qq_retirement_fixture_$suffix"
consumer="qq_retirement_consumer_$suffix"
trap '"${psql_local[@]}" -q -c "DROP SCHEMA IF EXISTS $consumer, $retired CASCADE"' EXIT

"${psql_local[@]}" <<SQL
CREATE SCHEMA $retired;
CREATE SCHEMA $consumer;
CREATE TABLE $retired.qqbot_attempt (id integer PRIMARY KEY);
CREATE TABLE $retired.qq_official_attempt (id integer PRIMARY KEY);
CREATE TABLE $retired.system_config (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE $retired.task_schedules (task_name text PRIMARY KEY);
CREATE TABLE $retired.task_execution (task_name text PRIMARY KEY);
INSERT INTO $retired.qqbot_attempt VALUES (7);
INSERT INTO $retired.qq_official_attempt VALUES (8);
INSERT INTO $retired.system_config VALUES ('onebot.enabled', 'true'), ('webhook.type', 'onebot'),
    ('webhook.url', 'https://example.invalid'), ('webhook.enabled', 'true');
INSERT INTO $retired.task_schedules VALUES ('qq_structure_alert'), ('qq_official_structure_scan');
INSERT INTO $retired.task_execution SELECT * FROM $retired.task_schedules;
CREATE VIEW $consumer.active_dependency AS SELECT id FROM $retired.qqbot_attempt;
SQL

if output=$("${psql_local[@]}" -v target_database="$db" -v target_schema="$retired" -v apply=true -f "$script_dir/../qq-bot-retirement.sql" 2>&1); then
  printf 'retirement unexpectedly succeeded with an external dependency\n%s\n' "$output" >&2
  exit 1
fi
if [[ $output != *'cannot drop table'*'because other objects depend on it'* ]]; then
  printf 'retirement did not fail because of DROP RESTRICT\n%s\n' "$output" >&2
  exit 1
fi

# Read through a new database connection. No prior DELETE/UPDATE or DROP may have committed.
actual=$("${psql_local[@]}" -At <<SQL
SELECT id FROM $consumer.active_dependency;
SELECT id FROM $retired.qq_official_attempt;
SELECT key || '=' || value FROM $retired.system_config ORDER BY key;
SELECT task_name FROM $retired.task_schedules ORDER BY task_name;
SELECT task_name FROM $retired.task_execution ORDER BY task_name;
SQL
)
expected=$'7\n8\nonebot.enabled=true\nwebhook.enabled=true\nwebhook.type=onebot\nwebhook.url=https://example.invalid\nqq_official_structure_scan\nqq_structure_alert\nqq_official_structure_scan\nqq_structure_alert'
if [[ $actual != "$expected" ]]; then
  printf 'failed cleanup changed the fixture:\n%s\n' "$actual" >&2
  exit 1
fi
printf 'QQ retirement dependency failure rolled back all fixture changes.\n'
