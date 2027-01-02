/**
 * @file 验证 Monaco 后端 LSP 桥接、补全映射、触发字符、语言路由与内置格式化协同。
 * @implementation 覆盖 flushSyncNow 单调版本冲刷、LSP 补全/签名映射、WorkspaceEdit 开闭模型切分、Tailwind 去重、语言描述符路由及内置 HTML/CSS/JSON worker 协同。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import {
  attachModelToBackendLsp,
  isCompletionServerDelegated,
  partitionWorkspaceEditByOpenModels,
  syncLspCompletionTriggerCharacters,
} from '@components/code/monaco-lsp-bridge';
import {
  mapLspCompletionItemToMonaco,
  mapLspSignatureHelpToMonaco,
} from '@components/code/monaco-lsp-completion-mappers';
import { syncMonacoBuiltinFormattingCoordination } from '@components/code/monaco-mode-coordinator';
import { tailwindCssExtension } from '@components/code/extensions/tailwindcss';
import { createFakeMonacoHarness, createFakeModel } from './monaco-extensions-helpers';

test('flushSyncNow cancels pending debounce timer, shares monotonic version, and short-circuits unchanged content', async () => {
  const { monaco } = createFakeMonacoHarness();
  const { model, setContent } = createFakeModel('const a = 1;');
  const syncCalls: Array<{ content: string; version?: number }> = [];
  let closed = 0;

  const handle = attachModelToBackendLsp(
    monaco,
    model,
    { projectId: 'proj-1', filePath: 'src/App.tsx', manageDiagnostics: false },
    {
      syncDocument: async (_pid, req) => {
        syncCalls.push({ content: req.content, version: req.version });
      },
      closeDocument: async () => {
        closed += 1;
      },
    },
  );

  // Unchanged content short-circuits without sending a sync request.
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 0);

  // Schedule debounced sync, then edit and flush immediately before 250ms timer fires.
  setContent('const a = 2;');
  handle.scheduleSync('const a = 2;');
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 1);
  assert.equal(syncCalls[0]?.content, 'const a = 2;');
  assert.equal(syncCalls[0]?.version, 2);

  // Second flush with unchanged content short-circuits again.
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 1);

  // Another edit increments version monotonically.
  setContent('const a = 3;');
  await handle.flushSyncNow();
  assert.equal(syncCalls.length, 2);
  assert.equal(syncCalls[1]?.version, 3);

  // Wait beyond debounce window to prove cancelled timer never replays stale content.
  await new Promise((resolve) => setTimeout(resolve, 280));
  assert.equal(syncCalls.length, 2);

  handle.dispose();
  assert.equal(closed, 1);
});

test('completion and signature help mappers preserve snippet rules and additionalTextEdits', () => {
  const { monaco } = createFakeMonacoHarness();
  const mapped = mapLspCompletionItemToMonaco(
    monaco,
    {
      label: 'useState',
      kind: 3,
      detail: 'React hook',
      documentation: 'Returns stateful value',
      insertText: 'useState($1)',
      insertTextFormat: 2,
      additionalTextEdits: [
        {
          range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
          newText: "import { useState } from 'react';\n",
        },
      ],
    },
    { startLineNumber: 5, startColumn: 3, endLineNumber: 5, endColumn: 7 },
  );

  assert.equal(mapped.insertText, 'useState($1)');
  assert.equal(
    mapped.insertTextRules,
    monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
  );
  assert.equal(mapped.additionalTextEdits?.length, 1);
  assert.equal(mapped.additionalTextEdits?.[0]?.text, "import { useState } from 'react';\n");

  const sig = mapLspSignatureHelpToMonaco({
    signatures: [
      {
        label: 'useState<S>(initialState: S): [S, Dispatch<S>]',
        documentation: 'State hook',
        parameters: [{ label: 'initialState: S', documentation: 'Initial value' }],
      },
    ],
    activeSignature: 0,
    activeParameter: 0,
  });
  assert.equal(sig.signatures.length, 1);
  assert.equal(sig.signatures[0]?.parameters.length, 1);
});

test('M3: partitionWorkspaceEditByOpenModels separates open Monaco tabs from closed disk files', () => {
  const openUri = 'atelier://proj-1/src/open.ts';
  const fakeMonaco = {
    Uri: {
      from: (parts: { scheme: string; authority?: string; path?: string }) => ({
        toString: () => `${parts.scheme}://${parts.authority ?? ''}${parts.path ?? ''}`,
      }),
    },
    editor: {
      getModels: () => [{ uri: { toString: () => openUri } }],
    },
  } as unknown as Pick<typeof Monaco, 'Uri' | 'editor'>;

  const { openEdits, closedChanges } = partitionWorkspaceEditByOpenModels(fakeMonaco, 'proj-1', {
    changes: [
      {
        path: 'src/open.ts',
        edits: [{ range: { line: 2, column: 3, endLine: 2, endColumn: 6 }, newText: 'nextName' }],
      },
      {
        path: 'src/closed.ts',
        edits: [{ range: { line: 5, column: 1, endLine: 5, endColumn: 4 }, newText: 'nextName' }],
      },
    ],
  });

  assert.equal(openEdits.length, 1);
  assert.equal(openEdits[0]?.resource.toString(), openUri);
  assert.equal(openEdits[0]?.textEdit.text, 'nextName');
  assert.equal(closedChanges.length, 1);
  assert.equal(closedChanges[0]?.path, 'src/closed.ts');
});

test('P0-3: syncLspCompletionTriggerCharacters keeps Rust minimal and dynamically merges Tailwind triggers for TypeScript', async () => {
  const { getDefaultCompletionTriggerCharacters, syncLspCompletionTriggerCharacters } =
    await import('@components/code/monaco-lsp-bridge');

  assert.deepEqual(getDefaultCompletionTriggerCharacters('rust'), ['.', ':', '<']);
  assert.ok(!getDefaultCompletionTriggerCharacters('rust').includes(' '));
  assert.ok(!getDefaultCompletionTriggerCharacters('typescript').includes(' '));

  const registered = new Map<string, readonly string[]>();
  let disposedCount = 0;
  const fakeMonaco = {
    languages: {
      registerCompletionItemProvider: (
        lang: string,
        provider: { triggerCharacters?: readonly string[] },
      ) => {
        registered.set(lang, provider.triggerCharacters ?? []);
        return {
          dispose() {
            disposedCount += 1;
          },
        };
      },
    },
  } as unknown as typeof import('monaco-editor');

  syncLspCompletionTriggerCharacters(fakeMonaco, {
    projectId: 'p1',
    totalErrors: 0,
    totalWarnings: 0,
    servers: [
      {
        serverId: 'tailwindcss',
        backend: 'stdio',
        languageIds: ['typescriptreact', 'html'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: [' ', '-', '[', '"'],
      },
      {
        serverId: 'rust-analyzer',
        backend: 'stdio',
        languageIds: ['rust'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: [':', '.'],
      },
    ],
  });

  assert.ok(registered.get('typescript')?.includes(' '));
  assert.ok(registered.get('typescript')?.includes('-'));
  assert.ok(registered.get('typescript')?.includes('['));
  assert.ok(!registered.get('rust')?.includes(' '));
  assert.ok(registered.get('rust')?.includes(':'));

  // Re-syncing identical triggers does not churn providers; changing triggers disposes the old one.
  syncLspCompletionTriggerCharacters(fakeMonaco, {
    projectId: 'p1',
    totalErrors: 0,
    totalWarnings: 0,
    servers: [
      {
        serverId: 'rust-analyzer',
        backend: 'stdio',
        languageIds: ['rust'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
        completionTriggerCharacters: [':', '.', '!'],
      },
    ],
  });
  // Switching to a project without Tailwind resets TypeScript triggers back to defaults.
  assert.ok(disposedCount >= 2);
  assert.ok(registered.get('rust')?.includes('!'));
  assert.ok(!registered.get('typescript')?.includes(' '));
});

test('generic LSP bridge skips tailwindcss completions while tailwindCssExtension is active (no 2x duplicates)', async () => {
  assert.equal(isCompletionServerDelegated('tailwindcss'), false);

  const harness = createFakeMonacoHarness();
  const { model } = createFakeModel('<div className="accent-" />', 'typescript');
  (
    model as unknown as { getWordUntilPosition: () => { startColumn: number; endColumn: number } }
  ).getWordUntilPosition = () => ({ startColumn: 17, endColumn: 24 });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/bootstrap')) {
      return new Response(JSON.stringify({ csrfToken: 'test-csrf' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.includes('/api/projects/') && url.includes('/lsp/completion')) {
      return new Response(
        JSON.stringify({
          isIncomplete: false,
          items: [
            { label: 'accent-fuchsia-400', kind: 16, serverId: 'tailwindcss' },
            { label: 'Array', kind: 8, serverId: 'typescript' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('/lsp/sync')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ diagnostics: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  syncLspCompletionTriggerCharacters(harness.monaco, {
    projectId: 'proj-dedupe',
    totalErrors: 0,
    totalWarnings: 0,
    servers: [],
  });
  const bridgeHandle = attachModelToBackendLsp(
    harness.monaco,
    model,
    {
      projectId: 'proj-dedupe',
      filePath: 'src/App.tsx',
      manageDiagnostics: false,
    },
    {
      syncDocument: async () => {},
      closeDocument: async () => {},
    },
  );

  const twHandle = tailwindCssExtension.activate({
    monaco: harness.monaco,
    getActiveModelContext: () => undefined,
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: () => ({ dispose() {} }),
  });

  try {
    assert.equal(isCompletionServerDelegated('tailwindcss'), true);
    const bridgeProvider = harness.completionProviders.find(
      (entry) => entry.language === 'typescript' && !entry.disposed,
    )?.provider;
    assert.ok(bridgeProvider, 'bridge provider should be registered for typescript');

    const token = {
      isCancellationRequested: false,
      onCancellationRequested: () => ({ dispose() {} }),
    } as unknown as Monaco.CancellationToken;
    const position = { lineNumber: 1, column: 24 } as Monaco.Position;
    const context = { triggerKind: 0 } as Monaco.languages.CompletionContext;

    const whileActive = await bridgeProvider.provideCompletionItems(
      model,
      position,
      context,
      token,
    );
    assert.ok(whileActive);
    assert.deepEqual(
      whileActive.suggestions.map((s) => s.label),
      ['Array'],
      'bridge must filter out serverId=tailwindcss items when tailwindCssExtension is active',
    );

    twHandle.dispose();
    twHandle.dispose(); // idempotent double-dispose
    assert.equal(isCompletionServerDelegated('tailwindcss'), false);

    const afterDispose = await bridgeProvider.provideCompletionItems(
      model,
      position,
      context,
      token,
    );
    assert.ok(afterDispose);
    assert.deepEqual(
      afterDispose.suggestions.map((s) => s.label),
      ['accent-fuchsia-400', 'Array'],
      'bridge should pass through all items once tailwindCssExtension is disposed',
    );
  } finally {
    twHandle.dispose();
    bridgeHandle.dispose();
    globalThis.fetch = originalFetch;
  }
});

test('review regression: mapFilePathToMonacoLanguage maps C/C++/Java and coordinator yields built-in HTML/CSS/JSON workers when backend LSPs are active', async () => {
  const { mapFilePathToMonacoLanguage } = await import('@components/code/monaco-lsp-bridge');
  assert.equal(mapFilePathToMonacoLanguage('src/main.c'), 'c');
  assert.equal(mapFilePathToMonacoLanguage('include/core.h'), 'c');
  assert.equal(mapFilePathToMonacoLanguage('src/engine.cpp'), 'cpp');
  assert.equal(mapFilePathToMonacoLanguage('src/engine.hpp'), 'cpp');
  assert.equal(mapFilePathToMonacoLanguage('src/Main.java'), 'java');

  const { syncMonacoBuiltinFormattingCoordination } =
    await import('@components/code/monaco-mode-coordinator');
  const configs: Record<string, Record<string, unknown>> = {
    html: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    css: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    scss: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    less: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
    json: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
  };
  const makeDefaults = (key: string) => ({
    get modeConfiguration() {
      return configs[key];
    },
    setModeConfiguration(next: Record<string, unknown>) {
      configs[key] = next;
    },
  });
  const fakeMonaco = {
    html: { htmlDefaults: makeDefaults('html') },
    css: {
      cssDefaults: makeDefaults('css'),
      scssDefaults: makeDefaults('scss'),
      lessDefaults: makeDefaults('less'),
    },
    json: { jsonDefaults: makeDefaults('json') },
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[0];

  const makeLspItem = (
    id: string,
    languages: string[],
    enabled: boolean,
    installState: 'installed' | 'not-installed',
  ) => ({
    manifest: {
      id,
      kind: 'lsp-server' as const,
      languages,
      installable: false,
      nameKey: id,
      descriptionKey: id,
      lspServerId: id.replace('lsp.', ''),
    },
    effectiveEnabled: enabled,
    installState,
    effectiveSettings: {},
  });

  // When lsp.html, lsp.css, lsp.json are active -> built-in diagnostics/completions/hovers/symbols yield
  syncMonacoBuiltinFormattingCoordination(fakeMonaco, {
    projectId: 'p1',
    items: [
      makeLspItem('lsp.html', ['html'], true, 'installed'),
      makeLspItem('lsp.css', ['css', 'scss', 'less'], true, 'installed'),
      makeLspItem('lsp.json', ['json', 'jsonc'], true, 'installed'),
    ],
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[1]);

  for (const key of ['html', 'css', 'scss', 'less', 'json']) {
    assert.equal(
      configs[key]?.diagnostics,
      false,
      `${key} built-in diagnostics must yield to backend LSP`,
    );
    assert.equal(
      configs[key]?.completionItems,
      false,
      `${key} built-in completions must yield to backend LSP`,
    );
    assert.equal(configs[key]?.hovers, false, `${key} built-in hovers must yield to backend LSP`);
    assert.equal(
      configs[key]?.documentSymbols,
      false,
      `${key} built-in symbols must yield to backend LSP`,
    );
  }

  // When backend LSPs are disabled/not-installed -> built-in workers restore automatically
  syncMonacoBuiltinFormattingCoordination(fakeMonaco, {
    projectId: 'p1',
    items: [
      makeLspItem('lsp.html', ['html'], false, 'installed'),
      makeLspItem('lsp.css', ['css', 'scss', 'less'], true, 'not-installed'),
      makeLspItem('lsp.json', ['json', 'jsonc'], false, 'not-installed'),
    ],
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[1]);

  for (const key of ['html', 'css', 'scss', 'less', 'json']) {
    assert.equal(configs[key]?.diagnostics, true, `${key} built-in diagnostics must restore`);
    assert.equal(configs[key]?.completionItems, true, `${key} built-in completions must restore`);
    assert.equal(configs[key]?.hovers, true, `${key} built-in hovers must restore`);
    assert.equal(configs[key]?.documentSymbols, true, `${key} built-in symbols must restore`);
  }
});

test('T5.1: syncMonacoBuiltinFormattingCoordination restores built-in workers when backend LSP runtimeState is broken or unavailable', () => {
  const configs: Record<string, Record<string, unknown>> = {
    html: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    css: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    scss: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    less: {
      documentFormattingEdits: true,
      diagnostics: false,
      completionItems: false,
      hovers: false,
      documentSymbols: false,
    },
    json: {
      documentFormattingEdits: true,
      diagnostics: true,
      completionItems: true,
      hovers: true,
      documentSymbols: true,
    },
  };
  const makeDefaults = (key: string) => ({
    get modeConfiguration() {
      return configs[key];
    },
    setModeConfiguration(next: Record<string, unknown>) {
      configs[key] = next;
    },
  });
  const fakeMonaco = {
    html: { htmlDefaults: makeDefaults('html') },
    css: {
      cssDefaults: makeDefaults('css'),
      scssDefaults: makeDefaults('scss'),
      lessDefaults: makeDefaults('less'),
    },
    json: { jsonDefaults: makeDefaults('json') },
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[0];

  const makeLspItem = (
    id: string,
    languages: string[],
    runtimeState: 'idle' | 'starting' | 'ready' | 'unavailable' | 'broken',
  ) => ({
    manifest: {
      id,
      kind: 'lsp-server' as const,
      languages,
      installable: false,
      nameKey: id,
      descriptionKey: id,
      lspServerId: id.replace('lsp.', ''),
    },
    effectiveEnabled: true,
    installState: 'installed' as const,
    runtimeState,
    effectiveSettings: {},
  });

  syncMonacoBuiltinFormattingCoordination(fakeMonaco, {
    projectId: 'p1',
    items: [
      makeLspItem('lsp.css', ['css', 'scss', 'less'], 'broken'),
      makeLspItem('lsp.html', ['html'], 'unavailable'),
      makeLspItem('lsp.json', ['json', 'jsonc'], 'ready'),
    ],
  } as unknown as Parameters<typeof syncMonacoBuiltinFormattingCoordination>[1]);

  for (const key of ['css', 'scss', 'less', 'html']) {
    assert.equal(
      configs[key]?.diagnostics,
      true,
      `${key} built-in diagnostics must restore when backend LSP is broken/unavailable`,
    );
    assert.equal(
      configs[key]?.completionItems,
      true,
      `${key} built-in completions must restore when backend LSP is broken/unavailable`,
    );
    assert.equal(
      configs[key]?.hovers,
      true,
      `${key} built-in hovers must restore when backend LSP is broken/unavailable`,
    );
    assert.equal(
      configs[key]?.documentSymbols,
      true,
      `${key} built-in symbols must restore when backend LSP is broken/unavailable`,
    );
  }
  assert.equal(
    configs.json?.diagnostics,
    false,
    'ready backend lsp.json should keep built-in worker yielded',
  );
});

test('T5.2: mapFilePathToMonacoLanguage and inferExtensionLanguageFromPath derive from shared/lsp including extensionless filenames', async () => {
  const { mapFilePathToMonacoLanguage, getDefaultCompletionTriggerCharacters } =
    await import('@components/code/monaco-lsp-bridge');
  const { inferExtensionLanguageFromPath } =
    await import('@components/code/monaco-mode-coordinator');

  assert.equal(mapFilePathToMonacoLanguage('deploy/Dockerfile'), 'dockerfile');
  assert.equal(mapFilePathToMonacoLanguage('build/Makefile'), 'makefile');
  assert.equal(mapFilePathToMonacoLanguage('CMakeLists.txt'), 'cmake');
  assert.equal(mapFilePathToMonacoLanguage('src/main.zig'), 'zig');
  assert.equal(inferExtensionLanguageFromPath('deploy/Dockerfile'), 'dockerfile');
  assert.equal(inferExtensionLanguageFromPath('src/App.tsx'), 'typescriptreact');
  assert.ok(getDefaultCompletionTriggerCharacters('rust').includes(':'));
});

test('config & unknown files: single-source descriptor maps Dockerfile variants to lsp.dockerfile, routes config files without backend LSP, and degrades unknown files to plaintext', async () => {
  const { mapFilePathToMonacoLanguage, isBackendLspFile } =
    await import('@components/code/monaco-lsp-bridge');
  const { resolveLanguageDescriptor, resolveLspLanguageId } = await import('@shared/lsp/languages');

  // 1. Dockerfile variants must all resolve to dockerfile AND trigger backend lsp.dockerfile
  for (const dockerPath of [
    'Dockerfile',
    'deploy/Dockerfile',
    'prod.dockerfile',
    'infra/.dockerfile',
    '.dockerfile',
    'Dockerfile.dev',
    'docker/Dockerfile.prod',
    'Containerfile',
    'Containerfile.ci',
  ]) {
    assert.equal(
      mapFilePathToMonacoLanguage(dockerPath),
      'dockerfile',
      `monaco language for ${dockerPath}`,
    );
    assert.equal(resolveLspLanguageId(dockerPath), 'dockerfile', `lspLanguageId for ${dockerPath}`);
    assert.equal(
      isBackendLspFile(dockerPath, 'dockerfile'),
      true,
      `isBackendLspFile for ${dockerPath}`,
    );
  }

  // 2. Common config files must resolve to their highlight language and NEVER trigger backend LSP
  const configCases: ReadonlyArray<readonly [string, string]> = [
    ['nginx.conf', 'nginx'],
    ['etc/nginx/nginx.conf', 'nginx'],
    ['deploy/site.nginx.conf', 'nginx'],
    ['redis.conf', 'ini'],
    ['etc/supervisord.conf', 'ini'],
    ['app.ini', 'ini'],
    ['setup.cfg', 'ini'],
    ['.editorconfig', 'ini'],
    ['.gitconfig', 'ini'],
    ['.env', 'dotenv'],
    ['.env.local', 'dotenv'],
    ['.env.production', 'dotenv'],
    ['config/.env.development.local', 'dotenv'],
    ['deploy/prod.env', 'dotenv'],
    ['.gitignore', 'ignore'],
    ['.dockerignore', 'ignore'],
    ['.npmignore', 'ignore'],
    ['.eslintignore', 'ignore'],
    ['Makefile', 'makefile'],
    ['GNUmakefile', 'makefile'],
    ['build/rules.mk', 'makefile'],
    ['Makefile.dev', 'makefile'],
    ['application.properties', 'properties'],
    ['gradle.properties', 'properties'],
    ['Caddyfile', 'caddyfile'],
    ['deploy/caddyfile', 'caddyfile'],
    ['Caddyfile.prod', 'caddyfile'],
    ['ssh_config', 'ssh-config'],
    ['etc/ssh/sshd_config', 'ssh-config'],
    ['~/.ssh/work.sshconfig', 'ssh-config'],
    ['httpd.conf', 'apache'],
    ['etc/apache2/apache2.conf', 'apache'],
    ['public/.htaccess', 'apache'],
    ['sites/blog.apache.conf', 'apache'],
    ['etc/systemd/system/app.service', 'systemd'],
    ['backup.timer', 'systemd'],
    ['api.socket', 'systemd'],
  ];

  for (const [filePath, expectedLang] of configCases) {
    assert.equal(
      mapFilePathToMonacoLanguage(filePath),
      expectedLang,
      `monaco language for ${filePath}`,
    );
    assert.equal(
      resolveLspLanguageId(filePath),
      null,
      `config file ${filePath} must not have backend LSP`,
    );
    assert.equal(
      isBackendLspFile(filePath, expectedLang),
      false,
      `isBackendLspFile must be false for ${filePath}`,
    );
  }

  // Compound extension guard: Makefile.toml must remain toml, not makefile
  assert.equal(mapFilePathToMonacoLanguage('Makefile.toml'), 'toml');
  assert.equal(resolveLanguageDescriptor('Makefile.toml')?.lspLanguageId, 'toml');

  // 3. Truly unknown plain-text files degrade cleanly to plaintext without LSP
  for (const unknownPath of [
    'README.unknownext',
    'notes.xyz123',
    'LICENSE',
    'randomfile',
    '.unknownrc',
  ]) {
    assert.equal(
      mapFilePathToMonacoLanguage(unknownPath),
      'plaintext',
      `unknown file ${unknownPath} should degrade to plaintext`,
    );
    assert.equal(resolveLspLanguageId(unknownPath), null);
    assert.equal(isBackendLspFile(unknownPath, 'plaintext'), false);
  }
});
