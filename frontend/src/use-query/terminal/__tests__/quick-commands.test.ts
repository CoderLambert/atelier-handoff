/**
 * @file 验证终端快捷命令 query hooks 的单次 JSON 序列化、跨项目前缀缓存失效与 api() body 类型防呆。
 * @implementation 使用 happy-dom 挂载真实 React hooks 与 QueryClient，通过拦截 fetch 校验请求体可被服务端共享 Zod Schema 直接解析，并验证全局/内置变更触发 ['terminal', 'quick-commands'] 前缀失效。
 * @updated 2027-01-01T17:45:00+08:00
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { createElement, act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { z } from 'zod';
import {
  quickCommandMigrateRequestSchema,
  quickCommandPrepareRunRequestSchema,
  quickCommandUpsertRequestSchema,
} from '@shared/terminal/quick-commands';
import { api, apiAudio } from '@/api/client';
import { terminalKeys } from '../keys';
import { useDeleteQuickCommand } from '../use-delete-quick-command';
import { useMigrateQuickCommands } from '../use-migrate-quick-commands';
import { usePrepareQuickCommandRun } from '../use-prepare-quick-command-run';
import { useRestoreBuiltinQuickCommands } from '../use-restore-builtin-quick-commands';
import { useUpsertQuickCommand } from '../use-upsert-quick-command';

const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '22222222-2222-4222-8222-222222222222';
const LEGACY_STORAGE_KEY = 'atelier.terminal-quick-commands.v1';
const LEGACY_MIGRATED_KEY = 'atelier.terminal-quick-commands.migrated.v1';

interface CapturedRequest {
  url: string;
  method: string;
  body: BodyInit | null | undefined;
}

let happyWindow: Window | null = null;
let originalFetch: typeof globalThis.fetch;
let originalWindow: typeof globalThis.window | undefined;
let originalDocument: typeof globalThis.document | undefined;
let originalLocalStorage: typeof globalThis.localStorage | undefined;
let originalActFlag: unknown;
let mountedRoots: Root[] = [];
let activeClients: QueryClient[] = [];

function createJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readWireBody(body: BodyInit | null | undefined): string {
  assert.equal(typeof body, 'string', 'expected JSON wire body string');
  if (typeof body !== 'string') {
    throw new TypeError('expected JSON wire body string');
  }
  return body;
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function seedQuickCommandCaches(client: QueryClient): void {
  const emptyList = {
    commands: [],
    projectCommandsDir: null,
    globalCommandsDir: '/tmp/global-quick-commands',
  };
  client.setQueryData(terminalKeys.quickCommands(PROJECT_A), emptyList);
  client.setQueryData(terminalKeys.quickCommands(PROJECT_B), emptyList);
  client.setQueryData(terminalKeys.quickCommands(null), emptyList);
}

async function mountWithQueryClient(client: QueryClient, element: ReactNode): Promise<void> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, element));
  });
}

function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  activeClients.push(client);
  return client;
}

beforeEach(() => {
  originalFetch = globalThis.fetch;
  originalWindow = globalThis.window;
  originalDocument = globalThis.document;
  originalLocalStorage = globalThis.localStorage;
  originalActFlag = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');

  happyWindow = new Window({ url: 'http://localhost/' });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: happyWindow,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: happyWindow.document,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: happyWindow.localStorage,
  });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  mountedRoots = [];
  activeClients = [];
});

afterEach(async () => {
  // Drain any pending @tanstack/query-core notifyManager setTimeout(0) callbacks before tearing down window
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
  for (const root of mountedRoots) {
    await act(async () => {
      root.unmount();
    });
  }
  for (const client of activeClients) {
    client.clear();
  }
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
  mountedRoots = [];
  activeClients = [];
  if (happyWindow) {
    await happyWindow.happyDOM.close();
    happyWindow = null;
  }
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, 'window');
  } else {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
  }
  if (originalDocument === undefined) {
    Reflect.deleteProperty(globalThis, 'document');
  } else {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: originalDocument,
    });
  }
  if (originalLocalStorage === undefined) {
    Reflect.deleteProperty(globalThis, 'localStorage');
  } else {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: originalLocalStorage,
    });
  }
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', originalActFlag);
});

describe('terminal quick-commands query hooks', () => {
  test('useUpsertQuickCommand serializes body once for Zod route parsing and invalidates prefix for global scope', async () => {
    const requests: CapturedRequest[] = [];
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      requests.push({ url, method, body: init?.body });
      if (url === '/api/bootstrap') {
        return createJsonResponse({ csrfToken: 'test-csrf-token' });
      }
      if (url === '/api/terminals/quick-commands' && method === 'POST') {
        const wireBody = readWireBody(init?.body);
        const parsed = quickCommandUpsertRequestSchema.parse(JSON.parse(wireBody));
        return createJsonResponse({
          id: parsed.id ?? 'custom-1',
          label: parsed.label,
          scope: parsed.scope,
          kind: parsed.kind,
          command: parsed.command,
        });
      }
      return createJsonResponse({ error: { message: 'unexpected route' } }, 404);
    };

    const client = createQueryClient();
    seedQuickCommandCaches(client);

    let trigger: ReturnType<typeof useUpsertQuickCommand>['mutateAsync'] | undefined;
    function Harness() {
      const mutation = useUpsertQuickCommand(PROJECT_A);
      trigger = mutation.mutateAsync;
      return null;
    }

    await mountWithQueryClient(client, createElement(Harness));
    assert.ok(trigger);

    // 1) Project-scoped upsert: only PROJECT_A cache should be invalidated
    await act(async () => {
      await trigger?.({
        scope: 'project',
        label: 'Run tests',
        kind: 'command',
        command: 'npm test',
      });
    });

    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated, false);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(null))?.isInvalidated, false);

    // Re-seed clean state and test global-scoped upsert: all quick-commands caches must invalidate
    seedQuickCommandCaches(client);
    await act(async () => {
      await trigger?.({
        scope: 'global',
        label: 'Git status',
        kind: 'command',
        command: 'git status',
      });
    });

    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(null))?.isInvalidated, true);

    const postRequests = requests.filter(
      (req) => req.url === '/api/terminals/quick-commands' && req.method === 'POST',
    );
    assert.equal(postRequests.length, 2);
  });

  test('usePrepareQuickCommandRun serializes body once so server Zod schema parses it cleanly', async () => {
    const requests: CapturedRequest[] = [];
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      requests.push({ url, method, body: init?.body });
      if (url === '/api/bootstrap') {
        return createJsonResponse({ csrfToken: 'test-csrf-token' });
      }
      if (url === '/api/terminals/quick-commands/prepare-run' && method === 'POST') {
        const wireBody = readWireBody(init?.body);
        const parsed = quickCommandPrepareRunRequestSchema.parse(JSON.parse(wireBody));
        assert.equal(parsed.projectId, PROJECT_A);
        return createJsonResponse({
          id: parsed.id,
          label: 'Deploy',
          scope: 'project',
          kind: 'command',
          commandLine: 'echo ok',
          preview: 'echo ok',
          requiresConfirm: false,
        });
      }
      return createJsonResponse({ error: { message: 'unexpected route' } }, 404);
    };

    const client = createQueryClient();
    let trigger: ReturnType<typeof usePrepareQuickCommandRun>['mutateAsync'] | undefined;
    function Harness() {
      const mutation = usePrepareQuickCommandRun(PROJECT_A);
      trigger = mutation.mutateAsync;
      return null;
    }

    await mountWithQueryClient(client, createElement(Harness));
    assert.ok(trigger);

    const result = await trigger({
      id: 'deploy-1',
      params: { env: 'staging' },
      shellKind: 'posix',
    });

    assert.equal(result.commandLine, 'echo ok');
    assert.equal(
      requests.filter((req) => req.url === '/api/terminals/quick-commands/prepare-run').length,
      1,
    );
  });

  test('useMigrateQuickCommands serializes body once, validates response schema, and invalidates prefix', async () => {
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify([{ id: 'legacy-1', label: 'Legacy', command: 'echo legacy' }]),
    );

    let responsePayload: unknown = { imported: 1 };
    let onMigrateCalled: (() => void) | undefined;
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      if (url === '/api/bootstrap') {
        return createJsonResponse({ csrfToken: 'test-csrf-token' });
      }
      if (url === '/api/terminals/quick-commands/migrate' && method === 'POST') {
        const wireBody = readWireBody(init?.body);
        const parsed = quickCommandMigrateRequestSchema.parse(JSON.parse(wireBody));
        assert.equal(parsed.commands.length, 1);
        onMigrateCalled?.();
        return createJsonResponse(responsePayload);
      }
      return createJsonResponse({ error: { message: 'unexpected route' } }, 404);
    };

    // 1) Invalid response payload must fail schema validation and NOT mark migrated
    responsePayload = { unexpected: true };
    const invalidFetchDone = new Promise<void>((resolve) => {
      onMigrateCalled = resolve;
    });
    const clientInvalid = createQueryClient();
    seedQuickCommandCaches(clientInvalid);
    function InvalidHarness() {
      useMigrateQuickCommands(PROJECT_A, true);
      return null;
    }
    await mountWithQueryClient(clientInvalid, createElement(InvalidHarness));
    await invalidFetchDone;
    await act(async () => {
      await flushMicrotasks();
    });
    assert.equal(localStorage.getItem(LEGACY_MIGRATED_KEY), null);

    // 2) Valid response marks migrated and invalidates all quick-commands caches
    responsePayload = { imported: 1 };
    const validFetchDone = new Promise<void>((resolve) => {
      onMigrateCalled = resolve;
    });
    const clientValid = createQueryClient();
    seedQuickCommandCaches(clientValid);
    function ValidHarness() {
      useMigrateQuickCommands(PROJECT_A, true);
      return null;
    }
    await mountWithQueryClient(clientValid, createElement(ValidHarness));
    await validFetchDone;
    await act(async () => {
      await flushMicrotasks();
    });
    assert.equal(localStorage.getItem(LEGACY_MIGRATED_KEY), '1');
    assert.equal(
      clientValid.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated,
      true,
    );
    assert.equal(
      clientValid.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated,
      true,
    );
    assert.equal(clientValid.getQueryState(terminalKeys.quickCommands(null))?.isInvalidated, true);
  });

  test('useDeleteQuickCommand invalidates prefix for global/builtin scopes and single project for project scope', async () => {
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/bootstrap') {
        return createJsonResponse({ csrfToken: 'test-csrf-token' });
      }
      if (url.startsWith('/api/terminals/quick-commands/') && init?.method === 'DELETE') {
        return createJsonResponse({ removed: true });
      }
      return createJsonResponse({ error: { message: 'unexpected route' } }, 404);
    };

    const client = createQueryClient();
    let trigger: ReturnType<typeof useDeleteQuickCommand>['mutateAsync'] | undefined;
    function Harness() {
      const mutation = useDeleteQuickCommand(PROJECT_A);
      trigger = mutation.mutateAsync;
      return null;
    }
    await mountWithQueryClient(client, createElement(Harness));
    assert.ok(trigger);

    // Project scope: only PROJECT_A invalidated
    seedQuickCommandCaches(client);
    await act(async () => {
      await trigger?.({ id: 'p-cmd', scope: 'project' });
    });
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated, false);

    // Global scope: all caches invalidated
    seedQuickCommandCaches(client);
    await act(async () => {
      await trigger?.({ id: 'g-cmd', scope: 'global' });
    });
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(null))?.isInvalidated, true);

    // Builtin scope: all caches invalidated
    seedQuickCommandCaches(client);
    await act(async () => {
      await trigger?.({ id: 'builtin:git-status', scope: 'builtin' });
    });
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(null))?.isInvalidated, true);
  });

  test('useRestoreBuiltinQuickCommands invalidates prefix across all projects', async () => {
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/bootstrap') {
        return createJsonResponse({ csrfToken: 'test-csrf-token' });
      }
      if (
        url.startsWith('/api/terminals/quick-commands/restore-builtins') &&
        init?.method === 'POST'
      ) {
        return createJsonResponse({ restored: 1 });
      }
      return createJsonResponse({ error: { message: 'unexpected route' } }, 404);
    };

    const client = createQueryClient();
    seedQuickCommandCaches(client);
    let trigger: ReturnType<typeof useRestoreBuiltinQuickCommands>['mutateAsync'] | undefined;
    function Harness() {
      const mutation = useRestoreBuiltinQuickCommands(PROJECT_A);
      trigger = mutation.mutateAsync;
      return null;
    }
    await mountWithQueryClient(client, createElement(Harness));
    assert.ok(trigger);

    await act(async () => {
      await trigger?.();
    });

    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_A))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(PROJECT_B))?.isInvalidated, true);
    assert.equal(client.getQueryState(terminalKeys.quickCommands(null))?.isInvalidated, true);
  });

  test('api() rejects pre-serialized string bodies at runtime and compile time', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/bootstrap') {
        return createJsonResponse({ csrfToken: 'test-csrf-token' });
      }
      fetchCalls += 1;
      return createJsonResponse({ ok: true });
    };

    const stringBody = JSON.stringify({ hello: 'world' }) as unknown as Record<string, unknown>;
    await assert.rejects(
      () => api('/api/terminals/quick-commands', { method: 'POST', body: stringBody }),
      TypeError,
    );
    assert.equal(fetchCalls, 0);

    // Compile-time type guard verification (never executed at runtime)
    const verifyCompileTimeBodyGuard = (maybeStringUnion: string | { a: number }) => {
      const okSchema = z.looseObject({ ok: z.boolean() });
      // @ts-expect-error api() must reject string body when rawBody is not used
      void api('/api/terminals/quick-commands', { method: 'POST', body: JSON.stringify({ a: 1 }) });
      // @ts-expect-error api() schema overload must also reject string body
      void api('/api/terminals/quick-commands', {
        method: 'POST',
        body: JSON.stringify({ a: 1 }),
        schema: okSchema,
      });
      // @ts-expect-error api() must reject union bodies that include string
      void api('/api/terminals/quick-commands', { method: 'POST', body: maybeStringUnion });
      // @ts-expect-error apiAudio() must reject string body
      void apiAudio('/api/voice/synthesize', { body: JSON.stringify({ text: 'hi' }) });
      void api('/api/terminals/quick-commands', { method: 'POST', body: { a: 1 } });
      void api('/api/terminals/quick-commands', {
        method: 'POST',
        body: { a: 1 },
        schema: okSchema,
      });
      void api('/api/upload', { method: 'POST', rawBody: new Blob(['bin']) });
    };
    assert.equal(typeof verifyCompileTimeBodyGuard, 'function');
  });
});
