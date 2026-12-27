/**
 * @file 提供 API Studio 侧边栏大集合 O(N) 树扁平化（含嵌套目录与防环）、筛选与固定行高虚拟窗口计算引擎。
 * @implementation 通过单次遍历按 folderId 与 parentId 建索引避免 O(F*E) 嵌套过滤，并在可见行数达到阈值时计算 [startIndex, endIndex) 渲染切片，保障 1,000+ 接口集合流畅滚动与检索。
 * @updated 2026-12-19T09:08:00-08:00
 */
import type {
  ApiCollection,
  ApiEndpoint,
  ApiEndpointCase,
  ApiFolder,
  HttpMethod,
} from './types.js';

export type SidebarDeprecatedFilter = 'all' | 'only' | 'hide';

export const SIDEBAR_ROW_HEIGHT = 28;
export const SIDEBAR_OVERSCAN = 10;
export const SIDEBAR_VIRTUALIZE_THRESHOLD = 120;

export type SidebarFlatRow =
  | {
      kind: 'collection';
      key: string;
      depth: 0;
      collection: ApiCollection;
      visibleCount: number;
      collapsed: boolean;
    }
  | {
      kind: 'folder';
      key: string;
      depth: number;
      collectionId: string;
      folder: ApiFolder;
      displayCount: number;
      collapsed: boolean;
    }
  | {
      kind: 'endpoint';
      key: string;
      depth: number;
      collectionId: string;
      endpoint: ApiEndpoint;
      casesCount: number;
      casesExpanded: boolean;
    }
  | {
      kind: 'case';
      key: string;
      depth: number;
      collectionId: string;
      endpoint: ApiEndpoint;
      testCase: ApiEndpointCase;
    };

export interface SidebarFilterOptions {
  keyword: string;
  methodFilter: HttpMethod | 'ALL';
  deprecatedFilter: SidebarDeprecatedFilter;
  collapsedCols: Readonly<Record<string, boolean>>;
  collapsedFolders: Readonly<Record<string, boolean>>;
  expandedCaseEndpoints: Readonly<Record<string, boolean>>;
  omitCollectionHeader?: boolean;
}

export interface SidebarFlatTreeResult {
  rows: SidebarFlatRow[];
  totalMatchedEndpoints: number;
}

export function matchesSidebarEndpointFilter(
  ep: ApiEndpoint,
  keyword: string,
  methodFilter: HttpMethod | 'ALL',
  deprecatedFilter: SidebarDeprecatedFilter,
): boolean {
  if (methodFilter !== 'ALL' && ep.method !== methodFilter) return false;
  const isDep = Boolean(ep.docMeta?.deprecated);
  if (deprecatedFilter === 'only' && !isDep) return false;
  if (deprecatedFilter === 'hide' && isDep) return false;
  if (!keyword) return true;
  if (ep.name.toLowerCase().includes(keyword)) return true;
  if (ep.url.toLowerCase().includes(keyword)) return true;
  if (ep.method.toLowerCase().includes(keyword)) return true;
  const tags = ep.docMeta?.tags;
  if (tags && tags.length > 0) {
    for (let i = 0; i < tags.length; i += 1) {
      if (tags[i]!.toLowerCase().includes(keyword)) return true;
    }
  }
  return false;
}

function pushEndpointWithCases(
  rows: SidebarFlatRow[],
  collectionId: string,
  ep: ApiEndpoint,
  depth: number,
  expandedCaseEndpoints: Readonly<Record<string, boolean>>,
): void {
  const cases = ep.cases ?? [];
  const casesExpanded = Boolean(expandedCaseEndpoints[ep.id]);
  rows.push({
    kind: 'endpoint',
    key: `ep:${collectionId}:${ep.id}`,
    depth,
    collectionId,
    endpoint: ep,
    casesCount: cases.length,
    casesExpanded,
  });
  if (cases.length > 0 && casesExpanded) {
    for (let ki = 0; ki < cases.length; ki += 1) {
      const tc = cases[ki]!;
      rows.push({
        kind: 'case',
        key: `case:${collectionId}:${ep.id}:${tc.id}`,
        depth: depth + 1,
        collectionId,
        endpoint: ep,
        testCase: tc,
      });
    }
  }
}

