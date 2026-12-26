/**
 * @file 终端快捷命令与脚本库存储服务（QuickCommandsStore）。
 * @implementation 负责三层（project > global > builtin）清单缓存与读取，并将写入变更与运行执行分别委托给 mutations.ts 与 runner.ts。
 * @updated 2026-12-26T07:48:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  DEFAULT_QUICK_COMMANDS,
  mergeQuickCommandLayers,
  QUICK_COMMAND_MAX_ITEMS,
  quickCommandManifestSchema,
  type QuickCommandPrepareRunResponse,
  type QuickCommandShellKind,
  type QuickCommandsListResponse,
  type TerminalQuickCommand,
  type TerminalQuickCommandWithBody,
} from '#shared/terminal/quick-commands.js';
import { readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import type { ScriptRunResult } from '#server/infra/platform/script-runner.js';
import {
  buildDirectorySignature,
  canonicalDirKey,
  defaultGlobalCommandsDir,
  MANIFEST_FILENAME,
  projectCommandsDirFor,
  readRegularManifestSync,
  readSafeScriptBody,
  type CachedDir,
  type LegacyImportItem,
  type QuickCommandsStoreOptions,
  type UpsertQuickCommandInput,
} from './fs-helpers.js';
import {
  migrateLegacyQuickCommands,
  removeQuickCommand,
  restoreQuickCommandBuiltins,
  upsertQuickCommand,
  type QuickCommandMutationHost,
} from './mutations.js';
import {
  executePreparedQuickCommandBackground,
  executeQuickCommandBackground,
  prepareQuickCommandRun,
  verifyPreparedQuickCommandScript,
  type QuickCommandRunnerHost,
} from './runner.js';

export {
  projectCommandsDirFor,
  type LegacyImportItem,
  type QuickCommandsStoreOptions,
  type UpsertQuickCommandInput,
};

export class QuickCommandsStore {
  private readonly globalDir: string;
  private readonly cache = new Map<string, CachedDir>();
  private readonly syncAiCallableCache = new Map<
    string,
    { readonly signature: string; readonly value: boolean }
  >();
  private readonly writeQueues = new Map<string, Promise<unknown>>();

  constructor(options: QuickCommandsStoreOptions = {}) {
    this.globalDir = options.globalDir ?? defaultGlobalCommandsDir();
  }

  getGlobalDir(): string {
    return this.globalDir;
  }

  private resolveScopeDir(scope: 'project' | 'global', projectRoot?: string | null): string {
    if (scope === 'global') return this.globalDir;
    if (!projectRoot) {
      throw new AppError('PROJECT_REQUIRED', '项目级快捷命令需要有效的项目上下文。', 400);
    }
    return projectCommandsDirFor(projectRoot);
  }

  private async withDirWriteLock<T>(dirPath: string, task: () => Promise<T>): Promise<T> {
    const key = canonicalDirKey(dirPath);
    const previous = this.writeQueues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(() => task());
    const tracked = run
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (this.writeQueues.get(key) === tracked) {
          this.writeQueues.delete(key);
        }
      });
    this.writeQueues.set(key, tracked);
    return run;
  }

  private async readLayer(
    dirPath: string,
    scope: 'project' | 'global',
  ): Promise<TerminalQuickCommandWithBody[]> {
    const cacheKey = canonicalDirKey(dirPath);
    const signature = buildDirectorySignature(dirPath);
    const cached = this.cache.get(cacheKey);
    if (cached && cached.signature === signature) {
      return cached.commands;
    }

    const manifestPath = join(dirPath, MANIFEST_FILENAME);
    if (!existsSync(manifestPath)) {
      this.cache.set(cacheKey, { signature, commands: [] });
      return [];
    }

    let rawText: string;
    try {
      const buf = await readRegularFileNoFollow(manifestPath, { maxBytes: 256 * 1024 });
      rawText = buf.toString('utf8');
    } catch (error) {
      console.warn('[quick-commands] Failed to read manifest.json', {
        dirPath,
        scope,
        error: error instanceof Error ? error.message : String(error),
      });
      this.cache.set(cacheKey, { signature, commands: [] });
      return [];
    }

    let parsedManifest;
    try {
      parsedManifest = quickCommandManifestSchema.safeParse(JSON.parse(rawText));
    } catch (error) {
      console.warn('[quick-commands] Failed to parse manifest.json JSON', {
        dirPath,
        scope,
        error: error instanceof Error ? error.message : String(error),
      });
      this.cache.set(cacheKey, { signature, commands: [] });
      return [];
    }
    if (!parsedManifest.success) {
      console.warn('[quick-commands] Invalid manifest.json schema', {
        dirPath,
        scope,
        issues: parsedManifest.error.issues.map(
          (issue) => `${issue.path.join('.')}: ${issue.message}`,
        ),
      });
      this.cache.set(cacheKey, { signature, commands: [] });
      return [];
    }

    const items: TerminalQuickCommandWithBody[] = [];
    for (const rawItem of parsedManifest.data.commands) {
      const normalized: TerminalQuickCommandWithBody = {
        ...rawItem,
        scope,
      };
      if (normalized.kind === 'script' && normalized.scriptPath && !normalized.hidden) {
        try {
          const { resolvedPath, body } = await readSafeScriptBody(dirPath, normalized.scriptPath);
          normalized.resolvedScriptPath = resolvedPath;
          normalized.scriptBody = body;
        } catch {
          // Leave scriptBody undefined if script is missing or unsafe; prepareRun will fail closed.
        }
      }
      items.push(normalized);
    }

    this.cache.set(cacheKey, { signature, commands: items });
    return items;
  }

  private writeManifest(dirPath: string, commands: readonly TerminalQuickCommand[]): void {
    mkdirSync(dirPath, { recursive: true });
    const manifestPath = join(dirPath, MANIFEST_FILENAME);
    const tmpPath = join(
      dirPath,
      `${MANIFEST_FILENAME}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`,
    );
    const sanitized = commands.slice(0, QUICK_COMMAND_MAX_ITEMS);
    const payload = `${JSON.stringify({ version: 1, commands: sanitized }, null, 2)}\n`;
    try {
      writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o644 });
      renameSync(tmpPath, manifestPath);
    } catch (error) {
      try {
        rmSync(tmpPath, { force: true });
      } catch {
        /* ignore tmp cleanup errors */
      }
      throw error;
    }
    const cacheKey = canonicalDirKey(dirPath);
    this.cache.delete(cacheKey);
    this.syncAiCallableCache.delete(cacheKey);
  }

  async list(projectRoot?: string | null): Promise<QuickCommandsListResponse> {
    const projectDir = projectRoot ? projectCommandsDirFor(projectRoot) : null;
    const [projectCommands, globalCommands] = await Promise.all([
      projectDir ? this.readLayer(projectDir, 'project') : Promise.resolve([]),
      this.readLayer(this.globalDir, 'global'),
    ]);

    const commands = mergeQuickCommandLayers<TerminalQuickCommandWithBody>({
      project: projectCommands,
      global: globalCommands,
      builtins: DEFAULT_QUICK_COMMANDS.map((item) => ({ ...item })),
    });

    return {
      commands,
      projectCommandsDir: projectDir,
      globalCommandsDir: this.globalDir,
    };
  }

  hasAiCallableCustomCommandsSync(projectRoot?: string | null): boolean {
    const dirs = [...(projectRoot ? [projectCommandsDirFor(projectRoot)] : []), this.globalDir];
    for (const dirPath of dirs) {
      const cacheKey = canonicalDirKey(dirPath);
      const manifestPath = join(dirPath, MANIFEST_FILENAME);
      let signature = 'missing';
      try {
        const st = lstatSync(manifestPath);
        signature = `${st.mtimeMs}:${st.size}:${st.isSymbolicLink() ? 'L' : st.isFile() ? 'F' : 'O'}`;
      } catch {
        this.syncAiCallableCache.delete(cacheKey);
        continue;
      }
      const cached = this.syncAiCallableCache.get(cacheKey);
      if (cached && cached.signature === signature) {
        if (cached.value) return true;
        continue;
      }
      const rawText = readRegularManifestSync(manifestPath);
      let hasCallable = false;
      if (rawText !== null) {
        try {
          const parsed = quickCommandManifestSchema.safeParse(JSON.parse(rawText));
          if (parsed.success) {
            hasCallable = parsed.data.commands.some(
              (item) => !item.hidden && item.aiCallable !== false,
            );
          }
        } catch {
          hasCallable = false;
        }
      }
      this.syncAiCallableCache.set(cacheKey, { signature, value: hasCallable });
      if (hasCallable) return true;
    }
    return false;
  }

  async listAiCallable(projectRoot?: string | null): Promise<TerminalQuickCommandWithBody[]> {
    const { commands } = await this.list(projectRoot);
    return commands.filter((item) => !item.hidden && item.aiCallable !== false);
  }

  private readonly mutationHost: QuickCommandMutationHost = {
    getGlobalDir: () => this.globalDir,
    resolveScopeDir: (scope, projectRoot) => this.resolveScopeDir(scope, projectRoot),
    withDirWriteLock: (dirPath, task) => this.withDirWriteLock(dirPath, task),
    readLayer: (dirPath, scope) => this.readLayer(dirPath, scope),
    writeManifest: (dirPath, commands) => this.writeManifest(dirPath, commands),
  };

  private readonly runnerHost: QuickCommandRunnerHost = {
    list: (projectRoot) => this.list(projectRoot),
    resolveScopeDir: (scope, projectRoot) => this.resolveScopeDir(scope, projectRoot),
  };

  async upsert(input: UpsertQuickCommandInput): Promise<TerminalQuickCommandWithBody> {
    return upsertQuickCommand(this.mutationHost, input);
  }

  async remove(options: {
    readonly id: string;
    readonly scope: 'project' | 'global' | 'builtin';
    readonly projectRoot?: string | null;
  }): Promise<{ readonly removed: boolean }> {
    return removeQuickCommand(this.mutationHost, options);
  }

  async restoreBuiltins(projectRoot?: string | null): Promise<{ readonly restored: number }> {
    return restoreQuickCommandBuiltins(this.mutationHost, projectRoot);
  }

  async migrateLegacy(items: readonly LegacyImportItem[]): Promise<{ readonly imported: number }> {
    return migrateLegacyQuickCommands(this.mutationHost, items);
  }

  async prepareRun(options: {
    readonly id: string;
    readonly projectRoot?: string | null;
    readonly params?: Readonly<Record<string, string>>;
    readonly shellKind?: QuickCommandShellKind;
  }): Promise<QuickCommandPrepareRunResponse> {
    return prepareQuickCommandRun(this.runnerHost, options);
  }

  async executeBackground(options: {
    readonly id: string;
    readonly projectRoot: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<ScriptRunResult> {
    return executeQuickCommandBackground(this.runnerHost, options);
  }

  async verifyPreparedScript(options: {
    readonly projectRoot?: string | null;
    readonly scope: 'project' | 'global';
    readonly scriptPath: string;
    readonly expectedBody: string;
  }): Promise<void> {
    return verifyPreparedQuickCommandScript(this.runnerHost, options);
  }

  async executePreparedBackground(options: {
    readonly projectRoot: string;
    readonly commandLine: string;
    readonly cwd?: string | null;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly verifyScript?: {
      readonly scope: 'project' | 'global';
      readonly scriptPath: string;
      readonly expectedBody: string;
    };
  }): Promise<ScriptRunResult> {
    return executePreparedQuickCommandBackground(this.runnerHost, options);
  }
}

export const defaultQuickCommandsStore = new QuickCommandsStore();
