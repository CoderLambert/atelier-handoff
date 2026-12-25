/**
 * @file 管理终端快捷命令与脚本库的双层文件系统持久化、安全校验、迁移与后台执行。
 * @implementation 沿用 .atelier/commands/ 与 ~/.atelier/commands/ 双层目录与 mtime 签名缓存；脚本路径经 canonicalPath + isPathInside + readRegularFileNoFollow 防符号链接逃逸；后台执行直接复用 runScheduledScript。
 * @updated 2026-12-25T11:30:00-08:00
 */
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  DEFAULT_QUICK_COMMANDS,
  QUICK_COMMAND_MAX_ITEMS,
  QUICK_COMMAND_MAX_SCRIPT_BYTES,
  buildScriptInvocationLine,
  mergeQuickCommandLayers,
  quickCommandManifestSchema,
  renderQuickCommandLine,
  sanitizeQuickCommand,
  sanitizeScriptRelativePath,
  terminalQuickCommandSchema,
  type QuickCommandMode,
  type QuickCommandParam,
  type QuickCommandPrepareRunResponse,
  type QuickCommandShellKind,
  type QuickCommandsListResponse,
  type ScriptInterpreter,
  type TerminalQuickCommand,
  type TerminalQuickCommandWithBody,
} from '#shared/terminal/quick-commands.js';
import { openReadOnlySync, readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import { canonicalPath, isPathInside } from '#server/infra/platform/path.js';
import { runScheduledScript, type ScriptRunResult } from '#server/infra/platform/script-runner.js';

const MANIFEST_FILENAME = 'manifest.json';

interface CachedDir {
  signature: string;
  commands: TerminalQuickCommandWithBody[];
}

export interface QuickCommandsStoreOptions {
  readonly globalDir?: string;
}

export interface UpsertQuickCommandInput {
  readonly scope: 'project' | 'global';
  readonly projectRoot?: string | null;
  readonly id?: string;
  readonly label: string;
  readonly description?: string;
  readonly kind?: 'command' | 'script';
  readonly command?: string;
  readonly scriptPath?: string;
  readonly scriptBody?: string;
  readonly interpreter?: ScriptInterpreter;
  readonly cwd?: string;
  readonly params?: readonly QuickCommandParam[];
  readonly defaultMode?: QuickCommandMode;
  readonly aiCallable?: boolean;
  readonly confirmBeforeRun?: boolean;
  readonly hidden?: boolean;
}

export interface LegacyImportItem {
  readonly id: string;
  readonly label: string;
  readonly command: string;
  readonly scope?: 'global' | 'custom';
  readonly defaultMode?: QuickCommandMode;
}

function defaultGlobalCommandsDir(): string {
  return join(homedir(), '.atelier', 'commands');
}

export function projectCommandsDirFor(projectRoot: string): string {
  return join(projectRoot, '.atelier', 'commands');
}

function buildDirectorySignature(dirPath: string): string {
  if (!existsSync(dirPath)) return 'missing';
  const parts: string[] = [];
  const manifestPath = join(dirPath, MANIFEST_FILENAME);
  try {
    const st = lstatSync(manifestPath);
    parts.push(`m:${st.mtimeMs}:${st.size}`);
  } catch {
    parts.push('m:none');
  }
  const scriptsDir = join(dirPath, 'scripts');
  try {
    const dirSt = lstatSync(scriptsDir);
    parts.push(
      `sd:${dirSt.mtimeMs}:${dirSt.isSymbolicLink() ? 'L' : dirSt.isDirectory() ? 'D' : 'O'}`,
    );
    if (!dirSt.isSymbolicLink() && dirSt.isDirectory()) {
      const entries = readdirSync(scriptsDir).sort();
      for (const entry of entries) {
        try {
          const st = lstatSync(join(scriptsDir, entry));
          parts.push(`s:${entry}:${st.mtimeMs}:${st.size}:${st.isSymbolicLink() ? 'L' : 'F'}`);
        } catch {
          parts.push(`s:${entry}:err`);
        }
      }
    }
  } catch {
    /* scripts dir may not exist yet */
  }
  return parts.join('|');
}

const MAX_MANIFEST_BYTES = 256 * 1024;

function readRegularManifestSync(manifestPath: string): string | null {
  let fd: number | undefined;
  try {
    if (process.platform === 'win32') {
      const lst = lstatSync(manifestPath);
      if (lst.isSymbolicLink() || !lst.isFile()) return null;
    }
    fd = openReadOnlySync(manifestPath, { noFollow: true, nonBlock: true });
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > MAX_MANIFEST_BYTES) return null;
    const chunks: Buffer[] = [];
    const buf = Buffer.allocUnsafe(8192);
    let total = 0;
    for (;;) {
      const bytesRead = readSync(fd, buf, 0, buf.length, null);
      if (bytesRead <= 0) break;
      total += bytesRead;
      if (total > MAX_MANIFEST_BYTES) return null;
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }
    return Buffer.concat(chunks, total).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore close errors */
      }
    }
  }
}

