#!/usr/bin/env node
/**
 * @file 构建 Linux x64 应用发布包（薄 CLI 编排入口）。
 * @implementation 编排 Linux 运行时装配与依赖闭包验证，纳入 ACP、Codex TOML、图片尺寸识别和共享异步工具依赖，生成清单并原子发布。
 * @updated 2027-01-01T16:33:08+08:00
 */
// Linux x64/glibc only: build the production frontend, then run with tsx.
// Uses installed runtimes; no dependency installs, root, or git.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  astGrepCliPackage,
  astGrepLicenseFile,
  astGrepNativeTargets,
} from '../desktop-ast-grep-release.mjs';
import {
  keyringNativeLicense,
  keyringNativeTargets,
  keyringPackage,
} from '../desktop-credential-release.mjs';
import { readPinnedNodeVersion } from '../node-version.mjs';
import { terminalRuntimeVersions } from './terminal-resources.mjs';
import {
  assertLinuxBundledAstRulesIntegrity,
  LINUX_AST_RULES_ASSET_DIR,
  selectLinuxRuntimeAstRulesFiles,
  stageLinuxRuntimeAstRules,
} from './package/ast-rules.mjs';
import { DEFAULT_EPOCH } from './package/constants.mjs';
import {
  createPackageContext,
  putJson,
  runCommand,
  safeOutputDirectory,
} from './package/context.mjs';
import {
  emitAndVerifyArchives,
  emitMetadataAndInventories,
  publishStage,
} from './package/emit.mjs';
import { validatePackageInputs } from './package/inputs.mjs';
import {
  stageDependenciesAndLicenses,
  stageElectronDesktopAndMigrations,
  stageRuntimeBinariesAndAssets,
} from './package/stage-runtime.mjs';
import { verifyStagedRuntime } from './package/verify.mjs';

export {
  LINUX_AST_RULES_ASSET_DIR,
  selectLinuxRuntimeAstRulesFiles,
  assertLinuxBundledAstRulesIntegrity,
  stageLinuxRuntimeAstRules,
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const stageOnly = process.argv[2] === '--stage-only';
const output = join(root, stageOnly ? 'dist/local-linux' : 'dist/linux');
const NODE_VERSION = readPinnedNodeVersion(root);
const epochText = process.env.SOURCE_DATE_EPOCH ?? String(DEFAULT_EPOCH);
const epoch = Number(epochText);
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  SOURCE_DATE_EPOCH: String(epoch),
  TZ: 'UTC',
  LC_ALL: 'C',
  PACKAGER: 'atelier local release',
  NODE_PATH: '',
  NODE_OPTIONS: '',
  ELECTRON_RUN_AS_NODE: '',
};

const runtimeRoots = [
  '@agentclientprotocol/sdk',
  '@ai-sdk/deepseek',
  '@ai-sdk/google',
  '@ai-sdk/openai',
  '@anthropic-ai/claude-agent-sdk',
  '@anthropic-ai/sdk',
  '@babel/parser',
  '@babel/types',
  // The runtime validates generative-UI catalogs through the react-free
  // @json-render/react/schema subpath; closure() skips its React peer.
  '@json-render/core',
  '@json-render/react',
  '@modelcontextprotocol/sdk',
  astGrepNativeTargets['linux-x64'].name,
  keyringPackage,
  keyringNativeTargets['linux-x64'].name,
  'ai',
  'better-sqlite3',
  'chokidar',
  'croner',
  'diff',
  'drizzle-orm',
  'grammy',
  'i18next',
  'image-size',
  'mammoth',
  'markdown-it',
  'p-catch-if',
  'parse5',
  'pdfjs-dist',
  'playwright-core',
  'smol-toml',
  'tar-stream',
  'vscode-jsonrpc',
  'vscode-languageserver-protocol',
  'xlsx',
  'yaml',
  'yauzl',
  'zod',
  ...Object.keys(terminalRuntimeVersions),
];

