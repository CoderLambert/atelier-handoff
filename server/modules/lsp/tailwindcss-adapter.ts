/**
 * @file Tailwind CSS v3/v4 语言服务适配器。
 * @implementation 识别 Tailwind v3 配置文件与 v4 主样式入口（含单仓/多 CSS 入口智能探测），按 workspace → managed → system-path 顺序解析 @tailwindcss/language-server，支持用户扩展设置覆盖 configFile 与 classFunctions 并热推送至运行中的 LSP。
 * @updated 2026-12-21T10:15:00-08:00
 */
import { access, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { isAbsolute, join, posix } from 'node:path';
import { getBuiltinEditorExtensionManifest } from '#shared/editor-extensions/index.js';
import { resolveExtensionExecutable } from '../editor-extensions/index.js';
import { findNearestRoot, type LspProbeEnv } from './registry.js';
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';

export const TAILWIND_EXTENSIONS = [
  '.html',
  '.css',
  '.scss',
  '.less',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
] as const;

export const TAILWIND_LANGUAGE_IDS = [
  'html',
  'css',
  'scss',
  'less',
  'javascript',
  'javascriptreact',
  'typescript',
  'typescriptreact',
  'vue',
  'svelte',
] as const;

const TAILWIND_V3_CONFIG_FILES = [
  'tailwind.config.js',
  'tailwind.config.ts',
  'tailwind.config.mjs',
  'tailwind.config.cjs',
] as const;

const TAILWIND_V4_PRIMARY_CSS_CANDIDATES = [
  'src/styles.css',
  'src/index.css',
  'src/app.css',
  'src/globals.css',
  'app/globals.css',
  'styles/globals.css',
  'frontend/src/styles.css',
  'frontend/src/index.css',
  'frontend/src/app.css',
  'client/src/index.css',
  'web/src/styles.css',
  'web/src/index.css',
  'packages/web/src/styles.css',
] as const;

const TAILWIND_V4_DEPS = new Set(['tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss']);
const TAILWIND_CSS_IMPORT_RE =
  /^\s*@import\s+['"]tailwindcss(?:\/(?:theme|utilities|preflight)\.css)?['"]/mu;
const VALID_CLASS_FUNCTION_RE = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/u;

export const DEFAULT_TAILWIND_CLASS_FUNCTIONS = [
  'cn',
  'clsx',
  'cva',
  'tw',
  'twMerge',
  'twJoin',
] as const;

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function hasTailwindV3Config(root: string): Promise<boolean> {
  for (const cfg of TAILWIND_V3_CONFIG_FILES) {
    if (await exists(join(root, cfg))) return true;
  }
  return false;
}

/**
 * Auto-detects the primary Tailwind v4 CSS entry file when no v3 `tailwind.config.*` exists.
 * Specifying the primary entry avoids slow/hanging multi-CSS scans in monorepos and container symlinks.
 */
export async function detectPrimaryTailwindCssEntry(root: string): Promise<string | null> {
  if (await hasTailwindV3Config(root)) {
    return null;
  }
  for (const candidate of TAILWIND_V4_PRIMARY_CSS_CANDIDATES) {
    try {
      const content = await readFile(join(root, candidate), 'utf8');
      if (TAILWIND_CSS_IMPORT_RE.test(content)) {
        return candidate;
      }
    } catch {
      // Ignore missing stylesheet candidates.
    }
  }
  return null;
}

export function sanitizeTailwindConfigFileSetting(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\\/gu, '/');
  if (!trimmed) return null;
  if (isAbsolute(trimmed) || trimmed.startsWith('/') || /^[A-Za-z]:\//u.test(trimmed)) return null;
  const normalized = posix.normalize(trimmed);
  if (
    !normalized ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../')
  ) {
    return null;
  }
  return normalized;
}

export function parseTailwindClassFunctionsSetting(raw: unknown): readonly string[] | null {
  if (typeof raw !== 'string') return null;
  const tokens = raw
    .split(/[\s,]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && VALID_CLASS_FUNCTION_RE.test(item));
  if (tokens.length === 0) return null;
  return [...new Set(tokens)];
}

export async function isTailwindProjectRoot(root: string): Promise<boolean> {
  if (await hasTailwindV3Config(root)) return true;
  const pkgPath = join(root, 'package.json');
  try {
    const raw = await readFile(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as {
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    const deps = {
      ...(parsed.dependencies ?? {}),
      ...(parsed.devDependencies ?? {}),
    };
    for (const dep of TAILWIND_V4_DEPS) {
      if (dep in deps) return true;
    }
  } catch {
    // No readable package.json.
  }
  return (await detectPrimaryTailwindCssEntry(root)) !== null;
}

export const DEFAULT_TAILWIND_LSP_SETTINGS: Readonly<
  Record<string, Readonly<Record<string, unknown>>>
> = {
  tailwindCSS: {
    validate: true,
    hovers: true,
    suggestions: true,
    colorDecorators: true,
    showPixelEquivalents: true,
    rootFontSize: 16,
    files: {
      exclude: [
        '**/.git/**',
        '**/node_modules/**',
        '**/.hg/**',
        '**/.svn/**',
        '**/dist/**',
        '**/build/**',
      ],
    },
    classAttributes: ['class', 'className', 'ngClass', 'class:list'],
    classFunctions: [...DEFAULT_TAILWIND_CLASS_FUNCTIONS],
    includeLanguages: {
      typescript: 'javascript',
      typescriptreact: 'javascriptreact',
    },
  },
  editor: {
    tabSize: 2,
  },
};

export async function buildTailwindLspSettings(
  root: string,
  userSettings?: Readonly<Record<string, unknown>>,
): Promise<Readonly<Record<string, Readonly<Record<string, unknown>>>>> {
  const explicitConfigFile = sanitizeTailwindConfigFileSetting(userSettings?.configFile);
  const resolvedConfigFile = explicitConfigFile ?? (await detectPrimaryTailwindCssEntry(root));
  const customClassFunctions = parseTailwindClassFunctionsSetting(userSettings?.classFunctions);

  return {
    ...DEFAULT_TAILWIND_LSP_SETTINGS,
    tailwindCSS: {
      ...DEFAULT_TAILWIND_LSP_SETTINGS.tailwindCSS,
      ...(customClassFunctions ? { classFunctions: customClassFunctions } : {}),
      ...(resolvedConfigFile ? { experimental: { configFile: resolvedConfigFile } } : {}),
    },
  };
}

export interface TailwindAdapterOptions {
  readonly dataDir: string;
  readonly probe?: LspProbeEnv;
  readonly getSettings?: (projectId?: string) => Readonly<Record<string, unknown>>;
}

export function createTailwindCssServerAdapter(options: TailwindAdapterOptions): LspServerAdapter {
  const manifest = getBuiltinEditorExtensionManifest('lsp.tailwindcss');
  const spec = manifest?.packageSpec;

  return {
    id: 'tailwindcss',
    priority: 200,
    languageIds: TAILWIND_LANGUAGE_IDS,
    extensions: TAILWIND_EXTENSIONS,
    async resolveRoot(absoluteFilePath, projectRoot) {
      const nearest = await findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: [...TAILWIND_V3_CONFIG_FILES, 'package.json'],
      });
      if (!nearest) return null;
      const hasTailwind =
        (await isTailwindProjectRoot(nearest)) ||
        (nearest !== projectRoot && (await isTailwindProjectRoot(projectRoot)));
      return hasTailwind ? nearest : null;
    },
    async resolveSettings(root, _projectRoot, projectId) {
      const userSettings = options.getSettings?.(projectId);
      return buildTailwindLspSettings(root, userSettings);
    },
    async resolveSpawn(
      root,
      projectRoot,
      _absoluteFilePath,
      projectId,
    ): Promise<LspServerSpawnSpec | null> {
      if (!spec) return null;
      const resolved = await resolveExtensionExecutable({
        dataDir: options.dataDir,
        extensionId: 'lsp.tailwindcss',
        spec,
        searchRoots: root === projectRoot ? [root] : [root, projectRoot],
        projectRoot,
        env: options.probe?.env,
        platform: options.probe?.platform,
      });
      if (!resolved) return null;
      const userSettings = options.getSettings?.(projectId);
      const defaultSettings = await buildTailwindLspSettings(root, userSettings);
      return {
        serverId: 'tailwindcss',
        backend: 'stdio',
        languageIds: TAILWIND_LANGUAGE_IDS,
        root,
        command: resolved.command,
        args: [...resolved.args, '--stdio'],
        defaultSettings,
      };
    },
  };
}
