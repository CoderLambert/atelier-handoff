/**
 * @file 宿主插件加密凭据库适配器（PluginHostCredentialsPort）。
 * @implementation 按插件分文件使用 AES-256-GCM 绑定 pluginId AAD 加密存储凭据，兼容旧无 AAD 密文自动迁移、按插件串行互斥锁、环境变量主密钥消费与全局 secret-redaction 日志脱敏注册。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import { DEFAULT_PLUGIN_EXECUTION_POLICY, pluginIdSchema } from '#shared/plugins/index.js';
import { registerSecretSource } from '#server/infra/tools/secret-redaction.js';
import type { PluginHostCredentialsPort } from '#server/modules/plugins/index.js';
import { atomicWriteNoFollow } from './shared.js';

export const PLUGIN_MASTER_KEY_ENV = 'ATELIER_PLUGIN_MASTER_KEY';
const SECRET_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const MASTER_KEY_64_HEX = /^[a-f0-9]{64}$/iu;

export function createPluginHostCredentialsAdapter(options: {
  dataDir: string;
  masterKey?: Buffer;
  env?: NodeJS.ProcessEnv;
}): PluginHostCredentialsPort & { dispose(): void; keySource: 'desktop-memory' | 'web-file' } {
  const secretsDir = join(options.dataDir, 'plugin-secrets');
  const webKeyFile = join(options.dataDir, '.plugin-master.key');
  const envRef = options.env ?? process.env;

  let cachedMasterKey: Buffer | undefined = options.masterKey;
  let keySource: 'desktop-memory' | 'web-file' = options.masterKey ? 'desktop-memory' : 'web-file';
  if (!cachedMasterKey && Object.hasOwn(envRef, PLUGIN_MASTER_KEY_ENV)) {
    const rawHex = envRef[PLUGIN_MASTER_KEY_ENV] ?? '';
    delete envRef[PLUGIN_MASTER_KEY_ENV];
    if (!MASTER_KEY_64_HEX.test(rawHex)) {
      throw new AppError(
        'PLUGIN_CREDENTIAL_CONFIG_INVALID',
        `${PLUGIN_MASTER_KEY_ENV} 必须为 64 位十六进制密钥。`,
        500,
      );
    }
    cachedMasterKey = Buffer.from(rawHex, 'hex');
    keySource = 'desktop-memory';
  }

  let masterKeyPromise: Promise<Buffer> | undefined;
  const pluginLocks = new Map<string, Promise<unknown>>();

  function withPluginLock<T>(pluginId: string, work: () => Promise<T>): Promise<T> {
    const previous = pluginLocks.get(pluginId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(work);
    const tracked = run
      .catch(() => undefined)
      .finally(() => {
        if (pluginLocks.get(pluginId) === tracked) {
          pluginLocks.delete(pluginId);
        }
      });
    pluginLocks.set(pluginId, tracked);
    return run;
  }

  // Track active secret values per plugin for mandatory log/output redaction.
  const redactionValuesByPlugin = new Map<string, Map<string, string>>();
  const unregisterRedaction = registerSecretSource(() => {
    const values: string[] = [];
    for (const entries of redactionValuesByPlugin.values()) {
      for (const value of entries.values()) {
        if (value.length >= 4) values.push(value);
      }
    }
    return values;
  });

  const assertSafePluginId = (pluginId: string): string => {
    const parsed = pluginIdSchema.safeParse(pluginId);
    if (!parsed.success) throw new AppError('INVALID_INPUT', `非法插件标识：${pluginId}`, 400);
    return parsed.data;
  };
  const assertSafeSecretKey = (key: string): string => {
    if (!SECRET_KEY_PATTERN.test(key))
      throw new AppError('INVALID_INPUT', `非法凭据键名：${key}`, 400);
    return key;
  };

  async function resolveMasterKey(): Promise<Buffer> {
    if (cachedMasterKey) return cachedMasterKey;
    if (!masterKeyPromise) {
      masterKeyPromise = (async () => {
        await mkdir(options.dataDir, { recursive: true, mode: 0o700 });
        try {
          const existing = (await readFile(webKeyFile, 'utf8')).trim();
          if (!MASTER_KEY_64_HEX.test(existing)) {
            throw new AppError(
              'PLUGIN_CREDENTIAL_CONFIG_INVALID',
              '本地插件主密钥文件已损坏，拒绝覆盖以免破坏已有凭据。',
              500,
            );
          }
          cachedMasterKey = Buffer.from(existing, 'hex');
          return cachedMasterKey;
        } catch (error) {
          if (!isErrnoException(error) || error.code !== 'ENOENT') throw error;
        }
        const generated = randomBytes(32);
        await atomicWriteNoFollow(webKeyFile, Buffer.from(generated.toString('hex'), 'utf8'));
        await chmod(webKeyFile, 0o600).catch(() => undefined);
        cachedMasterKey = generated;
        return cachedMasterKey;
      })().finally(() => {
        masterKeyPromise = undefined;
      });
    }
    return masterKeyPromise;
  }

  function secretFilePath(pluginId: string): string {
    return join(secretsDir, `${assertSafePluginId(pluginId)}.enc`);
  }

  async function readStoreMap(pluginId: string): Promise<Record<string, string>> {
    const filePath = secretFilePath(pluginId);
    let raw: Buffer;
    try {
      raw = await readFile(filePath);
    } catch (error) {
      if (isErrnoException(error) && error.code === 'ENOENT') return {};
      throw error;
    }
    if (raw.length < 28) {
      throw new AppError('PLUGIN_CREDENTIAL_CORRUPT', '插件凭据文件已损坏。', 500);
    }
    const key = await resolveMasterKey();
    const [iv, authTag, ciphertext] = [raw.subarray(0, 12), raw.subarray(12, 28), raw.subarray(28)];
    const aad = Buffer.from(`${DEFAULT_PLUGIN_EXECUTION_POLICY.aadPrefix}:${pluginId}`, 'utf8');
    const decrypt = (useAad: boolean): Record<string, string> => {
      const d = createDecipheriv('aes-256-gcm', key, iv).setAuthTag(authTag);
      if (useAad) d.setAAD(aad);
      return JSON.parse(
        Buffer.concat([d.update(ciphertext), d.final()]).toString('utf8'),
      ) as Record<string, string>;
    };
    let parsed: Record<string, string>;
    let migrated = false;
    try {
      parsed = decrypt(true);
    } catch {
      try {
        parsed = decrypt(false);
        migrated = true;
      } catch {
        throw new AppError('PLUGIN_CREDENTIAL_CORRUPT', '插件凭据文件已损坏或主密钥不匹配。', 500);
      }
    }
    if (migrated) await writeStoreMap(pluginId, parsed);
    redactionValuesByPlugin.set(pluginId, new Map<string, string>(Object.entries(parsed)));
    return parsed;
  }

  async function writeStoreMap(pluginId: string, map: Record<string, string>): Promise<void> {
    const filePath = secretFilePath(pluginId);
    await mkdir(secretsDir, { recursive: true, mode: 0o700 });
    await chmod(secretsDir, 0o700).catch(() => undefined);
    const key = await resolveMasterKey();
    const iv = randomBytes(12);
    const aad = Buffer.from(`${DEFAULT_PLUGIN_EXECUTION_POLICY.aadPrefix}:${pluginId}`, 'utf8');
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(map), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, authTag, ciphertext]);
    await atomicWriteNoFollow(filePath, payload);
    await chmod(filePath, 0o600).catch(() => undefined);
    redactionValuesByPlugin.set(pluginId, new Map(Object.entries(map)));
  }

  return {
    keySource,
    get: (pluginId: string, key: string) => {
      const [id, k] = [assertSafePluginId(pluginId), assertSafeSecretKey(key)];
      return withPluginLock(id, async () => {
        const map = await readStoreMap(id);
        return Object.hasOwn(map, k) ? (map[k] ?? null) : null;
      });
    },
    set: (pluginId: string, key: string, value: string) => {
      const [id, k] = [assertSafePluginId(pluginId), assertSafeSecretKey(key)];
      return withPluginLock(id, async () => {
        const map = await readStoreMap(id);
        map[k] = value;
        await writeStoreMap(id, map);
      });
    },
    delete: (pluginId: string, key: string) => {
      const [id, k] = [assertSafePluginId(pluginId), assertSafeSecretKey(key)];
      return withPluginLock(id, async () => {
        const map = await readStoreMap(id);
        if (!Object.hasOwn(map, k)) return false;
        delete map[k];
        await writeStoreMap(id, map);
        return true;
      });
    },
    listKeys: (pluginId: string) => {
      const id = assertSafePluginId(pluginId);
      return withPluginLock(id, async () => Object.keys(await readStoreMap(id)).sort());
    },
    clearPlugin: (pluginId: string) => {
      const id = assertSafePluginId(pluginId);
      return withPluginLock(id, () => {
        redactionValuesByPlugin.delete(id);
        return rm(secretFilePath(id), { force: true }).catch(() => undefined);
      });
    },

    dispose() {
      unregisterRedaction();
      redactionValuesByPlugin.clear();
    },
  };
}
