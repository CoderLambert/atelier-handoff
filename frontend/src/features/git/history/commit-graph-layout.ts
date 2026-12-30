/**
 * @file 计算 Git 提交历史的 O(n) 泳道布局拓扑数据。
 * @implementation 维护活跃泳道目标 OID 数组，为每一行分配节点泳道、透传竖线、汇聚入边与去重后的分支/合并边。
 * @updated 2026-12-29T21:40:00-06:00
 */

export interface CommitGraphInput {
  readonly oid: string;
  readonly parents?: readonly string[];
}

export interface CommitGraphEdge {
  readonly fromLane: number;
  readonly toLane: number;
  readonly colorLane: number;
}

export interface CommitGraphRowLayout {
  readonly oid: string;
  readonly lane: number;
  readonly colorLane: number;
  readonly isMerge: boolean;
  readonly passThroughLanes: number[];
  readonly incomingFromLanes: number[];
  readonly edgesToNext: CommitGraphEdge[];
}

export interface CommitGraphLayout {
  readonly rows: CommitGraphRowLayout[];
  readonly maxLanes: number;
}

function allocateLane(lanes: Array<string | null>, oid: string): number {
  const freeIndex = lanes.indexOf(null);
  if (freeIndex !== -1) {
    lanes[freeIndex] = oid;
    return freeIndex;
  }
  lanes.push(oid);
  return lanes.length - 1;
}

function countActiveLaneWidth(lanes: ReadonlyArray<string | null>): number {
  for (let i = lanes.length - 1; i >= 0; i -= 1) {
    if (lanes[i] !== null) return i + 1;
  }
  return 0;
}

export function computeCommitGraphLayout(commits: readonly CommitGraphInput[]): CommitGraphLayout {
  if (commits.length === 0) {
    return { rows: [], maxLanes: 0 };
  }

  const lanes: Array<string | null> = [];
  const rows: CommitGraphRowLayout[] = [];
  let maxLanes = 0;

  for (const commit of commits) {
    const parents = commit.parents ?? [];
    const matchingLanes: number[] = [];
    for (let i = 0; i < lanes.length; i += 1) {
      if (lanes[i] === commit.oid) matchingLanes.push(i);
    }

    const firstMatchingLane = matchingLanes[0];
    const lane =
      firstMatchingLane !== undefined ? firstMatchingLane : allocateLane(lanes, commit.oid);

    const passThroughLanes: number[] = [];
    for (let i = 0; i < lanes.length; i += 1) {
      if (i !== lane && lanes[i] !== null && lanes[i] !== commit.oid) {
        passThroughLanes.push(i);
      }
    }

    for (const duplicateLane of matchingLanes) {
      if (duplicateLane !== lane) {
        lanes[duplicateLane] = null;
      }
    }

    maxLanes = Math.max(maxLanes, countActiveLaneWidth(lanes));

    const edgesToNext: CommitGraphEdge[] = [];
    const [firstParent, ...secondaryParents] = parents;
    if (firstParent === undefined) {
      lanes[lane] = null;
    } else {
      const existingFirst = lanes.findIndex(
        (target, idx) => idx !== lane && target === firstParent,
      );
      if (existingFirst !== -1) {
        lanes[lane] = null;
        edgesToNext.push({
          fromLane: lane,
          toLane: existingFirst,
          colorLane: lane,
        });
      } else {
        lanes[lane] = firstParent;
        edgesToNext.push({
          fromLane: lane,
          toLane: lane,
          colorLane: lane,
        });
      }

      const seenSecondary = new Set<string>([firstParent]);
      for (const parentOid of secondaryParents) {
        if (seenSecondary.has(parentOid)) continue;
        seenSecondary.add(parentOid);
        const existingLane = lanes.indexOf(parentOid);
        const targetLane = existingLane !== -1 ? existingLane : allocateLane(lanes, parentOid);
        edgesToNext.push({
          fromLane: lane,
          toLane: targetLane,
          colorLane: targetLane,
        });
      }
    }

    maxLanes = Math.max(maxLanes, countActiveLaneWidth(lanes));

    rows.push({
      oid: commit.oid,
      lane,
      colorLane: lane,
      isMerge: parents.length > 1,
      passThroughLanes,
      incomingFromLanes: matchingLanes,
      edgesToNext,
    });
  }

  return { rows, maxLanes };
}
