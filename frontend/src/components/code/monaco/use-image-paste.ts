/**
 * @file Monaco 编辑器剪贴板图片粘贴监听 Hook（Markdown 本地资源落盘与单步撤销插入）。
 * @implementation 在捕获阶段拦截含图片文件的 paste 事件，在非只读且非 Vim Normal 模式下编码为 Base64 委托宿主回调落盘，并以单步可撤销编辑插入 Markdown 图片引用。
 * @updated 2026-12-30T10:16:00-08:00
 */
import { useEffect, type MutableRefObject } from 'react';
import type * as Monaco from 'monaco-editor';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import type { PrunedMonaco } from './monaco-runtime';
import { isEditorVimBlockingShortcuts } from '../monaco-vim-mode';

function encodeArrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractClipboardImageFile(clipboardData: DataTransfer | null): File | null {
  if (!clipboardData) return null;
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i];
      if (item && item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
  }
  if (clipboardData.files) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      const file = clipboardData.files[i];
      if (file && file.type.startsWith('image/')) {
        return file;
      }
    }
  }
  return null;
}

export function useMonacoImagePaste({
  editorMounted,
  editorRef,
  monacoRef,
  readOnlyRef,
  onPasteImageRef,
}: {
  readonly editorMounted: boolean;
  readonly editorRef: MutableRefObject<Monaco.editor.IStandaloneCodeEditor | null>;
  readonly monacoRef: MutableRefObject<PrunedMonaco | null>;
  readonly readOnlyRef: MutableRefObject<boolean>;
  readonly onPasteImageRef: MutableRefObject<AtelierHostCodeEditorProps['onPasteImage']>;
}): void {
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editorMounted || !editor || !monaco) return;
    const domNode = editor.getDomNode();
    if (!domNode) return;

    const handleDomPaste = (event: ClipboardEvent) => {
      const handler = onPasteImageRef.current;
      if (!handler || readOnlyRef.current) return;
      if (isEditorVimBlockingShortcuts(editor)) return;
      const imageFile = extractClipboardImageFile(event.clipboardData);
      if (!imageFile) return;

      const model = editor.getModel();
      if (!model || model.isDisposed()) return;
      const capturedSelection = editor.getSelection();
      if (!capturedSelection) return;

      event.preventDefault();
      event.stopPropagation();

      void imageFile
        .arrayBuffer()
        .then((buf) =>
          handler({
            name: imageFile.name || 'image.png',
            mimeType: imageFile.type || 'image/png',
            dataBase64: encodeArrayBufferToBase64(buf),
          }),
        )
        .then((result) => {
          if (!result?.markdownPath) return;
          if (editor.getModel() !== model || model.isDisposed()) return;
          const activeSelection = editor.getSelection() ?? capturedSelection;
          const altText = (result.alt ?? 'image').replace(/[\r\n[\]]/gu, ' ').trim() || 'image';
          const snippet = `![${altText}](${result.markdownPath})`;
          const endCol = activeSelection.startColumn + snippet.length;
          editor.pushUndoStop();
          editor.executeEdits(
            'atelier.markdown.pasteImage',
            [
              {
                range: activeSelection,
                text: snippet,
                forceMoveMarkers: true,
              },
            ],
            [
              new monaco.Selection(
                activeSelection.startLineNumber,
                endCol,
                activeSelection.startLineNumber,
                endCol,
              ),
            ],
          );
          editor.pushUndoStop();
        })
        .catch(() => {
          // Handler reports user-facing toast errors on failure.
        });
    };

    domNode.addEventListener('paste', handleDomPaste, true);
    return () => {
      domNode.removeEventListener('paste', handleDomPaste, true);
    };
  }, [editorMounted, editorRef, monacoRef, onPasteImageRef, readOnlyRef]);
}
