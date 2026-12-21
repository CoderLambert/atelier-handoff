/**
 * @file 将校验通过的外部插件静态贡献（snippet-pack / offline schema-catalog）包装为可热插拔的 MonacoClientExtension。
 * @implementation 零脚本执行：snippet-pack 注册纯静态 CompletionItemProvider，schema-catalog 注入 monaco.json.jsonDefaults 并在停用时仅清理自身 URI。
 * @updated 2026-12-21T06:53:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type {
  PluginSchemaCatalogContribution,
  PluginSnippetPackContribution,
  ValidatedPluginEditorExtension,
} from '@shared/editor-extensions';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from './types';

export function createContributedSnippetExtension(
  qualifiedId: string,
  contribution: PluginSnippetPackContribution,
): MonacoClientExtension {
  return {
    id: qualifiedId,
    activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
      if (typeof ctx.monaco.languages?.registerCompletionItemProvider !== 'function') {
        return { dispose() {} };
      }

      const disposables = contribution.languages.map((language) =>
        ctx.monaco.languages.registerCompletionItemProvider(language, {
          provideCompletionItems(model, position) {
            const word = model.getWordUntilPosition(position);
            const range: Monaco.IRange = {
              startLineNumber: position.lineNumber,
              endLineNumber: position.lineNumber,
              startColumn: word.startColumn,
              endColumn: word.endColumn,
            };
            const suggestions: Monaco.languages.CompletionItem[] = contribution.snippets.map(
              (item) => ({
                label: item.prefix,
                kind: ctx.monaco.languages.CompletionItemKind?.Snippet ?? 27,
                insertText: Array.isArray(item.body) ? item.body.join('\n') : item.body,
                insertTextRules:
                  ctx.monaco.languages.CompletionItemInsertTextRule?.InsertAsSnippet ?? 4,
                detail: contribution.name,
                ...(item.description ? { documentation: item.description } : {}),
                range,
              }),
            );
            return { suggestions };
          },
        }),
      );

      return {
        dispose() {
          for (const d of disposables) {
            try {
              d.dispose();
            } catch {
              // Isolate provider disposal failures.
            }
          }
        },
      };
    },
  };
}

export function createContributedSchemaExtension(
  qualifiedId: string,
  pluginId: string,
  contribution: PluginSchemaCatalogContribution,
): MonacoClientExtension {
  const schemaUri = `https://atelier.local/plugin-schemas/${encodeURIComponent(pluginId)}/${encodeURIComponent(contribution.id)}.json`;

  return {
    id: qualifiedId,
    activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
      const jsonDefaults = ctx.monaco.json?.jsonDefaults;
      if (!jsonDefaults || typeof jsonDefaults.setDiagnosticsOptions !== 'function') {
        return { dispose() {} };
      }

      const prevOptions = jsonDefaults.diagnosticsOptions ?? {};
      const prevSchemas = prevOptions.schemas ?? [];
      const filteredPrev = prevSchemas.filter((item) => item.uri !== schemaUri);

      jsonDefaults.setDiagnosticsOptions({
        ...prevOptions,
        validate: prevOptions.validate ?? true,
        schemas: [
          ...filteredPrev,
          {
            uri: schemaUri,
            fileMatch: [...contribution.fileMatch],
            schema: { ...contribution.schema },
          },
        ],
      });

      return {
        dispose() {
          const current = jsonDefaults.diagnosticsOptions ?? {};
          const remaining = (current.schemas ?? []).filter((item) => item.uri !== schemaUri);
          jsonDefaults.setDiagnosticsOptions({
            ...current,
            schemas: remaining,
          });
        },
      };
    },
  };
}

export function materializeContributedEditorExtension(
  validated: ValidatedPluginEditorExtension,
): MonacoClientExtension | null {
  if (validated.contribution.kind === 'snippet-pack') {
    return createContributedSnippetExtension(validated.qualifiedId, validated.contribution);
  }
  if (validated.contribution.kind === 'schema-catalog') {
    return createContributedSchemaExtension(
      validated.qualifiedId,
      validated.pluginId,
      validated.contribution,
    );
  }
  return null;
}
