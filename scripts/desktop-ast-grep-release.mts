/**
 * @file 声明每个桌面发行目标所需的单一 ast-grep 原生二进制子包与许可证补充路径。
 * @implementation Linux、macOS（arm64/x64）和 Windows 打包与预览共同核对原生子包名、唯一可执行文件名（弃用 sg）及 MIT 许可证。
 * @updated 2026-12-27T08:56:00-08:00
 */
export const astGrepCliPackage = '@ast-grep/cli';

export const astGrepNativeTargets = {
  'linux-x64': {
    name: '@ast-grep/cli-linux-x64-gnu',
    binary: 'ast-grep',
  },
  'win32-x64': {
    name: '@ast-grep/cli-win32-x64-msvc',
    binary: 'ast-grep.exe',
  },
  'darwin-arm64': {
    name: '@ast-grep/cli-darwin-arm64',
    binary: 'ast-grep',
  },
  'darwin-x64': {
    name: '@ast-grep/cli-darwin-x64',
    binary: 'ast-grep',
  },
} as const;

export type AstGrepNativeTargetKey = keyof typeof astGrepNativeTargets;

export const astGrepLicenseFile = 'docs/licenses/ast-grep-cli-MIT.txt';
