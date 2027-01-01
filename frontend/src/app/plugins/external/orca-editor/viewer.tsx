/**
 * @file Mounts a reviewed Orca custom editor for a single Code Explorer tab.
 * @implementation Keeps the opaque iframe stable across draft changes, detaches old ports on replacement and requires a host click for exports.
 * @updated 2027-01-01T13:00:00+08:00
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { AtelierFileViewerRenderProps } from '@shared/plugins/host-sdk-contract';
import { bindEditorDocument, type EditorExport } from './document-port';

type SaveResult = { status: 'saved' | 'cancelled' };
type PickerWindow = Window & {
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
};

export function OrcaDocumentViewer({
  assetUrl,
  title,
  file,
  exportMime,
}: {
  assetUrl: string;
  title: string;
  file: AtelierFileViewerRenderProps;
  exportMime?: EditorExport['mime'];
}) {
  const { t } = useUiTranslation('extensions');
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(file);
  const binding = useRef<ReturnType<typeof bindEditorDocument> | undefined>(undefined);
  const [error, setError] = useState('');
  const [exportRequest, setExportRequest] = useState<EditorExport>();
  const exportResult = useRef<((result: SaveResult) => void) | undefined>(undefined);
  useLayoutEffect(() => {
    latest.current = file;
    binding.current?.syncDocument();
  }, [file]);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const token = crypto.randomUUID();
    const active = bindEditorDocument({
      frame: element,
      token,
      current: () => latest.current,
      exportMime,
      reportError: setError,
      exportFile: (window as PickerWindow).showSaveFilePicker
        ? (request) =>
            new Promise((resolve) => {
              exportResult.current?.({ status: 'cancelled' });
              exportResult.current = resolve;
              setExportRequest(request);
            })
        : undefined,
    });
    binding.current = active;
    element.src = assetUrl + '#' + token;
    return () => {
      active.dispose();
      binding.current = undefined;
      exportResult.current?.({ status: 'cancelled' });
      exportResult.current = undefined;
    };
  }, [assetUrl, exportMime]);
  const registerFlush = file.registerFlush;
  useEffect(
    () => registerFlush?.(() => binding.current?.flush() ?? Promise.resolve(false)),
    [registerFlush],
  );
  const finishExport = (status: SaveResult['status']) => {
    setExportRequest(undefined);
    exportResult.current?.({ status });
    exportResult.current = undefined;
  };
  async function saveExport(request: EditorExport) {
    const resolve = exportResult.current;
    try {
      const handle = await (window as PickerWindow).showSaveFilePicker?.({
        suggestedName: request.name,
      });
      if (!handle || !resolve || resolve !== exportResult.current) return;
      const writer = await handle.createWritable();
      if (resolve !== exportResult.current) {
        await writer.abort();
        return;
      }
      await writer.write(request.bytes);
      await writer.close();
      finishExport('saved');
    } catch (reason) {
      if (resolve !== exportResult.current) return;
      if (!(reason instanceof DOMException && reason.name === 'AbortError'))
        setError(String(reason));
      finishExport('cancelled');
    }
  }
  return (
    <div className="relative flex h-full min-h-0 w-full flex-col">
      {error && (
        <div role="alert" className="text-destructive px-2 text-sm">
          {error}
        </div>
      )}
      {exportRequest && (
        <div role="group" className="flex items-center gap-2 px-2 py-1 text-sm">
          <span>{exportRequest.name}</span>
          <Button size="sm" onClick={() => void saveExport(exportRequest)}>
            {t('common.save')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => finishExport('cancelled')}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
      <iframe
        ref={frame}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title={title}
        className="h-full min-h-0 w-full flex-1 border-0"
      />
    </div>
  );
}
