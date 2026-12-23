/**
 * @file 宿主受控多语言代码格式化执行器（Prettier / Biome / Ruff / gofmt / rustfmt / Taplo / shfmt），输出标准化最小 LspTextEdit。
 * @implementation 复用成熟官方格式化引擎与 jsdiff 最小行级编辑：托管 Prettier（managed）通过受控 realpath 校验的 ESM Node API 进程内热执行，工作区与其余语言均在独立子进程中受硬超时与 SIGKILL 隔离执行（自动遵循 .prettierrc 与 .editorconfig），其余语言按 workspace → managed → system PATH 安全解析官方 CLI 并经 stdin/stdout 管道与硬超时/AbortSignal 保护执行。
 * @updated 2026-12-22T19:34:00-08:00
 */
import { access, readFile, realpath } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { diffLines } from 'diff';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  getBuiltinEditorExtensionManifest,
} from '#shared/editor-extensions/index.js';
import type { LspFormatResponse, LspTextEdit } from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { isPathInside } from '#server/infra/platform/path.js';
import {
  managedPackageDir,
  resolveExtensionExecutable,
  type ResolvedExtensionExecutable,
} from '#server/modules/editor-extensions/index.js';

const DEFAULT_FORMAT_TIMEOUT_MS = 6_000;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
const MAX_MINIMAL_DIFF_CHARS = 400_000;

export type SupportedFormatterId =
  | 'formatter.prettier'
  | 'formatter.biome'
  | 'formatter.ruff'
  | 'formatter.gofmt'
  | 'formatter.rustfmt'
  | 'formatter.taplo'
  | 'formatter.shfmt';

const SUPPORTED_FORMATTER_IDS = new Set<string>([
  'formatter.prettier',
  'formatter.biome',
  'formatter.ruff',
  'formatter.gofmt',
  'formatter.rustfmt',
  'formatter.taplo',
  'formatter.shfmt',
]);

interface PrettierModuleLike {
  readonly format: (source: string, options?: Record<string, unknown>) => Promise<string> | string;
  readonly resolveConfig?: (
    filePath: string,
    options?: { readonly editorconfig?: boolean; readonly useCache?: boolean },
  ) => Promise<Record<string, unknown> | null>;
}

const MAX_PRETTIER_API_CACHE = 8;
const prettierApiCache = new Map<string, Promise<PrettierModuleLike | null>>();

export interface FormatDocumentOptions {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly dataDir: string;
  readonly relativePath: string;
  readonly content?: string;
  readonly tabSize?: number;
  readonly insertSpaces?: boolean;
  readonly isExtensionEnabled?: (projectId: string | null, extensionId: string) => boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly resolveExecutable?: typeof resolveExtensionExecutable;
  readonly runProcess?: typeof runFormatterSubprocess;
}

export function inferFormatterLanguage(relativePath: string): string | null {
  const ext = extname(relativePath).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.mts':
    case '.cts':
      return 'typescript';
    case '.tsx':
      return 'typescriptreact';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'javascript';
    case '.jsx':
      return 'javascriptreact';
    case '.json':
      return 'json';
    case '.jsonc':
      return 'jsonc';
    case '.css':
      return 'css';
    case '.scss':
      return 'scss';
    case '.less':
      return 'less';
    case '.html':
    case '.htm':
      return 'html';
    case '.md':
    case '.mdx':
      return 'markdown';
    case '.yml':
    case '.yaml':
      return 'yaml';
    case '.graphql':
    case '.gql':
      return 'graphql';
    case '.py':
    case '.pyi':
      return 'python';
    case '.go':
      return 'go';
    case '.rs':
      return 'rust';
    case '.toml':
      return 'toml';
    case '.sh':
    case '.bash':
    case '.zsh':
      return 'shell';
    default:
      return null;
  }
}

export function computeFullDocumentTextEdit(
  original: string,
  formatted: string,
): readonly LspTextEdit[] {
  if (original === formatted) return [];
  const lines = original.split(/\r\n|\n/u);
  const endLine = Math.max(1, lines.length);
  const lastLine = lines[lines.length - 1] ?? '';
  const endColumn = lastLine.length + 1;
  return [
    {
      range: {
        line: 1,
        column: 1,
        endLine,
        endColumn,
      },
      newText: formatted,
    },
  ];
}

