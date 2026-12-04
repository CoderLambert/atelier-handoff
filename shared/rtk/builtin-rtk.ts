/**
 * @file 定义随包 RTK OSS 的固定资源身份、多平台目标映射与启动器。
 * @implementation 共享发布归档、二进制及许可证摘要；保持 Linux x64 校验锁定不变，并声明 macOS/Windows 目标布局以供三端打包接入。
 * @updated 2026-12-04T20:30:00+08:00
 */
export type RtkPlatformTargetKey = 'linux-x64' | 'darwin-arm64' | 'darwin-x64' | 'win32-x64';

export interface RtkTargetLayout {
  readonly platform: 'linux' | 'darwin' | 'win32';
  readonly arch: 'x64' | 'arm64';
  readonly target: string;
  readonly resourcePath: string;
  readonly launcherPath: string;
  readonly archiveFilename: string;
}

export const rtkRelease = {
  name: 'rtk-oss',
  version: '1.2.1',
  platform: 'linux',
  arch: 'x64',
  target: 'x86_64-unknown-linux-musl',
  resourcePath: 'rtk/rtk',
  launcherPath: 'rtk/bin/rtk',
  license: 'Apache-2.0',
  attribution: 'Copyright 2026 RTK AI Labs',
  binarySha256: 'e2950ef652b7e5af115b4573d19ca329a6ee2af758ccaa1de67d5d308694ada0',
  archiveSha256: '44aa460c4827d206d11405c652832c9f7082edccfbc3a9f15a69a851e8a9e8b4',
  licenseSha256: '33f694a31d9f9df3e292a9413a3cdb0113fa72698e2c719f657ff6b53165dcc4',
  source: {
    repository: 'https://github.com/rtk-ai/rtk',
    tag: 'v1.2.1',
    commit: 'd0f0399a5ff8cd1d81325a033f0b2d8864d665f6',
    archive:
      'https://github.com/rtk-ai/rtk/releases/download/v1.2.1/rtk-oss-x86_64-unknown-linux-musl.tar.gz',
    checksums: 'https://github.com/rtk-ai/rtk/releases/download/v1.2.1/checksums.txt',
  },
} as const;

export const rtkTargetLayouts: Readonly<Record<RtkPlatformTargetKey, RtkTargetLayout>> = {
  'linux-x64': {
    platform: 'linux',
    arch: 'x64',
    target: 'x86_64-unknown-linux-musl',
    resourcePath: 'rtk/rtk',
    launcherPath: 'rtk/bin/rtk',
    archiveFilename: 'rtk-oss-x86_64-unknown-linux-musl.tar.gz',
  },
  'darwin-arm64': {
    platform: 'darwin',
    arch: 'arm64',
    target: 'aarch64-apple-darwin',
    resourcePath: 'rtk/rtk',
    launcherPath: 'rtk/bin/rtk',
    archiveFilename: 'rtk-oss-aarch64-apple-darwin.tar.gz',
  },
  'darwin-x64': {
    platform: 'darwin',
    arch: 'x64',
    target: 'x86_64-apple-darwin',
    resourcePath: 'rtk/rtk',
    launcherPath: 'rtk/bin/rtk',
    archiveFilename: 'rtk-oss-x86_64-apple-darwin.tar.gz',
  },
  'win32-x64': {
    platform: 'win32',
    arch: 'x64',
    target: 'x86_64-pc-windows-msvc',
    resourcePath: 'rtk/rtk.exe',
    launcherPath: 'rtk/bin/rtk.cmd',
    archiveFilename: 'rtk-oss-x86_64-pc-windows-msvc.zip',
  },
};

export function getRtkTargetLayout(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): RtkTargetLayout | undefined {
  const key = `${platform}-${arch}` as RtkPlatformTargetKey;
  return rtkTargetLayouts[key];
}

/** Isolate RTK state without replacing the wrapped tool's XDG paths. */
export const rtkLauncher = `#!/bin/sh
case "\${ATELIER_RTK_HOME-}" in
  /*) ;;
  *) printf '%s\\n' 'ATELIER_RTK_HOME must be an absolute application data path.' >&2; exit 64 ;;
esac
case "\${1-}" in
  --atelier-exec) shift ;;
  git|bypass) ;;
  *)
    XDG_CONFIG_HOME="$ATELIER_RTK_HOME/config"
    XDG_DATA_HOME="$ATELIER_RTK_HOME/data"
    XDG_CACHE_HOME="$ATELIER_RTK_HOME/cache"
    export XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME
    ;;
esac
RTK_DB_PATH="$ATELIER_RTK_HOME/tracking.sqlite" \\
RTK_NO_TOML=1 \\
RTK_TELEMETRY_DISABLED=1 \\
RTK_TEE=0 \\
RTK_RECALL=0 \\
RTK_SUPPRESS_HOOK_WARNING=1 \\
exec "\${0%/*}/../rtk" "$@"
`;

/** Inherited RTK paths/configuration must never select the application's resources. */
export function clearRtkEnvironment(environment: Record<string, string | undefined>): void {
  for (const key of Object.keys(environment)) {
    if (/^(?:RTK_|ATELIER_RTK_|ATELIER_BUILD_RTK(?:_|$))/.test(key)) delete environment[key];
  }
}
