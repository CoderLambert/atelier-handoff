/**
 * @file 导出会话输入编辑器和不依赖 Lexical 的调用接口。
 * @implementation 编辑器运行时和节点仅供本目录内部使用。
 * @updated 2026-11-30T02:08:00+08:00
 */
export { ComposerEditor } from './composer-editor';
export type {
  ComposerEditorHandle,
  ComposerEditorReference,
  ComposerEditorReferenceValue,
  ComposerEditorSelection,
  ComposerEditorSnapshot,
} from './types';
