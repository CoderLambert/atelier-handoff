/**
 * @file 独立管理自定义模型提供方与独立搜索服务的本地 API Key 凭证文件。
 * @implementation 将直接输入的 API Key（含 Tavily/Brave 搜索密钥）以 0o600 权限原子写入独立文件，不落入 AppConfig 或 Run 快照，并自动注册到日志脱敏模块；损坏文件先隔离备份，不可写时拒绝覆盖。
 * @updated 2026-12-15T12:15:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { providerEndpointIdSchema, type WebSearchSecretProvider } from '#shared/types.js';
import { registerSecretSource } from '#server/infra/tools/secret-redaction.js';

const secretsFileSchema = z.object({
  formatVersion: z.literal(1),
  secrets: z.record(z.string(), z.string()),
});

export const WEB_SEARCH_SECRET_KEYS: Readonly<Record<WebSearchSecretProvider, string>> = {
  tavily: '__web_search:tavily',
  brave: '__web_search:brave',
};

const WEB_SEARCH_SECRET_KEY_SET = new Set<string>(Object.values(WEB_SEARCH_SECRET_KEYS));

export function isWebSearchSecretKey(key: string): boolean {
  return WEB_SEARCH_SECRET_KEY_SET.has(key);
}

export const VOICE_STT_SECRET_KEY = '__voice_stt:api_key';

export function isVoiceSttSecretKey(key: string): boolean {
  return key === VOICE_STT_SECRET_KEY;
}

export const VOICE_TTS_SECRET_KEY = '__voice_tts:api_key';

export function isVoiceTtsSecretKey(key: string): boolean {
  return key === VOICE_TTS_SECRET_KEY;
}

export type ProviderSecretStoreIssue = 'corrupt' | 'unreadable';

let activeStore: ProviderSecretStore | null = null;

export function getStoredProviderSecret(providerId: string): string | undefined {
  return activeStore?.get(providerId);
}

export function getStoredWebSearchSecret(provider: WebSearchSecretProvider): string | undefined {
  return activeStore?.get(WEB_SEARCH_SECRET_KEYS[provider]);
}

export function setActiveProviderSecretStore(store: ProviderSecretStore | null): void {
  activeStore = store;
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export class ProviderSecretStore {
  private readonly filePath: string;
  private readonly unregisterRedaction: () => void;
  private cache = new Map<string, string>();
  private writable = true;
  private loadIssue: ProviderSecretStoreIssue | undefined;

  constructor(directory: string, options: { registerGlobal?: boolean } = {}) {
    this.filePath = join(directory, 'provider-secrets.json');
    this.load();
    this.unregisterRedaction = registerSecretSource(() => Array.from(this.cache.values()));
    if (options.registerGlobal !== false) {
      activeStore = this;
    }
  }

  get lastLoadIssue(): ProviderSecretStoreIssue | undefined {
    return this.loadIssue;
  }

  private load(): void {
    let raw: string;
    try {
      raw = readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return;
      // Preserve unreadable files (e.g. EACCES) in place instead of renaming them as corrupt.
      this.loadIssue = 'unreadable';
      this.writable = false;
      return;
    }
    let data: z.infer<typeof secretsFileSchema>;
    try {
      data = secretsFileSchema.parse(JSON.parse(raw));
    } catch {
      this.quarantineCorruptFile();
      return;
    }
    for (const [id, value] of Object.entries(data.secrets)) {
      const trimmed = value.trim();
      if (
        trimmed &&
        (providerEndpointIdSchema.safeParse(id).success ||
          isWebSearchSecretKey(id) ||
          isVoiceSttSecretKey(id) ||
          isVoiceTtsSecretKey(id))
      ) {
        this.cache.set(id, trimmed);
      }
    }
  }

  private quarantineCorruptFile(): void {
    this.loadIssue = 'corrupt';
    try {
      // Preserve the original bytes for diagnosis before allowing a fresh file to be written.
      renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`);
    } catch {
      this.loadIssue = 'unreadable';
      this.writable = false;
    }
  }

  private persist(cache: ReadonlyMap<string, string>): void {
    if (!this.writable) {
      throw new AppError(
        'PROVIDER_SECRETS_UNAVAILABLE',
        'Provider 密钥文件不可写，请检查数据目录权限后重试。',
        500,
      );
    }
    if (cache.size === 0) {
      rmSync(this.filePath, { force: true });
      return;
    }
    mkdirSync(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const payload = JSON.stringify(
      { formatVersion: 1, secrets: Object.fromEntries(cache.entries()) },
      null,
      2,
    );
    const temporary = `${this.filePath}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, payload, { mode: 0o600, flag: 'wx' });
      renameSync(temporary, this.filePath);
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  get(providerId: string): string | undefined {
    return this.cache.get(providerId);
  }

  has(providerId: string): boolean {
    return this.cache.has(providerId);
  }

  statusMap(providerIds: readonly string[]): Record<string, boolean> {
    const map: Record<string, boolean> = {};
    for (const id of providerIds) {
      if (this.cache.has(id)) map[id] = true;
    }
    return map;
  }

  webSearchStatusMap(): Record<WebSearchSecretProvider, boolean> {
    return {
      tavily: this.cache.has(WEB_SEARCH_SECRET_KEYS.tavily),
      brave: this.cache.has(WEB_SEARCH_SECRET_KEYS.brave),
    };
  }

  hasVoiceSttSecret(): boolean {
    return this.cache.has(VOICE_STT_SECRET_KEY);
  }

  hasVoiceTtsSecret(): boolean {
    return this.cache.has(VOICE_TTS_SECRET_KEY);
  }

  snapshot(): ReadonlyMap<string, string> {
    return new Map(this.cache);
  }

  restore(snapshot: ReadonlyMap<string, string>): void {
    if (
      snapshot.size === this.cache.size &&
      Array.from(snapshot).every(([id, value]) => this.cache.get(id) === value)
    )
      return;
    const next = new Map(snapshot);
    this.persist(next);
    this.cache = next;
  }

  applyUpdates(updates: Readonly<Record<string, string | null>>): boolean {
    const next = new Map(this.cache);
    let changed = false;
    for (const [providerId, rawValue] of Object.entries(updates)) {
      const trimmed = rawValue?.trim() ?? '';
      if (!trimmed) {
        if (next.delete(providerId)) changed = true;
      } else if (next.get(providerId) !== trimmed) {
        next.set(providerId, trimmed);
        changed = true;
      }
    }
    if (!changed) return false;
    this.persist(next);
    this.cache = next;
    return true;
  }

  prune(validProviderIds: ReadonlySet<string>): boolean {
    const next = new Map(this.cache);
    let changed = false;
    for (const providerId of Array.from(next.keys())) {
      if (
        isWebSearchSecretKey(providerId) ||
        isVoiceSttSecretKey(providerId) ||
        isVoiceTtsSecretKey(providerId)
      )
        continue;
      if (!validProviderIds.has(providerId)) {
        next.delete(providerId);
        changed = true;
      }
    }
    if (!changed) return false;
    this.persist(next);
    this.cache = next;
    return true;
  }

  dispose(): void {
    this.unregisterRedaction();
    if (activeStore === this) activeStore = null;
  }
}
