/**
 * @file 读写按项目隔离的分屏偏好。
 * @implementation 经统一存储键与容错适配器读写，只序列化 Zod 布局白名单内的字段。
 * @updated 2027-01-01T00:24:15+08:00
 */
import {
  readLocalStorageItem,
  storageKeyForSessionGrid,
  writeLocalStorageItem,
} from '@/app/storage-keys';
import { restoreGrid } from './recovery';
import { layoutSchema, type GridLayout, type GridContext } from './types';

export function serializeGrid(grid: GridLayout) {
  return JSON.stringify(layoutSchema.parse(grid));
}

export function loadGrid(ctx: GridContext) {
  return restoreGrid(ctx, readLocalStorageItem(storageKeyForSessionGrid(ctx.projectId)));
}

export function saveGrid(grid: GridLayout) {
  writeLocalStorageItem(storageKeyForSessionGrid(grid.projectId), serializeGrid(grid));
}
