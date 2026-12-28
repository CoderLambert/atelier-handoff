/**
 * @file Rust (rust-analyzer) 特例 Hook：无 Cargo.toml 单文件模式自动注入 detachedFiles。
 * @implementation 仅实现 prepareSpawn 正交钩子，在根目录缺失 Cargo.toml 时向 initializationOptions 与 defaultSettings['rust-analyzer'] 注入 detachedFiles。
 * @updated 2026-12-28T13:54:00-08:00
 */
import { join } from 'node:path';
import { fileExists } from '../probe-helpers.js';
import type { LspAdapterHook } from './types.js';

export const rustLspHook: LspAdapterHook = {
  async prepareSpawn({ root, absoluteFilePath, candidateSpec }) {
    if (!candidateSpec) return null;
    const hasCargoToml = await fileExists(join(root, 'Cargo.toml'));
    const standalone = !hasCargoToml && Boolean(absoluteFilePath);
    if (!standalone || !absoluteFilePath) {
      return candidateSpec;
    }

    const baseRa =
      (candidateSpec.defaultSettings?.['rust-analyzer'] as Record<string, unknown> | undefined) ??
      {};
    return {
      ...candidateSpec,
      initializationOptions: {
        ...(candidateSpec.initializationOptions &&
        !Array.isArray(candidateSpec.initializationOptions)
          ? candidateSpec.initializationOptions
          : {}),
        detachedFiles: [absoluteFilePath],
      },
      defaultSettings: {
        ...(candidateSpec.defaultSettings ?? {}),
        'rust-analyzer': {
          ...baseRa,
          detachedFiles: [absoluteFilePath],
        },
      },
    };
  },
};
