/**
 * @file 管理桌面浏览器的 Vimium 本地副本与启用偏好。
 * @implementation 有界复制到托管暂存目录，解析 Chromium 扩展元数据并校验 Vimium 清单后替换固定目录；偏好由单一写者原子保存。
 * @updated 2026-11-29T16:09:02+08:00
 */
import { randomUUID } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, opendir, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseExtensionJson } from './extension-json.mjs';

export type BrowserExtensionProjectMode = 'inherit' | 'on' | 'off';
type BrowserExtensionOverride = Exclude<BrowserExtensionProjectMode, 'inherit'>;

export interface BrowserExtensionPreferences {
  readonly defaultEnabled: boolean;
  readonly projectOverrides: Readonly<Partial<Record<string, BrowserExtensionOverride>>>;
}

export interface ManagedVimiumExtension {
  readonly directory: string;
  readonly version: string;
}

export interface BrowserExtensionStore {
  readPreferences(): Promise<BrowserExtensionPreferences>;
  setDefaultEnabled(enabled: boolean): Promise<BrowserExtensionPreferences>;
  setProjectMode(
    projectId: string,
    mode: BrowserExtensionProjectMode,
  ): Promise<BrowserExtensionPreferences>;
  readVimium(): Promise<ManagedVimiumExtension | null>;
  importVimium(sourceDirectory: string): Promise<ManagedVimiumExtension>;
}

const preferencesFilename = 'preferences.json';
const preferencesMaxBytes = 512 * 1024;
const manifestMaxBytes = 256 * 1024;
const maxFileBytes = 8 * 1024 * 1024;
const maxTotalBytes = 32 * 1024 * 1024;
const maxEntries = 4096;
const maxDepth = 16;
const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const frontendScript = 'content_scripts/vimium_frontend.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProjectId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256;
}

function isOverride(mode: unknown): mode is BrowserExtensionOverride {
  return mode === 'on' || mode === 'off';
}

export function getBrowserExtensionProjectMode(
  preferences: BrowserExtensionPreferences,
  projectId: string,
): BrowserExtensionProjectMode {
  return Object.hasOwn(preferences.projectOverrides, projectId)
    ? (preferences.projectOverrides[projectId] ?? 'inherit')
    : 'inherit';
}

/** Resolves preferences only; availability of the managed copy is separate. */
export function resolveBrowserExtensionEnabled(
  preferences: BrowserExtensionPreferences,
  projectId: string,
): boolean {
  const mode = getBrowserExtensionProjectMode(preferences, projectId);
  return mode === 'inherit' ? preferences.defaultEnabled : mode === 'on';
}

async function statIfPresent(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function directoryExists(path: string): Promise<boolean> {
  const info = await statIfPresent(path);
  if (!info) return false;
  if (!info.isDirectory()) throw new Error('Expected a directory, not a link or other entry.');
  return true;
}

function sameNode(first: Stats, second: Stats): boolean {
  return first.dev === second.dev && first.ino === second.ino;
}

async function openRegularFile(path: string, expected: Stats) {
  if (!expected.isFile() || expected.nlink !== 1) {
    throw new Error('Expected a regular file without links.');
  }
  const file = await open(path, readFlags);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || !sameNode(info, expected)) {
      throw new Error('The file changed while opening it.');
    }
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

async function readJsonText(path: string, info: Stats, maxBytes: number): Promise<string> {
  if (info.size > maxBytes) throw new Error('JSON file exceeds the size limit.');
  const file = await openRegularFile(path, info);
  try {
    const buffer = Buffer.alloc(maxBytes + 1);
    let size = 0;
    while (size <= maxBytes) {
      const { bytesRead } = await file.read({ buffer, offset: size, length: buffer.length - size });
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > maxBytes) throw new Error('JSON file exceeds the size limit.');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size));
  } finally {
    await file.close();
  }
}

function parsePreferences(value: unknown): BrowserExtensionPreferences {
  if (
    !isRecord(value) ||
    value.formatVersion !== 1 ||
    typeof value.defaultEnabled !== 'boolean' ||
    !isRecord(value.projectOverrides)
  ) {
    throw new Error('Invalid browser extension preferences.');
  }
  const overrides = new Map<string, BrowserExtensionOverride>();
  for (const [projectId, mode] of Object.entries(value.projectOverrides)) {
    if (!isProjectId(projectId) || !isOverride(mode)) {
      throw new Error('Invalid browser extension project override.');
    }
    overrides.set(projectId, mode);
  }
  return { defaultEnabled: value.defaultEnabled, projectOverrides: Object.fromEntries(overrides) };
}

function isExtensionVersion(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/u.test(value)) {
    return false;
  }
  const parts = value.split('.').map(Number);
  return parts.some((part) => part !== 0) && parts.every((part) => part <= 65_535);
}

function extensionFileParts(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || value.length > 512) return undefined;
  const parts = value.split('/');
  if (
    parts.length > maxDepth ||
    !parts.every((part) => /^[\w.-]+$/u.test(part) && !/^\.+$/u.test(part))
  ) {
    return undefined;
  }
  return parts;
}

