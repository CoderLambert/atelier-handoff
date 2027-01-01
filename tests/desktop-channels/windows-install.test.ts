/**
 * @file 验证 Windows x64 本地打包辅助逻辑（PE64 头校验、ICO 图标封装、依赖文件筛选、PowerShell 脚本与路径解析）。
 * @implementation 在全平台运行无外部进程依赖的单元测试，确保 Windows 原生绑定与快捷方式脚本契约准确。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TRAY_ICON_PNG_BASE64 } from '../../shared/desktop/icon.js';
import {
  assertPe64Header,
  buildPngIco,
  buildShortcutScript,
  buildStopProcessesScript,
  encodePowerShellCommand,
  psSingleQuote,
  resolveInstallLayout,
  selectWindowsRuntimePackageFiles,
} from '../../scripts/windows/package-helpers.mjs';

function makePeHeader(machine: number): Buffer {
  const buf = Buffer.alloc(0x100);
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'ascii');
  buf.writeUInt16LE(machine, 0x84);
  return buf;
}

test('assertPe64Header accepts AMD64 PE and rejects ELF or non-x64 binaries', () => {
  assert.doesNotThrow(() => assertPe64Header(makePeHeader(0x8664), 'test.exe'));
  assert.throws(
    () => assertPe64Header(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]), 'linux-bin'),
    /missing MZ header/u,
  );
  assert.throws(() => assertPe64Header(makePeHeader(0xaa64), 'arm64.exe'), /not an x64/u);
});

test('buildPngIco wraps embedded 32x32 PNG in valid Windows ICO container', () => {
  const png = Buffer.from(TRAY_ICON_PNG_BASE64, 'base64');
  const ico = buildPngIco(png);
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 1);
  assert.equal(ico.readUInt8(6), 32);
  assert.equal(ico.readUInt8(7), 32);
  assert.equal(ico.readUInt16LE(12), 32);
  assert.equal(ico.readUInt32LE(14), png.byteLength);
  assert.equal(ico.readUInt32LE(18), 22);
  assert.deepEqual(ico.subarray(22), png);
});

test('selectWindowsRuntimePackageFiles filters node-pty, better-sqlite3, keyring, and SDK CLI', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-win-pkg-test-'));
  try {
    const ptyDir = join(work, 'node-pty');
    await mkdir(join(ptyDir, 'lib'), { recursive: true });
    await mkdir(join(ptyDir, 'prebuilds/win32-x64/conpty'), { recursive: true });
    await mkdir(join(ptyDir, 'prebuilds/linux-x64'), { recursive: true });
    await writeFile(join(ptyDir, 'package.json'), '{"name":"node-pty","version":"1.1.0"}');
    await writeFile(join(ptyDir, 'LICENSE'), 'MIT');
    await writeFile(join(ptyDir, 'lib/index.js'), 'export const spawn = () => {};');
    await writeFile(join(ptyDir, 'lib/index.test.js'), 'ignore');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/conpty.node'), 'x');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/conpty.pdb'), 'debug');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/pty.node'), 'x');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/winpty.dll'), 'x');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/winpty-agent.exe'), 'x');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/conpty/conpty.dll'), 'x');
    await writeFile(join(ptyDir, 'prebuilds/win32-x64/conpty/OpenConsole.exe'), 'x');
    await writeFile(join(ptyDir, 'prebuilds/linux-x64/pty.node'), 'x');

    const ptySelected = await selectWindowsRuntimePackageFiles(ptyDir, {
      name: 'node-pty',
      version: '1.1.0',
    });
    assert.ok(ptySelected.includes('prebuilds/win32-x64/conpty.node'));
    assert.ok(ptySelected.includes('prebuilds/win32-x64/conpty/OpenConsole.exe'));
    assert.ok(ptySelected.includes('prebuilds/win32-x64/winpty-agent.exe'));
    assert.equal(
      ptySelected.some((f) => f.endsWith('.pdb')),
      false,
    );
    assert.equal(
      ptySelected.some((f) => f.includes('linux-x64')),
      false,
    );
    assert.equal(ptySelected.includes('lib/index.test.js'), false);

    const sqliteDir = join(work, 'better-sqlite3');
    await mkdir(join(sqliteDir, 'lib'), { recursive: true });
    await mkdir(join(sqliteDir, 'prebuilds'), { recursive: true });
    await mkdir(join(sqliteDir, 'src'), { recursive: true });
    await writeFile(
      join(sqliteDir, 'package.json'),
      '{"name":"better-sqlite3","version":"13.2.0"}',
    );
    await writeFile(join(sqliteDir, 'lib/index.js'), 'export default {};');
    await writeFile(join(sqliteDir, 'prebuilds/win32-x64.node'), 'x');
    await writeFile(join(sqliteDir, 'prebuilds/linux-x64.node'), 'x');
    await writeFile(join(sqliteDir, 'src/sqlite.cpp'), 'ignored');
    const sqliteSelected = await selectWindowsRuntimePackageFiles(sqliteDir, {
      name: 'better-sqlite3',
      version: '13.2.0',
    });
    assert.deepEqual(sqliteSelected, ['lib/index.js', 'package.json', 'prebuilds/win32-x64.node']);

    const keyringDir = join(work, 'keyring-win32');
    await mkdir(keyringDir, { recursive: true });
    await writeFile(
      join(keyringDir, 'package.json'),
      '{"name":"@napi-rs/keyring-win32-x64-msvc","version":"2.1.2"}',
    );
    await writeFile(join(keyringDir, 'keyring.win32-x64-msvc.node'), 'x');
    await writeFile(join(keyringDir, 'LICENSE.third-party.md'), 'MIT');
    const keyringSelected = await selectWindowsRuntimePackageFiles(keyringDir, {
      name: '@napi-rs/keyring-win32-x64-msvc',
      version: '2.1.2',
    });
    assert.deepEqual(keyringSelected, [
      'LICENSE.third-party.md',
      'keyring.win32-x64-msvc.node',
      'package.json',
    ]);

    const cliDir = join(work, 'sdk-win32');
    await mkdir(cliDir, { recursive: true });
    await writeFile(
      join(cliDir, 'package.json'),
      '{"name":"@anthropic-ai/claude-agent-sdk-win32-x64","version":"0.3.358"}',
    );
    await writeFile(join(cliDir, 'claude.exe'), 'x');
    await writeFile(join(cliDir, 'README.md'), 'readme');
    await writeFile(join(cliDir, 'LICENSE.md'), 'license');
    const cliSelected = await selectWindowsRuntimePackageFiles(cliDir, {
      name: '@anthropic-ai/claude-agent-sdk-win32-x64',
      version: '0.3.358',
    });
    assert.deepEqual(cliSelected, ['LICENSE.md', 'README.md', 'claude.exe', 'package.json']);

    const symDir = join(work, 'symlink-pkg');
    await mkdir(symDir, { recursive: true });
    await writeFile(join(symDir, 'real.js'), 'ok');
    await symlink(join(symDir, 'real.js'), join(symDir, 'link.js'));
    await assert.rejects(
      () => selectWindowsRuntimePackageFiles(symDir, { name: 'sym', version: '1.0.0' }),
      /symlink/u,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('PowerShell helpers escape quotes and resolve Windows install layout', () => {
  assert.equal(psSingleQuote("C:\\Users\\O'Brien\\atelier"), "'C:\\Users\\O''Brien\\atelier'");
  const script = buildShortcutScript({
    targetExe: "C:\\Users\\O'Brien\\atelier\\atelier.exe",
    workingDirectory: "C:\\Users\\O'Brien\\atelier",
    iconPath: "C:\\Users\\O'Brien\\atelier\\atelier.ico",
    shortcutPaths: ["C:\\Users\\O'Brien\\Desktop\\atelier.lnk"],
  });
  assert.match(script, /O''Brien/u);
  assert.equal(Buffer.from(encodePowerShellCommand(script), 'base64').toString('utf16le'), script);
  assert.match(buildStopProcessesScript('C:\\Apps\\atelier'), /Win32_Process/u);

  const layout = resolveInstallLayout(
    {
      LOCALAPPDATA: 'C:\\Users\\Demo\\AppData\\Local',
      APPDATA: 'C:\\Users\\Demo\\AppData\\Roaming',
      USERPROFILE: 'C:\\Users\\Demo',
    },
    {},
  );
  assert.equal(layout.installDir, 'C:\\Users\\Demo\\AppData\\Local\\Programs\\atelier');
  assert.equal(
    layout.startMenuShortcut,
    'C:\\Users\\Demo\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\atelier.lnk',
  );
  assert.equal(layout.desktopShortcut, 'C:\\Users\\Demo\\Desktop\\atelier.lnk');
});
