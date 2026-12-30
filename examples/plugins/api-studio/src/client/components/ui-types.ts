/**
 * @file 定义 API Studio 前端组件复用的宿主 UI 原语类型集合与工厂。
 * @implementation 封装 sdk.ui.components 提供的 Button、Badge、Input、Switch、Checkbox、Textarea、CodeViewer 与 SchemaViewer 强类型 React 组件接口。
 * @updated 2026-12-29T22:29:00-08:00
 */
import type React from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostCheckboxProps,
  AtelierHostCodeViewerProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostSchemaViewerProps,
  AtelierHostSwitchProps,
  AtelierHostTextareaProps,
} from '@atelier/plugin-sdk';

export interface HostUiKit {
  Button: React.ComponentType<AtelierHostButtonProps>;
  Badge: React.ComponentType<AtelierHostBadgeProps>;
  Input: React.ComponentType<AtelierHostInputProps>;
  Switch: React.ComponentType<AtelierHostSwitchProps>;
  Checkbox: React.ComponentType<AtelierHostCheckboxProps>;
  Textarea: React.ComponentType<AtelierHostTextareaProps>;
  CodeViewer: React.ComponentType<AtelierHostCodeViewerProps>;
  SchemaViewer: React.ComponentType<AtelierHostSchemaViewerProps>;
}

export function createHostUiKit(sdk: AtelierHostSDK): HostUiKit {
  return {
    Button: sdk.ui.components.Button as React.ComponentType<AtelierHostButtonProps>,
    Badge: sdk.ui.components.Badge as React.ComponentType<AtelierHostBadgeProps>,
    Input: sdk.ui.components.Input as React.ComponentType<AtelierHostInputProps>,
    Switch: sdk.ui.components.Switch as React.ComponentType<AtelierHostSwitchProps>,
    Checkbox: sdk.ui.components.Checkbox as React.ComponentType<AtelierHostCheckboxProps>,
    Textarea: sdk.ui.components.Textarea as React.ComponentType<AtelierHostTextareaProps>,
    CodeViewer: sdk.ui.components.CodeViewer as React.ComponentType<AtelierHostCodeViewerProps>,
    SchemaViewer: sdk.ui.components
      .SchemaViewer as React.ComponentType<AtelierHostSchemaViewerProps>,
  };
}
