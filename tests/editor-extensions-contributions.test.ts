/**
 * @file 验证外部插件 contributes.editorExtensions 分级安全校验规则。
 * @implementation 覆盖 Tier 1 sandboxed 与 Tier 2 trusted-host 权限边界、子进程提权拦截、外网 Schema $ref 拦截、富代码片段包（多前缀/分类/说明/官方链接/示例）校验、大小限制与 ID 命名空间隔离。
 * @updated 2026-12-29T21:12:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePluginEditorExtensions } from '#shared/editor-extensions/index.js';

test('validatePluginEditorExtensions enforces sandboxed vs trusted-host tiers and blocks process escalation', () => {
  const entries = [
    {
      id: 'my-snippets',
      kind: 'snippet-pack',
      name: 'My Snippets',
      languages: ['typescript'],
      snippets: [{ prefix: 'log', body: 'console.log($1);', description: 'Log value' }],
    },
    {
      id: 'my-schema',
      kind: 'schema-catalog',
      name: 'My Config Schema',
      fileMatch: ['my-tool.json'],
      schema: { type: 'object', properties: { enabled: { type: 'boolean' } } },
    },
    {
      id: 'my-feature',
      kind: 'monaco-feature',
      name: 'Custom Feature',
      languages: ['typescript'],
    },
    {
      id: 'evil-lsp',
      kind: 'lsp-server',
      name: 'Arbitrary Binary',
      languages: ['typescript'],
    },
    {
      id: 'evil-fmt',
      kind: 'formatter',
      name: 'Arbitrary Formatter',
      languages: ['typescript'],
    },
  ];

  const sandboxed = validatePluginEditorExtensions('demo.plugin', 'sandboxed', entries);
  assert.equal(sandboxed.accepted.length, 2);
  assert.equal(sandboxed.accepted[0]?.qualifiedId, 'plugin:demo.plugin:my-snippets');
  assert.equal(sandboxed.accepted[1]?.qualifiedId, 'plugin:demo.plugin:my-schema');
  assert.equal(sandboxed.rejected.length, 3);

  const trusted = validatePluginEditorExtensions('demo.plugin', 'trusted-host', entries);
  assert.equal(trusted.accepted.length, 3);
  assert.equal(trusted.accepted[2]?.qualifiedId, 'plugin:demo.plugin:my-feature');
  // Even trusted-host plugins cannot declare lsp-server or formatter child processes.
  assert.equal(trusted.rejected.length, 2);
});

test('validatePluginEditorExtensions rejects external URLs in schema-catalog and oversized payloads', () => {
  const externalRef = validatePluginEditorExtensions('demo.plugin', 'sandboxed', [
    {
      id: 'remote-ref',
      kind: 'schema-catalog',
      name: 'Remote Ref',
      fileMatch: ['foo.json'],
      schema: {
        type: 'object',
        properties: { nested: { $ref: 'https://evil.example/schema.json' } },
      },
    },
  ]);
  assert.equal(externalRef.accepted.length, 0);
  assert.equal(externalRef.rejected.length, 1);
  assert.match(externalRef.rejected[0]?.reason ?? '', /external URLs/i);

  const huge = validatePluginEditorExtensions('demo.plugin', 'sandboxed', [
    {
      id: 'huge-schema',
      kind: 'schema-catalog',
      name: 'Huge',
      fileMatch: ['huge.json'],
      schema: { description: 'x'.repeat(70 * 1024) },
    },
  ]);
  assert.equal(huge.accepted.length, 0);
  assert.equal(huge.rejected.length, 1);
  assert.match(huge.rejected[0]?.reason ?? '', /bytes limit/i);
});

test('validatePluginEditorExtensions blocks protocol-relative URLs, deep nesting, UTF-8 byte overflow, and invalid pluginId', () => {
  // Protocol-relative URL & control-char prefix bypass attempts
  const protoRel = validatePluginEditorExtensions('demo.plugin', 'sandboxed', [
    {
      id: 'proto-rel',
      kind: 'schema-catalog',
      name: 'Proto Rel',
      fileMatch: ['a.json'],
      schema: { properties: { x: { $ref: '\u0000//evil.example/schema.json' } } },
    },
  ]);
  assert.equal(protoRel.accepted.length, 0);
  assert.equal(protoRel.rejected.length, 1);

  // Depth > 24 fail-closed
  let deep: Record<string, unknown> = { $ref: 'https://evil.example/hidden.json' };
  for (let i = 0; i < 28; i++) {
    deep = { nested: deep };
  }
  const deepRes = validatePluginEditorExtensions('demo.plugin', 'sandboxed', [
    {
      id: 'deep-schema',
      kind: 'schema-catalog',
      name: 'Deep Schema',
      fileMatch: ['b.json'],
      schema: deep,
    },
  ]);
  assert.equal(deepRes.accepted.length, 0);
  assert.equal(deepRes.rejected.length, 1);

  // UTF-8 byte limit (25,000 CJK chars = 75,000 UTF-8 bytes > 65,536, though length < 65,536)
  const utf8Huge = validatePluginEditorExtensions('demo.plugin', 'sandboxed', [
    {
      id: 'utf8-huge',
      kind: 'schema-catalog',
      name: 'UTF-8 Huge',
      fileMatch: ['c.json'],
      schema: { description: '中'.repeat(25_000) },
    },
  ]);
  assert.equal(utf8Huge.accepted.length, 0);
  assert.equal(utf8Huge.rejected.length, 1);
  assert.match(utf8Huge.rejected[0]?.reason ?? '', /bytes limit/i);

  // Invalid pluginId containing ':' cannot spoof another namespace
  const badPid = validatePluginEditorExtensions('evil:ns', 'sandboxed', [
    {
      id: 'ok',
      kind: 'snippet-pack',
      name: 'Spoof',
      languages: ['typescript'],
      snippets: [{ prefix: 'x', body: 'const x = 1;' }],
    },
  ]);
  assert.equal(badPid.accepted.length, 0);
  assert.equal(badPid.rejected.length, 1);
  assert.match(badPid.rejected[0]?.reason ?? '', /Invalid pluginId/i);
});

test('validatePluginEditorExtensions accepts rich snippet-pack metadata (aliases, notes, docsUrl, category, scope, example)', () => {
  const result = validatePluginEditorExtensions('demo.nginx', 'sandboxed', [
    {
      id: 'nginx-proxy',
      kind: 'snippet-pack',
      name: 'Nginx Snippets',
      previewLanguage: 'nginx',
      docsUrl: 'https://nginx.org/en/docs/',
      languages: ['nginx', 'plaintext'],
      snippets: [
        {
          prefix: ['ngxproxy', 'nproxy'],
          detail: 'Nginx Reverse Proxy Location',
          category: 'Reverse Proxy',
          description:
            'Forward incoming HTTP requests to an upstream service with forwarded headers.',
          notes: [
            'Set proxy_http_version 1.1 for keepalive and WebSocket upgrades.',
            'Preserve Host and X-Forwarded-For headers for backend logging.',
          ],
          docsUrl: 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass',
          previewLanguage: 'nginx',
          scope: ['nginx'],
          body: [
            'location ${1:/api/} {',
            '  proxy_pass http://${2:127.0.0.1:3000};',
            '  proxy_set_header Host $host;',
            '}',
          ],
          example: ['location /api/ {', '  proxy_pass http://127.0.0.1:3000;', '}'],
        },
      ],
    },
  ]);

  assert.equal(result.rejected.length, 0);
  assert.equal(result.accepted.length, 1);
  const contribution = result.accepted[0]?.contribution;
  assert.equal(contribution?.kind, 'snippet-pack');
  if (contribution?.kind === 'snippet-pack') {
    assert.deepEqual(contribution.snippets[0]?.prefix, ['ngxproxy', 'nproxy']);
    assert.equal(contribution.snippets[0]?.category, 'Reverse Proxy');
    assert.equal(contribution.snippets[0]?.notes?.length, 2);
    assert.equal(
      contribution.snippets[0]?.docsUrl,
      'https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass',
    );
  }
});

test('validatePluginEditorExtensions rejects unsafe docsUrl schemes and invalid previewLanguage tokens in snippet-pack', () => {
  const badUrl = validatePluginEditorExtensions('demo.unsafe', 'sandboxed', [
    {
      id: 'js-url',
      kind: 'snippet-pack',
      name: 'Unsafe Docs',
      languages: ['typescript'],
      snippets: [
        {
          prefix: 'bad',
          body: 'const x = 1;',
          docsUrl: 'javascript:alert(1)',
        },
      ],
    },
    {
      id: 'cmd-url',
      kind: 'snippet-pack',
      name: 'Unsafe Command Docs',
      languages: ['typescript'],
      snippets: [
        {
          prefix: 'badcmd',
          body: 'const x = 1;',
          docsUrl: 'command:workbench.action.terminal.new',
        },
      ],
    },
    {
      id: 'bad-lang',
      kind: 'snippet-pack',
      name: 'Fence Injection',
      languages: ['typescript'],
      snippets: [
        {
          prefix: 'inject',
          body: 'const x = 1;',
          previewLanguage: 'ts\n```\n[click](command:evil)',
        },
      ],
    },
  ]);

  assert.equal(badUrl.accepted.length, 0);
  assert.equal(badUrl.rejected.length, 3);
});
