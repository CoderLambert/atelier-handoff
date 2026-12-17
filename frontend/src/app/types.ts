/**
 * @file 工作区应用层类型定义。
 * @implementation 集中维护会话操作、设置区块划分及跨组件交互类型。
 * @updated 2026-12-15T12:25:00+08:00
 */
export type SettingsSection =
  | 'models'
  | 'voice'
  | 'task-planning'
  | 'layout'
  | 'shortcuts'
  | 'plugins'
  | 'notifications'
  | 'channels'
  | 'diagnostics';
export type SessionAction = 'rename' | 'archive' | 'restore' | 'delete';
