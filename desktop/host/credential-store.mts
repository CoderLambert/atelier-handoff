/**
 * @file 将桌面凭证的读写委托给操作系统钥匙环。
 * @implementation 从桌面运行时资源加载 N-API 绑定，按平台配置钥匙环后端（Linux Secret Service / macOS Keychain / Windows Credential Manager），并在 Windows 校验 2560 字节凭据上限。
 * @updated 2026-12-04T20:20:00+08:00
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { CredentialStore } from '../credential-types.mjs';

/** Windows Credential Manager CRED_MAX_CREDENTIAL_BLOB_SIZE limit (UTF-16LE bytes). */
export const WINDOWS_CREDENTIAL_MAX_BYTES = 2560;

export function assertCredentialWithinPlatformLimit(
  secret: string,
  platform: NodeJS.Platform = process.platform,
): void {
  if (platform !== 'win32') return;
  const byteLength = Buffer.byteLength(secret, 'utf16le');
  if (byteLength > WINDOWS_CREDENTIAL_MAX_BYTES) {
    throw new Error(
      `Credential exceeds Windows Credential Manager ${WINDOWS_CREDENTIAL_MAX_BYTES}-byte limit (${byteLength} bytes).`,
    );
  }
}

export function createDesktopCredentialStore(
  runtimeRoot: string,
  profileDir: string,
): CredentialStore {
  const load = createRequire(join(runtimeRoot, 'package.json'));
  const profile = createHash('sha256').update(profileDir).digest('hex');
  // Load the native addon lazily so a missing or locked provider doesn't prevent startup.
  const entry = (key: string) => {
    const { AsyncEntry }: typeof import('@napi-rs/keyring') = load('@napi-rs/keyring');
    const options =
      process.platform === 'linux' ? { linux: { store: 'secret-service' as const } } : undefined;
    return new AsyncEntry('app.atelier.desktop', `${profile}:${key}`, options);
  };
  return {
    async read(key) {
      return entry(key).getPassword();
    },
    async write(key, secret) {
      assertCredentialWithinPlatformLimit(secret);
      await entry(key).setPassword(secret);
    },
    async delete(key) {
      await entry(key).deletePassword();
    },
  };
}
