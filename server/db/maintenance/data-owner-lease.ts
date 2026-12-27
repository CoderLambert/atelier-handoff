/**
 * @file 以 better-sqlite3 写事务维护工作台数据目录的跨进程租约锁。
 * @implementation 使用独立 SQLite 数据库的 IMMEDIATE 写事务排他锁定数据目录，将 SQLITE_BUSY 映射为可识别的占用标记。
 * @updated 2026-12-27T04:05:00-06:00
 */
import Database from 'better-sqlite3';

export class DataOwnerLeaseBusyError extends Error {
  constructor() {
    super('DATA_LEASE_BUSY');
    this.name = 'DataOwnerLeaseBusyError';
  }
}

function isBusyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && error.code === 'SQLITE_BUSY') return true;
  if ('errcode' in error && error.errcode === 5) return true;
  return false;
}

export function openDataOwnerLease(leasePath: string): { close(): void } {
  const owner = new Database(leasePath);
  try {
    owner.pragma('busy_timeout = 0');
    owner.exec('BEGIN IMMEDIATE');
    return { close: () => void owner.close() };
  } catch (error) {
    owner.close();
    if (isBusyError(error)) throw new DataOwnerLeaseBusyError();
    throw error;
  }
}
