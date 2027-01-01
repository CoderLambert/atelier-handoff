/**
 * @file Binds a reviewed binary editor to one host-owned document draft.
 * @implementation Pins the initiating opaque window and nonce, validates every operation and rejects edits against superseded revisions.
 * @updated 2027-01-01T13:00:00+08:00
 */
import { z } from 'zod';
import { getTranslator } from '@/i18n';
import type { AtelierFileViewerRenderProps } from '@shared/plugins/host-sdk-contract';
import { collectThemeCssVars } from '../bridge-host';

const MAX_BYTES = 16 * 1024 * 1024;
const bytes = z.instanceof(ArrayBuffer).refine((value) => value.byteLength <= MAX_BYTES);
const connect = z.strictObject({ kind: z.literal('orca-document-connect'), token: z.string() });
const request = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('edit'), revision: z.number().int().nonnegative(), bytes }),
  z.strictObject({ kind: z.literal('dirty') }),
  z.strictObject({ kind: z.literal('save') }),
  z.strictObject({
    kind: z.literal('export'),
    name: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[^/\\:\x00-\x1f]+\.(png|csv)$/iu),
    mime: z.enum(['image/png', 'text/csv']),
    bytes,
  }),
]);
export type EditorExport = Extract<z.infer<typeof request>, { kind: 'export' }>;

function toBase64(buffer: ArrayBuffer) {
  const data = new Uint8Array(buffer);
  const chunks: string[] = [];
  for (let i = 0; i < data.length; i += 0x6000) {
    chunks.push(String.fromCharCode(...data.subarray(i, i + 0x6000)));
  }
  return btoa(chunks.join(''));
}

export function bindEditorDocument(options: {
  frame: HTMLIFrameElement;
  token: string;
  current: () => AtelierFileViewerRenderProps;
  exportFile?: (request: EditorExport) => Promise<{ status: 'saved' | 'cancelled' }>;
  exportMime?: EditorExport['mime'];
  reportError: (error: string) => void;
}) {
  const { frame, token, current } = options;
  let port: MessagePort | undefined;
  let disposed = false;
  let revision = 0;
  let pendingInput = false;
  let base: string | undefined;
  let readOnly: boolean | undefined;
  let lastObserved: string | undefined;
  const pending = new Set<() => void>();
  function syncDocument() {
    if (!port) return;
    const props = current();
    const data = props.base64Content;
    if (data === undefined) return;
    const same = base === data || lastObserved === data;
    lastObserved = data;
    if (same && readOnly === !props.replaceBinaryDraft) return;
    base = data;
    readOnly = !props.replaceBinaryDraft;
    const raw = atob(data);
    const buffer = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) buffer[i] = raw.charCodeAt(i);
    const binary = buffer.buffer;
    port.postMessage(
      {
        kind: 'document',
        bytes: binary,
        readOnly,
        revision: ++revision,
        fileType: props.fileName.split('.').at(-1)?.toLowerCase(),
        exportable: Boolean(options.exportFile && options.exportMime),
      },
      [binary],
    );
  }
  function syncTheme() {
    if (!port) return;
    const { theme, cssVars } = collectThemeCssVars();
    port.postMessage({
      kind: 'theme',
      theme,
      colors: cssVars,
      locale: document.documentElement.lang,
    });
  }
  async function onRequest(event: MessageEvent<unknown>) {
    const reply = event.ports[0];
    try {
      const result = request.safeParse(event.data);
      if (!result.success) throw new Error(getTranslator('plugins')('editor.invalidRequest'));
      const data = result.data;
      const props = current();
      if (disposed) return;
      if (data.kind === 'save') {
        if (props.replaceBinaryDraft) await props.save?.();
        return;
      }
      if (data.kind === 'dirty') {
        if (props.replaceBinaryDraft) {
          pendingInput = true;
          props.markDirty?.();
        }
        return;
      }
      if (!reply || event.ports.length !== 1) return;
      if (data.kind === 'export') {
        if (
          !options.exportFile ||
          options.exportMime !== data.mime ||
          !data.name.toLowerCase().endsWith(data.mime === 'image/png' ? '.png' : '.csv')
        )
          throw new Error(getTranslator('plugins')('editor.exportUnavailable'));
        const value = await options.exportFile(data);
        if (!disposed) reply.postMessage({ ok: true, value });
        return;
      }
      if (base === undefined || data.revision !== revision || !props.replaceBinaryDraft)
        throw new Error(getTranslator('plugins')('editor.documentChanged'));
      const next = toBase64(data.bytes);
      if (!props.replaceBinaryDraft(base, next))
        throw new Error(getTranslator('plugins')('editor.documentChanged'));
      pendingInput = false;
      base = next;
      revision++;
      reply.postMessage({ ok: true });
    } catch (error) {
      if (!disposed) {
        const message = error instanceof Error ? error.message : String(error);
        reply?.postMessage({ ok: false, error: message });
        options.reportError(message);
      }
    } finally {
      reply?.close();
    }
  }
  function onConnect(event: MessageEvent<unknown>) {
    if (
      disposed ||
      port ||
      event.source !== frame.contentWindow ||
      event.origin !== 'null' ||
      event.ports.length !== 1
    )
      return;
    const hello = connect.safeParse(event.data);
    if (!hello.success || hello.data.token !== token) return;
    port = event.ports[0];
    if (!port) return;
    port.onmessage = onRequest;
    syncTheme();
    syncDocument();
  }
  window.addEventListener('message', onConnect);
  const observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style', 'lang', 'data-theme'],
  });
  async function flush(): Promise<boolean> {
    if (!port || disposed) return false;
    const channel = new MessageChannel();
    const peer = port;
    return new Promise((resolve) => {
      const finish = (success: boolean) => {
        clearTimeout(timer);
        pending.delete(cancel);
        channel.port1.close();
        resolve(success);
      };
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, 60000);
      pending.add(cancel);
      channel.port1.onmessage = (event: MessageEvent<unknown>) => {
        const result = z
          .object({ ok: z.boolean(), error: z.string().optional() })
          .safeParse(event.data);
        if (result.success && result.data.error) options.reportError(result.data.error);
        let success = result.success && result.data.ok;
        if (success && pendingInput && base !== undefined) {
          success = current().replaceBinaryDraft?.(base, base) === true;
          if (success) pendingInput = false;
        }
        finish(success);
      };
      peer.postMessage({ kind: 'flush' }, [channel.port2]);
    });
  }
  return {
    flush,
    syncDocument,
    dispose() {
      disposed = true;
      observer.disconnect();
      window.removeEventListener('message', onConnect);
      port?.close();
      for (const cancel of pending) cancel();
    },
  };
}
