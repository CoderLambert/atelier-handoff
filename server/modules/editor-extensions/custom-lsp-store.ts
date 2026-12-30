/**
 * @file 管理用户全局自定义本地 stdio LSP 配置文件（$ATELIER_DATA_DIR/editor-extensions/custom-lsp.json）的原子读写与指纹比对。
 * @implementation 使用同目录临时文件 fsync + rename 原子落盘（目录 0o700、文件 0o600），严格经 customLspServerSchema 校验，绝不读取仓库内配置。
 * @updated 2026-12-22T20:38:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { closeQuietly, catchMissingFile } from '#shared/utils/async.js';
import {
  customLspFileSchema,
  customLspServerSchema,
  type CustomLspFile,
  type CustomLspServerConfig,
} from '#shared/editor-extensions/index.js';

const ROOT_SEGMENT = 'editor-extensions';
const FILE_NAME = 'custom-lsp.json';

function emptyFile(): CustomLspFile {
  return { version: 1, servers: [] };
}

function readCustomLspFileSync(filePath: string): CustomLspFile {
  if (!existsSync(filePath)) return emptyFile();
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const parsed = customLspFileSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    // Fallback: salvage valid server entries if a single entry is corrupted
    if (raw && typeof raw === 'object' && Array.isArray((raw as { servers?: unknown }).servers)) {
      const validServers: CustomLspServerConfig[] = [];
      for (const entry of (raw as { servers: unknown[] }).servers) {
        const item = customLspServerSchema.safeParse(entry);
        if (item.success) validServers.push(item.data);
      }
      return { version: 1, servers: validServers };
    }
    return emptyFile();
  } catch {
    return emptyFile();
  }
}

async function writeJsonAtomically(filePath: string, payload: unknown): Promise<void> {
  const dir = dirname(filePath);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700).catch(() => undefined);

  const tmpPath = `${filePath}.tmp-${process.pid}-${randomUUID()}`;
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(tmpPath, 'w', 0o600);
    await handle.writeFile(content, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await chmod(tmpPath, 0o600).catch(() => undefined);
    await rename(tmpPath, filePath);
  } catch (error) {
    if (handle) {
      await closeQuietly(handle);
    }
    await unlink(tmpPath).catch(catchMissingFile(undefined));
    throw error;
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

export function customLspFingerprint(server: CustomLspServerConfig): string {
  return JSON.stringify(canonicalize(server));
}

export interface CustomLspStore {
  readonly filePath: string;
  list(): readonly CustomLspServerConfig[];
  get(id: string): CustomLspServerConfig | null;
  upsert(input: CustomLspServerConfig): Promise<{
    readonly server: CustomLspServerConfig;
    readonly changedIds: readonly string[];
  }>;
  remove(
    id: string,
  ): Promise<{ readonly removed: boolean; readonly changedIds: readonly string[] }>;
}

export function createCustomLspStore(dataDir: string): CustomLspStore {
  const filePath = resolve(join(dataDir, ROOT_SEGMENT, FILE_NAME));
  let cache: CustomLspFile | null = null;
  let writeQueue: Promise<void> = Promise.resolve();

  const ensureLoaded = (): CustomLspFile => {
    if (!cache) {
      cache = readCustomLspFileSync(filePath);
    }
    return cache;
  };

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const next = writeQueue.catch(() => undefined).then(task);
    writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  return {
    filePath,
    list(): readonly CustomLspServerConfig[] {
      return ensureLoaded().servers;
    },
    get(id: string): CustomLspServerConfig | null {
      return ensureLoaded().servers.find((item) => item.id === id) ?? null;
    },
    upsert(input: CustomLspServerConfig) {
      const validated = customLspServerSchema.parse(input);
      return enqueue(async () => {
        const current = ensureLoaded();
        const existing = current.servers.find((item) => item.id === validated.id);
        const changed =
          !existing || customLspFingerprint(existing) !== customLspFingerprint(validated);
        const nextServers = existing
          ? current.servers.map((item) => (item.id === validated.id ? validated : item))
          : [...current.servers, validated];
        const nextFile: CustomLspFile = { version: 1, servers: nextServers };
        await writeJsonAtomically(filePath, nextFile);
        cache = nextFile;
        return {
          server: validated,
          changedIds: changed ? [validated.id] : [],
        };
      });
    },
    remove(id: string) {
      return enqueue(async () => {
        const current = ensureLoaded();
        const exists = current.servers.some((item) => item.id === id);
        if (!exists) {
          return { removed: false, changedIds: [] };
        }
        const nextFile: CustomLspFile = {
          version: 1,
          servers: current.servers.filter((item) => item.id !== id),
        };
        await writeJsonAtomically(filePath, nextFile);
        cache = nextFile;
        return { removed: true, changedIds: [id] };
      });
    },
  };
}
