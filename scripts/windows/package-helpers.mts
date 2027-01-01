/**
 * @file 提供 Windows x64 本地打包、PE64 二进制校验、ICO 图标封装与快捷方式脚本纯逻辑。
 * @implementation 统一处理 Windows 的 ACP、Codex TOML 等运行时依赖与内置 ast-rules 资产清单筛选、完整性校验、PE32+ x64 头校验、PowerShell 单引号与 UTF-16LE 编码脚本及安装路径解析。
 * @updated 2027-01-01T16:33:08+08:00
 */
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, win32 } from 'node:path';
import {
  keyringNativeLicense,
  keyringNativeTargets,
  keyringPackage,
} from '../desktop-credential-release.mjs';
import { astGrepNativeTargets } from '../desktop-ast-grep-release.mjs';
import type { Manifest } from '../linux/release-manifest.mjs';
import { ptyPackagePath, terminalRuntimeVersions } from '../linux/terminal-resources.mjs';

export const WINDOWS_NATIVE_CLI = '@anthropic-ai/claude-agent-sdk-win32-x64';
export const WINDOWS_SQLITE_BINDING = 'prebuilds/win32-x64.node';
export const WINDOWS_PTY_PREBUILD_PREFIX = 'prebuilds/win32-x64/';

export const WINDOWS_RUNTIME_ROOTS: readonly string[] = [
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
  astGrepNativeTargets['win32-x64'].name,
  keyringPackage,
  keyringNativeTargets['win32-x64'].name,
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

export const WINDOWS_AST_RULES_ASSET_DIR = 'server/assets/ast-rules';
export const WINDOWS_RUNTIME_ASSET_DIRS: readonly string[] = [WINDOWS_AST_RULES_ASSET_DIR];

const FORBIDDEN_ROOT_DIRECTORIES = new Set([
  'node_modules',
  'test',
  'tests',
  '__tests__',
  'spec',
  'example',
  'examples',
  'benchmark',
  'benchmarks',
  'bench',
  'docs',
  'doc',
  'coverage',
  '.data',
]);
const LICENSE_FILE_PATTERN = /^(?:licen[cs]e|copying|notice|copyright)(?:[.-].*)?$/iu;
const PLAYWRIGHT_NOTICE_PATTERN = /^(?:ThirdPartyNotices\.txt|lib\/[^/]+\.LICENSE)$/u;
const CONFIG_FILE_PATTERN =
  /^\.?(?:tsconfig|eslint|prettier|prettierrc|oxfmt|oxfmtrc|oxlint|oxlintrc|rollup|webpack|vite|vitest|jest|gulp|grunt|babel)(?:[.-]|$)/iu;
const RELEASE_CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.json', '.node', '.wasm']);
const PTY_EXCLUDED_DIRECTORIES = new Set(['test', 'tests', '__tests__', 'fixtures', 'benchmark']);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function assertPe64Header(bytes: Buffer, label: string): void {
  if (bytes.byteLength < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) {
    throw new Error(`${label} is not a Windows PE executable (missing MZ header).`);
  }
  const peOffset = bytes.readUInt32LE(0x3c);
  if (peOffset + 6 > bytes.byteLength) {
    throw new Error(`${label} has a truncated PE header offset.`);
  }
  if (
    bytes[peOffset] !== 0x50 ||
    bytes[peOffset + 1] !== 0x45 ||
    bytes[peOffset + 2] !== 0x00 ||
    bytes[peOffset + 3] !== 0x00
  ) {
    throw new Error(`${label} is missing the PE\\0\\0 signature.`);
  }
  const machine = bytes.readUInt16LE(peOffset + 4);
  if (machine !== 0x8664) {
    throw new Error(
      `${label} is not an x64 (AMD64) PE binary (machine=0x${machine.toString(16)}).`,
    );
  }
}

export function buildPngIco(pngBytes: Buffer): Buffer {
  if (
    pngBytes.byteLength < 24 ||
    !pngBytes.subarray(0, 8).equals(PNG_SIGNATURE) ||
    pngBytes.subarray(12, 16).toString('ascii') !== 'IHDR'
  ) {
    throw new Error('ICO icon source must be a valid PNG image.');
  }
  const width = pngBytes.readUInt32BE(16);
  const height = pngBytes.readUInt32BE(20);
  if (width < 1 || width > 256 || height < 1 || height > 256) {
    throw new Error(`ICO PNG dimensions out of range: ${width}x${height}`);
  }
  const header = Buffer.alloc(22);
  // ICONDIR: reserved(2)=0, type(2)=1 (ICO), count(2)=1
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  // ICONDIRENTRY: width(1), height(1), colorCount(1), reserved(1), planes(2), bpp(2), bytes(4), offset(4)
  header.writeUInt8(width === 256 ? 0 : width, 6);
  header.writeUInt8(height === 256 ? 0 : height, 7);
  header.writeUInt8(0, 8);
  header.writeUInt8(0, 9);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(pngBytes.byteLength, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, pngBytes]);
}

