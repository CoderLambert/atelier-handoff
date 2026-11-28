/**
 * @file 装载外部消息通道及会话路由数据库迁移。
 * @implementation 在运行时迁移事务内分别执行 v16 建表、v17 会话路由和 v18 执行模式扩展 SQL。
 * @updated 2026-11-29T04:09:58+08:00
 */
import { readFileSync } from 'node:fs';

export function applyChannels(db: { exec(source: string): unknown }): void {
  db.exec(readFileSync(new URL('./0016-channels.sql', import.meta.url), 'utf8'));
}

export function applyChannelSessionRouting(db: { exec(source: string): unknown }): void {
  db.exec(readFileSync(new URL('./0017-channel-session-routing.sql', import.meta.url), 'utf8'));
}

export function applyChannelExecutionMode(db: { exec(source: string): unknown }): void {
  db.exec(readFileSync(new URL('./0018-channel-execution-mode.sql', import.meta.url), 'utf8'));
}
