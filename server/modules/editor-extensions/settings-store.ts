/**
 * @file 实现编辑器扩展双层配置（全局默认 + 项目覆盖）在 $ATELIER_DATA_DIR/editor-extensions 下的原子读写与同步查询。
 * @implementation 复用项目段哈希消毒规则防止路径穿越，使用同目录临时文件 fsync + rename 原子落盘（目录 0o700、文件 0o600），并提供同步读取供 LspManager 热路径判定启停状态。
 * @updated 2026-12-21T03:22:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  editorExtensionGlobalSettingsFileSchema,
  editorExtensionProjectOverridesFileSchema,
  getBuiltinEditorExtensionManifest,
  type EditorExtensionGlobalSettingsFile,
  type EditorExtensionManifest,
  type EditorExtensionProjectOverridesFile,
  type EditorExtensionScope,
} from '#shared/editor-extensions/index.js';
import { normalizePluginDataProjectSegment } from '../plugins/index.js';
import { closeQuietly, catchMissingFile } from '#shared/utils/async.js';

const ROOT_SEGMENT = 'editor-extensions';

function emptyGlobalSettings(): EditorExtensionGlobalSettingsFile {
  return { version: 1, extensions: {}, defaultFormatters: {}, fileAssociations: {} };
}

function emptyProjectOverrides(projectId: string): EditorExtensionProjectOverridesFile {
  return { version: 1, projectId, extensions: {}, defaultFormatters: {}, fileAssociations: {} };
}

function readJsonFileSync(filePath: string): unknown {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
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

export interface ResolvedExtensionState {
  readonly globalEnabled: boolean;
  readonly projectOverride: boolean | null;
  readonly effectiveEnabled: boolean;
  readonly effectiveSettings: Readonly<Record<string, unknown>>;
}

export interface EditorExtensionSettingsStore {
  readonly rootDir: string;
  getGlobalSettings(): EditorExtensionGlobalSettingsFile;
  getProjectOverrides(projectId: string): EditorExtensionProjectOverridesFile;
  resolveExtensionState(
    manifest: EditorExtensionManifest,
    projectId: string | null,
  ): ResolvedExtensionState;
  isExtensionEnabledSync(extensionId: string, projectId: string | null): boolean;
  setEnabled(input: {
    readonly extensionId: string;
    readonly enabled: boolean | null;
    readonly scope: EditorExtensionScope;
    readonly projectId: string | null;
  }): Promise<void>;
  updateSettings(input: {
    readonly extensionId: string;
    readonly patch: Readonly<Record<string, unknown>>;
    readonly scope: EditorExtensionScope;
    readonly projectId: string | null;
  }): Promise<void>;
  getEffectiveFileAssociations(projectId: string | null): Readonly<Record<string, string>>;
  setFileAssociation(input: {
    readonly pattern: string;
    readonly languageId: string | null;
    readonly scope: EditorExtensionScope;
    readonly projectId: string | null;
  }): Promise<Readonly<Record<string, string>>>;
}

export function createEditorExtensionSettingsStore(dataDir: string): EditorExtensionSettingsStore {
  const rootDir = resolve(join(dataDir, ROOT_SEGMENT));
  const globalPath = join(rootDir, 'settings.json');
  const projectsDir = join(rootDir, 'projects');

  let globalCache: EditorExtensionGlobalSettingsFile | null = null;
  const projectCaches = new Map<string, EditorExtensionProjectOverridesFile>();
  const writeQueues = new Map<string, Promise<void>>();

  const enqueueWrite = (filePath: string, task: () => Promise<void>): Promise<void> => {
    const previous = writeQueues.get(filePath) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    writeQueues.set(filePath, next);
    void next
      .finally(() => {
        if (writeQueues.get(filePath) === next) {
          writeQueues.delete(filePath);
        }
      })
      .catch(() => undefined);
    return next;
  };

  const projectFilePath = (projectId: string): string =>
    join(projectsDir, `${normalizePluginDataProjectSegment(projectId)}.json`);

  const getGlobalSettings = (): EditorExtensionGlobalSettingsFile => {
    if (globalCache) return globalCache;
    const raw = readJsonFileSync(globalPath);
    const parsed = raw ? editorExtensionGlobalSettingsFileSchema.safeParse(raw) : null;
    globalCache = parsed?.success ? parsed.data : emptyGlobalSettings();
    return globalCache;
  };

  const getProjectOverrides = (projectId: string): EditorExtensionProjectOverridesFile => {
    const cached = projectCaches.get(projectId);
    if (cached) return cached;
    const raw = readJsonFileSync(projectFilePath(projectId));
    const parsed = raw ? editorExtensionProjectOverridesFileSchema.safeParse(raw) : null;
    const loaded = parsed?.success ? parsed.data : emptyProjectOverrides(projectId);
    projectCaches.set(projectId, loaded);
    return loaded;
  };

  const resolveExtensionState = (
    manifest: EditorExtensionManifest,
    projectId: string | null,
  ): ResolvedExtensionState => {
    const globalFile = getGlobalSettings();
    const globalEntry = globalFile.extensions[manifest.id];
    const globalEnabled =
      globalEntry?.enabled !== undefined ? globalEntry.enabled : manifest.defaultEnabled;

    const projectFile = projectId ? getProjectOverrides(projectId) : null;
    const projectEntry = projectFile?.extensions[manifest.id];
    const projectOverride = projectEntry?.enabled !== undefined ? projectEntry.enabled : null;
    const effectiveEnabled = projectOverride ?? globalEnabled;

    const defaults: Record<string, unknown> = {};
    for (const field of manifest.settingsSchema ?? []) {
      defaults[field.key] = field.defaultValue;
    }
    const effectiveSettings: Record<string, unknown> = {
      ...defaults,
      ...(globalEntry?.settings ?? {}),
      ...(projectEntry?.settings ?? {}),
    };

    return {
      globalEnabled,
      projectOverride,
      effectiveEnabled,
      effectiveSettings,
    };
  };

  return {
    rootDir,
    getGlobalSettings,
    getProjectOverrides,
    resolveExtensionState,

    isExtensionEnabledSync(extensionId, projectId) {
      const manifest = getBuiltinEditorExtensionManifest(extensionId);
      if (!manifest) return true;
      return resolveExtensionState(manifest, projectId).effectiveEnabled;
    },

    getEffectiveFileAssociations(projectId) {
      const globalAssoc = getGlobalSettings().fileAssociations;
      const projectAssoc = projectId ? getProjectOverrides(projectId).fileAssociations : {};
      return { ...globalAssoc, ...projectAssoc };
    },

    async setFileAssociation({ pattern, languageId, scope, projectId }) {
      const normalizedPattern = pattern.trim().toLowerCase();
      const normalizedLang = languageId ? languageId.trim().toLowerCase() : null;
      if (scope === 'global') {
        await enqueueWrite(globalPath, async () => {
          const current = getGlobalSettings();
          const nextAssoc = { ...current.fileAssociations };
          if (!normalizedLang) {
            delete nextAssoc[normalizedPattern];
          } else {
            nextAssoc[normalizedPattern] = normalizedLang;
          }
          const nextFile: EditorExtensionGlobalSettingsFile = {
            ...current,
            version: 1,
            fileAssociations: nextAssoc,
          };
          await writeJsonAtomically(globalPath, nextFile);
          globalCache = nextFile;
        });
        return {
          ...getGlobalSettings().fileAssociations,
          ...(projectId ? getProjectOverrides(projectId).fileAssociations : {}),
        };
      }
      if (!projectId) {
        return { ...getGlobalSettings().fileAssociations };
      }
      const targetPath = projectFilePath(projectId);
      await enqueueWrite(targetPath, async () => {
        const current = getProjectOverrides(projectId);
        const nextAssoc = { ...current.fileAssociations };
        if (!normalizedLang) {
          delete nextAssoc[normalizedPattern];
        } else {
          nextAssoc[normalizedPattern] = normalizedLang;
        }
        const nextFile: EditorExtensionProjectOverridesFile = {
          ...current,
          version: 1,
          projectId,
          fileAssociations: nextAssoc,
        };
        await writeJsonAtomically(targetPath, nextFile);
        projectCaches.set(projectId, nextFile);
      });
      return {
        ...getGlobalSettings().fileAssociations,
        ...getProjectOverrides(projectId).fileAssociations,
      };
    },

    async setEnabled({ extensionId, enabled, scope, projectId }) {
      if (scope === 'global') {
        await enqueueWrite(globalPath, async () => {
          const current = getGlobalSettings();
          const prevEntry = current.extensions[extensionId] ?? {};
          const nextEntry = { ...prevEntry };
          if (enabled === null) {
            delete nextEntry.enabled;
          } else {
            nextEntry.enabled = enabled;
          }
          const nextExtensions = { ...current.extensions };
          if (nextEntry.enabled === undefined && !nextEntry.settings) {
            delete nextExtensions[extensionId];
          } else {
            nextExtensions[extensionId] = nextEntry;
          }
          const nextFile: EditorExtensionGlobalSettingsFile = {
            ...current,
            version: 1,
            extensions: nextExtensions,
          };
          await writeJsonAtomically(globalPath, nextFile);
          globalCache = nextFile;
        });
        return;
      }

      if (!projectId) return;
      const targetPath = projectFilePath(projectId);
      await enqueueWrite(targetPath, async () => {
        const current = getProjectOverrides(projectId);
        const prevEntry = current.extensions[extensionId] ?? {};
        const nextEntry = { ...prevEntry };
        if (enabled === null) {
          delete nextEntry.enabled;
        } else {
          nextEntry.enabled = enabled;
        }
        const nextExtensions = { ...current.extensions };
        if (nextEntry.enabled === undefined && !nextEntry.settings) {
          delete nextExtensions[extensionId];
        } else {
          nextExtensions[extensionId] = nextEntry;
        }
        const nextFile: EditorExtensionProjectOverridesFile = {
          ...current,
          version: 1,
          projectId,
          extensions: nextExtensions,
        };
        await writeJsonAtomically(targetPath, nextFile);
        projectCaches.set(projectId, nextFile);
      });
    },

    async updateSettings({ extensionId, patch, scope, projectId }) {
      if (scope === 'global') {
        await enqueueWrite(globalPath, async () => {
          const current = getGlobalSettings();
          const prevEntry = current.extensions[extensionId] ?? {};
          const nextFile: EditorExtensionGlobalSettingsFile = {
            ...current,
            version: 1,
            extensions: {
              ...current.extensions,
              [extensionId]: {
                ...prevEntry,
                settings: { ...(prevEntry.settings ?? {}), ...patch },
              },
            },
          };
          await writeJsonAtomically(globalPath, nextFile);
          globalCache = nextFile;
        });
        return;
      }

      if (!projectId) return;
      const targetPath = projectFilePath(projectId);
      await enqueueWrite(targetPath, async () => {
        const current = getProjectOverrides(projectId);
        const prevEntry = current.extensions[extensionId] ?? {};
        const nextFile: EditorExtensionProjectOverridesFile = {
          ...current,
          version: 1,
          projectId,
          extensions: {
            ...current.extensions,
            [extensionId]: {
              ...prevEntry,
              settings: { ...(prevEntry.settings ?? {}), ...patch },
            },
          },
        };
        await writeJsonAtomically(targetPath, nextFile);
        projectCaches.set(projectId, nextFile);
      });
    },
  };
}
