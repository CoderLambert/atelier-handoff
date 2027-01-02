/**
 * @file 回归测试：验证 LSP 客户端 workspace/configuration、动态能力注册、Tailwind 默认配置、Rust 单文件 detachedFiles 与 HTML/CSS 路由。
 * @implementation 通过真实 Node stdio 子进程模拟 LSP 服务端握手与服务端反向请求，端到端验证补全链路回归。
 * @updated 2026-12-21T08:47:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  isBackendLspSupported,
  MONACO_BACKEND_LSP_LANGUAGES,
  resolveLspLanguageId,
} from '#shared/lsp/index.js';
import {
  extractCompletionPrefixFromText,
  normalizeCompletionList,
  toProtocolCompletionItem,
} from '../../server/modules/lsp/completion.js';
import { createStdioLspClient } from '../../server/modules/lsp/jsonrpc-client.js';
import { createRustServerAdapter } from '../../server/modules/lsp/registry.js';
import { DEFAULT_TAILWIND_LSP_SETTINGS } from '../../server/modules/lsp/tailwindcss-adapter.js';

const MOCK_LSP_SERVER_SCRIPT = String.raw`
const { createRequire } = require('node:module');
const repoRequire = createRequire(__REPO_PKG__);
const { createMessageConnection, StreamMessageReader, StreamMessageWriter } = repoRequire('vscode-jsonrpc/node');

const conn = createMessageConnection(
  new StreamMessageReader(process.stdin),
  new StreamMessageWriter(process.stdout),
);

let receivedInitOptions = null;
let configResult = null;

conn.onRequest('initialize', (params) => {
  receivedInitOptions = params.initializationOptions ?? null;
  if (!params.capabilities?.workspace?.configuration) {
    throw new Error('Missing workspace.configuration capability');
  }
  return {
    capabilities: {
      textDocumentSync: 1,
    },
  };
});

conn.onNotification('initialized', async () => {
  try {
    await conn.sendRequest('window/workDoneProgress/create', { token: 'init-1' });
    configResult = await conn.sendRequest('workspace/configuration', {
      items: [{ section: 'tailwindCSS' }, { section: 'editor.tabSize' }],
    });
    await conn.sendRequest('client/registerCapability', {
      registrations: [
        {
          id: 'dynamic-completion',
          method: 'textDocument/completion',
          registerOptions: { resolveProvider: true, triggerCharacters: ['-', ':', ' '] },
        },
      ],
    });
  } catch (err) {
    process.stderr.write(String(err) + '\n');
  }
});

conn.onRequest('textDocument/completion', () => {
  const tw = Array.isArray(configResult) ? configResult[0] : null;
  const tabSize = Array.isArray(configResult) ? configResult[1] : null;
  const hasCn = Array.isArray(tw?.classFunctions) && tw.classFunctions.includes('cn');
  const detachedCount = Array.isArray(receivedInitOptions?.detachedFiles)
    ? receivedInitOptions.detachedFiles.length
    : 0;
  if (!hasCn || tabSize !== 2) {
    return { isIncomplete: false, items: [] };
  }
  return {
    isIncomplete: false,
    items: [
      { label: 'text-white', kind: 16, detail: 'color: #fff; detached=' + detachedCount },
      { label: 'text-slate-500', kind: 16, detail: 'color: #64748b' },
    ],
  };
});

conn.onRequest('shutdown', () => null);
conn.onNotification('exit', () => process.exit(0));
conn.listen();
`;

test('stdio LSP client handles workspace/configuration, dynamic completion registration, and initializationOptions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-proto-'));
  try {
    const serverScript = join(dir, 'mock-lsp.cjs');
    const sampleFile = join(dir, 'App.tsx');
    await writeFile(
      serverScript,
      MOCK_LSP_SERVER_SCRIPT.replace(
        '__REPO_PKG__',
        JSON.stringify(resolve(process.cwd(), 'package.json')),
      ),
      'utf8',
    );
    await writeFile(sampleFile, 'export const A = () => <div className="text-wh" />;\n', 'utf8');

    const client = await createStdioLspClient({
      spec: {
        serverId: 'tailwindcss',
        backend: 'stdio',
        languageIds: ['typescriptreact'],
        root: dir,
        command: process.execPath,
        args: [serverScript],
        initializationOptions: { detachedFiles: [sampleFile] },
        defaultSettings: DEFAULT_TAILWIND_LSP_SETTINGS,
      },
      projectId: 'proj-proto',
      projectRoot: dir,
      onDiagnostics: () => undefined,
      onBroken: () => undefined,
    });

    try {
      // Allow server's post-initialized requests (configuration + registerCapability) to settle.
      let items: readonly { label: string; detail?: string }[] = [];
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const res = await client.getCompletion?.('App.tsx', 1, 45, {
          triggerKind: 2,
          triggerCharacter: '-',
        });
        items = res?.items ?? [];
        if (items.length > 0) break;
        await new Promise((r) => setTimeout(r, 30));
      }

      assert.equal(items.length, 2);
      assert.equal(items[0]?.label, 'text-white');
      const status = client.getStatus();
      assert.ok(status.completionTriggerCharacters?.includes(' '));
      assert.ok(status.completionTriggerCharacters?.includes('-'));
      assert.match(items[0]?.detail ?? '', /detached=1/u);
    } finally {
      await client.dispose();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rust adapter enables detachedFiles only when Cargo.toml is absent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-rust-standalone-'));
  try {
    const binDir = join(dir, 'bin');
    const standaloneDir = join(dir, 'standalone');
    const cargoDir = join(dir, 'cargo-proj');
    await mkdir(binDir, { recursive: true });
    await mkdir(standaloneDir, { recursive: true });
    await mkdir(cargoDir, { recursive: true });

    const fakeRa = join(binDir, 'rust-analyzer');
    await writeFile(fakeRa, '#!/bin/sh\nexit 0\n', 'utf8');
    await chmod(fakeRa, 0o755);

    const standaloneRs = join(standaloneDir, 'test.rs');
    await writeFile(standaloneRs, 'fn main() {}\n', 'utf8');

    const cargoToml = join(cargoDir, 'Cargo.toml');
    const cargoMainRs = join(cargoDir, 'main.rs');
    await writeFile(cargoToml, '[package]\nname = "demo"\nversion = "0.1.0"\n', 'utf8');
    await writeFile(cargoMainRs, 'fn main() {}\n', 'utf8');

    const adapter = createRustServerAdapter({
      env: { PATH: binDir },
      homeDir: dir,
      platform: 'linux',
    });

    const standaloneSpec = await adapter.resolveSpawn(standaloneDir, standaloneDir, standaloneRs);
    assert.ok(standaloneSpec);
    assert.deepEqual(standaloneSpec.initializationOptions, { detachedFiles: [standaloneRs] });
    assert.deepEqual(standaloneSpec.defaultSettings, {
      'rust-analyzer': {
        check: { command: 'clippy' },
        imports: { granularity: { group: 'module' } },
        detachedFiles: [standaloneRs],
      },
    });

    const cargoSpec = await adapter.resolveSpawn(cargoDir, cargoDir, cargoMainRs);
    assert.ok(cargoSpec);
    assert.equal(cargoSpec.initializationOptions, undefined);
    assert.deepEqual(cargoSpec.defaultSettings, {
      'rust-analyzer': {
        check: { command: 'clippy' },
        imports: { granularity: { group: 'module' } },
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('shared LSP language map supports HTML/CSS/SCSS/LESS for Tailwind backend routing', () => {
  assert.equal(resolveLspLanguageId('index.html'), 'html');
  assert.equal(resolveLspLanguageId('styles/app.css'), 'css');
  assert.equal(resolveLspLanguageId('styles/theme.scss'), 'scss');
  assert.equal(resolveLspLanguageId('styles/vars.less'), 'less');
  assert.equal(isBackendLspSupported('index.html', 'html'), true);
  assert.equal(isBackendLspSupported('styles/app.css', 'css'), true);
  assert.ok(MONACO_BACKEND_LSP_LANGUAGES.includes('html'));
  assert.ok(MONACO_BACKEND_LSP_LANGUAGES.includes('css'));
});

test('normalizeCompletionList filters large unfiltered lists by typed prefix before capping to 200', () => {
  const variants = Array.from({ length: 250 }, (_, idx) => ({
    label: `variant-${idx}:`,
    sortText: `-${String(idx).padStart(6, '0')}`,
  }));
  const utilities = [
    { label: 'p-0', kind: 21, sortText: '19000' },
    { label: 'p-5', kind: 21, sortText: '19005' },
    { label: 'bg-blue-500', kind: 16, documentation: '#2b7fff', sortText: '02552' },
    { label: 'text-p-custom', kind: 21, sortText: '23000' },
  ];
  const raw = [...variants, ...utilities];

  const filtered = normalizeCompletionList(raw, 'tailwindcss', 'p-');
  assert.equal(filtered.isIncomplete, true);
  assert.deepEqual(
    filtered.items.map((item) => item.label),
    ['p-0', 'p-5', 'text-p-custom'],
  );

  const colorFiltered = normalizeCompletionList(raw, 'tailwindcss', 'bg-blue-');
  assert.equal(colorFiltered.items.length, 1);
  assert.equal(colorFiltered.items[0]?.label, 'bg-blue-500');
  assert.equal(colorFiltered.items[0]?.documentation, '#2b7fff');

  const firstColor = colorFiltered.items[0];
  assert.ok(firstColor);
  const roundTripped = toProtocolCompletionItem(firstColor);
  assert.equal(roundTripped.documentation, '#2b7fff');
});

test('extractCompletionPrefixFromText uses textEdit range or token boundary before cursor', () => {
  const text = '<p className="p-5 text-sm p-" role="status">';
  const colAfterP = text.indexOf('p-"') + 3; // 1-based right after "p-"
  assert.equal(extractCompletionPrefixFromText(text, 1, colAfterP), 'p-');
  assert.equal(
    extractCompletionPrefixFromText(text, 1, colAfterP, [
      {
        label: 'p-5',
        textEdit: {
          newText: 'p-5',
          range: {
            start: { line: 0, character: text.indexOf('p-"') },
            end: { line: 0, character: colAfterP - 1 },
          },
        },
      },
    ]),
    'p-',
  );
});

test('selectTopCompletionItems balances core utilities ahead of variants on empty prefix', () => {
  const rawItems = [
    ...Array.from({ length: 180 }, (_, idx) => ({ label: `variant-${idx}:`, kind: 1 as const })),
    ...Array.from({ length: 220 }, (_, idx) => ({ label: `util-${idx}`, kind: 14 as const })),
  ];
  const emptyPrefixList = normalizeCompletionList(
    { isIncomplete: false, items: rawItems },
    'tailwindcss',
    '',
  );
  assert.equal(emptyPrefixList.isIncomplete, true);
  assert.equal(emptyPrefixList.items.length, 200);
  // First 80% (160) should be core non-variant utilities, followed by 40 variants.
  assert.equal(emptyPrefixList.items[0]?.label, 'util-0');
  assert.equal(emptyPrefixList.items[159]?.label, 'util-159');
  assert.equal(emptyPrefixList.items[160]?.label, 'variant-0:');
  assert.equal(emptyPrefixList.items[199]?.label, 'variant-39:');
});
