/**
 * @file Verifies fixed Orca editor provenance, byte integrity and sandbox restrictions.
 * @implementation Exercises normal offline gates and all three original releases when a local release fixture directory is supplied.
 * @updated 2027-01-01T16:51:18+08:00
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { reviewedOrcaEditors, reviewedOrcaEditor } from '#shared/plugins/orca-editors.js';
import { externalPluginManifestSchema } from '#shared/plugins/external-manifest.js';
import {
  assertEditorAsset,
  fetchReviewedEditor,
} from '#server/modules/plugins/orca/editor-release.js';
import { previewDerivedPackage } from '#server/modules/plugins/orca/derived-package.js';
import { inspectGithubOrca } from '#server/modules/plugins/orca/inspection.js';
import { checkOrcaIdentity } from '#server/modules/plugins/external/remote-package.js';
import { orcaEditorCsp } from '#server/http/plugins/orca-editor-asset.js';
import type { GithubRead } from '#server/modules/plugins/orca/github-read.js';

const signal = new AbortController().signal;
for (const editor of reviewedOrcaEditors) {
  test(
    editor.name + ' requires the reviewed repository, path, revision, sandbox and original bytes',
    async () => {
      const source = {
        kind: 'github' as const,
        orca: true as const,
        owner: 'stablyai',
        repo: 'orca-plugins',
        ref: editor.commit,
        commitSha: editor.commit,
        subdir: 'plugins/' + editor.kind,
      };
      const manifest = externalPluginManifestSchema.parse({
        id: editor.pluginId,
        name: editor.name,
        description: editor.name,
        version: editor.version,
        apiVersion: 1,
        uiEntry: 'editor/index.html',
        contributes: { orcaEditor: editor.kind },
      });
      const record = {
        id: editor.pluginId,
        manifest,
        source,
        trustLevel: manifest.trustLevel,
        grantedPermissions: [],
      };
      assert.equal(reviewedOrcaEditor(record), editor);
      for (const changed of [
        { ...source, owner: 'other' },
        { ...source, subdir: 'plugins/other' },
        { ...source, commitSha: '0'.repeat(40) },
        { kind: 'local' as const, path: '/tmp/plugin' },
      ]) {
        assert.equal(reviewedOrcaEditor({ ...record, source: changed }), undefined);
        assert.throws(() => checkOrcaIdentity(record.id, changed, undefined, manifest), {
          code: 'PLUGIN_SOURCE_CONFLICT',
        });
      }
      assert.equal(reviewedOrcaEditor({ ...record, grantedPermissions: ['network'] }), undefined);
      const zero: GithubRead = async (_url, max) => Buffer.alloc(max);
      assert.equal(
        await fetchReviewedEditor(editor.url.replace('stablyai/', 'another/'), zero, signal),
        undefined,
      );
      await assert.rejects(fetchReviewedEditor(editor.url, zero, signal), {
        code: 'ORCA_SOURCE_CHANGED',
      });
      assert.throws(() => assertEditorAsset(editor.kind, 'unknown', Buffer.alloc(0)), {
        code: 'ORCA_SOURCE_CHANGED',
      });
      const csp = orcaEditorCsp(editor.kind, 'https://example.test/assets/');
      assert.match(csp, /sandbox allow-scripts;/u);
      assert.doesNotMatch(csp, /allow-same-origin|'unsafe-eval'/u);
      if (editor.kind === 'sqlite-browser') {
        assert.match(csp, /worker-src blob:;/u);
        assert.match(csp, /connect-src 'none'/u);
      } else {
        assert.match(csp, /connect-src 'none'/u);
        assert.match(csp, /worker-src 'none'/u);
      }
    },
  );
  const fixtureRoot = process.env.ATELIER_ORCA_EDITOR_ORIGINALS;
  test(
    editor.name + ' original release is verified and converted deterministically',
    { skip: !fixtureRoot },
    async () => {
      assert.ok(fixtureRoot);
      const prefix =
        'https://raw.githubusercontent.com/stablyai/orca-plugins/' +
        editor.commit +
        '/plugins/' +
        editor.kind +
        '/';
      const read: GithubRead = async (url, limit) => {
        assert.ok(url.startsWith(prefix));
        const bytes = await readFile(join(fixtureRoot, editor.kind, url.slice(prefix.length)));
        assert.equal(bytes.length, limit);
        return bytes;
      };
      const report = await inspectGithubOrca(editor.url, signal, read);
      assert.deepEqual(report.conversion, { kind: 'editor', editor: editor.kind });
      assert.equal(report.analysis.strategy, 'convert');
      const preview = await previewDerivedPackage(editor.url, signal, editor.commit, read);
      assert.deepEqual(preview.manifest.permissions, []);
      assert.equal(preview.manifest.trustLevel, 'sandboxed');
      const contents = await preview.download();
      const html = contents.find((item) => item.path === 'editor/index.html');
      assert.ok(html);
      assert.deepEqual(html.bytes, await readFile(join(fixtureRoot, editor.kind, html.path)));
      assert.ok(contents.some((item) => item.path === 'LICENSE'));
      if (editor.kind !== 'image-markup')
        assert.ok(contents.some((item) => item.path === 'THIRD_PARTY_NOTICES.txt'));
      assert.equal(
        (await previewDerivedPackage(editor.url, signal, editor.commit, read)).packageDigest,
        preview.packageDigest,
      );
    },
  );
}
