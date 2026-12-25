/**
 * @file 校验终端快捷命令 query/mutation 的单次 JSON 序列化、缓存前缀失效、迁移响应 schema 校验及 api() body 类型防呆。
 * @implementation 使用 happy-dom + React 19 createRoot + QueryClient 驱动真实 hook，通过模拟 fetch 还原服务端 body(req) + shared Zod schema 校验链路。
 * @updated 2026-12-25T09:10:00-08:00
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { z } from 'zod';
import {
  quickCommandMigrateRequestSchema,
  quickCommandPrepareRunRequestSchema,
  quickCommandUpsertRequestSchema,
  type QuickCommandPrepareRunResponse,
  type QuickCommandsListResponse,
  type TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { api } from '@/api/client';
import { terminalKeys } from './keys';
import { useDeleteQuickCommand } from './use-delete-quick-command';
import { useMigrateQuickCommands } from './use-migrate-quick-commands';
import { usePrepareQuickCommandRun } from './use-prepare-quick-command-run';
import { useRestoreBuiltinQuickCommands } from './use-restore-builtin-quick-commands';
import { useUpsertQuickCommand } from './use-upsert-quick-command';

const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '22222222-2222-4222-8222-222222222222';
const LEGACY_STORAGE_KEY = 'atelier.terminal-quick-commands.v1';
const LEGACY_MIGRATED_KEY = 'atelier.terminal-quick-commands.migrated.v1';

let domWindow: Window;
let createRootFn: typeof import('react-dom/client').createRoot;
let originalFetch: typeof globalThis.fetch;

before(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  originalFetch = globalThis.fetch;
  domWindow = new Window({ url: 'http://localhost/' });
  const bindings: Record<string, unknown> = {
    window: domWindow,
    document: domWindow.document,
    navigator: domWindow.navigator,
    localStorage: domWindow.localStorage,
    HTMLElement: domWindow.HTMLElement,
    Element: domWindow.Element,
    Node: domWindow.Node,
    Event: domWindow.Event,
    DocumentFragment: domWindow.DocumentFragment,
  };
  for (const [key, value] of Object.entries(bindings)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  ({ createRoot: createRootFn } = await import('react-dom/client'));
});

after(() => {
  globalThis.fetch = originalFetch;
  domWindow.close();
});

function createJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createSampleListResponse(): QuickCommandsListResponse {
  return {
    commands: [],
    projectCommandsDir: null,
    globalCommandsDir: '/tmp/global-commands',
  };
}

function seedQuickCommandCaches(queryClient: QueryClient): void {
  const sample = createSampleListResponse();
  queryClient.setQueryData(terminalKeys.quickCommands(PROJECT_A), sample);
  queryClient.setQueryData(terminalKeys.quickCommands(PROJECT_B), sample);
  queryClient.setQueryData(terminalKeys.quickCommands(null), sample);
}

function isQueryInvalidated(queryClient: QueryClient, projectId: string | null): boolean {
  const state = queryClient.getQueryState(terminalKeys.quickCommands(projectId));
  return state?.isInvalidated === true;
}

async function renderHookWithQuery<T>(
  queryClient: QueryClient,
  useHook: () => T,
): Promise<{ getCurrent: () => T; unmount: () => Promise<void> }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRootFn(container);
  let latest: T | undefined;
  let captured = false;

  function Harness(): ReactNode {
    latest = useHook();
    captured = true;
    return null;
  }

  await act(async () => {
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(Harness)),
    );
  });

  return {
    getCurrent: () => {
      if (!captured) throw new Error('Hook did not render');
      return latest as T;
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

// Compile-time type guard assertions for api() body narrowing (verified by tsc -p frontend/tsconfig.json).
export function verifyApiBodyTypeGuards(): void {
  const okSchema = z.looseObject({ ok: z.boolean() });
  void api('/api/test', { method: 'POST', body: { ok: true } });
  void api('/api/test', { method: 'POST', body: { ok: true }, schema: okSchema });
  void api('/api/test', { method: 'POST', body: [1, 2, 3] });
  void api('/api/test', { method: 'POST', rawBody: new Blob(['raw']) });
  void api('/api/test', {
    method: 'POST',
    // @ts-expect-error api() must reject pre-stringified JSON strings in body
    body: JSON.stringify({ ok: true }),
  });
  void api('/api/test', {
    method: 'POST',
    // @ts-expect-error api() must reject raw string body when using schema overload
    body: 'raw-string-body',
    schema: okSchema,
  });
}

test('useUpsertQuickCommand serializes body once and invalidates prefix for global vs exact key for project', async () => {
  const capturedBodies: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/bootstrap') {
      return createJsonResponse({ csrfToken: 'csrf-test-token' });
    }
    if (url === '/api/terminals/quick-commands' && init?.method === 'POST') {
      assert.equal(typeof init.body, 'string');
      const rawBody = init.body as string;
      capturedBodies.push(rawBody);
      // Mirror server/http/terminal/routes.ts:79 -> quickCommandUpsertRequestSchema.parse(await body(req))
      const parsedPayload = quickCommandUpsertRequestSchema.parse(JSON.parse(rawBody));
      const created: TerminalQuickCommandWithBody = {
        id: parsedPayload.id ?? 'cmd-1',
        label: parsedPayload.label,
        scope: parsedPayload.scope,
        kind: parsedPayload.kind,
        command: parsedPayload.command ?? 'echo hi',
      };
      return createJsonResponse(created);
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  seedQuickCommandCaches(queryClient);

  const rendered = await renderHookWithQuery(queryClient, () => useUpsertQuickCommand(PROJECT_A));
  try {
    await act(async () => {
      await rendered.getCurrent().mutateAsync({
        scope: 'global',
        label: 'Global Check',
        kind: 'command',
        command: 'git status',
      });
    });

    assert.equal(capturedBodies.length, 1);
    const decodedGlobal: unknown = JSON.parse(capturedBodies[0] ?? 'null');
    assert.equal(typeof decodedGlobal, 'object');
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), true);
    assert.equal(isQueryInvalidated(queryClient, null), true);

    // Re-seed fresh caches to verify project-scoped upsert only invalidates PROJECT_A
    seedQuickCommandCaches(queryClient);
    await act(async () => {
      await rendered.getCurrent().mutateAsync({
        scope: 'project',
        label: 'Project Test',
        kind: 'command',
        command: 'npm test',
      });
    });

    assert.equal(capturedBodies.length, 2);
    const decodedProject = quickCommandUpsertRequestSchema.parse(
      JSON.parse(capturedBodies[1] ?? 'null'),
    );
    assert.equal(decodedProject.projectId, PROJECT_A);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), false);
    assert.equal(isQueryInvalidated(queryClient, null), false);
  } finally {
    await rendered.unmount();
    queryClient.clear();
  }
});

test('usePrepareQuickCommandRun serializes body once and passes server Zod request schema', async () => {
  const capturedBodies: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/bootstrap') {
      return createJsonResponse({ csrfToken: 'csrf-test-token' });
    }
    if (url === '/api/terminals/quick-commands/prepare-run' && init?.method === 'POST') {
      assert.equal(typeof init.body, 'string');
      const rawBody = init.body as string;
      capturedBodies.push(rawBody);
      // Mirror server/http/terminal/routes.ts:103 -> quickCommandPrepareRunRequestSchema.parse(await body(req))
      const parsedPayload = quickCommandPrepareRunRequestSchema.parse(JSON.parse(rawBody));
      const response: QuickCommandPrepareRunResponse = {
        id: parsedPayload.id,
        label: 'git status',
        scope: 'builtin',
        kind: 'command',
        commandLine: 'git status',
        preview: 'git status',
        requiresConfirm: false,
      };
      return createJsonResponse(response);
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const rendered = await renderHookWithQuery(queryClient, () =>
    usePrepareQuickCommandRun(PROJECT_A),
  );
  try {
    const result = await rendered.getCurrent().mutateAsync({
      id: 'builtin:git-status',
      params: { branch: 'main' },
      shellKind: 'posix',
    });

    assert.equal(capturedBodies.length, 1);
    const decoded = quickCommandPrepareRunRequestSchema.parse(
      JSON.parse(capturedBodies[0] ?? 'null'),
    );
    assert.equal(decoded.projectId, PROJECT_A);
    assert.equal(decoded.id, 'builtin:git-status');
    assert.equal(result.commandLine, 'git status');
  } finally {
    await rendered.unmount();
    queryClient.clear();
  }
});

test('useMigrateQuickCommands serializes body once, validates response schema, and invalidates prefix', async () => {
  const capturedBodies: string[] = [];
  let migrateResponse: unknown = { imported: 1 };

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/bootstrap') {
      return createJsonResponse({ csrfToken: 'csrf-test-token' });
    }
    if (url === '/api/terminals/quick-commands/migrate' && init?.method === 'POST') {
      assert.equal(typeof init.body, 'string');
      const rawBody = init.body as string;
      capturedBodies.push(rawBody);
      // Mirror server/http/terminal/routes.ts:93 -> quickCommandMigrateRequestSchema.parse(await body(req))
      quickCommandMigrateRequestSchema.parse(JSON.parse(rawBody));
      return createJsonResponse(migrateResponse);
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
  };

  const legacyItems = [{ id: 'legacy-1', label: 'Legacy Echo', command: 'echo legacy' }];

  // Case 1: valid response marks migrated and invalidates all quick-commands caches
  domWindow.localStorage.clear();
  domWindow.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyItems));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seedQuickCommandCaches(queryClient);

  const rendered = await renderHookWithQuery(queryClient, () => {
    useMigrateQuickCommands(PROJECT_A, true);
    return null;
  });
  try {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.equal(capturedBodies.length, 1);
    assert.equal(domWindow.localStorage.getItem(LEGACY_MIGRATED_KEY), '1');
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), true);
    assert.equal(isQueryInvalidated(queryClient, null), true);
  } finally {
    await rendered.unmount();
    queryClient.clear();
  }

  // Case 2: invalid response schema fails validation and does NOT mark migrated
  domWindow.localStorage.clear();
  domWindow.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyItems));
  migrateResponse = { unexpected: true };
  const queryClient2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seedQuickCommandCaches(queryClient2);

  const rendered2 = await renderHookWithQuery(queryClient2, () => {
    useMigrateQuickCommands(PROJECT_A, true);
    return null;
  });
  try {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    assert.equal(domWindow.localStorage.getItem(LEGACY_MIGRATED_KEY), null);
    assert.equal(isQueryInvalidated(queryClient2, PROJECT_A), false);
  } finally {
    await rendered2.unmount();
    queryClient2.clear();
  }
});

test('useDeleteQuickCommand invalidates prefix for global/builtin and exact key for project', async () => {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/bootstrap') {
      return createJsonResponse({ csrfToken: 'csrf-test-token' });
    }
    if (url.startsWith('/api/terminals/quick-commands/') && init?.method === 'DELETE') {
      return createJsonResponse({ removed: true });
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const rendered = await renderHookWithQuery(queryClient, () => useDeleteQuickCommand(PROJECT_A));
  try {
    seedQuickCommandCaches(queryClient);
    await act(async () => {
      await rendered.getCurrent().mutateAsync({ id: 'cmd-g', scope: 'global' });
    });
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), true);
    assert.equal(isQueryInvalidated(queryClient, null), true);

    seedQuickCommandCaches(queryClient);
    await act(async () => {
      await rendered.getCurrent().mutateAsync({ id: 'builtin:nvim', scope: 'builtin' });
    });
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), true);
    assert.equal(isQueryInvalidated(queryClient, null), true);

    seedQuickCommandCaches(queryClient);
    await act(async () => {
      await rendered.getCurrent().mutateAsync({ id: 'cmd-p', scope: 'project' });
    });
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), false);
    assert.equal(isQueryInvalidated(queryClient, null), false);
  } finally {
    await rendered.unmount();
    queryClient.clear();
  }
});

test('useRestoreBuiltinQuickCommands invalidates full quick-commands prefix across projects', async () => {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/bootstrap') {
      return createJsonResponse({ csrfToken: 'csrf-test-token' });
    }
    if (
      url.startsWith('/api/terminals/quick-commands/restore-builtins') &&
      init?.method === 'POST'
    ) {
      return createJsonResponse({ restored: 1 });
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  seedQuickCommandCaches(queryClient);

  const rendered = await renderHookWithQuery(queryClient, () =>
    useRestoreBuiltinQuickCommands(PROJECT_A),
  );
  try {
    await act(async () => {
      await rendered.getCurrent().mutateAsync();
    });
    assert.equal(isQueryInvalidated(queryClient, PROJECT_A), true);
    assert.equal(isQueryInvalidated(queryClient, PROJECT_B), true);
    assert.equal(isQueryInvalidated(queryClient, null), true);
  } finally {
    await rendered.unmount();
    queryClient.clear();
  }
});
