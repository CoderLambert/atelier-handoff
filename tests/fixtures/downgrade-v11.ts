/**
 * @file 提供还原旧版数据库表结构的测试语句。
 * @implementation 先移除依赖 run_id 的 v38 索引，再移除 v11 派生列、索引及 v16 通道表，让升级夹具与其版本一致。
 * @updated 2027-01-01T01:56:00+08:00
 */
export const dropV11Schema = `
  DROP INDEX IF EXISTS tools_run_order;
  DROP INDEX runs_status; DROP INDEX tools_run_status;
  DROP INDEX tools_status; DROP INDEX permissions_run_status; DROP INDEX permissions_status;
  DROP INDEX artifacts_run;
  ALTER TABLE runs DROP COLUMN status;
  ALTER TABLE tools DROP COLUMN run_id; ALTER TABLE tools DROP COLUMN status;
  ALTER TABLE permissions DROP COLUMN run_id; ALTER TABLE permissions DROP COLUMN status;
  ALTER TABLE artifacts DROP COLUMN run_id;
`;

export const dropChannelSchema = 'DROP TABLE channel_sessions; DROP TABLE channel_bindings;';
