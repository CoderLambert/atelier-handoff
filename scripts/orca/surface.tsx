/**
 * @file Mounts the three explicitly supported Orca surfaces.
 * @implementation Binds an opaque iframe to a single source window, origin, project and one-use channel token.
 * @updated 2027-01-01T03:11:25+08:00
 */
import { useEffect, useRef, useState } from 'react';
import type {
  AtelierHostSDK,
  AtelierFileViewerRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { z } from 'zod';
import { bindDeadline } from './sdk/frame-call.js';
import { handshakeFor } from './sdk/frame-handshake.js';
import { hostMethodsFor } from './sdk/policy.js';
import { workspaceContext, type FrameEnvironment } from './sdk/frame-environment.js';
import { useScriptConsent } from './script-consent.js';
import { createDispatcher, type FileDrawing } from './host-rpc.js';

const connect = z.object({ kind: z.literal('atelier-orca-connect'), token: z.string() });
const request = z.object({
  method: z.string().max(64),
  input: z.unknown(),
  deadline: z.number().finite(),
});
declare const ORCA_TITLE: string;
declare const ORCA_TITLE_ZH: string;

function Surface({
  sdk,
  projectId,
  file,
}: {
  sdk: AtelierHostSDK;
  projectId: string;
  file?: FileDrawing;
}) {
  const { confirm, content } = useScriptConsent(sdk);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const path = new URL(import.meta.url).pathname;
    const version = path.match(/\/trusted-assets\/(local-[a-f0-9]{16})\//u)?.[1];
    if (!version) throw new Error('Missing approved package digest');
    const token = crypto.randomUUID();
    const { dispatch, dispose } = createDispatcher(sdk, projectId, confirm, file);
    let port: MessagePort | undefined;
    let active = true;
    const methods = hostMethodsFor(sdk.pluginId);
    const pending = new Set<AbortController>();
    let environmentReady = false;
    let context: FrameEnvironment['context'];
    let contextRevision = 0;
    let lastTerminal = '';
    const terminalState = z.object({
      lastRun: z.object({ terminalId: z.string(), status: z.string() }).nullable(),
    });
    async function refreshContext() {
      if (!methods.includes('workspace.readContext')) return;
      const revision = ++contextRevision;
      const focused = sdk.context.getActiveProjectId() === projectId;
      const next = focused
        ? await dispatch('host.call', { method: 'workspace.readContext', input: {} })
            .then((value) => workspaceContext.parse(value))
            .catch(() => null)
        : null;
      if (active && revision === contextRevision) {
        context = next;
        sync();
      }
    }
    function sync() {
      if (!environmentReady || !active) return;
      const root = document.documentElement;
      const style = getComputedStyle(root);
      const keys = [
        'background',
        'foreground',
        'accent',
        'accent-foreground',
        'muted',
        'muted-foreground',
        'primary',
        'primary-foreground',
        'popover',
        'popover-foreground',
        'border',
        'input',
        'ring',
        'destructive',
      ];
      const colors = Object.fromEntries(
        keys.map((key) => [key, style.getPropertyValue('--ui-' + key)]).filter((entry) => entry[1]),
      );
      port?.postMessage({
        ...handshakeFor(sdk.pluginId, {
          colors,
          context,
          locale: root.lang || navigator.language,
          theme:
            root.classList.contains('dark') || style.colorScheme.includes('dark')
              ? 'dark'
              : 'light',
        }),
        ...(file ? { methods: [] } : {}),
      });
    }
    function onConnect(event: MessageEvent<unknown>) {
      const hello = connect.safeParse(event.data);
      if (
        port ||
        event.origin !== 'null' ||
        event.source !== el?.contentWindow ||
        !hello.success ||
        hello.data.token !== token ||
        event.ports.length !== 1
      )
        return;
      port = event.ports[0];
      if (!port) return;
      port.onmessage = async (message: MessageEvent<unknown>) => {
        const reply = message.ports[0];
        if (!reply) return;
        const controller = new AbortController();
        let timeout: number | undefined;
        pending.add(controller);
        reply.onmessage = (event: MessageEvent<unknown>) => {
          if (z.object({ cancel: z.literal(true) }).safeParse(event.data).success)
            controller.abort();
        };
        try {
          if (pending.size > 16) throw new Error('Too many requests');
          const { method, input, deadline: requested } = request.parse(message.data);
          const remaining = Math.min(120000, requested - Date.now());
          if (remaining <= 0) throw new Error('Request expired');
          bindDeadline(controller.signal, Date.now() + remaining);
          timeout = window.setTimeout(() => controller.abort(), remaining);
          const value = await dispatch(method, input, controller.signal);
          if (['runner.state', 'script.run', 'script.stop'].includes(method)) {
            const run = terminalState.safeParse(value);
            const terminal =
              run.success && run.data.lastRun?.status === 'running'
                ? run.data.lastRun.terminalId
                : '';
            if (lastTerminal !== terminal) {
              lastTerminal = terminal;
              void refreshContext();
            }
          }
          if (active) reply.postMessage({ ok: true, value });
        } catch (error) {
          if (active)
            reply.postMessage({
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
        } finally {
          window.clearTimeout(timeout);
          pending.delete(controller);
          reply.close();
        }
      };
      void refreshContext().finally(() => {
        environmentReady = true;
        sync();
      });
    }
    const unsubscribe = sdk.context.onActiveProjectChange(() => {
      void refreshContext();
    });
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'lang'],
    });
    window.addEventListener('message', onConnect);
    el.src =
      '/plugin-assets/' +
      encodeURIComponent(sdk.pluginId) +
      '/' +
      version +
      '/orca/@' +
      encodeURIComponent(projectId) +
      '/index.html#' +
      token;
    return () => {
      active = false;
      unsubscribe();
      for (const controller of pending) controller.abort();
      port?.postMessage('disconnect');
      dispose();
      window.removeEventListener('message', onConnect);
      observer.disconnect();
      port?.close();
    };
  }, [sdk, projectId, confirm, file]);
  return (
    <>
      <iframe
        ref={frame}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title={ORCA_TITLE}
        style={{ display: 'block', width: '100%', height: '100%', border: 0 }}
      />
      {content}
    </>
  );
}
function bindDrawing(text: string, replace?: AtelierFileViewerRenderProps['replaceDraft']) {
  let current = text;
  return {
    read: () => current,
    readOnly: !replace,
    write(next: string) {
      if (!replace?.(current, next)) throw new Error('Document changed / 文档已变更');
      current = next;
    },
  };
}
function FileViewer({
  sdk,
  projectId,
  content,
  replaceDraft,
}: {
  sdk: AtelierHostSDK;
  projectId: string;
  content: string;
  replaceDraft?: AtelierFileViewerRenderProps['replaceDraft'];
}) {
  const [binding, setBinding] = useState(() => ({
    observed: content,
    replaceDraft,
    file: bindDrawing(content, replaceDraft),
  }));
  if (binding.observed !== content || binding.replaceDraft !== replaceDraft) {
    const file =
      binding.replaceDraft === replaceDraft && binding.file.read() === content
        ? binding.file
        : bindDrawing(content, replaceDraft);
    setBinding({ observed: content, replaceDraft, file });
  }
  return <Surface sdk={sdk} projectId={projectId} file={binding.file} />;
}
export function activate(sdk: AtelierHostSDK) {
  const removeViewer =
    sdk.pluginId === 'orca.excalidraw'
      ? sdk.ui.registerFileViewer?.({
          id: 'orca.excalidraw.editor',
          label: 'Excalidraw',
          editableText: true,
          match: (path) => /\.excalidraw(?:\.json)?$/iu.test(path),
          render: ({ projectId, filePath, content, replaceDraft }) =>
            projectId && content !== undefined ? (
              <FileViewer
                key={JSON.stringify([projectId, filePath])}
                sdk={sdk}
                projectId={projectId}
                content={content}
                replaceDraft={replaceDraft}
              />
            ) : null,
        })
      : undefined;
  const removeSurface = sdk.ui.registerSurface({
    id: 'panel',
    title: ORCA_TITLE,
    singleton: true,
    render: ({ projectId }: PluginSurfaceRenderProps) =>
      projectId ? <Surface key={projectId} sdk={sdk} projectId={projectId} /> : null,
  });
  const removeCommand = sdk.ui.registerCommand({
    id: 'open',
    title: 'Open ' + ORCA_TITLE,
    titleZh: '打开' + ORCA_TITLE_ZH,
    run: () => sdk.ui.openSurface({ surfaceId: 'panel', title: ORCA_TITLE }),
  });
  return () => {
    removeViewer?.();
    removeCommand();
    removeSurface();
  };
}
