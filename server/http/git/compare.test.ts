/**
 * @file 验证分支对比 HTTP 路由处理器（server/http/git/compare.ts）。
 * @implementation 使用真实临时 Git 仓库测试 compare-summary、compare-file-pair、compare-commits 与未知 action 404 行为。
 * @updated 2026-12-29T20:50:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { AppError } from '#shared/errors.js';
import {
  gitCompareFilePairResponse,
  gitCompareSummary,
  gitHistorySchema,
} from '#shared/git/git-workbench.js';
import { LocalGit } from '#server/modules/git/index.js';
import { readGitCompareRoute } from './compare.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function createMockResponse() {
  let statusCode = 0;
  let body = '';
  const response = {
    writeHead(status: number) {
      statusCode = status;
      return response;
    },
    end(chunk?: unknown) {
      if (typeof chunk === 'string') body += chunk;
      else if (Buffer.isBuffer(chunk)) body += chunk.toString('utf8');
      return response;
    },
  } as unknown as ServerResponse;

  return {
    response,
    getStatus: () => statusCode,
    getJson: () => JSON.parse(body) as unknown,
  };
}

describe('readGitCompareRoute', () => {
  it('serves compare-summary, compare-file-pair, compare-commits, and rejects unknown action', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'atelier-compare-http-'));
    try {
      git(repo, ['init', '-b', 'main']);
      git(repo, ['config', 'user.name', 'Test User']);
      git(repo, ['config', 'user.email', 'test@example.com']);

      await writeFile(join(repo, 'base.txt'), 'v0\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'base commit']);

      git(repo, ['checkout', '-b', 'feat/log']);
      for (let i = 1; i <= 3; i++) {
        await writeFile(join(repo, `f${i}.txt`), `content ${i}\n`, 'utf8');
        git(repo, ['add', '.']);
        git(repo, ['commit', '-m', `feat commit ${i}`]);
      }

      const local = await LocalGit.open(repo);

      const summaryRes = createMockResponse();
      await readGitCompareRoute(
        local,
        'compare-summary',
        new URL('http://localhost/compare-summary?baseRef=main&headRef=feat/log'),
        summaryRes.response,
      );
      assert.equal(summaryRes.getStatus(), 200);
      const summaryPayload = gitCompareSummary.parse(summaryRes.getJson());
      assert.equal(summaryPayload.ahead, 3);

      const pairRes = createMockResponse();
      await readGitCompareRoute(
        local,
        'compare-file-pair',
        new URL('http://localhost/compare-file-pair?baseRef=main&headRef=feat/log&path=f1.txt'),
        pairRes.response,
      );
      assert.equal(pairRes.getStatus(), 200);
      const pairPayload = gitCompareFilePairResponse.parse(pairRes.getJson());
      assert.equal(pairPayload.modifiedText, 'content 1\n');

      const commitsRes = createMockResponse();
      await readGitCompareRoute(
        local,
        'compare-commits',
        new URL('http://localhost/compare-commits?baseRef=main&headRef=feat/log&limit=2&offset=0'),
        commitsRes.response,
      );
      assert.equal(commitsRes.getStatus(), 200);
      const commitsPayload = gitHistorySchema.parse(commitsRes.getJson());
      assert.equal(commitsPayload.items.length, 2);

      const unknownRes = createMockResponse();
      await assert.rejects(
        () =>
          readGitCompareRoute(
            local,
            'unknown-compare',
            new URL('http://localhost/unknown-compare'),
            unknownRes.response,
          ),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_UNKNOWN_ACTION' && error.status === 404,
      );
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
