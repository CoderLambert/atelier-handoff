/**
 * @file 生成 Windows x64 免安装分发包：ZIP + 使用说明 + SHA-256 校验文件。
 * @implementation 优先 7-Zip，回退系统自带 bsdtar（System32\tar.exe），校验关键条目后输出校验值。
 * @updated 2026-12-05T14:45:00+08:00
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const distWindows = join(root, 'dist/windows');
const packageDir = join(distWindows, 'atelier');
// 保持 ASCII 文件名：7-Zip 对非 ASCII 名不写 UTF-8 标志，其他区域设置的系统解压会乱码。
const readmeName = 'README.txt';

const { values } = parseArgs({
  options: {
    help: { type: 'boolean', default: false },
    build: { type: 'boolean', default: false },
    name: { type: 'string' },
  },
});

if (values.help) {
  console.log(`npm run archive:windows -- [options]
  --build          先执行 npm run package:windows 再归档
  --name <名称>    自定义压缩包基础名（默认 atelier-<版本>-win-x64）`);
  process.exit(0);
}

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.error) throw new Error(`无法启动 ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `${command} 退出码 ${result.status}:\n${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
}

function resolveArchiver(): { kind: '7z' | 'bsdtar'; command: string } {
  const candidates = [
    process.env.SEVENZIP,
    'C:/Program Files/7-Zip/7z.exe',
    'C:/Program Files (x86)/7-Zip/7z.exe',
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return { kind: '7z', command: candidate };
  }
  const systemTar = 'C:/Windows/System32/tar.exe';
  if (existsSync(systemTar)) {
    const probe = spawnSync(systemTar, ['--version'], { encoding: 'utf8', windowsHide: true });
    if ((probe.stdout ?? '').includes('bsdtar')) return { kind: 'bsdtar', command: systemTar };
  }
  throw new Error('未找到 7-Zip 或系统 bsdtar；请安装 7-Zip 或使用 Windows 10 1803 以上系统。');
}

function buildReadme(version: string): string {
  return `atelier ${version} · Windows x64 免安装版使用说明
================================================

一、系统要求
- Windows 10 22H2 或 Windows 11，64 位（x64）。
- 需要自行安装 Git for Windows（https://git-scm.com/download/win）：
  右侧「Git 工作区」面板与脚本任务依赖它；内置终端在没有 Git Bash 时
  会自动回退到 PowerShell 或命令提示符。
- 不需要安装 Node.js，包内已自带运行时。

二、安装与启动
1. 把压缩包完整解压到一个普通目录（例如 D:\\Apps\\atelier），
   不要直接在压缩包窗口里双击运行，也不要放到需要管理员权限的目录。
2. 双击解压目录里的 atelier.exe 启动。
3. 应用数据保存在 %APPDATA%\\atelier（与程序目录分开）；
   删除程序目录不会影响项目、会话和设置。

三、未签名提示
本程序未做代码签名，首次运行 Windows 可能弹出 SmartScreen 提示：
点击「更多信息」→「仍要运行」即可。如杀毒软件拦截，请自行核验后加白。

四、首次配置
启动后先在设置中配置模型网关/账号，绑定一个本地项目目录后即可使用。

五、完整性校验
可用以下命令核对压缩包 SHA-256：
  certutil -hashfile <压缩包文件名> SHA256
校验值见随附的 .sha256 文件。

六、已知范围
- Agent 的受控 Bash 沙盒在 Windows 上保持关闭（安全红线，不回退为无限制 shell）。
- 多提交（原子分组提交）的安全日志仅在 Linux 提供，Windows 上不可用；
  普通暂存、提交与 AI 快速提交不受影响。
`;
}

async function sha256(path: string): Promise<string> {
  const digest = createHash('sha256');
  await pipeline(createReadStream(path), digest);
  return digest.digest('hex');
}

async function main(): Promise<void> {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error(`归档仅支持 Windows x64，当前平台为 ${process.platform}/${process.arch}。`);
  }

  const project = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
    version?: string;
  };
  const version = project.version;
  if (!version) throw new Error('package.json 缺少 version。');

  if (values.build) {
    console.log('[archive:windows] 先编译独立产物…');
    run('cmd.exe', ['/d', '/s', '/c', 'npm run package:windows'], root);
  }

  for (const required of ['atelier.exe', 'resources/release.json']) {
    if (!existsSync(join(packageDir, required))) {
      throw new Error(
        `缺少 ${join('dist/windows/atelier', required)}；请先运行 npm run package:windows 或加 --build。`,
      );
    }
  }

  const baseName = (values.name ?? `atelier-${version}-win-x64`).replace(/\.zip$/u, '');
  const zipPath = join(distWindows, `${baseName}.zip`);
  const readmePath = join(distWindows, readmeName);
  const checksumPath = `${zipPath}.sha256`;

  await mkdir(distWindows, { recursive: true });
  await writeFile(readmePath, buildReadme(version), 'utf8');
  rmSync(zipPath, { force: true });

  const archiver = resolveArchiver();
  console.log(`[archive:windows] 使用 ${archiver.kind} 压缩到 ${zipPath} …`);
  if (archiver.kind === '7z') {
    run(archiver.command, ['a', '-tzip', '-mx=7', zipPath, readmeName, 'atelier'], distWindows);
    run(archiver.command, ['t', zipPath], distWindows);
  } else {
    run(archiver.command, ['-a', '-cf', zipPath, readmeName, 'atelier'], distWindows);
    run(archiver.command, ['-tf', zipPath], distWindows);
  }

  const requiredEntries = ['atelier/atelier.exe', 'atelier/resources/release.json'];
  const list =
    archiver.kind === '7z'
      ? spawnSync(archiver.command, ['l', '-slt', zipPath], {
          cwd: distWindows,
          encoding: 'utf8',
          windowsHide: true,
        }).stdout
      : spawnSync(archiver.command, ['-tf', zipPath], {
          cwd: distWindows,
          encoding: 'utf8',
          windowsHide: true,
        }).stdout;
  for (const entry of requiredEntries) {
    const alt = entry.replaceAll('/', '\\');
    if (!list.includes(entry) && !list.includes(alt)) {
      throw new Error(`归档缺少关键条目：${entry}`);
    }
  }

  const hash = await sha256(zipPath);
  await writeFile(checksumPath, `${hash}  ${baseName}.zip\n`, 'utf8');
  console.log('[archive:windows] 完成：');
  console.log(`  ZIP    ${zipPath}`);
  console.log(`  SHA256 ${hash}`);
  console.log(`  校验文件 ${checksumPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
