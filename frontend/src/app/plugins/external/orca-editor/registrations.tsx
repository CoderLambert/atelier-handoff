/**
 * @file Registers installed and enabled reviewed Orca editors with Code Explorer.
 * @implementation Uses pinned package metadata for extension and write authority, and scopes each rendered frame to its project, file and installation.
 * @updated 2027-01-01T13:00:00+08:00
 */
import { reviewedOrcaEditor } from '@shared/plugins/orca-editors';
import type { ResolvedWorkbenchPlugin } from '@/app/plugins/types';
import { hostFileViewerRegistry } from '@/app/plugins/host-sdk/file-viewer-registry';
import { resolveExternalPluginAssetUrl } from '../bridge-host';
import { OrcaDocumentViewer } from './viewer';

export function syncOrcaEditorViewers(
  plugins: readonly ResolvedWorkbenchPlugin[],
  projectId: string | null,
) {
  const disposers: Array<() => void> = [];
  for (const plugin of plugins) {
    if (!projectId || !plugin.enabled || !plugin.installed) continue;
    const editor = reviewedOrcaEditor(plugin.installed);
    if (!editor) continue;
    const assetUrl = resolveExternalPluginAssetUrl(plugin.installed);
    const exportMime =
      editor.kind === 'sqlite-browser'
        ? 'text/csv'
        : editor.kind === 'image-markup'
          ? 'image/png'
          : undefined;
    disposers.push(
      hostFileViewerRegistry.register(
        plugin.installed.id,
        {
          id: editor.pluginId,
          label: editor.name,
          extensions: editor.extensions,
          binary: editor.readOnly ? 'readonly' : 'editable',
          render: (file) =>
            file.projectId === projectId && file.base64Content !== undefined ? (
              <OrcaDocumentViewer
                key={JSON.stringify([assetUrl, projectId, file.filePath])}
                file={file}
                assetUrl={assetUrl}
                title={editor.name}
                exportMime={exportMime}
              />
            ) : null,
        },
        !editor.readOnly,
      ),
    );
  }
  return () => {
    for (const dispose of disposers) dispose();
  };
}
