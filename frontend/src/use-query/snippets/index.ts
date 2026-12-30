/**
 * @file 导出代码片段域 TanStack Query 键、查询与变更 Hook。
 * @implementation 作为 frontend/src/use-query/snippets 唯一对外入口。
 * @updated 2026-12-30T15:57:00+08:00
 */
export { snippetKeys } from './keys';
export { useSnippetPackDetail, useSnippetPacks } from './queries';
export {
  useDeleteSnippetPack,
  useExportVscodeSnippetPack,
  useImportVscodeSnippetPack,
  useUpsertSnippetPack,
  useValidateSnippetPack,
} from './mutations';
