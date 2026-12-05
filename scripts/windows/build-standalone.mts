/**
 * @file 一键编译 Windows x64 独立产物（不安装依赖、不安装到本机）。
 * @implementation 校验平台与已安装的原生依赖后调用 npm run package:windows，把前端、桌面与服务端运行包组装到 dist/windows/atelier。
 * @updated 2026-12-05T14:20:00+08:00
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const requiredArtifacts = [
  'node_modules/electron/dist/electron.exe',
  'node_modules/better-sqlite3/prebuilds/win32-x64.node',
  'node_modules/node-pty/prebuilds/win32-x64/pty.node',
] as const;

if (process.platform !== 'win32' || process.arch !== 'x64') {
  console.error(
    `[build-standalone] 仅支持 Windows x64，当前平台为 ${process.platform}/${process.arch}。`,
  );
  process.exit(1);
}

const missing = requiredArtifacts.filter((item) => !existsSync(join(root, item)));
if (missing.length > 0) {
  console.error(
    '[build-standalone] 缺少已安装的依赖产物；请先在本机执行 npm ci（本脚本不安装依赖）：',
  );
  for (const item of missing) console.error(`  - ${item}`);
  process.exit(1);
}

console.log('[build-standalone] 编译 Windows x64 独立产物（不安装依赖、不安装到本机）…');
const child =
  process.platform === 'win32'
    ? spawn('cmd.exe', ['/d', '/s', '/c', 'npm run package:windows'], {
        cwd: root,
        stdio: 'inherit',
        windowsHide: true,
      })
    : spawn('npm', ['run', 'package:windows'], { cwd: root, stdio: 'inherit' });

child.on('error', (error) => {
  console.error(`[build-standalone] 无法启动 npm：${error.message}`);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  if (code === 0) {
    console.log(`[build-standalone] 完成：${join(root, 'dist/windows/atelier/atelier.exe')}`);
    return;
  }
  console.error(
    `[build-standalone] 失败：npm run package:windows 退出码 ${code ?? signal ?? 'unknown'}。`,
  );
  process.exitCode = code ?? 1;
});
