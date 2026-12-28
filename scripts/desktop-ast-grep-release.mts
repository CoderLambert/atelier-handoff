/**
 * @file 声明每个桌面发行目标所需的单一 ast-grep 原生二进制子包与许可证补充路径。
 * @implementation 基于 shared/ast-rules/targets.ts 单源映射导出 Linux、macOS（arm64/x64）和 Windows 打包与预览所需的原生子包名、唯一可执行文件名（弃用 sg）及 MIT 许可证路径。
 * @updated 2026-12-28T04:47:00-06:00
 */
import {
  AST_GREP_CLI_PACKAGE,
  AST_GREP_PLATFORM_TARGETS,
  type AstGrepPlatformTargetKey,
} from '#shared/ast-rules/targets.js';

export const astGrepCliPackage = AST_GREP_CLI_PACKAGE;

export const astGrepNativeTargets = {
  'linux-x64': {
    name: AST_GREP_PLATFORM_TARGETS['linux-x64'].packageName,
    binary: AST_GREP_PLATFORM_TARGETS['linux-x64'].binaryName,
  },
  'win32-x64': {
    name: AST_GREP_PLATFORM_TARGETS['win32-x64'].packageName,
    binary: AST_GREP_PLATFORM_TARGETS['win32-x64'].binaryName,
  },
  'darwin-arm64': {
    name: AST_GREP_PLATFORM_TARGETS['darwin-arm64'].packageName,
    binary: AST_GREP_PLATFORM_TARGETS['darwin-arm64'].binaryName,
  },
  'darwin-x64': {
    name: AST_GREP_PLATFORM_TARGETS['darwin-x64'].packageName,
    binary: AST_GREP_PLATFORM_TARGETS['darwin-x64'].binaryName,
  },
} as const satisfies Record<
  AstGrepPlatformTargetKey,
  { readonly name: string; readonly binary: string }
>;

export type AstGrepNativeTargetKey = AstGrepPlatformTargetKey;

export const astGrepLicenseFile = 'docs/licenses/ast-grep-cli-MIT.txt';
