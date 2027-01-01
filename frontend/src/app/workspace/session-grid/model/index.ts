/**
 * @file 公开多会话布局的单一模型入口。
 * @implementation 向分栏、内容、工具和宿主提供无 UI 依赖的动作、投影与项目存储适配口。
 * @updated 2027-01-01T00:24:15+08:00
 */
export type { GridAction, GridContext, GridLayout } from './types';
export { restoreGrid } from './recovery';
export { loadGrid, saveGrid, serializeGrid } from './persistence';
export { selectGrid } from './selectors';
export { reduceGrid } from './reducer';
