/**
 * @file 封装快捷命令与脚本库的写入变更操作（新增/更新、删除、恢复内置与旧数据迁移）。
 * @implementation 经由 QuickCommandMutationHost 的目录级串行写锁与原子清单写入保证并发安全。
 * @updated 2026-12-26T07:48:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  DEFAULT_QUICK_COMMANDS,
  QUICK_COMMAND_MAX_SCRIPT_BYTES,
  sanitizeQuickCommand,
  sanitizeScriptRelativePath,
  terminalQuickCommandSchema,
  type ScriptInterpreter,
  type TerminalQuickCommand,
  type TerminalQuickCommandWithBody,
} from '#shared/terminal/quick-commands.js';
import { canonicalPath, isPathInside } from '#server/infra/platform/path.js';
import {
  assertSafeRegularScriptPath,
  defaultExtensionFor,
  projectCommandsDirFor,
  slugifyLabel,
  type LegacyImportItem,
  type UpsertQuickCommandInput,
} from './fs-helpers.js';

export interface QuickCommandMutationHost {
  getGlobalDir(): string;
  resolveScopeDir(scope: 'project' | 'global', projectRoot?: string | null): string;
  withDirWriteLock<T>(dirPath: string, task: () => Promise<T>): Promise<T>;
  readLayer(dirPath: string, scope: 'project' | 'global'): Promise<TerminalQuickCommandWithBody[]>;
  writeManifest(dirPath: string, commands: readonly TerminalQuickCommand[]): void;
}

export async function upsertQuickCommand(
  host: QuickCommandMutationHost,
  input: UpsertQuickCommandInput,
): Promise<TerminalQuickCommandWithBody> {
  const dirPath = host.resolveScopeDir(input.scope, input.projectRoot);
  return host.withDirWriteLock(dirPath, async () => {
    const existing = await host.readLayer(dirPath, input.scope);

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
    host.writeManifest(dirPath, nextList);

    return {
      ...entry,
      scriptBody,
      resolvedScriptPath,
    };
  });
}

export async function removeQuickCommand(
  host: QuickCommandMutationHost,
  options: {
    readonly scope: 'project' | 'global' | 'builtin';
    readonly id: string;
    readonly projectRoot?: string | null;
  },
): Promise<{ readonly removed: boolean }> {
  if (options.scope === 'builtin') {
    const builtin = DEFAULT_QUICK_COMMANDS.find((item) => item.id === options.id);
    if (!builtin) return { removed: false };
    return host.withDirWriteLock(host.getGlobalDir(), async () => {
      const existing = await host.readLayer(host.getGlobalDir(), 'global');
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
      host.writeManifest(host.getGlobalDir(), [tombstone, ...plainExisting]);
      return { removed: true };
    });
  }
  const dirPath = host.resolveScopeDir(options.scope, options.projectRoot);
  const scope = options.scope;
  return host.withDirWriteLock(dirPath, async () => {
    const existing = await host.readLayer(dirPath, scope);
    const target = existing.find((item) => item.id === options.id);
    if (!target) return { removed: false };

    const remaining = existing
      .filter((item) => item.id !== options.id)
      .map(({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest);
    host.writeManifest(dirPath, remaining);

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

export async function restoreQuickCommandBuiltins(
  host: QuickCommandMutationHost,
  projectRoot?: string | null,
): Promise<{ readonly restored: number }> {
  let restored = 0;
  const dirs: Array<{ dir: string; scope: 'project' | 'global' }> = [
    { dir: host.getGlobalDir(), scope: 'global' },
  ];
  if (projectRoot) {
    dirs.push({ dir: projectCommandsDirFor(projectRoot), scope: 'project' });
  }
  for (const { dir, scope } of dirs) {
    await host.withDirWriteLock(dir, async () => {
      const existing = await host.readLayer(dir, scope);
      const next = existing.filter((item) => !(item.id.startsWith('builtin:') && item.hidden));
      if (next.length !== existing.length) {
        restored += existing.length - next.length;
        host.writeManifest(
          dir,
          next.map(({ scriptBody: _b, resolvedScriptPath: _r, ...rest }) => rest),
        );
      }
    });
  }
  return { restored };
}

export async function migrateLegacyQuickCommands(
  host: QuickCommandMutationHost,
  items: readonly LegacyImportItem[],
): Promise<{ readonly imported: number }> {
  if (items.length === 0) return { imported: 0 };
  return host.withDirWriteLock(host.getGlobalDir(), async () => {
    const existing = await host.readLayer(host.getGlobalDir(), 'global');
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
    host.writeManifest(host.getGlobalDir(), [...additions, ...plainExisting]);
    return { imported: additions.length };
  });
}
