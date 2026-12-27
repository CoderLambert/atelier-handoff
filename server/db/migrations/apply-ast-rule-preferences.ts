/**
 * @file 执行 v34 AST 规则本地个人偏好表迁移。
 * @implementation 从固定发行资源读取 v34 SQL，由 Store 在事务中幂等执行。
 * @updated 2026-12-27T11:09:00-08:00
 */
import { readFileSync } from 'node:fs';

export function applyAstRulePreferences(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0034-ast-rule-preferences.sql', import.meta.url), 'utf8'));
}