export function buildSidebarFlatRows(
  collections: readonly ApiCollection[],
  options: SidebarFilterOptions,
): SidebarFlatTreeResult {
  const keyword = options.keyword.trim().toLowerCase();
  const hasActiveFilter =
    keyword.length > 0 || options.methodFilter !== 'ALL' || options.deprecatedFilter !== 'all';

  const rows: SidebarFlatRow[] = [];
  let totalMatchedEndpoints = 0;

  for (let ci = 0; ci < collections.length; ci += 1) {
    const col = collections[ci]!;
    const folderById = new Map<string, ApiFolder>();
    for (let fi = 0; fi < col.folders.length; fi += 1) {
      const f = col.folders[fi]!;
      folderById.set(f.id, f);
    }

    // Build parent -> child folders map (orphan/self parentId falls back to root)
    const rootFolders: ApiFolder[] = [];
    const childFoldersByParent = new Map<string, ApiFolder[]>();
    for (let fi = 0; fi < col.folders.length; fi += 1) {
      const f = col.folders[fi]!;
      const pid =
        f.parentId && f.parentId !== f.id && folderById.has(f.parentId) ? f.parentId : null;
      if (!pid) {
        rootFolders.push(f);
      } else {
        let list = childFoldersByParent.get(pid);
        if (!list) {
          list = [];
          childFoldersByParent.set(pid, list);
        }
        list.push(f);
      }
    }

    const totalByFolder = new Map<string, number>();
    const visibleByFolder = new Map<string, ApiEndpoint[]>();
    const rootEndpoints: ApiEndpoint[] = [];
    let visibleCount = 0;

    for (let ei = 0; ei < col.endpoints.length; ei += 1) {
      const ep = col.endpoints[ei]!;
      const folderId = ep.folderId && folderById.has(ep.folderId) ? ep.folderId : null;
      if (folderId) {
        totalByFolder.set(folderId, (totalByFolder.get(folderId) ?? 0) + 1);
      }

      if (
        !matchesSidebarEndpointFilter(ep, keyword, options.methodFilter, options.deprecatedFilter)
      ) {
        continue;
      }

      visibleCount += 1;
      if (folderId) {
        let list = visibleByFolder.get(folderId);
        if (!list) {
          list = [];
          visibleByFolder.set(folderId, list);
        }
        list.push(ep);
      } else {
        rootEndpoints.push(ep);
      }
    }

    totalMatchedEndpoints += visibleCount;
    if (hasActiveFilter && visibleCount === 0) {
      continue;
    }

    const omitHeader = options.omitCollectionHeader === true;
    const colCollapsed = !omitHeader && Boolean(options.collapsedCols[col.id]);
    if (!omitHeader) {
      rows.push({
        kind: 'collection',
        key: `col:${col.id}`,
        depth: 0,
        collection: col,
        visibleCount,
        collapsed: colCollapsed,
      });
    }

    if (colCollapsed) continue;
    const baseDepth = omitHeader ? 0 : 1;

    // Precompute recursive subtree counts with cycle guard
    const subtreeTotalCache = new Map<string, number>();
    const subtreeVisibleCache = new Map<string, number>();
    const computeSubtreeCounts = (
      folderId: string,
      activePath: Set<string>,
    ): { total: number; visible: number } => {
      if (subtreeTotalCache.has(folderId)) {
        return {
          total: subtreeTotalCache.get(folderId)!,
          visible: subtreeVisibleCache.get(folderId)!,
        };
      }
      if (activePath.has(folderId)) {
        return { total: 0, visible: 0 };
      }
      activePath.add(folderId);
      let total = totalByFolder.get(folderId) ?? 0;
      let visible = (visibleByFolder.get(folderId) ?? []).length;
      const children = childFoldersByParent.get(folderId);
      if (children) {
        for (let i = 0; i < children.length; i += 1) {
          const childCounts = computeSubtreeCounts(children[i]!.id, activePath);
          total += childCounts.total;
          visible += childCounts.visible;
        }
      }
      activePath.delete(folderId);
      subtreeTotalCache.set(folderId, total);
      subtreeVisibleCache.set(folderId, visible);
      return { total, visible };
    };

    const emittedFolders = new Set<string>();
    const walkFolder = (folder: ApiFolder, depth: number) => {
      if (emittedFolders.has(folder.id)) return;
      const counts = computeSubtreeCounts(folder.id, new Set());
      if (hasActiveFilter && counts.visible === 0) {
        return;
      }
      emittedFolders.add(folder.id);

      const fldCollapsed = Boolean(options.collapsedFolders[folder.id]);
      rows.push({
        kind: 'folder',
        key: `fld:${col.id}:${folder.id}`,
        depth,
        collectionId: col.id,
        folder,
        displayCount: hasActiveFilter ? counts.visible : counts.total,
        collapsed: fldCollapsed,
      });

      if (fldCollapsed) return;

      const children = childFoldersByParent.get(folder.id);
      if (children) {
        for (let i = 0; i < children.length; i += 1) {
          walkFolder(children[i]!, depth + 1);
        }
      }

      const directEndpoints = visibleByFolder.get(folder.id) ?? [];
      for (let ei = 0; ei < directEndpoints.length; ei += 1) {
        pushEndpointWithCases(
          rows,
          col.id,
          directEndpoints[ei]!,
          depth + 1,
          options.expandedCaseEndpoints,
        );
      }
    };

    // Mark every folder structurally reachable from rootFolders so collapsed children are not mistaken for cycles
    const reachableFromRoot = new Set<string>();
    const markQueue: ApiFolder[] = [...rootFolders];
    while (markQueue.length > 0) {
      const cur = markQueue.pop()!;
      if (reachableFromRoot.has(cur.id)) continue;
      reachableFromRoot.add(cur.id);
      const children = childFoldersByParent.get(cur.id);
      if (children) {
        for (let i = 0; i < children.length; i += 1) {
          markQueue.push(children[i]!);
        }
      }
    }

    for (let fi = 0; fi < rootFolders.length; fi += 1) {
      walkFolder(rootFolders[fi]!, baseDepth);
    }

    // Handle only true cyclic folder clusters that have no root ancestor
    for (let fi = 0; fi < col.folders.length; fi += 1) {
      const f = col.folders[fi]!;
      if (!reachableFromRoot.has(f.id) && !emittedFolders.has(f.id)) {
        walkFolder(f, baseDepth);
      }
    }

    for (let ei = 0; ei < rootEndpoints.length; ei += 1) {
      pushEndpointWithCases(
        rows,
        col.id,
        rootEndpoints[ei]!,
        baseDepth,
        options.expandedCaseEndpoints,
      );
    }
  }

  return { rows, totalMatchedEndpoints };
}