function assertSafeRegularScriptPath(baseDir: string, relativeScriptPath: string): string {
  const safeRel = sanitizeScriptRelativePath(relativeScriptPath);
  const absPath = join(baseDir, safeRel);
  const canonicalBase = canonicalPath(baseDir);
  if (!existsSync(absPath)) {
    throw new AppError('QUICK_COMMAND_SCRIPT_NOT_FOUND', `脚本文件不存在：${safeRel}`, 404);
  }
  const lstat = lstatSync(absPath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new AppError(
      'QUICK_COMMAND_UNSAFE_SCRIPT',
      `不允许执行符号链接或非普通文件脚本：${safeRel}`,
      403,
    );
  }
  const canonicalTarget = canonicalPath(absPath);
  if (!isPathInside(canonicalBase, canonicalTarget)) {
    throw new AppError('QUICK_COMMAND_UNSAFE_SCRIPT', `脚本路径越界：${safeRel}`, 403);
  }
  return canonicalTarget;
}

async function readSafeScriptBody(
  baseDir: string,
  relativeScriptPath: string,
): Promise<{
  readonly resolvedPath: string;
  readonly body: string;
}> {
  const resolvedPath = assertSafeRegularScriptPath(baseDir, relativeScriptPath);
  const buffer = await readRegularFileNoFollow(resolvedPath, {
    maxBytes: QUICK_COMMAND_MAX_SCRIPT_BYTES,
  });
  return { resolvedPath, body: buffer.toString('utf8') };
}

function slugifyLabel(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || `cmd-${randomUUID().slice(0, 8)}`;
}

function defaultExtensionFor(interpreter: ScriptInterpreter): string {
  switch (interpreter) {
    case 'python3':
      return 'py';
    case 'node':
      return 'mjs';
    default:
      return 'sh';
  }
}

