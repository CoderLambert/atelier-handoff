/**
 * @file Installs the Orca frame SDK before a pinned upstream UI starts.
 * @implementation Negotiates a one-use port, validates host environment updates and closes ports, subscriptions and pending calls on teardown.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { z } from 'zod';
import { createFrameApi, type FrameAdapter } from './sdk/frame-api.js';
import { bounded, frameError, deadlineFor } from './sdk/frame-call.js';
import { frameEnvironment, type FrameEnvironment } from './sdk/frame-environment.js';
import { createFrameStorage } from './sdk/frame-storage.js';

const response = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
interface FrameServices {
  call(method: string, input?: unknown, signal?: AbortSignal): Promise<unknown>;
  emit(name: string, payload: unknown): void;
  signal: AbortSignal;
}

export function installFrame(create: (services: FrameServices) => FrameAdapter) {
  const lifetime = new AbortController();
  const channel = new MessageChannel();
  const call = (method: string, input?: unknown, signal?: AbortSignal) =>
    bounded(
      lifetime.signal,
      { signal },
      (pending) =>
        new Promise<unknown>((resolve, reject) => {
          const reply = new MessageChannel();
          const abort = () => {
            reply.port1.postMessage({ cancel: true });
            reply.port1.close();
          };
          pending.addEventListener('abort', abort, { once: true });
          const release = () => {
            pending.removeEventListener('abort', abort);
            reply.port1.close();
          };
          reply.port1.onmessage = (event: MessageEvent<unknown>) => {
            release();
            const result = response.safeParse(event.data);
            if (!result.success) reject(frameError('invalid_response', 'Invalid Atelier response'));
            else if (result.data.ok) resolve(result.data.value);
            else reject(frameError('action_failed', result.data.error));
          };
          try {
            channel.port1.postMessage({ method, input, deadline: deadlineFor(pending) }, [
              reply.port2,
            ]);
          } catch (error) {
            release();
            reply.port2.close();
            reject(error);
          }
        }),
    );
  const adapter = create({
    call,
    signal: lifetime.signal,
    emit: (name, payload) => runtime.emitPlugin(name, payload),
  });
  const runtime = createFrameApi(adapter, call);
  const previousStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');
  let initialized = false;
  function accept(environment: FrameEnvironment) {
    if (!initialized) {
      initialized = true;
      Object.defineProperty(window, 'localStorage', {
        value: createFrameStorage(
          adapter.storage?.prefix,
          adapter.storage?.initial?.(environment.locale),
        ),
        configurable: true,
      });
      Object.defineProperty(window, 'orca', { value: runtime.api, configurable: true });
    }
    for (const [key, value] of Object.entries(environment.colors))
      document.documentElement.style.setProperty('--orca-' + key, value);
    document.documentElement.classList.toggle('dark', environment.theme === 'dark');
    document.documentElement.style.colorScheme = environment.theme;
    document.documentElement.lang = environment.locale;
    runtime.update(environment);
  }
  function dispose() {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    runtime.dispose();
    channel.port1.close();
    if (initialized) {
      Reflect.deleteProperty(window, 'orca');
      if (previousStorage) Object.defineProperty(window, 'localStorage', previousStorage);
      else Reflect.deleteProperty(window, 'localStorage');
    }
  }
  window.addEventListener('pagehide', dispose, { once: true, signal: lifetime.signal });
  async function start() {
    const connected = bounded(
      lifetime.signal,
      { timeoutMs: 12000 },
      () =>
        new Promise<void>((resolve) => {
          channel.port1.onmessage = (event: MessageEvent<unknown>) => {
            if (event.data === 'disconnect') {
              dispose();
              return;
            }
            const data = frameEnvironment.safeParse(event.data);
            if (data.success) {
              accept(data.data);
              resolve();
            }
          };
        }),
    );
    window.parent.postMessage(
      { kind: 'atelier-orca-connect', token: location.hash.slice(1) },
      '*',
      [channel.port2],
    );
    await connected;
    if (document.readyState === 'loading')
      await new Promise<void>((resolve) =>
        document.addEventListener('DOMContentLoaded', () => resolve(), {
          once: true,
          signal: lifetime.signal,
        }),
      );
    if (lifetime.signal.aborted) return;
    const path = document.querySelector('script[data-orca-entry]')?.getAttribute('data-orca-entry');
    if (!path) throw new Error('Missing Orca panel entry');
    const module = document.createElement('script');
    module.type = 'module';
    module.src = path;
    document.head.append(module);
  }
  void start().catch((error: unknown) => {
    if (lifetime.signal.aborted) return;
    dispose();
    const alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    alert.textContent =
      (navigator.language.startsWith('zh') ? '工作台连接失败 · ' : 'Atelier connection failed · ') +
      String(error);
    (document.body ?? document.documentElement).append(alert);
  });
  return dispose;
}
