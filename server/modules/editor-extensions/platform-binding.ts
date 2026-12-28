/**
 * @file 解析托管扩展包的平台原生 N-API 绑定目标（支持 Linux glibc/musl 自动探测）。
 * @implementation 供 tarball-installer.ts 在拉取主 JS 包后按同版本锁步安装单平台原生绑定（如 @oxfmt/binding-*）。
 * @updated 2026-12-28T10:55:00-08:00
 */
import type { EditorExtensionPlatformBinding } from '#shared/editor-extensions/index.js';

export function detectLinuxLibc(): 'gnu' | 'musl' {
  if (process.platform !== 'linux') return 'gnu';
  try {
    const report = process.report?.getReport?.() as
      | { readonly header?: { readonly glibcVersionRuntime?: string } }
      | undefined;
    if (report?.header && !report.header.glibcVersionRuntime) {
      return 'musl';
    }
  } catch {
    // Fall back to gnu when process.report is unavailable.
  }
  return 'gnu';
}

export function resolveOptionalPlatformBinding(
  bindings: Readonly<Record<string, EditorExtensionPlatformBinding>>,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  linuxLibc: 'gnu' | 'musl' = detectLinuxLibc(),
): EditorExtensionPlatformBinding | undefined {
  if (platform === 'linux') {
    const libcKey = `${platform}-${arch}-${linuxLibc}`;
    if (Object.hasOwn(bindings, libcKey)) {
      return bindings[libcKey];
    }
  }
  const baseKey = `${platform}-${arch}`;
  return Object.hasOwn(bindings, baseKey) ? bindings[baseKey] : undefined;
}
