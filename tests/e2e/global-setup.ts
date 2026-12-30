/**
 * @file Playwright E2E 全局前置构建与产物新鲜度检查。
 * @implementation 按需构建 dist/client 与示例插件产物，并执行 build-plugins.mts --check 校验插件产物新鲜度；支持通过 ATELIER_E2E_SKIP_BUILD=1 跳过构建以加速重复调试。
 * @updated 2026-12-30T23:10:00+08:00
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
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

const REQUIRED_CLIENT_ARTIFACT = path.join(REPO_ROOT, 'dist', 'client', 'index.html');
const REQUIRED_PLUGIN_ARTIFACTS = [
  path.join(REPO_ROOT, 'examples', 'plugins', 'project-memory', 'dist', 'client', 'index.mjs'),
  path.join(REPO_ROOT, 'examples', 'plugins', 'api-studio', 'dist', 'client', 'index.mjs'),
];

export default async function globalSetup(): Promise<void> {
  if (process.env.ATELIER_E2E_SKIP_BUILD === '1') {
    return;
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
