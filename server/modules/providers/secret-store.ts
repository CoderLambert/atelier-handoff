/**
 * @file 独立管理自定义模型提供方的本地 API Key 凭证文件。
 * @implementation 将直接输入的 API Key 以 0o600 权限原子写入独立文件，不落入 AppConfig 或 Run 快照，并自动注册到日志脱敏模块。
 * @updated 2026-12-01T01:40:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { providerEndpointIdSchema } from '../../../shared/types.js';
import { registerSecretSource } from '../../secret-redaction.js';

const secretsFileSchema = z.object({
  formatVersion: z.literal(1),
  secrets: z.record(z.string(), z.string()),
});

let activeStore: ProviderSecretStore | null = null;

export function getStoredProviderSecret(providerId: string): string | undefined {
  return activeStore?.get(providerId);
}

export function setActiveProviderSecretStore(store: ProviderSecretStore | null): void {
  activeStore = store;
}

export class ProviderSecretStore {
  private readonly filePath: string;
  private readonly cache = new Map<string, string>();
  private readonly unregisterRedaction: () => void;

  constructor(directory: string, options: { registerGlobal?: boolean } = {}) {
    this.filePath = join(directory, 'provider-secrets.json');
    this.load();
    this.unregisterRedaction = registerSecretSource(() => Array.from(this.cache.values()));
    if (options.registerGlobal !== false) {
      activeStore = this;
    }
  }

  private load(): void {
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = secretsFileSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return;
      for (const [id, value] of Object.entries(parsed.data.secrets)) {
        const trimmed = value.trim();
        if (trimmed && providerEndpointIdSchema.safeParse(id).success) {
          this.cache.set(id, trimmed);
        }
      }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    }
  }

  private persist(): void {
    if (this.cache.size === 0) {
      rmSync(this.filePath, { force: true });
      return;
    }
    mkdirSync(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const payload = JSON.stringify(
      { formatVersion: 1, secrets: Object.fromEntries(this.cache.entries()) },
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

  applyUpdates(updates: Readonly<Record<string, string | null>>): boolean {
    let changed = false;
    for (const [providerId, rawValue] of Object.entries(updates)) {
      const trimmed = rawValue?.trim() ?? '';
      if (!trimmed) {
        if (this.cache.delete(providerId)) changed = true;
      } else if (this.cache.get(providerId) !== trimmed) {
        this.cache.set(providerId, trimmed);
        changed = true;
      }
    }
    if (changed) this.persist();
    return changed;
  }

  prune(validProviderIds: ReadonlySet<string>): boolean {
    let changed = false;
    for (const providerId of Array.from(this.cache.keys())) {
      if (!validProviderIds.has(providerId)) {
        this.cache.delete(providerId);
        changed = true;
      }
    }
    if (changed) this.persist();
    return changed;
  }

  dispose(): void {
    this.unregisterRedaction();
    if (activeStore === this) activeStore = null;
  }
}