async function packageRelease(work: string): Promise<string[]> {
  const ctx = createPackageContext({
    root,
    output,
    work,
    epoch,
    stageOnly,
    packagerEntry: fileURLToPath(import.meta.url),
    environment,
    deps: {
      nodeVersion: NODE_VERSION,
      keyringPackage,
      keyringNativeTarget: keyringNativeTargets['linux-x64'],
      keyringNativeLicense,
      astGrepCliPackage,
      astGrepLicenseFile,
      astGrepNativeTarget: astGrepNativeTargets['linux-x64'],
      runtimeRoots,
    },
  });
  await mkdir(ctx.artifacts, { recursive: true });

  const validated = await validatePackageInputs(ctx);
  const { desktopInputs, entryPoints, migrations } = await stageElectronDesktopAndMigrations(
    ctx,
    validated,
  );
  const astRulesAssets = await stageLinuxRuntimeAstRules(root, ctx.runtime, (source, destination) =>
    ctx.copy(source, destination, 0o644),
  );
  const shuntRelease = await stageRuntimeBinariesAndAssets(ctx, validated);
  const { stagedDependencies, licenseInventory } = await stageDependenciesAndLicenses(
    ctx,
    validated,
  );
  const emitted = await emitMetadataAndInventories(ctx, {
    validated,
    desktopInputs,
    entryPoints,
    migrations,
    shuntRelease,
    stagedDependencies,
    licenseInventory,
  });
  await assertLinuxBundledAstRulesIntegrity(
    ctx.runtime,
    astRulesAssets.map((asset) => asset.path.replace(/^resources\/runtime\//u, '')),
  );
  const verification = await verifyStagedRuntime(ctx, validated, emitted.terminalProbe);

  if (stageOnly) {
    await ctx.verifyInputs();
    return [await publishStage(ctx)];
  }

  return emitAndVerifyArchives(ctx, {
    validated,
    emitted,
    verification,
    migrations,
    shuntRelease,
    licenseInventory,
    extraPortablePaths: astRulesAssets.map((asset) => `atelier/${asset.path}`),
    extraArchPaths: astRulesAssets.map((asset) => `opt/atelier/${asset.path}`),
  });
}

async function main(): Promise<void> {
  if (process.argv.length !== (stageOnly ? 3 : 2))
    throw new Error('Usage: package.mts [--stage-only]');
  if (process.platform !== 'linux' || process.arch !== 'x64')
    throw new Error('This packager requires Linux x64/glibc.');
  if (process.getuid?.() === 0)
    throw new Error('Run packaging as an ordinary user; no root installation is performed.');
  if (
    !/^\d+$/.test(epochText) ||
    !Number.isSafeInteger(epoch) ||
    epoch < 1 ||
    epoch > 8_640_000_000_000
  )
    throw new Error(
      'SOURCE_DATE_EPOCH must be a positive integer representable as a filesystem timestamp.',
    );
  for (const tool of stageOnly ? ['tar', 'zstd'] : ['makepkg', 'pacman', 'tar', 'zstd', 'bsdtar'])
    runCommand(root, environment, 'which', [tool]);
  await safeOutputDirectory(join(root, 'dist'));
  await safeOutputDirectory(output);
  const lockDirectory = join(output, '.package-lock');
  try {
    await mkdir(lockDirectory, { mode: 0o700 });
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
      throw new Error(
        `Another package run holds ${lockDirectory}. If its process has stopped, remove that lock before retrying.`,
      );
    throw error;
  }
  let work: string | undefined;
  try {
    await putJson(join(lockDirectory, 'owner.json'), {
      pid: process.pid,
      started: new Date().toISOString(),
    });
    work = await mkdtemp(join(output, '.package-'));
    const archives = await packageRelease(work);
    console.log(`Archives:\n${archives.join('\n')}`);
  } finally {
    try {
      if (work) await rm(work, { recursive: true, force: true });
    } finally {
      await rm(lockDirectory, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exitCode = 1;
  });
}
