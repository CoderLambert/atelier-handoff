/**
 * @file 定义 API Studio 前端组件复用的宿主 UI 原语类型集合。
 * @implementation 封装 sdk.ui.components 提供的 Button、Badge、Input、Switch 与 CodeViewer 强类型 React 组件接口。
 * @updated 2026-12-18T22:45:00-08:00
 */
import type React from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostCodeViewerProps,
  AtelierHostSchemaViewerProps,
  AtelierHostInputProps,
  AtelierHostSwitchProps,
} from '@atelier/plugin-sdk';

export interface HostUiKit {
  Button: React.ComponentType<AtelierHostButtonProps>;
  Badge: React.ComponentType<AtelierHostBadgeProps>;
  Input: React.ComponentType<AtelierHostInputProps>;
  Switch: React.ComponentType<AtelierHostSwitchProps>;
  CodeViewer: React.ComponentType<AtelierHostCodeViewerProps>;
  SchemaViewer: React.ComponentType<AtelierHostSchemaViewerProps>;
}
