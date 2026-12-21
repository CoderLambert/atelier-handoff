/**
 * @file Tailwind CSS v3/v4 语言服务适配器。
 * @implementation 识别 Tailwind v3 配置文件与 v4 CSS/@tailwindcss 依赖，按 workspace → managed → system-path 顺序安全解析并以 process.execPath 启动 @tailwindcss/language-server，注入与 VS Code 一致的默认配置（含像素等价换算、排除目录与色值装饰器）。
 * @updated 2026-12-21T09:57:00-08:00
 */
import { access, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { join } from 'node:path';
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

const TAILWIND_V4_DEPS = new Set(['tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss']);

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function isTailwindProjectRoot(root: string): Promise<boolean> {
  for (const cfg of TAILWIND_V3_CONFIG_FILES) {
    if (await exists(join(root, cfg))) return true;
  }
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
  for (const cssCandidate of [
    'src/index.css',
    'src/styles.css',
    'src/app.css',
    'app/globals.css',
  ]) {
    try {
      const content = await readFile(join(root, cssCandidate), 'utf8');
      if (/^\s*@import\s+['"]tailwindcss['"]/mu.test(content)) {
        return true;
      }
    } catch {
      // Ignore missing stylesheet candidates.
    }
  }
  return false;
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
    classFunctions: ['cn', 'clsx', 'cva', 'tw', 'twMerge', 'twJoin'],
    includeLanguages: {
      typescript: 'javascript',
      typescriptreact: 'javascriptreact',
    },
  },
  editor: {
    tabSize: 2,
  },
};

export interface TailwindAdapterOptions {
  readonly dataDir: string;
  readonly probe?: LspProbeEnv;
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
    async resolveSpawn(root, projectRoot): Promise<LspServerSpawnSpec | null> {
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
      return {
        serverId: 'tailwindcss',
        backend: 'stdio',
        languageIds: TAILWIND_LANGUAGE_IDS,
        root,
        command: resolved.command,
        args: [...resolved.args, '--stdio'],
        defaultSettings: DEFAULT_TAILWIND_LSP_SETTINGS,
      };
    },
  };
}
