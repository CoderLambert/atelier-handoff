/**
 * @file 维护 Monaco 编辑器视图状态 LRU 缓存与标准编辑器构造选项。
 * @implementation 隔离跨标签切换时的滚动/光标/折叠视图状态缓存与编辑器默认 UI/补全配置，启用 tabCompletion 与 snippetSuggestions 置顶以确保 Tab 展开完整代码片段。
 * @updated 2026-12-30T03:32:00-08:00
 */
import type * as Monaco from 'monaco-editor';

const MAX_CACHED_VIEW_STATES = 120;
const viewStateByKey = new Map<string, Monaco.editor.ICodeEditorViewState>();

export function getCachedViewState(key: string): Monaco.editor.ICodeEditorViewState | undefined {
  return key ? viewStateByKey.get(key) : undefined;
}

export function saveCachedViewState(
  key: string,
  state: Monaco.editor.ICodeEditorViewState | null,
): void {
  if (!key || !state) return;
  if (viewStateByKey.has(key)) {
    viewStateByKey.delete(key);
  }
  viewStateByKey.set(key, state);
  if (viewStateByKey.size > MAX_CACHED_VIEW_STATES) {
    const oldest = viewStateByKey.keys().next().value;
    if (oldest !== undefined) viewStateByKey.delete(oldest);
  }
}

export function buildMonacoEditorOptions(params: {
  readonly readOnly: boolean;
  readonly wrapLines: boolean;
  readonly minimap: boolean;
}): Monaco.editor.IStandaloneEditorConstructionOptions {
  return {
    readOnly: params.readOnly,
    wordWrap: params.wrapLines ? 'on' : 'off',
    minimap: { enabled: params.minimap },
    automaticLayout: true,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: "var(--font-mono, 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace)",
    fontLigatures: false,
    tabSize: 2,
    scrollBeyondLastLine: false,
    smoothScrolling: false,
    scrollbar: {
      verticalScrollbarSize: 8,
      horizontalScrollbarSize: 8,
      verticalSliderSize: 4,
      horizontalSliderSize: 4,
      useShadows: false,
      alwaysConsumeMouseWheel: false,
    },
    renderLineHighlight: 'line',
    bracketPairColorization: { enabled: true },
    padding: { top: 8, bottom: 12 },
    quickSuggestions: { other: 'on', comments: 'off', strings: 'on' },
    tabCompletion: 'on',
    snippetSuggestions: 'top',
    colorDecorators: true,
    suggest: {
      showColors: true,
      preview: true,
      showStatusBar: true,
      snippetsPreventQuickSuggestions: false,
    },
    wordBasedSuggestions: 'currentDocument',
    fixedOverflowWidgets: true,
    hover: { enabled: 'on', sticky: true, above: true, delay: 250 },
    unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: true },
  };
}
