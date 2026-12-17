/**
 * @file 工作区应用层类型定义。
 * @implementation 集中维护会话操作、设置区块划分及跨组件交互类型。
 * @updated 2026-12-17T22:05:00+08:00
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
import type { View } from './store';

export type PrimaryNavId = View | 'tickets';
export type SessionAction = 'rename' | 'archive' | 'restore' | 'delete';
