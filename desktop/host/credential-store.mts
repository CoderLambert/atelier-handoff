/**
 * @file 将桌面凭证的读写委托给操作系统钥匙环。
 * @implementation 从桌面运行时资源加载 N-API 绑定，以 profile 标识隔离账户，并要求 Linux 的持久 Secret Service。
 * @updated 2026-11-29T01:52:00+08:00
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { CredentialStore } from '../credential-types.mjs';

export function createDesktopCredentialStore(
  runtimeRoot: string,
  profileDir: string,
): CredentialStore {
  const load = createRequire(join(runtimeRoot, 'package.json'));
  const profile = createHash('sha256').update(profileDir).digest('hex');
  // Load the native addon lazily so a missing or locked provider doesn't prevent startup.
  const entry = (key: string) => {
    const { AsyncEntry }: typeof import('@napi-rs/keyring') = load('@napi-rs/keyring');
    return new AsyncEntry('app.atelier.desktop', `${profile}:${key}`, {
      linux: { store: 'secret-service' },
    });
  };
  return {
    async read(key) {
      return entry(key).getPassword();
    },
    async write(key, secret) {
      await entry(key).setPassword(secret);
    },
    async delete(key) {
      await entry(key).deletePassword();
    },
  };
}
