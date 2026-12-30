/**
 * @file 代码片段保存、删除、校验与 VS Code 导入导出的 TanStack Query 变更 Hook。
 * @implementation 变更成功后统一失效 snippetKeys.all，保持 Studio 列表、详情与编辑器热刷新一致。
 * @updated 2026-12-30T15:56:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  SnippetDeleteRequest,
  SnippetImportVscodeRequest,
  SnippetPackSourceLayer,
  SnippetUpsertRequest,
  SnippetValidateRequest,
} from '@shared/editor-extensions';
import {
  deleteSnippetPack,
  exportVscodeSnippetPack,
  importVscodeSnippetPack,
  upsertSnippetPack,
  validateSnippetPack,
} from '@/api/snippets';
import { snippetKeys } from './keys';

export function useUpsertSnippetPack() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: SnippetUpsertRequest) => upsertSnippetPack(request),
    onSuccess: (detail, vars) => {
      queryClient.setQueryData(
        snippetKeys.detail(detail.layer, detail.pack.id, vars.projectId),
        detail,
      );
      void queryClient.invalidateQueries({ queryKey: snippetKeys.all });
    },
  });
}

export function useDeleteSnippetPack() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: SnippetDeleteRequest) => deleteSnippetPack(request),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: snippetKeys.all });
    },
  });
}

export function useImportVscodeSnippetPack() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: SnippetImportVscodeRequest) => importVscodeSnippetPack(request),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: snippetKeys.all });
    },
  });
}

export function useValidateSnippetPack() {
  return useMutation({
    mutationFn: (request: SnippetValidateRequest) => validateSnippetPack(request),
  });
}

export function useExportVscodeSnippetPack() {
  return useMutation({
    mutationFn: (input: {
      readonly layer: SnippetPackSourceLayer;
      readonly packId: string;
      readonly projectId?: string | null;
    }) => exportVscodeSnippetPack(input.layer, input.packId, input.projectId),
  });
}