function canonicalDirKey(dirPath: string): string {
  if (existsSync(dirPath)) return canonicalPath(dirPath);
  const segments: string[] = [];
  let cursor = dirPath;
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) return canonicalPath(dirPath);
    segments.unshift(basename(cursor));
    cursor = parent;
  }
  return join(canonicalPath(cursor), ...segments);
}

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

  async upsert(input: UpsertQuickCommandInput): Promise<TerminalQuickCommandWithBody> {
    const dirPath = this.resolveScopeDir(input.scope, input.projectRoot);
    return this.withDirWriteLock(dirPath, async () => {
      const existing = await this.readLayer(dirPath, input.scope);

      const kind = input.kind ?? 'command';
      const label = input.label.trim().slice(0, 64);
      if (!label) {
        throw new AppError('INVALID_QUICK_COMMAND', '快捷命令名称不能为空。', 400);
      }

      const id =
        input.id?.trim() || `${input.scope}:${slugifyLabel(label)}-${randomUUID().slice(0, 6)}`;
      let command: string | undefined;
      let scriptPath: string | undefined;
      let interpreter: ScriptInterpreter | undefined;
      let resolvedScriptPath: string | undefined;
      let scriptBody: string | undefined;

      if (input.hidden) {
        command = input.command ? sanitizeQuickCommand(input.command) : 'noop';
      } else if (kind === 'command') {
        if (!input.command) {
          throw new AppError('INVALID_QUICK_COMMAND', '单行命令内容不能为空。', 400);
        }
        command = sanitizeQuickCommand(input.command);
      } else {
        interpreter = input.interpreter ?? 'bash';
        const ext = defaultExtensionFor(interpreter);
        scriptPath = sanitizeScriptRelativePath(
          input.scriptPath?.trim() || `scripts/${slugifyLabel(label)}.${ext}`,
        );
        if (input.scriptBody === undefined) {
          throw new AppError('INVALID_QUICK_COMMAND', '脚本正文不能为空。', 400);
        }
        const byteLength = Buffer.byteLength(input.scriptBody, 'utf8');
        if (byteLength === 0 || byteLength > QUICK_COMMAND_MAX_SCRIPT_BYTES) {
          throw new AppError('INVALID_QUICK_COMMAND', '脚本内容为空或超出 64KB 大小限制。', 400);
        }
        scriptBody = input.scriptBody;
      }

      // Validate manifest entry BEFORE touching the filesystem or writing 0o755 scripts.
      const entry = terminalQuickCommandSchema.parse({
        id,
        label,
        description: input.description?.trim() || undefined,
        scope: input.scope,
        kind,
        command,
        scriptPath,
        interpreter,
        cwd: input.cwd?.trim() || undefined,
        params: input.params && input.params.length > 0 ? [...input.params] : undefined,
        defaultMode: input.defaultMode ?? 'run',
        aiCallable: input.aiCallable ?? true,
        confirmBeforeRun: input.scope === 'project' ? true : (input.confirmBeforeRun ?? false),
        hidden: input.hidden ? true : undefined,
      });

      if (!input.hidden && kind === 'script' && scriptPath && scriptBody !== undefined) {
        const targetPath = join(dirPath, scriptPath);
        const scriptsDir = dirname(targetPath);
        if (existsSync(scriptsDir)) {
          const dirSt = lstatSync(scriptsDir);
          if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
            throw new AppError(
              'QUICK_COMMAND_UNSAFE_SCRIPT',
              'scripts 目录为符号链接或非目录，已拒绝写入。',
              403,
            );
          }
        }
        mkdirSync(scriptsDir, { recursive: true });
        const canonicalBase = canonicalPath(dirPath);
        const canonicalScriptsDir = canonicalPath(scriptsDir);
        if (!isPathInside(canonicalBase, canonicalScriptsDir)) {
          throw new AppError(
            'QUICK_COMMAND_UNSAFE_SCRIPT',
            'scripts 目录路径越界，已拒绝写入。',
            403,
          );
        }
        if (existsSync(targetPath)) {
          const st = lstatSync(targetPath);
          if (st.isSymbolicLink() || !st.isFile()) {
            throw new AppError(
              'QUICK_COMMAND_UNSAFE_SCRIPT',
              '目标脚本路径为符号链接，已拒绝写入。',
              403,
            );
          }
        }
        const tmpScriptPath = join(
          scriptsDir,
          `.${basename(targetPath)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`,
        );
        try {
          writeFileSync(tmpScriptPath, scriptBody, { encoding: 'utf8', mode: 0o755 });
          renameSync(tmpScriptPath, targetPath);
        } catch (error) {
          try {
            rmSync(tmpScriptPath, { force: true });
          } catch {
            /* ignore tmp cleanup errors */
          }
          throw error;
        }
        resolvedScriptPath = assertSafeRegularScriptPath(dirPath, scriptPath);
      }

      const plainExisting: TerminalQuickCommand[] = existing.map(
        ({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest,
      );
      const nextList = [entry, ...plainExisting.filter((item) => item.id !== entry.id)];
      this.writeManifest(dirPath, nextList);

      return {
        ...entry,
        scriptBody,
        resolvedScriptPath,
      };
    });
  }

  async remove(options: {
    readonly scope: 'project' | 'global' | 'builtin';
    readonly id: string;
    readonly projectRoot?: string | null;
  }): Promise<{ readonly removed: boolean }> {
    if (options.scope === 'builtin') {
      const builtin = DEFAULT_QUICK_COMMANDS.find((item) => item.id === options.id);
      if (!builtin) return { removed: false };
      return this.withDirWriteLock(this.globalDir, async () => {
        const existing = await this.readLayer(this.globalDir, 'global');
        const tombstone = terminalQuickCommandSchema.parse({
          id: builtin.id,
          label: builtin.label,
          scope: 'global',
          kind: 'command',
          command: builtin.command ?? 'noop',
          hidden: true,
        });
        const plainExisting = existing
          .filter((item) => item.id !== builtin.id)
          .map(({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest);
        this.writeManifest(this.globalDir, [tombstone, ...plainExisting]);
        return { removed: true };
      });
    }
    const dirPath = this.resolveScopeDir(options.scope, options.projectRoot);
    const scope = options.scope;
    return this.withDirWriteLock(dirPath, async () => {
      const existing = await this.readLayer(dirPath, scope);
      const target = existing.find((item) => item.id === options.id);
      if (!target) return { removed: false };

      const remaining = existing
        .filter((item) => item.id !== options.id)
        .map(({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest);
      this.writeManifest(dirPath, remaining);

      // Clean up orphaned script file if no remaining command references it
      if (
        target.kind === 'script' &&
        target.scriptPath &&
        !remaining.some((item) => item.scriptPath === target.scriptPath)
      ) {
        try {
          const resolved = assertSafeRegularScriptPath(dirPath, target.scriptPath);
          rmSync(resolved, { force: true });
        } catch {
          /* Ignore missing or unsafe script cleanup failures */
        }
      }
      return { removed: true };
    });
  }

  async restoreBuiltins(projectRoot?: string | null): Promise<{ readonly restored: number }> {
    let restored = 0;
    const dirs: Array<{ dir: string; scope: 'project' | 'global' }> = [
      { dir: this.globalDir, scope: 'global' },
    ];
    if (projectRoot) {
      dirs.push({ dir: projectCommandsDirFor(projectRoot), scope: 'project' });
    }
    for (const { dir, scope } of dirs) {
      await this.withDirWriteLock(dir, async () => {
        const existing = await this.readLayer(dir, scope);
        const next = existing.filter((item) => !(item.id.startsWith('builtin:') && item.hidden));
        if (next.length !== existing.length) {
          restored += existing.length - next.length;
          this.writeManifest(
            dir,
            next.map(({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest),
          );
        }
      });
    }
    return { restored };
  }

  async migrateLegacy(items: readonly LegacyImportItem[]): Promise<{ readonly imported: number }> {
    if (items.length === 0) return { imported: 0 };
    return this.withDirWriteLock(this.globalDir, async () => {
      const existing = await this.readLayer(this.globalDir, 'global');
      const seen = new Set(existing.map((item) => item.id));
      const additions: TerminalQuickCommand[] = [];

      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        additions.push(
          terminalQuickCommandSchema.parse({
            id: item.id,
            label: item.label.trim().slice(0, 64),
            scope: 'global',
            kind: 'command',
            command: sanitizeQuickCommand(item.command),
            defaultMode: item.defaultMode ?? 'run',
            aiCallable: true,
          }),
        );
      }

      if (additions.length === 0) return { imported: 0 };
      const plainExisting = existing.map(
        ({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest,
      );
      this.writeManifest(this.globalDir, [...additions, ...plainExisting]);
      return { imported: additions.length };
    });
  }

  async prepareRun(options: {
    readonly id: string;
    readonly projectRoot?: string | null;
    readonly params?: Readonly<Record<string, string>>;
    readonly shellKind?: QuickCommandShellKind;
  }): Promise<QuickCommandPrepareRunResponse> {
    const { commands } = await this.list(options.projectRoot);
    const item = commands.find((entry) => entry.id === options.id && !entry.hidden);
    if (!item) {
      throw new AppError('QUICK_COMMAND_NOT_FOUND', `找不到快捷命令：${options.id}`, 404);
    }

    const shellKind = options.shellKind ?? 'posix';
    const resolvedParams: Record<string, string> = {};
    for (const param of item.params ?? []) {
      const value = options.params?.[param.name] ?? param.default ?? '';
      if (param.required && value.trim() === '') {
        throw new AppError('QUICK_COMMAND_PARAM_MISSING', `缺少必填参数：${param.label}`, 400);
      }
      if (/[\r\n\0]/.test(value)) {
        throw new AppError(
          'INVALID_QUICK_COMMAND',
          `参数 ${param.name} 不能包含换行或空字节。`,
          400,
        );
      }
      resolvedParams[param.name] = value;
    }

    // Security invariant: project-scoped commands ALWAYS require confirmation regardless of manifest flag.
    const requiresConfirm = item.scope === 'project' || Boolean(item.confirmBeforeRun);

    if (item.kind === 'command') {
      const commandLine = renderQuickCommandLine(
        item.command ?? '',
        item.params ?? [],
        resolvedParams,
        shellKind,
      );
      return {
        id: item.id,
        label: item.label,
        scope: item.scope,
        kind: item.kind,
        commandLine,
        preview: commandLine,
        requiresConfirm,
      };
    }

    const baseDir = this.resolveScopeDir(
      item.scope === 'project' ? 'project' : 'global',
      options.projectRoot,
    );
    const { resolvedPath, body } = await readSafeScriptBody(baseDir, item.scriptPath ?? '');
    const commandLine = buildScriptInvocationLine({
      interpreter: item.interpreter ?? 'bash',
      absoluteScriptPath: resolvedPath,
      params: resolvedParams,
      shellKind,
    });

    return {
      id: item.id,
      label: item.label,
      scope: item.scope,
      kind: item.kind,
      commandLine,
      preview: body,
      requiresConfirm,
    };
  }

  async executeBackground(options: {
    readonly id: string;
    readonly projectRoot: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<ScriptRunResult> {
    const { commands } = await this.list(options.projectRoot);
    const item = commands.find((entry) => entry.id === options.id && !entry.hidden);
    if (!item) {
      throw new AppError('QUICK_COMMAND_NOT_FOUND', `找不到快捷命令：${options.id}`, 404);
    }

    const prepared = await this.prepareRun({
      id: options.id,
      projectRoot: options.projectRoot,
      params: options.params,
      shellKind: 'posix',
    });

    return this.executePreparedBackground({
      projectRoot: options.projectRoot,
      commandLine: prepared.commandLine,
      cwd: item.cwd ?? null,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
    });
  }

  async verifyPreparedScript(options: {
    readonly projectRoot?: string | null;
    readonly scope: 'project' | 'global';
    readonly scriptPath: string;
    readonly expectedBody: string;
  }): Promise<void> {
    const baseDir = this.resolveScopeDir(options.scope, options.projectRoot);
    const { body } = await readSafeScriptBody(baseDir, options.scriptPath);
    if (body !== options.expectedBody) {
      throw new AppError('QUICK_COMMAND_MODIFIED', '脚本内容在审批期间已变更，已中止执行。', 409);
    }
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
    if (!existsSync(options.projectRoot)) {
      throw new AppError('PROJECT_REQUIRED', '项目目录不存在。', 400);
    }
    if (options.verifyScript) {
      await this.verifyPreparedScript({
        projectRoot: options.projectRoot,
        ...options.verifyScript,
      });
    }

    return runScheduledScript({
      script: options.commandLine,
      projectRoot: options.projectRoot,
      scriptCwd: options.cwd ?? null,
      timeoutMs: options.timeoutMs ?? 60_000,
      signal: options.signal,
    });
  }
}

export const defaultQuickCommandsStore = new QuickCommandsStore();
