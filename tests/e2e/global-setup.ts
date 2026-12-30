/**
 * @file Playwright E2E 全局前置构建与产物新鲜度检查。
 * @implementation 当 dist/client 或目标示例插件构建产物缺失时按需触发构建；支持通过 ATELIER_E2E_SKIP_BUILD=1 跳过构建以加速重复调试。
 * @updated 2026-12-30T15:12:00+08:00
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '#e2e/drivers/env.js';

function runNpmScript(scriptName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(npmBin, ['run', scriptName], {
      cwd: REPO_ROOT,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });

    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `npm run ${scriptName} failed during E2E global setup (code=${String(code)}, signal=${String(signal)}).`,
        ),
      );
    });
  });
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
    await runNpmScript('build:client');
  }

  const missingPluginBundle = REQUIRED_PLUGIN_ARTIFACTS.some((artifactPath) => {
    return !existsSync(artifactPath);
  });
  if (missingPluginBundle) {
    await runNpmScript('build:example-plugins');
  }
}
