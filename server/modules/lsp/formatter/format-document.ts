/**
 * @file 宿主受控多语言代码格式化编排入口（按候选优先级调度进程内 Prettier 与官方 CLI 格式化器）。
 * @implementation 结合项目配置文件自动排序候选格式化器，发生失败时记录结构化日志并安全回退至下一候选。
 * @updated 2026-12-26T08:08:00-06:00
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  getBuiltinEditorExtensionManifest,
} from '#shared/editor-extensions/index.js';
import type { LspFormatResponse } from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  managedPackageDir,
  resolveExtensionExecutable,
} from '#server/modules/editor-extensions/index.js';
import { fileExists, formatWithPrettierInProcess, loadPrettierApi } from './prettier-in-process.js';
import {
  buildFormatterArgs,
  DEFAULT_FORMAT_TIMEOUT_MS,
  runFormatterSubprocess,
  type SupportedFormatterId,
} from './subprocess.js';
import { computeMinimalDocumentTextEdits, inferFormatterLanguage } from './text-edits.js';

export type { SupportedFormatterId };

const SUPPORTED_FORMATTER_IDS = new Set<string>([
  'formatter.prettier',
  'formatter.biome',
  'formatter.ruff',
  'formatter.gofmt',
  'formatter.rustfmt',
  'formatter.taplo',
  'formatter.shfmt',
]);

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
