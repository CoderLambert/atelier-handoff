/**
 * @file 测试提交图泳道布局算法（线性链、分支合并、章鱼合并与空输入）。
 * @implementation 验证 O(n) 泳道分配的 lane 索引、透传竖线、分支连线与 maxLanes 统计。
 * @updated 2026-12-29T21:35:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeCommitGraphLayout } from './commit-graph-layout';

describe('computeCommitGraphLayout', () => {
  it('handles empty input', () => {
    const layout = computeCommitGraphLayout([]);
    assert.deepEqual(layout.rows, []);
    assert.equal(layout.maxLanes, 0);
  });

  it('assigns single lane for a linear commit chain', () => {
    const layout = computeCommitGraphLayout([
      { oid: 'c3', parents: ['c2'] },
      { oid: 'c2', parents: ['c1'] },
      { oid: 'c1', parents: [] },
    ]);

    assert.equal(layout.maxLanes, 1);
    assert.equal(layout.rows.length, 3);
    assert.equal(layout.rows[0]?.lane, 0);
    assert.equal(layout.rows[1]?.lane, 0);
    assert.equal(layout.rows[2]?.lane, 0);
    assert.equal(layout.rows[0]?.edgesToNext.length, 1);
    assert.equal(layout.rows[0]?.edgesToNext[0]?.fromLane, 0);
    assert.equal(layout.rows[0]?.edgesToNext[0]?.toLane, 0);
    assert.equal(layout.rows[2]?.edgesToNext.length, 0);
  });

  it('lays out a feature branch and 2-parent merge commit', () => {
    // History order (newest first):
    // m merges cMain and cFeat; both branch off cBase.
    const layout = computeCommitGraphLayout([
      { oid: 'm', parents: ['cMain', 'cFeat'] },
      { oid: 'cMain', parents: ['cBase'] },
      { oid: 'cFeat', parents: ['cBase'] },
      { oid: 'cBase', parents: [] },
    ]);

    assert.equal(layout.maxLanes, 2);
    assert.equal(layout.rows[0]?.lane, 0); // m
    assert.equal(layout.rows[0]?.isMerge, true);
    assert.equal(layout.rows[1]?.lane, 0); // cMain
    assert.equal(layout.rows[2]?.lane, 1); // cFeat
    assert.equal(layout.rows[3]?.lane, 0); // cBase

    // Merge row connects lane 0 -> 0 (cMain) and lane 0 -> 1 (cFeat)
    const mergeTargets = layout.rows[0]?.edgesToNext.map((e) => e.toLane).sort();
    assert.deepEqual(mergeTargets, [0, 1]);

    // cMain row passes through lane 1 (cFeat)
    assert.ok(layout.rows[1]?.passThroughLanes.includes(1));

    // cFeat converges back to cBase on lane 0
    assert.ok(layout.rows[2]?.edgesToNext.some((e) => e.fromLane === 1 && e.toLane === 0));
  });

  it('lays out an octopus merge commit with 3 parents', () => {
    const layout = computeCommitGraphLayout([
      { oid: 'octo', parents: ['p1', 'p2', 'p3'] },
      { oid: 'p1', parents: ['root'] },
      { oid: 'p2', parents: ['root'] },
      { oid: 'p3', parents: ['root'] },
      { oid: 'root', parents: [] },
    ]);

    assert.equal(layout.maxLanes, 3);
    assert.equal(layout.rows[0]?.isMerge, true);
    assert.equal(layout.rows[0]?.edgesToNext.length, 3);
    assert.deepEqual(layout.rows[0]?.edgesToNext.map((e) => e.toLane).sort(), [0, 1, 2]);
    assert.equal(layout.rows[1]?.lane, 0);
    assert.equal(layout.rows[2]?.lane, 1);
    assert.equal(layout.rows[3]?.lane, 2);
    assert.equal(layout.rows[4]?.lane, 0);
  });
});
