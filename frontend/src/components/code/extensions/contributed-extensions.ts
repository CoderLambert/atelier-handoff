/**
 * @file 将校验通过的外部插件静态贡献（snippet-pack / offline schema-catalog）包装为可热插拔的 MonacoClientExtension。
 * @implementation 零脚本执行：snippet-pack 复用通用 snippet-pack 引擎注册富文档 CompletionItemProvider，schema-catalog 注入 monaco.json.jsonDefaults 并在停用时仅清理自身 URI。
 * @updated 2026-12-29T21:18:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type {
  PluginSchemaCatalogContribution,
  PluginSnippetPackContribution,
  ValidatedPluginEditorExtension,
} from '@shared/editor-extensions';
import { createSnippetPackExtension } from './snippet-pack';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from './types';

export function createContributedSnippetExtension(
  qualifiedId: string,
  contribution: PluginSnippetPackContribution,
): MonacoClientExtension {
  return createSnippetPackExtension(qualifiedId, contribution);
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
