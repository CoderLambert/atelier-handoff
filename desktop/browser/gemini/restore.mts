/**
 * @file 在 Gemini 原线程后台恢复时有界等待可核对的历史。
 * @implementation 在导航后的同一视图挂载中取样，页面离开、弹窗、接管或超时立即释放等待。
 * @updated 2027-01-01T21:19:03+08:00
 */
import type { Event, WebContents, WebContentsDidStartNavigationEventParams } from 'electron';
import { geminiWebOrigin, type GeminiObservation } from '#shared/desktop/gemini-observation.js';
import { tryParseUrl } from '#shared/security/url-guard.js';
import { sleepAbortable } from '#shared/utils/async.js';
import type { CdpCommandSender } from '#desktop/browser/cdp-driver/ax-find.mjs';
import { readGeminiPage, releaseGeminiObjects } from './observation.mjs';

export const geminiRestoreBudgetMs = 12_000;
const sampleIntervalMs = 250;
const stableDurationMs = 750;
const objectGroup = 'atelier-gemini-restore';

export function isGeminiRestoreThread(rawUrl: string): boolean {
  const url = tryParseUrl(rawUrl);
  return Boolean(
    url?.protocol === 'https:' &&
    url.origin === geminiWebOrigin &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    /^\/(?:u\/\d+\/)?app\/[a-z0-9_-]{4,}$/i.test(url.pathname),
  );
}

export async function warmGeminiRestore(options: {
  wc: Pick<WebContents, 'debugger' | 'getURL' | 'isDestroyed' | 'on' | 'removeListener'>;
  url: string;
  deadline: number;
  signal: AbortSignal;
  dialogOpened: Promise<unknown>;
  send: CdpCommandSender;
  ensureCdp: (send: CdpCommandSender) => Promise<void>;
  assertOwned: () => void;
}): Promise<void> {
  const { wc, url, deadline, signal, dialogOpened, assertOwned } = options;
  const getUrl = () => wc.getURL();
  const canObserve = () => !wc.isDestroyed() && getUrl() === url;
  const remaining = deadline - performance.now();
  if (remaining <= 0 || signal.aborted || !canObserve()) return;
  const wasAttached = wc.debugger.isAttached();

  const stop = new AbortController();
  const scoped = AbortSignal.any([signal, stop.signal]);
  const cancel = () => stop.abort();
  const onNavigate = (event: Event<WebContentsDidStartNavigationEventParams>) => {
    if (event.isMainFrame) cancel();
  };
  const stopped = new Promise<void>((resolve) => {
    scoped.addEventListener('abort', () => resolve(), { once: true });
  });
  let nativePending = false;
  let retainedObjects = false;
  let dialogSeen = false;
  const send: CdpCommandSender = async (name, params) => {
    scoped.throwIfAborted();
    assertOwned();
    if (!canObserve()) throw new Error('Gemini restore page changed.');
    if (name === 'Runtime.evaluate') retainedObjects = true;
    const pending = options.send(name, params);
    nativePending = true;
    const clearPending = () => {
      nativePending = false;
    };
    void pending.then(clearPending, clearPending);
    const result = await Promise.race([pending, stopped]);
    scoped.throwIfAborted();
    if (name === 'Runtime.releaseObjectGroup') retainedObjects = false;
    return result;
  };

  const timer = setTimeout(cancel, remaining);
  void dialogOpened.then(() => {
    dialogSeen = true;
    cancel();
  });
  wc.on('did-start-navigation', onNavigate);
  wc.on('destroyed', cancel);
  wc.on('render-process-gone', cancel);
  try {
    await options.ensureCdp(send);
    let previous: GeminiObservation | undefined;
    let stableSince = 0;
    while (!scoped.aborted && performance.now() < deadline && canObserve()) {
      const { observation } = await readGeminiPage({ send, getUrl, objectGroup }, []);
      if (observation.blocked !== 'none' || observation.inputText !== '') return;
      if (!isReadable(observation)) {
        previous = undefined;
      } else if (!previous || !sameHistory(previous, observation)) {
        previous = observation;
        stableSince = performance.now();
      } else if (performance.now() - stableSince >= stableDurationMs) {
        return;
      }
      await sleepAbortable(sampleIntervalMs, scoped);
    }
  } catch {
    // Prewarming is best-effort. The caller keeps the successful navigation and its tab ID.
  } finally {
    clearTimeout(timer);
    wc.removeListener('did-start-navigation', onNavigate);
    wc.removeListener('destroyed', cancel);
    wc.removeListener('render-process-gone', cancel);
    if (!wc.isDestroyed() && wc.debugger.isAttached()) {
      if (retainedObjects) {
        void releaseGeminiObjects(
          async (name, params) => wc.debugger.sendCommand(name, params),
          objectGroup,
        );
      }
      if (!wasAttached && scoped.aborted && nativePending && (!dialogSeen || signal.aborted)) {
        try {
          wc.debugger.detach();
        } catch {
          // The target may already have detached during cancellation.
        }
      }
    }
    cancel();
  }
}

function isReadable(observation: GeminiObservation): boolean {
  return (
    observation.mode === 'task' &&
    observation.inputReady &&
    !observation.generating &&
    observation.userCount > 0 &&
    observation.replyCount > 0 &&
    Boolean(observation.lastUserText && observation.lastReplyText)
  );
}

function sameHistory(previous: GeminiObservation, current: GeminiObservation): boolean {
  return (
    previous.userCount === current.userCount &&
    previous.replyCount === current.replyCount &&
    previous.lastUserText === current.lastUserText &&
    previous.lastReplyText === current.lastReplyText
  );
}
