/**
 * @file 宿主受控代码格式化执行器（Prettier / Biome），输出标准化 LspTextEdit。
 * @implementation 按 workspace node_modules → managed package → system PATH 安全解析可执行入口，通过 stdin/stdout 管道执行格式化并施加硬超时与 AbortSignal 终止保护，杜绝直接 spawn node_modules/.bin 脚本。
 * @updated 2026-12-21T08:36:00-08:00
 */
import { access, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { spawn } from 'node:child_process';
import { extname, join } from 'node:path';
import { diffLines } from 'diff';
import { getBuiltinEditorExtensionManifest } from '#shared/editor-extensions/index.js';
import type { LspFormatResponse, LspTextEdit } from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  resolveExtensionExecutable,
  type ResolvedExtensionExecutable,
} from '#server/modules/editor-extensions/index.js';

const DEFAULT_FORMAT_TIMEOUT_MS = 4_000;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024;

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
    case '.jsonc':
      return 'json';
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
    default:
      return null;
  }
}

const MAX_MINIMAL_DIFF_CHARS = 400_000;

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

export async function runFormatterSubprocess(params: {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly stdin: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly ok: boolean; readonly stdout: string }> {
  if (params.signal?.aborted) {
    return { ok: false, stdout: '' };
  }

  return new Promise((resolvePromise) => {
    let settled = false;
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const child = spawn(params.command, [...params.args], {
      cwd: params.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const finish = (ok: boolean, stdout: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', onAbort);
      resolvePromise({ ok, stdout });
    };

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
      finish(false, '');
    }, params.timeoutMs);

    params.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_STDOUT_BYTES) {
        killChild();
        finish(false, '');
        return;
      }
      chunks.push(chunk);
    });

    // Drain stderr so child never blocks on pipe buffer.
    child.stderr.on('data', () => undefined);

    child.on('error', () => {
      finish(false, '');
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish(true, Buffer.concat(chunks).toString('utf8'));
      } else {
        finish(false, '');
      }
    });

    child.stdin.on('error', () => undefined);
    child.stdin.end(params.stdin, 'utf8');
  });
}

function buildFormatterArgs(
  formatterId: 'formatter.prettier' | 'formatter.biome',
  resolved: ResolvedExtensionExecutable,
  absPath: string,
  options: { readonly tabSize?: number; readonly insertSpaces?: boolean },
): readonly string[] {
  if (formatterId === 'formatter.biome') {
    const args = [...resolved.args, 'format', '--stdin-file-path', absPath];
    if (options.insertSpaces !== undefined) {
      args.push('--indent-style', options.insertSpaces ? 'space' : 'tab');
    }
    if (options.tabSize !== undefined) {
      args.push('--indent-width', String(options.tabSize));
    }
    return args;
  }

  // Prettier respects local .prettierrc / prettier.config.* automatically with --stdin-filepath.
  return [...resolved.args, '--stdin-filepath', absPath];
}

export async function formatProjectDocument(
  options: FormatDocumentOptions,
): Promise<LspFormatResponse> {
  const language = inferFormatterLanguage(options.relativePath);
  if (!language) {
    return { formatted: false, edits: [] };
  }

  const absPath = await resolveProjectPath(options.projectRoot, options.relativePath);
  const content =
    options.content !== undefined ? options.content : await readFile(absPath, 'utf8');

  const isEnabled = options.isExtensionEnabled ?? (() => true);
  const biomeManifest = getBuiltinEditorExtensionManifest('formatter.biome');
  const prettierManifest = getBuiltinEditorExtensionManifest('formatter.prettier');

  const biomeEligible =
    Boolean(biomeManifest?.languages.includes(language)) &&
    isEnabled(options.projectId, 'formatter.biome');
  const prettierEligible =
    Boolean(prettierManifest?.languages.includes(language)) &&
    isEnabled(options.projectId, 'formatter.prettier');

  if (!biomeEligible && !prettierEligible) {
    return { formatted: false, edits: [] };
  }

  // When both formatters are enabled, prefer Biome if biome.json(c) exists at project root.
  const hasBiomeConfig =
    biomeEligible &&
    ((await fileExists(join(options.projectRoot, 'biome.json'))) ||
      (await fileExists(join(options.projectRoot, 'biome.jsonc'))));

  const orderedCandidates: Array<'formatter.biome' | 'formatter.prettier'> = [];
  if (biomeEligible && hasBiomeConfig) orderedCandidates.push('formatter.biome');
  if (prettierEligible) orderedCandidates.push('formatter.prettier');
  if (biomeEligible && !hasBiomeConfig) orderedCandidates.push('formatter.biome');

  const resolver = options.resolveExecutable ?? resolveExtensionExecutable;
  const runner = options.runProcess ?? runFormatterSubprocess;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FORMAT_TIMEOUT_MS;

  for (const formatterId of orderedCandidates) {
    const manifest = formatterId === 'formatter.biome' ? biomeManifest : prettierManifest;
    if (!manifest?.packageSpec) continue;

    const resolved = await resolver({
      dataDir: options.dataDir,
      extensionId: formatterId,
      spec: manifest.packageSpec,
      projectRoot: options.projectRoot,
    });
    if (!resolved) continue;

    const args = buildFormatterArgs(formatterId, resolved, absPath, {
      tabSize: options.tabSize,
      insertSpaces: options.insertSpaces,
    });

    const result = await runner({
      command: resolved.command,
      args,
      cwd: options.projectRoot,
      stdin: content,
      timeoutMs,
      signal: options.signal,
    });
    if (!result.ok) {
      return { formatted: false, formatterId, edits: [] };
    }

    const edits = computeMinimalDocumentTextEdits(content, result.stdout);
    return {
      formatted: edits.length > 0,
      formatterId,
      edits: [...edits],
    };
  }

  return { formatted: false, edits: [] };
}
