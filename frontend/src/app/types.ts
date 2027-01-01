/**
 * @file 工作区应用层类型定义。
 * @implementation 集中维护会话操作、含本机引擎的设置分区及跨组件交互类型。
 * @updated 2027-01-01T13:39:00+08:00
 */
export type SettingsSection =
  | 'models'
  | 'engines'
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
