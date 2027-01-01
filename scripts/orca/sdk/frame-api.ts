/**
 * @file Exposes the common Orca panel API for all maintained samples.
 * @implementation Binds capability-checked host calls, explicit adapter requests and disposable event subscriptions to one frame lifetime.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { bounded, frameError, type FrameCallOptions } from './frame-call.js';
import { createEvents } from './frame-events.js';
import type { FrameEnvironment } from './frame-environment.js';

export type AdapterRequest = (
  name: string,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;
export interface FrameAdapter {
  request?: AdapterRequest;
  document?: object;
  dispose?(): void;
  environmentChanged?(environment: FrameEnvironment): void;
  storage?: { prefix?: string; initial?: (locale: string) => Record<string, string> };
}
export function createFrameApi(adapter: FrameAdapter, call: AdapterRequest) {
  const events = createEvents();
  const pluginEvents = createEvents();
  const lifetime = new AbortController();
  let env: FrameEnvironment | undefined;
  const has = (name: string) => !lifetime.signal.aborted && (env?.methods.includes(name) ?? false);
  const unsupported = (name: string) =>
    frameError('not_permitted', 'Unsupported Orca method: ' + name);
  const api = Object.freeze({
    api: Object.freeze({ major: 1, minor: 11 }),
    get locale() {
      return env?.locale ?? 'en';
    },
    host: Object.freeze({
      has,
      call: (name: string, input: unknown = {}, options: FrameCallOptions = {}) =>
        bounded(lifetime.signal, options, async (signal) => {
          if (!has(name)) throw unsupported(name);
          return call('host.call', { method: name, input }, signal);
        }),
    }),
    on: (name: string, listener: (v: unknown) => void) => {
      if (name === 'workspace.changed') {
        if (!has('workspace.readContext')) throw unsupported(name);
        return events.on(name, listener, () => ({ context: env?.context ?? null }));
      }
      return events.on(name, listener);
    },
    settings: Object.freeze({
      onDidChange: (listener: (v: unknown) => void) => events.on('settings.changed', listener),
    }),
    ...(adapter.request
      ? {
          plugin: Object.freeze({
            request: (name: string, input?: unknown, options: FrameCallOptions = {}) =>
              bounded(lifetime.signal, options, async (signal) => {
                if (!adapter.request) throw unsupported(name);
                return adapter.request(name, input, signal);
              }),
            on: pluginEvents.on,
          }),
        }
      : {}),
    ...(adapter.document ? { document: Object.freeze(adapter.document) } : {}),
  });
  return {
    api,
    emitPlugin: pluginEvents.emit,
    update(next: FrameEnvironment) {
      if (lifetime.signal.aborted) return;
      const previous = env;
      env = next;
      adapter.environmentChanged?.(next);
      if (!previous) return;
      if (previous.locale !== next.locale) events.emit('locale', { locale: next.locale });
      if (
        previous.theme !== next.theme ||
        JSON.stringify(previous.colors) !== JSON.stringify(next.colors)
      )
        events.emit('theme', { colorScheme: next.theme, variables: next.colors });
      if (
        has('workspace.readContext') &&
        JSON.stringify(previous.context) !== JSON.stringify(next.context)
      )
        events.emit('workspace.changed', { context: next.context ?? null });
      for (const key of new Set([
        ...Object.keys(previous.settings ?? {}),
        ...Object.keys(next.settings ?? {}),
      ])) {
        if (JSON.stringify(previous.settings?.[key]) !== JSON.stringify(next.settings?.[key]))
          events.emit('settings.changed', { key, value: next.settings?.[key] });
      }
    },
    dispose() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      events.dispose();
      pluginEvents.dispose();
      adapter.dispose?.();
    },
  };
}
