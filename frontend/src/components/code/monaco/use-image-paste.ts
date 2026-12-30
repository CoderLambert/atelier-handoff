/**
 * @file Monaco 编辑器剪贴板图片粘贴监听 Hook（Markdown 本地资源落盘与单步撤销插入）。
 * @implementation 在捕获阶段拦截含图片文件的 paste 事件（兼容 Vim 模式、无 MIME 文件名回退与 Wayland/Electron navigator.clipboard.read 回退），编码为 Base64 委托宿主回调落盘，并以单步可撤销编辑插入 Markdown 图片引用。
 * @updated 2026-12-30T10:42:00-08:00
 */
import { useEffect, type MutableRefObject } from 'react';
import type * as Monaco from 'monaco-editor';
import type { AtelierHostCodeEditorProps } from '@shared/plugins';
import type { PrunedMonaco } from './monaco-runtime';

const IMAGE_EXT_TO_MIME: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

export interface ExtractedClipboardImage {
  readonly blob: Blob;
  readonly name: string;
  readonly mimeType: string;
}

function inferImageMimeFromFilename(name: string): string | null {
  const trimmed = name.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx < 0) return null;
  const ext = trimmed.slice(dotIdx + 1).toLowerCase();
  return IMAGE_EXT_TO_MIME[ext] ?? null;
}

function normalizeImageFile(file: File | null | undefined): ExtractedClipboardImage | null {
  if (!file) return null;
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType.startsWith('image/')) {
    return {
      blob: file,
      name: file.name || 'image.png',
      mimeType: rawType,
    };
  }
  if (!rawType || rawType === 'application/octet-stream') {
    const inferred = inferImageMimeFromFilename(file.name || '');
    if (inferred) {
      return {
        blob: file,
        name: file.name,
        mimeType: inferred,
      };
    }
  }
  return null;
}

export interface ClipboardDataLike {
  readonly items?: ArrayLike<{
    readonly kind: string;
    readonly type: string;
    getAsFile(): File | null;
  }>;
  readonly files?: ArrayLike<File>;
}

export function extractClipboardImageFile(
  clipboardData: ClipboardDataLike | null,
): ExtractedClipboardImage | null {
  if (!clipboardData) return null;
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i];
      if (!item || item.kind !== 'file') continue;
      const file = item.getAsFile();
      const normalized = normalizeImageFile(file);
      if (normalized) return normalized;
      if (file && item.type.toLowerCase().startsWith('image/')) {
        return {
          blob: file,
          name: file.name || 'image.png',
          mimeType: item.type.toLowerCase(),
        };
      }
    }
  }
  if (clipboardData.files) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      const normalized = normalizeImageFile(clipboardData.files[i]);
      if (normalized) return normalized;
    }
  }
  return null;
}

async function readImageFromAsyncClipboard(): Promise<ExtractedClipboardImage | null> {
  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.read !== 'function') {
    return null;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imageType = item.types.find((t) => t.toLowerCase().startsWith('image/'));
      if (!imageType) continue;
      const blob = await item.getType(imageType);
      const ext = imageType.split('/')[1]?.replace('+xml', '') || 'png';
      return {
        blob,
        name: `clipboard.${ext}`,
        mimeType: imageType.toLowerCase(),
      };
    }
  } catch {
    // Clipboard permission denied or unsupported in current environment.
  }
  return null;
}

function encodeArrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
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

    const persistAndInsertImage = (
      image: ExtractedClipboardImage,
      handler: NonNullable<AtelierHostCodeEditorProps['onPasteImage']>,
      model: Monaco.editor.ITextModel,
      capturedSelection: Monaco.Selection,
    ) => {
      void image.blob
        .arrayBuffer()
        .then((buf) =>
          handler({
            name: image.name,
            mimeType: image.mimeType,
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

    const handleDomPaste = (event: ClipboardEvent) => {
      const handler = onPasteImageRef.current;
      if (!handler || readOnlyRef.current) return;

      const model = editor.getModel();
      if (!model || model.isDisposed()) return;
      const capturedSelection = editor.getSelection();
      if (!capturedSelection) return;

      const image = extractClipboardImageFile(event.clipboardData);
      if (image) {
        event.preventDefault();
        event.stopPropagation();
        persistAndInsertImage(image, handler, model, capturedSelection);
        return;
      }

      // Linux Wayland/X11/Electron fallback: when clipboardData carries no plain text and no
      // DataTransfer image file, inspect navigator.clipboard.read() for image blobs.
      const plainText = event.clipboardData?.getData('text/plain') ?? '';
      if (plainText.length === 0) {
        void readImageFromAsyncClipboard().then((asyncImage) => {
          if (!asyncImage) return;
          if (editor.getModel() !== model || model.isDisposed()) return;
          persistAndInsertImage(asyncImage, handler, model, capturedSelection);
        });
      }
    };

    domNode.addEventListener('paste', handleDomPaste, true);
    return () => {
      domNode.removeEventListener('paste', handleDomPaste, true);
    };
  }, [editorMounted, editorRef, monacoRef, onPasteImageRef, readOnlyRef]);
}
