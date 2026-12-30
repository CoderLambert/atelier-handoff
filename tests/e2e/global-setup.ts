/**
 * @file Playwright E2E 全局前置构建与产物新鲜度检查。
 * @implementation 识别仅运行 --project=component 时跳过 dist/client 与插件全量构建，改为预热共享 Vendor 缓存；运行 web/desktop 时按需构建 dist/client、dist/desktop（desktop 项目）与示例插件产物并校验新鲜度，支持 ATELIER_E2E_SKIP_BUILD=1 跳过构建。
 * @updated 2026-12-31T03:15:00+08:00
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ensureComponentVendorBundle } from '#e2e/component/vendor-cache.js';
import { REPO_ROOT } from '#e2e/drivers/env.js';

function runCommand(command: string, args: readonly string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: REPO_ROOT,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });

    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code !== null) {
        resolve(code);
        return;
      }
      reject(
        new Error(
          `Command "${command} ${args.join(' ')}" terminated by signal ${String(signal)} during E2E global setup.`,
        ),
      );
    });
  });
}

async function runNpmScript(scriptName: string): Promise<void> {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const exitCode = await runCommand(npmBin, ['run', scriptName]);
  if (exitCode !== 0) {
    throw new Error(
      `npm run ${scriptName} failed during E2E global setup (code=${String(exitCode)}).`,
    );
  }
}

function parseSelectedProjects(argv: readonly string[]): string[] {
  const selected: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg.startsWith('--project=')) {
      selected.push(arg.slice('--project='.length));
    } else if (arg === '--project' && i + 1 < argv.length) {
      const next = argv[i + 1];
      if (next) {
        selected.push(next);
      }
      i += 1;
    }
  }
  return selected;
}

const REQUIRED_CLIENT_ARTIFACT = path.join(REPO_ROOT, 'dist', 'client', 'index.html');
const REQUIRED_PLUGIN_ARTIFACTS = [
  path.join(REPO_ROOT, 'examples', 'plugins', 'project-memory', 'dist', 'client', 'index.mjs'),
  path.join(REPO_ROOT, 'examples', 'plugins', 'api-studio', 'dist', 'client', 'index.mjs'),
];

export default async function globalSetup(): Promise<void> {
  const selectedProjects = parseSelectedProjects(process.argv);
  const isComponentOnly =
    selectedProjects.length > 0 && selectedProjects.every((project) => project === 'component');

  if (isComponentOnly) {
    if (process.env.ATELIER_E2E_DISABLE_VENDOR_CACHE !== '1') {
      await ensureComponentVendorBundle();
    }
    return;
  }

  if (process.env.ATELIER_E2E_SKIP_BUILD === '1') {
    return;
  }

  const includesDesktop =
    selectedProjects.length === 0 || selectedProjects.some((project) => project === 'desktop');
  if (includesDesktop) {
    await runNpmScript('build:desktop');
  }

  if (!existsSync(REQUIRED_CLIENT_ARTIFACT)) {
    await runNpmScript('build:frontend');
  }

  const missingPluginBundle = REQUIRED_PLUGIN_ARTIFACTS.some((artifactPath) => {
    return !existsSync(artifactPath);
  });
  if (missingPluginBundle) {
    await runNpmScript('build:plugins');
    return;
  }

  const checkExitCode = await runCommand(process.execPath, [
    '--import',
    'tsx',
    path.join(REPO_ROOT, 'scripts', 'build-plugins.mts'),
    '--check',
  ]);
  if (checkExitCode !== 0) {
    await runNpmScript('build:plugins');
  }
}