async function extensionFile(
  directory: string,
  path: string,
): Promise<{ path: string; info: Stats }> {
  const parts = extensionFileParts(path);
  const filename = parts?.pop();
  if (!parts || !filename) throw new Error('Invalid path in Vimium manifest.');
  let parent = directory;
  for (const part of parts) {
    parent = join(parent, part);
    if (!(await directoryExists(parent))) throw new Error(`Missing Vimium file: ${path}`);
  }
  const file = join(parent, filename);
  const info = await statIfPresent(file);
  if (!info?.isFile() || info.nlink !== 1)
    throw new Error(`Missing or linked Vimium file: ${path}`);
  return { path: file, info };
}

async function readExtensionJson(directory: string, path: string): Promise<unknown> {
  const file = await extensionFile(directory, path);
  return parseExtensionJson(await readJsonText(file.path, file.info, manifestMaxBytes));
}

async function vimiumNameMatches(directory: string, manifest: Record<string, unknown>) {
  if (manifest.name === 'Vimium') return true;
  if (typeof manifest.name !== 'string' || typeof manifest.default_locale !== 'string')
    return false;
  const key = /^__MSG_([\w@]+)__$/iu.exec(manifest.name)?.[1]?.toLowerCase();
  const locale = manifest.default_locale;
  if (!key || !/^[a-z]{2,3}(?:_[a-z0-9]{2,8})*$/iu.test(locale)) return false;
  const messages = await readExtensionJson(directory, `_locales/${locale}/messages.json`);
  return (
    isRecord(messages) &&
    Object.entries(messages).some(
      ([name, value]) =>
        name.toLowerCase() === key && isRecord(value) && value.message === 'Vimium',
    )
  );
}

async function readVimium(directory: string): Promise<ManagedVimiumExtension> {
  const manifest = await readExtensionJson(directory, 'manifest.json');
  if (
    !isRecord(manifest) ||
    manifest.manifest_version !== 3 ||
    !isExtensionVersion(manifest.version)
  ) {
    throw new Error('Vimium requires a valid Manifest V3 extension.');
  }
  // The official philc/vimium manifest declares this content script. These markers identify
  // package shape, not provenance: an unpacked directory has no verified store signature.
  if (
    !(await vimiumNameMatches(directory, manifest)) ||
    !Array.isArray(manifest.content_scripts) ||
    !manifest.content_scripts.some(
      (script: unknown) =>
        isRecord(script) && Array.isArray(script.js) && script.js.includes(frontendScript),
    ) ||
    !isRecord(manifest.background) ||
    typeof manifest.background.service_worker !== 'string'
  ) {
    throw new Error('The directory does not match an unpacked Vimium extension.');
  }
  await extensionFile(directory, frontendScript);
  await extensionFile(directory, manifest.background.service_worker);
  return { directory, version: manifest.version };
}