/**
 * 基于成熟 diff 库（jsdiff `diffLines`）计算最小非重叠 1-based 行级 `LspTextEdit[]`，
 * 避免格式化时全量替换破坏编辑器光标、折叠与撤销栈粒度。
 */
export function computeMinimalDocumentTextEdits(
  original: string,
  formatted: string,
): readonly LspTextEdit[] {
  if (original === formatted) return [];
  if (original.length + formatted.length > MAX_MINIMAL_DIFF_CHARS) {
    return computeFullDocumentTextEdit(original, formatted);
  }
  if (original.length === 0) {
    return [
      {
        range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
        newText: formatted,
      },
    ];
  }

  const prevLines = original.split(/\r\n|\n/u);
  const totalPrevLines = prevLines.length;
  const lineEndCol = (lineNumber: number): number =>
    (prevLines[Math.min(Math.max(1, lineNumber), totalPrevLines) - 1]?.length ?? 0) + 1;

  const chunks = diffLines(original, formatted);
  const edits: LspTextEdit[] = [];

  let curLine = 1;
  let curCol = 1;

  const advanceCursor = (segment: string): { line: number; col: number } => {
    let line = curLine;
    let col = curCol;
    for (let i = 0; i < segment.length; i += 1) {
      const ch = segment[i];
      if (ch === '\r') {
        if (segment[i + 1] === '\n') i += 1;
        line += 1;
        col = 1;
      } else if (ch === '\n') {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
    return { line, col };
  };

  let idx = 0;
  while (idx < chunks.length) {
    const chunk = chunks[idx];
    if (!chunk) {
      idx += 1;
      continue;
    }

    if (!chunk.added && !chunk.removed) {
      const nextPos = advanceCursor(chunk.value);
      curLine = nextPos.line;
      curCol = nextPos.col;
      idx += 1;
      continue;
    }

    const startLine = curLine;
    const startCol = curCol;
    let inserted = '';
    while (idx < chunks.length) {
      const part = chunks[idx];
      if (!part || (!part.added && !part.removed)) break;
      if (part.removed) {
        const nextPos = advanceCursor(part.value);
        curLine = nextPos.line;
        curCol = nextPos.col;
      } else if (part.added) {
        inserted += part.value;
      }
      idx += 1;
    }

    const clampedEndLine = Math.min(curLine, totalPrevLines);
    const clampedEndCol = Math.min(curCol, lineEndCol(clampedEndLine));
    edits.push({
      range: {
        line: Math.min(startLine, totalPrevLines),
        column: Math.min(startCol, lineEndCol(startLine)),
        endLine: clampedEndLine,
        endColumn: clampedEndCol,
      },
      newText: inserted,
    });
  }

  return edits;
}

async function fileExists(absPath: string): Promise<boolean> {
  try {
    await access(absPath, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolvePrettierEsmEntry(
  resolved: ResolvedExtensionExecutable,
  allowedRoot: string,
): Promise<string | null> {
  const realAllowedRoot = await realpath(allowedRoot).catch(() => resolve(allowedRoot));
  let curDir = dirname(resolved.entryPath);
  for (let depth = 0; depth < 3; depth += 1) {
    const pkgPath = join(curDir, 'package.json');
    try {
      const raw = await readFile(pkgPath, 'utf8');
      const parsed = JSON.parse(raw) as { name?: unknown };
      if (parsed.name === 'prettier') {
        const mjsCandidate = join(curDir, 'index.mjs');
        if (!(await fileExists(mjsCandidate))) return null;
        const realMjs = await realpath(mjsCandidate).catch(() => null);
        if (!realMjs || !isPathInside(realAllowedRoot, realMjs)) return null;
        return realMjs;
      }
    } catch {
      // Walk up to parent directory.
    }
    const parent = dirname(curDir);
    if (parent === curDir) break;
    curDir = parent;
  }
  return null;
}

async function loadPrettierApi(
  resolved: ResolvedExtensionExecutable,
  allowedRoot: string,
): Promise<PrettierModuleLike | null> {
  const realMjs = await resolvePrettierEsmEntry(resolved, allowedRoot);
  if (!realMjs) return null;

  const cacheKey = `${realMjs}@${resolved.version ?? ''}`;
  let cached = prettierApiCache.get(cacheKey);
  if (!cached) {
    if (prettierApiCache.size >= MAX_PRETTIER_API_CACHE) {
      const oldestKey = prettierApiCache.keys().next().value;
      if (oldestKey) prettierApiCache.delete(oldestKey);
    }
    cached = (async () => {
      try {
        const mod = (await import(pathToFileURL(realMjs).href)) as Record<string, unknown>;
        const candidate = (
          typeof mod.format === 'function'
            ? mod
            : mod.default && typeof (mod.default as Record<string, unknown>).format === 'function'
              ? (mod.default as Record<string, unknown>)
              : null
        ) as PrettierModuleLike | null;
        if (!candidate) {
          prettierApiCache.delete(cacheKey);
        }
        return candidate;
      } catch {
        prettierApiCache.delete(cacheKey);
        return null;
      }
    })();
    prettierApiCache.set(cacheKey, cached);
  }
  return cached;
}

async function formatWithPrettierInProcess(params: {
  readonly api: PrettierModuleLike;
  readonly absPath: string;
  readonly content: string;
  readonly tabSize?: number;
  readonly insertSpaces?: boolean;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly ok: boolean; readonly stdout: string }> {
  if (params.signal?.aborted) {
    return { ok: false, stdout: '' };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const timeoutPromise = new Promise<{ readonly ok: false; readonly stdout: '' }>(
    (resolveTimeout) => {
      onAbort = () => resolveTimeout({ ok: false, stdout: '' });
      params.signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => resolveTimeout({ ok: false, stdout: '' }), params.timeoutMs);
    },
  );

  const formatPromise = (async (): Promise<{ readonly ok: boolean; readonly stdout: string }> => {
    try {
      const resolvedConfig =
        typeof params.api.resolveConfig === 'function'
          ? ((await params.api.resolveConfig(params.absPath, {
              editorconfig: true,
              useCache: false,
            })) ?? {})
          : {};
      if (params.signal?.aborted) {
        return { ok: false, stdout: '' };
      }
      const formatOpts: Record<string, unknown> = {
        ...resolvedConfig,
        filepath: params.absPath,
      };
      if (resolvedConfig.tabWidth === undefined && params.tabSize !== undefined) {
        formatOpts.tabWidth = params.tabSize;
      }
      if (resolvedConfig.useTabs === undefined && params.insertSpaces !== undefined) {
        formatOpts.useTabs = !params.insertSpaces;
      }
      const formatted = await params.api.format(params.content, formatOpts);
      if (
        typeof formatted !== 'string' ||
        Buffer.byteLength(formatted, 'utf8') > MAX_STDOUT_BYTES
      ) {
        return { ok: false, stdout: '' };
      }
      return { ok: true, stdout: formatted };
    } catch {
      return { ok: false, stdout: '' };
    }
  })();

  try {
    return await Promise.race([formatPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) params.signal?.removeEventListener('abort', onAbort);
  }
}

export async function runFormatterSubprocess(params: {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly stdin: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly ok: boolean; readonly stdout: string; readonly stderr?: string }> {
  if (params.signal?.aborted) {
    return { ok: false, stdout: '' };
  }

  return new Promise((resolvePromise) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalBytes = 0;
    let totalStderrBytes = 0;
    const MAX_STDERR_BYTES = 4_096;

    const useWindowsBatchShell =
      process.platform === 'win32' && /\.(?:cmd|bat)$/iu.test(params.command);
    let spawnErrorMessage: string | undefined;

    const finish = (ok: boolean, stdout: string, fallbackError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onAbort);
      const capturedStderr =
        stderrChunks.length > 0 ? Buffer.concat(stderrChunks).toString('utf8') : undefined;
      const stderr = capturedStderr || spawnErrorMessage || fallbackError;
      resolvePromise(stderr ? { ok, stdout, stderr } : { ok, stdout });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(params.command, [...params.args], {
        cwd: params.cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        ...(useWindowsBatchShell ? { shell: true } : {}),
      });
    } catch (error) {
      spawnErrorMessage = error instanceof Error ? error.message : String(error);
      resolvePromise({ ok: false, stdout: '', stderr: spawnErrorMessage });
      return;
    }

    const killChild = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore kill failures on already-exited process.
      }
    };

    const onAbort = () => {
      killChild();
      finish(false, '');
    };

    const timer = setTimeout(() => {
      killChild();
      finish(false, '', `formatter timed out after ${params.timeoutMs}ms`);
    }, params.timeoutMs);

    params.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        killChild();
        finish(false, '');
        return;
      }
      chunks.push(chunk);
    });

    // Drain stderr while retaining a bounded snippet for CLI compatibility diagnostics.
    child.stderr?.on('data', (chunk: Buffer) => {
      if (totalStderrBytes < MAX_STDERR_BYTES) {
        const remaining = MAX_STDERR_BYTES - totalStderrBytes;
        stderrChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
        totalStderrBytes += Math.min(chunk.length, remaining);
      }
    });

    child.on('error', (error: Error) => {
      spawnErrorMessage = error.message || String(error);
      finish(false, '', spawnErrorMessage);
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish(true, Buffer.concat(chunks).toString('utf8'));
      } else {
        finish(false, '');
      }
    });

    child.stdin?.on('error', () => undefined);
    child.stdin?.end(params.stdin, 'utf8');
  });
}

