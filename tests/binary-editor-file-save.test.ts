/**
 * @file Exercises binary custom-editor save validation and conflict handling.
 * @implementation Runs the guarded atomic writer against actual PNG and SheetJS spreadsheets in an isolated workspace.
 * @updated 2027-01-01T16:56:40+08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import XLSX from 'xlsx';
import { fileVersion } from '#server/infra/platform/file-version.js';
import { saveProjectFile } from '#server/modules/lsp/file-save.js';
import { decodeBinaryDocument } from '#server/modules/lsp/binary-document.js';

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+U0AAAAASUVORK5CYII=';
test('binary save checks the original version, atomic replacement, path, format, and canonical bytes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-binary-edit-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'photo.png');
  await writeFile(path, Buffer.from(png, 'base64'));
  await utimes(path, 1500000000, 1500000000);
  const expectedMtimeMs = (await stat(path)).mtimeMs;
  const version = fileVersion(await stat(path));
  const save = (relativePath: string, content: string, mtime = expectedMtimeMs) =>
    saveProjectFile({
      projectRoot: root,
      relativePath,
      content,
      expectedMtimeMs: mtime,
      expectedVersion: version,
      encoding: 'base64',
    });
  const writes = await Promise.allSettled([save('photo.png', png), save('photo.png', png)]);
  assert.equal(writes.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(
    writes.filter((item) => item.status === 'rejected' && item.reason.code === 'FILE_CONFLICT')
      .length,
    1,
  );
  const fresh = (await stat(path)).mtimeMs;
  for (const bad of [png.slice(0, 12), png + '!', Buffer.from('text').toString('base64')])
    await assert.rejects(save('photo.png', bad, fresh));
  await assert.rejects(save('photo.png/.', png, fresh));
  await assert.rejects(save('missing.png', png, fresh));
  await symlink(path, join(root, 'link.png'));
  await assert.rejects(save('link.png', png, fresh));
  await chmod(path, 0o444);
  await assert.rejects(save('photo.png', png, fresh), { code: 'PATH_DENIED' });
  assert.equal((await readFile(path)).toString('base64'), png);
});
test('workbooks must match the destination format and contain workbook metadata', async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['hello', 42]]), 'Sheet1');
  for (const ext of ['xlsx', 'xlsm', 'ods'] as const) {
    const encoded: string = XLSX.write(book, { type: 'base64', bookType: ext });
    assert.ok((await decodeBinaryDocument('sheet.' + ext, encoded, 1)).length);
    await assert.rejects(
      decodeBinaryDocument('sheet.' + (ext === 'ods' ? 'xlsx' : 'ods'), encoded, 1),
    );
    await assert.rejects(decodeBinaryDocument('sheet.xls', encoded, 1));
  }
});
