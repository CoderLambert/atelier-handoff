/**
 * @file 代码片段工作台 TanStack Query 缓存键定义。
 * @implementation 按 projectId、layer、packId 与 language 维度分层隔离缓存键，支持 SSE 精准失效。
 * @updated 2026-12-30T15:54:00+08:00
 */
import type { SnippetPackSourceLayer } from '@shared/editor-extensions';

export const snippetKeys = {
  all: ['snippets'] as const,
  packs: (projectId?: string | null) => ['snippets', 'packs', projectId ?? 'global'] as const,
  detail: (layer: SnippetPackSourceLayer, packId: string, projectId?: string | null) =>
    ['snippets', 'detail', layer, packId, projectId ?? 'global'] as const,
  resolved: (language: string, projectId?: string | null) =>
    ['snippets', 'resolved', language, projectId ?? 'global'] as const,
};
