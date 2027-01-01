/**
 * @file Dispatches the narrow method set for a single mounted Orca project frame.
 * @implementation Pins project storage and worker calls to the bound project and confirms each script invocation in the host.
 * @updated 2027-01-01T03:11:25+08:00
 */
import { currentSave, saveLatest } from './draw/save-queue.js';
import { z } from 'zod';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';

import { reviewedCommand } from './sdk/policy-script.js';
import { framePolicy } from './sdk/policy.js';
import { accessStorage } from './sdk/host-storage.js';
const hostRequest = z.strictObject({ method: z.string(), input: z.unknown().optional() });
const lastRun = z.object({
  lastRun: z
    .object({
      key: z.string(),
      terminalId: z.string(),
      status: z.enum(['running', 'stopped', 'exited']),
    })
    .nullable(),
});
const drawing = z.object({ kind: z.literal('text'), text: z.string().min(1).max(262144) });
const scene = z.object({ type: z.literal('excalidraw'), elements: z.array(z.unknown()) });
const blank = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  elements: [],
  appState: {},
  files: {},
});
export interface FileDrawing {
  read(): string;
  readonly readOnly: boolean;
  write(text: string): void;
}
const fileScene = z.object({
  type: z.literal('excalidraw'),
  elements: z.array(z.object({ id: z.string().min(1), type: z.string().min(1) })).optional(),
  files: z.record(z.string(), z.unknown()).optional(),
  appState: z.record(z.string(), z.unknown()).optional(),
});
interface SurfaceServices {
  pluginId: string;
  context: Pick<AtelierHostSDK['context'], 'getActiveProjectId'>;
  storage: Pick<AtelierHostSDK['storage'], 'get' | 'put'>;
  worker: { call(...params: Parameters<AtelierHostSDK['worker']['call']>): Promise<unknown> };
}
export function createDispatcher(
  sdk: SurfaceServices,
  projectId: string,
  confirm: (script: string, command: string, signal?: AbortSignal) => Promise<boolean>,
  file?: FileDrawing,
) {
  const policy = framePolicy(sdk.pluginId);
  const scope = 'project:' + projectId;
  let loaded = false;
  let lastSave: Promise<void> | undefined;
  let disposed = false;
  let started: { key: string; terminalId: string } | undefined;
  const stop = (key: string, terminalId: string) =>
    sdk.worker.call('script.stop', { key, terminalId }, { projectId });
  function assertActive(signal?: AbortSignal) {
    if (disposed) throw new Error('Surface closed');
    if (sdk.context.getActiveProjectId() !== projectId) throw new Error('Inactive project');
    signal?.throwIfAborted();
  }
  async function dispatch(method: string, input: unknown, signal?: AbortSignal) {
    assertActive(signal);
    if (method === 'host.call') {
      if (file) throw new Error('Unavailable host operation');
      const req = hostRequest.parse(input);
      switch (policy.host.get(req.method)) {
        case 'settings':
          z.strictObject({}).parse(req.input ?? {});
          return { settings: policy.settings };
        case 'workspace': {
          const context = await sdk.worker.call(
            req.method,
            z.strictObject({}).parse(req.input ?? {}),
            { projectId },
          );
          assertActive(signal);
          return context;
        }
        case 'storage': {
          const result = await accessStorage(sdk.storage, scope, req.method, req.input);
          assertActive(signal);
          return result;
        }
        default:
          throw new Error('Unavailable host operation');
      }
    }
    const capability = policy.bridge.get(method);
    if (!capability) throw new Error('Unavailable operation');
    if (capability === 'document') {
      if (file) {
        if (method === 'drawing.load') {
          const text = file.read();
          fileScene.parse(JSON.parse(text.trim() ? text : blank));
          loaded = true;
          return { kind: 'text', text, readOnly: file.readOnly };
        }
        if (!loaded) throw new Error('Document unavailable');
        if (method === 'drawing.flush') return null;
        if (method === 'drawing.save' && !file.readOnly) {
          const { text } = z
            .object({ kind: z.literal('text'), text: z.string().max(8 * 1024 * 1024) })
            .parse(input);
          fileScene.parse(JSON.parse(text));
          file.write(text);
          return null;
        }
        throw new Error('Document is read-only');
      }
      if (method === 'drawing.load') {
        await currentSave(scope);
        assertActive(signal);
        const item = await sdk.storage.get('drawing', scope);
        assertActive(signal);
        const text = item ? z.string().parse(item.value) : blank;
        scene.parse(JSON.parse(text));
        loaded = true;
        return { kind: 'text', text };
      }
      if (method === 'drawing.save' && loaded) {
        const { text } = drawing.parse(input);
        scene.parse(JSON.parse(text));
        lastSave = saveLatest(scope, () => sdk.storage.put('drawing', text, scope));
        void lastSave.catch(() => {});
        return null;
      }
      if (method === 'drawing.flush' && loaded) {
        await lastSave;
        return null;
      }
      throw new Error('Document unavailable');
    }
    if (method === 'script.run') {
      const { script, expectedCommand } = reviewedCommand.parse(input);
      if (
        !(await confirm(script, expectedCommand, signal)) ||
        disposed ||
        sdk.context.getActiveProjectId() !== projectId
      )
        throw new Error('Cancelled / 已取消');
      assertActive(signal);
      const result = await sdk.worker.call(method, input, { projectId });
      const { lastRun: run } = lastRun.parse(result);
      if (run?.status === 'running') {
        if (disposed || signal?.aborted || sdk.context.getActiveProjectId() !== projectId)
          await stop(run.key, run.terminalId);
        else started = { key: run.key, terminalId: run.terminalId };
      }
      return result;
    }
    const result = await sdk.worker.call(method, input, { projectId });
    assertActive(signal);
    if (started) {
      const observed = lastRun.safeParse(result);
      if (
        observed.success &&
        observed.data.lastRun?.terminalId === started.terminalId &&
        observed.data.lastRun.status !== 'running'
      )
        started = undefined;
    }
    return result;
  }
  return {
    dispatch,
    dispose() {
      disposed = true;
      if (started) void stop(started.key, started.terminalId).catch(() => {});
      started = undefined;
    },
  };
}
