/**
 * @file 测试 Git 工作台共享 Zod 契约与安全性校验。
 * @implementation 覆盖分支对比引用防注入、Hunk 操作与分层丢弃向后兼容、冲突写回、Blame/历史、PR/CI 与提交图标签契约。
 * @updated 2026-12-29T20:25:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  gitCommitSchema,
  gitCompareFilePairResponse,
  gitCompareRequest,
  gitSafeRef,
  gitCompareSummary,
  gitConflictWriteReceipt,
  gitConflictWriteRequest,
  gitDiscardLayer,
  gitFileBlameBlock,
  gitFileBlameResponse,
  gitFileDiscardRequest,
  gitFileHistoryResponse,
  gitHunkApplyRequest,
  gitPrCreateRequest,
  gitPrCreateResponse,
  gitPrCurrentResponse,
  gitTagSchema,
  type GitHistoryQuery,
} from './git-workbench.js';

const SHA1 = 'a'.repeat(40);
const SHA256 = 'b'.repeat(64);

describe('gitCompare contracts', () => {
  it('accepts valid branch names, HEAD, and OIDs', () => {
    assert.ok(gitCompareRequest.parse({ baseRef: 'main', headRef: 'feat/compare' }));
    assert.ok(
      gitCompareRequest.parse({
        baseRef: 'origin/main',
        headRef: SHA1,
        ignoreWhitespace: true,
      }),
    );
  });

  it('rejects unsafe refs with leading dash, control chars, or double dot', () => {
    for (const bad of ['-u', '--upload-pack=sh', 'main..other', 'bad\nref', 'has space', 'a\0b']) {
      assert.throws(() => gitCompareRequest.parse({ baseRef: bad, headRef: 'HEAD' }));
      assert.throws(() => gitCompareRequest.parse({ baseRef: 'main', headRef: bad }));
    }
  });

  it('validates compare summary and file pair responses', () => {
    const summary = gitCompareSummary.parse({
      baseRef: 'main',
      headRef: 'feat/compare',
      baseOid: SHA1,
      headOid: SHA1,
      mergeBaseOid: SHA1,
      ahead: 2,
      behind: 1,
      files: [
        {
          path: 'src/index.ts',
          status: 'M',
          oldMode: '100644',
          newMode: '100644',
          added: 10,
          removed: 3,
          binary: false,
          submodule: false,
          blobSize: 120,
        },
      ],
      totalAdded: 10,
      totalRemoved: 3,
    });
    assert.equal(summary.ahead, 2);

    const pair = gitCompareFilePairResponse.parse({
      originalText: 'a',
      modifiedText: 'b',
      binary: false,
      truncated: true,
    });
    assert.equal(pair.truncated, true);
  });
});

describe('hunk apply and layered discard contracts', () => {
  it('validates hunk apply request actions', () => {
    for (const action of ['stage', 'unstage', 'discard'] as const) {
      assert.ok(
        gitHunkApplyRequest.parse({
          path: 'src/a.ts',
          action,
          patch: '@@ -1 +1 @@\n-old\n+new\n',
        }),
      );
    }
    assert.throws(() =>
      gitHunkApplyRequest.parse({ path: '../etc/passwd', action: 'stage', patch: 'x' }),
    );
  });

  it('keeps gitFileDiscardRequest backward-compatible while supporting discardLayer', () => {
    assert.ok(gitDiscardLayer.parse('working'));
    assert.ok(gitDiscardLayer.parse('staged'));
    assert.ok(gitDiscardLayer.parse('untracked'));
    assert.ok(gitDiscardLayer.parse('all'));

    const legacy = gitFileDiscardRequest.parse({
      targets: [{ path: 'src/a.ts', layer: 'unstaged' }],
    });
    assert.equal(legacy.targets[0]?.discardLayer, undefined);

    const layered = gitFileDiscardRequest.parse({
      targets: [{ path: 'src/a.ts', layer: 'unstaged', discardLayer: 'working' }],
    });
    assert.equal(layered.targets[0]?.discardLayer, 'working');
  });
});

describe('conflict write, blame, history, PR, and graph contracts', () => {
  it('validates conflict write request and receipt', () => {
    assert.ok(
      gitConflictWriteRequest.parse({
        path: 'src/conflict.ts',
        content: 'resolved\n',
        expectedSha256: SHA256,
        stageAfterWrite: true,
      }),
    );
    assert.throws(() =>
      gitConflictWriteRequest.parse({
        path: 'src/conflict.ts',
        content: 'resolved\n',
        expectedSha256: 'short',
      }),
    );
    assert.ok(
      gitConflictWriteReceipt.parse({
        updated: true,
        staged: true,
        sha256: SHA256,
      }),
    );
  });

  it('validates blame block ranges and file history responses', () => {
    assert.ok(
      gitFileBlameBlock.parse({
        startLine: 1,
        endLine: 5,
        oid: SHA1,
        author: 'Alice',
        authorTimeMs: 1_700_000_000_000,
        summary: 'init',
      }),
    );
    assert.throws(() =>
      gitFileBlameBlock.parse({
        startLine: 5,
        endLine: 2,
        oid: SHA1,
        author: 'Alice',
        authorTimeMs: 0,
        summary: 'bad range',
      }),
    );
    assert.ok(
      gitFileBlameResponse.parse({
        path: 'src/index.ts',
        blocks: [],
        truncated: false,
      }),
    );
    assert.ok(
      gitFileHistoryResponse.parse({
        path: 'src/index.ts',
        items: [],
        nextOffset: null,
      }),
    );
  });

  it('validates local gh PR status and create contracts', () => {
    const current = gitPrCurrentResponse.parse({
      available: true,
      pr: {
        number: 42,
        title: 'feat: monaco diff',
        state: 'OPEN',
        url: 'https://github.com/org/repo/pull/42',
        isDraft: false,
        headRefName: 'feat/git-w0',
        baseRefName: 'main',
        reviewDecision: 'APPROVED',
        checks: [
          {
            name: 'ci',
            status: 'COMPLETED',
            conclusion: 'SUCCESS',
            url: 'https://github.com/org/repo/actions/runs/1',
          },
        ],
      },
    });
    assert.equal(current.pr?.number, 42);
    assert.ok(gitPrCurrentResponse.parse({ available: false, reason: 'not_installed', pr: null }));
    assert.ok(gitPrCreateRequest.parse({ title: 'feat: add PR pill', draft: true }));
    assert.ok(
      gitPrCreateResponse.parse({ number: 43, url: 'https://github.com/org/repo/pull/43' }),
    );
  });

  it('supports commit graph parents/refs, tags, and extended history query', () => {
    const commit = gitCommitSchema.parse({
      oid: SHA1,
      author: 'Alice',
      date: '2026-12-29T00:00:00Z',
      subject: 'merge branch',
      parents: [SHA1, 'c'.repeat(40)],
      refs: [
        { kind: 'head', name: 'HEAD' },
        { kind: 'local', name: 'main' },
        { kind: 'remote', name: 'origin/main' },
        { kind: 'tag', name: 'v1.0.0' },
      ],
    });
    assert.equal(commit.parents?.length, 2);
    assert.equal(commit.refs?.length, 4);

    const tag = gitTagSchema.parse({
      name: 'v1.0.0',
      oid: SHA1,
      targetOid: SHA1,
      annotated: true,
      message: 'Release 1.0.0',
      createdAt: '2026-12-29T00:00:00Z',
    });
    assert.equal(tag.annotated, true);

    const query: GitHistoryQuery = {
      query: 'diff',
      author: 'Alice',
      since: '2026-12-01',
      firstParent: true,
      path: 'shared/git',
      pickaxe: 'parseConflictDocument',
    };
    assert.equal(query.firstParent, true);
  });
});

describe('independent review security regressions', () => {
  it('rejects Git revision operators and invalid ref-format sequences in gitSafeRef', () => {
    const badRefs = [
      'HEAD@{0}',
      '@{u}',
      'HEAD~1',
      'HEAD^2',
      'HEAD:.env',
      'feat\\bar',
      'main.lock',
      'foo/bar.lock',
      'foo/.bar',
      'a//b',
      'foo/',
      '/foo',
      'foo?',
      'foo*',
      'foo[0]',
      '@',
      'foo.',
    ];
    for (const ref of badRefs) {
      assert.equal(
        gitSafeRef.safeParse(ref).success,
        false,
        `Expected gitSafeRef to reject ${ref}`,
      );
    }
  });

  it('rejects NUL bytes in gitConflictWriteRequest.content', () => {
    const res = gitConflictWriteRequest.safeParse({
      path: 'src/a.ts',
      content: 'hello\0world',
      expectedSha256: 'a'.repeat(64),
    });
    assert.equal(res.success, false);
  });
});
