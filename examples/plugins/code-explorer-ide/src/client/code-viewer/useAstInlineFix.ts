/**
 * @file 编辑器行内 AI 修复（ast-fix SSE）状态与交互 Hook。
 * @implementation 订阅插件级 AiInlineFixRequest 事件，管理 AbortController、文档版本号、1 轮原位微调（refineRound: 0|1）、重新生成、应用多段 UTF-16 TextEdit 以及升级引用至主对话。
 * @updated 2026-12-27T11:12:00-08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK, AtelierInlineDiffPreview, LspDiagnostic } from '@atelier/plugin-sdk';
import type { LspTextEdit } from '@atelier/plugin-sdk';
import {
  buildInitialInlineDiffPreview,
  buildInlineDiffPreviewFromEvent,
  formatEscalatedFixQuote,
} from '../ast-rules/ast-rules-state';
import type { PluginMessageKey } from '../i18n';
import { streamAstInlineFix } from '../runtime/ast-fix-client';
import type { CodeExplorerActions } from '../types';

export function lineColToOffset(text: string, line: number, character: number): number {
  const targetLine = Math.max(1, Math.trunc(line));
  const targetCol = Math.max(1, Math.trunc(character));
  let currentLine = 1;
  let offset = 0;

  while (currentLine < targetLine && offset < text.length) {
    const nl = text.indexOf('\n', offset);
    if (nl === -1) return text.length;
    offset = nl + 1;
    currentLine += 1;
  }

  const nl = text.indexOf('\n', offset);
  const rawLineEnd = nl === -1 ? text.length : nl;
  const lineEnd =
    rawLineEnd > offset && text[rawLineEnd - 1] === '\r' ? rawLineEnd - 1 : rawLineEnd;
  return Math.min(lineEnd, offset + (targetCol - 1));
}

function applyLspTextEdits(content: string, edits: readonly LspTextEdit[]): string {
  const withOffsets = edits
    .map((edit) => ({
      start: lineColToOffset(content, edit.range.line, edit.range.column),
      end: lineColToOffset(content, edit.range.endLine, edit.range.endColumn),
      newText: edit.newText,
    }))
    .sort((a, b) => b.start - a.start || b.end - a.end);

  let next = content;
  for (const edit of withOffsets) {
    const start = Math.max(0, Math.min(next.length, edit.start));
    const end = Math.max(start, Math.min(next.length, edit.end));
    next = `${next.slice(0, start)}${edit.newText}${next.slice(end)}`;
  }
  return next;
}

export interface UseAstInlineFixOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly filePath: string;
  readonly content: string;
  readonly onApplyContent: (targetPath: string, nextContent: string) => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

interface ActiveFixContext {
  readonly filePath: string;
  readonly diagnostic: LspDiagnostic;
}

export function useAstInlineFix({
  projectId,
  sdk,
  actions,
  filePath,
  content,
  onApplyContent,
  t,
}: UseAstInlineFixOptions) {
  const [inlineDiffPreview, setInlineDiffPreview] = useState<AtelierInlineDiffPreview | null>(null);
  const activeContextRef = useRef<ActiveFixContext | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  const filePathRef = useRef(filePath);
  filePathRef.current = filePath;
  const docVersionsRef = useRef<Map<string, { version: number; lastContent: string }>>(new Map());
  const pendingTriggerRef = useRef<ActiveFixContext | null>(null);

  const getDocumentVersion = useCallback((path: string, currentContent: string): number => {
    const existing = docVersionsRef.current.get(path);
    if (!existing) {
      docVersionsRef.current.set(path, { version: 1, lastContent: currentContent });
      return 1;
    }
    if (existing.lastContent !== currentContent) {
      const next = existing.version + 1;
      docVersionsRef.current.set(path, { version: next, lastContent: currentContent });
      return next;
    }
    return existing.version;
  }, []);

  // Track version increments when active buffer changes
  useEffect(() => {
    if (!filePath) return;
    getDocumentVersion(filePath, content);
  }, [content, filePath, getDocumentVersion]);

  const cancelActiveStream = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cancelActiveStream();
  }, [cancelActiveStream]);

  const runStream = useCallback(
    async (
      targetPath: string,
      diagnostic: LspDiagnostic,
      options: {
        readonly refineRound: 0 | 1;
        readonly refineInstruction?: string;
        readonly previousProposal?: string;
      },
    ) => {
      if (!projectId) return;
      cancelActiveStream();
      const controller = new AbortController();
      abortRef.current = controller;

      if (targetPath !== filePathRef.current || contentRef.current.length === 0) {
        pendingTriggerRef.current = { filePath: targetPath, diagnostic };
        return;
      }
      const currentText = contentRef.current;
      const documentVersion = getDocumentVersion(targetPath, currentText);
      activeContextRef.current = { filePath: targetPath, diagnostic };

      setInlineDiffPreview((prev) =>
        options.refineRound === 1 && prev
          ? { ...prev, statusMessage: t('astRules.fixRefining') }
          : buildInitialInlineDiffPreview(diagnostic, documentVersion, t('astRules.fixStarting')),
      );

      try {
        await streamAstInlineFix({
          projectId,
          signal: controller.signal,
          request: {
            filePath: targetPath,
            documentVersion,
            content: currentText,
            diagnostic,
            refineRound: options.refineRound,
            ...(options.refineInstruction ? { refineInstruction: options.refineInstruction } : {}),
            ...(options.previousProposal ? { previousProposal: options.previousProposal } : {}),
          },
          onEvent: (event) => {
            if (controller.signal.aborted) return;
            const latestText =
              targetPath === filePathRef.current ? contentRef.current : currentText;
            const latestVersion = getDocumentVersion(targetPath, latestText);
            setInlineDiffPreview((prev) =>
              buildInlineDiffPreviewFromEvent(prev, event, diagnostic, latestVersion),
            );
          },
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : t('astRules.fixFailed');
        setInlineDiffPreview((prev) => ({
          ...(prev ?? buildInitialInlineDiffPreview(diagnostic, documentVersion)),
          statusMessage: message,
        }));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [cancelActiveStream, getDocumentVersion, projectId, t],
  );

  // Subscribe to AI Fix triggers emitted from ProblemsDrawer
  useEffect(() => {
    return actions.subscribeAiInlineFix((req) => {
      if (projectId && req.projectId && req.projectId !== projectId) return;
      if (req.filePath !== filePathRef.current || contentRef.current.length === 0) {
        pendingTriggerRef.current = { filePath: req.filePath, diagnostic: req.diagnostic };
        return;
      }
      pendingTriggerRef.current = null;
      void runStream(req.filePath, req.diagnostic, { refineRound: 0 });
    });
  }, [actions, projectId, runStream]);

  // Flush deferred cross-file AI Fix trigger once the target tab's buffer is loaded
  useEffect(() => {
    const pending = pendingTriggerRef.current;
    if (!pending) return;
    if (filePath === pending.filePath && content.length > 0) {
      pendingTriggerRef.current = null;
      void runStream(pending.filePath, pending.diagnostic, { refineRound: 0 });
    }
  }, [content, filePath, runStream]);

  // Clear preview if user switches to a different file than the active fix context
  useEffect(() => {
    if (activeContextRef.current && filePath && activeContextRef.current.filePath !== filePath) {
      cancelActiveStream();
      activeContextRef.current = null;
      setInlineDiffPreview(null);
    }
  }, [cancelActiveStream, filePath]);

  const onAcceptInlineDiff = useCallback(() => {
    const ctx = activeContextRef.current;
    if (!ctx || !inlineDiffPreview || inlineDiffPreview.edits.length === 0) return;
    if (inlineDiffPreview.conflict) return;
    if (ctx.filePath !== filePathRef.current) return;
    const currentVersion = getDocumentVersion(ctx.filePath, contentRef.current);
    if (currentVersion !== inlineDiffPreview.documentVersion) return;
    const nextContent = applyLspTextEdits(contentRef.current, inlineDiffPreview.edits);
    onApplyContent(ctx.filePath, nextContent);
    cancelActiveStream();
    activeContextRef.current = null;
    setInlineDiffPreview(null);
  }, [cancelActiveStream, getDocumentVersion, inlineDiffPreview, onApplyContent]);

  const onRejectInlineDiff = useCallback(() => {
    cancelActiveStream();
    activeContextRef.current = null;
    setInlineDiffPreview(null);
  }, [cancelActiveStream]);

  const onRefineInlineDiff = useCallback(
    (instruction: string) => {
      const ctx = activeContextRef.current;
      const trimmed = instruction.trim();
      if (!ctx || !trimmed || !inlineDiffPreview || inlineDiffPreview.refineRound >= 1) return;
      void runStream(ctx.filePath, ctx.diagnostic, {
        refineRound: 1,
        refineInstruction: trimmed,
        previousProposal: inlineDiffPreview.previewAfter,
      });
    },
    [inlineDiffPreview, runStream],
  );

  const onRegenerateInlineDiff = useCallback(() => {
    const ctx = activeContextRef.current;
    if (!ctx) return;
    void runStream(ctx.filePath, ctx.diagnostic, { refineRound: 0 });
  }, [runStream]);

  const onEscalateInlineDiff = useCallback(() => {
    const ctx = activeContextRef.current;
    if (!ctx) return;
    const formatted = formatEscalatedFixQuote(ctx.filePath, ctx.diagnostic, inlineDiffPreview);
    void sdk.workbench.chat
      .insertToComposer({
        text: formatted,
        contextPaths: [ctx.filePath],
        focus: true,
      })
      .then((res) => {
        sdk.ui.toast({
          message: res.ok ? t('editor.quoteInserted') : res.message || t('editor.quoteFailed'),
          tone: res.ok ? 'success' : 'warning',
          durationMs: res.ok ? 2000 : 2600,
        });
      })
      .catch(() => {
        sdk.ui.toast({ message: t('editor.quoteFailed'), tone: 'warning', durationMs: 2600 });
      });
  }, [inlineDiffPreview, sdk, t]);

  return {
    inlineDiffPreview,
    onAcceptInlineDiff,
    onRejectInlineDiff,
    onRefineInlineDiff,
    onRegenerateInlineDiff,
    onEscalateInlineDiff,
  };
}