async function selectWindowsPtyFiles(directory: string): Promise<string[]> {
  const selected: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name !== 'package.json' && !LICENSE_FILE_PATTERN.test(entry.name)) continue;
    if (!entry.isFile()) throw new Error(`PTY metadata must be a regular file: ${entry.name}`);
    selected.push(entry.name);
  }
  async function walk(prefix: string, filter: (name: string) => boolean): Promise<void> {
    const info = await lstat(join(directory, prefix));
    if (info.isSymbolicLink()) throw new Error(`PTY runtime contains a symlink: ${prefix}`);
    if (!info.isDirectory()) throw new Error(`PTY runtime directory is missing: ${prefix}`);
    for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
      const name = `${prefix}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`PTY runtime contains a symlink: ${name}`);
      if (entry.name.startsWith('.') || PTY_EXCLUDED_DIRECTORIES.has(entry.name)) continue;
      if (entry.isDirectory()) await walk(name, filter);
      else if (entry.isFile() && filter(name)) selected.push(name);
    }
  }
  await walk(
    'lib',
    (name) =>
      /\.(?:js|json)$/u.test(name) && !/(?:^|[.-])(?:test|spec|bench)(?:[.-]|$)/iu.test(name),
  );
  await walk(
    'prebuilds/win32-x64',
    (name) => /\.(?:node|dll|exe)$/iu.test(name) && !name.toLowerCase().endsWith('.pdb'),
  );
  if (!selected.includes('lib/index.js')) {
    throw new Error(`${ptyPackagePath} is missing lib/index.js.`);
  }
  if (
    !selected.includes(`${WINDOWS_PTY_PREBUILD_PREFIX}conpty.node`) ||
    !selected.includes(`${WINDOWS_PTY_PREBUILD_PREFIX}pty.node`)
  ) {
    throw new Error(`${ptyPackagePath} is missing Windows x64 ConPTY/PTY prebuilds.`);
  }
  return selected.sort();
}

export async function selectWindowsRuntimePackageFiles(
  directory: string,
  value: Manifest,
  prefix = '',
): Promise<string[]> {
  if (value.name === 'node-pty') return selectWindowsPtyFiles(directory);
  const selected: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (
      entry.name.startsWith('.') ||
      entry.name === 'node_modules' ||
      (prefix === '' && FORBIDDEN_ROOT_DIRECTORIES.has(entry.name))
    ) {
      continue;
    }
    const path = join(directory, entry.name);
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Dependency contains unexpected symlink: ${path}`);
    if (value.name === 'better-sqlite3') {
      if (prefix === '' && entry.isDirectory() && !['lib', 'prebuilds'].includes(entry.name)) {
        continue;
      }
      if (extname(name) === '.node' && name !== WINDOWS_SQLITE_BINDING) continue;
    }
    if (entry.isDirectory()) {
      selected.push(...(await selectWindowsRuntimePackageFiles(path, value, name)));
    } else if (entry.isFile()) {
      const legal =
        LICENSE_FILE_PATTERN.test(entry.name) ||
        (value.name === 'playwright-core' && PLAYWRIGHT_NOTICE_PATTERN.test(name)) ||
        (value.name.startsWith('@anthropic-ai/claude-agent-sdk') && name === 'README.md');
      const code =
        RELEASE_CODE_EXTENSIONS.has(extname(entry.name)) &&
        !CONFIG_FILE_PATTERN.test(entry.name) &&
        !/(?:^|[.-])(?:test|spec|bench)(?:[.-]|$)/iu.test(entry.name) &&
        !entry.name.endsWith('.map');
      const pdfTextAsset =
        value.name === 'pdfjs-dist' &&
        /^(?:cmaps\/[^/]+\.bcmap|standard_fonts\/[^/]+\.(?:pfb|ttf))$/u.test(name);
      const astGrepWin = astGrepNativeTargets['win32-x64'];
      if (
        legal ||
        code ||
        pdfTextAsset ||
        (value.name === WINDOWS_NATIVE_CLI && name === 'claude.exe') ||
        (value.name === astGrepWin.name && name === astGrepWin.binary)
      ) {
        selected.push(name);
      }
    } else {
      throw new Error(`Unexpected dependency input type: ${path}`);
    }
  }
  if (prefix === '') {
    const keyring = keyringNativeTargets['win32-x64'];
    if (
      value.name === keyring.name &&
      (!selected.includes(keyring.binding) || !selected.includes(keyringNativeLicense))
    ) {
      throw new Error(`Missing Windows x64 keyring binding or license in ${value.name}.`);
    }
    if (value.name === 'better-sqlite3' && !selected.includes(WINDOWS_SQLITE_BINDING)) {
      throw new Error(`Missing Windows x64 SQLite prebuild (${WINDOWS_SQLITE_BINDING}).`);
    }
    if (value.name === WINDOWS_NATIVE_CLI && !selected.includes('claude.exe')) {
      throw new Error(`Missing Windows x64 CLI binary in ${WINDOWS_NATIVE_CLI}.`);
    }
    const astGrepWin = astGrepNativeTargets['win32-x64'];
    if (
      value.name === astGrepWin.name &&
      (!selected.includes(astGrepWin.binary) || selected.includes('sg.exe'))
    ) {
      throw new Error(
        `Windows x64 ast-grep package must contain only ${astGrepWin.binary} in ${astGrepWin.name}.`,
      );
    }
  }
  return selected.sort();
}

