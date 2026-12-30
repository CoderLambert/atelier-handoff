/**
 * @file 覆盖 T5.5 小众语言同步注册、受控 shiki/core 纯 JS 引擎按需分词、跨行 StateStack 与双层大文件熔断。
 * @implementation 通过真实 shiki/core + shiki/engine/javascript 验证零 WASM 高亮、Token 归一化、异步就绪重染色与不降级 plaintext 红线。
 * @updated 2026-12-22T18:31:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type * as Monaco from 'monaco-editor';
import {
  SHIKI_MAX_LOAD_CHARS,
  SHIKI_MAX_LOAD_LINES,
  SHIKI_MAX_TOKENIZE_LINE_DEPTH,
  SHIKI_MAX_TOKENIZE_LINE_LENGTH,
  shouldSkipShikiForModel,
} from '../limits';
import { registerNicheMonacoLanguages } from '../register-languages';
import {
  createShikiTokensProvider,
  mapTextMateScopesToMonacoToken,
  ShikiMonacoState,
} from '../tokens-provider';
import {
  ensureShikiLanguageHighlighter,
  isShikiFallbackLanguage,
  resetShikiMonacoForTests,
} from '../index';

test('T5.5: registerNicheMonacoLanguages synchronously registers zig/toml/prisma/nix/vue/svelte/astro with comments and brackets', () => {
  const registered: Array<{ id: string; extensions?: string[]; filenames?: string[] }> = [];
  const configured = new Map<string, Monaco.languages.LanguageConfiguration>();

  const fakeMonaco = {
    languages: {
      getLanguages: () => [{ id: 'typescript' }, { id: 'plaintext' }],
      register: (lang: { id: string; extensions?: string[]; filenames?: string[] }) => {
        registered.push(lang);
      },
      setLanguageConfiguration: (id: string, cfg: Monaco.languages.LanguageConfiguration) => {
        configured.set(id, cfg);
      },
    },
  } as unknown as typeof Monaco;

  registerNicheMonacoLanguages(fakeMonaco);
  // Idempotent on second call
  registerNicheMonacoLanguages(fakeMonaco);

  const ids = registered.map((item) => item.id);
  for (const expected of ['zig', 'toml', 'prisma', 'nix', 'vue', 'svelte', 'astro']) {
    assert.ok(ids.includes(expected), `expected ${expected} to be registered`);
    assert.ok(configured.has(expected), `expected language configuration for ${expected}`);
  }
  const zigEntry = registered.find((item) => item.id === 'zig');
  assert.ok(zigEntry?.extensions?.includes('.zig'));
  assert.equal(configured.get('zig')?.comments?.lineComment, '//');
  assert.equal(configured.get('toml')?.comments?.lineComment, '#');
});

test('T5.5: mapTextMateScopesToMonacoToken normalizes TextMate scopes to Monaco vs/vs-dark base tokens', () => {
  assert.equal(
    mapTextMateScopesToMonacoToken(['source.zig', 'comment.line.double-slash.zig']),
    'comment',
  );
  assert.equal(
    mapTextMateScopesToMonacoToken(['source.zig', 'string.quoted.double.zig']),
    'string',
  );
  assert.equal(mapTextMateScopesToMonacoToken(['source.js', 'string.regexp.js']), 'regexp');
  assert.equal(
    mapTextMateScopesToMonacoToken(['source.zig', 'constant.numeric.decimal.zig']),
    'number',
  );
  assert.equal(mapTextMateScopesToMonacoToken(['source.zig', 'keyword.control.zig']), 'keyword');
  assert.equal(
    mapTextMateScopesToMonacoToken(['source.zig', 'entity.name.type.zig']),
    'type.identifier',
  );
  assert.equal(mapTextMateScopesToMonacoToken(['text.html.vue', 'entity.name.tag.html']), 'tag');
  assert.equal(
    mapTextMateScopesToMonacoToken(['text.html.vue', 'entity.other.attribute-name.html']),
    'attribute.name',
  );
  assert.equal(
    mapTextMateScopesToMonacoToken(['source.zig', 'punctuation.separator.zig']),
    'delimiter',
  );
  assert.equal(mapTextMateScopesToMonacoToken(['source.zig']), '');
});

test('T5.5: ensureShikiLanguageHighlighter lazily loads zig via shiki/core JS engine, preserves multi-line StateStack equals, and re-tokenizes open models', async () => {
  resetShikiMonacoForTests();
  assert.equal(isShikiFallbackLanguage('zig'), true);
  assert.equal(isShikiFallbackLanguage('typescript'), false);

  let registeredProvider: Monaco.languages.TokensProvider | null = null;
  let forceTokenizedLines = 0;
  let modelLanguageId = 'zig';

  const openModel = {
    isDisposed: () => false,
    getLanguageId: () => modelLanguageId,
    getLineCount: () => 20,
    getValueLength: () => 400,
    forceTokenization: (line: number) => {
      forceTokenizedLines = line;
    },
  };

  const fakeMonaco = {
    languages: {
      setTokensProvider: (langId: string, provider: Monaco.languages.TokensProvider) => {
        assert.equal(langId, 'zig');
        registeredProvider = provider;
        return { dispose: () => undefined };
      },
    },
    editor: {
      getModels: () => [openModel],
    },
  } as unknown as typeof Monaco;

  const status = await ensureShikiLanguageHighlighter(fakeMonaco, 'zig', openModel);
  assert.equal(status, 'ready');
  assert.ok(registeredProvider, 'TokensProvider should be registered for zig');
  assert.equal(
    forceTokenizedLines,
    20,
    'open zig model should be re-tokenized once grammar is ready',
  );
  assert.equal(modelLanguageId, 'zig', 'model languageId must never be downgraded to plaintext');

  const provider = registeredProvider as Monaco.languages.TokensProvider;
  const initial = provider.getInitialState();
  const line1 = provider.tokenize('const x: u32 = 42; // hello', initial);
  assert.ok(line1.tokens.some((t) => t.scopes === 'keyword'));
  assert.ok(line1.tokens.some((t) => t.scopes === 'number'));
  assert.ok(line1.tokens.some((t) => t.scopes === 'comment'));

  const cloned = line1.endState.clone();
  assert.equal(line1.endState.equals(cloned), true);

  // Regular built-in languages are untouched (0 bytes loaded)
  const tsStatus = await ensureShikiLanguageHighlighter(fakeMonaco, 'typescript');
  assert.equal(tsStatus, 'not-applicable');
});

test('T5.5: two-layer large-file breaker skips load above threshold and O(1) short-circuits deep/long lines without downgrading language', async () => {
  resetShikiMonacoForTests();

  assert.equal(
    shouldSkipShikiForModel({
      getLineCount: () => SHIKI_MAX_LOAD_LINES + 1,
      getValueLength: () => 100,
    }),
    true,
  );
  assert.equal(
    shouldSkipShikiForModel({
      getLineCount: () => 10,
      getValueLength: () => SHIKI_MAX_LOAD_CHARS + 1,
    }),
    true,
  );
  assert.equal(
    shouldSkipShikiForModel({ getLineCount: () => 100, getValueLength: () => 2000 }),
    false,
  );

  let setTokensCalled = false;
  let languageId = 'toml';
  const hugeModel = {
    isDisposed: () => false,
    getLanguageId: () => languageId,
    getLineCount: () => SHIKI_MAX_LOAD_LINES + 50,
    getValueLength: () => 100_000,
  };
  const fakeMonaco = {
    languages: {
      setTokensProvider: () => {
        setTokensCalled = true;
        return { dispose: () => undefined };
      },
    },
    editor: {
      getModels: () => [hugeModel],
    },
  } as unknown as typeof Monaco;

  const status = await ensureShikiLanguageHighlighter(fakeMonaco, 'toml', hugeModel);
  assert.equal(status, 'skipped-large-file');
  assert.equal(setTokensCalled, false);
  assert.equal(languageId, 'toml', 'large file must NOT downgrade model language to plaintext');

  // Layer 2 tokenizer state breaker: long line & deep lineDepth short-circuit in O(1)
  let grammarCalls = 0;
  const provider = createShikiTokensProvider({
    tokenizeLine: () => {
      grammarCalls += 1;
      return { tokens: [], ruleStack: null };
    },
  });

  const longLine = 'a'.repeat(SHIKI_MAX_TOKENIZE_LINE_LENGTH + 5);
  const longRes = provider.tokenize(longLine, provider.getInitialState());
  assert.equal(grammarCalls, 0);
  assert.deepEqual(longRes.tokens, [{ startIndex: 0, scopes: '' }]);

  const deepState = new ShikiMonacoState(null, SHIKI_MAX_TOKENIZE_LINE_DEPTH, false);
  const deepRes = provider.tokenize('const a = 1;', deepState);
  assert.equal(grammarCalls, 0);
  assert.equal((deepRes.endState as ShikiMonacoState).frozen, true);
});

test('T5.5: static guard ensures zero @shikijs/monaco, zero oniguruma/wasm, and zero setTheme monkey-patching', () => {
  const files = [
    resolve(process.cwd(), 'frontend/src/components/code/shiki-monaco/index.ts'),
    resolve(process.cwd(), 'frontend/src/components/code/shiki-monaco/tokens-provider.ts'),
    resolve(process.cwd(), 'frontend/src/components/code/shiki-monaco/register-languages.ts'),
    resolve(process.cwd(), 'frontend/src/components/code/monaco-theme-sync.ts'),
  ];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    assert.equal(
      content.includes('@shikijs/monaco'),
      false,
      `${file} must not import @shikijs/monaco`,
    );
    assert.equal(content.includes('shikiToMonaco'), false, `${file} must not call shikiToMonaco`);
    assert.equal(
      content.includes('engine/oniguruma'),
      false,
      `${file} must not import oniguruma wasm engine`,
    );
    assert.equal(content.includes('onig.wasm'), false, `${file} must not reference onig.wasm`);
  }
});

test('config languages: registerNicheMonacoLanguages registers nginx/dotenv/ignore/makefile/properties/ssh-config/caddyfile with patterns and comments', () => {
  const registered: Array<{
    id: string;
    extensions?: string[];
    filenames?: string[];
    filenamePatterns?: string[];
  }> = [];
  const configured = new Map<string, Monaco.languages.LanguageConfiguration>();

  const fakeMonaco = {
    languages: {
      getLanguages: () => [
        { id: 'typescript' },
        { id: 'plaintext' },
        { id: 'dockerfile' },
        { id: 'ini' },
        { id: 'shell' },
      ],
      register: (lang: {
        id: string;
        extensions?: string[];
        filenames?: string[];
        filenamePatterns?: string[];
      }) => {
        registered.push(lang);
      },
      setLanguageConfiguration: (id: string, cfg: Monaco.languages.LanguageConfiguration) => {
        configured.set(id, cfg);
      },
    },
  } as unknown as typeof Monaco;

  registerNicheMonacoLanguages(fakeMonaco);

  const ids = registered.map((item) => item.id);
  for (const expected of [
    'nginx',
    'dotenv',
    'ignore',
    'makefile',
    'properties',
    'ssh-config',
    'caddyfile',
    'apache',
    'systemd',
  ]) {
    assert.ok(ids.includes(expected), `expected ${expected} to be registered`);
    assert.equal(
      configured.get(expected)?.comments?.lineComment,
      '#',
      `lineComment for ${expected}`,
    );
  }

  const dotenvEntry = registered.find((item) => item.id === 'dotenv');
  assert.ok(dotenvEntry?.filenames?.includes('.env'));
  assert.ok(dotenvEntry?.filenamePatterns?.includes('.env.*'));

  const nginxEntry = registered.find((item) => item.id === 'nginx');
  assert.ok(nginxEntry?.filenames?.includes('nginx.conf'));
  assert.ok(nginxEntry?.filenamePatterns?.includes('*.nginx.conf'));

  const ignoreEntry = registered.find((item) => item.id === 'ignore');
  assert.ok(ignoreEntry?.filenames?.includes('.gitignore'));
  assert.ok(ignoreEntry?.filenames?.includes('.dockerignore'));
  assert.ok(ignoreEntry?.filenames?.includes('.npmignore'));
});

test('config languages: ensureShikiLanguageHighlighter lazily loads dotenv/nginx/makefile/ignore/properties/ssh-config/caddyfile via Shiki JS engine and skips plaintext cleanly', async () => {
  resetShikiMonacoForTests();

  const providers = new Map<string, Monaco.languages.TokensProvider>();
  const fakeMonaco = {
    languages: {
      setTokensProvider: (langId: string, provider: Monaco.languages.TokensProvider) => {
        providers.set(langId, provider);
        return { dispose: () => undefined };
      },
    },
    editor: {
      getModels: () => [],
    },
  } as unknown as typeof Monaco;

  const cases: ReadonlyArray<{
    readonly lang: string;
    readonly lines: readonly string[];
    readonly expectedScope: string;
  }> = [
    { lang: 'dotenv', lines: ['DATABASE_URL="postgres://localhost/app"'], expectedScope: 'string' },
    { lang: 'nginx', lines: ['server {', '  listen 80;'], expectedScope: 'number' },
    { lang: 'makefile', lines: ['# build target'], expectedScope: 'comment' },
    { lang: 'ignore', lines: ['# dependencies'], expectedScope: 'comment' },
    { lang: 'properties', lines: ['# spring config'], expectedScope: 'comment' },
    { lang: 'ssh-config', lines: ['  Port 2222'], expectedScope: 'number' },
    { lang: 'caddyfile', lines: ['# Caddy reverse proxy'], expectedScope: 'comment' },
    { lang: 'apache', lines: ['  RewriteEngine On'], expectedScope: 'keyword' },
    { lang: 'systemd', lines: ['ExecStart=/usr/bin/node server.js'], expectedScope: 'tag' },
  ];

  for (const item of cases) {
    assert.equal(
      isShikiFallbackLanguage(item.lang),
      true,
      `${item.lang} should use Shiki fallback`,
    );
    const status = await ensureShikiLanguageHighlighter(fakeMonaco, item.lang);
    assert.equal(status, 'ready', `expected ready for ${item.lang}`);
    const provider = providers.get(item.lang);
    assert.ok(provider, `expected TokensProvider for ${item.lang}`);
    let state = provider.getInitialState();
    let lastTokens: readonly Monaco.languages.IToken[] = [];
    for (const line of item.lines) {
      const tokenized = provider.tokenize(line, state);
      state = tokenized.endState;
      lastTokens = tokenized.tokens;
    }
    assert.ok(
      lastTokens.some((token) => token.scopes === item.expectedScope),
      `expected ${item.lang} to produce scope "${item.expectedScope}" for ${JSON.stringify(item.lines)}, got ${JSON.stringify(lastTokens)}`,
    );
  }

  // Truly unknown plaintext must gracefully no-op without loading or erroring
  assert.equal(isShikiFallbackLanguage('plaintext'), false);
  const plainStatus = await ensureShikiLanguageHighlighter(fakeMonaco, 'plaintext');
  assert.equal(plainStatus, 'not-applicable');
  assert.equal(providers.has('plaintext'), false);
});
