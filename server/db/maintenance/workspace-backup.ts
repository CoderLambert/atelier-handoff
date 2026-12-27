/**
 * @file 使用 better-sqlite3 只读校验并备份工作台数据库文件。
 * @implementation 以 readonly 模式打开来源数据库，执行 quick_check 与 user_version 检查后调用 better-sqlite3 的 Promise backup 接口复制快照。
 * @updated 2026-12-27T04:05:00-06:00
 */
import Database from 'better-sqlite3';

export function assertQuickCheckIntegrity(db: {
  prepare(source: string): { get(): Record<string, unknown> | undefined };
}): void {
  if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
    throw new Error('SQLite 数据库完整性检查失败。');
}

export async function backupWorkspaceDatabase(
  sourceFile: string,
  destinationFile: string,
  latestSchemaVersion: number,
): Promise<number> {
  const db = new Database(sourceFile, { readonly: true });
  try {
    if (db.pragma('quick_check', { simple: true }) !== 'ok')
      throw new Error('SQLite 数据库完整性检查失败。');
    const version = Number(db.pragma('user_version', { simple: true }));
    if (version < 1 || version > latestSchemaVersion)
      throw new Error('旧版工作台数据库版本不支持。');
    await db.backup(destinationFile);
    return version;
  } finally {
    db.close();
  }
}