export function buildFormatterArgs(
  formatterId: SupportedFormatterId,
  resolved: ResolvedExtensionExecutable,
  absPath: string,
  options: { readonly tabSize?: number; readonly insertSpaces?: boolean },
): readonly string[] {
  switch (formatterId) {
    case 'formatter.biome': {
      const args = [...resolved.args, 'format', '--stdin-file-path', absPath];
      if (options.insertSpaces !== undefined) {
        args.push('--indent-style', options.insertSpaces ? 'space' : 'tab');
      }
      if (options.tabSize !== undefined) {
        args.push('--indent-width', String(options.tabSize));
      }
      return args;
    }
    case 'formatter.prettier':
      // Prettier respects local .prettierrc / prettier.config.* automatically with --stdin-filepath.
      return [...resolved.args, '--stdin-filepath', absPath];
    case 'formatter.ruff':
      return [...resolved.args, 'format', '--stdin-filename', absPath, '-'];
    case 'formatter.gofmt':
      return [...resolved.args];
    case 'formatter.rustfmt':
      return [...resolved.args, '--emit', 'stdout'];
    case 'formatter.taplo':
      return [...resolved.args, 'fmt', '-'];
    case 'formatter.shfmt': {
      const args = [...resolved.args, '-filename', absPath];
      if (
        options.insertSpaces === true &&
        typeof options.tabSize === 'number' &&
        options.tabSize > 0
      ) {
        args.push('-i', String(Math.trunc(options.tabSize)));
      }
      args.push('-');
      return args;
    }
  }
}

