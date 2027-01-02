/**
 * @file 验证服务端 /api/editor-extensions/snippets/resolved 响应与前端 resolvedLanguageSnippetsResponseSchema 的跨端契约一致性。
 * @implementation 覆盖全量内置片段包语言（TS/TSX/JS/JSX/Vue/Python/Nginx）、plugin 分层（含多冒号 qualifiedPackId）与无显式 id 的 user/project 片段（含冒号与井号 canonicalId），防止前端 Zod 校验再次静默丢弃代码片段。
 * @updated 2026-12-30T03:06:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolvedLanguageSnippetsResponseSchema } from '#shared/editor-extensions/index.js';
import {
  createSnippetService,
  loadInstalledPluginSnippetPacks,
} from '#server/modules/editor-extensions/index.js';

const ALL_BUILTIN_LANGUAGES = [
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
  'vue',
  'python',
  'nginx',
] as const;

test('SnippetService.resolveForLanguage output strictly passes frontend schema across all 4 layers and builtin languages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snippet-contract-'));
  const dataDir = join(root, 'data');
  const projectDir = join(root, 'project');
  const pluginDir = join(dataDir, 'plugins', 'external', 'demo-plugin');
  await mkdir(join(pluginDir, 'snippets'), { recursive: true });
  await mkdir(projectDir, { recursive: true });

  try {
    await writeFile(
      join(pluginDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'demo.snippets',
        contributes: {
          editorExtensions: [
            {
              kind: 'snippet-pack',
              id: 'demo-pack',
              name: 'Demo Plugin Pack',
              languages: ['typescript', 'python'],
              path: './snippets/demo.json',
            },
          ],
        },
      }),
      'utf8',
    );
    await writeFile(
      join(pluginDir, 'snippets', 'demo.json'),
      JSON.stringify({
        schemaVersion: 2,
        id: 'demo-pack',
        name: 'Demo Plugin Pack',
        languages: ['typescript', 'python'],
        enabled: true,
        snippets: [
          {
            prefix: 'phello',
            detail: 'Plugin hello snippet',
            body: ['console.log("plugin")'],
          },
        ],
      }),
      'utf8',
    );

    const service = createSnippetService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'proj-1' ? projectDir : null),
      listPluginSnippetPacks: () => loadInstalledPluginSnippetPacks(dataDir),
    });

    // User pack without explicit `id` -> derived canonical ID contains `:` and `#`.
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

    // Project pack without explicit `id`.
    await service.upsertPack({
      scope: 'project',
      projectId: 'proj-1',
      expectedSha256: null,
      pack: {
        schemaVersion: 2,
        id: 'proj-shortcuts',
        name: 'Project Shortcuts',
        languages: ['typescript'],
        enabled: true,
        snippets: [
          {
            prefix: 'ptodo',
            detail: 'Project TODO',
            body: '// TODO: $0',
          },
        ],
      },
    });

    for (const lang of ALL_BUILTIN_LANGUAGES) {
      const resolved = await service.resolveForLanguage(lang, 'proj-1');
      assert.ok(resolved.totalSnippets > 0, `expected snippets for language "${lang}"`);

      const parsed = resolvedLanguageSnippetsResponseSchema.safeParse(resolved);
      assert.equal(
        parsed.success,
        true,
        `resolveForLanguage("${lang}") failed frontend schema validation: ${
          parsed.success ? '' : JSON.stringify(parsed.error.issues)
        }`,
      );
    }

    const tsResolved = await service.resolveForLanguage('typescript', 'proj-1');
    assert.ok(tsResolved.packs.some((p) => p.id === 'builtin:react-snippets'));
    assert.ok(tsResolved.packs.some((p) => p.id === 'plugin:demo.snippets:demo-pack'));
    assert.ok(tsResolved.packs.some((p) => p.id === 'user:custom-ts-shortcuts'));
    assert.ok(tsResolved.packs.some((p) => p.id === 'project:proj-shortcuts'));

    const reactPack = tsResolved.packs.find((p) => p.id === 'builtin:react-snippets');
    assert.ok(
      reactPack?.snippets?.some((s) =>
        Array.isArray(s.prefix) ? s.prefix.includes('rfc') : s.prefix === 'rfc',
      ),
      'builtin:react-snippets must expose rfc snippet for typescript models',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
