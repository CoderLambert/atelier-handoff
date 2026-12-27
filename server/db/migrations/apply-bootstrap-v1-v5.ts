/**
 * @file 执行工作台数据库 v1–v5 初始化架构迁移。
 * @implementation 从固定发行资源读取 v1–v5 SQL，由 Store 在事务中按版本顺序推进 PRAGMA user_version。
 * @updated 2026-12-27T02:09:00-06:00
 */
import { readFileSync } from 'node:fs';

export function applyBootstrapV1(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0001-bootstrap.sql', import.meta.url), 'utf8'));
}

export function applyBootstrapV2(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0002-extensions.sql', import.meta.url), 'utf8'));
}

export function applyBootstrapV3(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0003-agents.sql', import.meta.url), 'utf8'));
}

export function applyBootstrapV4(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0004-pending-messages.sql', import.meta.url), 'utf8'));
}

export function applyBootstrapV5(executeSql: (source: string) => unknown): void {
  executeSql(
    readFileSync(new URL('./0005-pending-messages-priority.sql', import.meta.url), 'utf8'),
  );
}
