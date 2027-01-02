/**
 * @file 提供消息通道测试用的内存凭证后端。
 * @implementation 模拟凭证查找、覆盖与删除，并在未安排迁移的用例中拦截旧密文读取。
 * @updated 2027-01-01T11:02:00-08:00
 */
import type { CredentialStore } from '../../desktop/credential-types.mjs';

export function memoryCredentials(): CredentialStore {
  const entries = new Map<string, string>();
  return {
    async read(key) {
      return entries.get(key) ?? null;
    },
    async write(key, secret) {
      entries.set(key, secret);
    },
    async delete(key) {
      entries.delete(key);
    },
  };
}

export async function unexpectedLegacyRead(): Promise<never> {
  throw new Error('Unexpected legacy credential read.');
}
