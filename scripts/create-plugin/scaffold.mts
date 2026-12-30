/**
 * @file 插件脚手架核心编排器，负责 slug/ID 校验、--force 覆盖安全护栏、文件写入与 esbuild 产物构建。
 * @implementation 在触碰文件系统前对清单执行 externalPluginManifestSchema 严格校验；对 --force 覆盖拦截受保护目录与非插件非空目录；并在 trusted-host 模式下复用 build-plugins-normalize 规范化 esbuild 产物。
 * @updated 2026-12-29T21:12:55-06:00
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse as parsePath, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import {
  externalPluginIdSchema,
  externalPluginManifestSchema,
} from '#shared/plugins/external-manifest.js';
import { canonicalizeBundleModuleComments } from '../build-plugins-normalize.mjs';
import { buildTrustedClientTsx, buildTrustedStylesCss } from './client-templates.mjs';
import {
  buildReadme,
  buildSandboxedAppMjs,
  buildSandboxedHtml,
  buildSandboxedManifest,
  buildTrustedManifest,
  buildTrustedServerMjs,
} from './templates.mjs';

const SCRIPTS_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const REPO_ROOT = dirname(SCRIPTS_DIR);
export const DEFAULT_PLUGINS_ROOT = join(REPO_ROOT, 'examples', 'plugins');
const EXTERNALS = ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'];

export type ScaffoldPluginTier = 'trusted-host' | 'sandboxed';

export interface ScaffoldPluginOptions {
  readonly slug: string;
  readonly pluginId?: string;
  readonly name?: string;
  readonly description?: string;
  readonly tier?: ScaffoldPluginTier;
  readonly targetDir?: string;
  readonly withHooks?: boolean;
  readonly buildBundle?: boolean;
  readonly force?: boolean;
}

export interface ScaffoldPluginResult {
  readonly slug: string;
  readonly pluginId: string;
  readonly name: string;
  readonly tier: ScaffoldPluginTier;
  readonly targetDir: string;
  readonly files: readonly string[];
  readonly builtBundlePath: string | null;
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function slugToDisplayName(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function isSameOrAncestorPath(candidate: string, protectedTarget: string): boolean {
  const rel = relative(resolve(candidate), resolve(protectedTarget));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function isInsideDirectory(candidate: string, parentDir: string): boolean {
  const rel = relative(resolve(parentDir), resolve(candidate));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

async function assertSafeForceOverwrite(targetDir: string): Promise<void> {
  const resolvedTarget = resolve(targetDir);
  const rootDir = parsePath(resolvedTarget).root;
  const protectedPaths = [
    rootDir,
    resolve(homedir()),
    resolve(process.cwd()),
    REPO_ROOT,
    DEFAULT_PLUGINS_ROOT,
  ];

  for (const protectedPath of protectedPaths) {
    if (isSameOrAncestorPath(resolvedTarget, protectedPath)) {
      throw new Error(
        `Refusing to overwrite protected directory "${resolvedTarget}" with --force.`,
      );
    }
  }

  const targetStat = await stat(resolvedTarget);
  if (!targetStat.isDirectory()) {
    throw new Error(`Refusing to overwrite non-directory path "${resolvedTarget}" with --force.`);
  }

  const entries = await readdir(resolvedTarget);
  if (entries.length > 0 && !entries.includes('atelier-plugin.json')) {
    throw new Error(
      `Refusing to overwrite non-empty directory "${resolvedTarget}" without an existing atelier-plugin.json.`,
    );
  }
}

function validatePluginId(pluginId: string): void {
  const parsed = externalPluginIdSchema.safeParse(pluginId);
  if (!parsed.success) {
    const reason = parsed.error.issues[0]?.message ?? 'Invalid pluginId format.';
    throw new Error(`Invalid pluginId "${pluginId}": ${reason}`);
  }
}

export async function scaffoldPlugin(
  options: ScaffoldPluginOptions,
): Promise<ScaffoldPluginResult> {
  const slug = normalizeSlug(options.slug);
  if (!slug) {
    throw new Error('Plugin slug is required (e.g. "my-awesome-plugin").');
  }

  const tier: ScaffoldPluginTier = options.tier ?? 'trusted-host';
  const pluginId = (options.pluginId?.trim() || `community.${slug}`).toLowerCase();
  validatePluginId(pluginId);

  const name = options.name?.trim() || slugToDisplayName(slug);
  const description =
    options.description?.trim() ||
    `${name} plugin for Atelier Workbench (${tier === 'trusted-host' ? 'Tier 2 Modern TSX' : 'Tier 1 Sandboxed'}).`;
  const targetDir = resolve(options.targetDir ?? join(DEFAULT_PLUGINS_ROOT, slug));
  const isInRepoExamples = isInsideDirectory(targetDir, DEFAULT_PLUGINS_ROOT);

  // Build and validate manifest fail-closed BEFORE touching the filesystem.
  const rawManifest =
    tier === 'trusted-host'
      ? buildTrustedManifest({
          pluginId,
          slug,
          name,
          description,
          withHooks: Boolean(options.withHooks),
        })
      : buildSandboxedManifest({ pluginId, slug, name, description });
  const validatedManifest = externalPluginManifestSchema.parse(rawManifest);

  if (existsSync(targetDir)) {
    if (!options.force) {
      throw new Error(`Target directory already exists: ${targetDir} (pass --force to overwrite)`);
    }
    await assertSafeForceOverwrite(targetDir);
    await rm(targetDir, { recursive: true, force: true });
  }

  const createdFiles: string[] = [];
  const write = async (relPath: string, content: string) => {
    const abs = join(targetDir, relPath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
    createdFiles.push(relPath);
  };

  if (tier === 'trusted-host') {
    const cssPrefix = `at-${slug}`;
    await write('atelier-plugin.json', `${JSON.stringify(validatedManifest, null, 2)}\n`);
    await write('src/client/styles.css', buildTrustedStylesCss(pluginId, cssPrefix));
    await write('src/client/index.tsx', buildTrustedClientTsx({ pluginId, name, cssPrefix }));
    await write(
      'server/index.mjs',
      buildTrustedServerMjs({ name, withHooks: Boolean(options.withHooks) }),
    );
    await write(
      'README.md',
      buildReadme({ slug, pluginId, name, description, tier, isInRepoExamples }),
    );

    let builtBundlePath: string | null = null;
    if (options.buildBundle !== false) {
      const outFile = join(targetDir, 'dist', 'client', 'index.mjs');
      await mkdir(dirname(outFile), { recursive: true });
      const bannerText = isInRepoExamples
        ? '// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.'
        : '// Built by scripts/create-plugin.mts from src/client — rebuild with esbuild after edits (see README.md).';
      const result = await esbuild.build({
        entryPoints: [join(targetDir, 'src', 'client', 'index.tsx')],
        outfile: outFile,
        ...(isInRepoExamples
          ? {
              absWorkingDir: REPO_ROOT,
              tsconfig: join(DEFAULT_PLUGINS_ROOT, 'tsconfig.json'),
            }
          : {}),
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        jsx: 'automatic',
        external: EXTERNALS,
        nodePaths: [join(REPO_ROOT, 'node_modules')],
        loader: { '.css': 'text' },
        treeShaking: true,
        minifySyntax: true,
        minifyWhitespace: true,
        legalComments: 'none',
        banner: {
          js: bannerText,
        },
        write: false,
      });
      const built = canonicalizeBundleModuleComments(result.outputFiles?.[0]?.text ?? '');
      await writeFile(outFile, built, 'utf8');
      createdFiles.push('dist/client/index.mjs');
      builtBundlePath = outFile;
    }

    return {
      slug,
      pluginId,
      name,
      tier,
      targetDir,
      files: createdFiles,
      builtBundlePath,
    };
  }

  await write('atelier-plugin.json', `${JSON.stringify(validatedManifest, null, 2)}\n`);
  await write('ui/index.html', buildSandboxedHtml({ name }));
  await write('ui/app.mjs', buildSandboxedAppMjs({ name }));
  await write(
    'README.md',
    buildReadme({ slug, pluginId, name, description, tier, isInRepoExamples }),
  );

  return {
    slug,
    pluginId,
    name,
    tier,
    targetDir,
    files: createdFiles,
    builtBundlePath: null,
  };
}
