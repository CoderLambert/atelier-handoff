/**
 * @file 增量检查 @atelier/markdown 构建产物新鲜度，未变更时跳过重复构建。
 * @implementation 比较 packages/markdown/dist 最早产物 mtime 与 src/、package.json、tsconfig.json、vite.config.ts、scripts/ 最新源码 mtime；产物缺失或过期时跨平台安全调用 npm run build:markdown（兼容 Windows Node 24 禁止裸 spawn .cmd），并导出 ensureMarkdownBuild 供 check 编排器复用。
 * @updated 2026-12-28T03:38:00+08:00
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MARKDOWN_DIR = join(REPO_ROOT, 'packages', 'markdown');
const DIST_DIR = join(MARKDOWN_DIR, 'dist');
const REQUIRED_OUTPUTS = ['index.js', 'index.d.ts', 'style.css', 'style.css.d.ts'];
const INPUT_PATHS = [
  join(MARKDOWN_DIR, 'src'),
  join(MARKDOWN_DIR, 'scripts'),
  join(MARKDOWN_DIR, 'package.json'),
  join(MARKDOWN_DIR, 'tsconfig.json'),
  join(MARKDOWN_DIR, 'vite.config.ts'),
];

async function collectMtimes(targetPath: string): Promise<number[]> {
  if (!existsSync(targetPath)) return [];
  const info = await stat(targetPath);
  if (info.isFile()) return [info.mtimeMs];
  if (!info.isDirectory()) return [];
  const entries = await readdir(targetPath, { withFileTypes: true, recursive: true });
  const mtimes: number[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const entryInfo = await stat(join(entry.parentPath, entry.name));
    mtimes.push(entryInfo.mtimeMs);
  }
  return mtimes;
}

async function isMarkdownBuildFresh(): Promise<boolean> {
  if (!existsSync(DIST_DIR)) return false;
  for (const rel of REQUIRED_OUTPUTS) {
    if (!existsSync(join(DIST_DIR, rel))) return false;
  }
  const outputMtimes = await collectMtimes(DIST_DIR);
  if (outputMtimes.length === 0) return false;
  const oldestOutputMtime = Math.min(...outputMtimes);

  let newestInputMtime = 0;
  for (const inputPath of INPUT_PATHS) {
    const mtimes = await collectMtimes(inputPath);
    for (const mtime of mtimes) {
      if (mtime > newestInputMtime) newestInputMtime = mtime;
    }
  }
  return newestInputMtime > 0 && oldestOutputMtime >= newestInputMtime;
}

export async function ensureMarkdownBuild(): Promise<void> {
  if (await isMarkdownBuildFresh()) {
    console.log('[ensure-markdown-build] packages/markdown/dist is up to date; skipping rebuild.');
    return;
  }
  const npmExecPath = process.env.npm_execpath;
  const result =
    npmExecPath && existsSync(npmExecPath)
      ? spawnSync(process.execPath, [npmExecPath, 'run', 'build:markdown'], {
          cwd: REPO_ROOT,
          stdio: 'inherit',
          env: process.env,
          windowsHide: true,
        })
      : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:markdown'], {
          cwd: REPO_ROOT,
          stdio: 'inherit',
          env: process.env,
          shell: process.platform === 'win32',
          windowsHide: true,
        });
  if (result.error) throw result.error;
  if ((result.status ?? 1) !== 0) {
    throw new Error(`npm run build:markdown failed with exit code ${String(result.status ?? 1)}`);
  }
}

if (import.meta.main) {
  try {
    await ensureMarkdownBuild();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
