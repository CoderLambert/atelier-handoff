/**
 * @file 编辑器剪贴板与引用到对话动作 Hook。
 * @implementation 封装当前文件路径复制（含短暂反馈状态与定时器清理）以及将选区或当前文件引用插入宿主对话输入框。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { copyText } from '../types';

export interface EditorSelectionState {
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

export interface UseEditorClipboardActionsOptions {
  readonly sdk: AtelierHostSDK;
  readonly activePath: string | null;
  readonly filePath: string;
  readonly selection: EditorSelectionState | null;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function useEditorClipboardActions({
  sdk,
  activePath,
  filePath,
  selection,
  t,
}: UseEditorClipboardActionsOptions) {
  const [copiedPath, setCopiedPath] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyPath = useCallback(async (): Promise<boolean> => {
    if (!filePath) return false;
    try {
      await copyText(filePath);
      setCopiedPath(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedPath(false), 1600);
      return true;
    } catch {
      return false;
    }
  }, [filePath]);

  const handleQuoteToChat = useCallback(async () => {
    if (!activePath) return;
    const selectedSnippet = selection?.text?.replace(/\r\n?/gu, '\n').trimEnd() ?? '';
    const insertRequest =
      selection && selectedSnippet.trim()
        ? {
            quote: {
              path: activePath,
              startLine: selection.startLine,
              endLine: selection.endLine,
              text: selectedSnippet,
              version: 'worktree' as const,
            },
            focus: true,
          }
        : { contextPaths: [activePath], focus: true };
    try {
      const res = await sdk.workbench.chat.insertToComposer(insertRequest);
      sdk.ui.toast({
        message: res.ok ? t('editor.quoteInserted') : res.message || t('editor.quoteFailed'),
        tone: res.ok ? 'success' : 'warning',
        durationMs: res.ok ? 2000 : 2600,
      });
    } catch {
      sdk.ui.toast({ message: t('editor.quoteFailed'), tone: 'warning', durationMs: 2600 });
    }
  }, [activePath, sdk, selection, t]);

  return { copiedPath, handleCopyPath, handleQuoteToChat };
}
