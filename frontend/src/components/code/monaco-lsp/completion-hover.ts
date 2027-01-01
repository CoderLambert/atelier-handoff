/**
 * @file 注册 Monaco LSP 补全、悬浮提示与函数签名帮助 Provider。
 * @implementation 悬停诊断链接固定查询时的模型版本。维护按语言动态同步的补全触发字符与委托服务器注册表，桥接 Hover、SignatureHelp 及 CompletionItem 延迟解析。
 * @updated 2027-01-01T03:20:00+08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import {
  getLanguageTriggerCharacters,
  LSP_LANGUAGE_TO_MONACO,
  MONACO_BACKEND_LSP_LANGUAGES,
  type LspCompletionTriggerKind,
  type LspStatusSummary,
} from '@shared/lsp';
import {
  getLspCompletion,
  getLspHover,
  getLspSignatureHelp,
  resolveLspCompletionItem,
} from '@/api/lsp';
import { uiI18n } from '@/i18n';
import { buildHoverSendToAiMarkdown } from './ai-fix-prompt';
import {
  collectOverlappingMarkerDiagnostics,
  SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
} from './diagnostics';
import {
  mapLspCompletionItemToMonaco,
  mapLspSignatureHelpToMonaco,
  mapLspTextEditsToMonaco,
} from '../monaco-lsp-completion-mappers';
import {
  completionProvidersByMonaco,
  completionRawItems,
  delegatedCompletionServerIds,
  modelContexts,
} from './state';

export function registerDelegatedCompletionServer(serverId: string): Monaco.IDisposable {
  delegatedCompletionServerIds.set(serverId, (delegatedCompletionServerIds.get(serverId) ?? 0) + 1);
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      const next = (delegatedCompletionServerIds.get(serverId) ?? 0) - 1;
      if (next <= 0) {
        delegatedCompletionServerIds.delete(serverId);
      } else {
        delegatedCompletionServerIds.set(serverId, next);
      }
    },
  };
}

export function isCompletionServerDelegated(serverId: string): boolean {
  return (delegatedCompletionServerIds.get(serverId) ?? 0) > 0;
}

export function getDefaultCompletionTriggerCharacters(lang: string): readonly string[] {
  return getLanguageTriggerCharacters(lang);
}

function registerLanguageCompletionProvider(
  monaco: PrunedMonaco,
  lang: string,
  triggerCharacters: readonly string[],
): void {
  let langMap = completionProvidersByMonaco.get(monaco);
  if (!langMap) {
    langMap = new Map();
    completionProvidersByMonaco.set(monaco, langMap);
  }
  const deduped = [...new Set(triggerCharacters.filter((ch) => ch.length === 1))];
  const triggersKey = [...deduped].sort().join('');
  const existing = langMap.get(lang);
  if (existing && existing.triggersKey === triggersKey) return;
  existing?.disposable.dispose();

  const disposable = monaco.languages.registerCompletionItemProvider(lang, {
    triggerCharacters: deduped,
    async provideCompletionItems(model, position, context, token) {
      const ctx = modelContexts.get(model);
      if (!ctx) return null;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        await ctx.flushSyncNow();
        if (token.isCancellationRequested) return null;
        const excludedServers =
          delegatedCompletionServerIds.size > 0 ? [...delegatedCompletionServerIds.keys()] : [];
        const result = await getLspCompletion(
          ctx.projectId,
          {
            path: ctx.filePath,
            line: position.lineNumber,
            column: position.column,
            triggerKind: mapMonacoTriggerKind(context.triggerKind),
            ...(context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
            ...(excludedServers.length > 0 ? { excludeServerIds: excludedServers } : {}),
          },
          ac.signal,
        );
        const visibleItems =
          delegatedCompletionServerIds.size > 0
            ? result.items.filter(
                (raw) => !raw.serverId || !delegatedCompletionServerIds.has(raw.serverId),
              )
            : result.items;
        if (token.isCancellationRequested || visibleItems.length === 0) return null;
        const word = model.getWordUntilPosition(position);
        const defaultRange: Monaco.IRange = {
          startLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endLineNumber: position.lineNumber,
          endColumn: word.endColumn,
        };
        const suggestions = visibleItems.map((raw) => {
          const mapped = mapLspCompletionItemToMonaco(monaco, raw, defaultRange);
          completionRawItems.set(mapped, {
            projectId: ctx.projectId,
            filePath: ctx.filePath,
            raw,
          });
          return mapped;
        });
        return { incomplete: result.isIncomplete, suggestions };
      } catch {
        return null;
      } finally {
        cancelSub.dispose();
      }
    },
    async resolveCompletionItem(item, token) {
      const meta = completionRawItems.get(item);
      if (!meta) return item;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        const resolved = await resolveLspCompletionItem(
          meta.projectId,
          { path: meta.filePath, item: meta.raw },
          ac.signal,
        );
        if (token.isCancellationRequested) return item;
        const additionalTextEdits = mapLspTextEditsToMonaco(resolved.additionalTextEdits);
        return {
          ...item,
          ...(resolved.detail ? { detail: resolved.detail } : {}),
          ...(resolved.documentation ? { documentation: { value: resolved.documentation } } : {}),
          ...(additionalTextEdits ? { additionalTextEdits } : {}),
        };
      } catch {
        return item;
      } finally {
        cancelSub.dispose();
      }
    },
  });
  langMap.set(lang, { disposable, triggersKey });
}

export function syncLspCompletionTriggerCharacters(
  monaco: PrunedMonaco,
  status: LspStatusSummary,
): void {
  const byLang = new Map<string, Set<string>>();
  for (const lang of MONACO_BACKEND_LSP_LANGUAGES) {
    byLang.set(lang, new Set(getDefaultCompletionTriggerCharacters(lang)));
  }
  for (const server of status.servers) {
    const serverTriggers = server.completionTriggerCharacters;
    if (!serverTriggers || serverTriggers.length === 0) continue;
    for (const lspLang of server.languageIds) {
      const monacoLang = LSP_LANGUAGE_TO_MONACO[lspLang] ?? lspLang;
      if (!monacoLang) continue;
      const merged =
        byLang.get(monacoLang) ?? new Set(getDefaultCompletionTriggerCharacters(monacoLang));
      byLang.set(monacoLang, merged);
      for (const ch of serverTriggers) {
        if (ch.length === 1) merged.add(ch);
      }
    }
  }
  for (const [lang, triggers] of byLang.entries()) {
    registerLanguageCompletionProvider(monaco, lang, [...triggers]);
  }
}

function mapMonacoTriggerKind(triggerKind: number): LspCompletionTriggerKind {
  if (triggerKind === 1) return 2; // TriggerCharacter
  if (triggerKind === 2) return 3; // TriggerForIncompleteCompletions
  return 1; // Invoked
}

export function registerCompletionAndHoverProviders(monaco: PrunedMonaco, lang: string): void {
  registerLanguageCompletionProvider(monaco, lang, getDefaultCompletionTriggerCharacters(lang));

  monaco.languages.registerHoverProvider(lang, {
    async provideHover(model, position, token) {
      const ctx = modelContexts.get(model);
      if (!ctx) return null;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        const documentVersion = model.getVersionId();
        const hoverRange = {
          startLineNumber: position.lineNumber,
          startColumn: position.column,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        };
        const overlappingDiags = collectOverlappingMarkerDiagnostics(
          monaco,
          model,
          hoverRange,
          ctx.filePath,
        );
        const hover = await getLspHover(
          ctx.projectId,
          { path: ctx.filePath, line: position.lineNumber, column: position.column },
          ac.signal,
        ).catch(() => null);
        if (token.isCancellationRequested) return null;
        const contents: Monaco.IMarkdownString[] = [];
        if (hover && hover.contents.trim()) {
          contents.push({ value: hover.contents });
        }
        if (overlappingDiags.length > 0) {
          const isZh = uiI18n.resolvedLanguage?.toLowerCase().startsWith('zh') ?? false;
          contents.push(
            buildHoverSendToAiMarkdown({
              commandId: SEND_DIAGNOSTIC_TO_AI_COMMAND_ID,
              projectId: ctx.projectId,
              filePath: ctx.filePath,
              modelUri: model.uri.toString(),
              modelId: model.id,
              documentVersion,
              line: position.lineNumber,
              column: position.column,
              locale: isZh ? 'zh' : 'en',
            }),
          );
        }
        if (contents.length === 0) return null;
        return {
          contents,
          ...(hover?.range
            ? {
                range: {
                  startLineNumber: Math.max(1, hover.range.line),
                  startColumn: Math.max(1, hover.range.column),
                  endLineNumber: Math.max(hover.range.line, hover.range.endLine),
                  endColumn: Math.max(1, hover.range.endColumn),
                },
              }
            : {}),
        };
      } catch {
        return null;
      } finally {
        cancelSub.dispose();
      }
    },
  });

  monaco.languages.registerSignatureHelpProvider(lang, {
    signatureHelpTriggerCharacters: ['(', ','],
    signatureHelpRetriggerCharacters: [',', ')'],
    async provideSignatureHelp(model, position, token, context) {
      const ctx = modelContexts.get(model);
      if (!ctx) return null;
      const ac = new AbortController();
      const cancelSub = token.onCancellationRequested(() => ac.abort());
      try {
        await ctx.flushSyncNow();
        if (token.isCancellationRequested) return null;
        const sig = await getLspSignatureHelp(
          ctx.projectId,
          {
            path: ctx.filePath,
            line: position.lineNumber,
            column: position.column,
            ...(context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
            isRetrigger: context.isRetrigger,
          },
          ac.signal,
        );
        if (token.isCancellationRequested || !sig || sig.signatures.length === 0) return null;
        return {
          value: mapLspSignatureHelpToMonaco(sig),
          dispose: () => {},
        };
      } catch {
        return null;
      } finally {
        cancelSub.dispose();
      }
    },
  });
}
