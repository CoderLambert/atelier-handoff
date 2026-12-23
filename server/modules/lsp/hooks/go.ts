/**
 * @file Go 语言服务特例 Hook：实现 go.work 优先于内层 go.mod 的双遍向上根目录扫描。
 * @implementation 仅实现 resolveRootOverride 正交钩子，保持无环纯委托。
 * @updated 2026-12-22T03:58:00-08:00
 */
import { findNearestRoot } from '../probe-helpers.js';
import type { LspAdapterHook } from './types.js';

export const goLspHook: LspAdapterHook = {
  async resolveRootOverride({ absoluteFilePath, projectRoot }): Promise<string | null> {
    const workspaceRoot = await findNearestRoot({
      absoluteFilePath,
      projectRoot,
      includeMarkers: ['go.work'],
      fallbackToProjectRoot: false,
    });
    if (workspaceRoot) return workspaceRoot;
    return findNearestRoot({
      absoluteFilePath,
      projectRoot,
      includeMarkers: ['go.mod'],
    });
  },
};