async function resolveOrderedFormatterCandidates(
  language: string,
  projectId: string,
  projectRoot: string,
  isEnabled: (projectId: string | null, extensionId: string) => boolean,
): Promise<readonly SupportedFormatterId[]> {
  const eligible = BUILTIN_EDITOR_EXTENSIONS.filter(
    (manifest): manifest is typeof manifest & { id: SupportedFormatterId } =>
      manifest.kind === 'formatter' &&
      SUPPORTED_FORMATTER_IDS.has(manifest.id) &&
      manifest.languages.includes(language) &&
      isEnabled(projectId, manifest.id),
  ).map((manifest) => manifest.id);

  if (eligible.length <= 1) {
    return eligible;
  }

  const hasBiome = eligible.includes('formatter.biome');
  const hasPrettier = eligible.includes('formatter.prettier');
  if (hasBiome && hasPrettier) {
    const hasBiomeConfig =
      (await fileExists(join(projectRoot, 'biome.json'))) ||
      (await fileExists(join(projectRoot, 'biome.jsonc')));
    const others = eligible.filter((id) => id !== 'formatter.biome' && id !== 'formatter.prettier');
    return hasBiomeConfig
      ? ['formatter.biome', 'formatter.prettier', ...others]
      : ['formatter.prettier', 'formatter.biome', ...others];
  }

  return eligible;
}

