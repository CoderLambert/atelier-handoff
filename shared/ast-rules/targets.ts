/**
 * @file 单源声明内置 ast-grep 跨平台原生二进制子包名与唯一可执行文件名映射（纯数据、零运行时依赖）。
 * @implementation 统一维护 linux-x64、win32-x64、darwin-arm64、darwin-x64 四个受支持平台的 @ast-grep/cli-* 包名与可执行文件名，供服务端二进制解析与桌面发行打包共同消费。
 * @updated 2026-12-28T04:47:00-06:00
 */

export const AST_GREP_CLI_PACKAGE = '@ast-grep/cli' as const;

export interface AstGrepPlatformTarget {
  readonly platform: 'linux' | 'win32' | 'darwin';
  readonly arch: 'x64' | 'arm64';
  readonly packageName: string;
  readonly binaryName: 'ast-grep' | 'ast-grep.exe';
}

export const AST_GREP_PLATFORM_TARGETS = {
  'linux-x64': {
    platform: 'linux',
    arch: 'x64',
    packageName: '@ast-grep/cli-linux-x64-gnu',
    binaryName: 'ast-grep',
  },
  'win32-x64': {
    platform: 'win32',
    arch: 'x64',
    packageName: '@ast-grep/cli-win32-x64-msvc',
    binaryName: 'ast-grep.exe',
  },
  'darwin-arm64': {
    platform: 'darwin',
    arch: 'arm64',
    packageName: '@ast-grep/cli-darwin-arm64',
    binaryName: 'ast-grep',
  },
  'darwin-x64': {
    platform: 'darwin',
    arch: 'x64',
    packageName: '@ast-grep/cli-darwin-x64',
    binaryName: 'ast-grep',
  },
} as const satisfies Record<string, AstGrepPlatformTarget>;

export type AstGrepPlatformTargetKey = keyof typeof AST_GREP_PLATFORM_TARGETS;

export function resolveAstGrepPlatformTarget(
  platform: string,
  arch: string,
): AstGrepPlatformTarget | undefined {
  for (const target of Object.values(AST_GREP_PLATFORM_TARGETS)) {
    if (target.platform === platform && target.arch === arch) {
      return target;
    }
  }
  return undefined;
}
