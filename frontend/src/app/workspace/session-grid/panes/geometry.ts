/**
 * @file 按递归分隔树计算工作区最低可用尺寸。
 * @implementation 横切累加宽度，纵切累加高度，空间与比例约束共用同一套最小尺寸。
 * @updated 2027-01-01T16:44:51+08:00
 */
import type { GridNode } from '../model/types';

export const separatorSize = 4;
const minimumPane = { width: 240, height: 180 };

export function sessionGridMinimumSize(node: GridNode): { width: number; height: number } {
  if (node.kind === 'pane') return minimumPane;
  const first = sessionGridMinimumSize(node.first);
  const second = sessionGridMinimumSize(node.second);
  return node.axis === 'horizontal'
    ? {
        width: first.width + second.width + separatorSize,
        height: Math.max(first.height, second.height),
      }
    : {
        width: Math.max(first.width, second.width),
        height: first.height + second.height + separatorSize,
      };
}
