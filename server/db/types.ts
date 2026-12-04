/**
 * @file 定义数据库兼容连接接口与标量绑定类型。
 * @implementation 从 connection.ts 剥离供迁移脚本与完整性校验共享，避免迁移反向依赖连接工厂。
 * @updated 2026-12-04T08:55:00Z
 */
export type Scalar = string | number | bigint | Uint8Array | null;

export interface LegacyDatabase {
  prepare(source: string): {
    get(...bindings: Scalar[]): Record<string, Scalar> | undefined;
    all(...bindings: Scalar[]): Record<string, Scalar>[];
    run(...bindings: Scalar[]): { changes: number; lastInsertRowid: number | bigint };
  };
  exec(source: string): unknown;
  close(): void;
}