function containsPath(parent: string, path: string): boolean {
  const child = relative(parent, path);
  return !isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`);
}

async function resolveStoreRoot(path: string): Promise<string> {
  if (await directoryExists(path)) return realpath(path);
  const parent = await resolveStoreRoot(dirname(path));
  return join(parent, basename(path));
}

async function copyVimiumTree(source: string, stage: string, root: Stats): Promise<void> {
  let entries = 0;
  let totalBytes = 0;
  const buffer = Buffer.alloc(64 * 1024);

  async function copyFile(from: string, to: string, info: Stats) {
    function checkBytes(bytes: number) {
      if (bytes > maxFileBytes || totalBytes + bytes > maxTotalBytes) {
        throw new Error('Vimium import exceeds the copy size limit.');
      }
    }
    checkBytes(info.size);
    const input = await openRegularFile(from, info);
    try {
      if (relative(from, await realpath(from)) !== '') {
        throw new Error('Vimium import does not allow symbolic links.');
      }
      const output = await open(to, 'wx', 0o600);
      try {
        let size = 0;
        while (true) {
          const { bytesRead } = await input.read({ buffer });
          if (bytesRead === 0) break;
          size += bytesRead;
          checkBytes(size);
          await output.writeFile(buffer.subarray(0, bytesRead));
        }
        totalBytes += size;
      } finally {
        await output.close();
      }
    } finally {
      await input.close();
    }
  }

  async function copyDirectory(from: string, to: string, depth: number, expected: Stats) {
    if (relative(from, await realpath(from)) !== '') {
      throw new Error('Vimium import does not allow symbolic links.');
    }
    const directory = await opendir(from);
    try {
      const current = await lstat(from);
      if (!current.isDirectory() || !sameNode(current, expected)) {
        throw new Error('Vimium import source directory changed during copying.');
      }
      for (let entry = await directory.read(); entry; entry = await directory.read()) {
        if (++entries > maxEntries || depth + 1 > maxDepth) {
          throw new Error('Vimium import exceeds the entry or nesting limit.');
        }
        const child = join(from, entry.name);
        const target = join(to, entry.name);
        const info = await lstat(child);
        if (info.isDirectory()) {
          await mkdir(target, { mode: 0o700 });
          await copyDirectory(child, target, depth + 1, info);
        } else if (info.isFile()) {
          await copyFile(child, target, info);
        } else {
          throw new Error('Vimium import does not allow symbolic links or special files.');
        }
      }
    } finally {
      await directory.close();
    }
  }

  await copyDirectory(source, stage, 0, root);
}

/** Use one store per absolute root inside the caller's Electron userData directory. */
export function createBrowserExtensionStore(rootDirectory: string): BrowserExtensionStore {
  if (!isAbsolute(rootDirectory))
    throw new Error('Browser extension store requires an absolute root.');
  const root = resolve(rootDirectory);
  const preferencesPath = join(root, preferencesFilename);
  const managed = join(root, 'managed');
  const installed = join(managed, 'vimium');
  const stage = join(managed, '.vimium-staging');
  const previous = join(managed, '.vimium-previous');
  let pending = Promise.resolve();

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    pending = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  async function ensureRoot() {
    if (!(await directoryExists(root))) await mkdir(root, { recursive: true, mode: 0o700 });
  }

  async function loadPreferences(): Promise<BrowserExtensionPreferences> {
    const info = (await directoryExists(root)) ? await statIfPresent(preferencesPath) : undefined;
    if (!info) return { defaultEnabled: false, projectOverrides: {} };
    return parsePreferences(
      JSON.parse(await readJsonText(preferencesPath, info, preferencesMaxBytes)),
    );
  }

  async function savePreferences(preferences: BrowserExtensionPreferences) {
    const contents = JSON.stringify({ formatVersion: 1, ...preferences }) + '\n';
    if (Buffer.byteLength(contents) > preferencesMaxBytes) {
      throw new Error('Browser extension preferences exceed the size limit.');
    }
    await ensureRoot();
    const temporary = join(root, `.preferences-${randomUUID()}.tmp`);
    const output = await open(temporary, 'wx', 0o600);
    try {
      try {
        await output.writeFile(contents);
        await output.sync();
      } finally {
        await output.close();
      }
      await rename(temporary, preferencesPath);
      return preferences;
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
  }

  async function recoverVimium(): Promise<boolean> {
    if (await directoryExists(installed)) return true;
    if (!(await directoryExists(previous))) return false;
    // Last run was interrupted between the two directory renames.
    await rename(previous, installed);
    return true;
  }

  return {
    readPreferences: () => serialize(loadPreferences),
    setDefaultEnabled: (enabled) =>
      serialize(async () => {
        if (typeof enabled !== 'boolean') throw new Error('Invalid browser extension default.');
        return savePreferences({ ...(await loadPreferences()), defaultEnabled: enabled });
      }),
    setProjectMode: (projectId, mode) =>
      serialize(async () => {
        if (!isProjectId(projectId) || (mode !== 'inherit' && !isOverride(mode))) {
          throw new Error('Invalid browser extension project preference.');
        }
        const preferences = await loadPreferences();
        const overrides = new Map(Object.entries(preferences.projectOverrides));
        if (mode === 'inherit') overrides.delete(projectId);
        else overrides.set(projectId, mode);
        return savePreferences({ ...preferences, projectOverrides: Object.fromEntries(overrides) });
      }),
    readVimium: () =>
      serialize(async () => {
        if (!(await directoryExists(root)) || !(await directoryExists(managed))) return null;
        return (await recoverVimium()) ? readVimium(installed) : null;
      }),
    importVimium: (sourceDirectory) =>
      serialize(async () => {
        if (!isAbsolute(sourceDirectory))
          throw new Error('Vimium import requires an absolute path.');
        const selected = resolve(sourceDirectory);
        const info = await lstat(selected);
        if (!info.isDirectory())
          throw new Error('Vimium import requires an unpacked, non-linked directory.');
        const source = await realpath(selected);
        if (!sameNode(info, await lstat(source))) throw new Error('Vimium import source changed.');
        const canonicalRoot = await resolveStoreRoot(root);
        if (containsPath(source, canonicalRoot) || containsPath(canonicalRoot, source)) {
          throw new Error('Vimium import source must not overlap the extension store.');
        }
        await ensureRoot();
        if (!(await directoryExists(managed))) await mkdir(managed, { mode: 0o700 });
        const replacing = await recoverVimium();
        if (await directoryExists(previous)) await rm(previous, { recursive: true });
        if (await directoryExists(stage)) await rm(stage, { recursive: true });
        await mkdir(stage, { mode: 0o700 });
        try {
          await copyVimiumTree(source, stage, info);
          const { version } = await readVimium(stage);
          if (replacing) await rename(installed, previous);
          try {
            await rename(stage, installed);
          } catch (error) {
            if (replacing) {
              try {
                await rename(previous, installed);
              } catch (rollbackError) {
                throw new AggregateError(
                  [error, rollbackError],
                  'Vimium import and rollback failed.',
                );
              }
            }
            throw error;
          }
          if (replacing) await rm(previous, { recursive: true }).catch(() => {});
          return { directory: installed, version };
        } catch (error) {
          await rm(stage, { recursive: true, force: true }).catch(() => {});
          throw error;
        }
      }),
  };
}