export interface VirtualWindowSpec {
  virtualized: boolean;
  startIndex: number;
  endIndex: number;
  totalHeight: number;
  offsetY: number;
}

export function computeVirtualWindow(params: {
  totalCount: number;
  scrollTop: number;
  viewportHeight: number;
  rowHeight?: number;
  overscan?: number;
  threshold?: number;
}): VirtualWindowSpec {
  const rowHeight = Math.max(1, params.rowHeight ?? SIDEBAR_ROW_HEIGHT);
  const overscan = Math.max(0, params.overscan ?? SIDEBAR_OVERSCAN);
  const threshold = Math.max(1, params.threshold ?? SIDEBAR_VIRTUALIZE_THRESHOLD);
  const totalCount = Math.max(0, Math.floor(params.totalCount));
  const totalHeight = totalCount * rowHeight;

  if (totalCount < threshold) {
    return {
      virtualized: false,
      startIndex: 0,
      endIndex: totalCount,
      totalHeight,
      offsetY: 0,
    };
  }

  const safeViewport = Math.max(rowHeight, params.viewportHeight > 0 ? params.viewportHeight : 480);
  const maxScrollTop = Math.max(0, totalHeight - safeViewport);
  const clampedScrollTop = Math.max(0, Math.min(params.scrollTop || 0, maxScrollTop));

  const firstVisible = Math.floor(clampedScrollTop / rowHeight);
  const visibleCount = Math.ceil(safeViewport / rowHeight);
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(totalCount, firstVisible + visibleCount + overscan);

  return {
    virtualized: true,
    startIndex,
    endIndex,
    totalHeight,
    offsetY: startIndex * rowHeight,
  };
}