const AST_RULES_YAML_PATTERN = /\.ya?ml$/iu;

export async function selectWindowsRuntimeAstRulesFiles(sourceRoot: string): Promise<string[]> {
  const baseDir = join(sourceRoot, WINDOWS_AST_RULES_ASSET_DIR);
  const baseInfo = await lstat(baseDir).catch(() => null);
  if (!baseInfo) {
    throw new Error(
      `Windows runtime ast-rules directory is missing: ${WINDOWS_AST_RULES_ASSET_DIR}`,
    );
  }
  if (baseInfo.isSymbolicLink()) {
    throw new Error(
      `Windows runtime ast-rules directory cannot be a symlink: ${WINDOWS_AST_RULES_ASSET_DIR}`,
    );
  }
  if (!baseInfo.isDirectory()) {
    throw new Error(
      `Windows runtime ast-rules path is not a directory: ${WINDOWS_AST_RULES_ASSET_DIR}`,
    );
  }

  const selected: string[] = [];
  let sgconfigSize = 0;

  async function walk(relPrefix: string): Promise<void> {
    const currentDir = join(sourceRoot, relPrefix);
    for (const entry of await readdir(currentDir, { withFileTypes: true })) {
      const relPath = `${relPrefix}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        throw new Error(`Windows runtime ast-rules contains unexpected symlink: ${relPath}`);
      }
      if (entry.name.startsWith('.')) {
        continue;
      }
      if (entry.isDirectory()) {
        await walk(relPath);
      } else if (entry.isFile()) {
        if (!AST_RULES_YAML_PATTERN.test(entry.name)) {
          continue;
        }
        const fileInfo = await lstat(join(sourceRoot, relPath));
        if (fileInfo.isSymbolicLink() || !fileInfo.isFile()) {
          throw new Error(`Windows runtime ast-rules entry must be a regular file: ${relPath}`);
        }
        if (fileInfo.size === 0) {
          throw new Error(`Windows runtime ast-rules YAML file is empty: ${relPath}`);
        }
        if (relPath === `${WINDOWS_AST_RULES_ASSET_DIR}/sgconfig.yml`) {
          sgconfigSize = fileInfo.size;
        }
        selected.push(relPath);
      } else {
        throw new Error(`Windows runtime ast-rules contains unexpected entry type: ${relPath}`);
      }
    }
  }

  await walk(WINDOWS_AST_RULES_ASSET_DIR);
  const sorted = selected.sort();
  if (!sorted.includes(`${WINDOWS_AST_RULES_ASSET_DIR}/sgconfig.yml`) || sgconfigSize === 0) {
    throw new Error(
      `Windows runtime ast-rules bundle is missing non-empty ${WINDOWS_AST_RULES_ASSET_DIR}/sgconfig.yml.`,
    );
  }
  if (
    !sorted.some(
      (file) =>
        file.startsWith(`${WINDOWS_AST_RULES_ASSET_DIR}/rules/`) &&
        AST_RULES_YAML_PATTERN.test(file),
    )
  ) {
    throw new Error(
      `Windows runtime ast-rules bundle is missing YAML files under ${WINDOWS_AST_RULES_ASSET_DIR}/rules/.`,
    );
  }
  if (
    !sorted.some(
      (file) =>
        file.startsWith(`${WINDOWS_AST_RULES_ASSET_DIR}/rule-tests/`) &&
        AST_RULES_YAML_PATTERN.test(file),
    )
  ) {
    throw new Error(
      `Windows runtime ast-rules bundle is missing YAML files under ${WINDOWS_AST_RULES_ASSET_DIR}/rule-tests/.`,
    );
  }
  return sorted;
}

export async function assertWindowsBundledAstRulesIntegrity(
  runtimeDir: string,
  expectedFiles?: readonly string[],
): Promise<string[]> {
  const actualFiles = await selectWindowsRuntimeAstRulesFiles(runtimeDir);
  if (expectedFiles) {
    const actualSet = new Set(actualFiles);
    const expectedSet = new Set(expectedFiles);
    const missing = expectedFiles.filter((file) => !actualSet.has(file));
    if (missing.length > 0) {
      throw new Error(
        `Windows runtime ast-rules bundle is missing expected files: ${missing.join(', ')}`,
      );
    }
    const extra = actualFiles.filter((file) => !expectedSet.has(file));
    if (extra.length > 0) {
      throw new Error(
        `Windows runtime ast-rules bundle contains unexpected extra files: ${extra.join(', ')}`,
      );
    }
  }
  return actualFiles;
}

export async function stageWindowsRuntimeAstRules(
  sourceRoot: string,
  runtimeDir: string,
): Promise<string[]> {
  const selected = await selectWindowsRuntimeAstRulesFiles(sourceRoot);
  for (const relPath of selected) {
    const srcPath = join(sourceRoot, relPath);
    const destPath = join(runtimeDir, relPath);
    await mkdir(dirname(destPath), { recursive: true });
    await copyFile(srcPath, destPath);
    const [srcBytes, destBytes] = await Promise.all([readFile(srcPath), readFile(destPath)]);
    const srcHash = createHash('sha256').update(srcBytes).digest('hex');
    const destHash = createHash('sha256').update(destBytes).digest('hex');
    if (srcHash !== destHash) {
      throw new Error(`Windows runtime ast-rules copy digest mismatch: ${relPath}`);
    }
  }
  return assertWindowsBundledAstRulesIntegrity(runtimeDir, selected);
}

export function psSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

export function buildStopProcessesScript(installDir: string): string {
  const prefix =
    installDir.endsWith('\\') || installDir.endsWith('/') ? installDir : `${installDir}\\`;
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$prefix = ${psSingleQuote(prefix)}`,
    'function Get-InstalledProcs {',
    '  Get-CimInstance Win32_Process | Where-Object {',
    '    $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)',
    '  }',
    '}',
    '$initial = @(Get-InstalledProcs)',
    'if ($initial.Count -eq 0) { exit 0 }',
    'foreach ($p in $initial) {',
    '  $proc = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue',
    '  if ($proc -and $proc.MainWindowHandle -ne 0) { [void]$proc.CloseMainWindow() }',
    '}',
    '$deadline = (Get-Date).AddSeconds(6)',
    'while ((Get-Date) -lt $deadline) {',
    '  if (@(Get-InstalledProcs).Count -eq 0) { exit 0 }',
    '  Start-Sleep -Milliseconds 250',
    '}',
    'foreach ($p in @(Get-InstalledProcs)) {',
    '  Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue',
    '}',
    '$killDeadline = (Get-Date).AddSeconds(4)',
    'while ((Get-Date) -lt $killDeadline) {',
    '  if (@(Get-InstalledProcs).Count -eq 0) { exit 0 }',
    '  Start-Sleep -Milliseconds 200',
    '}',
    'if (@(Get-InstalledProcs).Count -gt 0) { throw "Existing atelier processes inside $prefix did not exit." }',
  ].join('\n');
}

export function buildShortcutScript(options: {
  targetExe: string;
  workingDirectory: string;
  iconPath: string;
  shortcutPaths: readonly string[];
}): string {
  const pathsLiteral = options.shortcutPaths.map(psSingleQuote).join(', ');
  return [
    "$ErrorActionPreference = 'Stop'",
    '$ws = New-Object -ComObject WScript.Shell',
    `foreach ($lnkPath in @(${pathsLiteral})) {`,
    '  $parent = Split-Path -Parent $lnkPath',
    '  if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }',
    '  $sc = $ws.CreateShortcut($lnkPath)',
    `  $sc.TargetPath = ${psSingleQuote(options.targetExe)}`,
    `  $sc.WorkingDirectory = ${psSingleQuote(options.workingDirectory)}`,
    `  $sc.IconLocation = ${psSingleQuote(`${options.iconPath},0`)}`,
    "  $sc.Description = 'atelier - Local-first agent desktop workbench'",
    '  $sc.Save()',
    '}',
  ].join('\n');
}

export interface WindowsInstallLayout {
  readonly installDir: string;
  readonly startMenuShortcut: string;
  readonly desktopShortcut?: string;
}

export function resolveInstallLayout(
  env: NodeJS.ProcessEnv,
  options: { installDir?: string; desktopShortcut?: boolean },
): WindowsInstallLayout {
  const localAppData = env.LOCALAPPDATA;
  const appData = env.APPDATA;
  const userProfile = env.USERPROFILE;
  const installDir = options.installDir
    ? options.installDir
    : localAppData
      ? win32.join(localAppData, 'Programs', 'atelier')
      : undefined;
  if (!installDir || (!win32.isAbsolute(installDir) && !isAbsolute(installDir))) {
    throw new Error('LOCALAPPDATA is unavailable; pass --install-dir with an absolute path.');
  }
  if (!appData) {
    throw new Error('APPDATA is unavailable; cannot locate Windows Start Menu Programs folder.');
  }
  const startMenuShortcut = win32.join(
    appData,
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'atelier.lnk',
  );
  const desktopShortcut =
    options.desktopShortcut !== false && userProfile
      ? win32.join(userProfile, 'Desktop', 'atelier.lnk')
      : undefined;
  return { installDir, startMenuShortcut, desktopShortcut };
}