export async function formatProjectDocument(
  options: FormatDocumentOptions,
): Promise<LspFormatResponse> {
  const language = inferFormatterLanguage(options.relativePath);
  if (!language) {
    return { formatted: false, edits: [] };
  }

  const absPath = await resolveProjectPath(options.projectRoot, options.relativePath);
  const content = options.content !== undefined ? options.content : await readFile(absPath, 'utf8');

  const isEnabled = options.isExtensionEnabled ?? (() => true);
  const orderedCandidates = await resolveOrderedFormatterCandidates(
    language,
    options.projectId,
    options.projectRoot,
    isEnabled,
  );
  if (orderedCandidates.length === 0) {
    return { formatted: false, edits: [] };
  }

  const resolver = options.resolveExecutable ?? resolveExtensionExecutable;
  const runner = options.runProcess ?? runFormatterSubprocess;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FORMAT_TIMEOUT_MS;

  let lastFailedFormatterId: string | undefined;
  let lastFailedError: string | undefined;

  for (const formatterId of orderedCandidates) {
    const manifest = getBuiltinEditorExtensionManifest(formatterId);
    if (!manifest?.packageSpec) continue;

    const resolved = await resolver({
      dataDir: options.dataDir,
      extensionId: formatterId,
      spec: manifest.packageSpec,
      projectRoot: options.projectRoot,
    });
    if (!resolved) continue;

    let result: { readonly ok: boolean; readonly stdout: string; readonly stderr?: string } | null =
      null;

    // Fast path: run host-managed Prettier via its official ESM Node API in-process
    // (~15-40ms vs ~800ms cold Node CLI spawn). Workspace Prettier stays isolated in a
    // subprocess with SIGKILL timeout enforcement to prevent untrusted repo code execution.
    if (
      formatterId === 'formatter.prettier' &&
      !options.runProcess &&
      resolved.source === 'managed'
    ) {
      const allowedRoot = managedPackageDir(options.dataDir, formatterId);
      const api = await loadPrettierApi(resolved, allowedRoot);
      if (api) {
        result = await formatWithPrettierInProcess({
          api,
          absPath,
          content,
          tabSize: options.tabSize,
          insertSpaces: options.insertSpaces,
          timeoutMs,
          signal: options.signal,
        });
      }
    }

    if (!result) {
      const args = buildFormatterArgs(formatterId, resolved, absPath, {
        tabSize: options.tabSize,
        insertSpaces: options.insertSpaces,
      });
      result = await runner({
        command: resolved.command,
        args,
        cwd: options.projectRoot,
        stdin: content,
        timeoutMs,
        signal: options.signal,
      });
      // Legacy shfmt v2 or wrapper scripts may reject `-filename`; retry once without it.
      if (
        formatterId === 'formatter.shfmt' &&
        !result.ok &&
        args.includes('-filename') &&
        Boolean(
          result.stderr &&
          /flag provided but not defined:\s*-filename|unknown flag[^\r\n]*-filename|invalid option[^\r\n]*filename/iu.test(
            result.stderr,
          ),
        )
      ) {
        const filenameIdx = args.indexOf('-filename');
        const fallbackArgs = args.filter(
          (_, idx) => filenameIdx < 0 || (idx !== filenameIdx && idx !== filenameIdx + 1),
        );
        result = await runner({
          command: resolved.command,
          args: fallbackArgs,
          cwd: options.projectRoot,
          stdin: content,
          timeoutMs,
          signal: options.signal,
        });
      }
    }

    if (!result.ok) {
      lastFailedFormatterId = formatterId;
      const firstLine = result.stderr
        ?.split(/\r?\n/u)
        .map((line) => line.trim())
        .find((line) => line.length > 0);
      lastFailedError = firstLine
        ? firstLine.slice(0, 240)
        : 'formatter exited with non-zero status';
      console.warn('[lsp-format] formatter failed', {
        formatterId,
        path: options.relativePath,
        command: resolved.command,
        error: lastFailedError,
      });
      continue;
    }

    const edits = computeMinimalDocumentTextEdits(content, result.stdout);
    return {
      formatted: edits.length > 0,
      formatterId,
      edits: [...edits],
    };
  }

  return lastFailedFormatterId
    ? {
        formatted: false,
        formatterId: lastFailedFormatterId,
        edits: [],
        ...(lastFailedError ? { error: lastFailedError } : {}),
      }
    : { formatted: false, edits: [] };
}
