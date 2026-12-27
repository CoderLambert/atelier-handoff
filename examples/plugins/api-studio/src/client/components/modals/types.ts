/**
 * @file 定义 API Studio 弹窗套件共享 Props 契约。
 * @implementation 统一各独立弹窗组件接收的 store、actions、sdk、ui、t、close 与 renderModalShell 接口。
 * @updated 2026-12-26T19:52:00-08:00
 */
import type React from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';

export interface StudioModalSharedProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  close: () => void;
  renderModalShell: (
    title: string,
    children: React.ReactNode,
    wide?: boolean,
  ) => React.ReactElement;
}
