/**
 * @file 验证服务端 /api/editor-extensions/snippets/resolved 响应与前端 resolvedLanguageSnippetsResponseSchema 的跨端契约一致性。
 * @implementation 覆盖内置只读片段包（含带冒号 qualifiedPackId）与无显式 id 的用户片段（生成含冒号与井号 canonicalId），防止前端 Zod 校验静默丢弃全部代码片段。
 * @updated 2026-12-30T02:41:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolvedLanguageSnippetsResponseSchema } from '#shared/editor-extensions/index.js';
import { createSnippetService } from '#server/modules/editor-extensions/index.js';

test('SnippetService.resolveForLanguage output strictly passes frontend resolvedLanguageSnippetsResponseSchema', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snippet-contract-'));
  const dataDir = join(root, 'data');
  await mkdir(dataDir, { recursive: true });
  try {
    const service = createSnippetService({
      dataDir,
      resolveProjectRoot: () => null,
    });

    // Include a user pack containing a snippet without explicit `id` so deriveCanonicalSnippetId
    // produces a canonical ID containing both `:` and `#`.
    await service.upsertPack({
      scope: 'user',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'custom-ts-shortcuts',
        name: 'Custom TS Shortcuts',
        languages: ['typescript'],
        enabled: true,
        snippets: [
          {
            prefix: 'mylog',
            detail: 'Custom console log',
            body: 'console.log($1);$0',
          },
        ],
      },
    });

    const resolved = await service.resolveForLanguage('typescript', null);
    assert.ok(resolved.packs.some((p) => p.id === 'builtin:react-snippets'));
    assert.ok(resolved.packs.some((p) => p.id === 'user:custom-ts-shortcuts'));

    const parsed = resolvedLanguageSnippetsResponseSchema.safeParse(resolved);
    assert.equal(
      parsed.success,
      true,
      `resolveForLanguage payload failed frontend schema validation: ${
        parsed.success ? '' : JSON.stringify(parsed.error.issues)
      }`,
    );
    if (parsed.success) {
      const reactPack = parsed.data.packs.find((p) => p.id === 'builtin:react-snippets');
      assert.ok(
        reactPack?.snippets.some((s) =>
          Array.isArray(s.prefix) ? s.prefix.includes('rfc') : s.prefix === 'rfc',
        ),
        'builtin:react-snippets must expose rfc snippet for typescript models',
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
