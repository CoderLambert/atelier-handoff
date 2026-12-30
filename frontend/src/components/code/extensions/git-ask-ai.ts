/**
 * @file 提供面向 Monaco 编辑器的选区 Ask AI 上下文菜单扩展。
 * @implementation 注册导航区编辑器动作（仅非空选区启用），将选区格式化为带文件路径与行号范围且上限 8,000 字符的动态围栏 Markdown 代码块，避免 UTF-16 代理对撕裂与围栏逃逸，并在卸载时完整释放。
 * @updated 2026-12-29T21:40:00-06:00
 */

export const MAX_ASK_AI_SELECTION_CHARS = 8_000;

export interface GitAskAiSelectionPayload {
  readonly filePath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly selectedText: string;
  readonly languageId: string;
  readonly promptMarkdown: string;
}

export interface GitAskAiCallbacks {
  readonly filePath: string;
  readonly label?: string;
  readonly onAskAi: (payload: GitAskAiSelectionPayload) => void | Promise<void>;
}

interface DisposableLike {
  dispose(): void;
}

interface SelectionLike {
  readonly startLineNumber: number;
  readonly endLineNumber: number;
  isEmpty(): boolean;
}

interface ModelLike {
  getLanguageId(): string;
  getValueInRange(selection: SelectionLike): string;
}

export interface GitAskAiEditorActionDescriptor {
  readonly id: string;
  readonly label: string;
  readonly contextMenuGroupId: string;
  readonly contextMenuOrder: number;
  readonly precondition: string;
  run(): void;
}

export interface GitAskAiEditorLike {
  addAction(descriptor: GitAskAiEditorActionDescriptor): DisposableLike;
  getSelection(): SelectionLike | null;
  getModel(): ModelLike | null;
}

let nextAskAiAttachmentId = 0;

function safeSliceUtf16(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let end = maxChars;
  if (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return text.slice(0, end);
}

function chooseBacktickFence(snippet: string): string {
  let maxRun = 2;
  for (const match of snippet.matchAll(/`+/g)) {
    if (match[0].length > maxRun) {
      maxRun = match[0].length;
    }
  }
  return '`'.repeat(maxRun + 1);
}

export function formatAskAiSelectionPrompt(
  payload: Omit<GitAskAiSelectionPayload, 'promptMarkdown'>,
): string {
  const truncated = payload.selectedText.length > MAX_ASK_AI_SELECTION_CHARS;
  const snippet = truncated
    ? `${safeSliceUtf16(payload.selectedText, MAX_ASK_AI_SELECTION_CHARS)}\n... [truncated]`
    : payload.selectedText;
  const lang = payload.languageId || '';
  const fence = chooseBacktickFence(snippet);
  return [
    `File: \`${payload.filePath}\` (L${payload.startLine}-L${payload.endLine})`,
    `${fence}${lang}`,
    snippet,
    fence,
  ].join('\n');
}

export function attachMonacoGitAskAi(
  editor: GitAskAiEditorLike,
  callbacks: GitAskAiCallbacks,
): DisposableLike {
  const instanceId = ++nextAskAiAttachmentId;
  let disposed = false;

  const actionDisposable = editor.addAction({
    id: `atelier.gitAskAi.selection.${instanceId}`,
    label: callbacks.label ?? 'Ask AI',
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 1.5,
    precondition: 'editorHasSelection',
    run() {
      if (disposed) return;
      const selection = editor.getSelection();
      const model = editor.getModel();
      if (!selection || !model || selection.isEmpty()) return;

      const selectedText = model.getValueInRange(selection);
      if (selectedText.length === 0) return;

      const startLine = Math.min(selection.startLineNumber, selection.endLineNumber);
      const endLine = Math.max(selection.startLineNumber, selection.endLineNumber);
      const languageId = model.getLanguageId() || 'plaintext';
      const base = {
        filePath: callbacks.filePath,
        startLine,
        endLine,
        selectedText,
        languageId,
      };
      void callbacks.onAskAi({
        ...base,
        promptMarkdown: formatAskAiSelectionPrompt(base),
      });
    },
  });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      actionDisposable.dispose();
    },
  };
}
